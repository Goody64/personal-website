// Downloads every entry as one file, for the person to keep.
import { useState } from 'react';
import { localDay } from './day';
import type { Db } from './db';
import { isSaved, type FullEntry, type NewEntry } from './entries';
import { counted } from './groups';
import { whileWaiting, type Item } from './waiting';

type Exported = NewEntry & { created_at?: string; not_saved_yet?: true };

/**
 * What to export for an entry that waits here, given what the database has under its id. The same as
 * sending it would give, except that one deleted on another device is still in the file.
 */
function versions({ entry, tried, removed }: Item, row: FullEntry | undefined): Exported[] {
  const mine: Exported[] = removed ? [] : [{ ...entry, not_saved_yet: true }];
  if (!row) return mine;
  if (!removed && (isSaved(entry, row) || !tried.length)) return [row];
  if ([entry, ...tried].some((each) => isSaved(each, row))) return mine;
  return [row, ...mine.map((each) => ({ ...each, id: crypto.randomUUID() }))]; // another device changed it: both are kept
}

/** Every entry, also what is only on this device so far. Null if not all of them could be loaded. */
const everyEntry = (db: Db, userId: string) =>
  whileWaiting(userId, async (items) => {
    const saved = await db.allEntries();
    if (!saved || (await db.userId()) !== userId) return null;
    const rows = new Map(saved.map((row) => [row.id, row]));
    const here = items.flatMap((item) => versions(item, rows.get(item.entry.id)));
    items.forEach(({ entry }) => rows.delete(entry.id));
    const time = (entry: Exported) =>
      `${entry.date} ${entry.start_time?.slice(0, 5) ?? '~'} ${entry.created_at ?? '~'}`; // unknown comes last
    return [...rows.values(), ...here].sort((a, b) => Number(time(a) > time(b)) - Number(time(a) < time(b)));
  });

let lastUrl = '';
function download(name: string, content: unknown) {
  URL.revokeObjectURL(lastUrl); // not sooner, because a browser can ask first and read it much later
  lastUrl = URL.createObjectURL(new Blob([JSON.stringify(content, null, 2)], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: lastUrl, download: name }).click();
}

export function Export({ db, userId }: { db: Db; userId: string }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');

  async function save() {
    if (busy) return;
    setBusy(true);
    setResult('');
    const entries = await everyEntry(db, userId).catch(() => null);
    if (entries) download(`life-log-${localDay(new Date())}.json`, { exported_at: new Date().toISOString(), entries });
    setResult(entries ? `Exported ${counted(entries.length)}` : 'Not exported. Check your connection.');
    setBusy(false);
  }

  return (
    <>
      <p role="status">{result}</p>
      <button type="button" aria-disabled={busy} onClick={save}>
        {busy ? 'Exporting…' : 'Export'}
      </button>
    </>
  );
}
