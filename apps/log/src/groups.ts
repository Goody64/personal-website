// How the library groups and totals entries, and what search finds.
import { activityOf, describe, isBlank } from './activities';
import type { Entry } from './db';

export type Group = { key: string; name: string; entries: Entry[] };

/** Phones type a curly apostrophe. */
const straight = (text: string) => text.replace(/[‘’]/g, "'");

/** Names that differ only in case, spaces or the kind of apostrophe are the same. */
export const keyOf = (name: string) => straight(name).trim().replace(/\s+/g, ' ').toLowerCase();

/** An activity's entries by show, game, sport and so on. Newest first, if the entries are. */
export function groupsOf(type: string, entries: Entry[]): Group[] {
  const { group } = activityOf(type);
  const groups = new Map<string, Group>();
  for (const entry of entries) {
    if (entry.type !== type) continue;
    const name = group ? group(entry.details) : entry.title;
    const key = keyOf(name);
    const found = groups.get(key);
    if (found) found.entries.push(entry);
    else groups.set(key, { key, name, entries: [entry] });
  }
  return [...groups.values()];
}

export const counted = (count: number, [one, many]: [string, string] = ['entry', 'entries']) =>
  `${count.toLocaleString()} ${count === 1 ? one : many}`;

/** What a group adds up to, such as "60 episodes, 12 this year, 6 seasons". */
export function totals(type: string, entries: Entry[], year: string) {
  const { each, fields } = activityOf(type);
  const thisYear = entries.filter(({ date }) => date.startsWith(year)).length;
  const added = fields.map(({ key, total }) => {
    const values = entries.map(({ details }) => details[key]).filter((value) => !isBlank(value));
    return total?.(values, entries.length);
  });
  const some = thisYear && thisYear < entries.length ? `${thisYear.toLocaleString()} this year` : '';
  return [counted(entries.length, each), some, ...added].filter(Boolean).join(', ');
}

/** Without case or accents, so "cafe" finds "Café". */
const plain = (text: string) => straight(text).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function wordsOf({ type, title, notes, details }: Entry) {
  const values = Object.values(details).filter((value) => typeof value !== 'boolean'); // those are in the description
  return plain([title, activityOf(type).name, describe({ type, title, details }), notes, ...values].join(' '));
}

/** The entries that have every word of what was typed, in any field. */
export function search(entries: Entry[], typed: string) {
  const words = plain(typed).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return entries.filter((entry) => {
    const text = wordsOf(entry);
    return words.every((word) => text.includes(word));
  });
}
