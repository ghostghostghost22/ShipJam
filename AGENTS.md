# ShipJam — Agent Ground Truth

## What this is

ShipJam is a full-stack hackathon / demo-day platform packaged as a reusable FreeCode template: one Cloudflare Worker (Hono API) + React 19 SPA, with D1 as the core database and a zero-config Demo Mode when no D1 is attached.

## Runtime constraints (FreeCode template)

- Exactly **1 Worker + 1 D1** core. Optional: **1 R2** bucket (`UPLOADS`), `RESEND_API_KEY` (+ optional `RESEND_FROM`), `DISCORD_WEBHOOK_URL`. Never add optional integrations to a required-secrets list.
- **No Durable Objects, no WebSockets** — live updates use conditional ETag polling.
- **Demo Mode:** when `env.DB` is unbound the app runs with zero errors on `DemoLocalAdapter` (state in `sessionStorage` key `shipjam.demo.v1`). `GET /api/health` reports `"mode": "demo"` vs `"d1"`; `/api/events*` returns 503 `d1_not_bound` without D1.
- No hardcoded account IDs, database IDs, or secrets in the repo. Secrets live in `.dev.vars` / Worker secrets only (gitignored).
- Node **22.18+**. Windows PowerShell: use `npm.cmd` / `npx.cmd`.

## Directory boundaries (strict, enforced by split tsconfigs)

- `src/core/` — pure TypeScript domain logic. **Zero** DOM / React / Cloudflare / Node imports (`tsconfig.core.json`, ESNext lib only). No `Math.random()`, no `Date.now()` — all randomness comes from an explicit seeded PRNG. Modules: `types.ts`, `schemas.ts` (Zod v4 bounded inputs + safe URL allowlists), `prng.ts` (mulberry32), `bradleyTerry.ts` (L2-regularized BT, λ=0.5, full-covariance 95% CI, separation/locked ranks), `matchmaking.ts` (COI-safe pair selection), `diagnostics.ts` (3-cycles, fast votes, position bias), `simulation.ts` (BT-vs-star Monte Carlo), `csv.ts` (formula-safe exports), `api.ts` (`ShipJamApi` contract + `ApiError`), `seedTypes.ts`, `index.ts`.
- `src/seed/northstar2026.ts` — pure TS deterministic demo seed (`createNorthstar2026Seed()`: "Northstar Hack 2026", slug `northstar-2026`, 16 projects, 4 tracks, 6 judges, 12 ballots, 185 comparisons; phase `judging`, `resultsPublic: false`). Demo-only organizer credentials are constants in this file (not a secret). Project URLs use RFC 2606 `.example` hosts.
- `src/client/` — React 19 + Tailwind v4 SPA (lazy-loaded pages, self-hosted fonts via `@fontsource-variable/*`). Key modules: `lib/demoAdapter.ts` (`DemoLocalAdapter implements ShipJamApi`), `lib/httpAdapter.ts` (`HttpApiAdapter`), `lib/clientApi.ts` (`GET /api/system/status` → chooses adapter; unreachable/invalid → demo), `lib/router.ts`, `lib/theme.ts` (`shipjam_theme` = `light|dark|system`), `lib/bookmarks.ts`, `lib/liveSync.ts` (ETag polling), `lib/resultsModel.ts` (`partitionRankings` excludes withdrawn projects), `lib/imageSource.ts`.
- `src/worker/` — Cloudflare Worker (Hono): `index.ts` (API + `ASSETS` pass-through with strict HTML CSP), `routes/{events,projects,judging,audience,uploads}.ts`, `http/{security,errors}.ts`, `auth/{crypto,session}.ts`, `db/{bootstrap,schemaSql}.ts`, `integrations/{resend,discord,r2}.ts`.
- `migrations/0001_init.sql` — single source of truth schema (13 tables + indexes). `src/worker/db/schemaSql.ts` embeds the exact same SQL; `tests/worker/system.test.ts` fails if they diverge (byte-equality after trim).
- `tests/core|worker|client|e2e` mirror the boundary split. `tests/worker` runs on Vitest + **Miniflare** (bundled Worker via esbuild + real local D1 workerd); no `@cloudflare/vitest-pool-workers`.
- `scripts/capture-media.mjs` regenerates `media/` (Playwright). `media/` holds catalog artwork referenced by `freecode.jsonc` and `README.md`. `.agents/skills/` holds agent skills. `freecode.jsonc` is validated by `tests/worker/freecodeManifest.test.ts`.

