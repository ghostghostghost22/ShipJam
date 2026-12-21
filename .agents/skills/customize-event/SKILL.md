---
name: customize-event
description: Rebrand ShipJam and tailor the seeded event — colour tokens, tracks, projects, floor zones, page title and meta. Use when asked to change ShipJam's branding, colours, theme, event name, tracks, projects, table layout, or floor map.
---

# Customize ShipJam for a new event

ShipJam's look comes from semantic CSS variables; its demo content comes from one deterministic seed file.
Change those two places (plus `index.html`) and everything — Demo Mode, D1 bootstrap, tests, E2E — follows.

## 1. Rebrand with semantic tokens (Light **and** Dark)

Edit `src/client/styles/index.css`:

- Light "Warm Lab Paper" lives in `:root, [data-theme="light"]` (around line 14).
- Dark "Graphite Control Room" lives in `[data-theme="dark"]` (around line 40).
- Tokens: `--bg`, `--surface`, `--surface-subtle`, `--border`, `--border-strong`, `--text`, `--text-muted`,
  `--text-faint`, `--accent`, `--accent-hover`, `--accent-soft`, `--accent-ink`, `--ok`, `--ok-soft`, `--warn`,
  `--warn-soft`, `--alert`, `--alert-soft`, `--info`, `--info-soft`. They become Tailwind utilities (`bg-bg`,
  `text-ink`, `bg-accent`, `border-line`, …) through `@theme inline`; never hardcode raw hex colours in
  components (track hex swatches are data, not theme).

Rules:

- **WCAG AA in both themes (≥ 4.5:1):** `--text`, `--text-muted`, `--text-faint` on `--bg`, `--surface`,
  `--surface-subtle`, `--accent-soft`; `--accent-ink` on `--accent`; `--accent` on `--surface` when used as
  link/text; every `--ok`/`--warn`/`--alert`/`--info` on its `-soft` background.
- Light accent must be darker (current `#C23A1B`), dark accent brighter (current `#F06441`).
- Move `--accent`, `--accent-hover`, and `--accent-soft` together so hover/pressed states stay coherent.
- Keep both themes in step: a colour changed in one block must be checked in the other.
- Only fixed colours allowed outside tokens: the QR plate (`#FFFFFF` / `#111210`) and the print "paper world"
  in `styles/print.css`. No purple/indigo gradients.
- After editing, run `npm.cmd run test:e2e` — the Playwright + axe checks fail on serious contrast issues
  in dark and light on the gallery. Keep the `data-theme` switch and `--accent` focus ring working.

## 2. Update the document title and meta

Edit `src/client/index.html` only:

- `<title>` and `<meta name="description">` (plain text; this is what search and catalog cards read).
- Optional: the data-URI SVG favicon (keep `%23` encoding and the accent colour in sync with `--accent`).
- Never add an inline `<script>` or remote stylesheet/font: the Worker sends `script-src 'self'` and
  `font-src 'self'`, so only bundled assets are allowed.

## 3. Edit event, tracks, projects, and floor zones

Everything demo-visible lives in `src/seed/northstar2026.ts` (`createNorthstar2026Seed()` returns a fresh
deterministic deep clone — keep it deterministic: no `Date.now()`, no `Math.random()`, use `createPrng`).

- **Event:** `NORTHSTAR_SLUG` / event `slug`, `name`, `description`, `phase`, `scoringMode`, `resultsPublic`,
  `audienceEnabled`, `audienceMaxPicks`. If you rename the slug, update every place that assumes the
  flagship slug (`src/client/lib/router.ts` default route, `tests/core/seed.test.ts`, E2E specs, this file's
  assumptions) — or keep `northstar-2026` and change only the display `name`.
- **Tracks (`TRACKS`, top of file):** `id` (lowercase hyphenated), `name`, `color` (distinct hex per track;
  track colours are data), optional `sponsor`. One to twelve tracks. Avoid shades that clash with the
  `--alert`/`--warn`/`--ok`/`--info` tokens or with each other.
- **Projects (`PROJECT_ROWS`):** `id` (`p01`…), `trackId`, optional `extraTrackId`, `title`, `tagline`,
  `team`, `table`, `x`, `y`, `coi`, `tech`, `members`, `strength`, `desc`.
  - Links/images: use reserved `.example` hosts (e.g. `https://my-event.example/project`) or real HTTPS URLs
    you own. URLs are validated by `safeHttpUrlSchema`; `javascript:` and `data:` are rejected. Image hosts
    under `.example` / `.invalid` / `example.com|net|org` are intentionally skipped by `loadableImageUrl`,
    so procedural cover art is shown and no image request fails.
- **Floor layout (`FLOOR_LAYOUT`):** `width: 1000`, `height: 600`. Zones must stay inside those bounds and
  **must not overlap each other**. Current grid used by the tests: stage top-centre (`x 350 y 10 300×70`),
  check-in bottom-left (`x 30 y 500 200×70`), snack bar bottom-right (`x 780 y 500 190×70`), and four track
  aisles in a 2×2 grid (`x 40/520`, `y 110/310`, `440×170`).
  - Give each project `x`/`y` inside its aisle, ≥ 28 units from the canvas edge (pins are clamped to a 28-unit
    margin), below the stage and above the bottom row; keep pins at least ~80 units apart so table pills and
    the bottom-left zone label (`textAnchor="start"` at the zone's bottom-left) never collide. Shared zones
    (Stage, Check-In Desk, Snack Bar) keep centred labels.
  - Every project needs a unique `table` code (≤ 16 chars).

## 4. Keep tests honest

- `tests/core/seed.test.ts` and E2E specs assert seeded facts (project counts, titles such as
  `"Northstar Hack 2026"` / `"Roommate Roulette"`, table codes). When you intentionally rename or resize the
  seed, update those expectations to the new values — never delete assertions just to get green.
- `src/worker/db/bootstrap.ts` and `src/client/lib/demoAdapter.ts` import the seed factory, so D1 and Demo
  Mode stay in sync automatically. Schema files (`migrations/0001_init.sql`, `schemaSql.ts`) do not need to
  change for seed edits.

## 5. Verify

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run test:e2e
```

Then refresh the catalog artwork if the change is visible in the screenshots: `node scripts/capture-media.mjs`
(requires the build above). Check the gallery, Results, Sim Lab and Floor Map in **both** themes.
