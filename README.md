# jacobgoodman.me

Separate apps in one repo. Each can run alone on its own domain.

| App | Folder | Address |
|---|---|---|
| Portfolio | `apps/portfolio` | `/` |
| Travel blog | `apps/travel` | `/travel/` |
| Life log | `apps/life` | `/lifelog/` |
| Life log v2 | `apps/log` | `/log/` locally, not published yet |

`shared/assets` holds the icons every app uses. `apps.json` sets each app's
current path and future domain. `supabase/` holds the database setup and edge
functions.

## Run it locally

Needs Node 22+. The test database also needs Docker and the Supabase CLI.

```bash
npm install
npm run db        # optional: local test database with sample data
npm run dev       # http://localhost:4173/
```

Local runs never use the hosted database. The test sign-in is in
`supabase/local/1-user.sql`.

## Test

```bash
npm test          # pages, links and saving, together and per app
npm run test:db   # sign-in and sync, needs npm run db
npm run check     # lint, formatting and types
```

## Deploy

Pushing to `main` builds the site and publishes `dist/site`.
