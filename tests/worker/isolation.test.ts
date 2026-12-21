import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionInfo } from "../../src/core/api";
import { createFixture, type EventFixture } from "./fixtures";
import { createHarness, dbAll, dbFirst, type Harness } from "./harness";

interface BundleShape {
	projects: Array<{ id: string; coiTags?: string[] }>;
	judges: Array<{ id: string; email?: string; coiTags?: string[] }>;
	stats: { projectCount: number; judgeCount: number };
}

describe("cross-event isolation", () => {
	let h: Harness;
	let a: EventFixture;
	let b: EventFixture;

	beforeAll(async () => {
		h = await createHarness();
		a = await createFixture(h, { slug: "alpha-event", phase: "submissions" });
		b = await createFixture(h, { slug: "beta-event", phase: "judging" });
	});
	afterAll(async () => {
		await h.dispose();
	});

	it("seeds distinct, event-scoped rows", async () => {
		expect(a.eventId).not.toBe(b.eventId);
		const projA = await dbAll<{ event_id: string }>(
			h.db,
			"SELECT event_id FROM projects WHERE event_id = ?",
			a.eventId,
		);
		expect(projA).toHaveLength(2);
		expect(projA.every((r) => r.event_id === a.eventId)).toBe(true);
		const usersB = await dbAll<{ event_id: string }>(
			h.db,
			"SELECT event_id FROM users WHERE event_id = ?",
			b.eventId,
		);
		expect(usersB).toHaveLength(4); // organizer + team + 2 judges
		expect(usersB.every((r) => r.event_id === b.eventId)).toBe(true);
	});

	it("a session cookie for event A is powerless on event B (resolves as public)", async () => {
		// Org A's cookie against event B's session endpoint.
		const sessOnB = await a.org.json<SessionInfo>("GET", `/api/events/${b.slug}/session`);
		expect(sessOnB.status).toBe(200);
		expect(sessOnB.body).toMatchObject({ authenticated: false, role: "public", userId: null });
		// And on its own event it is still organizer.
		const sessOnA = await a.org.json<SessionInfo>("GET", `/api/events/${a.slug}/session`);
		expect(sessOnA.body.role).toBe("organizer");

		// Privileged action on B with A's organizer cookie -> 403.
		const phase = await a.org.json("PATCH", `/api/events/${b.slug}/phase`, { phase: "published" });
		expect(phase.status).toBe(403);
		const audits = await a.org.json("GET", `/api/events/${b.slug}/audit`);
		expect(audits.status).toBe(403);
		const diag = await a.org.json("GET", `/api/events/${b.slug}/diagnostics`);
		expect(diag.status).toBe(403);
		// B's phase is untouched.
		const row = await dbFirst<{ phase: string }>(
			h.db,
			"SELECT phase FROM events WHERE id = ?",
			b.eventId,
		);
		expect(row?.phase).toBe("judging");
	});

	it("bundle content on B never exposes A's data and sanitizes A's viewer as a guest", async () => {
		// Organizer A sees B only as a guest: no emails, no COI tags.
		const asGuest = await a.org.json<BundleShape>("GET", `/api/events/${b.slug}`);
		expect(asGuest.status).toBe(200);
		expect(asGuest.body.projects.map((p) => p.id).sort()).toEqual([b.p1Id, b.p2Id].sort());
		for (const p of asGuest.body.projects) expect(p.coiTags).toBeUndefined();
		for (const j of asGuest.body.judges) {
			expect(j.email).toBeUndefined();
			expect(j.coiTags).toBeUndefined();
		}

		// Organizer B (scoped to B) gets only B's projects.
		const asOrgB = await b.org.json<BundleShape>("GET", `/api/events/${b.slug}`);
		expect(asOrgB.body.projects.map((p) => p.id).sort()).toEqual([b.p1Id, b.p2Id].sort());
		expect(asOrgB.body.projects.some((p) => p.id === a.p1Id)).toBe(false);
		expect(asOrgB.body.judges.map((j) => j.id).sort()).toEqual([b.judgeId, b.judge2Id].sort());
	});

	it("project ids from event A are not addressable in event B", async () => {
		// Organizer B patching A's project via B's slug -> 404.
		const patch = await b.org.json("PATCH", `/api/events/${b.slug}/projects/${a.p1Id}`, {
			title: "Hijacked",
		});
		expect(patch.status).toBe(404);
		const withdraw = await b.org.json(
			"POST",
			`/api/events/${b.slug}/projects/${a.p1Id}/withdraw`,
			{},
		);
		expect(withdraw.status).toBe(404);
		const move = await b.org.json("PUT", `/api/events/${b.slug}/projects/${a.p1Id}/position`, {
			mapX: 1,
			mapY: 1,
		});
		expect(move.status).toBe(404);
		// A's project title is unchanged.
		const title = await dbFirst<{ title: string }>(
			h.db,
			"SELECT title FROM projects WHERE id = ?",
			a.p1Id,
		);
		expect(title?.title).toBe("Alpha Project");

		// Team A (cookie from A) cannot act on B's project via B's slug.
		const teamOnB = await a.team.json("PATCH", `/api/events/${b.slug}/projects/${b.p1Id}`, {
			title: "Nope",
		});
		expect(teamOnB.status).toBe(403);
		// Team A on its own event still works (submissions phase).
		const teamOnA = await a.team.json("PATCH", `/api/events/${a.slug}/projects/${a.p1Id}`, {
			tagline: "still mine",
		});
		expect(teamOnA.status).toBe(200);
	});

	it("judge ids, invites, comparisons, rubrics and ballots are scoped per event", async () => {
		// Judge A id is not visible/configurable in B.
		const judgeList = await b.org.json<Array<{ id: string }>>("GET", `/api/events/${b.slug}/judges`);
		expect(judgeList.body.map((j) => j.id)).not.toContain(a.judgeId);
		const cfg = await b.org.json("PATCH", `/api/events/${b.slug}/judges/${a.judgeId}`, {
			checkedIn: true,
		});
		expect(cfg.status).toBe(404);

		// Invite token minted for A cannot be redeemed on B (even though B is same DB).
		const invite = await a.org.json<{ token: string }>("POST", `/api/events/${a.slug}/invites`, {
			role: "judge",
			label: "A-only judge",
		});
		expect(invite.status).toBe(201);
		const crossRedeem = await h
			.client("198.51.100.201")
			.json("POST", `/api/events/${b.slug}/auth/redeem`, { token: invite.body.token });
		expect(crossRedeem.status).toBe(404);
		// The invite in A is still unused.
		const row = await dbFirst<{ uses: number }>(
			h.db,
			"SELECT uses FROM invites WHERE token_hash = (SELECT token_hash FROM invites WHERE event_id = ? AND label = 'A-only judge')",
			a.eventId,
		);
		expect(row?.uses).toBe(0);

		// Judge B cannot vote on A's project ids via B's slug (unknown in B -> 404).
		const cmp = await b.judge.json("POST", `/api/events/${b.slug}/comparisons`, {
			projectAId: a.p1Id,
			projectBId: b.p1Id,
			decision: "win_a",
		});
		expect(cmp.status).toBe(404);
		const cmpCross = await b.judge.json("POST", `/api/events/${b.slug}/comparisons`, {
			projectAId: a.p1Id,
			projectBId: a.p2Id,
			decision: "win_a",
		});
		expect(cmpCross.status).toBe(404);

		// Rubric on A's project via B -> 404.
		const rub = await b.judge.json("PUT", `/api/events/${b.slug}/rubrics`, {
			projectId: a.p1Id,
			scores: { impact: 5 },
		});
		expect(rub.status).toBe(404);

		// Ballot on B cannot reference A's project.
		const ballot = await h
			.client("198.51.100.202")
			.json("POST", `/api/events/${b.slug}/ballots`, { projectIds: [a.p1Id] });
		expect(ballot.status).toBe(400);
	});

	it("audit logs, sessions and snapshots stay within their event", async () => {
		const auditA = await dbAll<{ id: string }>(
			h.db,
			"SELECT id FROM audit_logs WHERE event_id = ?",
			a.eventId,
		);
		const auditB = await dbAll<{ id: string }>(
			h.db,
			"SELECT id FROM audit_logs WHERE event_id = ?",
			b.eventId,
		);
		expect(auditA.length).toBeGreaterThan(0);
		expect(auditB.length).toBeGreaterThan(0);
		const idsA = new Set(auditA.map((r) => r.id));
		expect(auditB.some((r) => idsA.has(r.id))).toBe(false);

		// Audit API for A shows no entries caused by B's fixture ids.
		const apiAudit = await a.org.json<Array<{ targetId?: string; eventSlug: string }>>(
			"GET",
			`/api/events/${a.slug}/audit?limit=500`,
		);
		expect(apiAudit.body.every((l) => l.eventSlug === a.slug)).toBe(true);
		expect(apiAudit.body.some((l) => l.targetId === b.judgeId || l.targetId === b.p1Id)).toBe(false);

		const sessionsA = await dbAll<{ event_id: string }>(
			h.db,
			"SELECT event_id FROM sessions WHERE event_id = ?",
			a.eventId,
		);
		expect(sessionsA.every((r) => r.event_id === a.eventId)).toBe(true);

		// Demo reset cannot be pointed at real events (only the seeded northstar demo slug).
		expect((await a.org.json("POST", `/api/events/${a.slug}/demo/reset`, {})).status).toBe(403);
		expect((await b.org.json("POST", `/api/events/${b.slug}/demo/reset`, {})).status).toBe(403);
		expect(
			(await a.org.json("POST", `/api/events/${a.slug}/demo/role`, { role: "judge" })).status,
		).toBe(403);
	});
});
