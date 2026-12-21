import { describe, expect, it } from "vitest";
import { computeBradleyTerryRatings } from "../../src/core/bradleyTerry";
import { analyzeJudging } from "../../src/core/diagnostics";
import { selectNextPair } from "../../src/core/matchmaking";
import { projectInputSchema, safeHttpUrlSchema } from "../../src/core/schemas";
import type { JudgeRecord } from "../../src/core/types";
import { createNorthstar2026Seed, northstarComputedStats } from "../../src/seed/northstar2026";

describe("northstar2026 seed", () => {
	it("is deterministic and returns fresh clones", () => {
		const a = createNorthstar2026Seed();
		const b = createNorthstar2026Seed();
		expect(a).toEqual(b);
		(a.projects[0] as { title: string }).title = "MUTATED";
		const c = createNorthstar2026Seed();
		expect(c.projects[0]?.title).not.toBe("MUTATED");
		expect(b.projects[0]?.title).toBe(c.projects[0]?.title);
	});

	it("shape: 16 projects, 4 tracks, 6 judges (5 checked in), demo judging event", () => {
		const s = createNorthstar2026Seed();
		expect(s.event.slug).toBe("northstar-2026");
		expect(s.event.phase).toBe("judging");
		expect(s.event.scoringMode).toBe("hybrid");
		expect(s.event.isDemo).toBe(true);
		expect(s.event.audienceEnabled).toBe(true);
		expect(s.event.audienceMaxPicks).toBe(3);
		expect(s.event.resultsPublic).toBe(false);
		expect(s.projects).toHaveLength(16);
		expect(s.event.tracks).toHaveLength(4);
		expect(s.judges).toHaveLength(6);
		expect(s.judges.filter((j) => j.checkedIn)).toHaveLength(5);
		// 12 distinct voter fingerprints, each with one 3-pick ballot = 36 audience picks
		expect(new Set(s.ballots.map((b) => b.voterFingerprint)).size).toBe(12);
		expect(s.ballots.reduce((n, b) => n + b.projectIds.length, 0)).toBe(36);
		expect(s.auditLogs.length).toBeGreaterThanOrEqual(8);
	});

	it("every project passes schema bounds, URLs are .example only, IDs/tables unique", () => {
		const s = createNorthstar2026Seed();
		const ids = new Set<string>();
		const tables = new Set<string>();
		for (const p of s.projects) {
			expect(ids.has(p.id)).toBe(false);
			ids.add(p.id);
			expect(p.tableCode).toBeTruthy();
			expect(tables.has(p.tableCode as string)).toBe(false);
			tables.add(p.tableCode as string);
			expect(p.url && safeHttpUrlSchema.safeParse(p.url).success).toBe(true);
			expect(p.imageUrl && safeHttpUrlSchema.safeParse(p.imageUrl).success).toBe(true);
			expect((p.url ?? "").includes("northstar-demo.example")).toBe(true);
			expect(p.mapX as number).toBeGreaterThanOrEqual(0);
			expect(p.mapX as number).toBeLessThanOrEqual(1000);
			expect(p.mapY as number).toBeGreaterThanOrEqual(0);
			expect(p.mapY as number).toBeLessThanOrEqual(600);
			const parsed = projectInputSchema.safeParse({
				eventId: "northstar-2026",
				title: p.title,
				description: p.description,
				url: p.url,
				imageUrl: p.imageUrl,
				teamName: p.teamName,
				trackId: p.trackId,
				coiTags: p.coiTags,
			});
			expect(parsed.success, p.id).toBe(true);
		}
		// 4 cross-entered projects have 2 trackIds
		expect(s.projects.filter((p) => p.trackIds.length > 1)).toHaveLength(4);
		// no clichés
		for (const bad of ["EcoTrack", "AI Tutor", "SmartHealth", "EduSync", "CryptoBuddy"]) {
			expect(JSON.stringify(s)).not.toContain(bad);
		}
	});

	it("produces genuine signal: locked, close, COI block, fast votes, cycle, undo, remaining pairs", () => {
		const s = createNorthstar2026Seed();
		const stats = northstarComputedStats(s);
		expect(stats.locked).toBeGreaterThanOrEqual(1);
		expect(stats.close).toBeGreaterThanOrEqual(1);

		const ratings = computeBradleyTerryRatings({ projects: s.projects, comparisons: s.comparisons });
		const diag = analyzeJudging({
			projects: s.projects,
			judges: s.judges as JudgeRecord[],
			comparisons: s.comparisons,
			ratings,
		});
		expect(diag.fastVotes.total).toBeGreaterThanOrEqual(3);
		expect(diag.judgeCycles.totalCount + diag.globalCycles.totalCount).toBeGreaterThanOrEqual(1);
		expect(diag.coiFlags).toBeGreaterThanOrEqual(1);
		expect(s.comparisons.some((c) => c.supersededBy != null)).toBe(true);
		expect(s.comparisons.filter((c) => c.decision === "skip").length).toBeGreaterThanOrEqual(2);

		// COI visibly blocks: j-maya (cs-society) must never be offered p02/p09/p10
		const maya = s.judges.find((j) => j.id === "j-maya") as JudgeRecord;
		const res = selectNextPair({
			projects: s.projects,
			judge: maya,
			comparisons: s.comparisons,
			ratings,
			seed: 5,
		});
		if (res.pair) {
			expect(["p02", "p09", "p10"]).not.toContain(res.pair.projectAId);
			expect(["p02", "p09", "p10"]).not.toContain(res.pair.projectBId);
		}
		// every judge still has eligible remaining pairs
		for (const j of s.judges) {
			const r = selectNextPair({
				projects: s.projects,
				judge: j as JudgeRecord,
				comparisons: s.comparisons,
				ratings,
				seed: 11,
			});
			expect(r.pair, j.id).not.toBeNull();
			expect(r.reason).toBe("ok");
		}
	});

	it("underexposed projects visible in coverage", () => {
		const s = createNorthstar2026Seed();
		const stats = northstarComputedStats(s);
		expect(stats.minExposure).toBeLessThan(stats.maxExposure);
	});
});
