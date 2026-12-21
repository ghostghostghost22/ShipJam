# ShipJam

Open-source hackathon and demo-day platform: live expo gallery, conflict-of-interest-safe pairwise judging, 95% confidence-interval leaderboards, a Monte Carlo Sim Lab, an interactive floor map, and printable QR table tents and award certificates — all in one Cloudflare Worker.

<!-- Uncomment this badge after the FreeCode template is approved: -->
<!-- [![Use on freecode](https://freecode.sh/button.svg)](https://freecode.sh/templates/shipjam) -->

![ShipJam — hackathon and demo-day platform](media/catalog-cover.png)

## Media

Every image below is captured from the running app by `node scripts/capture-media.mjs` (Playwright, Demo Mode, 0 console errors) and is stored in `media/`.

| View                                                                  | Light                                         | Dark                                        |
| --------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------- |
| **Expo gallery** — search, track filters, bookmarks and live KPIs     | ![Expo gallery, light](media/expo-light.png)  | ![Expo gallery, dark](media/expo-dark.png)  |
| **Results** — Bradley–Terry Elo ratings with 95% confidence intervals | ![Results, light](media/results-light.png)    | ![Results, dark](media/results-dark.png)    |
| **Sim Lab** — Monte Carlo comparison of pairwise judging vs 1–5 stars | ![Sim Lab, light](media/simlab-light.png)     | ![Sim Lab, dark](media/simlab-dark.png)     |
| **Floor Map** — table pins, track aisles and a project inspector      | ![Floor Map, light](media/floormap-light.png) | ![Floor Map, dark](media/floormap-dark.png) |

<p align="center">
	<img src="media/mobile-judge.png" alt="Judge Arena on a phone (dark theme)" width="280">
</p>

<p align="center">
	<sub
		>Judge Arena on a phone (390 × 844 @2x). Bonus portrait shot, not part of the desktop catalog
		gallery.</sub
	>
</p>

## Features

- **Expo gallery** — search, track filters, sort, grid/list views, bookmarks, project drawer and KPI tiles computed from real event data.
- **Pairwise judging** — side-by-side comparison cards, `Prefer A` / `Prefer B`, Tie, Skip, 2-click conflict-of-interest flag, Undo, keyboard shortcuts and private notes.
- **Fair rankings** — an L2-regularized Bradley–Terry model with full-covariance 95% confidence intervals, locked-rank detection, a head-to-head matrix and withdrawn-project exclusion.
- **COI-safe matchmaking** — balances judge exposure and vote budget, and never pairs a judge with their own team or a project matching their COI tags.
- **Sim Lab** — a seeded Monte Carlo simulation that compares pairwise judging with raw 1–5 star averages on the same vote budget, with a convergence chart you can replay locally.
- **Interactive floor map** — SVG expo hall with track-coloured pins, organizer drag-and-drop layout editing and a coverage view.
- **Audience vote** — ballot with max-pick enforcement and masked standings until the organizer publishes results.
- **Organizer Command Center** — phase control, judge invites with QR codes, coverage, diagnostics (3-cycles, fast votes, position bias), formula-safe CSV exports and an audit log.
- **Print Center** — printable QR table tents and award certificates.
- **Dual-mode data** — zero-config Demo Mode in the browser, or persistent Cloudflare D1 when attached.
- **Accessible by default** — Light and Dark themes both meet WCAG AA contrast, with visible focus rings and axe-checked pages.

## Quick Start

**Requirements:** Node.js **22.18+** (npm included). No Cloudflare account or API keys are needed to try the app.

```bash
npm install
```

### Option A — two terminals (hot reload)

```bash
# Terminal 1: API + Worker on http://127.0.0.1:8787
npm run dev:worker

# Terminal 2: Vite dev server on http://127.0.0.1:5173 (proxies /api to :8787)
npm run dev
```

Open `http://127.0.0.1:5173`. Start `dev:worker` first; if Vite shows `ECONNREFUSED`, the Worker terminal is not up yet.

### Option B — single origin (closest to production)

```bash
npm run build      # bundles the SPA into dist/client
npm run dev:worker # serves the API and the built SPA on http://127.0.0.1:8787
```

Open `http://127.0.0.1:8787`. `GET /api/health` returns `{ ok, service, mode, timestamp }`.

Use the **Demo role switcher** in the footer to preview the app as Public, Team, Judge or Organizer.

### Scripts

| Command                          | What it does                                                               |
| -------------------------------- | -------------------------------------------------------------------------- |
| `npm run dev`                    | Vite dev server on `:5173` (proxies `/api` to `:8787`)                     |
| `npm run dev:worker`             | Wrangler dev on `127.0.0.1:8787` — run in a second terminal                |
| `npm run build`                  | Builds the SPA into `dist/client`                                          |
| `npm run typecheck`              | `tsc` across the core, worker, client and e2e projects                     |
| `npm run lint`                   | Biome lint + format check                                                  |
| `npm run format`                 | Biome format (writes)                                                      |
| `npm test`                       | Vitest: core, Worker (Miniflare + real D1), client and manifest tests      |
| `npm run test:e2e`               | Playwright + axe scenarios (build first; starts `wrangler dev` on `:8787`) |
| `npm run dry-run`                | `wrangler deploy --dry-run` bundle check                                   |
| `node scripts/capture-media.mjs` | Regenerates the catalog artwork in `media/` (build first)                  |

## Dual Mode: Demo Mode and Cloudflare D1

ShipJam runs in one of two modes, chosen automatically at boot by `GET /api/system/status`:

|                       | Demo Mode (default)                                        | D1 mode                                                       |
| --------------------- | ---------------------------------------------------------- | ------------------------------------------------------------- |
| When                  | No `DB` binding in `wrangler.jsonc`                        | A D1 database is attached as `DB`                             |
| Where data lives      | Your browser's `sessionStorage` (one seeded event per tab) | Cloudflare D1 (13 tables, `migrations/0001_init.sql`)         |
| Setup                 | None                                                       | Create one D1 database and paste its id into `wrangler.jsonc` |
| Good for              | Trying every role and page, previews, template evaluation  | Real events shared across devices and organizers              |
| `/api/health` reports | `"mode": "demo"`                                           | `"mode": "d1"`                                                |

In Demo Mode the full seeded **Northstar Hack 2026** event (16 projects, 4 tracks, 6 judges, 12 ballots, 185 comparisons) is available immediately, and every action — voting, bookmarking, judging, moving table pins, exporting — works against the browser-local adapter. Attaching D1 switches the same UI to the REST API; the first request creates the schema and seeds the demo event only if it is absent.

### Attaching D1

```bash
npx wrangler d1 create shipjam
```

Copy the returned `database_id` into the `d1_databases` block in `wrangler.jsonc` (binding `DB`, `migrations_dir: "migrations"`; the block is present as a commented example). Do not edit the `assets` block — the Worker relies on it to serve the strict HTML Content-Security-Policy. For a hosted deployment, run migrations with `npx wrangler d1 migrations apply shipjam --remote`.

The `$attach-d1` skill in `.agents/skills/attach-d1/` walks an agent through this edit.

### Optional integrations

Everything beyond the single Worker + single D1 database is optional and off by default. Nothing here is listed as a required secret, and integration failures never block the main action.

| Feature             | Binding or secret                         | Configured in                                            |
| ------------------- | ----------------------------------------- | -------------------------------------------------------- |
| Image uploads       | `UPLOADS` (R2 bucket binding)             | `wrangler.jsonc` (`r2_buckets`)                          |
| Invite email        | `RESEND_API_KEY` (optional `RESEND_FROM`) | `.dev.vars` locally, `wrangler secret put` when deployed |
| Phase announcements | `DISCORD_WEBHOOK_URL`                     | `.dev.vars` locally, `wrangler secret put` when deployed |

`.dev.vars` and `.env*` files are gitignored. Never commit secrets, account IDs or database IDs.

## Why Pairwise Judging Beats 1–5 Stars

Star ratings look simple but measure two things at once: the project and the grader. A harsh judge who gives everything 2–3 and a generous judge who gives everything 4–5 are using the scale differently, and a project's average mostly reflects **who happened to review it**. Small panels make this worse: one enthusiastic or tired judge can swing a podium place, and the final table gives no hint that the top two are effectively tied.

ShipJam asks judges to answer a simpler, more reliable question — _which of these two is better?_ — then fits a **Bradley–Terry** model to all head-to-head results:

1. **One scale for everyone.** Each judge's picks are fitted jointly, so a tough grader's preferences count without dragging every score down.
2. **Regularized, not overconfident.** A small L2 prior (λ = 0.5) keeps a project with few comparisons from shooting to the top or bottom on noise.
3. **Uncertainty is shown, not hidden.** Full-covariance 95% confidence intervals come with every rating, and ranks are marked **Locked** only when the interval separation supports it; otherwise they stay **Close**.
4. **Fair matchmaking.** Comparisons are chosen to balance exposure and stay within each judge's vote budget, while skipping conflicts of interest.
5. **Honest by construction.** Rankings stay hidden from the public, teams and judges until the organizer publishes them, so early standings cannot anchor later votes.

The **Sim Lab** lets you check this claim yourself: it replays the same vote budget with noisy harsh and generous judges, once scored 1–5 stars and once judged pairwise, and charts how much closer the Bradley–Terry ranking gets to the true order (Spearman rank correlation and top-3 accuracy).

## Architecture

```text
                       ┌──────────────────────────────────────────────────────┐
  Browser              │  Cloudflare Worker  (src/worker/)                    │
 ┌────────────────┐    │                                                      │
 │ React 19 SPA   │    │  Hono API  /api/*                                    │
 │ src/client/    │───▶│   ├─ routes: events · projects · judging ·           │
 │  pages/        │    │   │          audience · uploads                      │
 │  components/   │    │   ├─ auth: hashed tokens · sessions · CSRF guard     │
 │  lib/          │    │   ├─ rate limits (D1 sliding window, hashed keys)    │
 └──────┬─────────┘    │   └─ integrations (optional): Resend · Discord · R2  │
        │              │                                                      │
        │ picks        │  ASSETS pass-through (strict HTML CSP)               │
        │ adapter      └───────────────┬──────────────────────────┬───────────┘
        ▼                              │                          │
 ┌────────────────┐         ┌──────────▼──────────┐    ┌──────────▼──────────┐
 │ DemoLocalAdapter│        │  D1  (binding DB)   │    │  Static assets      │
 │ sessionStorage │         │  13 tables + indexes│    │  dist/client (SPA)  │
 └──────┬─────────┘         └──────────┬──────────┘    └─────────────────────┘
        │                              │
        └──────────────┬───────────────┘
                       ▼
        ┌─────────────────────────────────────────────┐
        │  src/core/ — pure TypeScript, zero I/O       │
        │  Bradley–Terry + 95% CI · COI matchmaking ·  │
        │  diagnostics · Monte Carlo simulation ·      │
        │  formula-safe CSV · Zod schemas · seed PRNG  │
        └─────────────────────────────────────────────┘
```

- **One Worker, one D1, no Durable Objects or WebSockets.** Live updates fetch the event as a single bundle with an ETag; open pages poll conditionally every 5 seconds while visible (slower when hidden, with backoff on errors) and the server answers `304 Not Modified` when nothing changed.
- **Pure core.** `src/core/` has no DOM, React, Cloudflare or Node imports, and no `Math.random()` or `Date.now()` — randomness comes from an explicit seeded PRNG, so rankings and simulations are reproducible.
- **Demo and D1 share one contract.** `DemoLocalAdapter` and `HttpApiAdapter` both implement `ShipJamApi`, and a parity test suite keeps protocol behaviour aligned.
- **Seed data.** `src/seed/northstar2026.ts` is the deterministic demo event; project links use reserved `.example` hosts.

### Project layout

```text
src/core/      pure domain logic (ratings, matchmaking, simulation, CSV, schemas)
src/seed/      deterministic Northstar Hack 2026 demo event
src/client/    React 19 + Tailwind v4 SPA (pages, components, adapters, styles)
src/worker/    Hono Worker API, auth, D1 bootstrap, integrations, ASSETS pass-through
migrations/    0001_init.sql — single source of truth for the database schema
tests/         core · worker (Miniflare + real D1) · client · e2e (Playwright + axe)
scripts/       capture-media.mjs — regenerates the catalog artwork in media/
.agents/       skills/ (attach-d1, customize-event, audit-judging)
freecode.jsonc FreeCode template manifest (catalog metadata, screenshots, FAQ)
wrangler.jsonc Worker configuration (assets pass-through, optional D1/R2 blocks)
```

### Routes

`/` gallery · `/e/:slug` expo gallery · `/e/:slug/p/:projectId` project drawer · `/e/:slug/map` floor map · `/e/:slug/judge` Judge Arena · `/e/:slug/team` Team Portal · `/e/:slug/vote` audience vote · `/e/:slug/results` results · `/e/:slug/lab` Sim Lab · `/e/:slug/print` Print Center · `/e/:slug/organizer` Organizer Command Center · `/e/:slug/join` and `/e/:slug/join/:token` join / sign-in · `/new` create event.

## Security & Testing Summary

**Security**

- **RBAC everywhere.** Rankings and audience standings are organizer-only until results are published; judges see only their own votes; conflict-of-interest tags and judge emails are organizer-only.
- **CSRF and request hardening.** Mutating `/api/*` routes check `Origin` / `Sec-Fetch-Site` and require JSON (except the image upload path, capped at 64 KB). Responses carry `nosniff`, frame and referrer protections.
- **Strict HTML CSP.** HTML documents are served with `script-src 'self'`, no inline scripts, self-hosted fonts only and `frame-ancestors 'none'`. Hashed static assets pass through untouched.
- **Tokens and privacy.** Invite, recovery and session tokens are CSPRNG-generated and stored hashed (SHA-256); passwords use PBKDF2-SHA-256 with 100,000 iterations; rate limits store hashed keys, never raw IPs; invite links only redeem on an explicit visitor click.
- **No silent data loss.** Undo supersedes a vote instead of deleting it; withdrawn projects are excluded from award ranks; every organizer action is recorded in the audit log.
- **Safe exports and uploads.** CSV cells beginning with `=`, `+`, `-` or `@` are neutralized; Markdown cells are escaped; uploads are validated by magic bytes, stored under a strict key pattern and served sandboxed.
- **URL allowlists.** Project links accept only `http(s)`; images accept only relative verified upload paths or `http(s)`; reserved placeholder hosts (`.example`, `.invalid`) are treated as "no image".

**Testing**

| Layer      | Tooling                      | What it covers                                                                                                |
| ---------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Core       | Vitest                       | Bradley–Terry uncertainty and separation, COI matchmaking, diagnostics, simulation, CSV safety, schemas       |
| Worker     | Vitest + Miniflare + real D1 | Auth, CSRF, CSP, rate limits, RBAC, routes, D1/demo parity, uploads, integrations, schema sync                |
| Client     | Vitest                       | Adapters, live sync, results model, bookmarks, theme, chart geometry                                          |
| Manifest   | Vitest                       | `freecode.jsonc` schema limits, referenced media, PNG dimensions, skills, docs hygiene                        |
| End-to-end | Playwright + axe             | 11 scenarios across gallery, judging, results, organizer, Sim Lab, floor map, print, mobile and accessibility |

```bash
npm run typecheck && npm run lint && npm test && npm run build && npm run dry-run
npm run test:e2e   # after a build; expects Demo Mode (no D1 binding)
```

CI runs the same verification plus the end-to-end suite (`.github/workflows/ci.yml`).

## FreeCode Template Deployment Checklist

Use this when publishing or submitting ShipJam as a FreeCode template:

1. **Keep the manifest honest.** `freecode.jsonc` at the repo root describes the template (`workspace.runtime: "worker"`, cover, four matched Light + Dark `1600 × 900` screenshots, overview and eight FAQ entries). `npm test` validates it against the catalog limits.
2. **Regenerate media after UI changes.** Run `npm run build`, then `node scripts/capture-media.mjs`. It reuses or starts `wrangler dev` on `127.0.0.1:8787` in Demo Mode, fails on any console or network error, and prints each file's exact dimensions and size.
3. **Publish the template.** Import the repository on FreeCode. The template runs in Demo Mode with no bindings, so a fresh clone works on first load.
4. **Optional: attach D1 for a hosted demo.** Use `$attach-d1`: `npx wrangler d1 create shipjam`, add the `database_id` to `d1_databases` in `wrangler.jsonc`, then run `npx wrangler d1 migrations apply shipjam --remote`. Leave secrets out of `wrangler.jsonc`; add optional Resend, Discord or R2 settings only when you want those extras.
5. **Set the homepage (optional).** Once a live demo URL exists, uncomment `homepage` in `freecode.jsonc` and set the HTTPS URL. Do not add a placeholder.
6. **Submit to the Templates catalog.** Before submitting, confirm `git status` is clean, the CI workflow is green, `README.md` and `AGENTS.md` contain no personal paths or secrets, and the three skills under `.agents/skills/` (`attach-d1`, `customize-event`, `audit-judging`) still parse.
7. **After approval**, uncomment the `Use on freecode` badge at the top of this README:

   ```markdown
   [![Use on freecode](https://freecode.sh/button.svg)](https://freecode.sh/templates/shipjam)
   ```

8. **Optional branding and data.** Use `$customize-event` (or edit `src/client/styles/index.css` and `src/seed/northstar2026.ts`) to rebrand tracks, colours, projects and floor layout, keeping WCAG AA contrast in both themes. Use `$audit-judging` to review the fairness and privacy invariants after changes to the rating or matchmaking code.

Reference: [freecode.sh/docs/github-import](https://freecode.sh/docs/github-import) for the manifest schema and submission rules.

## License

MIT — see [LICENSE](LICENSE).

Requires **Node.js 22.18 or newer**. Built with React 19, Hono, Tailwind CSS v4, Zod and plain SQL on Cloudflare D1, with Vitest, Playwright and Biome for verification.
