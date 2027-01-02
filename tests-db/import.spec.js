import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { tryOut, OWNER, OTHER } from './sql.js';

const tools = readFileSync('supabase/import/life-v2.sql', 'utf8');
const AT = 1767225600123;

const old = (id, type, data, rest = {}) => ({
  ...{ id, type, date: '2026-01-02', createdAt: AT, data },
  ...rest,
});

/** Replaces the sample life log with these entries and loads the import tools. */
const withLog = (entries) => `TRUNCATE entries;
  UPDATE user_data SET data = $log$${JSON.stringify(entries)}$log$ WHERE domain = 'lifeLog';
  ${tools}`;

const imported = (entries, columns) =>
  tryOut(`${withLog(entries)}
    DO $$ BEGIN PERFORM life_import.run(); END $$;
    SELECT ${columns} FROM entries ORDER BY old_id;`);

test('every sample entry is copied and matches', () => {
  const [same, copied, differences] = tryOut(`TRUNCATE entries; ${tools}
    DO $$ BEGIN PERFORM life_import.run(); END $$;
    SELECT count(*) = (SELECT jsonb_array_length(data) FROM user_data WHERE domain = 'lifeLog')
      FROM entries;
    SELECT count(*) > 3000 FROM entries;
    SELECT count(*) FROM life_import.differences;`);
  expect([same, copied, differences]).toEqual(['t', 't', '0']);
});

test('the old rows are not touched', () => {
  const out = tryOut(`TRUNCATE entries; ${tools}
    CREATE TEMP TABLE before AS SELECT * FROM user_data;
    DO $$ BEGIN PERFORM life_import.run(); END $$;
    SELECT count(*) FROM (TABLE before EXCEPT TABLE user_data) changed;`);
  expect(out).toEqual(['0']);
});

test('titles come from the main name, then a fallback', () => {
  const out = imported(
    [
      old('a', 'meal', { meal: 'Dinner', description: 'Soup', restaurant: 'Cafe' }),
      old('b', 'meal', { meal: 'Dinner', description: '', restaurant: 'Cafe' }),
      old('c', 'meal', { meal: 'Other', description: ' ' }),
      old('d', 'run', { distance: 3, duration: 30 }),
      old('e', 'health', { metric: 'My own metric', value: 5 }),
      old('f', 'note', { title: 'Idea', content: 'Long text' }),
      old('g', 'tv', { show: '  ', season: 1 }),
      old('h', 'meal', { meal: 'Lunch', restaurant: 'No description' }),
      old('i', 'meal', { meal: 'Lunch', description: '\t', restaurant: 'Tab' }),
      old('j', 'tv', { show: '\u00a0' }),
    ],
    "title || '/' || notes",
  );
  expect(out).toEqual([
    'Soup/',
    'Cafe/',
    'Other/',
    'Run/',
    'My own metric/',
    'Idea/Long text',
    'TV Show/',
    'No description/',
    'Tab/',
    'TV Show/',
  ]);
});

test('odd old values survive the copy', () => {
  const out = imported(
    [
      old('a', 'event', { title: 'Blank time', time: '', notes: '' }),
      old('b', 'event', { title: 'Good time', time: '18:05' }),
      old('c', 'event', { title: 'Text time', time: 'evening' }),
      old('d', 'tv', { show: 'Sample', repeat: true, notes: null }),
      old('e', 'movie', { title: 'Edited' }, { updatedAt: AT + 5000 }),
      old('e2', 'movie', { title: 'Nameless', '': 'kept' }),
      old('f', 'movie', { title: ' Spaces & "quotes" <b> 🎬 ' }),
    ],
    "concat_ws('/', title, start_time, details, extract(epoch FROM updated_at - created_at)::int)",
  );
  expect(out).toEqual([
    'Blank time/{}/0',
    'Good time/18:05:00/{}/0',
    'Text time/{"time": "evening"}/0',
    'Sample/{"notes": null, "repeat": true}/0',
    'Edited/{}/5',
    'Nameless/{"": "kept"}/0',
    ' Spaces & "quotes" <b> 🎬 /{}/0',
  ]);
});

