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
export type Entry = Draft & { id: string; updated_at: string };
const COLUMNS = 'id, type, title, date, start_time, notes, details, updated_at';
const PAGE = 1000; // the most rows the database returns at once

const NOT_SAVED = 'Not saved. Check your connection and try again.';
/** What stopped a change: a message, or the version another device saved first. */
export type Problem = string | { theirs: Entry };

/** Loads a page at a time. */
async function entriesBetween(client: SupabaseClient, first: string, last: string): Promise<Entry[] | null> {
  const all: Entry[] = [];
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
    if (data.length < PAGE) return all;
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

/** Whether an earlier try already saved this edit, and only its answer was lost. */
function isSaved(draft: Draft, { id: _id, updated_at: _updated, ...saved }: Entry) {
  const content = (each: Draft) => inOrder({ ...each, start_time: each.start_time?.slice(0, 5) ?? null });
  return content(draft) === content(saved);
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
    entriesBetween: (first: string, last: string) => entriesBetween(client, first, last),

    /** What was logged last, whatever day it was for, newest first. Suggestions come from it. Null if they could not be loaded. */
    async recentEntries(): Promise<Entry[] | null> {
      const { data, error } = await client
        .from('entries')
        .select(COLUMNS)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .order('date', { ascending: false })
        .limit(300);
      return error ? null : data;
    },

    /** Adds all of them or none. Adding the same ids again never doubles them. */
    async addEntries(entries: (Draft & { id: string })[]): Promise<string | null> {
      const { error } = await client.from('entries').insert(entries);
      if (!error) return null;
      if (error.code !== '23505') return NOT_SAVED;
      // The first try worked, but its answer was lost. They may have been deleted since.
      return setDeleted(
        client,
        entries.map(({ id }) => id),
        false,
      );
    },

    changeEntry: (entry: Entry, draft: Draft, tried?: Draft[]) => changeEntry(client, entry, draft, tried),

    setDeleted: (ids: string[], deleted: boolean) => setDeleted(client, ids, deleted),
  };
}
