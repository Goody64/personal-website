// A month of entries, and every way to change them.
import { useEffect, useRef, useState } from 'react';
import { daysIn } from './day';
import type { Db, Draft, Entry, Problem } from './db';

/** A message about the last change. */
export type Notice = { text: string; failed?: boolean; undo?: () => void };
export type Log = ReturnType<typeof useLog>;

/** Loads the month, and recent entries for suggestions. A higher version loads them again. */
function useEntries(db: Db, month: string, version: number) {
  const [loaded, setLoaded] = useState<{ month: string; entries: Entry[] | null }>();
  const [recent, setRecent] = useState<Entry[]>([]);

  useEffect(() => {
    let current = true;
    const first = `${month}-01`;
    void db.entriesBetween(first, daysIn(month).at(-1) ?? first).then((entries) => {
      if (current) setLoaded({ month, entries });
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

  const entries = loaded?.month === month ? loaded.entries : undefined;
  return {
    entries,
    recent,
    /** Counts new entries at once, so tapping "next episode" twice never logs the same one twice. */
    addRecent: (added: Entry[]) => setRecent((before) => [...added, ...before]),
    forget: () => setLoaded(undefined),
  };
}

export function useLog(db: Db, month: string) {
  const [version, setVersion] = useState(0);
  const { entries, recent, addRecent, forget } = useEntries(db, month, version);
  const [notice, setNotice] = useState<Notice | null>(null);
  const unsaved = useRef<{ key: string; entries: (Draft & { id: string })[] }>(null);

  const reload = () => setVersion((v) => v + 1);

  async function setDeleted(ids: string[], deleted: boolean, text: string) {
    const problem = await db.setDeleted(ids, deleted);
    if (problem) setNotice({ text: problem, failed: true });
    else setNotice({ text, undo: () => void setDeleted(ids, !deleted, deleted ? 'Put back' : 'Removed') });
    reload();
  }

  /** Trying the same entries again reuses their ids, so a save whose answer was lost is never doubled. */
  async function add(drafts: Draft[]): Promise<string | null> {
    const key = JSON.stringify(drafts);
    if (unsaved.current?.key !== key) {
      unsaved.current = { key, entries: drafts.map((draft) => ({ ...draft, id: crypto.randomUUID() })) };
    }
    const { entries: adding } = unsaved.current;
    const problem = await db.addEntries(adding);
    if (problem) return problem;
    unsaved.current = null;
    addRecent(adding.map((entry) => ({ ...entry, updated_at: '' })));
    const title = drafts[0]?.title ?? '';
    const what = drafts.length > 1 ? `${drafts.length} episodes of ${title}` : title;
    const ids = adding.map(({ id }) => id);
    setNotice({ text: `Logged ${what}`, undo: () => void setDeleted(ids, true, 'Removed') });
    reload();
    return null;
  }

  async function change(entry: Entry, draft: Draft): Promise<Problem | null> {
    const problem = await db.changeEntry(entry, draft);
    if (problem) return problem;
    setNotice({ text: `Saved ${draft.title}` });
    reload();
    return null;
  }

  return {
    /** Undefined while loading, null if it failed. */
    entries,
    recent,
    notice,
    setNotice,
    add,
    change,
    remove: (entry: Entry) => setDeleted([entry.id], true, `Deleted ${entry.title}`),
    reload,
    retry() {
      forget();
      reload();
    },
  };
}
