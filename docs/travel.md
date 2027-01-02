# Travels (`apps/travel`, served at `/travel/`)

A small public blog/review section for hikes and places. Visitors can browse,
search, and filter; only you (signed in) can create/edit entries.

- `index.html` — home / menu with search, type/tag/rating filters, and sorting
- `post.html?id=...` — a single entry (the "review")
- `editor.html` — owner-only sign-in + create/edit/delete + photo upload
- `js/travel.js` — all logic (shared across the three pages, routed via `body[data-page]`)
- `js/travel-config.js` — Supabase URL + anon key, written by the build
- `js/travel-owner-config.js` — owner settings, written by the build
- `supabase/setup/travel.sql` — run once in the Supabase SQL editor

## One-time setup

1. **Secrets** are already shared with the life log. The build writes
   `js/travel-config.js` from `SUPABASE_URL` + `SUPABASE_ANON_KEY`. Travel is
   unpublished (`"published": false` in `apps.json`), so the live build skips it.
2. In Supabase → **SQL Editor**, run `supabase/setup/travel.sql`. This creates the
   `travel_posts` table (public read / signed-in write) and a public `travel`
   storage bucket for photos.
3. **Lock it in Supabase (RLS).** In `supabase/setup/travel.sql`, set `owner_email`
   (two spots) to the email you sign in with and run the file. The RLS policies
   then allow only your account to read drafts / create / edit / delete; visitors
   only see published posts.
4. **Lock the editor UI.** Add `TRAVEL_OWNER_EMAIL` (recommended) or
   `TRAVEL_OWNER_ID` as GitHub Actions secrets. The deploy workflow writes
   `js/travel-owner-config.js` so the editor rejects other accounts.
5. Run `npm run dev` and open http://localhost:4173/travel/editor.html. The live
   site has no travel pages until travel is published again.

> Why both? `travel-owner-config.js` is just a friendly gate in the browser. The
> SQL policies are the real lock — even someone hitting the API directly can't
> write unless their UID matches. Set both.

## Photos

The editor uploads files you pick from your computer straight into the Supabase
`travel` storage bucket and stores the public URLs on the entry. No need to commit
images to the repo.

