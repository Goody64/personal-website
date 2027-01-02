// Life log v2 without a connection: new entries wait on the device and send themselves, once each.
import { expect } from '../tests/helpers.js';
import {
  DAY,
  button,
  loseAnswers,
  message,
  movie,
  openEntry,
  openLog,
  saved,
  signIn,
  startLogging,
  submit,
  test,
  withoutCopy,
} from './log-helpers.js';
import { OWNER, change } from './sql.js';

const WAITING = 'Not saved yet';
const entry = (page) => page.getByRole('main').getByRole('listitem');
const stopSaves = (page) =>
  page.route('**/rest/v1/entries*', (route) => (route.request().method() === 'GET' ? route.fallback() : route.abort()));
/** Lets requests through again, and tells the app the connection is back. */
const reconnect = async (page) => {
  await page.unroute('**/rest/v1/entries*');
  await page.evaluate(() => dispatchEvent(new Event('online')));
};
const logMovie = async (page, title) => {
  await startLogging(page, 'Movie');
  await movie(page).fill(title);
  await submit(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
};

test('entries logged without a connection wait, then send themselves', async ({ page, context, add }) => {
  add('tv', 'Harbor Lights', { season: 2, episode: 4 }, '2031-03-09');
  await signIn(page, { day: DAY });
  await expect(button(page, /Log season 2, episode 5/)).toBeVisible();
  await context.setOffline(true);
  await button(page, /Log season 2, episode 5/).click();
  await button(page, /Log season 2, episode 6/).click();
  await expect(entry(page)).toContainText('episodes 5 and 6');
  await expect(entry(page)).toContainText(WAITING);
  await expect(button(page, /March 10, 2 entries/)).toBeVisible();
  await expect(page.getByText('2 entries not saved yet')).toBeVisible();
  expect(saved()).toHaveLength(1);
  await context.setOffline(false);
  await expect(page.getByText(WAITING)).toHaveCount(0);
  await expect(entry(page)).toContainText('episodes 5 and 6');
  expect(saved().map((e) => e.details.episode)).toEqual([4, 5, 6]);
});

test('a waiting entry survives closing the page', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await stopSaves(page);
  await logMovie(page, 'The Long Orbit');
  await page.reload();
  await expect(entry(page)).toContainText(WAITING);
  expect(saved()).toEqual([]);
  await page.unroute('**/rest/v1/entries*');
  await page.reload();
  await expect(entry(page)).toHaveText(/The Long Orbit/);
  await expect(page.getByText(WAITING)).toHaveCount(0);
  expect(saved()).toHaveLength(1);
});

test('a save whose answer is lost is not doubled when it is sent again', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await loseAnswers(page, 'POST');
  await logMovie(page, 'The Long Orbit');
  await expect(entry(page)).toContainText(WAITING);
  await reconnect(page);
  await expect(page.getByText(WAITING)).toHaveCount(0);
  await expect(entry(page)).toHaveCount(1);
  expect(saved()).toHaveLength(1);
});

test('correcting a waiting entry leaves one, with the correction', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await loseAnswers(page, 'POST');
  await logMovie(page, 'The Long Orbti');
  await openEntry(page);
  await movie(page).fill('The Long Orbit');
  await page.getByLabel('Notes').fill('Fixed');
  await button(page, 'Save').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(entry(page)).toContainText('The Long Orbit');
  await reconnect(page);
  await expect(page.getByText(WAITING)).toHaveCount(0);
  await expect(entry(page)).toContainText('Fixed');
  expect(saved()).toMatchObject([{ title: 'The Long Orbit', notes: 'Fixed' }]);
});

test('a waiting entry can be deleted, and that can be undone', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await loseAnswers(page, 'POST'); // it is in the database, though the app cannot know
  await logMovie(page, 'The Long Orbit');
  await page.unroute('**/rest/v1/entries*');
  await stopSaves(page);
  await openEntry(page);
  await button(page, 'Delete').click();
  await expect(page.getByText('Nothing logged.')).toBeVisible();
  await reconnect(page);
  await expect.poll(() => saved().length).toBe(0);
  await button(page, 'Undo').click();
  await expect(entry(page)).toContainText('The Long Orbit');
  await expect(page.getByText(WAITING)).toHaveCount(0);
  expect(saved()).toHaveLength(1);
});

