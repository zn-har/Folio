# Folio

A client workspace for freelancers: track what you're waiting on from each client, follow up on time, and book meetings. Clients get their own portal to agree deadlines, submit work and choose meeting times.

Built with a Nuxt 4 frontend, a FastAPI backend, and SQLite.

## Requirements

- Node.js 22.13 or newer
- Python 3.13
- A persistent disk for the SQLite database (serverless hosts without a disk won't work)

## Getting started

```powershell
npm ci
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.txt
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm run dev
```

On Linux or macOS, use `.venv/bin/python` and `cp`. Open http://localhost:3000 and confirm Folio shows the sign-in or setup screen. Nuxt forwards API calls to FastAPI on port 8000. Set `FOLIO_API_PORT` in your shell to use a different development API port.

On first visit you'll be asked to create the freelancer account. In production this needs `FOLIO_SETUP_KEY`.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server with hot reload |
| `npm run build` | Static frontend build into `.output/` |
| `npm start` | Runs FastAPI and serves the built frontend on port 3000 |
| `npm test` | API tests against FastAPI and a temporary database (run `npm run build` first) |
| `npm run import-legacy` | One-time import from the old Postgres/PGlite workspace |

## Configuration

See [.env.example](.env.example). The important ones:

- `FOLIO_SETUP_KEY`: required in production to create the freelancer account.
- `FOLIO_DB_PATH`: where the database lives (default `.data/folio.db`).
- `FOLIO_TIMEZONE`: your time zone for reminder emails, e.g. `Asia/Kolkata`.
- `CAL_WEBHOOK_SECRET` / `CALENDLY_WEBHOOK_SECRET`: enable booking webhooks.
- `RESEND_API_KEY`, `FOLIO_FROM_EMAIL`, `FOLIO_OWNER_EMAIL`: enable reminder emails.

## How it's organised

```
app/
  app.vue                 Shell: sign-in gate, navigation, page switch
  composables/useDesk.js  Shared state and every action the owner can take
  components/             Pages (Today, Calendar, Clients, Requests, Meetings), dialogs, portal
backend/
  main.py                 FastAPI entry point and static frontend
  auth.py                 Sign-in, sessions and access checks
  workspace.py            Workspace, contacts, notes and client settings
  work.py                 Requests, meetings and payments
  proposals.py            Proposals and quotes, public accept link, client onboarding
  portal.py               Client portal, submissions and downloads
  integrations.py         Booking webhooks and reminder delivery
  migrations/             Versioned SQLite schema changes
shared/desk.js            Frontend date and booking-link helpers
scripts/import-legacy.mjs One-time data import
test/api.test.mjs         End-to-end API tests
```

The server is the source of truth. The owner's app loads the workspace, sends one small request per change, then reloads. Clients, webhooks and uploads update single rows, so nobody's changes overwrite anyone else's.

## Schema changes

Add each schema change as a numbered SQL file in `backend/migrations/`. SQLite records the applied version in `PRAGMA user_version`.

## Backups

The database is `folio.db` plus `folio.db-wal`. Either copy both while the server is stopped, or use SQLite's online backup:

```bash
sqlite3 .data/folio.db ".backup backup-$(date +%F).db"
```

## Deploying

```bash
npm ci
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm run build
FOLIO_DB_PATH=/data/folio.db npm start
```

Set a strong `FOLIO_SETUP_KEY` in the server environment before starting a fresh database. Run one FastAPI worker behind your HTTPS reverse proxy. The proxy should preserve the public host and supply the forwarded protocol so login cookies and invitation links use HTTPS.

When upgrading an existing install, back up SQLite, stop the old app, and point FastAPI at the same database path. FastAPI applies any pending schema migrations at startup. Accounts, sessions, and attachments use the existing SQLite format. Open the app and sign in with your existing account to verify the cutover.

The API schema is available at `/api/openapi.json`.
