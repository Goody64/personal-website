// A month of entries, and every way to change them.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { describe } from './activities';
import { dateOf, daysIn, localDay, monthOf } from './day';
import type { Db, Draft, Entry, Problem } from './db';
import { draftOf, type NewEntry } from './entries';
import { shown, waitingList, type Waiting } from './waiting';

/** A message about the last change. */
export type Notice = {
  text: string;
  /** What it says instead once nothing is waiting any more. */
  whenSaved?: string;
  failed?: boolean;
  action?: { label: string; run: () => void };
};
export type Log = ReturnType<typeof useLog>;

const idsOf = (entries: { id: string }[]) => entries.map(({ id }) => id);
/** A month's entries with others put in, replacing older copies, in the order the database gives. */
function withAdded(entries: Entry[], added: Entry[], month: string) {
  const ids = new Set(idsOf(added));
  const here = added.filter(({ date }) => monthOf(date) === month);
  const time = (entry: Entry) => entry.start_time ?? '~'; // without a time comes last
  return [...entries.filter(({ id }) => !ids.has(id)), ...here].sort((a, b) => time(a).localeCompare(time(b)));
}

/** Loads the month, and recent entries for suggestions. A higher version loads them again. */
function useEntries(db: Db, month: string, version: number) {
  const [loaded, setLoaded] = useState<{ month: string; entries: Entry[] | null }>();
  const [recent, setRecent] = useState<Entry[]>([]);

  useEffect(() => {
    let current = true;
    const first = `${month}-01`;
    void db.entriesBetween(first, daysIn(month).at(-1) ?? first).then((entries) => {
      // A month that is already on screen stays there when it cannot be loaded again.
      if (current) setLoaded((before) => (!entries && before?.month === month ? before : { month, entries }));
    });
    return () => {
      current = false;
    };
  }, [db, month, version]);

  useEffect(() => {
    let current = true;
    void db.recentEntries().then((entries) => {
      if (current && entries) setRecent(entries); // without them there are only fewer suggestions
    });
    return () => {
      current = false;
    };
  }, [db, version]);

  return {
    entries: loaded?.month === month ? loaded.entries : undefined,
    recent,
    /** Shows entries that were just saved, until they are loaded again. */
    put(saved: Entry[]) {
      setRecent((before) => [...saved, ...before.filter(({ id }) => !idsOf(saved).includes(id))]);
      setLoaded((before) => {
        if (!before?.entries) return before;
        return { ...before, entries: withAdded(before.entries, saved, before.month) };
      });
    },
    forget: () => setLoaded(undefined),
  };
}

/** Sends now, when the connection or the person comes back, and now and then while entries wait. */
function useSending(send: (isBack: boolean) => Promise<void>, waits: boolean) {
  const latest = useRef(send);
  useEffect(() => {
    latest.current = send;
  });
  useEffect(() => {
    const back = () => void latest.current(true);
    const seen = () => document.visibilityState === 'visible' && void latest.current(false);
    seen();
    window.addEventListener('online', back);
    document.addEventListener('visibilitychange', seen);
    return () => {
      window.removeEventListener('online', back);
      document.removeEventListener('visibilitychange', seen);
    };
  }, []);
  useEffect(() => {
    if (!waits) return;
    const timer = setInterval(() => void latest.current(false), 30_000);
    return () => clearInterval(timer);
  }, [waits]);
}

/** What a new entry says once it is logged, with the day unless that is today. */
function loggedText(drafts: Draft[], verb = 'Logged') {
  const [first] = drafts;
  if (!first) return '';
  const many = drafts.length > 1 ? `${drafts.length} episodes of ${first.title}` : '';
  const episode = first.type === 'tv' && describe(first);
  const day = dateOf(first.date).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
  const when = first.date === localDay(new Date()) ? '' : ` for ${day}`;
  return `${verb} ${many || first.title}${!many && episode ? ` (${episode})` : ''}${when}`;
}

const NOT_SAVED_YET = 'Not saved yet. It is kept on this device and sends itself.';
const REFUSED = 'This could not be saved. Check what you typed and try again.';
const NO_ROOM = 'Not saved. This device has no room left to keep it.';
const SAVING = { text: 'Saving…' };

/** The waiting list, and what it adds to and hides from what is loaded. */
function useWaiting(db: Db, userId: string) {
  const list = useMemo(() => waitingList(db, userId), [db, userId]);
  const raw = useSyncExternalStore(list.subscribe, list.raw);
  return { list, ...useMemo(() => shown(raw), [raw]) };
}

/** Changes the waiting list and sends it. If the database refuses the change, it is taken back. */
async function keepAndSend(list: Waiting, ids: string[], keep: () => void, takeBack: () => void) {
  try {
    keep();
  } catch {
    return { problem: NO_ROOM, saved: [] };
  }
  const { saved, refused } = await list.send();
  const problem = refused.some((id) => ids.includes(id)) ? REFUSED : null;
  if (problem) takeBack();
  return { problem, saved };
}

