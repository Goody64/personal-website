# Working in this repo

Portfolio, travel and life log are separate apps in `apps/`. None may depend on
another. Read `PROGRESS.md` first for decisions and what is next, and `DESIGN.md`
before interface work.

## Commands

- `npm run dev` runs everything at http://localhost:4173/
- `npm run check` runs lint, formatting and type checks
- `npm test` runs the page tests with no database
- `npm run db`, then `npm run test:db`, runs the sign-in and sync tests

Run `check` and both test suites before committing.

## Rules

- Never overwrite or delete saved user data. Copy into new places instead.
- Text from a person, file, bank or database goes into HTML only through the
  app's own escape helpers: `js/html.js` in life, `escapeHtml()` in travel.
- Check the `error` that Supabase returns, and tell the user when a save fails.
- Local runs and tests must never reach the hosted database.
- No secrets or personal data in committed files, except contact details published
  on purpose. Sample data is made up.
- Ask before pushing straight to `main` (it deploys), changing the hosted database,
  DNS or domains, or spending money. A reviewed pull request with passing checks
  can be merged without asking.
- Fix a bug with a test that fails first.
- Write the least new code that fully works: reuse what is here, then the
  platform, then an installed package. Finish everything the change touches. Never
  cut validation, error handling, security or accessibility to save lines.
- When a mistake happens twice, add a check that catches it, not another rule here.
  Prove the check fails on the mistake.
