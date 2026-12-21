import { describe, expect, it } from "vitest";
import type { StorageLike } from "../../src/client/lib/demoAdapter";
import { DemoLocalAdapter } from "../../src/client/lib/demoAdapter";
import { ApiError } from "../../src/core/api";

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

function makeAdapter() {
	let tick = 0;
	return new DemoLocalAdapter({
		storage: memoryStore(),
		// Starts after the seed's 2-hour judging window so new audit entries sort newest-first.
		now: () =>
			`2026-11-14T20:${String(Math.floor(tick / 60) % 60).padStart(2, "0")}:${String(tick++ % 60).padStart(2, "0")}.000Z`,
	});
}

const SLUG = "northstar-2026";

describe("DemoLocalAdapter lifecycle", () => {
	it("system status & list events", async () => {
		const api = makeAdapter();
		const st = await api.getSystemStatus();
		expect(st.ok).toBe(true);
		expect(st.service).toBe("shipjam");
		expect(st.mode).toBe("demo");
		expect(st.integrations).toEqual({ resend: false, discord: false, r2: false });
		const events = await api.listEvents();
		expect(events.map((e) => e.slug)).toContain(SLUG);
	});

	it("ETag/version: notModified true when unchanged, false + bumped version after mutation", async () => {
		const api = makeAdapter();
		const first = await api.getEventBundle(SLUG);
		expect(first.notModified).toBe(false);
		if (first.notModified) throw new Error("expected bundle");
		const v = first.bundle.serverVersion;
		expect(v).toBe(1);
		const same = await api.getEventBundle(SLUG, { ifVersion: v });
		expect(same).toEqual({ notModified: true, version: v });
		await api.switchDemoRole(SLUG, "organizer");
		await api.updateEventSettings(SLUG, { description: "Updated by test" });
		const changed = await api.getEventBundle(SLUG, { ifVersion: v });
		expect(changed.notModified).toBe(false);
		if (!changed.notModified) expect(changed.bundle.serverVersion).toBe(v + 1);
	});

	it("bundle sanitization: public gets no judge emails/coi tags; organizer does", async () => {
		const api = makeAdapter();
		const pub = await api.getEventBundle(SLUG);
		if (pub.notModified) throw new Error("expected bundle");
		for (const j of pub.bundle.judges) {
			expect(j.email).toBeUndefined();
			expect(j.coiTags).toBeUndefined();
		}
		for (const p of pub.bundle.projects) expect(p.coiTags).toBeUndefined();
		await api.switchDemoRole(SLUG, "organizer");
		const org = await api.getEventBundle(SLUG, { ifVersion: 0 });
		if (org.notModified) throw new Error("expected bundle");
		for (const j of org.bundle.judges) expect(j.email).toMatch(/@northstar-demo\.example$/);
		for (const p of org.bundle.projects) expect(Array.isArray(p.coiTags)).toBe(true);
	});

	it("RBAC: public cannot mutate phase/settings, read diagnostics/audit, or list comparisons", async () => {
		const api = makeAdapter();
		await expect(api.updateEventPhase(SLUG, "published")).rejects.toMatchObject({ status: 403 });
		await expect(api.getDiagnostics(SLUG)).rejects.toMatchObject({ status: 403 });
		await expect(api.getAuditLogs(SLUG)).rejects.toMatchObject({ status: 403 });
		await expect(api.listComparisons(SLUG)).rejects.toMatchObject({ status: 403 });
		await expect(api.exportRankingsCsv(SLUG)).rejects.toMatchObject({ status: 403 });
		await expect(api.createInvite(SLUG, { role: "judge" })).rejects.toMatchObject({ status: 403 });
		await expect(api.toggleJudgeCheckIn(SLUG, "j-devon", true)).rejects.toMatchObject({
			status: 403,
		});
		await expect(api.createProject(SLUG, { title: "Nope" })).rejects.toMatchObject({ status: 403 });
	});

	it("rankings gating (anti-anchoring): blocked for public/team/judge while judging & resultsPublic=false; visible after publish or toggle", async () => {
		const api = makeAdapter();
		await expect(api.getRankings(SLUG)).rejects.toMatchObject({ status: 403 });
		await api.switchDemoRole(SLUG, "judge", "j-maya");
		await expect(api.getRankings(SLUG)).rejects.toMatchObject({ status: 403 });
		await api.switchDemoRole(SLUG, "team", "p01");
		await expect(api.getRankings(SLUG)).rejects.toMatchObject({ status: 403 });
		// organizer always sees rankings
		await api.switchDemoRole(SLUG, "organizer");
		const r = await api.getRankings(SLUG);
		expect(r.entries.length).toBe(16);
		// resultsPublic opens them for everyone
		await api.updateEventSettings(SLUG, { resultsPublic: true });
		await api.switchDemoRole(SLUG, "public");
		const pub = await api.getRankings(SLUG);
		expect(pub.entries.length).toBe(16);
		// toggling back off re-blocks until the event is published
		await api.switchDemoRole(SLUG, "organizer");
		await api.updateEventSettings(SLUG, { resultsPublic: false });
		await api.switchDemoRole(SLUG, "judge", "j-maya");
		await expect(api.getRankings(SLUG)).rejects.toMatchObject({ status: 403 });
		await api.switchDemoRole(SLUG, "organizer");
		await api.updateEventPhase(SLUG, "published");
		await api.switchDemoRole(SLUG, "public");
		const published = await api.getRankings(SLUG);
		expect(published.entries.length).toBe(16);
	});

	it("bundle COI visibility: team sees coiTags only on its own project; public and other teams never do", async () => {
		const api = makeAdapter();
		await api.switchDemoRole(SLUG, "team", "p01");
		const own = await api.getEventBundle(SLUG);
		if (own.notModified) throw new Error("expected bundle");
		expect(own.bundle.projects.find((p) => p.id === "p01")?.coiTags).toBeDefined();
		for (const p of own.bundle.projects.filter((x) => x.id !== "p01")) {
			expect(p.coiTags).toBeUndefined();
		}
		await api.switchDemoRole(SLUG, "team", "p02");
		const other = await api.getEventBundle(SLUG);
		if (other.notModified) throw new Error("expected bundle");
		expect(other.bundle.projects.find((p) => p.id === "p01")?.coiTags).toBeUndefined();
		expect(other.bundle.projects.find((p) => p.id === "p02")?.coiTags).toBeDefined();
		await api.switchDemoRole(SLUG, "public");
		const pub = await api.getEventBundle(SLUG);
		if (pub.notModified) throw new Error("expected bundle");
		for (const p of pub.bundle.projects) expect(p.coiTags).toBeUndefined();
	});

	it("loginOrganizer: demo organizer credentials work for northstar only; wrong password rejected", async () => {
		const api = makeAdapter();
		await expect(
			api.loginOrganizer(SLUG, {
				email: "organizer@northstar-demo.example",
				password: "wrong-password",
			}),
		).rejects.toMatchObject({ status: 401 });
		const session = await api.loginOrganizer(SLUG, {
			email: "organizer@northstar-demo.example",
			password: "northstar-demo",
		});
		expect(session.role).toBe("organizer");
		expect(session.authenticated).toBe(true);
		expect((await api.getSession(SLUG)).role).toBe("organizer");
	});

	it("createEvent: accepts organizer email/password + tracks and returns a one-time recovery token", async () => {
		const api = makeAdapter();
		const ev = await api.createEvent({
			slug: "tracked-hack",
			name: "Tracked Hack",
			organizerEmail: "lead@tracked.example",
			organizerPassword: "correct-horse-battery",
			tracks: [{ name: "AI", color: "#2563EB" }, { name: "Climate" }],
		});
		expect(ev.recoveryToken).toBeTruthy();
		expect(ev.tracks.map((t) => t.name)).toEqual(["AI", "Climate"]);
		expect(ev.isDemo).toBe(true);
		await expect(
			api.createEvent({ slug: "bad-track", name: "Bad", tracks: [{ name: "" }] }),
		).rejects.toMatchObject({ status: 400 });
	});

	it("judge: COI violation rejected, self-pair rejected, undo only own, never deletes history", async () => {
		const api = makeAdapter();
		await api.switchDemoRole(SLUG, "judge", "j-maya");
		// j-maya has coi "cs-society" -> p02 (Tabula Rasa Tutors) is a COI project
		await expect(
			api.submitComparison(SLUG, { projectAId: "p02", projectBId: "p01", decision: "win_a" }),
		).rejects.toMatchObject({ status: 409 });
		await expect(
			api.submitComparison(SLUG, { projectAId: "p01", projectBId: "p01", decision: "win_a" }),
		).rejects.toBeInstanceOf(ApiError);
		// valid vote
		const c = await api.submitComparison(SLUG, {
			projectAId: "p01",
			projectBId: "p03",
			decision: "win_a",
			durationMs: 30000,
		});
		expect(c.supersededBy).toBeNull();
		// another judge cannot undo j-maya's vote
		await api.switchDemoRole(SLUG, "judge", "j-eli");
		await expect(api.undoComparison(SLUG, c.id)).rejects.toMatchObject({ status: 403 });
		// j-maya undoes own vote -> supersededBy set, history preserved
		await api.switchDemoRole(SLUG, "judge", "j-maya");
		const undone = await api.undoComparison(SLUG, c.id);
		expect(undone.supersededBy).toBeTruthy();
		const all = await api.listComparisons(SLUG, { includeSuperseded: true });
		expect(all.some((x) => x.id === c.id && x.supersededBy != null)).toBe(true);
		const active = await api.listComparisons(SLUG);
		expect(active.some((x) => x.id === c.id)).toBe(false);
		await expect(api.undoComparison(SLUG, c.id)).rejects.toMatchObject({ status: 409 });
	});

	it("judge cannot edit projects or read audit logs; getNextPair works while judging", async () => {
		const api = makeAdapter();
		await api.switchDemoRole(SLUG, "judge", "j-maya");
		await expect(api.updateProject(SLUG, "p01", { title: "Hacked" })).rejects.toMatchObject({
			status: 403,
		});
		await expect(api.getAuditLogs(SLUG)).rejects.toMatchObject({ status: 403 });
		const next = await api.getNextPair(SLUG);
		expect(next.reason).toBe("ok");
		expect(next.pair).not.toBeNull();
		// track filter respects multi-track membership
		const nextCivic = await api.getNextPair(SLUG, { trackId: "civic-campus" });
		expect(nextCivic.pair).not.toBeNull();
	});

	it("team: edits own project only during registration/submissions; 409 phase_locked after judging starts", async () => {
		const api = makeAdapter();
		await api.switchDemoRole(SLUG, "team", "p01");
		// judging phase -> locked
		await expect(api.updateProject(SLUG, "p01", { title: "New title" })).rejects.toMatchObject({
			status: 409,
		});
		// organizer moves back to submissions
		await api.switchDemoRole(SLUG, "organizer");
		await api.updateEventPhase(SLUG, "submissions");
		await api.switchDemoRole(SLUG, "team", "p01");
		const updated = await api.updateProject(SLUG, "p01", { title: "Roommate Roulette — v2" });
		expect(updated.title).toBe("Roommate Roulette — v2");
		// cannot edit someone else's project
		await expect(api.updateProject(SLUG, "p02", { title: "Not mine" })).rejects.toMatchObject({
			status: 403,
		});
	});

	it("URL allowlist: javascript:/data: rejected on project create and update", async () => {
		const api = makeAdapter();
		await api.switchDemoRole(SLUG, "organizer");
		await api.updateEventPhase(SLUG, "submissions");
		await expect(
			api.createProject(SLUG, { title: "X", url: "javascript:alert(1)" }),
		).rejects.toMatchObject({ status: 400 });
		await expect(
			api.createProject(SLUG, { title: "X", imageUrl: "data:text/html,hi" }),
		).rejects.toMatchObject({ status: 400 });
		await expect(api.updateProject(SLUG, "p01", { url: "vbscript:x" })).rejects.toMatchObject({
			status: 400,
		});
		const ok = await api.createProject(SLUG, {
			title: "Legit",
			url: "https://northstar-demo.example/new",
		});
		expect(ok.url).toBe("https://northstar-demo.example/new");
	});

	it("audience: max picks enforced, duplicate ballot blocked, masked summary until live", async () => {
		const api = makeAdapter();
		const summary = await api.getAudienceSummary(SLUG);
		expect(summary.masked).toBe(true);
		expect(summary.topProjects).toEqual([]);
		expect(summary.maxPicks).toBe(3);
		await expect(api.castBallot(SLUG, ["p01", "p02", "p03", "p04"])).rejects.toMatchObject({
			status: 400,
		});
		await expect(api.castBallot(SLUG, ["p01", "p01"])).rejects.toMatchObject({ status: 400 });
		const ballot = await api.castBallot(SLUG, ["p01", "p05", "p13"]);
		expect(ballot.projectIds).toHaveLength(3);
		await expect(api.castBallot(SLUG, ["p02"])).rejects.toMatchObject({ status: 409 });
		const after = await api.getAudienceSummary(SLUG);
		expect(after.totalBallots).toBe(summary.totalBallots + 1);
		// Worker parity: totalBallots mirrors the distinct-voter count.
		expect(after.totalBallots).toBe(after.distinctVoters);
		await api.switchDemoRole(SLUG, "organizer");
		const live = await api.getAudienceSummary(SLUG);
		expect(live.masked).toBe(false);
		expect(live.topProjects.length).toBeGreaterThan(0);
	});

	it("invites: plaintext token returned once; stored only as hash; redeem sets role once", async () => {
		const api = makeAdapter();
		await api.switchDemoRole(SLUG, "organizer");
		const created = await api.createInvite(SLUG, {
			role: "judge",
			judgeId: "j-devon",
			label: "Devon",
		});
		expect(created.token.length).toBeGreaterThan(8);
		expect(created.url).toBe(`https://northstar-demo.example/e/${SLUG}/join/${created.token}`);
		expect(created.invite).not.toHaveProperty("tokenHash");
		await api.logout(SLUG);
		const session = await api.redeemInvite(SLUG, created.token);
		expect(session.role).toBe("judge");
		expect(session.judgeId).toBe("j-devon");
		await api.logout(SLUG);
		await expect(api.redeemInvite(SLUG, created.token)).rejects.toMatchObject({ status: 409 });
		await expect(api.redeemInvite(SLUG, "bogus-token")).rejects.toMatchObject({ status: 404 });
	});

	it("phase transitions & organizer controls; exports are formula-safe", async () => {
		const api = makeAdapter();
		await api.switchDemoRole(SLUG, "organizer");
		await api.updateEventPhase(SLUG, "submissions");
		await api.updateProject(SLUG, "p03", { title: '=HYPERLINK("http://evil")' });
		await api.updateEventPhase(SLUG, "judging");
		const csv = await api.exportRankingsCsv(SLUG);
		expect(csv).toContain("'=HYPERLINK");
		const compCsv = await api.exportComparisonsCsv(SLUG);
		expect(compCsv.split("\r\n")[0]).toContain("judge,project_a");
		const md = await api.exportWinnersMarkdown(SLUG);
		expect(md).toContain("# Northstar Hack 2026 — Winners");
		expect(md).toContain("| Rank | Project | Elo | Comparisons |");
		const next = await api.toggleJudgeCheckIn(SLUG, "j-devon", true);
		expect(next.checkedIn).toBe(true);
		const cfg = await api.updateJudgeConfig(SLUG, "j-devon", { maxPairs: 12 });
		expect(cfg.maxPairs).toBe(12);
		const logs = await api.getAuditLogs(SLUG, { limit: 5 });
		expect(logs.length).toBe(5);
		expect(logs[0]?.action).toBe("judge.config_updated");
	});

	it("createEvent: isolated new event with its own session, version, and data", async () => {
		const api = makeAdapter();
		const ev = await api.createEvent({ slug: "my-hack-2026", name: "My Hack 2026" });
		expect(ev.slug).toBe("my-hack-2026");
		expect(ev.phase).toBe("registration");
		expect(ev.isDemo).toBe(true);
		const session = await api.getSession("my-hack-2026");
		expect(session.role).toBe("organizer");
		// northstar session unaffected
		const northstar = await api.getSession(SLUG);
		expect(northstar.role).toBe("public");
		const nBundle = await api.getEventBundle(SLUG);
		if (nBundle.notModified) throw new Error("expected bundle");
		expect(nBundle.bundle.projects.length).toBe(16);
		const mBundle = await api.getEventBundle("my-hack-2026");
		if (mBundle.notModified) throw new Error("expected bundle");
		expect(mBundle.bundle.projects.length).toBe(0);
		// duplicate slug rejected
		await expect(api.createEvent({ slug: "my-hack-2026", name: "Dup" })).rejects.toMatchObject({
			status: 409,
		});
		// bad slug rejected
		await expect(api.createEvent({ slug: "Bad Slug", name: "X" })).rejects.toMatchObject({
			status: 400,
		});
		// judge draft cannot happen without judges
		await expect(api.switchDemoRole("my-hack-2026", "judge")).rejects.toMatchObject({ status: 404 });
	});

	it("resetDemo restores exact seed state and clears local changes", async () => {
		const api = makeAdapter();
		await api.switchDemoRole(SLUG, "organizer");
		await api.updateEventSettings(SLUG, { resultsPublic: true, description: "changed" });
		await api.toggleJudgeCheckIn(SLUG, "j-devon", true);
		const n1 = await api.getEventBundle(SLUG);
		if (n1.notModified) throw new Error("expected bundle");
		expect(n1.bundle.serverVersion).toBeGreaterThan(1);
		const ev = await api.resetDemo(SLUG);
		expect(ev.version).toBe(1);
		expect(ev.resultsPublic).toBe(false);
		expect(ev.description).toContain("48-hour student hackathon");
		const n2 = await api.getEventBundle(SLUG);
		if (n2.notModified) throw new Error("expected bundle");
		expect(n2.bundle.serverVersion).toBe(1);
		expect(n2.bundle.judges.find((j) => j.id === "j-devon")?.checkedIn).toBe(false);
		const s = await api.getSession(SLUG);
		expect(s.role).toBe("public");
	});

	it("deterministic IDs & validation errors use ApiError with status/code", async () => {
		const a = makeAdapter();
		const b = makeAdapter();
		await a.switchDemoRole(SLUG, "organizer");
		await b.switchDemoRole(SLUG, "organizer");
		const pa = await a.createInvite(SLUG, { role: "organizer" });
		const pb = await b.createInvite(SLUG, { role: "organizer" });
		expect(pa.token).toBe(pb.token);
		try {
			await a.updateFloorLayout(SLUG, {
				width: 1000,
				height: 600,
				zones: [{ id: "z", label: "Z", kind: "stage", x: 900, y: 500, width: 300, height: 100 }],
			});
			throw new Error("should have thrown");
		} catch (e) {
			expect(e).toBeInstanceOf(ApiError);
			expect((e as ApiError).status).toBe(400);
			expect((e as ApiError).code).toBe("validation_error");
		}
	});
});
