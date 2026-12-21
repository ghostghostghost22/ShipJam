import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { StorageLike } from "../../src/client/lib/demoAdapter";
import { DemoLocalAdapter } from "../../src/client/lib/demoAdapter";
import type { UserRole } from "../../src/core/api";
import { ApiError } from "../../src/core/api";
import { createFixture, type EventFixture } from "./fixtures";
import { type ApiClient, createHarness, type Harness } from "./harness";

const DEMO_SLUG = "northstar-2026";
const ROLES: UserRole[] = ["public", "team", "judge", "organizer"];

function memoryStore(): StorageLike {
	const m = new Map<string, string>();
	return {
		getItem: (k) => m.get(k) ?? null,
		setItem: (k, v) => {
			m.set(k, v);
		},
		removeItem: (k) => {
			m.delete(k);
		},
	};
}

function makeAdapter(): DemoLocalAdapter {
	let tick = 0;
	return new DemoLocalAdapter({
		storage: memoryStore(),
		now: () =>
			`2026-11-14T21:${String(Math.floor(tick / 60) % 60).padStart(2, "0")}:${String(tick++ % 60).padStart(2, "0")}.000Z`,
	});
}

async function aOutcome(fn: () => Promise<unknown>): Promise<string> {
	try {
		await fn();
		return "ok";
	} catch (e) {
		if (e instanceof ApiError) return `${e.status}:${e.code}`;
		throw e;
	}
}

interface JsonRes<T = unknown> {
	status: number;
	body: T;
}

async function wOutcome(fn: () => Promise<JsonRes>): Promise<string> {
	const res = await fn();
	if (res.status < 300) return "ok";
	const code = (res.body as { code?: string } | undefined)?.code ?? "?";
	return `${res.status}:${code}`;
}

interface Visibility {
	ownCoiVisible: boolean;
	otherCoiVisible: boolean;
	judgeEmailVisible: boolean;
	judgeCoiVisible: boolean;
	judgeExcludedVisible: boolean;
}

type Matrix = Record<string, string | boolean>;

/**
 * Runs the same RBAC scenario against DemoLocalAdapter for one role and returns
 * a normalized outcome map (ok | "<status>:<code>" | booleans).
 */
