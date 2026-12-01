# Folio frontend

Nuxt 4 frontend for Folio. The FastAPI service is in the sibling `folio-backend` project.

## Run locally

Start the backend first, then run:

```powershell
npm ci
npm run dev
```

Open http://localhost:3000. Nuxt proxies `/api` to `http://127.0.0.1:8000` in development. Set `FOLIO_API_PORT` before starting Nuxt if the API uses another port.

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Start Nuxt with hot reload |
| `npm run build` | Generate the static site in `.output/public` |
| `npm start` | Preview the generated frontend |

For production, serve `.output/public` from a static host and route same-origin `/api/*` requests to Folio Backend.

## Structure

```text
app/          Vue application, pages, components and styles
shared/       Browser-side helpers
nuxt.config.ts
```
