# Parker-D Quote Builder

Fence quoting tool for Parker-D Fence Co. (Gastonia, NC). One Cloudflare Worker serves the app and a small sync API backed by D1.

- `/` office app (PIN-protected sync of quotes, price book, website requests)
- `/quote` customer self-quote page (submissions land in the office "Web requests" inbox)

## Layout
- `src/app.html` — the app (single page, no framework)
- `src/worker.src.js` — Worker: serves the app, icons, manifest, and `/api/*`
- `scripts/build.py` — bundles the two into `worker.js` (committed, so Cloudflare needs no build step)
- `schema.sql` — D1 tables (already applied to `parkerd-quotes-db`)

## Deploy
Pushes to `main` deploy through Workers Builds (`npx wrangler deploy`).
Secret required: `OFFICE_PIN` (dashboard > Worker > Settings > Variables and Secrets).
After editing `src/`, run `python3 scripts/build.py` and commit `worker.js`.