## Routes (client)

`/` → gallery of the flagship event; `/e/:slug` → Expo gallery; `/e/:slug/p/:projectId` → project drawer; `/e/:slug/map` → Floor Map; `/e/:slug/judge` → Judge Arena; `/e/:slug/team` → Team Portal; `/e/:slug/vote` → Audience Vote; `/e/:slug/results` → Results & 95% CI leaderboard; `/e/:slug/lab` → Sim Lab; `/e/:slug/print` → Print Center; `/e/:slug/organizer` → Organizer Command Center; `/e/:slug/join` and `/e/:slug/join/:token` → Join / Sign-in; `/new` → create-event modal. Bare `/judge`, `/results`, etc. are not routes.

## Phase history (all done)

- **Phase 0–2 — Foundation:** scaffold + split tsconfigs; pure core (BT ratings, COI-safe matchmaking, diagnostics, simulation, formula-safe CSV, Zod schemas); shared `ShipJamApi` contract, deterministic Northstar seed, `DemoLocalAdapter` with production-mirroring RBAC. Invariant: fatigue `maxPairs` counts only decisive/tie votes (skip & COI never consume quota).
- **Phase 3 — Worker + D1:** `migrations/0001_init.sql`; `ensureDatabase(db)` in `db/bootstrap.ts` (per-isolate cache, idempotent DDL, idempotent seed only when `northstar-2026` is absent); CSPRNG tokens + SHA-256 hashing + PBKDF2-SHA-256 (100 000 iterations) in `auth/crypto.ts`; opaque `sj_session` / `sj_voter` cookies; `csrfGuard` + D1 sliding-window rate limits (hashed keys, raw IP never stored) + security headers; full REST routes matching `ShipJamApi`; bundle ETags / `ifVersion` → 304; rankings cached in `rating_snapshots` keyed by `(event_id, track_key)`; parity matrix in `tests/worker/parity.test.ts`.
- **Phase 4 — Client + Expo Gallery:** semantic CSS tokens Light "Warm Lab Paper" / Dark "Graphite Control Room" in `src/client/styles/index.css`; self-hosted fonts; `HttpApiAdapter` + `createClientApi()` dual-mode bootstrap; Expo Gallery with search, track pills, sort, grid/list, bookmarks (overlaid on cover), KPI tiles from real bundle stats; project drawer; Create event modal with one-time recovery token.
- **Phase 5 — Judge Arena, Team Portal, Join:** side-by-side ComparisonCards, `Prefer A/B` (48px), Tie, Skip, 2-click Flag COI, Undo (sets `supersededBy`, never deletes), keyboard shortcuts, telemetry bar, private notes, optional hybrid rubric; team submission form with phase lock; **click-to-redeem** invites (`/join/:token` only prefills — `redeemInvite` fires on the visitor's click, never on mount).
- **Phase 6A — Live sync, Results, Audience Vote:** lazy-loaded pages; adaptive ETag polling (`lib/liveSync.ts`: 5 s visible / 20 s hidden / error backoff to 60 s); Results & confidence-interval leaderboard with anti-anchoring gate, organizer preview banner, pure-SVG `ConfidenceBarChart` (aligned Elo ticks, 95% CI whiskers, 1500 baseline), `HeadToHeadMatrix`, withdrawn projects excluded from award ranks; audience ballot with max-pick enforcement and masked standings.
- **Phase 6B — Organizer Command Center:** `/e/:slug/organizer` with Phase & Settings, Judges & Invites (one-time share URL + local QR via `uqr`; QR plate always `#FFFFFF` / modules `#111210`), Coverage, Diagnostics, Exports & Audit tabs; `totalBallots` parity between Worker and demo adapter.
- **Phase 7 — Sim Lab, Floor Map, Print Center:** 100% local Monte Carlo Sim Lab (default preset `harshJudges`, seed `20261207`, BT vs raw 1–5 stars, convergence chart); interactive SVG Floor Map (`viewBox="0 0 1000 600"`, track pins, organizer drag/arrow-nudge placement, `By Coverage` mode); Print Center (QR table tents + award certificates, clean white `@media print`); six visual fixes (aisle labels bottom-left, shared Edit layout state, full seed value, aligned Elo ticks, ballot/tray spacing, recovery-token copy error).
- **Phase 8 — Hardening + Integrations + E2E:** strict HTML CSP (`HTML_CSP`, `script-src 'self'`, `assets.run_worker_first: true`, fonts kept external in `vite.config.ts`); optional Resend invite email (`RESEND_API_KEY`, `RESEND_FROM`), Discord phase webhook (`DISCORD_WEBHOOK_URL`, strict discord.com/discordapp.com SSRF allowlist), R2 image uploads (`UPLOADS`, magic-byte sniffing only, sandboxed `/api/uploads/...` serving); axe accessibility fixes (light `--accent #C23A1B`, `--accent-hover #A93215`, `--text-faint #6B675F`); Playwright + axe E2E (11 scenarios); `.github/workflows/ci.yml` (`verify` + `e2e` jobs).
- **Phase 9 — Public template packaging:** hygiene pass; `AGENTS.md` condensed; skills `attach-d1`, `customize-event`, `audit-judging`; `scripts/capture-media.mjs` → `media/` catalog cover, 4 matched Light+Dark 1600×900 pairs, mobile judge portrait; root `freecode.jsonc` (matches the live freecode.sh docs schema) + `tests/worker/freecodeManifest.test.ts`; public `README.md`.

## Optional integrations (all off by default, zero required keys)

| Feature             | Binding / secret                                  | Where configured                     |
| ------------------- | ------------------------------------------------- | ------------------------------------ |
| D1 persistence      | `DB` (D1 binding, `migrations_dir: "migrations"`) | `wrangler.jsonc` (`d1_databases`)    |
| Image uploads       | `UPLOADS` (R2 binding)                            | `wrangler.jsonc` (`r2_buckets`)      |
| Invite email        | `RESEND_API_KEY`, optional `RESEND_FROM`          | `.dev.vars` or `wrangler secret put` |
| Phase announcements | `DISCORD_WEBHOOK_URL`                             | `.dev.vars` or `wrangler secret put` |

Integration failures never throw into the request path: Resend/Discord return `{ sent: false, reason }`, the invite/phase mutation still succeeds; R2 routes return 503 `r2_not_bound` when unattached.

## Security & design rules

- Parameterized SQL only; every query scoped by `event_id` (never leak across events).
- `csrfGuard` on all mutating `/api/*` (Origin / `Sec-Fetch-Site` checks, JSON-only except the image upload path, 64 KB JSON cap).
- HTML documents get `Content-Security-Policy: HTML_CSP` (`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' https: data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`). No inline `<script>` in `index.html`. Hashed static assets pass through with their own cache headers.
- URL allowlists: links `http(s)` only; images also accept relative `/api/uploads/events/<event>/<project>/<file>.(png|jpg|webp)`; RFC 2606 placeholder hosts (`*.example`, `*.invalid`, `example.com|net|org`) are treated as "no image" by `loadableImageUrl`.
- Anti-anchoring: rankings and audience standings are organizer-only until `resultsPublic` or phase `published` (judges included); judges see only their own votes; COI tags / judge emails are organizer-only (a team sees only its own project's `coiTags`).
- Formula-safe CSV (`= + - @` neutralized) and Markdown cell escaping.
- R2 keys must match `^events/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+\.(png|jpg|webp)$`; served with `Content-Security-Policy: sandbox; default-src 'none'` and `nosniff`.
- Design: every colour comes from semantic CSS variables in `src/client/styles/index.css` (exposed as Tailwind utilities via `@theme inline`). Light **and** Dark must meet WCAG AA (4.5:1). Only fixed colours: QR plate `#FFFFFF` / modules `#111210`, and the print "paper world". No purple/indigo gradients. `focus-visible` ring is 2px `var(--accent)` (shared `FOCUS_RING` from `Ui.tsx`).
- Typography: no uppercase mono "eyebrow" kicker above page headings — the H1 + SubNav already name the page; context belongs in badges/meta beside the H1. Micro-labels (KPI tiles, stat labels, table stripes) stay at 11px minimum with tracking ≤ 0.08em; 10px is reserved for print paper kickers, `<kbd>` keys and step numerals. The Space Grotesk / Inter / JetBrains Mono stack and procedural cover art are deliberate product identity (not slop to swap).
- Data honesty: KPI tiles and counts come only from bundle data; every button performs a real action; no stub UI, no fabricated metrics.

## Workflow

- Work in one phase at a time; finish and verify before starting the next. Never weaken tests to make them pass — update expectations deliberately when behaviour changes on purpose.
- Keep `AGENTS.md` updated when decisions are made. Keep this file free of personal paths, secrets, and database IDs.
- Skills in `.agents/skills/` (invoke with `$name`): `attach-d1`, `customize-event`, `audit-judging`, `design-slop` (vendored MIT skill from `wpgaurav/design-slop`, for auditing UI for generic AI-design patterns), `frontend-design` (vendored Apache-2.0 skill from `anthropics/skills`, for distinctive visual direction when building or reshaping UI), `design-slop-cop` (vendored MIT CLI from `AdrianKrebs/design-slop-cop`; scores a live URL against 14 patterns via headless Chromium — needs a one-time `npm install` inside the skill folder before first use). This repo's semantic-token and accessibility rules still take priority over all of them. Skill folders are lowercase-hyphenated; `name` in frontmatter equals the folder name.
- Template manifest: `freecode.jsonc` follows the live spec at `https://freecode.sh/docs/github-import`. After approval, uncomment the `Use on freecode` badge in `README.md`.
- Media: `node scripts/capture-media.mjs` (build first; reuses or starts `wrangler dev` on `127.0.0.1:8787`, fails on any console error, prints exact dimensions + KB).

## Verification commands (exact, from `package.json`)

- `npm run format` — `biome format --write .`
- `npm run typecheck` — `tsc` across core + worker + client + e2e configs
- `npm run lint` — `biome check .` (excludes `test-results`, `playwright-report`)
- `npm test` — `vitest run` (unit + Miniflare Worker tests + manifest validation)
- `npm run build` — `vite build` (SPA → `dist/client`; fonts stay as `.woff2` files, never `data:` URIs)
- `npm run dry-run` — `wrangler deploy --dry-run`
- `npm run test:e2e` — `playwright test` (build first; starts `wrangler dev` on `127.0.0.1:8787` serving `dist/client` in Demo Mode; curated screenshots → `test-results/verify/`)
- `node scripts/capture-media.mjs` — regenerate `media/` catalog assets (build first)
- Dev: `npm run dev:worker` (`wrangler dev` on `127.0.0.1:8787`) + `npm run dev` (Vite on `:5173`, proxies `/api` → `:8787`). If Vite shows `ECONNREFUSED`, start `dev:worker` first. Single-origin alternative: `npm run build && npm run dev:worker`, then open `http://127.0.0.1:8787`.
