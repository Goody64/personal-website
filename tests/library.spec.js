// Life log v2: how the library groups and totals entries, and what search finds.
import { test, expect } from '@playwright/test';
import { groupsOf, search, totals } from '../apps/log/src/groups.ts';

const entry = (type, title, details = {}, date = '2026-03-10', notes = '') => ({
  id: `${type} ${title} ${date} ${JSON.stringify(details)}`,
  type,
  title,
  details,
  date,
  notes,
  start_time: null,
  updated_at: '',
});
const names = (type, entries) => groupsOf(type, entries).map(({ name }) => name);

test('names that differ only in case or spaces are one group, named as it was last', () => {
  const entries = [entry('tv', 'Harbor  Lights '), entry('tv', 'harbor lights'), entry('tv', 'Other Show')];
  expect(names('tv', entries)).toEqual(['Harbor  Lights ', 'Other Show']);
  expect(groupsOf('tv', entries)[0].entries).toHaveLength(2);
});

test('sports group by sport, and work by category and project, without one as a job', () => {
  expect(names('sports', [entry('sports', 'Final', { sport: 'Tennis' }), entry('sports', 'Cup')])).toEqual([
    'Tennis',
    'Other',
  ]);
  const work = [
    entry('work', 'Essay', { category: 'School', project: 'History' }),
    entry('work', 'Email', { category: 'Job' }),
    entry('work', 'Notes'),
  ];
  expect(names('work', work)).toEqual(['School, History', 'Job']);
});

test('totals read naturally for each activity', () => {
  const both = (type, a, b) => totals(type, [entry(type, 'x', a), entry(type, 'x', b, '2025-01-01')], '2026');
  expect(both('tv', { season: 1, episode: 1 }, { season: 2, episode: 1, repeat: 1 })).toBe(
    '2 episodes, 1 this year, 2 seasons, 1 rewatch',
  );
  expect(both('game', { duration: 45 }, { duration: '60' })).toBe('2 sessions, 1 this year, 1.8 hours');
  expect(both('book', { pages: 30, duration: 20, finished: true }, { pages: 12, repeat: true })).toBe(
    '2 sessions, 1 this year, 42 pages, 20 min, Finished, 1 re-read',
  );
  expect(both('sports', { venue: 'In Person' }, { venue: '' })).toBe('2 events, 1 this year, 1 in person, 1 watched');
  expect(both('work', { subtype: 'Coding' }, { subtype: 'Coding' })).toBe('2 sessions, 1 this year, Coding 2');
  expect(both('run', { distance: 3.1 }, { distance: 2.2 })).toBe('2 runs, 1 this year, 5.3 mi');
  expect(both('golf', { score: 90 }, { score: 95 })).toBe('2 rounds, 1 this year');
  expect(both('tv', { season: 2 }, { season: '' })).toBe('2 episodes, 1 this year, 2 seasons');
  expect(both('sports', {}, {})).toBe('2 events, 1 this year, 2 watched');
  expect(both('work', { subtype: 'Coding' }, {})).toBe('2 sessions, 1 this year, Coding 1, Other 1');
  expect(both('work', { subtype: 'Coding' }, { subtype: ' coding' })).toBe('2 sessions, 1 this year, Coding 2');
  expect(both('game', { repeat: 0 }, { duration: 0 })).toBe('2 sessions, 1 this year');
  expect(totals('constructor', [entry('constructor', 'x')], '2026')).toBe('1 entry');
  expect(totals('golf', [entry('golf', 'x')], '2026')).toBe('1 round');
  expect(totals('unheard of', [entry('unheard of', 'x')], '2026')).toBe('1 entry');
});

test('search finds every word, in any field, whatever the case or accents', () => {
  const cafe = entry('meal', 'Soup', { restaurant: 'Café Río' }, '2026-03-10', 'With Sam');
  const show = entry('tv', 'Harbor Lights', { season: 2, episode: 5 });
  const found = (query) => search([cafe, show], query).map(({ title }) => title);
  expect(found('cafe sam')).toEqual(['Soup']);
  expect(found('CAFÉ')).toEqual(['Soup']);
  expect(found('  meal  ')).toEqual(['Soup']);
  expect(found('harbor season 2')).toEqual(['Harbor Lights']);
  expect(found('harbor cafe')).toEqual([]);
  expect(found(' ')).toEqual([]);
});

test('both kinds of apostrophe are the same, and a tick is not a word', () => {
  const show = entry('tv', 'Sam’s Show');
  expect(names('tv', [show, entry('tv', "Sam's Show")])).toHaveLength(1);
  expect(search([show], "sam's")).toHaveLength(1);
  const book = entry('book', 'Salt Roads', { finished: true });
  expect(search([book], 'true')).toEqual([]);
  expect(search([book], 'finished')).toEqual([book]);
});
