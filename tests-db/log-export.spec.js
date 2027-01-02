// Life log v2 downloads every entry as one file.
import { readFile } from 'node:fs/promises';
import { expect } from '../tests/helpers.js';
import { DAY, button, loseAnswers, movie, openEntry, signIn, startLogging, submit, test } from './log-helpers.js';
import { OTHER, OWNER, change } from './sql.js';

async function exported(page) {
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Export').click()]);
  expect(download.suggestedFilename()).toMatch(/^life-log-\d{4}-\d\d-\d\d\.json$/);
  const { exported_at, entries } = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(Date.parse(exported_at)).not.toBeNaN();
  return entries.filter(({ date }) => date >= '2031-01-01'); // the practice account can have others
}

test('Export downloads every entry with all that is kept about it, oldest first', async ({ page, add }) => {
  add('tv', 'Harbor “Lights” <b>é', { season: 1, episode: 4 });
  add('book', 'Winter Almanac', {}, '2031-01-20');
  add('movie', 'Gone', {}, '2031-01-21');
  change(`UPDATE entries SET deleted_at = now() WHERE title = 'Gone' AND user_id = '${OWNER}';
    UPDATE entries SET notes = E'Two\\nlines', start_time = '20:15', old_id = 'old-7' WHERE title = 'Winter Almanac';`);
  await signIn(page, { day: DAY });
  const entries = await exported(page);
  expect(entries).toEqual([
    {
      id: expect.any(String),
      type: 'book',
      title: 'Winter Almanac',
      date: '2031-01-20',
      start_time: '20:15:00',
      notes: 'Two\nlines',
      details: {},
      created_at: expect.any(String),
      updated_at: expect.any(String),
      old_id: 'old-7',
    },
    expect.objectContaining({ title: 'Harbor “Lights” <b>é', details: { season: 1, episode: 4 }, old_id: null }),
  ]);
  await expect(page.getByRole('contentinfo').getByRole('status')).toHaveText(/^Exported \d+ entries$/);
});

test('Export gets past the most rows the database returns at once', async ({ page, add }) => {
  void add;
  change(`INSERT INTO entries (user_id, type, title, date) SELECT '${OWNER}', 'movie', 'Movie ' || n, '${DAY}'
    FROM generate_series(1, 2100) n;`);
  await signIn(page, { day: DAY });
  await page.route(/entries\?.*order=id\.asc.*limit=/, (route) =>
    route.continue({ url: route.request().url().replace('limit=1000', 'limit=800') }),
  ); // a server can be set to return fewer than were asked for
  const entries = await exported(page);
  expect(new Set(entries.map(({ title }) => title)).size).toBe(2100);
  expect(entries).toHaveLength(2100);
});

test('Export includes entries that are only on this device, and says which', async ({ page, add }) => {
  add('book', 'Winter Almanac');
  change(`UPDATE entries SET start_time = '20:15' WHERE title = 'Winter Almanac' AND user_id = '${OWNER}';`);
  await page.route('**/rest/v1/entries*', (route) =>
    route.request().method() === 'POST' ? route.fulfill({ status: 400, json: { message: 'No' } }) : route.fallback(),
  );
  await signIn(page, { day: DAY });
  await startLogging(page, 'Movie');
  await movie(page).fill('Paper Planets');
  await page.getByLabel('Time', { exact: true }).fill('20:15');
  await submit(page);
  await expect(page.getByText('1 entry not saved yet')).toBeVisible();
  const [almanac, planets] = await exported(page);
  expect(almanac).not.toHaveProperty('not_saved_yet');
  expect(planets).toMatchObject({ title: 'Paper Planets', date: DAY, not_saved_yet: true });
  expect(planets).not.toHaveProperty('updated_at');
});

test('Export never gives a part of the entries', async ({ page, add }) => {
  void add;
  change(`INSERT INTO entries (user_id, type, title, date) SELECT '${OWNER}', 'movie', 'Movie ' || n, '${DAY}'
    FROM generate_series(1, 1100) n;`);
  await signIn(page, { day: DAY });
  const downloads = [];
  page.on('download', (download) => downloads.push(download));
  await page.route(/entries\?.*id=gt\.(?!00000000-)/, (route) =>
    route.fulfill({ status: 400, json: { message: 'No' } }),
  );
  await button(page, 'Export').click(); // the first 1000 load, the rest do not
  await expect(page.getByText('Not exported. Check your connection.')).toBeVisible();
  await expect(button(page, 'Export')).toBeFocused();
  expect(downloads).toEqual([]);

  await page.unrouteAll({ behavior: 'wait' });
  expect(await exported(page)).toHaveLength(1100);
  await expect(page.getByText('Not exported')).toHaveCount(0);
});

test('Export never leaves out what another device made of an entry that waits here', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await loseAnswers(page, 'POST');
  await startLogging(page, 'Movie');
  await movie(page).fill('First');
  await submit(page);
  await expect(page.getByText('1 entry not saved yet')).toBeVisible();
  const [first, ...others] = await exported(page);
  expect(others).toEqual([]);
  expect(first).toMatchObject({ title: 'First', created_at: expect.any(String) }); // it was saved, only the answer was lost
  expect(first).not.toHaveProperty('not_saved_yet');

  await openEntry(page);
  await movie(page).fill('Mine');
  await button(page, 'Save').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const mine = expect.objectContaining({ title: 'Mine', not_saved_yet: true });
  expect(await exported(page)).toEqual([mine]);

  change(`UPDATE entries SET title = 'Theirs' WHERE user_id = '${OWNER}' AND title = 'First';`);
  const both = await exported(page);
  expect(both).toEqual([expect.objectContaining({ title: 'Theirs', id: first.id }), mine]);
  expect(both[1].id).not.toBe(first.id);

  // Sending must not go on while it loads, or the same entry would be in the file twice.
  await page.unrouteAll({ behavior: 'wait' });
  await page.route(/entries\?.*order=id\.asc/, async (route) => {
    await page.evaluate(() => dispatchEvent(new Event('online')));
    await new Promise((resolve) => setTimeout(resolve, 700));
    await route.continue();
  });
  expect((await exported(page)).map(({ title }) => title).sort()).toEqual(['Mine', 'Theirs']);
});

test('Export keeps what another device made of an entry that was deleted here', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await loseAnswers(page, 'POST');
  await startLogging(page, 'Movie');
  await movie(page).fill('First');
  await submit(page);
  await expect(page.getByText('1 entry not saved yet')).toBeVisible();
  await openEntry(page);
  await button(page, 'Delete').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await exported(page)).toEqual([]);
  change(`UPDATE entries SET title = 'Theirs' WHERE user_id = '${OWNER}' AND title = 'First';`);
  expect(await exported(page)).toEqual([expect.objectContaining({ title: 'Theirs' })]);
});

test('Export stops when someone else signs in meanwhile', async ({ page, add }) => {
  add('book', 'Winter Almanac');
  await signIn(page, { day: DAY });
  const downloads = [];
  page.on('download', (download) => downloads.push(download));
  await page.route(/entries\?.*order=id\.asc/, async (route) => {
    await page.evaluate((id) => {
      const session = JSON.parse(localStorage.getItem('log-auth'));
      localStorage.setItem('log-auth', JSON.stringify({ ...session, user: { ...session.user, id } }));
    }, OTHER);
    await route.continue();
  });
  await button(page, 'Export').click();
  await expect(page.getByText('Not exported')).toBeVisible();
  expect(downloads).toEqual([]);
});
