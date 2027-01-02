// Life log v2: the library and search.
import { expect } from '../tests/helpers.js';
import { DAY, button, message, movie, saved, signIn, startLogging, submit, test, withoutCopy } from './log-helpers.js';
import { OWNER, change } from './sql.js';

const link = (page, name) => page.getByRole('main').getByRole('link', { name });
const go = (page, name) => page.getByRole('navigation').getByRole('link', { name, exact: true }).click();
const heading = (page) => page.getByRole('heading', { level: 1 });
const search = (page) => page.getByRole('searchbox');

test('the library goes from activities to a show to its episodes, and back', async ({ page, add }) => {
  add('tv', 'Harbor Lights', { season: 1, episode: 1 }, '2031-03-09');
  add('tv', 'harbor lights', { season: 2, episode: 1 });
  add('tv', 'Other Show', { season: 1, episode: 1 }, '2031-03-01');
  add('movie', 'The Long Orbit', { rating: 8 });
  await signIn(page, { day: DAY });
  await go(page, 'Library');
  await expect(heading(page)).toHaveText('Library');
  await expect(link(page, /TV show/)).toContainText('3 entries');
  await link(page, /TV show/).click();
  await expect(heading(page)).toHaveText('TV show');
  await expect(heading(page)).toBeFocused();
  await expect(page.getByRole('listitem')).toHaveText([/harbor lights.*2 episodes/i, /Other Show/]);
  await link(page, /harbor lights/).click();
  await expect(heading(page)).toHaveText('harbor lights');
  await expect(page.getByRole('main')).toContainText('2 episodes, 2 seasons');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText([/March 10, 2031/, /March 9, 2031/]);
  await page.reload();
  await expect(heading(page)).toHaveText('harbor lights');
  await page.goBack();
  await expect(heading(page)).toHaveText('TV show');
  await page.goBack();
  await expect(heading(page)).toHaveText('Library');
  await page.goBack();
  await expect(page.getByRole('heading', { name: /March 10/ })).toBeVisible();
  await go(page, 'Library');
  await expect(heading(page)).toHaveText('Library');
  await go(page, 'Calendar');
  await expect(page.getByRole('heading', { name: /March 10/ })).toBeVisible();
});

test('something logged once opens straight away, and can be changed and deleted from the library', async ({
  page,
  add,
}) => {
  add('movie', 'The Long Orbit', { rating: 8 });
  await signIn(page, { day: DAY });
  await go(page, 'Library');
  await link(page, /Movie/).click();
  await button(page, /The Long Orbit/).click();
  await movie(page).fill('The Short Orbit');
  await button(page, 'Save').click();
  await expect(message(page)).toContainText('Saved The Short Orbit');
  await expect(button(page, /The Short Orbit/)).toBeFocused();
  await button(page, /The Short Orbit/).click();
  await button(page, 'Delete').click();
  await expect(page.getByText('Nothing logged.')).toBeVisible();
  await expect(heading(page)).toBeFocused();
  expect(saved()).toEqual([]);
  await button(page, 'Undo').click();
  await expect(button(page, /The Short Orbit/)).toBeVisible();
  expect(saved()).toMatchObject([{ title: 'The Short Orbit' }]);
});

test('one search finds notes and places across activities', async ({ page, add }) => {
  add('meal', 'Soup', { restaurant: 'Café Río' });
  add('event', 'Concert', { location: 'Rio Hall' }, '2031-03-09');
  add('movie', 'The Long Orbit');
  await signIn(page, { day: DAY });
  await go(page, 'Library');
  await search(page).fill('rio');
  await expect(page.getByRole('listitem')).toHaveText([/Soup/, /Concert/]);
  await expect(page.getByText('2 entries found')).toBeVisible();
  await button(page, /Concert/).click();
  await page.getByLabel('Notes').fill('Loud');
  await button(page, 'Save').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(search(page)).toHaveValue('rio');
  await search(page).fill('loud');
  await expect(page.getByRole('listitem')).toHaveText([/Concert/]);
  await search(page).fill('nowhere');
  await expect(page.getByText('Nothing found for “nowhere”.')).toBeVisible();
});

test('the library covers more entries than the database returns at once', async ({ page, add }) => {
  void add;
  change(`INSERT INTO entries (user_id, type, title, date) SELECT '${OWNER}', 'purchase', 'Item ' || n, '${DAY}'
    FROM generate_series(1, 1050) n;`);
  await signIn(page, { day: DAY });
  await go(page, 'Library');
  await expect(link(page, /Purchase/)).toContainText('1,050 entries');
  await link(page, /Purchase/).click();
  await expect(page.getByRole('listitem')).toHaveCount(100);
  await button(page, 'Show more').click();
  await expect(page.getByRole('listitem')).toHaveCount(200);
});

