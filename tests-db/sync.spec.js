import { test, expect, logMovie } from '../tests/helpers.js';

test.beforeEach(async ({ request, baseURL }) => {
  const config = await (await request.get(`${baseURL}/lifelog/js/admin-config.js`)).text();
  expect(config, 'start the local database with: npm run db').toContain('127.0.0.1');
});

test('visitors see published travel posts', async ({ page }) => {
  await page.goto('/travel/');
  await page.getByText('Sample Ridge Trail').click();
  await expect(page.getByRole('heading', { name: 'Sample Ridge Trail' })).toBeVisible();
});

const signIn = async (page, baseURL) => {
  await page.goto(`${baseURL}/lifelog/`);
  await page.locator('#loginEmail').fill('you@example.com');
  await page.locator('#loginPassword').fill('local-test-only');
  await page.locator('#primaryAuthBtn').click();
  await page.waitForURL(/dashboard/);
  await page.waitForFunction(() => typeof window.openLogModal === 'function');
};

const cloudLog = (page) => page.evaluate(() => window.dataService.getCloudOnly('lifeLog'));
const settled = (page) => page.evaluate(() => window.dataService._saveQueue.lifeLog);
const titles = (log) => log.map((e) => e.data.title);
const isLifeLog = (url) => url.pathname.endsWith('/user_data') && url.search.includes('lifeLog');

test('a life log entry syncs to a second device', async ({ page, browser, baseURL }) => {
  const title = `Synced ${Date.now()}`;
  await signIn(page, baseURL);
  await logMovie(page, title);
  expect(await settled(page)).toBe(true);

  const second = await browser.newContext();
  const other = await second.newPage();
  await signIn(other, baseURL);
  await other.evaluate(() => window.showSection('lifelog'));
  await expect(other.locator('#lifelog').getByText(title)).toBeVisible();
  await second.close();
});

test('logging after a failed load keeps everything already in the cloud', async ({ page, baseURL }) => {
  const title = `After failed load ${Date.now()}`;
  let failing = true;
  await page.route(isLifeLog, (route) => (failing ? route.abort() : route.continue()));
  await signIn(page, baseURL);
  await expect(page.getByText('Could not load from the cloud')).toBeVisible();
  failing = false;
  await logMovie(page, title);
  expect(await settled(page)).toBe(true);
  const log = await cloudLog(page);
  expect(log.length).toBeGreaterThan(3000);
  expect(titles(log)).toContain(title);
});

test('two devices logging at once keep both entries', async ({ page, browser, baseURL }) => {
  const stamp = Date.now();
  const second = await browser.newContext();
  const other = await second.newPage();
  await signIn(page, baseURL);
  await signIn(other, baseURL);
  await logMovie(page, `Phone ${stamp}`);
  expect(await settled(page)).toBe(true);
  for (const n of [1, 2]) {
    await logMovie(other, `Laptop ${n} ${stamp}`);
    expect(await settled(other)).toBe(true);
  }
  expect(titles(await cloudLog(page))).toEqual(
    expect.arrayContaining([`Phone ${stamp}`, `Laptop 1 ${stamp}`, `Laptop 2 ${stamp}`]),
  );
  await second.close();
});

test('a failed cloud save says so', async ({ page, baseURL }) => {
  await signIn(page, baseURL);
  await page.route('**/rest/v1/user_data*', (route) =>
    route.request().method() === 'POST' ? route.abort() : route.continue(),
  );
  await logMovie(page, 'Unsaved');
  expect(await settled(page)).toBe(false);
  await expect(page.getByText('Not saved to the cloud')).toBeVisible();
});

test('sign-in lasts across visits, and signing out ends it', async ({ page, baseURL }) => {
  await page.goto(`${baseURL}/lifelog/`);
  await page.locator('#loginEmail').fill('you@example.com');
  await page.locator('#loginPassword').fill('wrong-password');
  await page.locator('#primaryAuthBtn').click();
  await expect(page.locator('#loginError')).toBeVisible();

  await signIn(page, baseURL);
  await page.goto(`${baseURL}/lifelog/`);
  await page.waitForURL(/dashboard/);
  await page.waitForFunction(() => typeof window.openLogModal === 'function');
  await expect(page.locator('#userEmail')).toHaveText('you@example.com');

  await page.evaluate(() => window.dataService.signOut());
  await page.goto(`${baseURL}/lifelog/`);
  await expect(page.locator('#supabaseLoginForm')).toBeVisible();
});
