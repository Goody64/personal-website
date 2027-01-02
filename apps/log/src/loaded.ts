// What is loaded from the database: a month for the calendar, or everything for the library.
import { useCallback, useEffect, useMemo, useState } from 'react';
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

type Loaded = { month: string; entries: Entry[] };
/** Once everything is loaded, every month is there too. */
const covers = (loaded: Loaded | undefined, month: string): loaded is Loaded =>
  loaded?.month === month || loaded?.month === EVERYTHING;

/** What is kept after a month was loaded. */
function updated(before: Loaded | undefined, month: string, entries: Entry[]): Loaded {
  if (month === EVERYTHING || before?.month !== EVERYTHING) return { month, entries };
  const others = before.entries.filter((entry) => !isIn(month, entry));
  return { month: EVERYTHING, entries: withAdded(others, entries, EVERYTHING) };
}

/** Loads the month, and recent entries for suggestions. A higher version loads them again. */
export function useLoaded(db: Db, month: string, version: number) {
  const [loaded, setLoaded] = useState<Loaded>();
  const [failed, setFailed] = useState<string>();
  const [recent, setRecent] = useState<Entry[]>([]);

  useEffect(() => {
    let current = true;
    const days = month === EVERYTHING ? ['0001-01-01', '9999-12-31'] : daysIn(month);
    void db.entriesBetween(days[0] ?? '', days.at(-1) ?? '').then((entries) => {
      if (!current) return;
      setFailed(entries ? undefined : month);
      if (entries) setLoaded((before) => updated(before, month, entries)); // otherwise what is there stays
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

  /** Shows an entry that was just saved, until they are loaded again. Only a new one was logged last. */
  const put = useCallback((saved: Entry, isNew = false) => {
    setRecent((before) => {
      if (isNew) return [saved, ...before.filter(({ id }) => id !== saved.id)];
      return before.map((entry) => (entry.id === saved.id ? saved : entry));
    });
    setLoaded((before) => before && { ...before, entries: withAdded(before.entries, [saved], before.month) });
  }, []);

  /** Takes deleted entries off the screen, until the rest is loaded again. */
  const take = useCallback((ids: string[]) => {
    const others = (entries: Entry[]) => entries.filter(({ id }) => !ids.includes(id));
    setRecent(others);
    setLoaded((before) => before && { ...before, entries: others(before.entries) });
  }, []);

  const entries = useMemo(() => {
    if (covers(loaded, month)) return loaded.entries.filter((entry) => isIn(month, entry));
    return failed === month ? null : undefined;
  }, [loaded, failed, month]);

  return { entries, recent, put, take, forget: () => setFailed(undefined) };
}
