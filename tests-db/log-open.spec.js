// Life log v2 from start to finish without a connection: open it, read, log, and send it later.
import { expect } from '../tests/helpers.js';
import { DAY, button, movie, saved, signIn, startLogging, submit, test } from './log-helpers.js';

test('without a connection the app opens, shows every entry and logs new ones', async ({ page, context, add }) => {
  add('movie', 'The Long Orbit');
  add('book', 'Winter Almanac', {}, '2031-01-20');
  await signIn(page, { day: DAY });
  await expect(button(page, /The Long Orbit/)).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(() =>
      page.evaluate(async () => (await caches.match(`./copy/${JSON.parse(localStorage['log-auth']).user.id}`))?.text()),
    )
    .toContain('Winter Almanac');
  await page.close();

  await context.setOffline(true);
  const later = await context.newPage();
  await later.goto(`/log/#${DAY}`);
  await expect(button(later, /The Long Orbit/)).toBeVisible();
  await expect(later.getByText('this may be out of date')).toBeVisible();
  await startLogging(later, 'Movie');
  await movie(later).fill('Paper Planets');
  await submit(later);
  await expect(later.getByText('1 entry not saved yet')).toBeVisible();
  await later.getByRole('navigation').getByRole('link', { name: 'Library' }).click();
  await expect(later.getByRole('link', { name: /Reading/ })).toBeVisible();
  expect(saved()).toHaveLength(2);

  await context.setOffline(false);
  await expect(later.getByText('not saved yet')).toHaveCount(0);
  await expect(later.getByText('this may be out of date')).toHaveCount(0);
  expect(saved()).toHaveLength(3);
});
