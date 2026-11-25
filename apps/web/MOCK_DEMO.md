# UI-only mock demo — no backend, no database

This is the real frontend code for 1herosocial's admin panel, with a
built-in "mock mode" that fakes every API response with static sample
data. You can run it, click through every admin page, and edit the real
React components/CSS directly — without Postgres, the Go API, Docker, or
any login.

## 1. Install Node.js

You need Node 20 or later. Check with:

```
node -v
```

If you don't have it, install it from https://nodejs.org (or via nvm).

## 2. Install dependencies

From inside this folder:

```
npm install
```

(This project normally uses `pnpm`, but a plain `npm install` works fine
for this standalone copy.)

## 3. Run it in mock mode

```
NEXT_PUBLIC_MOCK_MODE=1 PORT=3012 node server.js
```

On Windows (PowerShell):

```
$env:NEXT_PUBLIC_MOCK_MODE="1"; $env:PORT="3012"; node server.js
```

Then open **http://localhost:3012** — it goes straight into `/admin/studios`
as a fake super-admin. No login screen, no network calls to a real backend.

## What's mocked, and what isn't

Pages with full, realistic fake data: Studios (list + detail dashboard),
Analytics, CRM Integrations, LLM Monitor, Inbox (a few sample
conversations with message threads).

Everything else in the sidebar will load and render its layout/chrome
correctly, but may show empty data, since not every single endpoint in
the app has hand-written fixture data yet.

## How the mock data works (if you want to add more)

All of it lives in two files:

- `src/lib/mock/fixtures.ts` — the actual fake data (studios, leads,
  conversations, etc).
- `src/lib/mock/mockFetch.ts` — matches an API path/method to a fixture.

If you click into a page and it shows a blank/empty section instead of
real-looking data, that just means that specific endpoint has no fixture
yet — add one in those two files following the existing pattern, or
flag it and it can be added.

## Editing the UI

Everything under `src/` is the real app. The admin shell/sidebar is
`src/components/AppShell.tsx`; individual pages are under
`src/app/admin/`. Edit and save — the dev server hot-reloads
automatically, no restart needed.