test('a correction never overwrites a change from another device: both are kept', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await loseAnswers(page, 'POST');
  await logMovie(page, 'First');
  await openEntry(page);
  await movie(page).fill('Mine');
  await button(page, 'Save').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(entry(page)).toContainText('Mine');
  change(`UPDATE entries SET title = 'Theirs' WHERE user_id = '${OWNER}' AND title = 'First';`);
  await reconnect(page);
  await expect.poll(() => saved().map((e) => e.title)).toEqual(['Mine', 'Theirs']);
  await expect(entry(page)).toHaveCount(2);
  await expect(page.getByText(WAITING)).toHaveCount(0);

  // Each one is still its own entry afterwards.
  const theirs = entry(page).filter({ hasText: 'Theirs' }).getByRole('button');
  await theirs.click();
  await movie(page).fill('Theirs again');
  await button(page, 'Save').click();
  await expect(message(page)).toContainText('Saved Theirs again');
  await expect.poll(() => saved().map((e) => e.title)).toEqual(['Mine', 'Theirs again']);
  await theirs.click();
  await button(page, 'Delete').click();
  await expect(message(page)).toContainText('Deleted Theirs again');
  await expect.poll(() => saved().map((e) => e.title)).toEqual(['Mine']);
});

test('two tabs send a waiting entry once, and a deleted one stays deleted', async ({ page, context, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await stopSaves(page);
  await logMovie(page, 'The Long Orbit');
  const other = await context.newPage();
  await stopSaves(other);
  await other.goto(`/log/#${DAY}`);
  await expect(other.getByRole('main').getByRole('listitem')).toHaveText(/The Long Orbit/);
  await reconnect(page);
  await expect(page.getByText(WAITING)).toHaveCount(0);
  await expect(other.getByText(WAITING)).toHaveCount(0);
  await expect(other.getByRole('main').getByRole('listitem')).toHaveText(/The Long Orbit/);
  await openEntry(page);
  await button(page, 'Delete').click();
  await expect(message(page)).toContainText('Deleted');
  await other.evaluate(() => dispatchEvent(new Event('online')));
  await expect(other.getByText('Nothing logged.')).toBeVisible();
  expect(saved()).toEqual([]);
});

test('a save that hangs lets go of the form after a moment, and the entry waits', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await page.route('**/rest/v1/entries*', (route) =>
    route.request().method() === 'POST' ? undefined : route.fallback(),
  );
  await startLogging(page, 'Movie');
  await movie(page).fill('The Long Orbit');
  await submit(page);
  await expect(entry(page)).toContainText(WAITING);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('an entry the database refuses stays in the form and does not wait', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await page.route('**/rest/v1/entries*', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 400, json: { code: '23514', message: 'refused' } })
      : route.fallback(),
  );
  await startLogging(page, 'Movie');
  await movie(page).fill('The Long Orbit');
  await submit(page);
  await expect(page.getByRole('alert')).toContainText('could not be saved');
  await expect(movie(page)).toHaveValue('The Long Orbit');
  await expect(page.getByText(WAITING)).toHaveCount(0);
});

test('waiting entries show, and more can be logged, when the month cannot load', async ({ page, add }) => {
  void add;
  test.slow(); // failed loads are tried again for several seconds
  await signIn(page, { day: DAY });
  await expect(page.getByText('Nothing logged.')).toBeVisible();
  await page.route('**/rest/v1/entries*', (route) => route.abort());
  await logMovie(page, 'The Long Orbit');
  await withoutCopy(page);
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('could not be loaded', { timeout: 20_000 });
  await expect(entry(page)).toContainText('The Long Orbit');
  await openLog(page);
  await page.locator('.activities').getByRole('button', { name: 'Note', exact: true }).click();
  await page.getByLabel('Title').fill('Another');
  await submit(page);
  await expect(entry(page)).toHaveCount(2);
  await reconnect(page);
  await expect(page.getByText(WAITING)).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0, { timeout: 20_000 });
  expect(saved()).toHaveLength(2);
});

test('signing out asks first, keeps waiting entries, and sends them after signing in', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await stopSaves(page);
  await logMovie(page, 'The Long Orbit');
  page.once('dialog', (dialog) => dialog.dismiss());
  await button(page, 'Sign out').click();
  await expect(entry(page)).toBeVisible();
  let asked = '';
  page.once('dialog', (dialog) => {
    asked = dialog.message();
    return dialog.accept();
  });
  await button(page, 'Sign out').click();
  await expect(page.getByLabel('Email')).toBeVisible();
  expect(asked).toContain('1 entry');
  await page.unroute('**/rest/v1/entries*');
  await signIn(page, { day: DAY });
  await expect(entry(page)).toHaveText(/The Long Orbit/);
  await expect.poll(() => saved().length).toBe(1);
});

