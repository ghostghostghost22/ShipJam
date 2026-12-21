import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
	AudienceSummary,
	AuditLogEntry,
	EventDetail,
	EventSummary,
	SessionInfo,
} from "../../src/core/api";
import type { RatingsResult } from "../../src/core/types";
import { type ApiClient, createHarness, dbAll, dbFirst, type Harness } from "./harness";

const SLUG = "harbor-hacks-2026";
const BASE = `/api/events/${SLUG}`;

interface CreatedEvent extends EventDetail {
	recoveryToken: string;
}
interface InviteCreated {
	invite: { id: string; role: string; label?: string };
	token: string;
	url: string;
}
interface ProjectBody {
	id: string;
	title: string;
	trackId?: string;
	trackIds: string[];
	coiTags?: string[];
	status: string;
	withdrawn: boolean;
	mapX?: number;
	mapY?: number;
	tableCode?: string;
	url?: string;
}
interface ComparisonBody {
	id: string;
	judgeId: string;
	decision: string;
	supersededBy: string | null;
	projectAId: string;
	projectBId: string;
}

describe("real event lifecycle (D1-backed)", () => {
	let h: Harness;
	let org: ApiClient;
	let team: ApiClient;
	let judge: ApiClient;
	let pub: ApiClient;

	let created: CreatedEvent;
	let eventId = "";
	let t1 = "";
	let t2 = "";
	let p1: ProjectBody;
	let p2: ProjectBody;
	let p3: ProjectBody;
	let judgeId = "";
	let comparisonId = "";
	let recoveryToken = "";

	beforeAll(async () => {
		h = await createHarness();
		org = h.client("198.51.100.1");
		team = h.client("198.51.100.2");
		judge = h.client("198.51.100.3");
		pub = h.client("198.51.100.4");
	});

	afterAll(async () => {
		await h.dispose();
	});

	it("system status reports d1 mode", async () => {
		const res = await org.json<{ ok: boolean; mode: string; integrations: Record<string, boolean> }>(
			"GET",
			"/api/system/status",
		);
		expect(res.status).toBe(200);
		expect(res.body.mode).toBe("d1");
		expect(res.body.integrations).toEqual({ resend: false, discord: false, r2: false });
	});

	it("POST /api/events creates a real (non-demo) event, organizer, tracks, session, recovery token", async () => {
		const before = await org.get("/api/events");
		const setCookieBefore = before.headers.getSetCookie?.() ?? [];
		expect(setCookieBefore.length).toBe(0);

		const res = await org.json<CreatedEvent>("POST", "/api/events", {
			slug: SLUG,
			name: "Harbor Hacks 2026",
			description: "A real event on D1",
			organizerName: "Harbor Lead",
			organizerEmail: "Lead@Harbor.example",
			organizerPassword: "harbor-secret-passphrase",
			tracks: [
				{ name: "Ocean Tech", color: "#0EA5E9" },
				{ name: "Civic", color: "#10B981", sponsor: "Harbor Trust" },
			],
			audienceMaxPicks: 2,
		});
		expect(res.status).toBe(201);
		created = res.body;
		expect(created.slug).toBe(SLUG);
		expect(created.isDemo).toBe(false);
		expect(created.phase).toBe("registration");
		expect(created.version).toBe(1);
		expect(created.tracks.map((t) => t.name)).toEqual(["Ocean Tech", "Civic"]);
		expect(created.audienceMaxPicks).toBe(2);
		expect(created.recoveryToken).toMatch(/^[A-Za-z0-9_-]{40,}$/);
		recoveryToken = created.recoveryToken;
		t1 = created.tracks[0]?.id ?? "";
		t2 = created.tracks[1]?.id ?? "";
		expect(t1).toBeTruthy();
		expect(t2).toBeTruthy();

		// session cookie is HttpOnly/SameSite=Lax, and NOT Secure over plain http.
		expect(org.cookies.get("sj_session")).toBeTruthy();
		const raw = await h.dispatch("http://localhost/api/events", {
			method: "GET",
			headers: { cookie: `sj_session=${org.cookies.get("sj_session")}` },
		});
		expect(raw.status).toBe(200);

		// fresh raw creation to inspect Set-Cookie attributes
		const rawCreate = await h.dispatch("http://localhost/api/events", {
			method: "POST",
			headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.99" },
			body: JSON.stringify({ slug: "cookie-probe", name: "Cookie Probe" }),
		});
		expect(rawCreate.status).toBe(201);
		const setCookie = rawCreate.headers.getSetCookie?.()[0] ?? "";
		expect(setCookie).toMatch(/^sj_session=[A-Za-z0-9_-]{40,}/);
		expect(setCookie).toMatch(/HttpOnly/i);
		expect(setCookie).toMatch(/SameSite=Lax/i);
		expect(setCookie).toMatch(/Path=\//);
		expect(setCookie).not.toMatch(/Secure/i);

		// DB state: is_demo=0, organizer password hashed with PBKDF2, token stored hashed only
		const ev = await dbFirst<{ id: string; is_demo: number }>(
			h.db,
			"SELECT id, is_demo FROM events WHERE slug = ?",
			SLUG,
		);
		expect(ev?.is_demo).toBe(0);
		eventId = ev?.id ?? "";
		const user = await dbFirst<{ id: string; role: string; email: string; password_hash: string }>(
			h.db,
			"SELECT id, role, email, password_hash FROM users WHERE event_id = ? AND role = 'organizer'",
			ev?.id,
		);
		expect(user?.email).toBe("lead@harbor.example");
		expect(user?.password_hash).toMatch(/^pbkdf2_sha256\$100000\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
		expect(user?.password_hash).not.toContain("harbor-secret-passphrase");

		const invite = await dbFirst<{ token_hash: string }>(
			h.db,
			"SELECT token_hash FROM invites WHERE event_id = ? AND role = 'organizer'",
			ev?.id,
		);
		expect(invite?.token_hash).toMatch(/^[0-9a-f]{64}$/);
		expect(invite?.token_hash).not.toBe(recoveryToken);

		const sessionRow = await dbFirst<{ token_hash: string }>(
			h.db,
			"SELECT token_hash FROM sessions WHERE event_id = ?",
			ev?.id,
		);
		expect(sessionRow?.token_hash).toMatch(/^[0-9a-f]{64}$/);
		expect(sessionRow?.token_hash).not.toBe(org.cookies.get("sj_session"));

		const list = await org.json<EventSummary[]>("GET", "/api/events");
		expect(list.status).toBe(200);
		const summary = list.body.find((e) => e.slug === SLUG);
		expect(summary).toMatchObject({ name: "Harbor Hacks 2026", isDemo: false, projectCount: 0 });

		const sess = await org.json<SessionInfo>("GET", `${BASE}/session`);
		expect(sess.body).toMatchObject({
			authenticated: true,
			role: "organizer",
			displayName: "Harbor Lead",
		});

		// duplicate slug
		const dup = await h
			.client("198.51.100.1")
			.json("POST", "/api/events", { slug: SLUG, name: "Dup" });
		expect(dup.status).toBe(409);
	});

	it("organizer updates settings, floor layout, and phase; versions bump; audit appended", async () => {
		const settings = await org.json<EventDetail>("PATCH", `${BASE}/settings`, {
			description: "Updated description",
			resultsPublic: false,
			audienceEnabled: true,
			audienceMaxPicks: 2,
		});
		expect(settings.status).toBe(200);
		expect(settings.body.description).toBe("Updated description");
		expect(settings.body.version).toBe(2);

		const layout = await org.json<EventDetail>("PUT", `${BASE}/floor-layout`, {
			width: 1000,
			height: 600,
			zones: [
				{ id: "stage", label: "Stage", kind: "stage", x: 100, y: 50, width: 300, height: 120 },
				{
					id: "t1",
					label: "Ocean row",
					kind: "track",
					x: 50,
					y: 300,
					width: 400,
					height: 80,
					trackId: t1,
				},
			],
		});
		expect(layout.status).toBe(200);
		expect(layout.body.floorLayout.zones).toHaveLength(2);
		expect(layout.body.version).toBe(3);

		const badLayout = await org.json("PUT", `${BASE}/floor-layout`, {
			width: 1000,
			height: 600,
			zones: [{ id: "z", label: "Z", kind: "stage", x: 900, y: 500, width: 300, height: 100 }],
		});
		expect(badLayout.status).toBe(400);

		const phase = await org.json<EventDetail>("PATCH", `${BASE}/phase`, { phase: "submissions" });
		expect(phase.status).toBe(200);
		expect(phase.body.phase).toBe("submissions");
		expect(phase.body.version).toBe(4);

		const events = await dbAll<{ action: string }>(
			h.db,
			"SELECT action FROM audit_logs WHERE event_id = ? ORDER BY rowid",
			eventId,
		);
		expect(events.map((e) => e.action)).toEqual([
			"event.created",
			"event.settings_updated",
			"floor_layout.updated",
			"event.phase_changed",
		]);
	});

	it("organizer creates invites; plaintext token returned once, stored hashed; team redeems once", async () => {
		const teamInvite = await org.json<InviteCreated>("POST", `${BASE}/invites`, {
			role: "team",
			label: "Team Tidal",
		});
		expect(teamInvite.status).toBe(201);
		expect(teamInvite.body.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
		expect(teamInvite.body.url).toBe(`/e/${SLUG}/join/${teamInvite.body.token}`);
		const dbInvite = await dbFirst<{ token_hash: string; uses: number; max_uses: number }>(
			h.db,
			"SELECT token_hash, uses, max_uses FROM invites WHERE id = ?",
			teamInvite.body.invite.id,
		);
		expect(dbInvite?.token_hash).toMatch(/^[0-9a-f]{64}$/);
		expect(dbInvite?.token_hash).not.toContain(teamInvite.body.token);
		expect(dbInvite?.max_uses).toBe(1);

		// wrong event / bogus token
		const bogus = await team.json("POST", `${BASE}/auth/redeem`, {
			token: "not-a-real-invite-token-123456",
		});
		expect(bogus.status).toBe(404);

		const redeemed = await team.json<SessionInfo>("POST", `${BASE}/auth/redeem`, {
			token: teamInvite.body.token,
		});
		expect(redeemed.status).toBe(200);
		expect(redeemed.body).toMatchObject({
			authenticated: true,
			role: "team",
			displayName: "Team Tidal",
			isDemoSession: false,
		});
		expect(team.cookies.get("sj_session")).toBeTruthy();

		// single use: second attempt (even from another client) is rejected
		const reuse = await h.client("198.51.100.77").json("POST", `${BASE}/auth/redeem`, {
			token: teamInvite.body.token,
		});
		expect(reuse.status).toBe(409);

		const judgeInvite = await org.json<InviteCreated>("POST", `${BASE}/invites`, {
			role: "judge",
			label: "Judge Wren",
		});
		expect(judgeInvite.status).toBe(201);
		const judgeRedeem = await judge.json<SessionInfo>("POST", `${BASE}/auth/redeem`, {
			token: judgeInvite.body.token,
		});
		expect(judgeRedeem.status).toBe(200);
		expect(judgeRedeem.body.role).toBe("judge");
		judgeId = judgeRedeem.body.judgeId ?? "";
		expect(judgeId).toBeTruthy();
		expect(judgeRedeem.body.userId).toBe(judgeId);
	});

	it("team submits and edits its own project; cannot create a second or edit others; COI tags visible only to owner & organizer", async () => {
		const res = await team.json<ProjectBody>("POST", `${BASE}/projects`, {
			title: '=HYPERLINK("http://evil.example","Tidal")',
			tagline: "Tidal energy forecasting",
			description: "Forecasts tides",
			url: "https://tidal.example",
			teamName: "Team Tidal",
			trackIds: [t1, t2],
			techTags: ["typescript", "ml"],
			teamMembers: ["Ana", "Bo"],
			coiTags: ["Harbor Lab"],
		});
		expect(res.status).toBe(201);
		p1 = res.body;
		expect(p1.title).toBe('=HYPERLINK("http://evil.example","Tidal")');
		expect(p1.trackIds).toEqual([t1, t2]);
		expect(p1.trackId).toBe(t1);
		expect(p1.coiTags).toEqual(["harbor lab"]);
		expect(p1.status).toBe("active");

		// second project for the same team is rejected
		const second = await team.json("POST", `${BASE}/projects`, { title: "Another one" });
		expect(second.status).toBe(409);

		const patched = await team.json<ProjectBody>("PATCH", `${BASE}/projects/${p1.id}`, {
			tagline: "Tidal energy forecasting v2",
			url: "https://tidal.example/v2",
		});
		expect(patched.status).toBe(200);
		expect(patched.body.url).toBe("https://tidal.example/v2");

		const evilUrl = await team.json("PATCH", `${BASE}/projects/${p1.id}`, {
			url: "javascript:alert(1)",
		});
		expect(evilUrl.status).toBe(400);

		// organizer creates two more projects (one will be withdrawn, one stays active)
		const res2 = await org.json<ProjectBody>("POST", `${BASE}/projects`, {
			title: "Reef Restoration Planner",
			tagline: "Plan coral restoration",
			trackIds: [t1],
		});
		expect(res2.status).toBe(201);
		p2 = res2.body;
		const res3 = await org.json<ProjectBody>("POST", `${BASE}/projects`, {
			title: "Withdrawn Idea",
			trackIds: [t2],
		});
		expect(res3.status).toBe(201);
		p3 = res3.body;

		// team cannot edit someone else's project or create in a non-team role
		const notMine = await team.json("PATCH", `${BASE}/projects/${p2.id}`, { title: "Hijack" });
		expect(notMine.status).toBe(403);

		// team sees own COI tags only
		const bundle = await team.json<{
			projects: ProjectBody[];
			judges: Array<{ email?: string; coiTags?: string[] }>;
		}>("GET", BASE);
		expect(bundle.status).toBe(200);
		expect(bundle.body.projects.find((p) => p.id === p1.id)?.coiTags).toEqual(["harbor lab"]);
		expect(bundle.body.projects.find((p) => p.id === p2.id)?.coiTags).toBeUndefined();
		for (const j of bundle.body.judges) {
			expect(j.email).toBeUndefined();
			expect(j.coiTags).toBeUndefined();
		}
		const pubBundle = await pub.json<{
			projects: ProjectBody[];
			judges: Array<{ email?: string; coiTags?: string[] }>;
		}>("GET", BASE);
		for (const p of pubBundle.body.projects) expect(p.coiTags).toBeUndefined();
		for (const j of pubBundle.body.judges) expect(j.email).toBeUndefined();

		// version bumps happened on each project write
		const version = await dbFirst<{ version: number }>(
			h.db,
			"SELECT version FROM events WHERE id = ?",
			eventId,
		);
		expect(version?.version).toBe(12);
	});

	it("withdraw + floor position updates (organizer)", async () => {
		const withdrawn = await org.json<ProjectBody>("POST", `${BASE}/projects/${p3.id}/withdraw`, {});
		expect(withdrawn.status).toBe(200);
		expect(withdrawn.body.withdrawn).toBe(true);
		expect(withdrawn.body.status).toBe("withdrawn");
		const again = await org.json("POST", `${BASE}/projects/${p3.id}/withdraw`, {});
		expect(again.status).toBe(409);

		const moved = await org.json<ProjectBody>("PUT", `${BASE}/projects/${p2.id}/position`, {
			mapX: 420,
			mapY: 310,
			tableCode: "T-12",
		});
		expect(moved.status).toBe(200);
		expect(moved.body).toMatchObject({ mapX: 420, mapY: 310, tableCode: "T-12" });

		const outOfBounds = await org.json("PUT", `${BASE}/projects/${p2.id}/position`, {
			mapX: 2000,
			mapY: 10,
		});
		expect(outOfBounds.status).toBe(400);

		// judge / team cannot move tables or withdraw others
		expect(
			(await team.json("PUT", `${BASE}/projects/${p2.id}/position`, { mapX: 1, mapY: 1 })).status,
		).toBe(403);
		expect((await team.json("POST", `${BASE}/projects/${p2.id}/withdraw`, {})).status).toBe(403);
	});

	it("judge config + judging: next-pair, COI, submit, undo (supersede, never delete), rubric upsert", async () => {
		const judgesList = await org.json<
			Array<{ id: string; checkedIn: boolean; maxPairs?: number; email?: string }>
		>("GET", `${BASE}/judges`);
		expect(judgesList.status).toBe(200);
		expect(judgesList.body).toHaveLength(1);
		expect(judgesList.body[0]?.id).toBe(judgeId);

		const nonOrgJudges = await judge.json("GET", `${BASE}/judges`);
		expect(nonOrgJudges.status).toBe(403);

		const cfg = await org.json<{
			id: string;
			checkedIn: boolean;
			maxPairs?: number;
			trackIds: string[];
		}>("PATCH", `${BASE}/judges/${judgeId}`, {
			checkedIn: true,
			maxPairs: 50,
			trackIds: [t1, t2],
			coiTags: ["coral"],
		});
		expect(cfg.status).toBe(200);
		expect(cfg.body).toMatchObject({
			id: judgeId,
			checkedIn: true,
			maxPairs: 50,
			trackIds: [t1, t2],
		});

		// next-pair before judging phase is phase-locked
		const early = await judge.json("GET", `${BASE}/judging/next-pair`);
		expect(early.status).toBe(409);
		expect(early.body).toMatchObject({ code: "phase_locked" });

		const phase = await org.json<EventDetail>("PATCH", `${BASE}/phase`, { phase: "judging" });
		expect(phase.body.phase).toBe("judging");

		const next = await judge.json<{
			reason: string;
			pair: { projectA: ProjectBody; projectB: ProjectBody } | null;
		}>("GET", `${BASE}/judging/next-pair`);
		expect(next.status).toBe(200);
		expect(next.body.reason).toBe("ok");
		expect(next.body.pair).not.toBeNull();
		expect(next.body.pair?.projectA.coiTags).toBeUndefined();
		expect(next.body.pair?.projectB.coiTags).toBeUndefined();

		// withdrawn project cannot be judged
		const withdrawnCmp = await judge.json("POST", `${BASE}/comparisons`, {
			projectAId: p1.id,
			projectBId: p3.id,
			decision: "win_a",
		});
		expect(withdrawnCmp.status).toBe(409);

		// COI (judge has "coral", p2 is "Reef Restoration Planner"? p2 has no coi tags) -> set on p2 first
		// Use organizer to tag p2 with "coral" and verify conflict enforcement.
		const tagged = await org.json<ProjectBody>("PATCH", `${BASE}/projects/${p2.id}`, {
			coiTags: ["coral"],
		});
		expect(tagged.status).toBe(200);
		expect(tagged.body.coiTags).toEqual(["coral"]);

		const coiVote = await judge.json<{ code: string }>("POST", `${BASE}/comparisons`, {
			projectAId: p1.id,
			projectBId: p2.id,
			decision: "win_a",
		});
		expect(coiVote.status).toBe(409);
		expect(coiVote.body.code).toBe("coi_violation");

		// COI decision is accepted and recorded
		const coiFlag = await judge.json<ComparisonBody>("POST", `${BASE}/comparisons`, {
			projectAId: p1.id,
			projectBId: p2.id,
			decision: "coi",
		});
		expect(coiFlag.status).toBe(201);
		expect(coiFlag.body.decision).toBe("coi");

		// self-pair and bad decision are 400s
		expect(
			(
				await judge.json("POST", `${BASE}/comparisons`, {
					projectAId: p1.id,
					projectBId: p1.id,
					decision: "win_a",
				})
			).status,
		).toBe(400);
		expect(
			(
				await judge.json("POST", `${BASE}/comparisons`, {
					projectAId: p1.id,
					projectBId: p2.id,
					decision: "nope",
				})
			).status,
		).toBe(400);

		// clear COI tag on p2, then submit a real vote
		await org.json("PATCH", `${BASE}/projects/${p2.id}`, { coiTags: [] });
		const vote = await judge.json<ComparisonBody>("POST", `${BASE}/comparisons`, {
			projectAId: p1.id,
			projectBId: p2.id,
			decision: "win_a",
			durationMs: 42000,
		});
		expect(vote.status).toBe(201);
		comparisonId = vote.body.id;
		expect(vote.body).toMatchObject({
			judgeId,
			decision: "win_a",
			supersededBy: null,
			projectAId: p1.id,
			projectBId: p2.id,
		});

		// judge lists only own comparisons
		const own = await judge.json<ComparisonBody[]>("GET", `${BASE}/comparisons`);
		expect(own.status).toBe(200);
		expect(own.body.length).toBe(2);
		expect(own.body.every((c) => c.judgeId === judgeId)).toBe(true);

		// public cannot list comparisons
		expect((await pub.json("GET", `${BASE}/comparisons`)).status).toBe(403);

		// organizer can list all (incl. superseded filter)
		const allOrg = await org.json<ComparisonBody[]>(
			"GET",
			`${BASE}/comparisons?includeSuperseded=true`,
		);
		expect(allOrg.body.length).toBe(2);

		// undo: sets superseded_by, never deletes
		const undone = await judge.json<ComparisonBody>(
			"POST",
			`${BASE}/comparisons/${comparisonId}/undo`,
			{},
		);
		expect(undone.status).toBe(200);
		expect(undone.body.supersededBy).toBeTruthy();
		const stillThere = await dbFirst<{ superseded_by: string | null }>(
			h.db,
			"SELECT superseded_by FROM comparisons WHERE id = ?",
			comparisonId,
		);
		expect(stillThere?.superseded_by).toBeTruthy();

		const undoTwice = await judge.json("POST", `${BASE}/comparisons/${comparisonId}/undo`, {});
		expect(undoTwice.status).toBe(409);

		// active list excludes the undone comparison
		const active = await judge.json<ComparisonBody[]>("GET", `${BASE}/comparisons`);
		expect(active.body.some((c) => c.id === comparisonId)).toBe(false);
		const withSuperseded = await judge.json<ComparisonBody[]>(
			"GET",
			`${BASE}/comparisons?includeSuperseded=true`,
		);
		expect(withSuperseded.body.some((c) => c.id === comparisonId)).toBe(true);

		// submit a fresh decisive comparison so rankings have signal
		const fresh = await judge.json<ComparisonBody>("POST", `${BASE}/comparisons`, {
			projectAId: p1.id,
			projectBId: p2.id,
			decision: "win_a",
			durationMs: 30000,
		});
		expect(fresh.status).toBe(201);

		// rubric upsert
		const rubric1 = await judge.json<{
			id: string;
			scores: Record<string, number>;
			comment?: string;
		}>("PUT", `${BASE}/rubrics`, {
			projectId: p1.id,
			scores: { impact: 8, polish: 7 },
			comment: "Strong",
		});
		expect(rubric1.status).toBe(200);
		expect(rubric1.body.scores).toEqual({ impact: 8, polish: 7 });
		const rubric2 = await judge.json<{ id: string; scores: Record<string, number> }>(
			"PUT",
			`${BASE}/rubrics`,
			{
				projectId: p1.id,
				scores: { impact: 9, polish: 8 },
			},
		);
		expect(rubric2.status).toBe(200);
		expect(rubric2.body.id).toBe(rubric1.body.id);
		expect(rubric2.body.scores).toEqual({ impact: 9, polish: 8 });
		expect(
			(await judge.json("PUT", `${BASE}/rubrics`, { projectId: p1.id, scores: { bad: 99 } })).status,
		).toBe(400);
		expect(
			(await pub.json("PUT", `${BASE}/rubrics`, { projectId: p1.id, scores: { a: 1 } })).status,
		).toBe(403);
	});

	it("rankings: anti-anchoring RBAC, cached per event_version, ETag 304", async () => {
		// judge is blocked while judging & resultsPublic=false
		const judgeRank = await judge.json("GET", `${BASE}/rankings`);
		expect(judgeRank.status).toBe(403);
		expect((await pub.json("GET", `${BASE}/rankings`)).status).toBe(403);
		expect((await team.json("GET", `${BASE}/rankings`)).status).toBe(403);

		const first = await org.json<RatingsResult>("GET", `${BASE}/rankings`);
		expect(first.status).toBe(200);
		expect(first.body.entries).toHaveLength(3); // p1, p2 and the withdrawn Temp Project
		expect(first.body.entries[0]?.rank).toBe(1);
		// p1 beat p2 in the only active decisive comparison, so it leads.
		expect(first.body.entries[0]?.projectId).toBe(p1.id);
		expect(first.body.entries.map((e) => e.projectId)).toEqual(
			expect.arrayContaining([p1.id, p2.id, p3.id]),
		);
		expect(first.headers.get("x-shipjam-cache")).toBe("MISS");
		expect(first.headers.get("etag")).toContain("rank-v");
		expect(first.headers.get("cache-control")).toBe("private, max-age=0, must-revalidate");
		const top = first.body.entries[0];
		expect(top?.rank).toBe(1);

		const second = await org.json<RatingsResult>("GET", `${BASE}/rankings`);
		expect(second.status).toBe(200);
		expect(second.headers.get("x-shipjam-cache")).toBe("HIT");
		expect(second.body.entries.map((e) => e.projectId)).toEqual(
			first.body.entries.map((e) => e.projectId),
		);

		const etag = first.headers.get("etag") ?? "";
		const notModified = await org.json("GET", `${BASE}/rankings`, undefined, {
			headers: { "if-none-match": etag },
		});
		expect(notModified.status).toBe(304);

		// track-scoped rankings use a separate cache key
		const trackRank = await org.json<RatingsResult>("GET", `${BASE}/rankings?trackId=${t2}`);
		expect(trackRank.status).toBe(200);
		expect(trackRank.body.entries).toHaveLength(2);
		expect(trackRank.body.entries.map((e) => e.projectId)).toContain(p1.id);
		expect(trackRank.body.entries.some((e) => e.projectId === p2.id)).toBe(false);
		expect(trackRank.headers.get("x-shipjam-cache")).toBe("MISS");
	});

	it("diagnostics + audit + exports are organizer-only and formula-safe", async () => {
		expect((await judge.json("GET", `${BASE}/diagnostics`)).status).toBe(403);
		expect((await pub.json("GET", `${BASE}/diagnostics`)).status).toBe(403);
		const diag = await org.json<Record<string, unknown>>("GET", `${BASE}/diagnostics`);
		expect(diag.status).toBe(200);
		expect(Object.keys(diag.body).length).toBeGreaterThan(0);

		expect((await pub.json("GET", `${BASE}/audit`)).status).toBe(403);
		expect((await judge.json("GET", `${BASE}/audit`)).status).toBe(403);
		const audit = await org.json<AuditLogEntry[]>("GET", `${BASE}/audit?limit=500`);
		expect(audit.status).toBe(200);
		const actions = new Set(audit.body.map((a) => a.action));
		for (const expected of [
			"event.created",
			"event.settings_updated",
			"floor_layout.updated",
			"event.phase_changed",
			"invite.created",
			"invite.redeemed",
			"project.created",
			"project.updated",
			"project.withdrawn",
			"project.position_updated",
			"judge.config_updated",
			"comparison.submitted",
			"comparison.undone",
			"rubric.saved",
		]) {
			expect(actions, expected).toContain(expected);
		}
		const latest = audit.body[0];
		expect(latest?.eventSlug).toBe(SLUG);
		expect(latest?.actorRole).toBeTruthy();
		const limited = await org.json<AuditLogEntry[]>("GET", `${BASE}/audit?limit=3`);
		expect(limited.body).toHaveLength(3);

		// exports: non-organizer blocked
		for (const file of ["rankings.csv", "comparisons.csv", "winners.md"]) {
			expect((await pub.get(`${BASE}/exports/${file}`)).status, file).toBe(403);
			expect((await judge.get(`${BASE}/exports/${file}`)).status, file).toBe(403);
		}

		const csvRes = await org.get(`${BASE}/exports/rankings.csv`);
		expect(csvRes.status).toBe(200);
		expect(csvRes.headers.get("content-type")).toContain("text/csv");
		expect(csvRes.headers.get("content-disposition")).toBe(
			`attachment; filename="rankings-${SLUG}.csv"`,
		);
		const csv = await csvRes.text();
		expect(csv.split("\r\n")[0]).toContain("rank,project");
		expect(csv).toContain("'=HYPERLINK");
		expect(csv).not.toContain(",=HYPERLINK");

		const compRes = await org.get(`${BASE}/exports/comparisons.csv`);
		expect(compRes.status).toBe(200);
		expect(compRes.headers.get("content-disposition")).toBe(
			`attachment; filename="comparisons-${SLUG}.csv"`,
		);
		const compCsv = await compRes.text();
		expect(compCsv.split("\r\n")[0]).toContain("judge");
		expect(compCsv).toContain("'=HYPERLINK");
		expect(compCsv).toContain("Reef Restoration Planner");

		const mdRes = await org.get(`${BASE}/exports/winners.md`);
		expect(mdRes.status).toBe(200);
		expect(mdRes.headers.get("content-type")).toContain("text/markdown");
		expect(mdRes.headers.get("content-disposition")).toBe(
			`attachment; filename="winners-${SLUG}.md"`,
		);
		const md = await mdRes.text();
		expect(md).toContain("Harbor Hacks 2026");
		expect(md).toContain("Tidal");
	});

	it("audience ballots: voter cookie, max picks, dedupe, masked until live", async () => {
		const before = await pub.json<AudienceSummary>("GET", `${BASE}/audience`);
		expect(before.status).toBe(200);
		expect(before.body).toMatchObject({
			enabled: true,
			masked: true,
			maxPicks: 2,
			totalBallots: 0,
			topProjects: [],
		});

		const tooMany = await pub.json("POST", `${BASE}/ballots`, { projectIds: [p1.id, p2.id, p3.id] });
		expect(tooMany.status).toBe(400);
		const dup = await pub.json("POST", `${BASE}/ballots`, { projectIds: [p1.id, p1.id] });
		expect(dup.status).toBe(400);
		const unknown = await pub.json("POST", `${BASE}/ballots`, { projectIds: ["prj_does_not_exist"] });
		expect(unknown.status).toBe(400);
		const withdrawn = await pub.json("POST", `${BASE}/ballots`, { projectIds: [p1.id, p3.id] });
		expect(withdrawn.status).toBe(400);

		const ballot = await pub.json<{ projectIds: string[]; voterFingerprint: string }>(
			"POST",
			`${BASE}/ballots`,
			{
				projectIds: [p1.id, p2.id],
			},
		);
		expect(ballot.status).toBe(201);
		expect(ballot.body.projectIds).toEqual([p1.id, p2.id]);
		expect(ballot.body.voterFingerprint).toMatch(/^[0-9a-f]{64}$/);
		expect(pub.cookies.get("sj_voter")).toBeTruthy();
		// raw voter token is never stored
		const stored = await dbAll<{ voter_fingerprint_hash: string }>(
			h.db,
			"SELECT voter_fingerprint_hash FROM ballots WHERE event_id = ?",
			eventId,
		);
		expect(stored.every((r) => r.voter_fingerprint_hash !== pub.cookies.get("sj_voter"))).toBe(true);

		// same device cannot vote twice
		const again = await pub.json("POST", `${BASE}/ballots`, { projectIds: [p2.id] });
		expect(again.status).toBe(409);

		// a second voter with a different IP votes for p1 only
		const voter2 = h.client("198.51.100.5");
		const ballot2 = await voter2.json("POST", `${BASE}/ballots`, { projectIds: [p1.id] });
		expect(ballot2.status).toBe(201);

		const masked = await pub.json<AudienceSummary>("GET", `${BASE}/audience`);
		expect(masked.body).toMatchObject({
			masked: true,
			totalBallots: 2,
			distinctVoters: 2,
			topProjects: [],
		});

		const live = await org.json<AudienceSummary>("GET", `${BASE}/audience`);
		expect(live.body.masked).toBe(false);
		expect(live.body.totalBallots).toBe(2);
		expect(live.body.topProjects[0]).toEqual({ projectId: p1.id, votes: 2 });
		expect(live.body.topProjects[1]).toEqual({ projectId: p2.id, votes: 1 });
	});

	it("auth: organizer login (PBKDF2), logout revokes session in D1 and clears cookie, recovery token redeems once", async () => {
		const fresh = h.client("198.51.100.20");
		const wrong = await fresh.json("POST", `${BASE}/auth/login`, {
			email: "lead@harbor.example",
			password: "definitely-not-it",
		});
		expect(wrong.status).toBe(401);
		expect(wrong.body).toMatchObject({ code: "unauthorized" });
		expect(fresh.cookies.get("sj_session")).toBeUndefined();

		const login = await fresh.json<SessionInfo>("POST", `${BASE}/auth/login`, {
			email: "LEAD@harbor.example",
			password: "harbor-secret-passphrase",
		});
		expect(login.status).toBe(200);
		expect(login.body).toMatchObject({
			authenticated: true,
			role: "organizer",
			isDemoSession: false,
		});
		const tokenBeforeLogout = fresh.cookies.get("sj_session") ?? "";
		expect(tokenBeforeLogout).toBeTruthy();

		// can act as organizer
		expect((await fresh.json("GET", `${BASE}/diagnostics`)).status).toBe(200);

		const logout = await fresh.json<{ ok: boolean }>("POST", `${BASE}/auth/logout`, {});
		expect(logout.status).toBe(200);
		expect(logout.body.ok).toBe(true);
		expect(fresh.cookies.get("sj_session")).toBeUndefined();
		// replaying the old cookie value no longer authenticates
		const replay = await h.dispatch(`http://localhost${BASE}/session`, {
			method: "GET",
			headers: { cookie: `sj_session=${tokenBeforeLogout}` },
		});
		const replayBody = (await replay.json()) as SessionInfo;
		expect(replayBody).toMatchObject({ authenticated: false, role: "public" });
		const revoked = await dbFirst<{ n: number }>(
			h.db,
			"SELECT COUNT(*) AS n FROM sessions WHERE event_id = ? AND revoked_at IS NOT NULL",
			eventId,
		);
		expect(Number(revoked?.n)).toBeGreaterThanOrEqual(1);

		// recovery token (from creation) on a fresh client -> organizer session; single-use
		const recovered = h.client("198.51.100.21");
		const redeemRecovery = await recovered.json<SessionInfo>("POST", `${BASE}/auth/redeem`, {
			token: recoveryToken,
		});
		expect(redeemRecovery.status).toBe(200);
		expect(redeemRecovery.body.role).toBe("organizer");
		const reuseRecovery = await h.client("198.51.100.22").json("POST", `${BASE}/auth/redeem`, {
			token: recoveryToken,
		});
		expect(reuseRecovery.status).toBe(409);

		// demo controls are forbidden on a real event (even for organizer)
		expect((await org.json("POST", `${BASE}/demo/role`, { role: "judge" })).status).toBe(403);
		expect((await org.json("POST", `${BASE}/demo/reset`, {})).status).toBe(403);
	});

	it("publishing the event makes rankings and audience results public", async () => {
		const published = await org.json<EventDetail>("PATCH", `${BASE}/phase`, { phase: "published" });
		expect(published.status).toBe(200);
		expect(published.body.phase).toBe("published");

		const pubRank = await pub.json<RatingsResult>("GET", `${BASE}/rankings`);
		expect(pubRank.status).toBe(200);
		expect(pubRank.body.entries).toHaveLength(3);
		const pubAudience = await pub.json<AudienceSummary>("GET", `${BASE}/audience`);
		expect(pubAudience.body.masked).toBe(false);
		expect(pubAudience.body.topProjects.length).toBeGreaterThan(0);

		// project mutations are locked now that we're past submissions
		expect((await team.json("PATCH", `${BASE}/projects/${p1.id}`, { tagline: "late" })).status).toBe(
			409,
		);
	});
});
