# Life log v2

A fast, private log of what you did each day. Two screens: a calendar to log and
look back, and a library that groups entries by show, game, book and so on.

Left out: tasks, goals, habits, chores, journal, finance, the dashboard, and health
charts and goals. The old app keeps those. Purchases and meals no longer create a
finance transaction; their amounts stay on the entry for the money app.

Built beside the current app with its own code, address and table, then one switch
covers screens, data and sign-in.

## Approach

| Option | Trade-off |
| --- | --- |
| A table per activity | Strictest, but a new activity needs a database change |
| One JSON value per section (today) | Flexible, but every save rewrites everything and two devices can undo each other |
| **One `entries` table with a flexible field** | Shared columns are strict, details stay flexible |

## Data

`entries`, one row per thing logged:

| Column | Notes |
| --- | --- |
| `id` | Made in the browser, so retrying a new entry cannot create a copy |
| `user_id`, `type` | The owner, and the activity |
| `date`, `start_time` | The local calendar day, no time zone. Time is optional |
| `title` | The main name. Never blank |
| `notes` | Text |
| `details` | JSON object for the rest: season, episode, score, amount |
| `created_at`, `updated_at`, `deleted_at` | Deleting only marks the row, so it can be undone |
| `old_id` | The id from the old app. Unique per user |

- The 16 activities and their fields are defined once, in TypeScript. Forms, checks
  and the library all read that list. Creating activities inside the app can come later.
- Each activity defines its title with a fallback, what the library groups by, and its
  card totals. A meal is titled by what was eaten, then the restaurant, then the meal.
  Sports group by sport; work by category and project. Names ignore case and spaces.
- The field a title came from is not repeated in `details`. If it was blank in the old
  app it stays there, and the app removes it when the title is edited.
- Choices are suggestions. An old value outside the list stays valid.
- Only the signed-in owner can read, add or change rows. Nobody can delete one.
  Signed-out visitors get no access. Database views follow the same rule. Tested as
  the owner, another user and a visitor.
- Lists load in pages, because the database returns at most 1,000 rows per request.
- An edit saves only if the entry has not changed since it was loaded. Otherwise both
  versions are shown.

## App

React, TypeScript and Vite in `apps/log`.

- Opens on today, including when a tab left open overnight is used again. Picking a recent show fills in the season and next episode. A range
  of episodes saves one row each, all or none. After saving, it stays on the day.
- Tested targets on a phone: six episodes of a recent show in 6 taps, anything else in
  5 plus typing.
- Any field can be edited, including the date. Delete has an undo.
- The calendar keeps today's counts per day and episode grouping. The library keeps
  today's totals and last date for each activity.
- One search covers every activity, including notes and places, and works on a phone.
- The library and search load every entry and work on them in the browser, which stays
  quick at 7,000 entries. If that gets slow, add a database view for totals and search.
- New entries can always be added. Without a connection they wait in the browser,
  marked "not saved yet", and send themselves later, even after the page was closed. They
  can be edited and deleted while they wait. Each account has its own list, and signing
  out keeps it, after asking. If another device changed an entry before a correction
  arrived, both are kept. Changing a saved entry needs a connection.
  Opening with an expired session and no connection shows the copy, not the sign-in form.
- The page opens without a connection, or if the server takes over 3 seconds. Otherwise the
  newest version is always used.
- A copy of every entry is kept on the device and shown first, then refreshed. If that fails,
  the page says so. Signing out removes the copy, but not entries that still wait.
- Export downloads every entry as one JSON file, with the ones still waiting marked. It needs a
  connection, and never gives only a part of them.

The visual direction is picked: see [DESIGN.md](../DESIGN.md).

## Sign-in

Google through Supabase. It attaches to an existing account when the email matches;
if it differs, that account is linked by hand while signed in with its password.

1. Turn off new sign-ups before Google is enabled. Otherwise a Google
   sign-in could join an account that someone else registered with that address.
2. List the existing accounts as keep or unknown. Delete none.
3. Add Google. Passwords keep working, because the old app needs them for a rollback.
4. After the rollback window, and once every kept account has used Google: turn
   passwords off, sign everyone out, and check that a password no longer works.

If Google access is lost, turn passwords back on from the Supabase dashboard, which
must not depend on the same Google account. Travel needs Google sign-in before it is
published again.

## Switch

1. Rehearse everything below, and the rollback, on the local database. Use made-up
   data that includes blank times, unusual titles, old formats and edited entries, then
   the exported backup, in a browser that still holds old data.
2. Trial v2 on a copy of the real data, with a banner saying entries are not kept. The
   old app stays the real one.
3. Open the old app on every device and check that nothing is unsaved.
4. Dump the old table and test restoring it.
5. Lock the old life log in the database, so a tab left open cannot save to it. The
   other old sections keep working. Reading and export still work.
6. Copy the trial rows to another table, empty `entries` and import into it. Entries with a bad id, date or
   activity are listed for a decision, never dropped or guessed.
7. Compare both ways: every old entry matches, and there are no extras. If anything
   differs, unlock the old app and stop.
8. Open v2. Offer any entries made only in the trial.

## Rollback

For 30 days, one script writes the old entries plus every v2 change to a separate
section, and a prepared build of the old app reads that section with fresh browser
storage, so old copies cannot bring deleted entries back. Activities the old app does
not know become notes. The original data is never overwritten and is kept afterwards.

## Moving to another host

The table is plain Postgres, kept as migration files in this repo. Only the owner
check and sign-in depend on Supabase, which can itself be run at home. One module
makes all database calls.

## Build order

One pull request each, tested on the local database:

1. Table, rules, import and comparison (`supabase/migrations`, `supabase/import`)
2. App shell and sign-in
3. Calendar and logging
4. Library and search
5. Export, rollback and the full rehearsal
6. Trial, then the switch, each with approval at that point

v2 gets its own address and never replaces or changes the current app before the
switch. The switch waits until v2 is finished and the owner can take part in it.
