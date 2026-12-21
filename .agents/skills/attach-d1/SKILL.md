---
name: attach-d1
description: Attach one Cloudflare D1 database bound as DB to ShipJam without breaking asset serving or the strict HTML CSP, and verify automatic schema bootstrap. Use when moving ShipJam from Demo Mode to persistent D1 storage, or when asked to enable D1, R2, Resend, or Discord for this project.
---

# Attach D1 (and optional integrations) to ShipJam

ShipJam ships in **Demo Mode**: no `DB` binding, zero required secrets, all state in the browser session.
Attaching D1 turns on the persistent Worker API. `src/worker/db/bootstrap.ts` creates the schema and seeds
the Northstar demo event automatically on the first request — there is no manual migration step for a
fresh database.

## 1. Create the database

```powershell
npx.cmd wrangler d1 create shipjam        # PowerShell on Windows
npx wrangler d1 create shipjam            # macOS / Linux
```

Copy the `database_id` from the output. Never commit it to source, docs, or tests — it belongs only in
`wrangler.jsonc`.

## 2. Edit root `wrangler.jsonc` (surgical change only)

Keep the existing `assets` block **exactly** as it is:

```jsonc
"assets": {
  "directory": "./dist/client",
  "binding": "ASSETS",
  "not_found_handling": "single-page-application",
  "run_worker_first": true
}
```

- Do **not** remove or reorder `assets`, and do **not** change `run_worker_first: true` to a path list
  like `["/api/*"]` — HTML documents (SPA deep links and the not-found fallback) must pass through the
  Worker to receive `Content-Security-Policy: HTML_CSP` from `src/worker/index.ts`.
- Add a top-level `"d1_databases"` array as a sibling of `"assets"`:

```jsonc
"d1_databases": [
  {
    "binding": "DB",
    "database_name": "shipjam",
    "database_id": "<paste id from wrangler d1 create>",
    "migrations_dir": "migrations"
  }
],
```

- Remove the commented `d1_databases` snippet in the file (or leave a short comment pointing to the active
  entry). Keep the JSONC valid — watch trailing commas between top-level keys.
- Do **not** add a `secrets.required` list anywhere. Resend/Discord/R2 are optional; listing them as
  required would block starting the template without them.

## 3. Schema and seed (already wired — only verify)

- `migrations/0001_init.sql` is the source of truth (13 tables + indexes).
- `src/worker/db/schemaSql.ts` embeds the _identical_ SQL text; `tests/worker/system.test.ts` fails if the
  two diverge. If you ever change SQL, change both files byte-for-byte (after trim) and run `npm test`.
- `ensureDatabase(db)` in `src/worker/db/bootstrap.ts` caches per isolate, checks `sqlite_master`, runs
  idempotent DDL, and seeds `northstar-2026` only when that slug is absent. Every seed INSERT is
  `INSERT OR IGNORE`, so cold starts and existing events are safe.
- To apply migrations to an existing database manually: `npx wrangler d1 migrations apply shipjam --local`
  (dev) or `--remote` (production). For tests, Miniflare applies the schema itself.
- The seeded demo organizer (`organizer@northstar-demo.example` / `northstar-demo`, stored as PBKDF2) is a
  public demo credential, not a secret. Real events created in the UI get their own recovery token.

## 4. Optional integrations (choose only what the user asked for)

| Feature               | Config                                                                                                                     | Notes                                                                                                                                                                                                                      |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R2 image uploads      | `"r2_buckets": [{ "binding": "UPLOADS", "bucket_name": "shipjam-uploads" }]` + `wrangler r2 bucket create shipjam-uploads` | PNG/JPG/WebP only, sniffed by magic bytes, max 5 MB, served from `/api/uploads/...` with a sandbox CSP. Without the binding the route returns 503 `r2_not_bound` and the upload control stays hidden.                      |
| Resend invite email   | Secret `RESEND_API_KEY`, optional `RESEND_FROM` (default `ShipJam <onboarding@resend.dev>`)                                | `wrangler secret put RESEND_API_KEY` or `.dev.vars`. Invite creation still succeeds if delivery fails. The UI does not send email automatically — callers pass optional `sendToEmail` to `POST /api/events/:slug/invites`. |
| Discord phase webhook | Secret `DISCORD_WEBHOOK_URL`                                                                                               | Must be `https://discord.com/api/webhooks/<id>/<token>` (or `discordapp.com`); any other host is rejected by the SSRF guard. Fires non-blocking on phase changes.                                                          |

Never put secret values in `wrangler.jsonc`, source files, docs, or chat. `.dev.vars` is gitignored.

## 5. Verify

1. `npm.cmd run typecheck` and `npm.cmd test` — Miniflare tests exercise real local D1 (`system`, `lifecycle`,
   `parity`, `uploads`, `integrations`); `tests/worker/freecodeManifest.test.ts` must stay green.
2. `npm.cmd run build` then `npm.cmd run dry-run` — the bundle must still succeed with the new binding.
3. `npm.cmd run test:e2e` — note: E2E expects Demo Mode. With a D1 binding active in `wrangler.jsonc`
   the SPA switches to `HttpApiAdapter`, so run the E2E suite before attaching D1 (or temporarily comment
   the binding back out).
4. Local check: `npm.cmd run dev:worker`, open `http://127.0.0.1:8787/api/health` → `"mode":"d1"`, and
   `http://127.0.0.1:8787/` → Organizer Command Center **Phase & Settings → Runtime** shows `D1 Live`.

## Never

- Commit `.dev.vars`, `database_id`, API keys, or webhook URLs.
- Change `src/worker/db/schemaSql.ts` without `migrations/0001_init.sql` (or vice versa).
- Add optional keys to a required-secrets list, or gate Demo Mode on any binding.
- Weaken or delete tests to make a binding pass.