test('an edit whose answer was lost is not blamed on another device after reopening it', async ({ page, add }) => {
  add('movie', 'The Long Orbit');
  await signIn(page, { day: DAY });
  await openEntry(page);
  await page.getByLabel('Notes').fill('Loud');
  await loseAnswers(page, 'PATCH');
  await button(page, 'Save').click();
  await expect(page.getByRole('alert')).toContainText('Not saved');
  page.once('dialog', (dialog) => dialog.accept());
  await button(page, 'Cancel').click();
  await page.unroute('**/rest/v1/entries*');
  await openEntry(page);
  await page.getByLabel('Notes').fill('Louder');
  await button(page, 'Save').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(saved()).toMatchObject([{ notes: 'Louder' }]);
});

test('undo still works once a waiting entry has been sent', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await stopSaves(page);
  await logMovie(page, 'The Long Orbit');
  await expect(message(page)).toContainText('Kept The Long Orbit for March 10 on this device');
  await reconnect(page);
  await expect(message(page)).toContainText('Logged The Long Orbit');
  await button(page, 'Undo').click();
  await expect(page.getByText('Nothing logged.')).toBeVisible();
  await expect.poll(() => saved().length).toBe(0);
});

test('a normal save never says it is not saved yet', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await expect(page.getByText('Nothing logged.')).toBeVisible();
  await page.evaluate(() => {
    window.seen = '';
    new MutationObserver(() => (window.seen += document.body.innerText)).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
  await logMovie(page, 'The Long Orbit');
  await expect(message(page)).toContainText('Logged The Long Orbit');
  expect(await page.evaluate(() => window.seen)).not.toMatch(/not saved yet/i);
});

test('an entry refused after waiting says so, and can be corrected', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await stopSaves(page);
  await logMovie(page, 'The Long Orbit');
  await page.unroute('**/rest/v1/entries*');
  await page.route('**/rest/v1/entries*', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 400, json: { code: '23514', message: 'refused' } })
      : route.fallback(),
  );
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect(page.getByText('The Long Orbit on March 10 could not be saved')).toBeVisible();
  await expect(entry(page)).toContainText('Could not be saved');
  await page.unroute('**/rest/v1/entries*');
  await openEntry(page);
  await movie(page).fill('The Short Orbit');
  await button(page, 'Save').click();
  await expect(message(page)).toContainText('Saved The Short Orbit');
  await expect(page.getByText(/could not be saved/i)).toHaveCount(0);
  expect(saved()).toMatchObject([{ title: 'The Short Orbit' }]);
});

test('a first save that lands after the entry was deleted does not bring it back', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  let late;
  await page.route('**/rest/v1/entries*', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    late ??= { headers: route.request().headers(), url: route.request().url(), data: route.request().postData() };
    return route.abort();
  });
  await logMovie(page, 'The Long Orbit');
  await openEntry(page);
  await button(page, 'Delete').click();
  await expect(page.getByText('Nothing logged.')).toBeVisible();
  await reconnect(page);
  await expect
    .poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('log-waiting')).length))
    .toBe(0);
  const answer = await page.request.post(late.url, { headers: late.headers, data: late.data });
  expect(answer.ok()).toBe(true);
  expect(saved()).toEqual([]);
});

test('an entry logged and deleted without a connection is not counted when signing out', async ({
  page,
  context,
  add,
}) => {
  void add;
  await signIn(page, { day: DAY });
  await expect(page.getByText('Nothing logged.')).toBeVisible();
  await context.setOffline(true);
  await logMovie(page, 'The Long Orbit');
  await openEntry(page);
  await button(page, 'Delete').click();
  await expect(message(page)).toContainText('Deleted');
  let asked = false;
  page.on('dialog', (dialog) => {
    asked = true;
    return dialog.accept();
  });
  await button(page, 'Sign out').click();
  await expect(page.getByLabel('Email')).toBeVisible();
  expect(asked).toBe(false);
});

