// What is loaded from the database: a month for the calendar, or everything for the library.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { keepCopy, readCopy, type Copy } from './copy';
import { daysIn, monthOf } from './day';
import type { Db, Entry } from './db';

/** Instead of a month, for the library. */
export const EVERYTHING = 'everything';
const isIn = (month: string, { date }: Entry) => month === EVERYTHING || monthOf(date) === month;

/** A month's entries with others put in, replacing older copies, in the order the database gives. */
export function withAdded(entries: Entry[], added: Entry[], month: string) {
  const ids = new Set(added.map(({ id }) => id));
  const here = added.filter((entry) => isIn(month, entry));
  const time = (entry: Entry) => `${entry.date} ${entry.start_time ?? '~'}`; // without a time comes last
  return [...entries.filter(({ id }) => !ids.has(id)), ...here].sort(
    (a, b) => Number(time(a) > time(b)) - Number(time(a) < time(b)),
  );
}

export type Loaded = { month: string; entries: Entry[] };
/** Once everything is loaded, every month is there too. */
const covers = (loaded: Loaded | undefined, month: string): loaded is Loaded =>
  loaded?.month === month || loaded?.month === EVERYTHING;

/** What is kept after a month was loaded. */
function updated(before: Loaded | undefined, month: string, entries: Entry[]): Loaded {
  if (month === EVERYTHING || before?.month !== EVERYTHING) return { month, entries };
  const others = before.entries.filter((entry) => !isIn(month, entry));
  return { month: EVERYTHING, entries: withAdded(others, entries, EVERYTHING) };
}

const load = (db: Db, month: string) => {
  const days = month === EVERYTHING ? ['0001-01-01', '9999-12-31'] : daysIn(month);
  return db.entriesBetween(days[0] ?? '', days.at(-1) ?? '');
};

/** Loads everything once per visit, after the month on screen, so the whole copy is brought up to date. */
function useRest(db: Db, version: number, isNeeded: boolean, onLoaded: (month: string, entries: Entry[]) => void) {
  useEffect(() => {
    if (!isNeeded) return;
    let current = true;
    void load(db, EVERYTHING).then((entries) => {
      if (current && entries) onLoaded(EVERYTHING, entries);
    });
    return () => {
      current = false;
    };
  }, [db, version, isNeeded, onLoaded]);
}

const NONE: Entry[] = []; // always the same one, so nothing is drawn or kept again for it

/** Entries logged last, for suggestions. */
function useRecent(db: Db, version: number) {
  const [recent, setRecent] = useState<Entry[]>(); // undefined until they are known, since there can be none
  const [isOld, setIsOld] = useState(false);
  const [tried, setTried] = useState<number>();
  useEffect(() => {
    let current = true;
    void db.recentEntries().then((entries) => {
      if (!current) return;
      setIsOld(!entries);
      setTried(version);
      if (entries) setRecent(entries); // without them there are only fewer suggestions
    });
    return () => {
      current = false;
    };
  }, [db, version]);
  return { recent: recent ?? NONE, setRecent, isOld: isOld && !!recent?.length, isLoading: tried !== version };
}

/** Reads the copy on this device once, and writes it whenever all of it is known. Returns whether it was read. */
function useCopy(userId: string, loaded: Loaded | undefined, recent: Entry[], onRead: (copy: Copy) => void) {
  const [isRead, setIsRead] = useState(false);
  useEffect(() => {
    let current = true;
    void readCopy(userId).then((copy) => {
      if (!current) return;
      if (copy) onRead(copy);
      setIsRead(true);
    });
    return () => {
      current = false;
    };
  }, [userId, onRead]);
  useEffect(() => {
    if (loaded?.month === EVERYTHING) void keepCopy(userId, { loaded, recent });
  }, [userId, loaded, recent]);
  return isRead;
}

/**
 * Loads the month, and recent entries for suggestions. A higher version loads them again. Until
 * then it shows the copy on this device.
 */
export function useLoaded(db: Db, userId: string, month: string, version: number) {
  const [loaded, setLoaded] = useState<Loaded>();
  /** What came from the database on this visit: nothing yet, a month, or everything. */
  const [fresh, setFresh] = useState<string>();
  const [failed, setFailed] = useState<string>();
  const [tried, setTried] = useState<number>();
  const { recent, setRecent, ...last } = useRecent(db, version);

  const show = useCallback((of: string, entries: Entry[]) => {
    setLoaded((before) => updated(before, of, entries));
    setFresh((before) => (before === EVERYTHING ? before : of));
  }, []);
  useEffect(() => {
    let current = true;
    void load(db, month).then((entries) => {
      if (!current) return;
      setFailed(entries ? undefined : month);
      setTried(version);
      if (entries) show(month, entries); // otherwise what is there stays
    });
    return () => {
      current = false;
    };
  }, [db, month, version, show]);
  useRest(db, version, !!fresh && fresh !== EVERYTHING && month !== EVERYTHING, show);

  const onRead = useCallback(
    (copy: Copy) => {
      // What was loaded meanwhile is newer.
      setLoaded((now) => (now ? updated(copy.loaded, now.month, now.entries) : copy.loaded));
      setRecent((now) => now ?? copy.recent);
    },
    [setRecent],
  );
  const isCopyRead = useCopy(userId, loaded, recent, onRead);

  /** Shows an entry that was just saved, until they are loaded again. Only a new one was logged last. */
  const put = useCallback(
    (saved: Entry, isNew = false) => {
      setRecent((before) => {
        if (isNew) return [saved, ...(before ?? []).filter(({ id }) => id !== saved.id)];
        return before?.map((entry) => (entry.id === saved.id ? saved : entry));
      });
      setLoaded((before) => before && { ...before, entries: withAdded(before.entries, [saved], before.month) });
    },
    [setRecent],
  );

  /** Takes deleted entries off the screen, until the rest is loaded again. */
  const take = useCallback(
    (ids: string[]) => {
      const others = (entries: Entry[]) => entries.filter(({ id }) => !ids.includes(id));
      setRecent((before) => before && others(before));
      setLoaded((before) => before && { ...before, entries: others(before.entries) });
    },
    [setRecent],
  );

  const entries = useMemo(() => {
    if (covers(loaded, month)) return loaded.entries.filter((entry) => isIn(month, entry));
    return failed === month && isCopyRead ? null : undefined;
  }, [loaded, failed, month, isCopyRead]);

  /** The last try to load them failed, so they may have changed elsewhere since. */
  const isOld = !!entries && (!!failed || last.isOld);
  const isRefreshing = isOld && (tried !== version || last.isLoading);
  return { entries, isOld, isRefreshing, recent, put, take, forget: () => setFailed(undefined) };
}
