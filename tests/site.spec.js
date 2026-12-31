import { test, expect, checkManifest, workerScope, logMovie, expectMovieSaved } from './helpers.js';

test('portfolio loads and links to travel', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/Jacob/);
  expect(await checkManifest(page)).toEqual({ start: '/', scope: '/' });
  expect(await workerScope(page)).toBe('/');
  const link = page.getByRole('link', { name: /travel/i, includeHidden: true }).first();
  expect(await link.evaluate((a) => new URL(a.href).pathname)).toBe('/travel/');
});

test('travel pages load and link home', async ({ page }) => {
  await page.goto('/travel/');
  expect(await checkManifest(page)).toEqual({ start: '/travel/', scope: '/travel/' });
  expect(await workerScope(page)).toBe('/travel/');
  await expect(page.locator('a[href="../"], a[href="/"]').first()).toBeVisible();
  await page.goto('/travel/post.html?id=missing');
  await expect(page.locator('body')).toContainText(/not found/i);
  await page.goto('/travel/editor.html');
  await expect(page.locator('body')).toContainText(/configured/i);
});

test('life log saves an entry to the calendar and library', async ({ page }) => {
  await page.goto('/lifelog/');
  await page.goto('/lifelog/dashboard.html');
  expect(await checkManifest(page)).toEqual({ start: '/lifelog/dashboard.html', scope: '/lifelog/' });
  expect(await workerScope(page)).toBe('/lifelog/');
  await page.waitForFunction(() => typeof window.openLogModal === 'function');
  await logMovie(page, 'Split Test Movie');
  await expectMovieSaved(page, 'Split Test Movie');
});
