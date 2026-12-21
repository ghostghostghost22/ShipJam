import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { EventDetail, SessionInfo } from "../../src/core/api";
import { computeBradleyTerryRatings } from "../../src/core/bradleyTerry";
import { createNorthstar2026Seed } from "../../src/seed/northstar2026";
import {
	hashPassword,
	hashPasswordWithSalt,
	PBKDF2_ITERATIONS,
	randomToken,
	sha256Hex,
	verifyPassword,
} from "../../src/worker/auth/crypto";
import { createHarness, dbAll, dbFirst, type Harness } from "./harness";

interface PerfReport {
	pbkdf2Iterations: number;
	unitHashMs: number[];
	workerHashMs: number[];
	workerVerifyOkMs: number[];
	workerVerifyFailMs: number[];
	bt16NodeMs: number[];
	bt16WorkerMissComputeMs: number[];
	bt16WorkerMissWallMs: number[];
	bt16WorkerHitWallMs: number[];
	bt16WorkerHitComputeHeader: string[];
	bt16Entries: number;
	bt16Comparisons: number;
}

const perf: PerfReport = {
	pbkdf2Iterations: PBKDF2_ITERATIONS,
	unitHashMs: [],
	workerHashMs: [],
	workerVerifyOkMs: [],
	workerVerifyFailMs: [],
	bt16NodeMs: [],
	bt16WorkerMissComputeMs: [],
	bt16WorkerMissWallMs: [],
	bt16WorkerHitWallMs: [],
	bt16WorkerHitComputeHeader: [],
	bt16Entries: 0,
	bt16Comparisons: 0,
};

