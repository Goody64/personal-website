import { test, expect } from '@playwright/test';
import { tryOut, as, OWNER, OTHER } from './sql.js';

const ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const setUp = `INSERT INTO auth.users (id, email) VALUES ('${OTHER}', 'other@example.com');
  ${as(OWNER)}
  INSERT INTO entries (id, type, date, title) VALUES ('${ID}', 'movie', '2026-01-02', 'Sample');`;

test('an owner can add, change, remove and restore an entry', () => {
  const out = tryOut(`${setUp}
    UPDATE entries SET title = 'Changed', deleted_at = now() WHERE id = '${ID}';
    UPDATE entries SET deleted_at = NULL WHERE id = '${ID}';
    SELECT title, user_id, deleted_at IS NULL FROM entries WHERE id = '${ID}';`);
  expect(out).toEqual([`Changed|${OWNER}|t`]);
});

test('another user cannot see or change an entry', () => {
  const out = tryOut(`${setUp} ${as(OTHER)}
    SELECT count(*) FROM entries;
    WITH changed AS (UPDATE entries SET title = 'Taken' RETURNING 1) SELECT count(*) FROM changed;
    ${as(OWNER)} SELECT title FROM entries WHERE id = '${ID}';`);
  expect(out).toEqual(['0', '0', 'Sample']);
});

const DENIED = {
  'a visitor reading': 'RESET ROLE; SET LOCAL ROLE anon; SELECT * FROM entries;',
  'a visitor adding': `RESET ROLE; SET LOCAL ROLE anon;
    INSERT INTO entries (type, date, title) VALUES ('movie', '2026-01-02', 'x');`,
  'deleting for good': 'DELETE FROM entries;',
  'emptying the table': 'TRUNCATE entries;',
  'giving an entry to someone else': `UPDATE entries SET user_id = '${OTHER}';`,
  'adding as someone else': `INSERT INTO entries (user_id, type, date, title)
    VALUES ('${OTHER}', 'movie', '2026-01-02', 'x');`,
};

for (const [name, sql] of Object.entries(DENIED)) {
  test(`${name} is refused`, () => {
    expect(() => tryOut(`${setUp} ${sql}`)).toThrow(/permission denied/);
  });
}

test('a blank title or details that are not an object are refused', () => {
  for (const blank of ["'  '", "E'\\t'", "E'\\u00a0'"]) {
    const sql = `${setUp} UPDATE entries SET title = ${blank};`;
    expect(() => tryOut(sql), blank).toThrow(/check constraint/);
  }
  expect(() => tryOut(`${setUp} UPDATE entries SET details = '[]';`)).toThrow(/check constraint/);
});

test('an edit based on an old copy changes nothing', () => {
  const edit = (title) => `WITH changed AS (
      UPDATE entries SET title = '${title}'
      WHERE id = '${ID}' AND updated_at = (SELECT at FROM seen) RETURNING 1)
    SELECT count(*) FROM changed;`;
  const out = tryOut(`${setUp}
    CREATE TEMP TABLE seen AS SELECT updated_at AS at FROM entries WHERE id = '${ID}';
    ${edit('First')} ${edit('Second')}
    SELECT title FROM entries WHERE id = '${ID}';`);
  expect(out).toEqual(['1', '0', 'First']);
});

test('sending the same new entry twice keeps one', () => {
  const out = tryOut(`${setUp}
    INSERT INTO entries (id, type, date, title) VALUES ('${ID}', 'movie', '2026-01-02', 'Sample')
      ON CONFLICT (id) DO NOTHING;
    SELECT count(*) FROM entries WHERE id = '${ID}';`);
  expect(out).toEqual(['1']);
});
