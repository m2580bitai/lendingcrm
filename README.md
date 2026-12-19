# Lending CRM

A lending CRM for managing loan leads, applications, disbursals and
collections: dashboard, pipeline (new → contacted → docs → underwriting →
approved → disbursed), searchable leads, EMI schedule generation, and a
collections view with overdue tracking, follow-up tasks and an activity
timeline per lead.

## Just use it — `index.html`

**[`index.html`](index.html) at the repo root is the whole app in one
self-contained file** (inline JS + CSS, no external requests). It works:

- opened directly as a file (`file://…/index.html`),
- served from any static host, and
- under a subpath such as GitHub Pages' `/lendingcrm/` — there are no
  asset paths or routing to break.

### Where your data lives (important)

The standalone `index.html` has **no server and no account**. Everything
you enter is saved in **that browser's localStorage** (`lending-crm-v1`)
on that device only:

- Data is **not shared** between browsers, devices or people.
- Clearing site data / browser storage **deletes** it.
- Use **Export** in the app header to download a JSON backup, and
  **Import** to restore it or move it to another browser/device.
- First visit starts empty; "Or load sample data to explore" seeds three
  sample leads (delete them any time).

## GitHub Pages

To publish from this repo: **Settings → Pages → Build and deployment →
Deploy from a branch → `main` / `/ (root)`**. The site then serves the
root `index.html`.

Note: this repository is **private**. GitHub Pages for a private repo
requires a paid plan (GitHub Pro/Team/Enterprise) and, depending on plan
and settings, the published site may still be publicly reachable by URL
even though the repo is private. The CRM data itself never leaves each
visitor's browser, but anyone with the URL could open the (empty) app.
If you don't want that, keep Pages off and just open `index.html`
locally, or serve it from a host with access control.

## What's in this repo

| Path | What it is |
| --- | --- |
| `index.html` | **Standalone app** — single file, works as-is (see above) |
| `static/` | Source + build script for `index.html` (`static/src/App.tsx`, `static/src/store.ts` localStorage data layer, `static/build.mjs`) |
| `client/` | Original React client (server-backed version) |
| `server/` | Original server actions (`server/src/actions.ts`) and Drizzle schema (`server/src/schema.ts`) |
| `drizzle/` | SQL migrations for the server-backed version |
| `package.json`, `bun.lock`, `bunfig.toml`, `tsconfig*.json`, `space.json`, `AGENTS.md`, `DATA-PLAN.md` | Project config for the original server-backed (Muse Space) version |

The standalone UI in `static/src/App.tsx` is adapted from
`client/src/App.tsx`; `static/src/store.ts` mirrors every server action
in `server/src/actions.ts` (same fields, EMI maths and activity logging)
against localStorage. If you change one version's behaviour, mirror it in
the other.

### Rebuild `index.html`

```sh
cd static
bun install
bun run build     # rewrites ../index.html
bun run typecheck # optional
```

### Not included

Deliberately excluded from this export: `node_modules/`, the live
database (`app.db*` — your actual CRM records stay out of git), build
output (`client/dist*`, `server/dist/`, `.space-build*/`), audit
screenshots/reports, harness/sync metadata, and the binary `icon.webp`
(the standalone page uses an inline SVG ₹ favicon instead).
