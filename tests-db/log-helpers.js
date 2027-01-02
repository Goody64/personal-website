/** Signs in to life log v2, opening it on a day if one is given. */
export async function signIn(page, { password = 'local-test-only', day = '' } = {}) {
  await page.goto(`/log/${day && `#${day}`}`);
  await page.getByLabel('Email').fill('you@example.com');
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}
