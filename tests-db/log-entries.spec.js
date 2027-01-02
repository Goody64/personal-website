// Life log v2: the calendar, logging, editing and undo, against the local test database.
// Everything happens in 2031, so entries made by hand in the test database stay out of the way.
import { test as base, expect } from '../tests/helpers.js';
import { signIn } from './log-helpers.js';
import { OWNER, change } from './sql.js';

const DAY = '2031-03-10';
const tidy = () => change(`DELETE FROM entries WHERE user_id = '${OWNER}' AND date >= '2031-01-01';`);

const test = base.extend({
  /** Adds entries. Every entry from 2031 on is removed after the test. */
  // eslint-disable-next-line no-empty-pattern -- Playwright requires the braces
  add: async ({}, use) => {
    tidy();
    await use((type, title, details = {}, date = DAY) => {
      const json = JSON.stringify(details);
      change(`INSERT INTO entries (user_id, type, title, date, details)
        VALUES ('${OWNER}', '${type}', '${title}', '${date}', '${json}');`);
    });
    tidy();
  },
});

/** Every entry from 2031 on that is not deleted. */
const saved = () =>
  JSON.parse(
    change(`SELECT coalesce(json_agg(e ORDER BY title, details->>'episode'), '[]') FROM entries e
      WHERE user_id = '${OWNER}' AND date >= '2031-01-01' AND deleted_at IS NULL;`).join(''),
  );
const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' });
const openLog = (page) => button(page, 'Log').click();
const submit = (page) => page.getByRole('dialog').getByRole('button', { name: 'Log', exact: true }).click();
const message = (page) => page.getByRole('main').getByRole('status');

test('the month says how much each day holds, and picking a day shows it', async ({ page, add }) => {
  add('movie', 'The Long Orbit');
  add('run', 'Run', { distance: 3.1 });
  add('game', 'Starfall Valley', {}, '2031-03-31');
  await signIn(page, { day: DAY });
  const day = button(page, /March 10, 2 entries/);
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  await expect(day.locator('.watch')).toHaveCount(1);
  await expect(day.locator('.move')).toHaveCount(1);
  await expect(page.getByRole('listitem')).toHaveText([/The Long Orbit/, /3\.1 mi/]);
  await button(page, /March 31, 1 entry/).click();
  await expect(page.getByRole('listitem')).toHaveText(/Starfall Valley/);
  await page.reload();
  await expect(page.getByRole('listitem')).toHaveText(/Starfall Valley/);
  await button(page, 'Next month').click();
  await expect(page.getByText('Nothing logged.')).toBeVisible();
  await expect(button(page, /April 30, no entries/)).toBeVisible();
});

test('six episodes of a recent show take six taps and can be undone', async ({ page, add }) => {
  add('tv', 'Harbor Lights', { season: 2, episode: 4 }, '2031-03-09');
  await signIn(page, { day: DAY });
  await openLog(page);
  await button(page, /Harbor Lights/)
    .last()
    .click();
  await button(page, '6').click();
  await submit(page);
  await expect(message(page)).toContainText('Logged 6 episodes of Harbor Lights');
  await expect(page.getByRole('listitem')).toContainText('Season 2, episodes 5 to 10');
  const episodes = saved().filter((e) => e.date === DAY);
  expect(episodes.map((e) => e.details.episode).sort((a, b) => a - b)).toEqual([5, 6, 7, 8, 9, 10]);

  await button(page, 'Undo').click();
  await expect(page.getByText('Nothing logged.')).toBeVisible();
  expect(saved()).toHaveLength(1);
  await button(page, 'Undo').click();
  await expect(page.getByRole('listitem')).toBeVisible();
  expect(saved()).toHaveLength(7);
});

test('tapping the next episode twice logs two episodes, even if suggestions cannot reload', async ({ page, add }) => {
  add('tv', 'Harbor Lights', { season: 2, episode: 4 });
  await signIn(page, { day: DAY });
  const next = button(page, /Log season 2, episode 5/);
  await expect(next).toBeVisible();
  await page.route('**/rest/v1/entries*order=date.desc*', (route) => route.abort());
  await next.click();
  await button(page, /Log season 2, episode 6/).click();
  await expect(button(page, /Log season 2, episode 7/)).toBeVisible();
  expect(saved().map((e) => e.details.episode)).toEqual([4, 5, 6]);
});

