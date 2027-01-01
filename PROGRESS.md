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
- Travel stays off the live site until it is redesigned (`"published": false` in
  `apps.json`). It still runs locally.
- Sign-in is redesigned with the life log rebuild, not before.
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

- [x] Sign-in tested, including staying signed in across this update
- [x] Publishing waits for the checks to pass
- [x] Deleted life log entries no longer come back after a refresh
- [x] Signing out retries unsaved changes and asks before dropping any
- [x] Portfolio email, phone and logo links work; every link has a name
- [x] Builds use no database unless told to, and never clear a folder they did not make

## Next, in order

1. Protect `main` on GitHub: pull requests only, with both checks passing. Then
   try one nightly cloud task that opens a draft pull request.
2. Rebuild the life log around the calendar and library: real tables, a new
   sign-in, TypeScript and smaller files. Use a pull request per change from here.
3. Choose the host, test it, move the domain, make the repo private, and give
   each app its own address.
4. Redesign the portfolio and travel.
5. Design the money app.

## Ideas, not decided

- Travel could be its own site, a personal travel journal, linked with a travel
  Instagram account, or a mix. Decide what it is for before the redesign, and
  whether posts start on the site or on Instagram.

## Watch out for

- Browser storage and sign-ins belong to one address. Before an app moves to a
  new one, sync or export anything saved only in the browser.
- Backup restore in the current life log drops budgets, recurring transactions
  and finance settings. Do not use it for migration.
- When two devices edit at once, saves keep everything, so an entry deleted on
  one can come back. Real tables fix this.
- Carry into the life log rebuild: escape record ids as well as text, label the
  sign-in fields, close dialogs with Escape, host third-party scripts ourselves,
  and test every order of save, sync and delete.
- Pushing to `main` deploys.
