# Life log rebuild

A fast, private log of what you did each day. Two screens: a calendar to log and
look back, and a library that groups entries by show, game, book and so on.

Left out: tasks, goals, habits, chores, journal, finance and the dashboard. Their
saved data stays where it is.

## Approach

| Option | Trade-off |
| --- | --- |
| A table per activity | Strictest, but a new activity needs a database change |
| One JSON value per section (today) | Flexible, but every save rewrites everything and two devices can undo each other |
| **One `entries` table plus a list of activity types** | Shared columns are strict, details stay flexible, and a new activity is just a row |

## Data

`entries`, one row per thing logged:

| Column | Notes |
| --- | --- |
| `id` | Made in the browser, so retrying a save cannot create a copy |
| `user_id`, `type` | `type` must exist in `activity_types` |
| `date`, `start_time` | The local calendar day, no time zone. Time is optional |
| `title` | The main name: show, game, course, item. Never blank |
| `notes` | Text |
| `details` | JSON object for the rest: season, episode, score, amount |
| `created_at`, `updated_at`, `deleted_at` | Deleting only marks the row, so it can be undone |
| `old_id` | The id from the old app. Unique per user, so importing twice adds nothing |

`activity_types`, one row per user and activity: name, color, order, which old
field became `title`, what the library groups by, and the list of detail fields
(name, kind, choices, required). Forms are built from it. Types are archived, not
deleted.

- Both tables allow only the signed-in owner, enforced by the database.
- Indexes cover date, and type with date.
- The app checks `details` against the type's fields before saving.
- Library totals are counted in the database. Lists are loaded in pages, because
  the database returns at most 1,000 rows per request.
- No separate table for shows or games. Names are grouped ignoring case and spaces.
  Add one when a show needs its own rating or cover.

Tried on the local made-up data: every entry copied and matched its original, a
month loaded in under 1 ms of database time, and another account saw no rows.

## Moving the data

1. Back up, then create the new tables beside the old ones.
2. Copy every account's entries. Old rows are only read.
3. Rebuild each old entry from its new row and compare. Any difference stops the move.
4. Rehearse on the local database with made-up data, then with the exported backup.
5. At the switch: make the old app read-only, copy once more, compare, open the new app.

Until the switch the old app works as it does now. After it, going back would mean
copying newer entries back, so the old app stays read-only as a reference.

## App

- React, TypeScript and Vite in a new folder, `apps/log`. `apps/life` stays until the switch.
- Calendar: month and day. Tap a day, pick an activity, save. Recent names are
  suggested, and several episodes can be logged at once.
- Library: pick an activity, search, open a show to see its history.
- A failed save keeps the entry on screen as "not saved", with a retry. It is also
  kept in the browser until it is saved.
- It opens without a connection but needs one to load and save. The old app could
  save offline; add that back only if it is missed.
- Export everything as JSON or CSV at any time.

## Sign-in

The same accounts and passwords, so data stays with its owner. New page with proper
labels, password reset and clear errors. New sign-ups are turned off.

## Moving to another host

The tables are plain Postgres, kept as migration files in this repo. Only the owner
check and sign-in depend on Supabase, which can itself be run at home. One module
makes all database calls, so changing provider touches one place.

## Build order

One pull request each, tested on the local database:

1. Tables, rules, import and the comparison
2. App shell and sign-in
3. Calendar and logging
4. Library
5. Export, then a rehearsal with the real backup on this computer
6. Switch over, with approval at that point

Interface work starts after a visual direction is picked.
