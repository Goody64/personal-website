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
  await page.route('**/rest/v1/entries*order=created_at.desc*', (route) => route.abort());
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

/** Lets one kind of request reach the database, but loses the answer. */
const loseAnswers = (page, method) =>
  page.route('**/rest/v1/entries*', async (route) => {
    if (route.request().method() !== method) return route.fallback();
    await route.fetch();
    return route.abort();
  });
const startLogging = async (page, activity) => {
  await openLog(page);
  await page.locator('.activities').getByRole('button', { name: activity, exact: true }).click();
};
const movie = (page) => page.getByRole('combobox', { name: 'Movie' });
const openEntry = (page) => page.getByRole('listitem').getByRole('button').click();

test('correcting the form after a lost answer leaves one entry, with the correction', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await startLogging(page, 'Movie');
  await movie(page).fill('The Long Orbti');
  await loseAnswers(page, 'POST');
  await submit(page);
  await expect(page.getByRole('alert')).toContainText('Not saved');
  await page.unroute('**/rest/v1/entries*');
  await movie(page).fill('The Long Orbit');
  await submit(page);
  await expect(page.getByRole('listitem')).toHaveText(/The Long Orbit/);
  expect(saved()).toMatchObject([{ title: 'The Long Orbit' }]);
});

test('a form cannot be closed while it is saving, so a failure is always seen', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await startLogging(page, 'Movie');
  await movie(page).fill('The Long Orbit');
  let fail;
  const held = new Promise((resolve) => (fail = resolve));
  await page.route('**/rest/v1/entries*', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await held;
    return route.abort();
  });
  await submit(page);
  await expect(button(page, 'Saving…')).toBeVisible();
  await expect(button(page, 'Cancel')).toBeDisabled();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Escape');
  fail();
  await expect(page.getByRole('alert')).toContainText('Not saved');
  await expect(movie(page)).toHaveValue('The Long Orbit');
});

test('pressing Escape again and again never throws away typed text unasked', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await startLogging(page, 'Movie');
  await movie(page).fill('Half written');
  page.on('dialog', (dialog) => dialog.dismiss());
  for (let i = 0; i < 4; i++) await page.keyboard.press('Escape');
  await expect(movie(page)).toBeVisible();
  await expect(movie(page)).toHaveValue('Half written');
});

test('an undo that fails can be tried again', async ({ page, add }) => {
  add('movie', 'The Long Orbit');
  await signIn(page, { day: DAY });
  await openEntry(page);
  await button(page, 'Delete').click();
  await expect(button(page, 'Undo')).toBeVisible();
  await page.route('**/rest/v1/entries*', (route) =>
    route.request().method() === 'PATCH' ? route.abort() : route.fallback(),
  );
  await button(page, 'Undo').click();
  await expect(message(page)).toContainText('Not saved');
  await page.unroute('**/rest/v1/entries*');
  await button(page, 'Try again').click();
  await expect(page.getByRole('listitem')).toHaveText(/The Long Orbit/);
  expect(saved()).toHaveLength(1);
});

test('an edit whose answer is lost is not blamed on another device', async ({ page, add }) => {
  add('movie', 'The Long Orbit', { zebra: 1, rating: 8, aside: { b: 1, a: 2 } });
  await signIn(page, { day: DAY });
  await openEntry(page);
  await page.getByLabel('Notes').fill('Loud');
  await loseAnswers(page, 'PATCH');
  await button(page, 'Save').click();
  await expect(page.getByRole('alert')).toContainText('Not saved');
  await page.unroute('**/rest/v1/entries*');
  await button(page, 'Save').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('listitem')).toContainText('Loud');
});

test('editing the notes leaves oddly written old values alone', async ({ page, add }) => {
  const details = { description: 42, restaurant: ' Sample Noodle Bar ', amount: '+5' };
  add('meal', ' Sample Noodle Bar ', details);
  await signIn(page, { day: DAY });
  await openEntry(page);
  await page.getByLabel('Notes').fill('Good');
  await button(page, 'Save').click();
  await expect(page.getByRole('listitem')).toContainText('Good');
  expect(saved()).toMatchObject([{ title: ' Sample Noodle Bar ', notes: 'Good' }]);
  expect(saved()[0].details).toEqual(details);
});

test('an old entry with a blank required field can still be edited', async ({ page, add }) => {
  add('work', 'Sample project', { title: '', project: 'Sample project' });
  await signIn(page, { day: DAY });
  await openEntry(page);
  await page.getByLabel('Notes').fill('Long day');
  await button(page, 'Save').click();
  await expect(page.getByRole('listitem')).toContainText('Long day');
  expect(saved()).toMatchObject([{ title: 'Sample project', details: { title: '', project: 'Sample project' } }]);
});

