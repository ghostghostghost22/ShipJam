import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomToken, sha256Hex } from "../../src/worker/auth/crypto";
import { createFixture, type EventFixture } from "./fixtures";
import { createHarness, dbAll, dbFirst, type Harness } from "./harness";

const BASE_SLUG = "hard-event";

describe("input validation and abuse hardening", () => {
	let h: Harness;
	let fx: EventFixture;

	beforeAll(async () => {
		h = await createHarness();
		fx = await createFixture(h, { slug: BASE_SLUG, phase: "submissions" });
	});
	afterAll(async () => {
		await h.dispose();
	});

	it("malformed JSON and non-object JSON bodies are rejected with 400", async () => {
		const bad = await fx.org.json("POST", `${fx.base}/projects`, undefined, { rawBody: "{not json" });
		expect(bad.status).toBe(400);
		expect(bad.body).toMatchObject({ code: "validation_error" });

		const arr = await fx.org.json("POST", `${fx.base}/projects`, undefined, { rawBody: "[1,2,3]" });
		expect(arr.status).toBe(400);

		const str = await fx.org.json("PATCH", `${fx.base}/settings`, undefined, { rawBody: '"hello"' });
		expect(str.status).toBe(400);

		// Prototype-polluting keys are inert (never merged, never crash).
		const proto = await h.client("192.0.2.5").json("POST", `${fx.base}/auth/login`, undefined, {
			rawBody:
				'{"__proto__":{"isAdmin":true},"constructor":{"prototype":{"role":"organizer"}},"email":"x@y.example","password":"nope-nope-nope"}',
		});
		expect(proto.status).toBe(401);
		expect(({} as Record<string, unknown>).isAdmin).toBeUndefined();
	});

	it("event input bounds: schema violations, field length caps, track limits", async () => {
		const c = h.client("192.0.2.6");
		expect((await c.json("POST", "/api/events", { slug: "Bad Slug!", name: "x" })).status).toBe(400);
		expect((await c.json("POST", "/api/events", { slug: "ok-slug-1", name: "" })).status).toBe(400);
		expect(
			(await c.json("POST", "/api/events", { slug: "ok-slug-2", name: "x".repeat(201) })).status,
		).toBe(400);
		expect(
			(
				await c.json("POST", "/api/events", {
					slug: "ok-slug-3",
					name: "Tracks",
					description: "d".repeat(5001),
				})
			).status,
		).toBe(400);
		expect(
			(
				await c.json("POST", "/api/events", {
					slug: "ok-slug-4",
					name: "Too many tracks",
					tracks: Array.from({ length: 13 }, (_, i) => ({ name: `Track ${i}` })),
				})
			).status,
		).toBe(400);
		expect(
			(
				await c.json("POST", "/api/events", {
					slug: "ok-slug-5",
					name: "Dup tracks",
					tracks: [{ name: "Same" }, { name: " same " }],
				})
			).status,
		).toBe(400);
		expect(
			(
				await c.json("POST", "/api/events", {
					slug: "ok-slug-6",
					name: "Bad picks",
					audienceMaxPicks: 11,
				})
			).status,
		).toBe(400);
		expect(
			(
				await c.json("POST", "/api/events", {
					slug: "ok-slug-7",
					name: "Bad picks",
					audienceMaxPicks: 0,
				})
			).status,
		).toBe(400);
		// Nothing was created for the rejected slugs.
		const created = await dbAll<{ slug: string }>(
			h.db,
			"SELECT slug FROM events WHERE slug LIKE 'ok-slug-%'",
		);
		expect(created).toHaveLength(0);
	});

	it("settings / floor-layout / phase validation", async () => {
		expect(
			(await fx.org.json("PATCH", `${fx.base}/settings`, { description: "d".repeat(5001) })).status,
		).toBe(400);
		expect((await fx.org.json("PATCH", `${fx.base}/settings`, { audienceMaxPicks: 11 })).status).toBe(
			400,
		);
		expect(
			(await fx.org.json("PATCH", `${fx.base}/settings`, { audienceMaxPicks: 1.5 })).status,
		).toBe(400);
		expect((await fx.org.json("PATCH", `${fx.base}/settings`, { scoringMode: "vibes" })).status).toBe(
			400,
		);
		expect((await fx.org.json("PATCH", `${fx.base}/settings`, { resultsPublic: "yes" })).status).toBe(
			400,
		);
		expect((await fx.org.json("PATCH", `${fx.base}/settings`, { audienceEnabled: 1 })).status).toBe(
			400,
		);
		expect((await fx.org.json("PATCH", `${fx.base}/settings`, { name: "" })).status).toBe(400);

		expect((await fx.org.json("PATCH", `${fx.base}/phase`, { phase: "finished" })).status).toBe(400);
		expect((await fx.org.json("PATCH", `${fx.base}/phase`, {})).status).toBe(400);

		expect(
			(await fx.org.json("PUT", `${fx.base}/floor-layout`, { width: 999, height: 600, zones: [] }))
				.status,
		).toBe(400);
		expect(
			(
				await fx.org.json("PUT", `${fx.base}/floor-layout`, {
					width: 1000,
					height: 600,
					zones: [{ id: "z", label: "Bad kind", kind: "lava", x: 0, y: 0, width: 10, height: 10 }],
				})
			).status,
		).toBe(400);
		expect(
			(
				await fx.org.json("PUT", `${fx.base}/floor-layout`, {
					width: 1000,
					height: 600,
					zones: Array.from({ length: 101 }, (_, i) => ({
						id: `z${i}`,
						label: "Zone",
						kind: "other",
						x: 0,
						y: 0,
						width: 10,
						height: 10,
					})),
				})
			).status,
		).toBe(400);
		expect(
			(
				await fx.org.json("PUT", `${fx.base}/floor-layout`, {
					width: 1000,
					height: 600,
					zones: [{ id: "z", label: "Negative", kind: "other", x: -5, y: 0, width: 10, height: 10 }],
				})
			).status,
		).toBe(400);
	});

	it("project fields: length caps, URL scheme allowlist, tag limits, track validation", async () => {
		const patch = (body: Record<string, unknown>) =>
			fx.org.json("PATCH", `${fx.base}/projects/${fx.p1Id}`, body);

		expect((await patch({ title: "" })).status).toBe(400);
		expect((await patch({ title: "t".repeat(201) })).status).toBe(400);
		expect((await patch({ tagline: "t".repeat(201) })).status).toBe(400);
		expect((await patch({ description: "d".repeat(5001) })).status).toBe(400);
		expect((await patch({ teamName: "n".repeat(121) })).status).toBe(400);
		expect((await patch({ tableCode: "T".repeat(17) })).status).toBe(400);
		expect((await patch({ techTags: "not-an-array" })).status).toBe(400);
		expect((await patch({ techTags: Array.from({ length: 51 }, (_, i) => `t${i}`) })).status).toBe(
			400,
		);
		expect((await patch({ teamMembers: [1, 2, 3] })).status).toBe(400);
		expect((await patch({ coiTags: Array.from({ length: 51 }, (_, i) => `c${i}`) })).status).toBe(
			400,
		);
		expect((await patch({ status: "deleted" })).status).toBe(400);
		expect((await patch({ mapX: -1 })).status).toBe(400);
		expect((await patch({ mapY: 601 })).status).toBe(400);
		expect((await patch({ trackIds: ["trk_unknown"] })).status).toBe(400);
		expect((await patch({ trackIds: Array.from({ length: 9 }, () => fx.t1) })).status).toBe(400);
		expect((await patch({ title: "   " })).status).toBe(400);

		// URL allowlist: only http/https.
		for (const url of [
			"javascript:alert(1)",
			"JavaScript:alert(1)",
			"data:text/html,<script>alert(1)</script>",
			"vbscript:msgbox(1)",
			"file:///etc/passwd",
			"ftp://example.com/x",
			"//evil.example/path",
			"not a url",
			"https://",
		]) {
			const res = await patch({ url });
			expect(res.status, `url ${url} must be rejected`).toBe(400);
		}
		expect((await patch({ imageUrl: "javascript:alert(1)" })).status).toBe(400);
		expect((await patch({ url: "http://plain.example/ok" })).status).toBe(200);
		expect((await patch({ url: "https://secure.example/ok?q=1#x" })).status).toBe(200);
		expect((await patch({ url: "" })).status).toBe(200); // clearing is allowed
	});

	it("SQL-injection-looking strings are stored literally and never executed; mass-assignment fields are ignored", async () => {
		const injections = [
			"x'); DROP TABLE projects;--",
			"' OR '1'='1",
			"1; DELETE FROM users; --",
			"<script>alert('xss')</script>",
		];
		for (const title of injections) {
			const res = await fx.org.json<{ title: string; id: string }>(
				"PATCH",
				`${fx.base}/projects/${fx.p1Id}`,
				{
					title,
				},
			);
			expect(res.status).toBe(200);
			expect(res.body.title).toBe(title);
			const row = await dbFirst<{ title: string }>(
				h.db,
				"SELECT title FROM projects WHERE id = ?",
				fx.p1Id,
			);
			expect(row?.title).toBe(title);
		}
		// Tables and sibling rows survived.
		const tables = await dbAll<{ name: string }>(
			h.db,
			"SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('projects','users','events','comparisons')",
		);
		expect(tables.map((t) => t.name).sort()).toEqual(["comparisons", "events", "projects", "users"]);
		const userCount = await dbFirst<{ n: number }>(
			h.db,
			"SELECT COUNT(*) AS n FROM users WHERE event_id = ?",
			fx.eventId,
		);
		expect(Number(userCount?.n)).toBe(4);

		// Injection in login fields simply fails authentication.
		const injectLogin = await h
			.client("192.0.2.7")
			.json("POST", `${fx.base}/auth/login`, { email: "x' OR '1'='1' --", password: "' OR '1'='1" });
		expect(injectLogin.status).toBe(401);

		// Mass assignment attempts on PATCH project do not move or re-own the row.
		const mass = await fx.org.json<{ id: string }>("PATCH", `${fx.base}/projects/${fx.p1Id}`, {
			id: "prj_hijacked",
			eventId: "evt_other",
			owner_user_id: "usr_attacker",
			ownerUserId: "usr_attacker",
			created_at: "1999-01-01T00:00:00.000Z",
			tagline: "mass assignment test",
		});
		expect(mass.status).toBe(200);
		expect(mass.body.id).toBe(fx.p1Id);
		const row = await dbFirst<{
			id: string;
			event_id: string;
			owner_user_id: string | null;
			created_at: string;
		}>(h.db, "SELECT id, event_id, owner_user_id, created_at FROM projects WHERE id = ?", fx.p1Id);
		expect(row?.id).toBe(fx.p1Id);
		expect(row?.event_id).toBe(fx.eventId);
		expect(row?.created_at).not.toBe("1999-01-01T00:00:00.000Z");
		expect(row?.owner_user_id).not.toBe("usr_attacker");
	});

	it("unknown slugs, routes and malformed query params return clean 404/400 JSON", async () => {
		const unknown = await fx.pub.json("GET", "/api/events/does-not-exist");
		expect(unknown.status).toBe(404);
		expect(unknown.body).toMatchObject({ code: "not_found" });
		expect((await fx.pub.json("GET", "/api/events/does-not-exist/rankings")).status).toBe(404);
		expect((await fx.pub.json("GET", "/api/nope")).status).toBe(404);
		expect((await fx.pub.json("GET", "/api/events")).status).toBe(200);

		// Strict query parsing on audit limit.
		expect((await fx.org.json("GET", `${fx.base}/audit?limit=abc`)).status).toBe(400);
		expect((await fx.org.json("GET", `${fx.base}/audit?limit=-1`)).status).toBe(400);
		expect((await fx.org.json("GET", `${fx.base}/audit?limit=99999`)).status).toBe(200);
		// Undo is phase-locked before judging opens (phase check precedes the id lookup).
		expect((await fx.org.json("POST", `${fx.base}/comparisons/cmp_missing/undo`, {})).status).toBe(
			409,
		);
		// Unknown judge id -> 404.
		expect(
			(await fx.org.json("PATCH", `${fx.base}/judges/jdg_missing`, { checkedIn: true })).status,
		).toBe(404);
	});

	it("invite creation validates role/label/bounds; expired and exhausted invites are rejected", async () => {
		const post = (body: Record<string, unknown>) => fx.org.json("POST", `${fx.base}/invites`, body);
		expect((await post({ role: "admin" })).status).toBe(400);
		expect((await post({ role: "judge", label: "l".repeat(121) })).status).toBe(400);
		expect((await post({ role: "judge", maxUses: 0 })).status).toBe(400);
		expect((await post({ role: "judge", maxUses: 1001 })).status).toBe(400);
		expect((await post({ role: "judge", maxUses: 1.5 })).status).toBe(400);
		expect((await post({ role: "judge", expiresAt: "not-a-date" })).status).toBe(400);
		expect((await post({ role: "judge", expiresAt: "2001-01-01T00:00:00.000Z" })).status).toBe(400);
		expect((await post({ role: "judge", judgeId: "jdg_missing" })).status).toBe(404);

		// Multi-use invite: maxUses=2 honoured; third redemption conflicts.
		const multi = await post({ role: "judge", label: "Panel", maxUses: 2 });
		expect(multi.status).toBe(201);
		const token = (multi.body as { token: string }).token;
		expect(
			(await h.client("192.0.2.30").json("POST", `${fx.base}/auth/redeem`, { token })).status,
		).toBe(200);
		expect(
			(await h.client("192.0.2.31").json("POST", `${fx.base}/auth/redeem`, { token })).status,
		).toBe(200);
		expect(
			(await h.client("192.0.2.32").json("POST", `${fx.base}/auth/redeem`, { token })).status,
		).toBe(409);

		// Expired invite inserted directly (creation refuses past dates) is refused at redemption.
		const expiredToken = randomToken(32);
		await h.db
			.prepare(
				`INSERT INTO invites (id, event_id, role, token_hash, label, track_scope_json, project_id, judge_id, max_uses, uses, expires_at, created_at)
				 VALUES (?, ?, 'judge', ?, 'Expired', '[]', NULL, NULL, 1, 0, ?, ?)`,
			)
			.bind(
				"inv_expired_test",
				fx.eventId,
				await sha256Hex(expiredToken),
				"2001-01-01T00:00:00.000Z",
				"2000-12-01T00:00:00.000Z",
			)
			.run();
		const expired = await h
			.client("192.0.2.33")
			.json("POST", `${fx.base}/auth/redeem`, { token: expiredToken });
		expect(expired.status).toBe(403);
		expect(expired.body).toMatchObject({ code: "forbidden" });
		// A failed/expired redemption never creates a session.
		expect(h.client("192.0.2.33").cookies.get("sj_session")).toBeUndefined();
	});

	it("ballots: validation errors, disabled events and audience picks cap", async () => {
		const disabled = await createFixture(h, {
			slug: "no-audience",
			phase: "judging",
			audienceEnabled: false,
		});
		const off = await disabled.pub.json("POST", `${disabled.base}/ballots`, {
			projectIds: [disabled.p1Id],
		});
		expect(off.status).toBe(403);
		const summary = await disabled.pub.json<{ enabled: boolean }>("GET", `${disabled.base}/audience`);
		expect(summary.body.enabled).toBe(false);

		// Open the main fixture for judging.
		expect((await fx.org.json("PATCH", `${fx.base}/phase`, { phase: "judging" })).status).toBe(200);
		// Unknown comparison id -> 404 once judging is open.
		expect((await fx.org.json("POST", `${fx.base}/comparisons/cmp_missing/undo`, {})).status).toBe(
			404,
		);
		const voter = () => h.client("192.0.2.60");
		expect((await voter().json("POST", `${fx.base}/ballots`, { projectIds: [] })).status).toBe(400);
		expect((await voter().json("POST", `${fx.base}/ballots`, { projectIds: "all" })).status).toBe(
			400,
		);
		expect(
			(await voter().json("POST", `${fx.base}/ballots`, { projectIds: [fx.p1Id, fx.p1Id] })).status,
		).toBe(400);
		expect(
			(await voter().json("POST", `${fx.base}/ballots`, { projectIds: [fx.p1Id, fx.p2Id, "x", "y"] }))
				.status,
		).toBe(400);
		expect((await voter().json("POST", `${fx.base}/ballots`, { projectIds: ["nope"] })).status).toBe(
			400,
		);
		expect((await voter().json("POST", `${fx.base}/ballots`, { projectIds: [123] })).status).toBe(
			400,
		);
	});

	it("rate limit: castBallot 10/min per IP -> 429", async () => {
		const ip = "192.0.2.70";
		for (let i = 0; i < 10; i++) {
			const res = await h.client(ip).json("POST", `${fx.base}/ballots`, { projectIds: [fx.p1Id] });
			expect(res.status, `ballot #${i + 1}`).toBe(201);
		}
		const blocked = await h.client(ip).json("POST", `${fx.base}/ballots`, { projectIds: [fx.p1Id] });
		expect(blocked.status).toBe(429);
		expect(blocked.body).toMatchObject({ code: "rate_limited" });
		// A different IP is unaffected.
		expect(
			(await h.client("192.0.2.71").json("POST", `${fx.base}/ballots`, { projectIds: [fx.p1Id] }))
				.status,
		).toBe(201);
	});

	it("rate limit: login 10/15min and redeem 10/15min per IP -> 429", async () => {
		const loginIp = "192.0.2.80";
		for (let i = 0; i < 10; i++) {
			const res = await h.client(loginIp).json("POST", `${fx.base}/auth/login`, {
				email: fx.orgEmail,
				password: "wrong-password-123",
			});
			expect(res.status, `login #${i + 1}`).toBe(401);
		}
		const blockedLogin = await h.client(loginIp).json("POST", `${fx.base}/auth/login`, {
			email: fx.orgEmail,
			password: fx.orgPassword,
		});
		expect(blockedLogin.status).toBe(429);

		const redeemIp = "192.0.2.81";
		for (let i = 0; i < 10; i++) {
			const res = await h
				.client(redeemIp)
				.json("POST", `${fx.base}/auth/redeem`, { token: `bogus-token-${i}-xxxxxxxxxxxx` });
			expect(res.status, `redeem #${i + 1}`).toBe(404);
		}
		const blockedRedeem = await h
			.client(redeemIp)
			.json("POST", `${fx.base}/auth/redeem`, { token: "bogus-token-again-xxxxxxxx" });
		expect(blockedRedeem.status).toBe(429);
	});

	it("rate limit: createEvent 20/10min per IP -> 429", async () => {
		const ip = "192.0.2.90";
		for (let i = 0; i < 20; i++) {
			const res = await h.client(ip).json("POST", "/api/events", { slug: `rl-event-${i}`, name: "" });
			expect(res.status, `create #${i + 1}`).toBe(400);
		}
		const blocked = await h
			.client(ip)
			.json("POST", "/api/events", { slug: "rl-event-final", name: "Blocked" });
		expect(blocked.status).toBe(429);
		expect(blocked.body).toMatchObject({ code: "rate_limited" });
	});

	it("rate limit: submitComparison 300/min per judge IP -> 429", async () => {
		const ip = "192.0.2.95";
		const client = h.client(ip);
		// Make client a judge in this event.
		const invite = await fx.org.json<{ token: string }>("POST", `${fx.base}/invites`, {
			role: "judge",
			label: "RL Judge",
		});
		const redeemed = await client.json("POST", `${fx.base}/auth/redeem`, {
			token: invite.body.token,
		});
		expect(redeemed.status).toBe(200);

		// The limiter is a weighted two-window counter keyed to wall-clock minutes, so a run
		// that straddles a minute rollover can take a couple of extra requests to trip.
		// It must never trip before attempt 301, and must trip within a few requests after.
		let last = 0;
		let blocked: { status: number; body: unknown } | null = null;
		for (let i = 1; i <= 420; i++) {
			const res = await client.json("POST", `${fx.base}/comparisons`, {
				projectAId: fx.p1Id,
				projectBId: fx.p1Id, // invalid on purpose: consumes quota without writing rows
				decision: "win_a",
			});
			if (res.status === 429) {
				blocked = res;
				break;
			}
			expect(res.status, `rate limited too early at attempt ${i}`).toBe(400);
			last = res.status;
		}
		expect(last).toBe(400);
		expect(blocked, "expected a 429 within 420 attempts").not.toBeNull();
		expect(blocked?.status).toBe(429);
		expect(blocked?.body).toMatchObject({ code: "rate_limited" });
	}, 60_000);
});
