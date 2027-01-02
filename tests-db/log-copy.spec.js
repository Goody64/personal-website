// Life log v2 keeps a copy of the entries on the device, to show first and without a connection.
import { expect } from '../tests/helpers.js';
import { DAY, button, saved, signIn, test } from './log-helpers.js';
import { change } from './sql.js';

const OLD = 'this may be out of date';
const go = (page, name) => page.getByRole('navigation').getByRole('link', { name }).click();
const copyOf = (page) =>
  page.evaluate(async () => {
    const cache = await caches.open('log-copy-1');
    const kept = await Promise.all((await cache.keys()).map(async (key) => (await cache.match(key)).text()));
    return kept.join();
  });
const stopLoads = (page) =>
  page.route('**/rest/v1/entries*', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ status: 400, json: { message: 'No' } }) : route.fallback(),
  );

/** Every copy of entries. The page's own files are kept apart, and stay. */
const copies = (page) =>
  page.evaluate(async () => (await caches.keys()).filter((name) => !name.startsWith('log-page-')));

test('entries of every month show from this device until they can be loaded', async ({ page, add }) => {
  add('movie', 'The Long Orbit');
  add('book', 'Winter Almanac', {}, '2031-01-20');
  await signIn(page, { day: DAY });
  await expect(button(page, /The Long Orbit/)).toBeVisible();
  await expect.poll(() => copyOf(page)).toContain('Winter Almanac'); // without opening January or the library

  await stopLoads(page);
  await page.reload();
  await expect(button(page, /The Long Orbit/)).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: OLD })).toBeVisible();
  const again = page.waitForResponse((answer) => answer.status() === 400);
  await button(page, 'Refresh').click();
  await again;
  await expect(button(page, 'Refresh')).toBeFocused(); // it stays while it tries
  await go(page, 'Library');
  await expect(page.getByRole('link', { name: /Reading/ })).toBeVisible();
  await expect(page.getByText(OLD)).toBeVisible();

  change(`UPDATE entries SET title = 'The Longer Orbit' WHERE title = 'The Long Orbit';`);
  await go(page, 'Calendar');
  await page.unrouteAll({ behavior: 'wait' });
  await button(page, 'Refresh').click();
  await expect(button(page, /The Longer Orbit/)).toBeVisible();
  await expect(page.getByText(OLD)).toHaveCount(0);
  await expect.poll(() => copyOf(page)).toContain('The Longer Orbit');
  expect(saved()).toHaveLength(2);
});

test('Refresh says that it is trying, and hands focus to the heading once it worked', async ({ page, add }) => {
  add('movie', 'The Long Orbit');
  await signIn(page, { day: DAY });
  await expect.poll(() => copyOf(page)).toContain('The Long Orbit');
  await stopLoads(page);
  await page.reload();
  await expect(page.getByText(OLD)).toBeVisible();

  let answer;
  const held = new Promise((resolve) => (answer = resolve));
  await page.route('**/rest/v1/entries*', async (route) => {
    await held;
    return route.fallback();
  });
  await button(page, 'Refresh').click();
  await expect(page.getByRole('status').filter({ hasText: 'Refreshing…' })).toBeVisible();
  await expect(button(page, 'Refresh')).toBeFocused();
  answer();
  await expect(page.getByText(OLD)).toBeVisible(); // it failed again

  await page.unrouteAll({ behavior: 'wait' });
  await button(page, 'Refresh').click();
  await expect(button(page, 'Refresh')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 2, name: /March 10/ })).toBeFocused();
});

test('without a connection, Refresh says at once that it could not', async ({ page, context, add }) => {
  add('movie', 'The Long Orbit');
  await signIn(page, { day: DAY });
  await expect.poll(() => copyOf(page)).toContain('The Long Orbit');
  await stopLoads(page);
  await page.reload();
  await expect(page.getByText(OLD)).toBeVisible();
  await page.unrouteAll({ behavior: 'wait' });
  await context.setOffline(true);
  await button(page, 'Refresh').click();
  await expect(page.getByText(OLD)).toBeVisible({ timeout: 1000 });
  await context.setOffline(false);
  await expect(page.getByText(OLD)).toHaveCount(0); // by itself
});

test('an entry deleted here is not brought back by the copy', async ({ page, add }) => {
  add('movie', 'The Long Orbit');
  await signIn(page, { day: DAY });
  await expect.poll(() => copyOf(page)).toContain('The Long Orbit');
  await button(page, /The Long Orbit/).click();
  await stopLoads(page);
  await button(page, 'Delete').click();
  await expect(page.getByText('Deleted The Long Orbit')).toBeVisible();
  await expect.poll(() => copyOf(page)).not.toContain('The Long Orbit');
  await page.reload();
  await expect(page.getByText('Nothing logged.')).toBeVisible();
});

test('signing out removes the copy from this device', async ({ page, add }) => {
  add('movie', 'The Long Orbit');
  await signIn(page, { day: DAY });
  await expect.poll(() => copyOf(page)).toContain('The Long Orbit');
  await button(page, 'Sign out').click();
  await expect(page.getByLabel('Password')).toBeVisible();
  await expect.poll(() => copies(page)).toEqual([]);
});

