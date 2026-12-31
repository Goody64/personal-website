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

test('a life log entry syncs to a second device', async ({ page, browser, baseURL }) => {
  const title = `Synced ${Date.now()}`;
  const signIn = async (p) => {
    await p.goto(`${baseURL}/lifelog/`);
    await p.locator('#loginEmail').fill('you@example.com');
    await p.locator('#loginPassword').fill('local-test-only');
    await p.locator('#primaryAuthBtn').click();
    await p.waitForURL(/dashboard/);
    await p.waitForFunction(() => typeof window.openLogModal === 'function');
  };
  await signIn(page);
  const saved = page.waitForResponse(
    (r) => r.url().includes('/rest/v1/user_data') && r.request().method() === 'POST'
      && r.request().postData().includes(title),
  );
  await logMovie(page, title);
  expect((await saved).ok()).toBe(true);

  const second = await browser.newContext();
  const other = await second.newPage();
  await signIn(other);
  await other.evaluate(() => window.showSection('lifelog'));
  await expect(other.locator('#lifelog').getByText(title)).toBeVisible();
  await second.close();
});
