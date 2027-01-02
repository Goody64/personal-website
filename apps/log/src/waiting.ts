// New entries wait here, on this device, until the database has them.
import type { Db, Draft, Entry } from './db';
import { draftOf, inOrder, isSaved, type NewEntry, type SavedRow } from './entries';

export type Item = {
  entry: NewEntry;
  /** When it was logged, to keep them in order. */
  at: number;
  /** Earlier versions, which may have been saved without an answer coming back. */
  tried: Draft[];
  // 0 or 1, always written, so changing one never needs more room.
  /** Whether it was ever sent, so the database may have it. */
  sent: 0 | 1;
  /** Saving it failed or takes long, so the person is told that it waits. */
  late: 0 | 1;
  /** The database turned it down. It is only sent again once it is corrected. */
  refused: 0 | 1;
  /** Deleted. It stays until the database knows. */
  removed: 0 | 1;
};
/** Older than any version in the database, so an edit always looks at what is saved first. */
const NO_VERSION = '-infinity';
const LATE_AFTER = 3000;
const MOST_AT_ONCE = 100;

/** Each entry has its own place in the browser, so two tabs never overwrite each other's. */
const prefixOf = (userId: string) => `log-waiting-${userId}`;
function read(prefix: string) {
  const keys = Object.keys(localStorage).filter((key) => key.startsWith(prefix));
  const items = keys.map((key) => JSON.parse(localStorage.getItem(key) ?? 'null') as Item | null);
  return items.filter((item) => !!item).sort((a, b) => a.at - b.at);
}

/** How many entries still wait, for one account or for all of them. */
export const waitingCount = (userId = '') => read(prefixOf(userId)).filter((item) => !item.removed).length;

/** The entries to show and the ids to hide, from what `raw` returned. */
export function shown(raw: string) {
  const items = JSON.parse(raw) as Item[];
  return {
    waiting: items
      .filter((item) => !item.removed)
      .map(({ entry, late, refused }): Entry => ({
        ...entry,
        updated_at: NO_VERSION,
        waiting: refused ? 'refused' : late ? 'late' : undefined,
      })),
    removed: items.filter((item) => item.removed).map(({ entry }) => entry.id),
  };
}

/** Runs `work` with what waits for one account. Until it is done, no tab sends any of it. */
export const whileWaiting = async <T>(userId: string, work: (items: Item[]) => Promise<T>) =>
  navigator.locks.request(prefixOf(userId), () => work(read(prefixOf(userId))));

type Store = ReturnType<typeof storeFor>;

function storeFor(prefix: string) {
  const listeners = new Set<() => void>();
  const keyOf = (id: string) => `${prefix}-${id}`;
  const tell = () => listeners.forEach((listener) => listener());
  const items = () => read(prefix);
  const drop = (id: string) => {
    localStorage.removeItem(keyOf(id));
    tell();
  };
  const write = (item: Item) => {
    localStorage.setItem(keyOf(item.entry.id), JSON.stringify(item));
    tell();
  };
  /** New ids of corrections that became their own entries. The old ids belong to the other device's versions. */
  const moved = new Map<string, string>();
  const find = (id: string) => items().find((item) => item.entry.id === id);
  const content = ({ entry, removed }: Item) => inOrder([entry, removed]);

  return {
    items,
    moved,
    find,
    write,
    drop,
    /** Takes an item off the list, unless it was changed while it was being sent. */
    settle(sent: Item) {
      const now = find(sent.entry.id);
      if (now && content(now) === content(sent)) drop(sent.entry.id);
    },
    raw: () => JSON.stringify(items()),
    subscribe(listener: () => void) {
      listeners.add(listener);
      window.addEventListener('storage', listener); // another tab changed the list
      return () => {
        listeners.delete(listener);
        window.removeEventListener('storage', listener);
      };
    },
  };
}

/** `isMine` is asked before every request, because someone else may have signed in meanwhile. */
type Sender = { db: Db; store: Store; isMine: () => Promise<boolean>; onSaved: (entry: Entry) => void };

/** Another device changed or deleted the first version, so the correction becomes its own entry. */
function splitOff(store: Store, item: Item) {
  const { id } = item.entry;
  const now = store.find(id) ?? item;
  const own = crypto.randomUUID();
  store.write({ ...now, entry: { ...now.entry, id: own }, tried: [], sent: 0 });
  store.drop(id);
  store.moved.set(id, own);
}

/** Deals with a correction the database does not have yet. */
async function correct({ db, store, isMine, onSaved }: Sender, item: Item, row: SavedRow) {
  if (row.deleted_at || !item.tried.some((each) => isSaved(each, row))) return splitOff(store, item);
  const draft = draftOf(item.entry);
  if (!(await isMine()) || (await db.changeEntry(row, draft))) return; // stays for the next try
  onSaved({ ...row, ...draft, updated_at: NO_VERSION });
  store.settle(item);
}

/** Deals with an entry the database has. */
async function finish(sender: Sender, item: Item, row: SavedRow) {
  const { store, onSaved } = sender;
  if (item.removed) return sendDeleted(sender, item, row);
  if (item.tried.length && (row.deleted_at || !isSaved(item.entry, row))) return correct(sender, item, row);
  if (!row.deleted_at) onSaved(row);
  store.settle(item);
}

