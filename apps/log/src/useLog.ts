// A month of entries, and every way to change them.
import { useEffect, useState, type RefObject } from 'react';
import { describe } from './activities';
import { dateOf, daysIn, localDay } from './day';
import type { Db, Draft, Entry, Problem } from './db';

/** A message about the last change. */
export type Notice = { text: string; failed?: boolean; action?: { label: string; run: () => void } };
/** New entries whose save failed. They may be in the database all the same. */
export type Lost = RefObject<{ key: string; entries: (Draft & { id: string })[] } | null>;
export type Log = ReturnType<typeof useLog>;

const idsOf = (entries: { id: string }[]) => entries.map(({ id }) => id);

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

/** What a new entry says once it is logged, with the day unless that is today. */
function loggedText(drafts: Draft[]) {
  const [first] = drafts;
  if (!first) return '';
  const many = drafts.length > 1 ? `${drafts.length} episodes of ${first.title}` : '';
  const episode = first.type === 'tv' && describe(first);
  const day = dateOf(first.date).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
  const when = first.date === localDay(new Date()) ? '' : ` for ${day}`;
  return `Logged ${many || first.title}${!many && episode ? ` (${episode})` : ''}${when}`;
}

export function useLog(db: Db, month: string) {
  const [version, setVersion] = useState(0);
  const { entries, recent, addRecent, forget } = useEntries(db, month, version);
  const [notice, setNotice] = useState<Notice | null>(null);

  const reload = () => setVersion((v) => v + 1);

  async function setDeleted(ids: string[], deleted: boolean, text: string) {
    setNotice({ text: 'Saving…' });
    const problem = await db.setDeleted(ids, deleted);
    const again = () => void setDeleted(ids, deleted, text);
    const undo = () => void setDeleted(ids, false, 'Put back');
    if (problem) setNotice({ text: problem, failed: true, action: { label: 'Try again', run: again } });
    else setNotice({ text, action: deleted ? { label: 'Undo', run: undo } : undefined });
    reload();
  }

  /**
   * Adds entries. `lost` remembers a try that failed, which may still have been saved: trying the
   * same again reuses its ids, and a corrected form takes back the first try, so nothing doubles.
   */
  async function add(drafts: Draft[], lost: Lost, correcting = false): Promise<string | null> {
    const key = JSON.stringify(drafts);
    const before = lost.current;
    if (correcting && before && before.key !== key) {
      const problem = await db.setDeleted(idsOf(before.entries), true);
      if (problem) return problem;
    }
    const adding =
      before?.key === key ? before.entries : drafts.map((draft) => ({ ...draft, id: crypto.randomUUID() }));
    const problem = await db.addEntries(adding);
    lost.current = problem ? { key, entries: adding } : null;
    if (problem) return problem;
    addRecent(adding.map((entry) => ({ ...entry, updated_at: '' })));
    const undo = () => void setDeleted(idsOf(adding), true, 'Removed');
    setNotice({ text: loggedText(drafts), action: { label: 'Undo', run: undo } });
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