test('every activity can be logged', async ({ page, add }) => {
  void add; // tidies up
  await signIn(page, { day: DAY });
  await openLog(page);
  const names = await page.locator('.activities button').allTextContents();
  expect(names).toHaveLength(16);
  for (const [i, name] of names.entries()) {
    if (i) await openLog(page);
    await page.locator('.activities').getByRole('button', { name, exact: true }).click();
    for (const input of await page.locator('dialog input[required]:not([type="date"], .how-many input)').all()) {
      await input.fill((await input.getAttribute('type')) === 'number' ? '5' : `A ${name}`);
    }
    await submit(page);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  expect(new Set(saved().map((e) => e.type)).size).toBe(16);
  expect(saved().find((e) => e.type === 'run')).toMatchObject({ title: 'Run', details: { distance: 5 } });
});

test('a meal without a description is named by its restaurant', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await openLog(page);
  await page.locator('.activities').getByRole('button', { name: 'Meal' }).click();
  await page.getByLabel('Restaurant').fill('Sample Noodle Bar');
  await submit(page);
  await page.getByRole('listitem').getByRole('button').click();
  await expect(page.getByLabel('What you ate')).toHaveValue('');
  expect(saved()).toMatchObject([
    { title: 'Sample Noodle Bar', details: { restaurant: 'Sample Noodle Bar', description: '' } },
  ]);
});

test('an edit changes only what was edited, and follows the entry to its new day', async ({ page, add }) => {
  const details = { rating: '8', repeat: true, imported: { from: 'old app' } };
  add('movie', 'The Long Orbit', details);
  await signIn(page, { day: DAY });
  await page.getByRole('listitem').getByRole('button').click();
  await page.getByLabel('Notes').fill('Better the second time');
  await page.getByLabel('Date').fill('2031-04-02');
  await button(page, 'Save').click();
  await expect(button(page, /April 2, 1 entry/)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('listitem')).toContainText('Better the second time');
  expect(saved()).toMatchObject([{ title: 'The Long Orbit', date: '2031-04-02' }]);
  expect(saved()[0].details).toEqual(details);
});

test('deleting can be undone', async ({ page, add }) => {
  add('movie', 'The Long Orbit');
  await signIn(page, { day: DAY });
  await page.getByRole('listitem').getByRole('button').click();
  await button(page, 'Delete').click();
  await expect(message(page)).toContainText('Deleted The Long Orbit');
  expect(saved()).toEqual([]);
  await button(page, 'Undo').click();
  await expect(page.getByRole('listitem')).toHaveText(/The Long Orbit/);
  expect(saved()).toHaveLength(1);
});

test('a save whose answer is lost keeps the form, and trying again does not double it', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await openLog(page);
  await page.locator('.activities').getByRole('button', { name: 'Movie' }).click();
  await page.getByRole('combobox', { name: 'Movie' }).fill('The Long Orbit');
  await page.route('**/rest/v1/entries*', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await route.fetch();
    return route.abort();
  });
  await submit(page);
  await expect(page.getByRole('alert')).toContainText('Not saved');
  await expect(page.getByRole('combobox', { name: 'Movie' })).toHaveValue('The Long Orbit');
  await page.unroute('**/rest/v1/entries*');
  await submit(page);
  await expect(page.getByRole('listitem')).toHaveText(/The Long Orbit/);
  expect(saved()).toHaveLength(1);
});

for (const [choice, kept] of [
  ['Save mine instead', 'Mine'],
  ['Keep that version', 'Theirs'],
]) {
  test(`an entry changed on another device is not overwritten unasked: ${choice}`, async ({ page, add }) => {
    add('movie', 'Before');
    await signIn(page, { day: DAY });
    await page.getByRole('listitem').getByRole('button').click();
    change(`UPDATE entries SET title = 'Theirs' WHERE user_id = '${OWNER}' AND title = 'Before';`);
    await page.getByRole('combobox', { name: 'Movie' }).fill('Mine');
    await button(page, 'Save').click();
    await expect(page.getByRole('alert')).toContainText('Theirs');
    expect(saved()).toMatchObject([{ title: 'Theirs' }]);
    await button(page, choice).click();
    await expect(page.getByRole('listitem')).toHaveText(new RegExp(kept));
    expect(saved()).toMatchObject([{ title: kept }]);
  });
}

test('a month with more than 1,000 entries loads all of them', async ({ page, add }) => {
  void add;
  change(`INSERT INTO entries (user_id, type, title, date)
    SELECT '${OWNER}', 'note', 'Note ' || n, '${DAY}' FROM generate_series(1, 1003) n;`);
  await signIn(page, { day: DAY });
  await expect(button(page, /March 10, 1003 entries/)).toBeVisible();
});

test('closing asks before throwing away something typed', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await openLog(page);
  await page.locator('.activities').getByRole('button', { name: 'Note' }).click();
  await page.getByLabel('Title').fill('Half written');
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Title')).toHaveValue('Half written');
  page.once('dialog', (dialog) => dialog.accept());
  await button(page, 'Cancel').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a tab left open overnight moves to the new day', async ({ page, add }) => {
  void add;
  await page.clock.install({ time: new Date() });
  await signIn(page);
  const today = page.locator('[aria-current="date"]');
  const before = await today.getAttribute('aria-label');
  await page.clock.fastForward('24:00:00');
  await expect(today).not.toHaveAttribute('aria-label', before ?? '');
  await expect(today).toHaveAttribute('aria-pressed', 'true');
});