test('an expired session without a connection shows the entries on this device', async ({ page, add }) => {
  add('movie', 'The Long Orbit');
  await signIn(page, { day: DAY });
  await expect(button(page, /The Long Orbit/)).toBeVisible();
  await expect.poll(() => copyOf(page)).toContain('The Long Orbit');
  await page.route('**/auth/v1/**', (route) => route.abort());
  await page.evaluate(() => {
    const session = JSON.parse(localStorage.getItem('log-auth'));
    localStorage.setItem('log-auth', JSON.stringify({ ...session, expires_at: 1 }));
  });
  await page.clock.install(); // the sign-in library keeps trying for 25 seconds, then waits a minute
  const pass = (text) =>
    expect(async () => {
      await page.clock.runFor(5000);
      await expect(text).toBeVisible({ timeout: 100 });
    }).toPass({ timeout: 25_000, intervals: [50] });
  await page.reload();
  await expect(button(page, /The Long Orbit/)).toBeVisible(); // at once, before the library gives up
  await expect(button(page, 'Sign out')).toBeEnabled();
  await pass(page.getByText(OLD));
  await expect(page.getByLabel('Password')).toHaveCount(0);
  change(`UPDATE entries SET title = 'The Longer Orbit' WHERE title = 'The Long Orbit';`);
  await page.unroute('**/auth/v1/**');
  await pass(button(page, /The Longer Orbit/)); // without pressing Refresh
  await expect(page.getByText(OLD)).toHaveCount(0);
});

test('every visit brings the whole copy up to date, not only the month on screen', async ({ page, add }) => {
  add('book', 'Winter Almanac', {}, '2031-01-20');
  await signIn(page, { day: DAY });
  await expect.poll(() => copyOf(page)).toContain('Winter Almanac');
  change(`UPDATE entries SET title = 'Summer Almanac' WHERE title = 'Winter Almanac';`);
  await page.route('**/rest/v1/entries*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300)); // so the copy is always there first
    return route.fallback();
  });
  await page.reload();
  // Gone altogether: the new title alone can also come from the suggestions.
  await expect.poll(() => copyOf(page)).not.toContain('Winter Almanac');
  expect(await copyOf(page)).toContain('Summer Almanac');
});

test('suggestions that could not be refreshed are marked as old', async ({ page, add }) => {
  add('tv', 'Harbor Lights', { season: 1, episode: 4 });
  await signIn(page, { day: DAY });
  await expect.poll(() => copyOf(page)).toMatch(/"recent":\[\{/);
  await page.route('**/rest/v1/entries*limit=300*', (route) => route.fulfill({ status: 400, json: { message: 'No' } }));
  await page.reload();
  await expect(button(page, /Log season 1, episode 5/)).toBeVisible();
  await expect(page.getByText(OLD)).toBeVisible();
});

test('suggestions do not come back from the copy when every entry was deleted elsewhere', async ({ page, add }) => {
  add('movie', 'The Long Orbit');
  await signIn(page, { day: DAY });
  await expect.poll(() => copyOf(page)).toMatch(/"recent":.*The Long Orbit/);
  await page.route('**/rest/v1/entries*', (route) => route.fulfill({ json: [] }));
  await page.addInitScript(() => {
    const match = CacheStorage.prototype.match;
    CacheStorage.prototype.match = async function (...args) {
      await new Promise((resolve) => setTimeout(resolve, 500)); // so the entries are there before the copy
      return match.apply(this, args);
    };
  });
  await page.reload();
  await expect(page.getByText('Nothing logged.')).toBeVisible();
  await expect.poll(() => copyOf(page)).not.toContain('The Long Orbit');
});

test('a damaged saved session leads to signing in', async ({ page }) => {
  await page.goto('/log/');
  await page.evaluate(() => localStorage.setItem('log-auth', '{"user":'));
  await page.reload();
  await expect(page.getByLabel('Password')).toBeVisible();
});

test('a session that was ended elsewhere leads to signing in and removes the copy', async ({ page, add }) => {
  add('movie', 'The Long Orbit');
  await signIn(page, { day: DAY });
  await expect.poll(() => copyOf(page)).toContain('The Long Orbit');
  await page.route('**/auth/v1/token*', (route) =>
    route.fulfill({ status: 400, json: { code: 'refresh_token_not_found', message: 'No' } }),
  );
  await page.evaluate(() => {
    const session = JSON.parse(localStorage.getItem('log-auth'));
    localStorage.setItem('log-auth', JSON.stringify({ ...session, expires_at: 1 }));
  });
  await page.reload();
  await expect(page.getByLabel('Password')).toBeVisible();
  await expect.poll(() => copies(page)).toEqual([]);
});

test('signing out in another tab signs this one out, even if the session still seems to be there', async ({
  page,
  add,
}) => {
  add('movie', 'The Long Orbit');
  await signIn(page, { day: DAY });
  await expect(button(page, /The Long Orbit/)).toBeVisible();
  // How the sign-in library tells other tabs. Here the message arrives before the change in storage.
  await page.evaluate(() => new BroadcastChannel('log-auth').postMessage({ event: 'SIGNED_OUT', session: null }));
  await expect(page.getByLabel('Password')).toBeVisible();
  await expect.poll(() => copyOf(page)).toBe('');
});

test('without a connection, nothing says the entries could not be loaded while the copy is read', async ({
  page,
  add,
}) => {
  add('movie', 'The Long Orbit');
  await signIn(page, { day: DAY });
  await expect.poll(() => copyOf(page)).toContain('The Long Orbit');
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'onLine', { get: () => false });
    const match = CacheStorage.prototype.match;
    CacheStorage.prototype.match = async function (...all) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return match.apply(this, all);
    };
    new MutationObserver(() => {
      if (document.querySelector('[role=alert]')) window.sawAlert = true;
    }).observe(document, { childList: true, subtree: true });
  });
  await page.reload();
  await expect(button(page, /The Long Orbit/)).toBeVisible();
  expect(await page.evaluate(() => window.sawAlert)).toBeUndefined();
});