/** Answers every request to load or change entries with a failure, without the waits of a lost connection. */
const failing = (page, method) =>
  page.route('**/rest/v1/entries*', (route) =>
    method && route.request().method() !== method
      ? route.fallback()
      : route.fulfill({ status: 400, json: { message: 'No' } }),
  );

test('entries that wait are in the library, even one that cannot load', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await expect(page.getByText('Nothing logged.')).toBeVisible();
  await failing(page, 'POST');
  await startLogging(page, 'Movie');
  await movie(page).fill('The Long Orbit');
  await submit(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await go(page, 'Library');
  await expect(link(page, /Movie.*Not saved yet.*1 entry/)).toBeVisible();
  await failing(page);
  await withoutCopy(page);
  await page.reload();
  await expect(page.getByText('Your library could not be loaded.')).toBeVisible();
  await expect(link(page, /Movie.*Not saved yet.*1 entry/)).toBeVisible();
  await search(page).fill('nowhere');
  await expect(link(page, /Movie/)).toHaveCount(0);
  await expect(page.getByText('Nothing found')).toHaveCount(0); // most of it was not searched
  await page.unrouteAll({ behavior: 'wait' });
  await button(page, 'Try again').click();
  await expect(page.getByText('Nothing found')).toBeVisible();
  await expect(page.getByText('Your library could not be loaded.')).toHaveCount(0);
});

test('the calendar keeps what the library loaded when the month cannot be loaded again', async ({ page, add }) => {
  add('movie', 'The Long Orbit');
  await signIn(page, { day: DAY });
  await go(page, 'Library');
  await expect(link(page, /Movie/)).toBeVisible();
  await expect(page).toHaveTitle('Library, Life log');
  const refused = page.waitForResponse((answer) => answer.status() === 400);
  await page.route('**/rest/v1/entries*', (route) => route.fulfill({ status: 400, json: { message: 'No' } }));
  await go(page, 'Calendar');
  await refused;
  await expect(page).toHaveTitle('Life log');
  await expect(button(page, /The Long Orbit/)).toBeVisible();
  await page.waitForTimeout(300); // the failed answer must not replace them a moment later
  await expect(button(page, /The Long Orbit/)).toBeVisible();
});

test('a library that cannot load leaves the calendar as it was', async ({ page, add }) => {
  add('movie', 'The Long Orbit');
  await page.route('**/rest/v1/entries*gte.0001*', (route) => route.fulfill({ status: 400, json: { message: 'No' } }));
  await signIn(page, { day: DAY });
  await expect(button(page, /The Long Orbit/)).toBeVisible();
  await go(page, 'Library');
  await expect(page.getByText('Your library could not be loaded.')).toBeVisible();
  await failing(page);
  await go(page, 'Calendar');
  await expect(button(page, /The Long Orbit/)).toBeVisible();
});

test('a change shows at once, and a second one before the library loads again keeps the first', async ({
  page,
  add,
}) => {
  add('movie', 'The Long Orbit');
  add('movie', 'Paper Planets');
  await signIn(page, { day: DAY });
  await go(page, 'Library');
  await link(page, /Movie/).click();
  await failing(page, 'GET');
  await button(page, /The Long Orbit/).click();
  await page.getByLabel('Notes').fill('Loud');
  await button(page, 'Save').click();
  await expect(button(page, /The Long Orbit.*Loud/)).toBeVisible();
  await page.unrouteAll({ behavior: 'wait' });
  await page.route('**/rest/v1/entries*', (route) =>
    route.request().url().includes('offset=') ? route.fulfill({ status: 400, json: {} }) : route.fallback(),
  );
  await button(page, /The Long Orbit/).click();
  await expect(page.getByLabel('Notes')).toHaveValue('Loud');
  await page.getByLabel('Rating out of 10').fill('9');
  await button(page, 'Save').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(saved()[1]).toMatchObject({ notes: 'Loud', details: { rating: 9 } });
  await button(page, /Paper Planets/).click();
  await button(page, 'Delete').click();
  await expect(button(page, /Paper Planets/)).toHaveCount(0);
  await button(page, 'Undo').click();
  await expect(button(page, /Paper Planets/)).toBeVisible();
});

test('Back leaves an open form as it is', async ({ page, add }) => {
  add('movie', 'The Long Orbit');
  await signIn(page, { day: DAY });
  await go(page, 'Library');
  await link(page, /Movie/).click();
  await button(page, /The Long Orbit/).click();
  await page.getByLabel('Notes').fill('Loud');
  await page.goBack();
  await expect(page).toHaveTitle('Library, Life log');
  await expect(page.getByLabel('Notes')).toHaveValue('Loud');
  await button(page, 'Save').click();
  await expect(page.getByText('Saved The Long Orbit')).toBeVisible();
});

