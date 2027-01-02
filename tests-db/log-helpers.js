import { test as base } from '../tests/helpers.js';
import { OWNER, change } from './sql.js';

/** Signs in to life log v2, opening it on a day if one is given. */
export async function signIn(page, { password = 'local-test-only', day = '' } = {}) {
  await page.goto(`/log/${day && `#${day}`}`);
  await page.getByLabel('Email').fill('you@example.com');
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

export const DAY = '2031-03-10';
const tidy = () => change(`DELETE FROM entries WHERE user_id = '${OWNER}' AND date >= '2031-01-01';`);

export const test = base.extend({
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
export const saved = () =>
  JSON.parse(
    change(`SELECT coalesce(json_agg(e ORDER BY title, details->>'episode'), '[]') FROM entries e
      WHERE user_id = '${OWNER}' AND date >= '2031-01-01' AND deleted_at IS NULL;`).join(''),
  );
export const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' });
export const openLog = (page) => button(page, 'Log').click();
export const submit = (page) => page.getByRole('dialog').getByRole('button', { name: 'Log', exact: true }).click();
/** What just happened. The one above it says when entries may be out of date. */
export const message = (page) => page.locator('main .message[role=status]').last();

/** From the next time the page opens, no copy of the entries is found on this device. */
export const withoutCopy = (page) =>
  page.addInitScript(() => {
    CacheStorage.prototype.match = async () => undefined;
  });

/** Lets one kind of request reach the database, but loses the answer. */
export const loseAnswers = (page, method) =>
  page.route('**/rest/v1/entries*', async (route) => {
    if (route.request().method() !== method) return route.fallback();
    await route.fetch();
    return route.abort();
  });
export const startLogging = async (page, activity) => {
  await openLog(page);
  await page.locator('.activities').getByRole('button', { name: activity, exact: true }).click();
};
export const movie = (page) => page.getByRole('combobox', { name: 'Movie' });
export const openEntry = (page) => page.getByRole('listitem').getByRole('button').click();