async function adapterMatrix(role: UserRole): Promise<Matrix> {
	const api = makeAdapter();
	// Set up as organizer: tag one project as "own" (the one the team will own) and another as "other".
	await api.switchDemoRole(DEMO_SLUG, "organizer");
	const initial = await api.getEventBundle(DEMO_SLUG);
	if (initial.notModified) throw new Error("expected bundle");
	const own = initial.bundle.projects[0];
	const other = initial.bundle.projects[1];
	if (!own || !other) throw new Error("seed missing projects");
	await api.updateProject(DEMO_SLUG, own.id, { coiTags: ["Own Lab"] });
	await api.updateProject(DEMO_SLUG, other.id, { coiTags: ["Other Lab"] });

	// Switch into the role under test.
	await api.switchDemoRole(
		DEMO_SLUG,
		role,
		role === "team" ? own.id : role === "judge" ? initial.bundle.judges[0]?.id : undefined,
	);
	const session = await api.getSession(DEMO_SLUG);
	const ownId = role === "team" ? (session.teamProjectId ?? own.id) : own.id;

	const m: Matrix = {};
	m.sessionRole = session.role;

	// ── Bundle + visibility ──
	const bundleRes = await api.getEventBundle(DEMO_SLUG);
	if (bundleRes.notModified) throw new Error("expected bundle");
	const bundle = bundleRes.bundle;
	m.bundle = "ok";
	const ownProj = bundle.projects.find((p) => p.id === ownId);
	const otherProj = bundle.projects.find((p) => p.id === other.id);
	const anyJudge = bundle.judges[0];
	const vis: Visibility = {
		ownCoiVisible: ownProj?.coiTags !== undefined,
		otherCoiVisible: otherProj?.coiTags !== undefined,
		judgeEmailVisible: anyJudge?.email !== undefined,
		judgeCoiVisible: anyJudge?.coiTags !== undefined,
		judgeExcludedVisible: anyJudge?.excludedProjectIds !== undefined,
	};
	m.vis = JSON.stringify(vis);

	// ── Organizer-only reads/exports ──
	m.rankingsBefore = await aOutcome(() => api.getRankings(DEMO_SLUG));
	m.diagnostics = await aOutcome(() => api.getDiagnostics(DEMO_SLUG));
	m.audit = await aOutcome(() => api.getAuditLogs(DEMO_SLUG));
	m.exportRankings = await aOutcome(() => api.exportRankingsCsv(DEMO_SLUG));
	m.exportComparisons = await aOutcome(() => api.exportComparisonsCsv(DEMO_SLUG));
	m.exportWinners = await aOutcome(() => api.exportWinnersMarkdown(DEMO_SLUG));
	m.listJudges = await aOutcome(() => api.listJudges(DEMO_SLUG));
	m.createInvite = await aOutcome(() =>
		api.createInvite(DEMO_SLUG, { role: "judge", label: "Parity Invite" }),
	);

	// ── Organizer-only mutations ──
	m.updateSettings = await aOutcome(() =>
		api.updateEventSettings(DEMO_SLUG, { description: "parity" }),
	);
	m.updatePhase = await aOutcome(() => api.updateEventPhase(DEMO_SLUG, "judging"));
	m.updateFloorLayout = await aOutcome(() =>
		api.updateFloorLayout(DEMO_SLUG, {
			width: 1000,
			height: 600,
			zones: [{ id: "z1", label: "Stage", kind: "stage", x: 0, y: 0, width: 100, height: 100 }],
		}),
	);

	// ── Judging ──
	const pairRes = await api.getNextPair(DEMO_SLUG).catch((e: unknown) => e);
	let pairA: string | undefined;
	let pairB: string | undefined;
	if (pairRes instanceof ApiError) {
		m.nextPair = `${pairRes.status}:${pairRes.code}`;
	} else {
		m.nextPair = "ok";
		const pair = (pairRes as { pair: { projectAId: string; projectBId: string } | null }).pair;
		pairA = pair?.projectAId;
		pairB = pair?.projectBId;
	}
	m.submitComparison = await aOutcome(() =>
		api.submitComparison(DEMO_SLUG, {
			projectAId: pairA ?? own.id,
			projectBId: pairB ?? other.id,
			decision: "win_a",
		}),
	);
	const pairProjectA = pairA ?? own.id;
	m.saveRubric = await aOutcome(() =>
		api.saveRubricScore(DEMO_SLUG, { projectId: pairProjectA, scores: { impact: 7 } }),
	);
	let comparisonsRes: Awaited<ReturnType<DemoLocalAdapter["listComparisons"]>> | ApiError;
	try {
		comparisonsRes = await api.listComparisons(DEMO_SLUG);
	} catch (e) {
		if (!(e instanceof ApiError)) throw e;
		comparisonsRes = e;
	}
	if (comparisonsRes instanceof ApiError) {
		m.listComparisons = `${comparisonsRes.status}:${comparisonsRes.code}`;
	} else {
		m.listComparisons = "ok";
		m.comparisonsOwnOnly = comparisonsRes.every((c) => c.judgeId === session.judgeId);
	}

	// ── Audience ──
	m.castBallot = await aOutcome(() => api.castBallot(DEMO_SLUG, [own.id]));
	m.castBallotAgain = await aOutcome(() => api.castBallot(DEMO_SLUG, [other.id]));
	const audBefore = await api.getAudienceSummary(DEMO_SLUG);
	m.audienceMaskedBefore = String(audBefore.masked);

	// ── Flip results public (organizer only) then re-read as the role ──
	m.publishResults = await aOutcome(() =>
		api.updateEventSettings(DEMO_SLUG, { resultsPublic: true }),
	);
	m.rankingsAfter = await aOutcome(() => api.getRankings(DEMO_SLUG));
	const audAfter = await api.getAudienceSummary(DEMO_SLUG);
	m.audienceMaskedAfter = String(audAfter.masked);

	return m;
}

