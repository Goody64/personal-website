# Progress

Where the rebuild stands, so a new session can pick it up.

## Decisions

- Every app is its own thing. Each builds to run alone, and gets its own
  subdomain and eventually its own domain. No app depends on another.
- Hosting moves off GitHub Pages. The new host is not final.
- Life log is rebuilt around calendar logging and the library. The other
  sections are left behind; their saved data is kept.
- Life log data moves from one JSON value per section to real tables: fixed
  columns for what every entry has, plus a flexible field for details that
  differ by activity. Copy into new tables; never overwrite the old rows.
- The money app is designed fresh. The old finance code is optional reference.
- Local runs and tests never use the hosted database.

## Done

- [x] Split portfolio, travel and life log into `apps/`
- [x] Build, local server and browser tests
- [x] Deploy publishes only built files (takes effect on the next deploy)
- [x] Local test database matching the hosted one, with made-up data at the same scale
- [x] Life log saves combine with the cloud copy when another device changed it
      or loading failed, and say so when a save fails
- [x] Saved and imported text is always escaped in the life log
- [x] Lint, formatting, type checks and tests on every branch, plus `CLAUDE.md`

## Next

- [ ] Choose the host, test it, then move the domain
- [ ] Clean up the old code: TypeScript, smaller files
- [ ] Life log tables and rebuilt app
- [ ] Redesign, then the money app

## Watch out for

- Browser storage and sign-ins belong to one address. Before an app moves to a
  new one, sync or export anything saved only in the browser.
- Backup restore in the current life log drops budgets, recurring transactions
  and finance settings. Do not use it for migration.
- When two devices edit at once, saves keep everything, so an entry deleted on
  one can come back. Real tables fix this.
- Pushing to `main` deploys.
