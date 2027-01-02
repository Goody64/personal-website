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

export function entryCalls(client: SupabaseClient) {
  return {
    /** The entries from one day to another, or null if they could not be loaded. */
    entriesBetween: (first: string, last: string) => entriesBetween(client, first, last),

    /** The latest entries, newest first, for suggestions. Null if they could not be loaded. */
    async recentEntries(): Promise<Entry[] | null> {
      const { data, error } = await client
        .from('entries')
        .select(COLUMNS)
        .is('deleted_at', null)
        .order('date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(300);
      return error ? null : data;
    },

    /** Adds all of them or none. Adding the same ids again changes nothing. */
    async addEntries(entries: (Draft & { id: string })[]): Promise<string | null> {
      const { error } = await client.from('entries').insert(entries);
      const alreadySaved = error?.code === '23505'; // the first try worked, but its answer was lost
      return error && !alreadySaved ? NOT_SAVED : null;
    },

    /** Saves an edit, unless the entry changed since it was loaded. */
    async changeEntry({ id, updated_at }: Entry, draft: Draft): Promise<Problem | null> {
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
      return theirs ? { theirs } : 'This entry was deleted on another device.';
    },

    /** Deleting only marks the entries, so it can be undone. */
    async setDeleted(ids: string[], deleted: boolean): Promise<string | null> {
      const deleted_at = deleted ? new Date().toISOString() : null;
      const { error } = await client.from('entries').update({ deleted_at }).in('id', ids);
      return error ? NOT_SAVED : null;
    },
  };
}