/** Same scenario against the real Worker + D1 for one role. */
async function workerMatrix(role: UserRole, fx: EventFixture): Promise<Matrix> {
	const base = fx.base;
	const c: ApiClient =
		role === "organizer" ? fx.org : role === "team" ? fx.team : role === "judge" ? fx.judge : fx.pub;

	// Setup as organizer: tag the team-owned project "Own Lab" and the other "Other Lab".
	expect(
		(await fx.org.json("PATCH", `${base}/projects/${fx.p1Id}`, { coiTags: ["Own Lab"] })).status,
	).toBe(200);
	expect(
		(await fx.org.json("PATCH", `${base}/projects/${fx.p2Id}`, { coiTags: ["Other Lab"] })).status,
	).toBe(200);
	const session = (
		await c.json<{ role: string; judgeId: string | null; teamProjectId: string | null }>(
			"GET",
			`${base}/session`,
		)
	).body;
	const ownId = role === "team" ? (session.teamProjectId ?? fx.p1Id) : fx.p1Id;

	const m: Matrix = {};
	m.sessionRole = session.role;

	// ── Bundle + visibility ──
	const bundleRes = await c.json<{
		projects: Array<{ id: string; coiTags?: string[] }>;
		judges: Array<{ email?: string; coiTags?: string[]; excludedProjectIds?: string[] }>;
	}>("GET", base);
	m.bundle =
		bundleRes.status === 200
			? "ok"
			: `${bundleRes.status}:${(bundleRes.body as { code?: string }).code}`;
	const ownProj = bundleRes.body.projects.find((p) => p.id === ownId);
	const otherProj = bundleRes.body.projects.find((p) => p.id === fx.p2Id);
	const anyJudge = bundleRes.body.judges[0];
	const vis: Visibility = {
		ownCoiVisible: role === "team" ? ownProj?.coiTags !== undefined : ownProj?.coiTags !== undefined,
		otherCoiVisible: otherProj?.coiTags !== undefined,
		judgeEmailVisible: anyJudge?.email !== undefined,
		judgeCoiVisible: anyJudge?.coiTags !== undefined,
		judgeExcludedVisible: anyJudge?.excludedProjectIds !== undefined,
	};
	m.vis = JSON.stringify(vis);

	// ── Organizer-only reads/exports ──
	m.rankingsBefore = await wOutcome(() => c.json("GET", `${base}/rankings`));
	m.diagnostics = await wOutcome(() => c.json("GET", `${base}/diagnostics`));
	m.audit = await wOutcome(() => c.json("GET", `${base}/audit`));
	m.exportRankings = await wOutcome(() => c.json("GET", `${base}/exports/rankings.csv`));
	m.exportComparisons = await wOutcome(() => c.json("GET", `${base}/exports/comparisons.csv`));
	m.exportWinners = await wOutcome(() => c.json("GET", `${base}/exports/winners.md`));
	m.listJudges = await wOutcome(() => c.json("GET", `${base}/judges`));
	m.createInvite = await wOutcome(() =>
		c.json("POST", `${base}/invites`, { role: "judge", label: "Parity Invite" }),
	);

	// ── Organizer-only mutations ──
	m.updateSettings = await wOutcome(() =>
		c.json("PATCH", `${base}/settings`, { description: "parity" }),
	);
	m.updatePhase = await wOutcome(() => c.json("PATCH", `${base}/phase`, { phase: "judging" }));
	m.updateFloorLayout = await wOutcome(() =>
		c.json("PUT", `${base}/floor-layout`, {
			width: 1000,
			height: 600,
			zones: [{ id: "z1", label: "Stage", kind: "stage", x: 0, y: 0, width: 100, height: 100 }],
		}),
	);

	// ── Judging ──
	const pairRes = await c.json<{ pair: { projectAId: string; projectBId: string } | null }>(
		"GET",
		`${base}/judging/next-pair`,
	);
	let pairA: string | undefined;
	let pairB: string | undefined;
	if (pairRes.status === 200) {
		m.nextPair = "ok";
		pairA = pairRes.body.pair?.projectAId;
		pairB = pairRes.body.pair?.projectBId;
	} else {
		m.nextPair = `${pairRes.status}:${(pairRes.body as unknown as { code?: string }).code}`;
	}
	m.submitComparison = await wOutcome(() =>
		c.json("POST", `${base}/comparisons`, {
			projectAId: pairA ?? fx.p1Id,
			projectBId: pairB ?? fx.p2Id,
			decision: "win_a",
		}),
	);
	m.saveRubric = await wOutcome(() =>
		c.json("PUT", `${base}/rubrics`, { projectId: pairA ?? fx.p1Id, scores: { impact: 7 } }),
	);
	const comparisonsRes = await c.json<Array<{ judgeId: string }>>("GET", `${base}/comparisons`);
	if (comparisonsRes.status === 200) {
		m.listComparisons = "ok";
		m.comparisonsOwnOnly = comparisonsRes.body.every((cmp) => cmp.judgeId === session.judgeId);
	} else {
		m.listComparisons = `${comparisonsRes.status}:${(comparisonsRes.body as unknown as { code?: string }).code}`;
	}

	// ── Audience ──
	m.castBallot = await wOutcome(() => c.json("POST", `${base}/ballots`, { projectIds: [ownId] }));
	m.castBallotAgain = await wOutcome(() =>
		c.json("POST", `${base}/ballots`, { projectIds: [fx.p2Id] }),
	);
	const audBefore = await c.json<{ masked: boolean }>("GET", `${base}/audience`);
	m.audienceMaskedBefore = String(audBefore.body.masked);

	// ── Flip results public (organizer only) then re-read as the role ──
	m.publishResults = await wOutcome(() =>
		c.json("PATCH", `${base}/settings`, { resultsPublic: true }),
	);
	m.rankingsAfter = await wOutcome(() => c.json("GET", `${base}/rankings`));
	const audAfter = await c.json<{ masked: boolean }>("GET", `${base}/audience`);
	m.audienceMaskedAfter = String(audAfter.body.masked);

	return m;
}