function median(values: number[]): number {
	const sorted = [...values].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	if (sorted.length === 0) return 0;
	if (sorted.length % 2 === 1) return sorted[mid] as number;
	return ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

function round(n: number): number {
	return Math.round(n * 100) / 100;
}

describe("PBKDF2 round-trip and performance (unit)", () => {
	it("hash format, random salt, verify round-trip, tamper and malformed rejection", async () => {
		const hash1 = await hashPassword("correct horse battery staple");
		const hash2 = await hashPassword("correct horse battery staple");
		expect(hash1).toMatch(/^pbkdf2_sha256\$100000\$[A-Za-z0-9+/]+=*\$[A-Za-z0-9+/]+=*$/);
		const parts = hash1.split("$");
		expect(parts).toHaveLength(4);
		expect(parts[0]).toBe("pbkdf2_sha256");
		expect(Number(parts[1])).toBe(100_000);
		// 16-byte salt -> 24 base64 chars; 32-byte derived key -> 44 base64 chars.
		expect(parts[2]).toHaveLength(24);
		expect(parts[3]).toHaveLength(44);
		// Random salt: same password hashes differently every time.
		expect(hash1).not.toBe(hash2);
		expect(parts[2]).not.toBe(hash2.split("$")[2]);

		expect(await verifyPassword("correct horse battery staple", hash1)).toBe(true);
		expect(await verifyPassword("correct horse battery staple", hash2)).toBe(true);
		expect(await verifyPassword("Correct horse battery staple", hash1)).toBe(false);
		expect(await verifyPassword("", hash1)).toBe(false);
		expect(await verifyPassword("correct horse battery staple ", hash1)).toBe(false);

		// Tampered hash / salt bytes fail.
		const derived = parts[3] as string;
		const tampered = `${parts[0]}$${parts[1]}$${parts[2]}$${(derived[0] === "A" ? "B" : "A") + derived.slice(1)}`;
		expect(await verifyPassword("correct horse battery staple", tampered)).toBe(false);
		const salt = parts[2] as string;
		const tamperedSalt = `${parts[0]}$${parts[1]}$${(salt[0] === "A" ? "B" : "A") + salt.slice(1)}$${derived}`;
		expect(await verifyPassword("correct horse battery staple", tamperedSalt)).toBe(false);

		// Malformed stored values are rejected without throwing.
		for (const bad of [
			"",
			"plaintext",
			"pbkdf2_sha256$100000$onlythree",
			"pbkdf2_sha256$100000$aaaa$bbbb$cccc",
			"bcrypt$100000$aaaaaaaaaaaaaaaaaaaaaa$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa=",
			"pbkdf2_sha256$notanumber$aaaaaaaaaaaaaaaaaaaaaa$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa=",
			"pbkdf2_sha256$1000$aaaaaaaaaaaaaaaaaaaaaa$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa=",
			"pbkdf2_sha256$999999999$aaaaaaaaaaaaaaaaaaaaaa$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa=",
			"pbkdf2_sha256$100000$!!!notbase64!!!$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa=",
			"pbkdf2_sha256$100000$YQ==$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa=",
			"pbkdf2_sha256$100000$aaaaaaaaaaaaaaaaaaaaaa$!!!",
			`pbkdf2_sha256$100000$${salt}$${derived.slice(0, 40)}`,
		]) {
			expect(await verifyPassword("anything", bad), bad).toBe(false);
		}

		// Explicit-salt helper is deterministic and enforces a 16-byte salt.
		const fixedSalt = new Uint8Array(16).fill(7);
		const a = await hashPasswordWithSalt("pw", fixedSalt);
		const b = await hashPasswordWithSalt("pw", fixedSalt);
		expect(a).toBe(b);
		expect(await verifyPassword("pw", a)).toBe(true);
		await expect(hashPasswordWithSalt("pw", new Uint8Array(8))).rejects.toThrow(/16 bytes/);
	});

	it("tokens are 32-byte CSPRNG base64url; SHA-256 matches known vectors", async () => {
		expect(randomToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(randomToken(24)).toMatch(/^[A-Za-z0-9_-]{32}$/);
		const tokens = new Set(Array.from({ length: 200 }, () => randomToken()));
		expect(tokens.size).toBe(200);

		expect(await sha256Hex("")).toBe(
			"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
		);
		expect(await sha256Hex("abc")).toBe(
			"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
		);
		expect(await sha256Hex("shipjam")).toMatch(/^[0-9a-f]{64}$/);
	});

	it("records unit PBKDF2 hash timing (100k iterations)", async () => {
		for (let i = 0; i < 5; i++) {
			const t0 = performance.now();
			await hashPassword(`bench-unit-${i}`);
			perf.unitHashMs.push(round(performance.now() - t0));
		}
		expect(perf.unitHashMs.every((n) => n > 0)).toBe(true);
	}, 30_000);
});

describe("Workers runtime: PBKDF2 + 16-project Bradley-Terry timings", () => {
	let h: Harness;
	let eventId = "";
	const slug = "perf-event";
	const email = "perf-org@perf.example";
	const password = "perf-organizer-passphrase";

	beforeAll(async () => {
		h = await createHarness();
	});
	afterAll(async () => {
		// Persist a small machine-readable perf report next to the tests' temp dir.
		try {
			const dir = path.join(os.tmpdir(), "shipjam-perf");
			fs.mkdirSync(dir, { recursive: true });
			fs.writeFileSync(
				path.join(dir, "report.json"),
				JSON.stringify(
					{
						...perf,
						summary: {
							unitHashMedianMs: round(median(perf.unitHashMs)),
							workerHashMedianMs: round(median(perf.workerHashMs)),
							workerVerifyOkMedianMs: round(median(perf.workerVerifyOkMs)),
							workerVerifyFailMedianMs: round(median(perf.workerVerifyFailMs)),
							bt16NodeMedianMs: round(median(perf.bt16NodeMs)),
							bt16WorkerMissComputeMedianMs: round(median(perf.bt16WorkerMissComputeMs)),
							bt16WorkerMissWallMedianMs: round(median(perf.bt16WorkerMissWallMs)),
							bt16WorkerHitWallMedianMs: round(median(perf.bt16WorkerHitWallMs)),
						},
					},
					null,
					2,
				),
			);
		} catch {
			/* report persistence is best-effort */
		}
		console.info(`[shipjam-perf] ${JSON.stringify(perf)}`);
		await h.dispose();
	});

	it("workerd hashes with PBKDF2-SHA256 100k and verifies via login (round-trip, wrong password, timing)", async () => {
		const creator = h.client("192.0.2.150");
		const t0 = performance.now();
		const created = await creator.json<EventDetail>("POST", "/api/events", {
			slug,
			name: "Perf Event",
			organizerName: "Perf Organizer",
			organizerEmail: email,
			organizerPassword: password,
		});
		perf.workerHashMs.push(round(performance.now() - t0));
		expect(created.status).toBe(201);

		const ev = await dbFirst<{ id: string }>(h.db, "SELECT id FROM events WHERE slug = ?", slug);
		eventId = ev?.id ?? "";
		const user = await dbFirst<{ password_hash: string }>(
			h.db,
			"SELECT password_hash FROM users WHERE event_id = ? AND role = 'organizer'",
			eventId,
		);
		expect(user?.password_hash).toMatch(
			/^pbkdf2_sha256\$100000\$[A-Za-z0-9+/=]{24}\$[A-Za-z0-9+/=]{44}$/,
		);
		expect(user?.password_hash).not.toContain(password);
		// Fixed-salt determinism marker: salt must not be all-zero/constant across events.
		const second = await h.client("192.0.2.151").json("POST", "/api/events", {
			slug: "perf-event-2",
			name: "Perf Event 2",
			organizerPassword: password,
			organizerEmail: "other@perf.example",
		});
		expect(second.status).toBe(201);
		const otherUser = await dbFirst<{ password_hash: string }>(
			h.db,
			"SELECT password_hash FROM users WHERE event_id = (SELECT id FROM events WHERE slug = 'perf-event-2') AND role = 'organizer'",
		);
		expect(otherUser?.password_hash.split("$")[2]).not.toBe(user?.password_hash.split("$")[2]);

		// Correct password: verified through the real login route (PBKDF2 verify in workerd).
		for (let i = 0; i < 6; i++) {
			const client = h.client(`192.0.2.${160 + i}`);
			const t1 = performance.now();
			const login = await client.json<SessionInfo>("POST", `/api/events/${slug}/auth/login`, {
				email,
				password,
			});
			const ms = performance.now() - t1;
			expect(login.status).toBe(200);
			expect(login.body.role).toBe("organizer");
			if (i > 0) perf.workerVerifyOkMs.push(round(ms)); // first call also warms the isolate/db
		}

		// Wrong password: same PBKDF2 work, rejected with 401.
		for (let i = 0; i < 3; i++) {
			const client = h.client(`192.0.2.${170 + i}`);
			const t1 = performance.now();
			const login = await client.json("POST", `/api/events/${slug}/auth/login`, {
				email,
				password: `${password}-wrong`,
			});
			perf.workerVerifyFailMs.push(round(performance.now() - t1));
			expect(login.status).toBe(401);
		}

		// Unknown email skips PBKDF2 but returns the same 401 shape (no user enumeration).
		const unknown = await h
			.client("192.0.2.175")
			.json("POST", `/api/events/${slug}/auth/login`, { email: "nobody@perf.example", password });
		expect(unknown.status).toBe(401);
		expect(unknown.body).toEqual({ error: "Invalid email or password", code: "unauthorized" });
	}, 60_000);

	it("16-project Bradley-Terry: in-process baseline and Worker rankings MISS vs HIT timings", async () => {
		// In-process (Node) baseline on the exact northstar seed (16 projects, 185 comparisons).
		const seed = createNorthstar2026Seed();
		expect(seed.projects).toHaveLength(16);
		expect(seed.comparisons).toHaveLength(185);
		for (let i = 0; i < 15; i++) {
			const t0 = performance.now();
			const result = computeBradleyTerryRatings({
				projects: seed.projects,
				comparisons: seed.comparisons,
			});
			const ms = performance.now() - t0;
			expect(result.entries).toHaveLength(16);
			perf.bt16NodeMs.push(round(ms));
		}
		perf.bt16Comparisons = seed.comparisons.length;

		// Same 16-project dataset served through the Worker from D1 (bootstrap-seeded northstar-2026).
		const demo = h.client("192.0.2.180");
		const role = await demo.json<SessionInfo>("POST", "/api/events/northstar-2026/demo/role", {
			role: "organizer",
		});
		expect(role.status).toBe(200);
		const evRow = await dbFirst<{ id: string; version: number }>(
			h.db,
			"SELECT id, version FROM events WHERE slug = 'northstar-2026'",
		);
		const projectCount = await dbAll<{ id: string }>(
			h.db,
			"SELECT id FROM projects WHERE event_id = ?",
			evRow?.id,
		);
		expect(projectCount).toHaveLength(16);

		// Make sure the snapshot is cold for the MISS measurement, then measure.
		await h.db.prepare("DELETE FROM rating_snapshots WHERE event_id = ?").bind(evRow?.id).run();
		const t0 = performance.now();
		const miss = await demo.json<{ entries: unknown[] }>(
			"GET",
			"/api/events/northstar-2026/rankings",
		);
		const missWall = performance.now() - t0;
		expect(miss.status).toBe(200);
		expect(miss.body.entries).toHaveLength(16);
		expect(miss.headers.get("x-shipjam-cache")).toBe("MISS");
		perf.bt16WorkerMissComputeMs.push(round(Number(miss.headers.get("x-shipjam-compute-ms"))));
		perf.bt16WorkerMissWallMs.push(round(missWall));
		perf.bt16Entries = miss.body.entries.length;

		// Warm HITs.
		for (let i = 0; i < 5; i++) {
			const t1 = performance.now();
			const hit = await demo.json<{ entries: unknown[] }>(
				"GET",
				"/api/events/northstar-2026/rankings",
			);
			perf.bt16WorkerHitWallMs.push(round(performance.now() - t1));
			expect(hit.status).toBe(200);
			expect(hit.headers.get("x-shipjam-cache")).toBe("HIT");
			perf.bt16WorkerHitComputeHeader.push(hit.headers.get("x-shipjam-compute-ms") ?? "");
		}
		expect(perf.bt16WorkerHitComputeHeader.every((v) => v === "0.00")).toBe(true);

		// Snapshot row was written for the full event version.
		const snap = await dbFirst<{ event_version: number }>(
			h.db,
			"SELECT event_version FROM rating_snapshots WHERE event_id = ? AND track_key = '__all__'",
			evRow?.id,
		);
		expect(snap?.event_version).toBe(evRow?.version);
	}, 60_000);
});