test('a date with a mistyped year is refused', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await startLogging(page, 'Note');
  await page.getByLabel('Title').fill('Typo');
  await page.getByLabel('Date').fill('12031-01-01');
  await submit(page);
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await page.getByLabel('Date').evaluate((input) => input.validity.rangeOverflow)).toBe(true);
});

test('a day picked yesterday is not still open today', async ({ page, add }) => {
  void add;
  await page.clock.install({ time: new Date() });
  await signIn(page);
  const today = page.locator('[aria-current="date"]');
  await button(page, 'Previous month').click();
  await expect(today).toHaveCount(0);
  await page.reload();
  await expect(button(page, 'Today')).toBeVisible(); // the same day, a reload stays put
  await page.clock.fastForward('24:00:00');
  await expect(today).toHaveAttribute('aria-pressed', 'true');

  await button(page, 'Previous month').click();
  await page.clock.setFixedTime(new Date(Date.now() + 3 * 86_400_000));
  await page.reload();
  await expect(today).toHaveAttribute('aria-pressed', 'true');
});

test('focus moves into the form, to a problem, and back to where it was', async ({ page, add }) => {
  add('movie', 'The Long Orbit');
  await signIn(page, { day: DAY });
  await expect(page.getByRole('listitem')).toBeVisible();
  await startLogging(page, 'Movie');
  await expect(movie(page)).toBeFocused();
  await button(page, 'Back').click();
  await page.locator('.activities').getByRole('button', { name: 'Note' }).click();
  await expect(page.getByLabel('Title')).toBeFocused();
  await button(page, 'Cancel').click();
  await expect(button(page, 'Log')).toBeFocused();

  await openEntry(page);
  await page.getByLabel('Notes').fill('Loud');
  await page.route('**/rest/v1/entries*', (route) => route.abort());
  await button(page, 'Save').click();
  const problem = page.getByRole('alert');
  await expect(problem).toContainText('Not saved');
  await expect(problem).toBeFocused();
  await page.unroute('**/rest/v1/entries*');
  await button(page, 'Save').click();
  await expect(page.getByRole('listitem').getByRole('button')).toBeFocused();
  await openEntry(page);
  await button(page, 'Delete').click();
  await expect(page.getByRole('heading', { level: 2 })).toBeFocused();
});

test('logging again brings back what stays the same', async ({ page, add }) => {
  add('meal', 'Sample Noodle Bar', { description: '', restaurant: 'Sample Noodle Bar', amount: 18 });
  await signIn(page, { day: '2031-03-11' });
  await openLog(page);
  await page.getByRole('dialog').getByRole('listitem').first().getByRole('button').click();
  await expect(page.getByLabel('What you ate')).toHaveValue('');
  await expect(page.getByLabel('Restaurant')).toHaveValue('Sample Noodle Bar');
  await submit(page);
  await expect(message(page)).toContainText('Logged Sample Noodle Bar for March 11');
  const logged = saved().find((e) => e.date === '2031-03-11');
  expect(logged.details).toEqual({ description: '', restaurant: 'Sample Noodle Bar' });
});

test('everything fits on a 320px phone', async ({ page, add }) => {
  add('tv', 'A Very Long Show Name That Goes On', { season: 2, episode: 4 });
  await page.setViewportSize({ width: 320, height: 568 });
  await signIn(page, { day: DAY });
  await button(page, /Log season 2, episode 5/).click();
  await expect(button(page, 'Undo')).toBeVisible();
  const small = () =>
    page
      .locator('main button, main summary, dialog button')
      .evaluateAll((all) =>
        all
          .map((el) => ({ name: el.textContent, ...el.getBoundingClientRect().toJSON() }))
          .filter((box) => box.width && (box.width < 43.5 || box.height < 43.5) && !/^\d+$/.test(box.name)),
      );
  expect(await small()).toEqual([]);
  await startLogging(page, 'TV show');
  const chips = await page.locator('.how-many button').evaluateAll((all) => all.map((el) => el.clientWidth));
  expect(Math.min(...chips)).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const title = await page.locator('h1').evaluate((h1) => h1.getBoundingClientRect().height);
  expect(title).toBeLessThan(45);
});