describe("DemoLocalAdapter vs Worker RBAC parity", () => {
	let h: Harness;

	beforeAll(async () => {
		h = await createHarness();
	});
	afterAll(async () => {
		await h.dispose();
	});

	for (const role of ROLES) {
		it(`role "${role}": identical access outcomes in demo adapter and Worker+D1`, async () => {
			const fx = await createFixture(h, { slug: `parity-${role}`, phase: "judging" });
			const [demo, worker] = await Promise.all([adapterMatrix(role), workerMatrix(role, fx)]);

			// Every key exercised in one must exist in the other.
			expect(Object.keys(demo).sort()).toEqual(Object.keys(worker).sort());
			for (const key of Object.keys(demo)) {
				expect(
					worker[key],
					`role=${role} op=${key} (adapter=${String(demo[key])}, worker=${String(worker[key])})`,
				).toEqual(demo[key]);
			}

			// Role-specific expectations (guards against the matrix being trivially equal but wrong).
			const expectOk = role === "organizer";
			expect(demo.sessionRole).toBe(role);
			expect(demo.rankingsBefore).toBe(expectOk ? "ok" : "403:forbidden");
			expect(demo.diagnostics).toBe(expectOk ? "ok" : "403:forbidden");
			expect(demo.audit).toBe(expectOk ? "ok" : "403:forbidden");
			expect(demo.exportRankings).toBe(expectOk ? "ok" : "403:forbidden");
			expect(demo.exportComparisons).toBe(expectOk ? "ok" : "403:forbidden");
			expect(demo.exportWinners).toBe(expectOk ? "ok" : "403:forbidden");
			expect(demo.listJudges).toBe(expectOk ? "ok" : "403:forbidden");
			expect(demo.createInvite).toBe(expectOk ? "ok" : "403:forbidden");
			expect(demo.updateSettings).toBe(expectOk ? "ok" : "403:forbidden");
			expect(demo.updatePhase).toBe(expectOk ? "ok" : "403:forbidden");
			expect(demo.updateFloorLayout).toBe(expectOk ? "ok" : "403:forbidden");
			expect(demo.publishResults).toBe(expectOk ? "ok" : "403:forbidden");
			expect(demo.nextPair).toBe(role === "judge" || role === "organizer" ? "ok" : "403:forbidden");
			expect(demo.submitComparison).toBe(
				role === "judge" || role === "organizer" ? "ok" : "403:forbidden",
			);
			expect(demo.saveRubric).toBe(role === "judge" || role === "organizer" ? "ok" : "403:forbidden");
			expect(demo.listComparisons).toBe(
				role === "judge" || role === "organizer" ? "ok" : "403:forbidden",
			);
			if (role === "judge") expect(demo.comparisonsOwnOnly).toBe(true);
			expect(demo.castBallot).toBe("ok");
			expect(demo.castBallotAgain).toBe("409:conflict");
			expect(demo.audienceMaskedBefore).toBe(role === "organizer" ? "false" : "true");
			// Only the organizer's publish succeeds; non-organizers stay forbidden/masked.
			expect(demo.rankingsAfter).toBe(expectOk ? "ok" : "403:forbidden");
			expect(demo.audienceMaskedAfter).toBe(role === "organizer" ? "false" : "true");

			// Visibility parity (also asserted explicitly for the role under test).
			const vis = JSON.parse(String(demo.vis)) as Visibility;
			expect(vis.ownCoiVisible, `${role} own COI`).toBe(role === "organizer" || role === "team");
			expect(vis.otherCoiVisible, `${role} other COI`).toBe(role === "organizer");
			expect(vis.judgeEmailVisible, `${role} judge email`).toBe(role === "organizer");
			expect(vis.judgeCoiVisible, `${role} judge COI`).toBe(role === "organizer");
			expect(vis.judgeExcludedVisible, `${role} judge exclusions`).toBe(role === "organizer");
		});
	}
});
