import { test as base, expect } from '@playwright/test';

// Fails a test on any uncaught page error, or any missing file on our own hosts.
export const test = base.extend({
  page: async ({ page }, use) => {
    const problems = [];
    page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
    page.on('response', (r) => {
      if (new URL(r.url()).hostname.endsWith('localhost') && r.status() >= 400) {
        problems.push(`${r.status()} ${r.url()}`);
      }
    });
    await use(page);
    expect(problems).toEqual([]);
  },
});

export { expect };

export async function checkManifest(page) {
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const url = new URL(href, page.url());
  const manifest = await (await page.request.get(url.href)).json();
  for (const target of [manifest.start_url, manifest.scope, ...manifest.icons.map((i) => i.src)]) {
    const res = await page.request.get(new URL(target, url).href);
    expect(res.status(), target).toBe(200);
  }
  return {
    start: new URL(manifest.start_url, url).pathname,
    scope: new URL(manifest.scope, url).pathname,
  };
}

export async function workerScope(page) {
  return page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return new URL(reg.scope).pathname;
  });
}

export async function logMovie(page, title) {
  await page.evaluate(() => window.showSection('lifelog'));
  await page.locator('#lifelog').getByRole('button', { name: 'Log Activity' }).click();
  await page.locator('#logType').selectOption('movie');
  await page.locator('#field_title').fill(title);
  await page.locator('#logForm button[type="submit"]').click();
}

export async function expectMovieSaved(page, title) {
  await page.reload();
  await page.waitForFunction(() => typeof window.openLogModal === 'function');
  await page.evaluate(() => window.showSection('lifelog'));
  await expect(page.locator('#lifelog').getByText(title)).toBeVisible();
  await page.evaluate(() => {
    window.showSection('library');
    window.setLibraryType('movie');
  });
  await expect(page.locator('#libraryContent').getByText(title)).toBeVisible();
}