test('filling in an earlier day moves the next episode on too', async ({ page, add }) => {
  add('tv', 'Harbor Lights', { season: 2, episode: 4 }, '2031-03-20');
  await signIn(page, { day: DAY });
  const loaded = page.waitForResponse((r) => r.url().includes('limit=300') && r.request().method() === 'GET');
  await loaded;
  const reloaded = page.waitForResponse((r) => r.url().includes('limit=300') && r.request().method() === 'GET');
  await button(page, /Log season 2, episode 5/).click();
  await reloaded;
  await expect(page.getByRole('listitem')).toContainText('episode 5');
  await button(page, /Log season 2, episode 6/).click();
  await expect(page.getByRole('listitem')).toContainText('episodes');
  expect(saved().map((e) => e.details.episode)).toEqual([4, 5, 6]);
});

test('clearing a typed name lets the fallback name the entry', async ({ page, add }) => {
  add('meal', 'Pasta', { restaurant: 'Sample Noodle Bar' });
  await signIn(page, { day: DAY });
  await openEntry(page);
  await page.getByLabel('What you ate').fill('');
  await button(page, 'Save').click();
  await expect(page.getByRole('listitem')).toContainText('Sample Noodle Bar');
  expect(saved()).toMatchObject([{ title: 'Sample Noodle Bar', details: { description: '' } }]);
});

test('closing after a lost answer and logging the same again leaves one entry', async ({ page, add }) => {
  void add;
  const logNote = async () => {
    await startLogging(page, 'Note');
    await page.getByLabel('Title').fill('Once');
    await submit(page);
  };
  await signIn(page, { day: DAY });
  await loseAnswers(page, 'POST');
  await logNote();
  await expect(page.getByRole('alert')).toContainText('Not saved');
  page.once('dialog', (dialog) => dialog.accept());
  await button(page, 'Cancel').click();
  await page.unroute('**/rest/v1/entries*');
  await logNote();
  await expect(page.getByRole('listitem')).toHaveText(/Once/);
  expect(saved()).toHaveLength(1);
  await logNote(); // once it is on screen, the same again is a second one
  await expect(page.getByRole('listitem')).toHaveCount(2);
  expect(saved()).toHaveLength(2);
});

test('correcting an edit whose answer was lost is not blamed on another device', async ({ page, add }) => {
  add('meal', 'Meal', { description: null });
  await signIn(page, { day: DAY });
  await openEntry(page);
  await page.getByLabel('Notes').fill('Loud');
  await loseAnswers(page, 'PATCH');
  await button(page, 'Save').click();
  await expect(page.getByRole('alert')).toContainText('Not saved');
  await page.unroute('**/rest/v1/entries*');
  await page.getByLabel('Notes').fill('Louder');
  await button(page, 'Save').click();
  await expect(page.getByRole('listitem')).toContainText('Louder');
  expect(saved()).toMatchObject([{ notes: 'Louder', details: { description: null } }]);
});

test('a save that hangs gives up and keeps the form', async ({ page, add }) => {
  test.slow(); // it waits 15 seconds
  void add;
  await signIn(page, { day: DAY });
  await startLogging(page, 'Movie');
  await movie(page).fill('The Long Orbit');
  await page.route('**/rest/v1/entries*', (route) =>
    route.request().method() === 'POST' ? undefined : route.fallback(),
  );
  await submit(page);
  await expect(page.getByRole('alert')).toContainText('Not saved', { timeout: 20_000 });
  await expect(movie(page)).toHaveValue('The Long Orbit');
});

test('a lost one-tap episode logged again through the form is not doubled', async ({ page, add }) => {
  add('tv', 'Harbor Lights', { season: 2, episode: 4 }, '2031-03-09');
  await signIn(page, { day: DAY });
  await loseAnswers(page, 'POST');
  await button(page, /Log season 2, episode 5/).click();
  await expect(message(page)).toContainText('Not saved');
  await page.unroute('**/rest/v1/entries*');
  await openLog(page);
  await page.getByRole('dialog').getByRole('listitem').first().getByRole('button').click();
  await submit(page);
  await expect(page.getByRole('listitem')).toContainText('episode 5');
  expect(saved().map((e) => e.details.episode)).toEqual([4, 5]);
});

test('once a lost entry shows in the month, the same again is a second one', async ({ page, add }) => {
  void add;
  const logNote = async () => {
    await startLogging(page, 'Note');
    await page.getByLabel('Title').fill('Twice');
    await submit(page);
  };
  await signIn(page, { day: DAY });
  await loseAnswers(page, 'POST');
  await logNote();
  await expect(page.getByRole('alert')).toContainText('Not saved');
  page.once('dialog', (dialog) => dialog.accept());
  await button(page, 'Cancel').click();
  await page.unroute('**/rest/v1/entries*');
  await button(page, 'Next month').click();
  await button(page, 'Previous month').click();
  await button(page, /March 10, 1 entry/).click();
  await logNote();
  await expect(page.getByRole('listitem')).toHaveCount(2);
  expect(saved()).toHaveLength(2);
});
