// A month of entries, and every way to change them.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { describe } from './activities';
import { dateOf, daysIn, localDay, monthOf } from './day';
import type { Db, Draft, Entry, Problem } from './db';
import { draftOf, type NewEntry } from './entries';
import { shown, waitingList, type Waiting } from './waiting';

/** A message about the last change. */
export type Notice = {
  text: string;
  /** What it says instead once these entries are not waiting any more. */
  whenSaved?: { text: string; ids: string[] };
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
  return [...entries.filter(({ id }) => !ids.has(id)), ...here].sort(
    (a, b) => Number(time(a) > time(b)) - Number(time(a) < time(b)),
  );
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

  /** Shows an entry that was just saved, until they are loaded again. */
  const put = useCallback((saved: Entry) => {
    setRecent((before) => [saved, ...before.filter(({ id }) => id !== saved.id)]);
    setLoaded((before) =>
      before?.entries ? { ...before, entries: withAdded(before.entries, [saved], before.month) } : before,
    );
  }, []);

  /** Takes deleted entries off the screen, until the rest is loaded again. */
  const take = useCallback((ids: string[]) => {
    const others = (entries: Entry[]) => entries.filter(({ id }) => !ids.includes(id));
    setRecent(others);
    setLoaded((before) => (before?.entries ? { ...before, entries: others(before.entries) } : before));
  }, []);

  return {
    entries: loaded?.month === month ? loaded.entries : undefined,
    recent,
    put,
    take,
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

const REFUSED = 'This could not be saved. Check what you typed and try again.';
const NO_ROOM = 'Not saved: this device has no room left. Free some space and try again.';
const SAVING = { text: 'Saving…' };

/** The waiting list, and what it adds to and hides from what is loaded. Calls back with the deleted ones when some are off the list. */
function useWaiting(db: Db, userId: string, put: (saved: Entry) => void, onGone: (deleted: string[]) => void) {
  const list = useMemo(() => waitingList(db, userId, put), [db, userId, put]);
  const raw = useSyncExternalStore(list.subscribe, list.raw);
  useEffect(() => {
    const ids = () => {
      const { waiting, removed } = shown(list.raw());
      return { removed, all: [...idsOf(waiting), ...removed] };
    };
    let before = ids();
    return list.subscribe(() => {
      const now = ids();
      const isGone = (id: string) => !now.all.includes(id);
      if (before.all.some(isGone)) onGone(before.removed.filter(isGone)); // sent from here or from another tab
      before = now;
    });
  }, [list, onGone]);
  return { list, ...useMemo(() => shown(raw), [raw]) };
}

type Parts = { db: Db; list: Waiting; setNotice: (notice: Notice) => void; reload: () => void };

type Change = {
  /** Changes the waiting list. */
  keep: () => void;
  /** The saved entries to change. */
  ids: string[];
  deleted: boolean;
  done: Notice;
  /** Starts over, if there was no room. */
  again: () => void;
};

/** Deleting and putting back, for saved entries and for ones that still wait. */
function deleting({ db, list, setNotice, reload }: Parts) {
  /** Changes the waiting list, then the saved entries, and offers the same again for what failed. */
  async function change({ keep, ids, deleted, done, again }: Change) {
    setNotice(SAVING);
    const fail = (text: string, run: () => void) =>
      setNotice({ text, failed: true, action: { label: 'Try again', run } });
    try {
      keep();
    } catch {
      return fail(NO_ROOM, again);
    }
    const problem = ids.length ? await db.setDeleted(ids, deleted) : null;
    if (problem) fail(problem, () => void change({ keep: () => {}, ids, deleted, done, again }));
    else setNotice(done);
    reload();
    await list.send();
  }

  return function remove(copies: NewEntry[], text: string) {
    const entries = copies.map(list.current);
    const waited = entries.filter(({ id }) => list.has(id));
    let latest = waited; // another tab may have corrected them since
    const saved = idsOf(entries.filter((entry) => !waited.includes(entry)));
    // The database may have the old ids marked as deleted, so these get new ones.
    const putBack = () => list.add(latest.map((entry) => ({ ...draftOf(entry), id: crypto.randomUUID() })));
    const undo = () =>
      void change({ keep: putBack, ids: saved, deleted: false, done: { text: 'Put back' }, again: undo });
    const take = () => {
      latest = waited.map((entry) => list.remove(entry.id) ?? entry);
    };
    const done = { text, action: { label: 'Undo', run: undo } };
    void change({ keep: take, ids: saved, deleted: true, done, again: () => remove(copies, text) });
  };
}

/** Logging and correcting. Both return what went wrong, or null. Without a connection, new entries wait here. */
function saving({ db, list, setNotice, reload }: Parts, failedEdits: Map<string, Draft[]>) {
  const remove = deleting({ db, list, setNotice, reload });

  async function add(drafts: Draft[]): Promise<string | null> {
    const adding = drafts.map((draft) => ({ ...draft, id: crypto.randomUUID() }));
    const ids = idsOf(adding);
    try {
      list.add(adding);
    } catch {
      return NO_ROOM;
    }
    await list.send();
    if (ids.some(list.isRefused)) {
      ids.filter(list.has).forEach(list.drop);
      return REFUSED;
    }
    const logged = loggedText(drafts);
    setNotice({
      text: ids.some(list.has) ? `${loggedText(drafts, 'Kept')} on this device` : logged,
      whenSaved: { text: logged, ids },
      action: { label: 'Undo', run: () => remove(adding, 'Removed') },
    });
    return null;
  }

  async function changeWaiting(entry: Entry, draft: Draft): Promise<Problem | null> {
    try {
      const theirs = list.edit(entry, draft);
      if (theirs) return { theirs };
    } catch {
      return NO_ROOM;
    }
    await list.send();
    const id = list.idOf(entry.id);
    if (!list.isRefused(id)) return null;
    try {
      list.edit({ ...draft, id }, entry);
    } catch {
      return NO_ROOM; // it stays on the list as refused
    }
    return REFUSED;
  }

  async function changeSaved(entry: Entry, draft: Draft) {
    const tried = failedEdits.get(entry.id) ?? [];
    const problem = await db.changeEntry(entry, draft, [...tried, entry]);
    if (typeof problem === 'string') failedEdits.set(entry.id, [...tried, draft]);
    else if (!problem) failedEdits.delete(entry.id);
    return problem;
  }

  async function change(copy: Entry, draft: Draft): Promise<Problem | null> {
    const entry = list.current(copy);
    const waited = list.has(entry.id);
    const problem = await (waited ? changeWaiting : changeSaved)(entry, draft);
    if (problem) return problem;
    const text = `Saved ${draft.title}`;
    const kept = { text: 'Kept your change on this device', whenSaved: { text, ids: [entry.id] } };
    setNotice(waited && list.has(list.idOf(entry.id)) ? kept : { text });
    reload();
    return null;
  }

  return { add, change, remove: (entry: Entry) => remove([entry], `Deleted ${entry.title}`) };
}

export function useLog(db: Db, userId: string, month: string) {
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const { entries, recent, put, take, forget } = useEntries(db, month, version);
  const onGone = useCallback((deleted: string[]) => (take(deleted), reload()), [take, reload]);
  const { list, waiting, removed } = useWaiting(db, userId, put, onGone);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [failedEdits] = useState(() => new Map<string, Draft[]>());

  async function send(isBack: boolean) {
    await list.send();
    if (isBack) reload();
  }
  useSending(send, !!waiting.length || !!removed.length);

  const visible = (entry: Entry) => !removed.includes(entry.id);
  const waitingIds = idsOf(waiting);
  const { whenSaved } = notice ?? {};
  const isSaved = whenSaved && !whenSaved.ids.some((id) => waitingIds.includes(list.idOf(id)));
  return {
    /** Undefined while loading, null if it failed. */
    entries: entries && withAdded(entries.filter(visible), waiting, month),
    /** The ones that are only on this device so far. */
    waiting,
    recent: [...waiting].reverse().concat(recent.filter((e) => visible(e) && !waitingIds.includes(e.id))),
    notice: notice && isSaved ? { ...notice, text: whenSaved.text } : notice,
    setNotice,
    ...saving({ db, list, setNotice, reload }, failedEdits),
    reload,
    retry() {
      forget();
      reload();
    },
  };
}