/** Deletes what was logged here. What another device made of it since is not this person's to lose unseen. */
async function sendDeleted({ db, store, isMine }: Sender, item: Item, row: SavedRow) {
  const isOurs = [item.entry, ...item.tried].some((each) => isSaved(each, row));
  if (row.deleted_at || !isOurs) store.settle(item);
  else if ((await isMine()) && !(await db.setDeleted([item.entry.id], true))) store.settle(item);
}

/** Marks an entry the database turned down, unless it was changed meanwhile. */
async function refuse(sender: Sender, item: Item) {
  const { db, store, isMine } = sender;
  if (item.removed) {
    const rows = (await isMine()) ? await db.savedRows([item.entry.id]) : null;
    const [earlier] = rows ?? [];
    if (earlier) await sendDeleted(sender, item, earlier);
    else if (rows) store.settle(item);
    return;
  }
  const now = store.find(item.entry.id);
  if (now && inOrder(now.entry) === inOrder(item.entry)) store.write({ ...now, refused: 1 });
}

async function sendItems(sender: Sender, ids: string[]): Promise<void> {
  const { db, store, isMine } = sender;
  if (!(await isMine())) return;
  // Read only now, because they may have been changed or deleted while it asked who is signed in.
  const items = store.items().filter((item) => ids.includes(item.entry.id));
  if (!items.length) return;
  items.forEach((item) => item.sent || store.write({ ...item, sent: 1 }));
  // Deleted ones are added too: once the id is taken, a first try that arrives late changes nothing.
  const rows = await db.addEntries(items.map(({ entry }) => entry));
  if (rows === 'refused') {
    const [only, ...others] = items;
    if (only && !others.length) return refuse(sender, only);
    for (const { entry } of items) await sendItems(sender, [entry.id]); // one bad entry holds up no other
    return;
  }
  for (const item of items) {
    const row = rows?.find(({ id }) => id === item.entry.id);
    try {
      if (row) await finish(sender, item, row);
    } catch {
      // There was no room to change the list. It stays for the next try, and the others go on.
    }
  }
}

async function sendAll(sender: Sender) {
  const { store } = sender;
  const done = new Set<string>();
  // Again for ones added meanwhile, and for corrections that became their own entries.
  for (;;) {
    const next = store.items().filter((item) => (!item.refused || item.removed) && !done.has(item.entry.id));
    if (!next.length || !navigator.onLine) return;
    const now = next.slice(0, MOST_AT_ONCE).map(({ entry }) => entry.id);
    now.forEach((id) => done.add(id));
    await sendItems(sender, now);
  }
}

export type Waiting = ReturnType<typeof waitingList>;

export function waitingList(db: Db, userId: string, onSaved: (entry: Entry) => void) {
  const prefix = prefixOf(userId);
  const store = storeFor(prefix);
  const { items, find, write, drop } = store;
  const sender = { db, store, onSaved, isMine: async () => (await db.userId()) === userId };
  const markLate = () => items().forEach((item) => item.late || write({ ...item, late: 1 }));
  /** The id now of an entry that waited under this one. */
  const idOf = (id: string) => store.moved.get(id) ?? id;
  const has = (id: string) => !!find(id) && !find(id)?.removed;

  return {
    raw: store.raw,
    subscribe: store.subscribe,
    has,
    idOf,
    /** An entry with the id it has now. Only a copy made while it waited can have an older one. */
    current<T extends NewEntry & { updated_at?: string }>(entry: T): T {
      return (entry.updated_at ?? NO_VERSION) === NO_VERSION ? { ...entry, id: idOf(entry.id) } : entry;
    },
    isRefused: (id: string) => !!find(id)?.refused,
    /** Adds all of them, or throws if there is no room. */
    add(entries: NewEntry[]) {
      const at = Date.now();
      try {
        entries.forEach((entry, i) =>
          write({ entry, at: at + i / 1000, tried: [], sent: 0, late: 0, refused: 0, removed: 0 }),
        );
      } catch (error) {
        entries.forEach(({ id }) => drop(id));
        throw error;
      }
    },
    drop,
    /** Corrects an entry. Returns the version another tab saved since `from`, if there is one. */
    edit(from: NewEntry, draft: Draft): Entry | undefined {
      const now = find(from.id);
      if (!now) return undefined;
      if (!isSaved(now.entry, from)) return { ...now.entry, updated_at: NO_VERSION };
      const corrected = { ...draftOf(draft), id: now.entry.id };
      write({ ...now, entry: corrected, tried: [...now.tried, draftOf(now.entry)], refused: 0 });
      return undefined;
    },
    /** Takes an entry off, and returns it as it was last. */
    remove(id: string) {
      const item = find(id);
      if (item?.sent) write({ ...item, removed: 1, refused: 0 });
      else if (item) drop(item.entry.id);
      return item?.entry;
    },
    /** Sends everything that waits, from one tab at a time. Resolves when it is done or takes long. */
    async send() {
      const sending = navigator.locks.request(prefix, () => sendAll(sender)).catch(() => {}); // what is left waits
      await Promise.race([sending, new Promise((resolve) => setTimeout(resolve, LATE_AFTER))]);
      markLate();
    },
  };
}
