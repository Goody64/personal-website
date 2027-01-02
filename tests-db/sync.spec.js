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

const ready = (page) => page.waitForFunction(() => typeof window.openLogModal === 'function');
/** Waits until a refreshed page has caught up with the cloud and saved, so a test's own read cannot overlap a save. */
const refreshed = async (page) => {
  await page.waitForFunction(() => !window.dataService._mergeBeforeSave.size);
  await page.evaluate(() => Promise.all(Object.values(window.dataService._saveQueue)));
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

test('a deleted entry stays deleted when signed in', async ({ page, baseURL }) => {
  page.on('dialog', (d) => d.accept());
  const title = `Deleted ${Date.now()}`;
  await signIn(page, baseURL);
  await logMovie(page, title);
  expect(await settled(page)).toBe(true);
  await page.reload();
  await page.waitForFunction(() => typeof window.openLogModal === 'function');
  await refreshed(page);
  await page.evaluate(async (t) => {
    const log = await window.dataService.getCloudOnly('lifeLog');
    window.deleteEntry(log.find((e) => e.data.title === t).id);
  }, title);
  expect(await settled(page)).toBe(true);
  await page.reload();
  await page.waitForFunction(() => typeof window.openLogModal === 'function');
  await refreshed(page);
  await settled(page);
  expect(titles(await cloudLog(page))).not.toContain(title);
});

test('signing out never silently drops an unsaved entry', async ({ page, baseURL }) => {
  const title = `Kept ${Date.now()}`;
  let failing = true;
  await page.route('**/rest/v1/user_data*', (route) =>
    failing && route.request().method() === 'POST' ? route.abort() : route.continue(),
  );
  await signIn(page, baseURL);
  await logMovie(page, title);
  expect(await settled(page)).toBe(false);

  const asked = page.waitForEvent('dialog').then((d) => d.dismiss().then(() => d.message()));
  await page.evaluate(() => document.getElementById('logoutBtn').click());
  expect(await asked).toMatch(/only on this device/);
  expect(page.url()).toContain('dashboard');

  failing = false;
  await page.evaluate(() => document.getElementById('logoutBtn').click());
  await page.waitForURL(/logout=1/);
  await signIn(page, baseURL);
  expect(titles(await cloudLog(page))).toContain(title);
});

/** Refreshes the page, but the cloud copy of the life log takes a while to arrive. */
async function slowRefresh(page) {
  await page.route(isLifeLog, async (route) => {
    if (route.request().method() === 'GET') await new Promise((done) => setTimeout(done, 1000));
    await route.continue();
  });
  await page.reload();
  await ready(page);
}

/** Opens the app on a laptop, then logs an entry on a phone that the laptop has not seen. */
async function phoneLogged(page, browser, baseURL, title) {
  await signIn(page, baseURL);
  const phone = await (await browser.newContext()).newPage();
  await signIn(phone, baseURL);
  await logMovie(phone, title);
  expect(await settled(phone)).toBe(true);
  await phone.context().close();
}

test('saving something else during a refresh keeps entries from another device', async ({ page, browser, baseURL }) => {
  const stamp = Date.now();
  await phoneLogged(page, browser, baseURL, `Phone ${stamp}`);
  await slowRefresh(page);
  await page.evaluate(() => /* global saveData */ saveData('goals', []));
  await refreshed(page);
  await logMovie(page, `Laptop ${stamp}`);
  expect(await settled(page)).toBe(true);
  expect(titles(await cloudLog(page))).toEqual(expect.arrayContaining([`Phone ${stamp}`, `Laptop ${stamp}`]));
});

test('logging during a refresh keeps entries from another device', async ({ page, browser, baseURL }) => {
  page.on('dialog', (d) => d.accept());
  const stamp = Date.now();
  await phoneLogged(page, browser, baseURL, `Phone ${stamp}`);
  await slowRefresh(page);
  await logMovie(page, `During ${stamp}`);
  await refreshed(page);
  await expect(page.locator('#lifelog').getByText(`Phone ${stamp}`)).toBeVisible();
  await logMovie(page, `After ${stamp}`);
  expect(await settled(page)).toBe(true);
  expect(titles(await cloudLog(page))).toEqual(
    expect.arrayContaining([`Phone ${stamp}`, `During ${stamp}`, `After ${stamp}`]),
  );

  // Once the refresh is done, deleting works normally again.
  await page.evaluate(async (t) => {
    const log = await window.dataService.getCloudOnly('lifeLog');
    window.deleteEntry(log.find((e) => e.data.title === t).id);
  }, `After ${stamp}`);
  expect(await settled(page)).toBe(true);
  expect(titles(await cloudLog(page))).not.toContain(`After ${stamp}`);
});

test('an unsaved entry survives sign-out even when browser storage is full', async ({ page, baseURL }) => {
  const title = `Full storage ${Date.now()}`;
  let failing = true;
  await signIn(page, baseURL);
  await page.route('**/rest/v1/user_data*', (route) =>
    failing && route.request().method() === 'POST' ? route.abort() : route.continue(),
  );
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await logMovie(page, title);
  expect(await settled(page)).toBe(false);
  failing = false;
  await page.evaluate(() => document.getElementById('logoutBtn').click());
  await page.waitForURL(/logout=1/);
  await signIn(page, baseURL);
  expect(titles(await cloudLog(page))).toContain(title);
});

test('an ordinary refresh shows no warning', async ({ page, baseURL }) => {
  await signIn(page, baseURL);
  await page.reload();
  await ready(page);
  await expect(page.getByText('Could not load from the cloud')).toHaveCount(0);
});

for (const wait of [0, 300, 700]) {
  test(`signing out ${wait} ms after a refresh does not ask about unsaved changes`, async ({ page, baseURL }) => {
    const asked = [];
    page.on('dialog', (d) => d.accept().then(() => asked.push(d.message())));
    await signIn(page, baseURL);
    await page.route('**/rest/v1/user_data*', async (route) => {
      await new Promise((done) => setTimeout(done, 100));
      await route.continue();
    });
    await page.reload();
    await ready(page);
    await page.waitForTimeout(wait);
    await page.evaluate(() => document.getElementById('logoutBtn').click());
    await page.waitForURL(/logout=1/);
    expect(asked).toEqual([]);
  });
}

test('opening settings does not make a later save erase a task from another device', async ({ page, baseURL }) => {
  const id = `phone-${Date.now()}`;
  await signIn(page, baseURL);
  const kept = await page.evaluate(async (taskId) => {
    const { dataService } = window;
    const user = (await dataService.getSession()).user.id;
    const row = { user_id: user, domain: 'tasks', updated_at: new Date().toISOString() };
    const task = { id: taskId, title: 'From the phone', createdAt: Date.now() };
    const { error } = await dataService._supabase
      .from('user_data')
      .upsert({ ...row, data: [task] }, { onConflict: 'user_id,domain' });
    if (error) throw error;
    window.showSection('settings');
    await window.updateCloudSyncStatus?.();
    await new Promise((done) => setTimeout(done, 1000));
    await dataService.save('tasks', [{ id: 'laptop', title: 'x', createdAt: Date.now() }]);
    return (await dataService.getCloudOnly('tasks')).map((t) => t.id);
  }, id);
  expect(kept).toContain(id);
});

for (const copy of [null, '[]']) {
  test(`signing out with a lost browser copy (${copy}) keeps the cloud copy`, async ({ page, baseURL }) => {
    await signIn(page, baseURL);
    const saved = await cloudLog(page);
    expect(saved.length).toBeGreaterThan(3000);
    await page.evaluate((left) => {
      const { dataService } = window;
      const key = dataService._key('lifeLog');
      if (left === null) localStorage.removeItem(key);
      else localStorage.setItem(key, left);
      dataService._markUnsaved('lifeLog', true);
    }, copy);
    await page.evaluate(() => document.getElementById('logoutBtn').click());
    await page.waitForURL(/logout=1/);
    await signIn(page, baseURL);
    const after = await cloudLog(page);
    if (!after.length) await page.evaluate((log) => window.dataService.save('lifeLog', log), saved);
    expect(after.length).toBe(saved.length);
  });
}

test('signing out asks before deleting entries logged while signed out', async ({ page, baseURL }) => {
  await signIn(page, baseURL);
  await page.evaluate(() => {
    const entry = { id: 'x', type: 'movie', date: '2026-01-02', createdAt: 1, data: { title: 'x' } };
    localStorage.setItem('lifeErp_lifeLog', JSON.stringify([entry]));
  });
  const asked = page.waitForEvent('dialog').then((d) => d.dismiss().then(() => d.message()));
  await page.evaluate(() => document.getElementById('logoutBtn').click());
  expect(await asked).toMatch(/only on this device/);
  expect(page.url()).toContain('dashboard');
  expect(await page.evaluate(() => localStorage.getItem('lifeErp_lifeLog'))).toContain('movie');
});

test('an entry only the browser has reaches the cloud after a refresh', async ({ page, baseURL }) => {
  await signIn(page, baseURL);
  // What an older version left after a failed save: no note that it is unsaved.
  await page.evaluate(() => {
    const { dataService } = window;
    const key = dataService._key('lifeLog');
    const log = JSON.parse(localStorage.getItem(key));
    const entry = { type: 'movie', date: '2026-01-02', createdAt: 1, data: { title: 'x' } };
    localStorage.setItem(key, JSON.stringify([...log, { id: 'only-here', ...entry }]));
    dataService._markUnsaved('lifeLog', false);
  });
  await page.reload();
  await ready(page);
  await refreshed(page);
  await page.evaluate(() => document.getElementById('logoutBtn').click());
  await page.waitForURL(/logout=1/);
  await signIn(page, baseURL);
  expect((await cloudLog(page)).map((e) => e.id)).toContain('only-here');
});

test('signing out does not ask about signed-out entries the account already has', async ({ page, baseURL }) => {
  const asked = [];
  page.on('dialog', (d) => d.accept().then(() => asked.push(d.message())));
  await signIn(page, baseURL);
  await page.evaluate(() => {
    const copy = localStorage.getItem(window.dataService._key('lifeLog'));
    localStorage.setItem('lifeErp_lifeLog', JSON.stringify(JSON.parse(copy).slice(0, 5)));
  });
  await page.evaluate(() => document.getElementById('logoutBtn').click());
  await page.waitForURL(/logout=1/);
  expect(asked).toEqual([]);
});

test('signing out keeps changes and deletions made on another device', async ({ page, baseURL }) => {
  await signIn(page, baseURL);
  const habit = { id: `h-${Date.now()}`, name: 'Read', createdAt: 1, completions: [] };
  await page.evaluate(async (old) => {
    const { dataService } = window;
    await dataService.save('habits', [old, { ...old, id: 'deleted-on-phone' }]);
    const user_id = (await dataService.getSession()).user.id;
    const ticked = [{ ...old, completions: ['2026-01-02'] }];
    const row = { user_id, domain: 'habits', data: ticked, updated_at: new Date().toISOString() };
    const { error } = await dataService._supabase.from('user_data').upsert(row, { onConflict: 'user_id,domain' });
    if (error) throw error;
    sessionStorage.clear(); // like opening a new tab
  }, habit);
  await page.reload();
  await ready(page);
  await page.evaluate(() => document.getElementById('logoutBtn').click());
  await page.waitForURL(/logout=1/);
  await signIn(page, baseURL);
  const habits = await page.evaluate(() => window.dataService.getCloudOnly('habits'));
  expect(habits).toEqual([{ ...habit, completions: ['2026-01-02'] }]);
});

test('signing out after the session expired asks before deleting unsaved changes', async ({ page, baseURL }) => {
  await signIn(page, baseURL);
  await page.route('**/rest/v1/user_data*', (r) => (r.request().method() === 'POST' ? r.abort() : r.continue()));
  await logMovie(page, 'Not saved');
  expect(await settled(page)).toBe(false);
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) if (key.startsWith('sb-')) localStorage.removeItem(key);
  });
  await page.reload();
  await ready(page);
  const asked = page.waitForEvent('dialog', { timeout: 8000 });
  asked.then((d) => d.dismiss()).catch(() => {});
  await page.evaluate(() => document.getElementById('logoutBtn').click());
  expect((await asked).message()).toMatch(/only on this device/);
  const kept = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(kept).toContain('Not saved');
});

test("saving leaves other accounts' page copies alone", async ({ page, baseURL }) => {
  await signIn(page, baseURL);
  const other = await page.evaluate(async () => {
    const key = 'lifeErp_dashboardCache_someone-else';
    sessionStorage.setItem(key, JSON.stringify({ goals: [] }));
    await saveData('goals', [{ id: 'mine', title: 'Mine', createdAt: 1 }]);
    return sessionStorage.getItem(key);
  });
  expect(JSON.parse(other)).toEqual({ goals: [] });
});
