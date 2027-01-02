// Shortcuts worked out from what was logged lately.
import { activityOf } from './activities';
import type { Draft, Entry } from './db';

export const blankDraft = (type: string, date: string): Draft => ({
  type,
  title: '',
  date,
  start_time: null,
  notes: '',
  details: {},
});

const numberIn = (entry: Entry, key: string) => Number(entry.details[key]) || 0;

/** The episode after the last one logged, or after the furthest of several logged for the same day. */
function nextEpisode(show: Entry, recent: Entry[]) {
  const sameDay = recent.filter((e) => e.type === 'tv' && e.title === show.title && e.date === show.date);
  const last = sameDay.reduce((a, b) => {
    const later = numberIn(b, 'season') - numberIn(a, 'season') || numberIn(b, 'episode') - numberIn(a, 'episode');
    return later > 0 ? b : a;
  });
  if (!numberIn(last, 'episode')) return {};
  const { season, repeat } = last.details;
  return { ...(season ? { season } : {}), ...(repeat ? { repeat } : {}), episode: numberIn(last, 'episode') + 1 };
}

/** The details that stay the same next time, and whatever named an entry without a title. */
function kept({ type, details }: Entry) {
  const { title, keep = [], fallbacks = [] } = activityOf(type);
  const keys = title && title.key in details ? [...keep, title.key, ...fallbacks] : keep;
  return Object.fromEntries(Object.entries(details).filter(([key]) => keys.includes(key)));
}

/** A new entry like a recent one. A show moves on to its next episode. */
export function again(entry: Entry, recent: Entry[], date: string): Draft {
  const details = entry.type === 'tv' ? nextEpisode(entry, recent) : kept(entry);
  return { ...blankDraft(entry.type, date), title: entry.title, details };
}

/** The latest different things logged, newest first. */
export function lately(recent: Entry[], count: number) {
  const seen = new Map<string, Entry>();
  for (const entry of recent) {
    const key = `${entry.type} ${entry.title.toLowerCase()}`;
    if (!seen.has(key)) seen.set(key, entry);
  }
  return [...seen.values()].slice(0, count);
}

/** The next episode of the show watched last, if there is one to suggest. */
export function upNext(recent: Entry[], date: string) {
  const show = recent.find((entry) => entry.type === 'tv');
  const draft = show && again(show, recent, date);
  return draft?.details.episode ? draft : null;
}