type Parts = {
  db: Db;
  list: Waiting;
  put: (saved: Entry[]) => void;
  setNotice: (notice: Notice) => void;
  reload: () => void;
};

/** Deleting and putting back, for saved entries and for ones that still wait. */
function deleting({ db, list, setNotice, reload }: Parts) {
  const change = (ids: string[], deleted: boolean) => (ids.length ? db.setDeleted(ids, deleted) : null);

  async function putBack(waited: NewEntry[], saved: NewEntry[]) {
    setNotice(SAVING);
    // The database may have the old ids marked as deleted, so these get new ones.
    list.add(waited.map((entry) => ({ ...draftOf(entry), id: crypto.randomUUID() })));
    const problem = await change(idsOf(saved), false);
    const again = { label: 'Try again', run: () => void putBack([], saved) };
    setNotice(problem ? { text: problem, failed: true, action: again } : { text: 'Put back' });
    await list.send();
    reload();
  }

  return async function remove(entries: NewEntry[], text: string) {
    setNotice(SAVING);
    const waited = entries.filter(({ id }) => list.has(id));
    const saved = entries.filter((entry) => !waited.includes(entry));
    list.remove(idsOf(waited));
    const problem = await change(idsOf(saved), true);
    const again = { label: 'Try again', run: () => void remove(saved, text) };
    const undo = { label: 'Undo', run: () => void putBack(waited, saved) };
    setNotice(problem ? { text: problem, failed: true, action: again } : { text, action: undo });
    await list.send();
    reload();
  };
}

/** Logging and correcting. Both return what went wrong, or null. Without a connection, new entries wait here. */
function saving({ db, list, put, setNotice, reload }: Parts, failedEdits: Map<string, Draft[]>) {
  const remove = deleting({ db, list, put, setNotice, reload });

  async function add(drafts: Draft[]): Promise<string | null> {
    const adding = drafts.map((draft) => ({ ...draft, id: crypto.randomUUID() }));
    const ids = idsOf(adding);
    const keep = () => list.add(adding);
    const { problem, saved } = await keepAndSend(list, ids, keep, () => list.drop(ids));
    put(saved);
    if (problem) return problem;
    const waits = ids.some(list.has);
    setNotice({
      text: waits ? `${loggedText(drafts, 'Kept')}. ${NOT_SAVED_YET}` : loggedText(drafts),
      whenSaved: loggedText(drafts),
      action: { label: 'Undo', run: () => void remove(adding, 'Removed') },
    });
    if (!waits) reload();
    return null;
  }

  async function changeWaiting(entry: Entry, draft: Draft) {
    const keep = () => list.edit(entry.id, draft);
    const { problem, saved } = await keepAndSend(list, [entry.id], keep, () => list.edit(entry.id, entry));
    put(saved);
    return problem;
  }

  async function changeSaved(entry: Entry, draft: Draft) {
    const tried = failedEdits.get(entry.id) ?? [];
    const problem = await db.changeEntry(entry, draft, [...tried, entry]);
    if (typeof problem === 'string') failedEdits.set(entry.id, [...tried, draft]);
    else if (!problem) failedEdits.delete(entry.id);
    return problem;
  }

  async function change(entry: Entry, draft: Draft): Promise<Problem | null> {
    const problem = await (list.has(entry.id) ? changeWaiting : changeSaved)(entry, draft);
    if (problem) return problem;
    const text = `Saved ${draft.title}`;
    setNotice({ text: list.has(entry.id) ? NOT_SAVED_YET : text, whenSaved: text });
    reload();
    return null;
  }

  return { add, change, remove: (entry: Entry) => remove([entry], `Deleted ${entry.title}`) };
}

export function useLog(db: Db, userId: string, month: string) {
  const [version, setVersion] = useState(0);
  const { entries, recent, put, forget } = useEntries(db, month, version);
  const { list, waiting, removed } = useWaiting(db, userId);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [failedEdits] = useState(() => new Map<string, Draft[]>());
  const reload = () => setVersion((v) => v + 1);

  async function send(isBack: boolean) {
    const before = list.raw();
    put((await list.send()).saved);
    if (isBack || list.raw() !== before) reload();
  }
  useSending(send, !!waiting.length || !!removed.length);

  const visible = (entry: Entry) => !removed.includes(entry.id);
  const waitingIds = idsOf(waiting);
  return {
    /** Undefined while loading, null if it failed. */
    entries: entries && withAdded(entries.filter(visible), waiting, month),
    /** The ones that are only on this device so far. */
    waiting,
    recent: [...waiting].reverse().concat(recent.filter((e) => visible(e) && !waitingIds.includes(e.id))),
    notice: notice?.whenSaved && !waiting.length ? { ...notice, text: notice.whenSaved } : notice,
    setNotice,
    ...saving({ db, list, put, setNotice, reload }, failedEdits),
    reload,
    retry() {
      forget();
      reload();
    },
  };
}
