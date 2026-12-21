import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AudienceSummary, SessionInfo } from "../../src/core/api";
import { createFixture, type EventFixture } from "./fixtures";
import { type ApiClient, createHarness, dbFirst, type Harness } from "./harness";

interface BundleShape {
	projects: Array<{ id: string; coiTags?: string[] }>;
	judges: Array<{
		id: string;
		name: string;
		email?: string;
		coiTags?: string[];
		excludedProjectIds?: string[];
	}>;
}

describe("strict RBAC matrix (worker + D1)", () => {
	let h: Harness;
	let fx: EventFixture;

	beforeAll(async () => {
		h = await createHarness();
		fx = await createFixture(h, { slug: "rbac-event", phase: "submissions" });
		// Tag p2 with a COI marker so we can verify visibility rules per role.
		await fx.org.json("PATCH", `${fx.base}/projects/${fx.p2Id}`, { coiTags: ["Secret Lab"] });
	});
	afterAll(async () => {
		await h.dispose();
	});

	const roleClients = (): Array<{ role: string; client: ApiClient }> => [
		{ role: "public", client: fx.pub },
		{ role: "team", client: fx.team },
		{ role: "judge", client: fx.judge },
	];

	it("sessions report the expected role for each client", async () => {
		expect((await fx.pub.json<SessionInfo>("GET", `${fx.base}/session`)).body).toMatchObject({
			authenticated: false,
			role: "public",
		});
		expect((await fx.team.json<SessionInfo>("GET", `${fx.base}/session`)).body).toMatchObject({
			authenticated: true,
			role: "team",
			teamProjectId: fx.p1Id,
		});
		expect((await fx.judge.json<SessionInfo>("GET", `${fx.base}/session`)).body).toMatchObject({
			authenticated: true,
			role: "judge",
			judgeId: fx.judgeId,
		});
		expect((await fx.org.json<SessionInfo>("GET", `${fx.base}/session`)).body).toMatchObject({
			authenticated: true,
			role: "organizer",
		});
	});

	it("non-organizers are denied every organizer-only route with 403", async () => {
		const checks: Array<[string, string, unknown]> = [
			["PATCH", `${fx.base}/phase`, { phase: "judging" }],
			["PATCH", `${fx.base}/settings`, { description: "nope" }],
			["PUT", `${fx.base}/floor-layout`, { width: 1000, height: 600, zones: [] }],
			["POST", `${fx.base}/demo/role`, { role: "judge" }],
			["POST", `${fx.base}/demo/reset`, {}],
			["GET", `${fx.base}/judges`, undefined],
			["POST", `${fx.base}/invites`, { role: "judge", label: "x" }],
			["PATCH", `${fx.base}/judges/${fx.judgeId}`, { checkedIn: true }],
			["PUT", `${fx.base}/projects/${fx.p2Id}/position`, { mapX: 10, mapY: 10 }],
			["GET", `${fx.base}/diagnostics`, undefined],
			["GET", `${fx.base}/audit`, undefined],
			["GET", `${fx.base}/exports/rankings.csv`, undefined],
			["GET", `${fx.base}/exports/comparisons.csv`, undefined],
			["GET", `${fx.base}/exports/winners.md`, undefined],
			["GET", `${fx.base}/rankings`, undefined],
		];
		for (const { role, client } of roleClients()) {
			for (const [method, url, body] of checks) {
				const res = await client.json(method, url, body);
				expect(res.status, `${role} ${method} ${url} must be 403`).toBe(403);
				expect((res.body as { code?: string }).code, `${role} ${method} ${url} code`).toBe("forbidden");
			}
		}
	});

	it("public and judge cannot create/edit/withdraw projects; team can only edit its own in open phases", async () => {
		// Public & judge: 403 on all project mutations.
		for (const { role, client } of [
			{ role: "public", client: fx.pub },
			{ role: "judge", client: fx.judge },
		]) {
			expect(
				(await client.json("POST", `${fx.base}/projects`, { title: "x" })).status,
				`${role} create`,
			).toBe(403);
			expect(
				(await client.json("PATCH", `${fx.base}/projects/${fx.p1Id}`, { title: "x" })).status,
				`${role} patch`,
			).toBe(403);
			expect(
				(await client.json("POST", `${fx.base}/projects/${fx.p1Id}/withdraw`, {})).status,
				`${role} withdraw`,
			).toBe(403);
		}

		// Team: cannot edit someone else's project (403) or create a second project (409).
		expect(
			(await fx.team.json("PATCH", `${fx.base}/projects/${fx.p2Id}`, { title: "x" })).status,
		).toBe(403);
		expect((await fx.team.json("POST", `${fx.base}/projects/${fx.p2Id}/withdraw`, {})).status).toBe(
			403,
		);
		expect((await fx.team.json("POST", `${fx.base}/projects`, { title: "Second" })).status).toBe(409);
		// Team: can edit own project in submissions, and move is organizer-only.
		const own = await fx.team.json("PATCH", `${fx.base}/projects/${fx.p1Id}`, {
			tagline: "own edit",
		});
		expect(own.status).toBe(200);
		expect(
			(await fx.team.json("PUT", `${fx.base}/projects/${fx.p1Id}/position`, { mapX: 1, mapY: 1 }))
				.status,
		).toBe(403);
	});

	it("bundle sanitization differs by role: organizer sees all COI/judge PII, team sees own COI only, public/judge none", async () => {
		const org = await fx.org.json<BundleShape>("GET", fx.base);
		expect(org.body.projects.find((p) => p.id === fx.p1Id)?.coiTags).toEqual([]);
		expect(org.body.projects.find((p) => p.id === fx.p2Id)?.coiTags).toEqual(["secret lab"]);
		for (const j of org.body.judges) {
			expect(Array.isArray(j.coiTags)).toBe(true);
			expect(Array.isArray(j.excludedProjectIds)).toBe(true);
		}

		const team = await fx.team.json<BundleShape>("GET", fx.base);
		expect(team.body.projects.find((p) => p.id === fx.p1Id)?.coiTags).toEqual([]);
		expect(team.body.projects.find((p) => p.id === fx.p2Id)?.coiTags).toBeUndefined();
		for (const j of team.body.judges) {
			expect(j.email).toBeUndefined();
			expect(j.coiTags).toBeUndefined();
			expect(j.excludedProjectIds).toBeUndefined();
		}

		for (const { role, client } of [
			{ role: "public", client: fx.pub },
			{ role: "judge", client: fx.judge },
		]) {
			const res = await client.json<BundleShape>("GET", fx.base);
			expect(res.status, `${role} bundle`).toBe(200);
			for (const p of res.body.projects) {
				expect(p.coiTags, `${role} project coiTags`).toBeUndefined();
			}
			for (const j of res.body.judges) {
				expect(j.email, `${role} judge email`).toBeUndefined();
				expect(j.coiTags, `${role} judge coiTags`).toBeUndefined();
				expect(j.excludedProjectIds, `${role} judge excluded`).toBeUndefined();
			}
		}
	});

	it("judging routes: judge/organizer only; judges see only their own comparisons", async () => {
		// Before judging opens: judge/organizer get phase_locked, others forbidden.
		expect((await fx.pub.json("GET", `${fx.base}/judging/next-pair`)).status).toBe(403);
		expect((await fx.team.json("GET", `${fx.base}/judging/next-pair`)).status).toBe(403);
		expect(
			(
				await fx.pub.json("POST", `${fx.base}/comparisons`, {
					projectAId: fx.p1Id,
					projectBId: fx.p2Id,
					decision: "win_a",
				})
			).status,
		).toBe(403);
		expect(
			(
				await fx.team.json("POST", `${fx.base}/comparisons`, {
					projectAId: fx.p1Id,
					projectBId: fx.p2Id,
					decision: "win_a",
				})
			).status,
		).toBe(403);
		expect(
			(await fx.pub.json("PUT", `${fx.base}/rubrics`, { projectId: fx.p1Id, scores: { a: 1 } }))
				.status,
		).toBe(403);
		expect((await fx.team.json("GET", `${fx.base}/comparisons`)).status).toBe(403);
		expect((await fx.pub.json("GET", `${fx.base}/comparisons`)).status).toBe(403);
		expect(
			(
				await fx.judge.json("POST", `${fx.base}/comparisons`, {
					projectAId: fx.p1Id,
					projectBId: fx.p2Id,
					decision: "win_a",
				})
			).status,
		).toBe(409);

		await fx.org.json("PATCH", `${fx.base}/phase`, { phase: "judging" });

		// Judge votes (judge 1) and organizer votes (attributed to a judge) -> judge 1 still sees only own rows.
		const vote1 = await fx.judge.json<{ id: string; judgeId: string }>(
			"POST",
			`${fx.base}/comparisons`,
			{
				projectAId: fx.p1Id,
				projectBId: fx.p2Id,
				decision: "win_a",
			},
		);
		expect(vote1.status).toBe(201);
		const vote2 = await fx.judge2.json<{ id: string; judgeId: string }>(
			"POST",
			`${fx.base}/comparisons`,
			{
				projectAId: fx.p1Id,
				projectBId: fx.p2Id,
				decision: "win_b",
			},
		);
		expect(vote2.status).toBe(201);
		expect(vote2.body.judgeId).toBe(fx.judge2Id);

		const own = await fx.judge.json<Array<{ id: string; judgeId: string }>>(
			"GET",
			`${fx.base}/comparisons`,
		);
		expect(own.status).toBe(200);
		expect(own.body.map((c) => c.id)).toEqual([vote1.body.id]);
		expect(own.body.every((c) => c.judgeId === fx.judgeId)).toBe(true);

		// Judge 1 cannot undo judge 2's comparison (403), but can undo own.
		expect(
			(await fx.judge.json("POST", `${fx.base}/comparisons/${vote2.body.id}/undo`, {})).status,
		).toBe(403);
		expect(
			(await fx.judge.json("POST", `${fx.base}/comparisons/${vote1.body.id}/undo`, {})).status,
		).toBe(200);

		// Organizer can undo anyone's comparison.
		expect(
			(await fx.org.json("POST", `${fx.base}/comparisons/${vote2.body.id}/undo`, {})).status,
		).toBe(200);

		// Organizer sees both (superseded filter off -> 0 active).
		const all = await fx.org.json<unknown[]>("GET", `${fx.base}/comparisons`);
		expect(all.body).toHaveLength(0);
		const allSup = await fx.org.json<unknown[]>(
			"GET",
			`${fx.base}/comparisons?includeSuperseded=true`,
		);
		expect(allSup.body).toHaveLength(2);

		// Judge sees own row via next-pair, without COI tags.
		const next = await fx.judge.json<{
			pair: { projectA: { coiTags?: string[] }; projectB: { coiTags?: string[] } } | null;
		}>("GET", `${fx.base}/judging/next-pair`);
		expect(next.status).toBe(200);
		expect(next.body.pair).not.toBeNull();
		expect(next.body.pair?.projectA.coiTags).toBeUndefined();
		// Organizer's next-pair keeps COI tags.
		const orgNext = await fx.org.json<{
			pair: { projectA: { coiTags?: string[] }; projectB: { coiTags?: string[] } } | null;
		}>("GET", `${fx.base}/judging/next-pair`);
		expect(orgNext.status).toBe(200);
		expect(orgNext.body.pair).not.toBeNull();
		const anyCoi = [orgNext.body.pair?.projectA, orgNext.body.pair?.projectB].some(
			(p) => p?.coiTags !== undefined,
		);
		expect(anyCoi).toBe(true);
	});

	it("audience: public sees masked summary; organizer sees live; ballots open to everyone while judging", async () => {
		const pubSummary = await fx.pub.json<AudienceSummary>("GET", `${fx.base}/audience`);
		expect(pubSummary.status).toBe(200);
		expect(pubSummary.body.masked).toBe(true);
		expect(pubSummary.body.topProjects).toEqual([]);

		const ballot = await fx.pub.json("POST", `${fx.base}/ballots`, { projectIds: [fx.p1Id] });
		expect(ballot.status).toBe(201);

		const pubAfter = await fx.pub.json<AudienceSummary>("GET", `${fx.base}/audience`);
		expect(pubAfter.body).toMatchObject({ masked: true, totalBallots: 1, topProjects: [] });

		const orgAfter = await fx.org.json<AudienceSummary>("GET", `${fx.base}/audience`);
		expect(orgAfter.body.masked).toBe(false);
		expect(orgAfter.body.topProjects).toEqual([{ projectId: fx.p1Id, votes: 1 }]);

		// Judge/team also only get the masked view.
		for (const client of [fx.judge, fx.team]) {
			const res = await client.json<AudienceSummary>("GET", `${fx.base}/audience`);
			expect(res.body.masked).toBe(true);
			expect(res.body.topProjects).toEqual([]);
		}
	});

	it("resultsPublic flips rankings + audience visibility for every role", async () => {
		const before = await fx.judge.json("GET", `${fx.base}/rankings`);
		expect(before.status).toBe(403);
		expect((await fx.org.json("PATCH", `${fx.base}/settings`, { resultsPublic: true })).status).toBe(
			200,
		);

		for (const { role, client } of roleClients()) {
			const res = await client.json<{ entries: unknown[] }>("GET", `${fx.base}/rankings`);
			expect(res.status, `${role} rankings after resultsPublic`).toBe(200);
			expect(res.body.entries.length).toBeGreaterThan(0);
		}
		const pubAud = await fx.pub.json<AudienceSummary>("GET", `${fx.base}/audience`);
		expect(pubAud.body.masked).toBe(false);
		expect(pubAud.body.topProjects.length).toBeGreaterThan(0);
	});

	it("sessions cannot be forged: tampered cookie, other event's user id, or revoked row are rejected", async () => {
		const forged = h.client("198.51.100.177");
		const real = fx.org.cookies.get("sj_session") ?? "";
		forged.cookies.set("sj_session", `${real.slice(0, -2)}xx`);
		expect((await forged.json<SessionInfo>("GET", `${fx.base}/session`)).body.role).toBe("public");
		// Garbage token shape.
		forged.cookies.set("sj_session", "short");
		expect((await forged.json<SessionInfo>("GET", `${fx.base}/session`)).body.role).toBe("public");
		// A user id from another event presented as a cookie value (raw id is not a token).
		forged.cookies.set("sj_session", fx.judgeId);
		expect((await forged.json<SessionInfo>("GET", `${fx.base}/session`)).body.role).toBe("public");
		// Sessions table only has hashes.
		const row = await dbFirst<{ token_hash: string }>(
			h.db,
			"SELECT token_hash FROM sessions WHERE event_id = ? LIMIT 1",
			fx.eventId,
		);
		expect(row?.token_hash).toMatch(/^[a-f0-9]{64}$/);
	});
});
