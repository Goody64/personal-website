// Life log v2: the app shell and sign-in, against the local test database.
import { test as base, expect } from '../tests/helpers.js';
import { signIn } from './log-helpers.js';
import { OWNER, OTHER, change } from './sql.js';

const test = base.extend({
  /** Adds entries for one test and removes them afterwards. */
  // eslint-disable-next-line no-empty-pattern -- Playwright requires the braces
  entries: async ({}, use) => {
    const ids = [];
    await use((rows) => {
      for (const { user = OWNER, title, day = 'today', time = null, deleted = false } of rows) {
        const id = crypto.randomUUID();
        ids.push(id);
        change(`INSERT INTO entries (id, user_id, type, title, date, start_time, deleted_at) VALUES
          ('${id}', '${user}', 'movie', '${title}', '${localDay(day === 'today' ? 0 : -1)}',
          ${time ? `'${time}'` : 'NULL'}, ${deleted ? 'now()' : 'NULL'});`);
      }
    });
    if (ids.length) change(`DELETE FROM entries WHERE id IN ('${ids.join("','")}');`);
  },
});

const localDay = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};

const signOut = (page) => page.getByRole('button', { name: 'Sign out' });

test("signing in shows today's entries and lasts across a reload", async ({ page, entries }) => {
  entries([
    { title: 'Seen today', time: '20:30' },
    { title: 'Seen yesterday', day: 'yesterday' },
    { title: 'Deleted today', deleted: true },
  ]);
  await signIn(page);
  await expect(page.getByRole('listitem')).toHaveText(/Seen today/);
  await page.reload();
  await expect(page.getByRole('listitem')).toHaveText(/Seen today/);
});

test("another account's entries are never shown", async ({ page, entries }) => {
  change(`INSERT INTO auth.users (id, email) VALUES ('${OTHER}', 'other@example.com') ON CONFLICT DO NOTHING;`);
  try {
    entries([{ title: 'Not yours', user: OTHER }]);
    await signIn(page);
    await expect(page.getByText('Nothing logged.')).toBeVisible();
    await expect(page.getByText('Not yours')).toHaveCount(0);
  } finally {
    change(`DELETE FROM auth.users WHERE id = '${OTHER}';`);
  }
});

test('signing out returns to the sign-in form and stays signed out', async ({ page }) => {
  await signIn(page);
  await signOut(page).click();
  await expect(page.getByLabel('Password')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Password')).toBeVisible();
});

test('the old life log stays signed in when v2 signs out', async ({ page }) => {
  await page.goto('/lifelog/');
  await page.locator('#loginEmail').fill('you@example.com');
  await page.locator('#loginPassword').fill('local-test-only');
  await page.locator('#primaryAuthBtn').click();
  await page.waitForURL(/dashboard/);
  await signIn(page);
  await signOut(page).click();
  await expect(page.getByLabel('Password')).toBeVisible();
  await page.goto('/lifelog/dashboard.html');
  await page.waitForFunction(() => typeof window.openLogModal === 'function');
  const user = await page.evaluate(
    async () => (await window.dataService._supabase.auth.refreshSession()).data.user?.email,
  );
  expect(user).toBe('you@example.com');
});

test('a wrong password says so and keeps the email', async ({ page }) => {
  await signIn(page, { password: 'wrong' });
  await expect(page.getByRole('alert')).toHaveText('Wrong email or password.');
  await expect(page.getByLabel('Email')).toHaveValue('you@example.com');
});

test('signing in without a connection says so', async ({ page }) => {
  await page.route('**/auth/v1/token*', (route) => route.abort());
  await signIn(page);
  await expect(page.getByRole('alert')).toHaveText(/connection/);
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled();
});

test('a failed load says so and can be retried', async ({ page, entries }) => {
  entries([{ title: 'Found on retry' }]);
  await page.route('**/rest/v1/entries*', (route) => route.abort());
  await signIn(page);
  await expect(page.getByRole('alert')).toContainText('could not be loaded', { timeout: 15_000 }); // after retries
  await page.unroute('**/rest/v1/entries*');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Found on retry')).toBeVisible();
});

test('signing out works without a connection', async ({ page }) => {
  await signIn(page);
  await expect(signOut(page)).toBeVisible();
  await page.route('**/auth/v1/logout*', (route) => route.abort());
  await signOut(page).click();
  await expect(page.getByLabel('Password')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Password')).toBeVisible();
});

test('signing out shows it is working while an expired session waits for a connection', async ({ page }) => {
  test.slow(); // the sign-in library keeps trying for about 25 seconds
  await signIn(page);
  await expect(signOut(page)).toBeVisible();
  await page.route('**/auth/v1/**', (route) => route.abort());
  await page.evaluate(() => {
    const session = JSON.parse(localStorage.getItem('log-auth'));
    localStorage.setItem('log-auth', JSON.stringify({ ...session, expires_at: 1 }));
  });
  await signOut(page).click();
  await expect(page.getByRole('button', { name: 'Signing out…' })).toBeDisabled();
  await expect(page.getByLabel('Password')).toBeVisible({ timeout: 45_000 });
  await page.reload();
  await expect(page.getByLabel('Password')).toBeVisible();
});

test('an expired session without a connection says so instead of looking signed out', async ({ page }) => {
  test.slow(); // the sign-in library keeps trying for about 25 seconds
  await signIn(page);
  await expect(signOut(page)).toBeVisible();
  await page.route('**/auth/v1/**', (route) => route.abort());
  await page.evaluate(() => {
    const session = JSON.parse(localStorage.getItem('log-auth'));
    localStorage.setItem('log-auth', JSON.stringify({ ...session, expires_at: 1 }));
  });
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('still signed in', { timeout: 45_000 });
  await expect(page.getByLabel('Password')).toHaveCount(0);
  await expect(signOut(page)).toBeEnabled();
  await page.unroute('**/auth/v1/**');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(signOut(page)).toBeVisible();
});

test('Google is offered only once it is switched on', async ({ page }) => {
  const google = page.getByRole('button', { name: 'Continue with Google' });
  const settings = page.waitForResponse('**/auth/v1/settings');
  await page.goto('/log/');
  await settings;
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(google).toHaveCount(0);

  await page.route('**/auth/v1/settings', (route) => route.fulfill({ json: { external: { google: true } } }));
  await page.route('**/auth/v1/authorize*', (route) => route.fulfill({ body: 'Google' }));
  await page.reload();
  await google.click();
  await page.waitForURL(/authorize/);
  const sent = new URL(page.url()).searchParams;
  expect(sent.get('provider')).toBe('google');
  expect(sent.get('redirect_to')).toMatch(/\/log\/$/);
});

test('a cancelled Google sign-in says so without repeating text from the address', async ({ page }) => {
  await page.goto('/log/?error=access_denied&error_description=Call+this+number');
  await expect(page.getByRole('alert')).toHaveText('Google sign-in did not finish. Try again.');
  await expect(page.getByText('Call this number')).toHaveCount(0);
});

test('a Google sign-in that cannot be completed says so', async ({ page }) => {
  await page.goto('/log/?code=not-a-real-code');
  await expect(page.getByRole('alert')).toHaveText('Google sign-in did not finish. Try again.');
});

test('the Google message does not come back after signing in and out', async ({ page }) => {
  await page.goto('/log/?error=access_denied');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByLabel('Email').fill('you@example.com');
  await page.getByLabel('Password').fill('local-test-only');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await signOut(page).click();
  await expect(page.getByLabel('Password')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
