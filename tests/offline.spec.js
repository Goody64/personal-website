// Life log v2 opens without a connection, from the files its service worker keeps.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { expect, test as base } from './helpers.js';

const READY = 'No database is connected to this build.';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

/** Serves the built app. A test can answer a request for one file itself, as a live server would. */
const test = base.extend({
  // eslint-disable-next-line no-empty-pattern
  site: async ({}, use) => {
    // A page that names no icon makes the browser ask for this one.
    const answers = { 'favicon.ico': (response) => response.writeHead(204).end() };
    const server = createServer(async (request, response) => {
      const name = new URL(request.url, 'http://localhost').pathname.slice(1) || 'index.html';
      if (answers[name]) return answers[name](response);
      const body = await readFile(path.join('dist-test/site/log', name));
      const type = TYPES[path.extname(name)] ?? 'application/octet-stream';
      // Some hosts send Vary, and the page asks for its script with an Origin where the worker does not.
      response.writeHead(200, { 'Content-Type': type, Vary: 'Origin' }).end(body);
    });
    await new Promise((resolve) => server.listen(0, resolve));
    await use({ url: `http://localhost:${server.address().port}/`, answers });
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  },
});

const html = (body, headers) => (response) =>
  response.writeHead(200, { 'Content-Type': 'text/html', ...headers }).end(body);

async function open(page, site) {
  await page.goto(site.url);
  await expect(page.getByText(READY)).toBeVisible();
  await page.evaluate(async () => {
    const { active } = await navigator.serviceWorker.ready;
    if (active.state === 'activated') return;
    await new Promise((resolve) => active.addEventListener('statechange', resolve, { once: true }));
  });
}

test('the page opens without a connection after one visit', async ({ page, context, site }) => {
  await open(page, site);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(READY)).toBeVisible();
  // Loading throws if a font file is missing.
  const fonts = await page.evaluate(async () => (await document.fonts.load('1rem "Familjen Grotesk Variable"')).length);
  expect(fonts).toBeGreaterThan(0);
  expect(await page.evaluate(() => getComputedStyle(document.body).margin)).toBe('0px');
});

test('the newest page is used while there is a connection, also when the browser kept an older one', async ({
  page,
  site,
}) => {
  const built = await readFile('dist-test/site/log/index.html');
  site.answers['index.html'] = html(built, { 'Cache-Control': 'max-age=600' });
  await open(page, site);
  await page.goto('about:blank');
  site.answers['index.html'] = html('Newer');
  await page.goto(site.url);
  await expect(page.getByText('Newer')).toBeVisible();
});

test('the kept page fits the kept files when the server changes during the first visit', async ({
  page,
  context,
  site,
}) => {
  const built = await readFile('dist-test/site/log/index.html');
  site.answers['index.html'] = (response) => {
    site.answers['index.html'] = html('<script type="module" src="./assets/newer.js"></script>');
    html(built)(response);
  };
  await open(page, site);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(READY)).toBeVisible();
});

const failures = {
  'the server fails': (response) => response.writeHead(503).end('Down'),
  'the server does not answer': () => {},
  'the page stops halfway': (response) => response.writeHead(200, { 'Content-Type': 'text/html' }).write('<!doctype'),
};
for (const [name, answer] of Object.entries(failures)) {
  test(`the kept page opens when ${name}`, async ({ page, site }) => {
    await open(page, site);
    site.answers['index.html'] = answer;
    await page.reload({ timeout: 10_000 });
    await expect(page.getByText(READY)).toBeVisible();
  });
}

test('a new version replaces the older page, not the entries or the other apps', async ({ page, site }) => {
  await open(page, site);
  const names = () => page.evaluate(async () => (await caches.keys()).sort());
  const [older] = await names();
  await page.evaluate(() => Promise.all(['lifeerp-shell-1', 'log-copy-1'].map((name) => caches.open(name))));
  const worker = await readFile('dist-test/site/log/sw.js', 'utf8');
  expect(worker).toContain(older);
  site.answers['sw.js'] = (response) =>
    response.writeHead(200, { 'Content-Type': TYPES['.js'] }).end(worker.replace(older, 'log-page-newer'));
  await page.reload();
  await expect.poll(names).toEqual(['lifeerp-shell-1', 'log-copy-1', 'log-page-newer']);
});