test('Back returns to the same place in a long list, and to the search', async ({ page, add }) => {
  void add;
  // Two entries of every movie, as one with a single entry has no page of its own to open.
  change(`INSERT INTO entries (user_id, type, title, date) SELECT '${OWNER}', 'movie', 'Movie ' || n / 2, '${DAY}'
    FROM generate_series(2, 401) n;`);
  await signIn(page, { day: DAY });
  await go(page, 'Library');
  await search(page).fill('movie');
  await expect(page.getByText('400 entries found')).toBeVisible();
  await go(page, 'Calendar');
  await page.goBack();
  await expect(search(page)).toHaveValue('movie');
  await search(page).fill('');
  await link(page, /Movie/).click();
  await button(page, 'Show more').click();
  await expect(page.getByRole('listitem')).toHaveCount(200);
  await expect(page.getByRole('listitem').nth(100).locator('.entry')).toBeFocused();
  const far = page.getByRole('listitem').nth(180).getByRole('link');
  await far.scrollIntoViewIfNeeded();
  await far.click();
  await expect(page.getByText('2 entries')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('listitem')).toHaveCount(200);
  await expect(far).toBeInViewport();
});

test('an entry added elsewhere while the library loads is not counted twice', async ({ page, add }) => {
  void add;
  const many = (title, date, count) =>
    change(`INSERT INTO entries (user_id, type, title, date) SELECT '${OWNER}', 'purchase', '${title} ' || n, '${date}'
      FROM generate_series(1, ${count}) n;`);
  many('Item', '2031-03-10', 1050);
  const everything = '**/rest/v1/entries*gte.0001*';
  await page.route(everything, (route) => route.fulfill({ status: 400, json: { message: 'No' } }));
  const refused = page.waitForResponse((answer) => answer.status() === 400);
  await signIn(page, { day: DAY });
  await expect(page.getByText('1050 entries')).toBeVisible();
  await refused; // the load in the background must not take the place of the library's
  await page.unroute(everything);
  let isAdded = false;
  await page.route('**/rest/v1/entries*offset=1000*', (route) => {
    if (!isAdded) many('Early', '2031-03-09', 1);
    isAdded = true;
    return route.fallback();
  });
  await go(page, 'Library');
  await expect(link(page, /Purchase/)).toContainText('1,050 entries');
});

test('the link to the screen that is open does nothing', async ({ page, add }) => {
  void add;
  await signIn(page);
  await expect(button(page, 'Log')).toBeVisible();
  const length = await page.evaluate(() => history.length);
  await go(page, 'Calendar');
  expect(await page.evaluate(() => history.state.openedOn)).toBeTruthy();
  await go(page, 'Library');
  await go(page, 'Library');
  await expect(heading(page)).toHaveText('Library');
  expect(await page.evaluate(() => [history.length, history.state.seen])).toEqual([length + 1, true]);
});

test('more search results on one day move focus to one that was not there', async ({ page, add }) => {
  void add;
  change(`INSERT INTO entries (user_id, type, title, date) SELECT '${OWNER}', 'movie', 'Movie ' || n, '${DAY}'
    FROM generate_series(1, 150) n;`);
  await signIn(page, { day: DAY });
  await go(page, 'Library');
  await search(page).fill('movie');
  await expect(page.getByRole('listitem')).toHaveCount(100);
  const before = await page.getByRole('listitem').locator('.title').allTextContents();
  await button(page, 'Show more').click();
  await expect(page.getByRole('listitem')).toHaveCount(150);
  const focused = page.locator('.entry:focus .title');
  await expect(focused).toHaveCount(1);
  expect(before).not.toContain(await focused.textContent());
});

test('putting back an older episode does not change which show is suggested', async ({ page, add }) => {
  add('tv', 'Other Show', { season: 1, episode: 1 });
  add('tv', 'Harbor Lights', { season: 1, episode: 1 });
  await signIn(page, { day: DAY });
  const suggested = button(page, /Log season 1, episode 2/);
  await expect(suggested).toContainText('Harbor Lights');
  await failing(page, 'GET');
  await button(page, /Other Show/).click();
  await button(page, 'Delete').click();
  await button(page, 'Undo').click();
  await expect(page.getByText('Put back')).toBeVisible();
  await expect(suggested).toContainText('Harbor Lights');
});

test('a group whose only entry moved to another name says so', async ({ page, add }) => {
  add('sports', 'Final', { sport: 'Tenis' });
  await signIn(page, { day: DAY });
  await go(page, 'Library');
  await link(page, /Sports/).click();
  await link(page, /Tenis/).click();
  await button(page, /Final/).click();
  await page.getByLabel('Sport', { exact: true }).fill('Tennis');
  await button(page, 'Save').click();
  await expect(page.getByText('Nothing is left in Tenis.')).toBeVisible();
  await link(page, 'Sports').click();
  await expect(link(page, /Tennis/)).toBeVisible();
});
