// Loading and changing entries in the database.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Details } from './activities';

/** What a person can set on an entry. */
export type Draft = {
  type: string;
  title: string;
  date: string;
  start_time: string | null;
  notes: string;
  details: Details;
};
export type NewEntry = Draft & { id: string };
/** `waiting` is set when it could not be saved yet, or when the database turned it down. */
export type Entry = NewEntry & { updated_at: string; waiting?: 'late' | 'refused' | undefined };
/** `old_id` is the one it had in the first life log. */
export type FullEntry = Entry & { created_at: string; old_id: string | null };
export type SavedRow = Entry & { deleted_at: string | null };
const COLUMNS = 'id, type, title, date, start_time, notes, details, updated_at';
const PAGE = 1000; // the most rows the database returns at once

const NOT_SAVED = 'Not saved. Check your connection and try again.';
/** What stopped a change: a message, or the version another device saved first. */
export type Problem = string | { theirs: Entry };

/** Loads a page at a time. */
async function entriesBetween(client: SupabaseClient, first: string, last: string): Promise<Entry[] | null> {
  const all: Entry[] = [];
  // Once each, because one added elsewhere meanwhile moves the last one on to the next page.
  const each = () => [...new Map(all.map((entry) => [entry.id, entry])).values()];
  for (;;) {
    const { data, error } = await client
      .from('entries')
      .select(COLUMNS)
      .gte('date', first)
      .lte('date', last)
      .is('deleted_at', null)
      .order('date')
      .order('start_time')
      .order('created_at')
      .order('id')
      .range(all.length, all.length + PAGE - 1);
    if (error) return null;
    all.push(...data);
    if (data.length < PAGE) return each();
  }
}

/** Every entry with all that is kept about it, in no order. Null if any could not be loaded. */
async function allEntries(client: SupabaseClient): Promise<FullEntry[] | null> {
  const all: FullEntry[] = [];
  for (;;) {
    // By id, so one deleted or moved elsewhere meanwhile cannot make this skip another.
    const { data, error } = await client
      .from('entries')
      .select(`${COLUMNS}, created_at, old_id`)
      .is('deleted_at', null)
      .gt('id', all.at(-1)?.id ?? '00000000-0000-0000-0000-000000000000')
      .order('id')
      .limit(PAGE);
    if (error) return null;
    all.push(...data);
    if (!data.length) return all; // a server can return fewer than were asked for
  }
}

/** Deleting only marks the entries, so it can be undone. */
async function setDeleted(client: SupabaseClient, ids: string[], deleted: boolean): Promise<string | null> {
  const deleted_at = deleted ? new Date().toISOString() : null;
  const { error } = await client.from('entries').update({ deleted_at }).in('id', ids);
  return error ? NOT_SAVED : null;
}

/** The same text for the same content, whatever order its keys are in. */
export const inOrder = (value: unknown) =>
  JSON.stringify(value, (_key, part: unknown) =>
    part && typeof part === 'object' && !Array.isArray(part) ? Object.fromEntries(Object.entries(part).sort()) : part,
  );

/** Only what a person can set, without the id and the rest. */
export const draftOf = ({ type, title, date, start_time, notes, details }: Draft): Draft => ({
  type,
  title,
  date,
  start_time,
  notes,
  details,
});
const content = (each: Draft) => inOrder({ ...draftOf(each), start_time: each.start_time?.slice(0, 5) ?? null });

/** Whether the database already has this content, so only the answer to an earlier try was lost. */
export const isSaved = (draft: Draft, saved: Draft) => content(draft) === content(saved);

/** The database turned the values down, so sending them again cannot help. */
const isRefused = ({ code }: { code: string }) => /^2[23]/.test(code);

/** These entries as they are saved, deleted ones too. Null if they could not be loaded. */
async function savedRows(client: SupabaseClient, ids: string[]): Promise<SavedRow[] | null> {
  const { data, error } = await client.from('entries').select(`${COLUMNS}, deleted_at`).in('id', ids);
  return error ? null : data;
}

/**
 * Adds all of them or none, and returns them as they are saved. Ones that an earlier try already
 * saved are left alone. Null means they may or may not be saved.
 */
async function addEntries(client: SupabaseClient, entries: NewEntry[]): Promise<SavedRow[] | 'refused' | null> {
  const { error } = await client.from('entries').upsert(entries, { onConflict: 'id', ignoreDuplicates: true });
  if (error) return isRefused(error) ? 'refused' : null;
  return savedRows(
    client,
    entries.map(({ id }) => id),
  );
}

/**
 * Saves an edit, unless the entry changed since it was loaded. `tried` holds earlier tries that
 * failed: if one of them was saved after all, the change is this person's own and is built on.
 */
async function changeEntry(
  client: SupabaseClient,
  { id, updated_at }: Entry,
  draft: Draft,
  tried: Draft[] = [],
): Promise<Problem | null> {
  const { data, error } = await client
    .from('entries')
    .update(draft)
    .eq('id', id)
    .eq('updated_at', updated_at)
    .is('deleted_at', null)
    .select('id');
  if (error) return NOT_SAVED;
  if (data.length) return null;
  const { data: theirs, error: unread } = await client
    .from('entries')
    .select(COLUMNS)
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle();
  if (unread) return NOT_SAVED;
  if (!theirs) return 'This entry was deleted on another device.';
  if (isSaved(draft, theirs)) return null;
  return tried.some((each) => isSaved(each, theirs)) ? changeEntry(client, theirs, draft) : { theirs };
}

export function entryCalls(client: SupabaseClient) {
  return {
    /** The entries from one day to another, or null if they could not be loaded. */
    entriesBetween: async (first: string, last: string) =>
      navigator.onLine ? entriesBetween(client, first, last) : null, // at once, even if the session has expired

    /** What was logged last, whatever day it was for, newest first. Suggestions come from it. Null if they could not be loaded. */
    async recentEntries(): Promise<Entry[] | null> {
      if (!navigator.onLine) return null;
      const { data, error } = await client
        .from('entries')
        .select(COLUMNS)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .order('date', { ascending: false })
        .limit(300);
      return error ? null : data;
    },

    allEntries: async () => (navigator.onLine ? allEntries(client) : null),

    savedRows: (ids: string[]) => savedRows(client, ids),

    addEntries: (entries: NewEntry[]) => addEntries(client, entries),

    changeEntry: (entry: Entry, draft: Draft, tried?: Draft[]) => changeEntry(client, entry, draft, tried),

    setDeleted: (ids: string[], deleted: boolean) => setDeleted(client, ids, deleted),
  };
}
