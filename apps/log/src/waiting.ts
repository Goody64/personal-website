// New entries wait here, on this device, until the database has them.
import type { Db, Draft, Entry } from './db';
import { draftOf, inOrder, isSaved, type NewEntry, type SavedRow } from './entries';

/** `tried` holds earlier versions, which may have been saved without an answer coming back. */
type Item = { entry: NewEntry; tried: Draft[]; removed?: true };
/** Older than any version in the database, so an edit always looks at what is saved first. */
const NO_VERSION = '-infinity';

const keyOf = (userId: string) => `log-waiting-${userId}`;
const read = (key: string) => JSON.parse(localStorage.getItem(key) ?? '[]') as Item[];

/** How many entries are still waiting, including deletions that have not been sent. */
export const waitingCount = (userId: string) => read(keyOf(userId)).length;

/** The entries to show and the ids to hide, from what `raw` returned. */
export function shown(raw: string) {
  const items = JSON.parse(raw) as Item[];
  return {
    waiting: items
      .filter((item) => !item.removed)
      .map(({ entry }): Entry => ({ ...entry, updated_at: NO_VERSION, waiting: true })),
    removed: items.filter((item) => item.removed).map(({ entry }) => entry.id),
  };
}

type Store = ReturnType<typeof storeFor>;

/** The list as it is kept in the browser. Every change reads it again, as other tabs change it too. */
function storeFor(key: string) {
  const listeners = new Set<() => void>();

  function write(items: Item[]) {
    if (items.length) localStorage.setItem(key, JSON.stringify(items));
    else localStorage.removeItem(key);
    listeners.forEach((listener) => listener());
  }
  const replace = (id: string, by: (item: Item) => Item[]) =>
    write(read(key).flatMap((item) => (item.entry.id === id ? by(item) : [item])));
  const content = ({ entry, removed }: Item) => inOrder([entry, removed]);

  return {
    read: () => read(key),
    write,
    replace,
    /** Takes an item off the list, unless it was changed while it was being sent. */
    settle: (sent: Item) => replace(sent.entry.id, (now) => (content(now) === content(sent) ? [] : [now])),
    raw: () => localStorage.getItem(key) ?? '[]',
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

/** Deals with an entry the database has. Returns it if it should be shown. */
async function finish(db: Db, store: Store, item: Item, row: SavedRow): Promise<Entry | undefined> {
  const { entry, tried } = item;
  if (!tried.length || (!row.deleted_at && isSaved(entry, row))) {
    store.settle(item);
    return row.deleted_at ? undefined : row;
  }
  if (!row.deleted_at && tried.some((each) => isSaved(each, row))) {
    const draft = draftOf(entry);
    if (await db.changeEntry(row, draft)) return undefined; // stays on the list for the next try
    store.settle(item);
    return { ...row, ...draft, updated_at: NO_VERSION };
  }
  // Another device changed or deleted the first version, so the correction becomes its own entry.
  store.replace(entry.id, (now) => [{ ...now, entry: { ...now.entry, id: crypto.randomUUID() }, tried: [] }]);
  return undefined;
}

/** What was saved, and the ids of entries the database refused. */
type Sent = { saved: Entry[]; refused: string[] };
const together = (parts: Sent[]): Sent => ({
  saved: parts.flatMap(({ saved }) => saved),
  refused: parts.flatMap(({ refused }) => refused),
});

async function sendItems(db: Db, store: Store, items: Item[]): Promise<Sent> {
  if (!items.length) return together([]);
  const rows = await db.addEntries(items.map(({ entry }) => entry));
  if (rows === 'refused') {
    if (items.length === 1) return { saved: [], refused: items.map(({ entry }) => entry.id) };
    const parts = [];
    for (const item of items) parts.push(await sendItems(db, store, [item])); // one bad entry holds up no other
    return together(parts);
  }
  const saved = [];
  for (const item of items) {
    const row = rows?.find(({ id }) => id === item.entry.id);
    const entry = row && (await finish(db, store, item, row));
    if (entry) saved.push(entry);
  }
  return { saved, refused: [] };
}

async function sendAll(db: Db, store: Store, userId: string): Promise<Sent> {
  const items = store.read();
  if (!items.length || !navigator.onLine || (await db.userId()) !== userId) return together([]);
  const removed = items.filter((item) => item.removed);
  if (removed.length) {
    const ids = removed.map(({ entry }) => entry.id);
    if (await db.setDeleted(ids, true)) return together([]);
    removed.forEach(store.settle);
  }
  const first = await sendItems(
    db,
    store,
    items.filter((item) => !item.removed),
  );
  // Ones added meanwhile, and corrections that became their own entries.
  const isNew = (item: Item) => !item.removed && !items.some(({ entry }) => entry.id === item.entry.id);
  return together([first, await sendItems(db, store, store.read().filter(isNew))]);
}

export type Waiting = ReturnType<typeof waitingList>;

export function waitingList(db: Db, userId: string) {
  const key = keyOf(userId);
  const store = storeFor(key);
  const { read: items, write, replace } = store;
  return {
    raw: store.raw,
    subscribe: store.subscribe,
    has: (id: string) => items().some((item) => item.entry.id === id && !item.removed),
    add: (entries: NewEntry[]) => write([...items(), ...entries.map((entry) => ({ entry, tried: [] }))]),
    /** Takes entries off the list as if they were never added. Only for ones the database refused. */
    drop: (ids: string[]) => write(items().filter(({ entry }) => !ids.includes(entry.id))),
    edit: (id: string, draft: Draft) =>
      replace(id, ({ entry, tried }) => [{ entry: { ...draftOf(draft), id }, tried: [...tried, draftOf(entry)] }]),
    /** Deletes entries. They stay on the list, because the database may have them after all. */
    remove: (ids: string[]) =>
      write(items().map((item) => (ids.includes(item.entry.id) ? { ...item, removed: true } : item))),
    /** Sends everything that waits. Only one tab sends at a time. */
    send: () => navigator.locks.request(key, () => sendAll(db, store, userId)),
  };
}
