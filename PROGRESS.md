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
- New apps use TypeScript. Life log and money use React with Vite; portfolio and
  travel use Astro. Each app switches when it is rebuilt; old code is not converted.
- The database stays Postgres.
- Travel stays off the live site until it is redesigned (`"published": false` in
  `apps.json`). It still runs locally.
- Life log v2 is an addition at its own address. The current app stays in place until
  one switch, with a rehearsed way back. The owner takes part in that switch, once
  v2 is finished.
- Sign-in moves to Google with life log v2. Turn off new sign-ups first.
- The money app is designed fresh. The old finance code is optional reference.
- Local runs and tests never use the hosted database.

## Done

- [x] Split portfolio, travel and life log into `apps/`
- [x] Build, local server and browser tests
- [x] Deploy publishes only built files
- [x] Local test database matching the hosted one, with made-up data at the same scale
- [x] Life log saves combine with the cloud copy when another device changed it
      or loading failed, and say so when a save fails
- [x] Saved and imported text is always escaped in the life log
- [x] Lint, formatting, type checks and tests on every branch, plus `CLAUDE.md`
- [x] Sign-in tested, including staying signed in across this update
- [x] Publishing waits for the checks to pass
- [x] Deleted life log entries no longer come back after a refresh, unless deleted in
      the moment before the refresh finishes. One deleted on another device can still
      come back. v2 fixes both properly.
- [x] Saving during a refresh, or after opening settings, never erases entries from
      another device. Changes to existing habits, tasks, goals, chores and finance can
      still be undone by a refresh elsewhere, as before, or by signing out after a tab
      closed in the middle of a save; those are not in v2.
- [x] Signing out retries unsaved changes and asks before dropping any that
      failed to save from this version on
- [x] Portfolio email, phone and logo links work; every link has a name
- [x] Builds use no database unless told to, and never clear a folder they did not make
- [x] Limits on size, complexity, raw HTML and ignored database errors for new code,
      including TypeScript and React
- [x] Claude runs the checks before finishing. It merges reviewed pull requests without
      asking again; the prompt for that was turned off by the owner
- [x] Claude must ask before the destructive commands listed in `.claude/settings.json`,
      even in auto mode, and its file tools cannot open secret files
- [x] Life log v2 designed and checked by three reviewers: `docs/life-log-design.md`
- [x] Look chosen (Painted month) and written down in `DESIGN.md`, with a check for colors
      outside the tokens, gradients, blur and tiny text

## Next, in order

How every change lands: reviewers check it before the push, GitHub runs the checks,
fresh reviewers read the pull request, then it can merge. The v2 switch, hosted
database changes and spending still need a yes each time.

1. Build life log v2 from `docs/life-log-design.md`. The table, import, password
   sign-in, calendar, logging, editing and undo are built and tested locally
   (`apps/log`, not published). New entries wait on the device without a connection and
   send themselves. Google sign-in appears by itself once it is switched on
   in Supabase, which waits for the owner. The library groups and totals every activity,
   and one search covers them all. The page and a copy of every entry are kept on the
   device, so it opens without a connection. Export downloads everything as one file.
   Next: going back to v1, and a rehearsal of the switch. Use a pull request per change.
2. Let Claude work unattended, in this order:
   - Protect `main` on GitHub: pull requests only, with both checks passing.
   - Claude reviews every pull request first, in a fresh session. Text-only changes
     can then merge alone; anything touching data, sign-in or money needs approval.
   - Run one larger task in a cloud session, which has no access to this computer or
     its secrets. Note each time it needed help, and fix that with a check.
   - Then a nightly task that opens a draft pull request.
3. Choose the host, test it, move the domain, make the repo private, and give
   each app its own address.
4. Redesign the portfolio and travel.
5. Design the money app. Decide its database first (the owner raised these):
   - Where normalized tables need denormalized copies, views or summaries beside them,
     for reporting and search. The life log mixes both: fixed columns plus `details`.
   - Whether apps share a database, have their own schema or their own database, and
     what would be common to them.
   - Whether reporting, search or workflows need a separate database or server, and
     whether sharding ever does. Weigh cost, backups and keeping copies in step, and
     measure a real slow case first.

## Ideas, not decided

- After life log v2 is switched on, go through the old app's unfinished features
  (tasks, goals, habits, chores, journal, health charts, dashboard) and decide which
  are worth building properly. Not before then.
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