test('a device with no room left says so, and nothing typed is lost', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await stopSaves(page);
  await logMovie(page, 'First');
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await openEntry(page);
  await button(page, 'Delete').click();
  await expect(message(page)).toContainText('no room');
  await expect(entry(page)).toContainText('First');
  await startLogging(page, 'Movie');
  await movie(page).fill('Second');
  await submit(page);
  await expect(page.getByRole('alert')).toContainText('no room');
  await expect(movie(page)).toHaveValue('Second');
});

/** Makes the database turn new entries down. */
const refuseNew = (page) =>
  page.route('**/rest/v1/entries*', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 400, json: { code: '23514', message: 'refused' } })
      : route.fallback(),
  );
const online = (page) => page.evaluate(() => dispatchEvent(new Event('online')));

test('deleting an entry while the session is renewed does not save it after all', async ({ page, context, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await expect(page.getByText('Nothing logged.')).toBeVisible();
  await context.setOffline(true);
  await logMovie(page, 'The Long Orbit');
  await page.evaluate(() => {
    const session = JSON.parse(localStorage.getItem('log-auth'));
    localStorage.setItem('log-auth', JSON.stringify({ ...session, expires_at: 1 }));
  });
  let renew;
  const held = new Promise((resolve) => (renew = resolve));
  await page.route('**/auth/v1/token*', async (route) => {
    await held;
    return route.fallback();
  });
  const renewing = page.waitForRequest('**/auth/v1/token*');
  await context.setOffline(false);
  await renewing;
  await openEntry(page);
  await button(page, 'Delete').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const renewed = page.waitForResponse('**/auth/v1/token*');
  renew();
  await renewed;
  await expect(page.getByText('Nothing logged.')).toBeVisible();
  await page.waitForTimeout(1000); // nothing should happen, so there is nothing to wait for
  expect(saved()).toEqual([]);
});

test('deleting a refused correction also deletes the version that was saved', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await loseAnswers(page, 'POST');
  await logMovie(page, 'First');
  await page.unroute('**/rest/v1/entries*');
  await stopSaves(page);
  await openEntry(page);
  await movie(page).fill('Second');
  await button(page, 'Save').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.unroute('**/rest/v1/entries*');
  await refuseNew(page);
  await online(page);
  await expect(entry(page)).toContainText('Could not be saved');
  await openEntry(page);
  await button(page, 'Delete').click();
  await expect(page.getByText('Nothing logged.')).toBeVisible();
  await expect.poll(() => saved().length).toBe(0);
});

test('a refused entry does not stop a later one from saying it was logged', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await stopSaves(page);
  await logMovie(page, 'First');
  await page.unroute('**/rest/v1/entries*');
  await refuseNew(page);
  await online(page);
  await expect(entry(page)).toContainText('Could not be saved');
  await page.unroute('**/rest/v1/entries*');
  await stopSaves(page);
  await logMovie(page, 'Second');
  await expect(message(page)).toContainText('Kept Second');
  await reconnect(page);
  await expect(message(page)).toContainText('Logged Second');
  await expect(page.getByText('First on March 10 could not be saved')).toBeVisible();
});

test('deleting a correction while it is being refused also deletes the version that was saved', async ({
  page,
  add,
}) => {
  void add;
  await signIn(page, { day: DAY });
  await loseAnswers(page, 'POST');
  await logMovie(page, 'First');
  await page.unroute('**/rest/v1/entries*');
  let answer;
  const held = new Promise((resolve) => (answer = resolve));
  await page.route('**/rest/v1/entries*', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await held;
    return route.fulfill({ status: 400, json: { code: '23514', message: 'refused' } });
  });
  await openEntry(page);
  await movie(page).fill('Second');
  await button(page, 'Save').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await openEntry(page);
  await button(page, 'Delete').click();
  await expect(page.getByText('Nothing logged.')).toBeVisible();
  answer();
  await expect.poll(() => saved().length).toBe(0);
});

/** How many entries this device still has to send. */
const left = (page) =>
  page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('log-waiting')).length);
const titles = () => saved().map((e) => e.title);

test('entries without a time come after the ones with a time', async ({ page, add }) => {
  add('movie', 'Untimed');
  add('movie', 'Evening');
  add('movie', 'Morning');
  change(`UPDATE entries SET start_time = CASE title WHEN 'Evening' THEN time '19:30' WHEN 'Morning' THEN time '08:00' END
    WHERE user_id = '${OWNER}' AND date = '${DAY}';`);
  await signIn(page, { day: DAY });
  await expect(entry(page)).toContainText(['Morning', 'Evening', 'Untimed']);
});

