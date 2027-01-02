// Each app must also work alone at the root of its own domain.
import { test, expect, checkManifest, workerScope, logMovie, expectMovieSaved } from './helpers.js';

const at = (app, path = '/') => `http://${app}.localhost:4199${path}`;

test('portfolio stands alone', async ({ page }) => {
  await page.goto(at('portfolio'));
  await expect(page).toHaveTitle(/Jacob/);
  await expect(page.locator('a[href="https://travel.jacobgoodman.me/"]').first()).toBeAttached();
});

test('travel stands alone', async ({ page }) => {
  await page.goto(at('travel'));
  expect(await checkManifest(page)).toEqual({ start: '/', scope: '/' });
  expect(await workerScope(page)).toBe('/');
  await page.goto(at('travel', '/post.html?id=missing'));
  await expect(page.locator('body')).toContainText(/not found/i);
});

test('life log stands alone', async ({ page }) => {
  await page.goto(at('life', '/dashboard.html'));
  expect(await checkManifest(page)).toEqual({ start: '/dashboard.html', scope: '/' });
  expect(await workerScope(page)).toBe('/');
  await page.waitForFunction(() => typeof window.openLogModal === 'function');
  await logMovie(page, 'Standalone Movie');
  await expectMovieSaved(page, 'Standalone Movie');
});

test('life log v2 stands alone and says when it has no database', async ({ page }) => {
  for (const address of [at('log'), '/log/']) {
    await page.goto(address);
    await expect(page).toHaveTitle('Life log');
    await expect(page.getByRole('alert')).toContainText('No database');
  }
});
