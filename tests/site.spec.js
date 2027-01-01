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

test('a deleted entry stays deleted after refreshing', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  const entry = { id: 'gone', type: 'movie', date: new Date().toLocaleDateString('en-CA'), data: { title: 'Gone' } };
  await page.goto('/lifelog/');
  await page.evaluate((e) => localStorage.setItem('lifeErp_lifeLog', JSON.stringify([e])), entry);
  await page.goto('/lifelog/dashboard.html');
  const ready = () => page.waitForFunction(() => typeof window.openLogModal === 'function');
  await ready();
  await page.evaluate(() => window.deleteEntry('gone'));
  for (let i = 0; i < 2; i++) {
    await page.reload();
    await ready();
    await page.evaluate(() => window.showSection('lifelog'));
    await page.waitForTimeout(200); // the page refreshes its data in the background
    await expect(page.locator('#lifelog').getByText('Gone', { exact: true })).toHaveCount(0);
  }
});

test('portfolio contact links open and the logo scrolls up', async ({ page }) => {
  await page.goto('/');
  // Runs after the page's own handlers; stops the browser from opening a mail or phone app.
  await page.evaluate(() =>
    window.addEventListener('click', (e) => {
      window.wasBlocked = e.defaultPrevented;
      e.preventDefault();
    }),
  );
  for (const kind of ['email', 'phone']) {
    const link = page.locator(`[data-contact="${kind}"]`).first();
    expect(await link.getAttribute('href')).toMatch(kind === 'email' ? /^mailto:.+@/ : /^tel:\+/);
    await link.click();
    expect(await page.evaluate(() => window.wasBlocked), kind).toBe(false);
  }
  await page.evaluate(() => window.scrollTo({ top: 1500, behavior: 'instant' }));
  await page.getByRole('link', { name: 'JG' }).click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test('every portfolio link and button has a name', async ({ page }) => {
  await page.goto('/');
  const unnamed = await page.evaluate(() =>
    [...document.querySelectorAll('a, button')]
      .filter((el) => !el.textContent?.trim() && !el.getAttribute('aria-label'))
      .map((el) => el.outerHTML.slice(0, 120)),
  );
  expect(unnamed).toEqual([]);
});