test('deleting a waiting entry leaves a change from another device alone', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await loseAnswers(page, 'POST');
  await logMovie(page, 'First');
  await page.unroute('**/rest/v1/entries*');
  await stopSaves(page);
  change(`UPDATE entries SET title = 'Theirs' WHERE user_id = '${OWNER}' AND title = 'First';`);
  await openEntry(page);
  await button(page, 'Delete').click();
  await expect(message(page)).toContainText('Deleted');
  await reconnect(page);
  await expect.poll(() => left(page)).toBe(0);
  expect(titles()).toEqual(['Theirs']);
  await expect(entry(page)).toContainText('Theirs');
  await button(page, 'Undo').click();
  await expect.poll(titles).toEqual(['First', 'Theirs']);
});

test('deleting a refused correction leaves a change from another device alone', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await loseAnswers(page, 'POST');
  await logMovie(page, 'First');
  await page.unroute('**/rest/v1/entries*');
  await stopSaves(page);
  await openEntry(page);
  await movie(page).fill('Mine');
  await button(page, 'Save').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.unroute('**/rest/v1/entries*');
  await refuseNew(page);
  await online(page);
  await expect(entry(page)).toContainText('Could not be saved');
  change(`UPDATE entries SET title = 'Theirs' WHERE user_id = '${OWNER}' AND title = 'First';`);
  await openEntry(page);
  await button(page, 'Delete').click();
  await expect.poll(() => left(page)).toBe(0);
  expect(titles()).toEqual(['Theirs']);
});

test('a deleted entry does not come back on screen when the month cannot be loaded again', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await expect(page.getByText('Nothing logged.')).toBeVisible();
  let answer;
  const held = new Promise((resolve) => (answer = resolve));
  await page.route('**/rest/v1/entries*', async (route) => {
    if (route.request().method() === 'POST') await held;
    return route.request().url().includes('date=gte') ? route.abort() : route.fallback();
  });
  await logMovie(page, 'The Long Orbit');
  await openEntry(page);
  await button(page, 'Delete').click();
  await expect(page.getByText('Nothing logged.')).toBeVisible();
  answer();
  await expect.poll(() => left(page)).toBe(0);
  await page.waitForTimeout(300); // nothing should appear, so there is nothing to wait for
  await expect(entry(page)).toHaveCount(0);
});

test('an entry there is no room for does not hold up the others', async ({ page, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await loseAnswers(page, 'POST');
  await logMovie(page, 'First');
  await page.unroute('**/rest/v1/entries*');
  await stopSaves(page);
  await openEntry(page);
  await movie(page).fill('Mine');
  await button(page, 'Save').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await logMovie(page, 'Second');
  change(`UPDATE entries SET title = 'Theirs' WHERE user_id = '${OWNER}' AND title = 'First';`);
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this.getItem(key) === null) throw new DOMException('full', 'QuotaExceededError');
      return write.call(this, key, value);
    };
  });
  await expect(page.getByText('2 entries not saved yet')).toBeVisible();
  await reconnect(page);
  await expect(page.getByText('1 entry not saved yet')).toBeVisible();
  expect(titles()).toEqual(['Second', 'Theirs']);
});

test('undo puts back what another tab last saved here', async ({ page, context, add }) => {
  void add;
  await signIn(page, { day: DAY });
  await stopSaves(page);
  await logMovie(page, 'First');
  const other = await context.newPage();
  await stopSaves(other);
  await other.goto(`/log/#${DAY}`);
  await openEntry(page);
  await openEntry(other);
  await movie(other).fill('Second');
  await button(other, 'Save').click();
  await expect(other.getByRole('dialog')).toHaveCount(0);
  await button(page, 'Delete').click();
  await expect(message(page)).toContainText('Deleted');
  await button(page, 'Undo').click();
  await expect(entry(page)).toContainText('Second');
});

test('a long title that could not be saved fits a small screen', async ({ page, add }) => {
  void add;
  await page.setViewportSize({ width: 320, height: 568 });
  await signIn(page, { day: DAY });
  await stopSaves(page);
  await logMovie(page, 'O'.repeat(60));
  await page.unroute('**/rest/v1/entries*');
  await refuseNew(page);
  await online(page);
  await expect(page.getByText(/on March 10 could not be saved/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
