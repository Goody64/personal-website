# Working in this repo

Portfolio, travel and life log are separate apps in `apps/`. None may depend on
another. Read `PROGRESS.md` first for decisions and what is next.

## Commands

- `npm run dev` runs everything at http://localhost:4173/
- `npm run check` runs lint, formatting and type checks
- `npm test` runs the page tests with no database
- `npm run db`, then `npm run test:db`, runs the sign-in and sync tests

Run `check` and both test suites before committing.

## Rules

- Never overwrite or delete saved user data. Copy into new places instead.
- Text from a person, file, bank or database goes into HTML only through
  `esc()`, `jsArg()` or `safeUrl()` in `apps/life/js/html.js`.
- Check the `error` that Supabase returns, and tell the user when a save fails.
- Local runs and tests must never reach the hosted database.
- No secrets or personal data in committed files. Sample data is made up.
- Ask before pushing to `main` (it deploys), changing the hosted database,
  DNS or domains, or spending money.
- Fix a bug with a test that fails first.
