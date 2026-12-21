---
name: design-slop-cop
description: Score a live web page against 14 deterministic AI-design patterns with the vendored design-slop-cop CLI (headless Chromium via Playwright). Use when asked for an objective slop score on a deployed URL, or to verify that a page avoids specific tells like vibe purple, gradients, glassmorphism, or a stat banner.
---

# Design Slop Cop

Vendored from <https://github.com/AdrianKrebs/design-slop-cop> (MIT, commit `e2fab6ce71ac5aef06663205d245a5b7ed96da75`).
The full upstream README is in [README.md](README.md); the rule for each pattern lives in `src/patterns/<id>.js`.

This is a real CLI tool, not a prompt-only checklist. It loads a URL in headless Chromium, inspects the
rendered DOM, and scores 14 deterministic patterns. It only works on pages the local machine can reach over
HTTP(S) — it cannot audit a React component in isolation or a page behind authentication.

## 1. One-time setup

Dependencies are not committed. Before the first run, install Playwright and its Chromium build:

```powershell
npm.cmd install --prefix .agents/skills/design-slop-cop
```

The `postinstall` step downloads the Chromium browser (~100+ MB) and needs network access. Only run this
when a URL audit is actually requested.

## 2. Score a URL

```powershell
node .agents/skills/design-slop-cop/check.js https://example.com --json
```

Human-readable output is the default; `--json` returns:
`{ url, slug, score, tier, tierLabel, patternsFlagged, patternsTotal, patterns: [{ id, label, triggered, evidence }] }`.

Debug one pattern's raw signal and verdict:

```powershell
node .agents/skills/design-slop-cop/check.js https://example.com --pattern=gradients
```

## 3. Reading the result

- `score = round(100 × flagged / 14)` — `tierLabel` is `Heavy` (≥5), `Mild` (3–4), `Clean` (1–2), or none at 0.
- Upstream reports ~5–10% false positives across ~150 labelled sites: treat a hit as evidence to verify in
  the rendered page, not a verdict.
- Pattern ids: `slop_fonts`, `hero_font_mix`, `purple_accent`, `gradients`, `accent_stripe`, `glassmorphism`,
  `colored_glows`, `sidebar_emoji`, `centered_hero`, `perma_dark_mode`, `numbered_steps`, `stat_banner`,
  `hero_eyebrow_pill`, `faq_accordion`.

## 4. In this repository

ShipJam's own design rules in `AGENTS.md` and `src/client/styles/index.css` still take priority: every colour
must come from semantic CSS variables, Light and Dark must meet WCAG AA, no purple/indigo gradients, and
QR/print colours are fixed. Report findings as `[Severity] Finding / Evidence / Impact / Fix / Verify`
and map any fix back to those tokens. Note that a live scan of the local dev server only works after
`npm.cmd run build` and `npm.cmd run dev:worker` are serving `http://127.0.0.1:8787`.
