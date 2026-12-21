/**
 * Shared fixture: builds a realistic real (non-demo) event on local D1 with
 * an organizer, two judges, a team that owns one project, and a second project.
 */
import type { SessionInfo } from "../../src/core/api";
import type { ApiClient, Harness } from "./harness";

export interface FixtureOptions {
	slug: string;
	name?: string;
	phase?: "registration" | "submissions" | "judging" | "deliberation" | "published";
	resultsPublic?: boolean;
	audienceEnabled?: boolean;
	audienceMaxPicks?: number;
	ownerEmail?: string;
	ownerPassword?: string;
}

export interface EventFixture {
	slug: string;
	base: string;
	eventId: string;
	t1: string;
	t2: string;
	org: ApiClient;
	team: ApiClient;
	judge: ApiClient;
	judge2: ApiClient;
	pub: ApiClient;
	judgeId: string;
	judge2Id: string;
	p1Id: string;
	p2Id: string;
	orgEmail: string;
	orgPassword: string;
	recoveryToken: string;
}

export async function createFixture(h: Harness, opts: FixtureOptions): Promise<EventFixture> {
	const slug = opts.slug;
	const base = `/api/events/${slug}`;
	const orgEmail = opts.ownerEmail ?? `org@${slug}.example`;
	const orgPassword = opts.ownerPassword ?? `${slug}-organizer-password`;
	const org = h.client("198.51.100.101");
	const team = h.client("198.51.100.102");
	const judge = h.client("198.51.100.103");
	const judge2 = h.client("198.51.100.104");
	const pub = h.client("198.51.100.105");

	const created = await org.json<{
		id?: string;
		slug: string;
		tracks: Array<{ id: string }>;
		recoveryToken: string;
	}>("POST", "/api/events", {
		slug,
		name: opts.name ?? `Event ${slug}`,
		description: "Fixture event",
		organizerName: "Fixture Organizer",
		organizerEmail: orgEmail,
		organizerPassword: orgPassword,
		tracks: [
			{ name: "Track One", color: "#2563EB" },
			{ name: "Track Two", color: "#DB2777" },
		],
		audienceEnabled: opts.audienceEnabled ?? true,
		audienceMaxPicks: opts.audienceMaxPicks ?? 3,
	});
	if (created.status !== 201) throw new Error(`fixture: create event failed (${created.status})`);
	const t1 = created.body.tracks[0]?.id ?? "";
	const t2 = created.body.tracks[1]?.id ?? "";

	// Two active projects owned by nobody yet.
	const mk1 = await org.json<{ id: string }>("POST", `${base}/projects`, {
		title: "Alpha Project",
		tagline: "First fixture project",
		trackIds: [t1],
	});
	if (mk1.status !== 201) throw new Error(`fixture: create p1 failed (${mk1.status})`);
	const mk2 = await org.json<{ id: string }>("POST", `${base}/projects`, {
		title: "Beta Project",
		tagline: "Second fixture project",
		trackIds: [t1, t2],
	});
	if (mk2.status !== 201) throw new Error(`fixture: create p2 failed (${mk2.status})`);
	const p1Id = mk1.body.id;
	const p2Id = mk2.body.id;

	// Team invite bound to p1, redeemed.
	const teamInvite = await org.json<{ token: string }>("POST", `${base}/invites`, {
		role: "team",
		label: "Alpha Team",
		projectId: p1Id,
	});
	if (teamInvite.status !== 201)
		throw new Error(`fixture: team invite failed (${teamInvite.status})`);
	const teamSession = await team.json<SessionInfo>("POST", `${base}/auth/redeem`, {
		token: teamInvite.body.token,
	});
	if (teamSession.status !== 200)
		throw new Error(`fixture: team redeem failed (${teamSession.status})`);

	// Two judge invites.
	const j1Invite = await org.json<{ token: string }>("POST", `${base}/invites`, {
		role: "judge",
		label: "Judge One",
	});
	const j1 = await judge.json<SessionInfo>("POST", `${base}/auth/redeem`, {
		token: j1Invite.body.token,
	});
	if (j1.status !== 200 || !j1.body.judgeId)
		throw new Error(`fixture: judge 1 redeem failed (${j1.status})`);
	const judgeId = j1.body.judgeId;

	const j2Invite = await org.json<{ token: string }>("POST", `${base}/invites`, {
		role: "judge",
		label: "Judge Two",
	});
	const j2 = await judge2.json<SessionInfo>("POST", `${base}/auth/redeem`, {
		token: j2Invite.body.token,
	});
	if (j2.status !== 200 || !j2.body.judgeId)
		throw new Error(`fixture: judge 2 redeem failed (${j2.status})`);
	const judge2Id = j2.body.judgeId;

	if (opts.resultsPublic) {
		const res = await org.json("PATCH", `${base}/settings`, { resultsPublic: true });
		if (res.status !== 200) throw new Error(`fixture: settings failed (${res.status})`);
	}
	if (opts.phase && opts.phase !== "registration") {
		const res = await org.json("PATCH", `${base}/phase`, { phase: opts.phase });
		if (res.status !== 200) throw new Error(`fixture: phase change failed (${res.status})`);
	}

	const row = await h.db
		.prepare("SELECT id FROM events WHERE slug = ?")
		.bind(slug)
		.first<{ id: string }>();
	if (!row) throw new Error("fixture: event row missing");

	return {
		slug,
		base,
		eventId: row.id,
		t1,
		t2,
		org,
		team,
		judge,
		judge2,
		pub,
		judgeId,
		judge2Id,
		p1Id,
		p2Id,
		orgEmail,
		orgPassword,
		recoveryToken: created.body.recoveryToken,
	};
}
