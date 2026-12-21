import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SCHEMA_SQL, SCHEMA_STATEMENTS } from "../../src/worker/db/schemaSql";
import { createHarness, dbAll, dbFirst, type Harness } from "./harness";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");

const EXPECTED_TABLES = [
	"events",
	"tracks",
	"users",
	"sessions",
	"invites",
	"projects",
	"project_tracks",
	"comparisons",
	"rubric_scores",
	"ballots",
	"rating_snapshots",
	"rate_buckets",
	"audit_logs",
];

describe("schema sync", () => {
	it("schemaSql.ts is byte-for-byte in sync with migrations/0001_init.sql", () => {
		const migration = fs.readFileSync(path.join(repoRoot, "migrations/0001_init.sql"), "utf8");
		expect(SCHEMA_SQL.trim()).toBe(migration.trim());
		expect(SCHEMA_STATEMENTS.length).toBeGreaterThan(20);
	});

	it("declares every required table and is idempotent (IF NOT EXISTS everywhere)", () => {
		for (const table of EXPECTED_TABLES) {
			expect(SCHEMA_SQL).toMatch(new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\b`));
		}
		expect(SCHEMA_SQL).not.toMatch(/CREATE TABLE (?!IF NOT EXISTS)/);
		expect(SCHEMA_SQL).not.toMatch(/CREATE (UNIQUE )?INDEX (?!IF NOT EXISTS)/);
		// Every statement is a DDL statement (no DML smuggled in).
		for (const stmt of SCHEMA_STATEMENTS) {
			expect(stmt).toMatch(/^CREATE (TABLE|UNIQUE INDEX|INDEX) IF NOT EXISTS/i);
		}
	});
});

describe("unbound D1 (Demo Mode without a database)", () => {
	let h: Harness;
	beforeAll(async () => {
		h = await createHarness({ withD1: false });
	});
	afterAll(async () => {
		await h.dispose();
	});

	it("health + system status stay green and report demo mode", async () => {
		const client = h.client();
		const health = await client.json<{ ok: boolean; mode: string }>("GET", "/api/health");
		expect(health.status).toBe(200);
		expect(health.body.ok).toBe(true);
		expect(health.body.mode).toBe("demo");

		const status = await client.json<{
			ok: boolean;
			service: string;
			mode: string;
			integrations: { resend: boolean; discord: boolean; r2: boolean };
			timestamp: string;
		}>("GET", "/api/system/status");
		expect(status.status).toBe(200);
		expect(status.body).toMatchObject({
			ok: true,
			service: "shipjam",
			mode: "demo",
			integrations: { resend: false, discord: false, r2: false },
		});
		expect(Number.isNaN(Date.parse(status.body.timestamp))).toBe(false);
		expect(status.headers.get("x-content-type-options")).toBe("nosniff");
		expect(status.headers.get("cache-control")).toBe("no-store");
	});

	it("every /api/events* data route returns 503 d1_not_bound", async () => {
		const client = h.client();
		for (const [method, url] of [
			["GET", "/api/events"],
			["POST", "/api/events"],
			["GET", "/api/events/northstar-2026"],
			["GET", "/api/events/northstar-2026/rankings"],
			["POST", "/api/events/northstar-2026/ballots"],
		] as const) {
			const res = await client.json<{ error: string; code: string }>(
				method,
				url,
				method === "GET" ? undefined : {},
			);
			expect(res.status, `${method} ${url}`).toBe(503);
			expect(res.body).toEqual({ error: "D1 database is not attached", code: "d1_not_bound" });
		}
	});
});

describe("cold-start bootstrap + idempotent seed", () => {
	let h: Harness;
	beforeAll(async () => {
		h = await createHarness();
	});
	afterAll(async () => {
		await h.dispose();
	});

	it("auto-creates all 13 tables in an empty D1 database on first data request", async () => {
		const before = await dbAll<{ name: string }>(
			h.db,
			"SELECT name FROM sqlite_master WHERE type = 'table'",
		);
		expect(before.length).toBe(0);

		const client = h.client();
		const events = await client.json<Array<{ slug: string; isDemo: boolean; projectCount: number }>>(
			"GET",
			"/api/events",
		);
		expect(events.status).toBe(200);
		expect(events.body.some((e) => e.slug === "northstar-2026" && e.isDemo === true)).toBe(true);

		const tables = await dbAll<{ name: string }>(
			h.db,
			"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
		);
		const names = tables.map((t) => t.name);
		for (const expected of EXPECTED_TABLES) expect(names).toContain(expected);
	});

	it("seeds Northstar exactly once with deterministic counts; repeats are idempotent", async () => {
		const counts = async () => ({
			events: (await dbFirst<{ n: number }>(h.db, "SELECT COUNT(*) AS n FROM events"))?.n,
			projects: (await dbFirst<{ n: number }>(h.db, "SELECT COUNT(*) AS n FROM projects"))?.n,
			judges: (
				await dbFirst<{ n: number }>(h.db, "SELECT COUNT(*) AS n FROM users WHERE role = 'judge'")
			)?.n,
			comparisons: (await dbFirst<{ n: number }>(h.db, "SELECT COUNT(*) AS n FROM comparisons"))?.n,
			ballots: (await dbFirst<{ n: number }>(h.db, "SELECT COUNT(*) AS n FROM ballots"))?.n,
		});
		const first = await counts();
		expect(first.projects).toBe(16);
		expect(first.judges).toBe(6);
		expect(first.comparisons).toBe(185);
		expect(first.ballots).toBe(36);

		const client = h.client();
		for (let i = 0; i < 3; i++) {
			const res = await client.get("/api/events/northstar-2026");
			expect(res.status).toBe(200);
		}
		const bundle = await client.json<{
			event: { slug: string; isDemo: boolean; phase: string; resultsPublic: boolean };
			projects: Array<{ id: string }>;
			judges: Array<{ id: string; email?: string; coiTags?: string[] }>;
			stats: { comparisonCount: number };
			serverVersion: number;
		}>("GET", "/api/events/northstar-2026");
		expect(bundle.status).toBe(200);
		expect(bundle.body.event).toMatchObject({
			slug: "northstar-2026",
			isDemo: true,
			phase: "judging",
			resultsPublic: false,
		});
		expect(bundle.body.projects.length).toBe(16);
		expect(bundle.body.judges.length).toBe(6);
		expect(bundle.body.serverVersion).toBe(1);
		expect(await counts()).toEqual(first);
	});

	it("an existing database is NOT overwritten: edits survive later requests and a fresh isolate", async () => {
		const client = h.client();
		const events = await client.json<Array<{ slug: string }>>("GET", "/api/events");
		expect(events.status).toBe(200);
		const org = h.client("203.0.113.55");
		const login = await org.json<{ role: string }>("POST", "/api/events/northstar-2026/auth/login", {
			email: "organizer@northstar-demo.example",
			password: "northstar-demo",
		});
		expect(login.status).toBe(200);
		expect(login.body.role).toBe("organizer");
		const patch = await org.json<{ description: string; version: number }>(
			"PATCH",
			"/api/events/northstar-2026/settings",
			{ description: "Persisted edit" },
		);
		expect(patch.status).toBe(200);

		// A brand-new Miniflare instance with the SAME D1 id would be a separate
		// database in-memory, so simulate a fresh isolate by directly re-running the
		// bootstrap against the same database and verifying nothing changed.
		const { ensureDatabase } = await import("../../src/worker/db/bootstrap");
		await ensureDatabase(h.db);
		const row = await dbFirst<{ description: string; version: number }>(
			h.db,
			"SELECT description, version FROM events WHERE slug = 'northstar-2026'",
		);
		expect(row?.description).toBe("Persisted edit");
		expect(row?.version).toBe(patch.body.version);
		expect(
			(
				await dbFirst<{ n: number }>(
					h.db,
					"SELECT COUNT(*) AS n FROM projects WHERE event_id = 'northstar-2026'",
				)
			)?.n,
		).toBe(16);
	});
});
