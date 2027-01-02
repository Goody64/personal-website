import { test, expect } from './helpers.js';

const EVIL = `<img src=x onerror="window.hacked=1">'"><b>Bob's</b>`;
const id = 'abc';
const date = new Date().toLocaleDateString('en-CA');
const log = (type, data) => ({ id: `${type}1`, type, date, createdAt: 1, data });

const DATA = {
  tasks: [{ id, title: EVIL, description: EVIL, status: 'todo', dueDate: date }],
  goals: [{ id, title: EVIL, description: EVIL, category: EVIL, progress: 5 }],
  habits: [{ id, name: EVIL, color: '#000000', completions: [] }],
  chores: [{ id, name: EVIL, color: '#000000', frequency: 'daily', completions: [] }],
  journal: [{ id, title: EVIL, content: EVIL, date }],
  finance: {
    accounts: [{ id, name: EVIL, institution: EVIL, type: 'checking', currentBalance: 1, balanceHistory: [] }],
    recurring: [{ id, description: EVIL, cadence: EVIL, nextDate: '2099-01-01', amount: 1 }],
    transactions: [
      {
        id,
        type: 'expense',
        description: EVIL,
        category: EVIL,
        amount: 1,
        date,
        receiptUrl: 'javascript:window.hacked=1',
      },
    ],
  },
  lifeLog: [
    log('tv', { show: EVIL, season: 1, episode: 1, notes: EVIL }),
    log('movie', { title: EVIL, notes: EVIL }),
    log('game', { game: EVIL, notes: EVIL }),
    log('book', { title: EVIL, notes: EVIL }),
    log('golf', { course: EVIL, score: 90, notes: EVIL }),
    log('climbing', { location: EVIL, hardestGrade: EVIL, notes: EVIL }),
    log('workout', { type: EVIL, notes: EVIL }),
    log('run', { distance: EVIL, notes: EVIL }),
    log('sports', { event: EVIL, sport: EVIL, venue: 'TV', location: EVIL, notes: EVIL }),
    log('work', { category: EVIL, subtype: EVIL, title: EVIL, project: EVIL, notes: EVIL }),
    log('meal', { meal: EVIL, description: EVIL, restaurant: EVIL, notes: EVIL }),
  ],
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript((data) => {
    for (const [k, v] of Object.entries(data)) localStorage.setItem(`lifeErp_${k}`, JSON.stringify(v));
  }, DATA);
  await page.goto('/lifelog/dashboard.html');
  await page.waitForFunction(() => typeof window.openLogModal === 'function');
});

async function expectNotInjected(page, where) {
  await page.waitForTimeout(50); // lets a broken image fire its error handler
  const result = await page.evaluate(() => ({
    hacked: window.hacked,
    tags: document.querySelectorAll('img[src="x"]').length,
    badLinks: document.querySelectorAll('a[href^="javascript:"]').length,
  }));
  expect(result, where).toEqual({ hacked: undefined, tags: 0, badLinks: 0 });
}

test('saved text is never treated as HTML', async ({ page }) => {
  for (const section of [
    'dashboard',
    'tasks',
    'goals',
    'habits',
    'chores',
    'lifelog',
    'finance',
    'health',
    'journal',
    'settings',
  ]) {
    await page.evaluate((s) => window.showSection(s), section);
    await expectNotInjected(page, section);
  }
  for (const entry of DATA.lifeLog) {
    await page.evaluate((i) => window.showEntryDetail(i), `${entry.type}1`);
    await expectNotInjected(page, `${entry.type} detail`);
    await page.evaluate((i) => window.openEditModal(i), `${entry.type}1`);
    await expectNotInjected(page, `${entry.type} edit`);
  }
  const dialogs = {
    editTxn: id,
    editAccountModal: id,
    updateAccountBalanceModal: id,
    addGoalModal: undefined,
    addHabitModal: undefined,
    addChoreModal: undefined,
    addJournalModal: undefined,
  };
  for (const [name, arg] of Object.entries(dialogs)) {
    await page.evaluate(() => (document.getElementById('modalBody').innerHTML = ''));
    await page.evaluate(([n, a]) => window[n](a), [name, arg]);
    await expect(page.locator('#modalBody'), name).not.toBeEmpty();
    await expectNotInjected(page, name);
  }
  await page.evaluate(() => window.closeModal());
  // Copies the bank text into a life log entry and redraws the calendar.
  await page.evaluate((i) => window.addFinanceTxnToLifeLog(i), id);
  await page.evaluate(() => window.showSection('lifelog'));
  await expectNotInjected(page, 'transaction copied to the life log');
  await page.evaluate(() => window.runGlobalSearch('bob'));
  await expectNotInjected(page, 'search');
});

test('library cards with quotes in their names open', async ({ page }) => {
  await page.evaluate(() => window.showSection('library'));
  for (const type of ['tv', 'movie', 'game', 'sports', 'book', 'golf', 'climbing', 'workout', 'work', 'run']) {
    await page.evaluate((t) => window.setLibraryType(t), type);
    await page.locator('#libraryContent [onclick]').first().click();
    await expect(page.locator('#modalOverlay')).toBeVisible();
    await expect(page.locator('#modalBody')).toContainText("Bob's");
    await expectNotInjected(page, `library ${type}`);
    await page.evaluate(() => window.closeModal());
  }
});

test('a bank file cannot inject HTML', async ({ page }) => {
  await page.evaluate((i) => window.openAccountImport(i), id);
  await page.locator('#importFile').setInputFiles({
    name: 'bank.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Date,Description,Amount\n2026-01-02,<img src=x onerror=window.hacked=1>,-5.00\n'),
  });
  await expect(page.locator('#importPreview')).toContainText('<img src=x');
  await expectNotInjected(page, 'import preview');
});

test('links from saved data must be web addresses', async ({ page }) => {
  const links = ['javascript:window.hacked=1', ' data:text/html,x', '', null, 'https://a.test/?q="x"'];
  expect(await page.evaluate((all) => all.map((l) => window.safeUrl(l)), links)).toEqual([
    '#',
    '#',
    '#',
    '#',
    'https://a.test/?q=&quot;x&quot;',
  ]);
});
