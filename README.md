# Hermes: Feishu bot + Cursor SDK

Monorepo layout:

- `packages/signals` — normalized `Signal` model + de-duplication helpers
- `packages/ingestors` — RSS/Atom + Finnhub quotes (+ optional calendar JSON)
- `packages/agents` — Hermes main + volatility sub-call via `@cursor/sdk`
- `apps/feishu-bridge` — HTTPS server: Feishu event webhook (`/feishu/events`), optional polling digest

## Prereqs

- Node 20+
- Feishu app with **Bot** enabled and event subscription pointing to `https://<your-host>/feishu/events`
- Optional: `FINNHUB_API_KEY` for live quotes
- Optional: `CURSOR_API_KEY` for Cursor Agent (otherwise summaries use offline templates)

## Install (Windows note)

`@cursor/sdk` depends on `sqlite3` native bindings. If `npm install` fails on `sqlite3` compile, use:

```bash
npm install --ignore-scripts
```

Then, when you need local agent persistence features, run `npm rebuild sqlite3` on a machine with working `node-gyp` / prebuild downloads.

## Configure

Copy `.env.example` to `.env` and fill values.

## Run (dev)

```bash
npm install --ignore-scripts
npm run build
npm run dev
```

Expose `PORT` (default 3000) with HTTPS (reverse proxy) for Feishu.

## Feishu console checklist

1. Create app → add **Bot** capability.
2. **Permissions**: `im:message`, `im:message:send_as_bot` (per your tenant policy).
3. **Event subscription**: `im.message.receive_v1`, request URL = `/feishu/events`.
4. Install bot to a group; copy **chat_id** for `FEISHU_DEFAULT_CHAT_ID` (optional proactive pushes).
5. In chat, send `digest` to trigger a digest on demand; `help` for commands.

## Disclaimer

Outputs are **not** investment advice. See in-app Chinese disclaimer lines in `apps/feishu-bridge/src/templates.ts`.
