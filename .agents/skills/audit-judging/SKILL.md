---
name: audit-judging
description: Audit ShipJam's judging fairness and integrity — Bradley-Terry uncertainty, COI-safe matchmaking, anti-anchoring privacy, diagnostics, withdrawn-project exclusion, and formula-safe exports. Use when asked to verify judging is fair, review result integrity, or check privacy and export safety.
---

# Audit ShipJam's judging fairness and integrity

Run the focused core tests first, then walk the checklist against the real source. Report each item as
PASS / RISK / FAIL with the file and symbol you verified. Do not weaken or skip tests; if something fails,
fix the code or report it plainly.

## 1. Run the focused tests

```powershell
npx.cmd vitest run tests/core/bradleyTerry.test.ts tests/core/matchmaking.test.ts tests/core/diagnostics.test.ts
```

For a fuller audit also run `tests/core/simulation.test.ts`, `tests/core/seed.test.ts`, `tests/core/csv.test.ts`,
then the whole suite (`npm.cmd test`) — the Worker parity/isolation tests in `tests/worker/` prove the same
rules hold over HTTP against real D1.

What the focused tests already cover:

- `bradleyTerry.test.ts` — empty/single-project safety, finite ratings for undefeated and 0-win projects (L2
  prior, λ = 0.5), exact A/B-swap invariance, disconnected components still finite, superseded / skip / COI
  comparisons ignored, track filtering, full-covariance separation ("locked" status), 80-project performance.
- `matchmaking.test.ts` — randomized multi-seed invariants: never COI, never self-pair, never withdrawn, never
  a repeated decided pair; `maxPairs` counts only decisive/tie votes (skip & COI do not consume quota);
  insufficient-eligible terminal reason; bridge priority across components; exposure balance; ~50/50 left/right
  assignment; track filtering.
- `diagnostics.test.ts` — canonical 3-cycle detection (global and per-judge, sample cap), fast votes only
  under the threshold with a duration present, position-bias alerts only at or above the minimum vote count,
  consensus agreement / log loss sanity, zero-exposure alerts, superseded comparisons excluded.

## 2. Checklist (verify in code, not just tests)

1. **Bradley-Terry uncertainty** — `src/core/bradleyTerry.ts`: `computeBradleyTerryRatings` is
   L2-regularized, reports 95% CI half-widths and a `separationStatus` (locked when the probability of beating
   the next project clears `LOCKED_THRESHOLD = 0.85`), and stays finite for undefeated, 0-win, and
   disconnected inputs. The Results page must show the insufficient-data notice when data is sparse and the
   disconnected-components warning when `components.length > 1`.
2. **COI zero-violation matchmaking** — `src/core/matchmaking.ts`: `hasCoiConflict(judge, project)` is true
   when `judge.excludedProjectIds` contains the project id, or when the normalized `judge.coiTags` intersect
   the project's normalized `coiTags` (case/whitespace normalized). `selectNextPair` must never return a pair
   where either project conflicts with the judge; skips and COI flags must never consume `maxPairs`.
3. **Anti-anchoring privacy** — while `phase !== "published"` and `!event.resultsPublic`:
   - `GET /api/events/:slug/rankings` returns **403** to public, team, and judge viewers (organizers always
     allowed; see `src/worker/routes/judging.ts` and `DemoLocalAdapter.getRankings`).
   - Audience summary is **masked** (`masked: true`, empty `topProjects`) for non-organizers
     (`src/worker/routes/audience.ts`, `DemoLocalAdapter.getAudienceSummary`).
   - Judges see only their own comparisons (`listComparisons` is judge/organizer, filtered by judge id); the
     Results head-to-head matrix is fetched only by organizers (`canReadComparisons = isOrganizer` in
     `src/client/pages/ResultsPage.tsx`).
   - Judge emails, judge `coiTags`, and `excludedProjectIds` are organizer-only; a team receives only its own
     project's `coiTags`. Check `tests/worker/rbac.test.ts`, `isolation.test.ts`, and `parity.test.ts`.
4. **Privacy of tokens and voters** — invite tokens are stored only as SHA-256 hashes; `/join/:token` only
   prefills the token and never redeems on mount (click-to-redeem in `src/client/pages/JoinPage.tsx`);
   ballots store only a hashed voter fingerprint; rate-limit keys hash the IP.
5. **Disconnected components** — the Results page and Organizer Coverage tab surface a warning when the
   comparison graph splits (`components.length > 1`); matchmaking prefers bridge pairs across components.
6. **Withdrawn projects never win** — `partitionRankings` (`src/client/lib/resultsModel.ts`) removes
   withdrawn projects (`status === "withdrawn"` or legacy `withdrawn === true`) from award ranks 1..K and lists
   them separately without mutating source entries. `buildCertificateEntries` (`src/client/lib/printModel.ts`)
   reuses it, so if #1 withdrew the next active project becomes 1st Place; table tents also exclude withdrawn
   projects.
7. **Undo never deletes** — `undoComparison` sets `supersededBy` / `superseded_by`; ratings and diagnostics
   ignore superseded rows, and exports that include superseded votes must label them.
8. **Formula-safe exports** — `src/core/csv.ts`: `neutralizeCsvCell` prefixes a `'` when the first non-space
   character is `=`, `+`, `-`, `@`, tab, or CR (numbers stay plain numeric), then RFC-4180-quotes cells
   containing commas, quotes, or newlines; `escapeMarkdownCell` escapes backslashes/pipes and flattens
   newlines in `buildWinnersMarkdown`. Check title/tagline/team names are the user-controlled inputs that
   flow into rankings and comparisons CSV.
9. **Diagnostics flags are not accusations** — COI flags are recusals, not errors; the UI guide in
   `OrganizerDiagnosticsTab` explains fast (< 10 s), position bias (≥ 6 decisive picks with left-pick ≥ 75% or
   ≤ 25%), and 3-cycles in plain English.

## 3. Report

For each numbered item: verdict, the source file(s)/symbol checked, and the test(s) that cover it. List any
new gap you found (missing test, weaker rule in one adapter) as a concrete follow-up — and if you change code,
re-run the focused tests plus `npm.cmd test`, `npm.cmd run typecheck`, and `npm.cmd run lint`.