const good = old('ok', 'movie', { title: 'Fine' });
const BAD = {
  'bad date': old('x', 'movie', { title: 'x' }, { date: '' }),
  'bad date ': old('x', 'movie', { title: 'x' }, { date: '2026-02-30' }),
  'unknown activity': old('x', 'concert', { title: 'x' }),
  'no id': old(undefined, 'movie', { title: 'x' }),
  'bad id': old(5, 'movie', { title: 'x' }),
  'repeated id': old('ok', 'movie', { title: 'x' }),
  'no details': old('x', 'movie', undefined),
  'bad saved time': old('x', 'movie', { title: 'x' }, { createdAt: 'today' }),
};

for (const [problem, entry] of Object.entries(BAD)) {
  test(`an entry with ${problem.trim()} (${entry.date}) is listed and stops the import`, () => {
    const out = tryOut(`${withLog([good, entry])}
      SELECT DISTINCT problem FROM life_import.problems;`);
    expect(out).toEqual([problem.trim()]);
    expect(() => tryOut(`${withLog([good, entry])} SELECT life_import.run();`)).toThrow(/need a decision/);
  });
}

test('a log that is not a list is listed, and an empty one is fine', () => {
  const log = (data) => `${withLog([])} UPDATE user_data SET data = '${data}' WHERE domain = 'lifeLog';
    SELECT problem FROM life_import.problems;`;
  expect(tryOut(log('{"a":1}'))).toEqual(['not a list']);
  expect(tryOut(log('{}'))).toEqual(['']);
});

test('a field the import does not know stops it', () => {
  const entry = old('x', 'movie', { title: 'x' }, { mood: 'good' });
  expect(() => tryOut(`${withLog([entry])} SELECT life_import.run();`)).toThrow(/do not match.*x \(changed\)/);
});

test('the import only fills an empty table', () => {
  expect(() => tryOut(`${withLog([good])} SELECT life_import.run(); SELECT life_import.run();`)).toThrow(/not empty/);
});

test('the comparison finds changed, missing and extra entries', () => {
  const entries = ['a', 'b', 'c'].map((id) => old(id, 'movie', { title: id }));
  const out = tryOut(`${withLog(entries)}
    DO $$ BEGIN PERFORM life_import.run(); END $$;
    UPDATE entries SET details = '{"rating": 1}' WHERE old_id = 'a';
    DELETE FROM entries WHERE old_id = 'b';
    INSERT INTO entries (user_id, type, date, title) VALUES ('${OWNER}', 'movie', '2026-01-02', 'x');
    SELECT difference FROM life_import.differences ORDER BY 1;`);
  expect(out).toEqual(['changed', 'extra', 'missing']);
});

test('each account keeps its own entries, even with the same old id', () => {
  const out = tryOut(`${withLog([good])}
    INSERT INTO auth.users (id, email) VALUES ('${OTHER}', 'other@example.com');
    INSERT INTO user_data (user_id, domain, data) SELECT '${OTHER}', domain, data
      FROM user_data WHERE domain = 'lifeLog';
    SELECT life_import.run();
    SELECT user_id FROM entries ORDER BY 1;`);
  expect(out).toEqual(['2', OWNER, OTHER]);
});

test('signed-in users cannot reach the import tools', () => {
  expect(() => tryOut(`${tools} SET LOCAL ROLE authenticated; SELECT * FROM life_import.problems;`)).toThrow(
    /permission denied/,
  );
});

test('the import refuses to check a table that was swapped out', () => {
  expect(() =>
    tryOut(`${withLog([good])}
      ALTER TABLE entries RENAME TO entries_trial;
      CREATE TABLE entries (LIKE entries_trial INCLUDING ALL);
      SELECT life_import.run();`),
  ).toThrow(/load this file again/i);
});
