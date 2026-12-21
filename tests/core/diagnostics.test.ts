import { describe, expect, it } from "vitest";
import { computeBradleyTerryRatings } from "../../src/core/bradleyTerry";
import { analyzeJudging, findThreeCycles } from "../../src/core/diagnostics";
import type { ComparisonRecord, JudgeRecord, ProjectRecord } from "../../src/core/types";

let seq = 0;
const C = (over: Partial<ComparisonRecord>): ComparisonRecord => ({
	id: `c${seq++}`,
	eventId: "e",
	judgeId: "j1",
	projectAId: "a",
	projectBId: "b",
	decision: "win_a",
	...over,
});
const P = (id: string): ProjectRecord => ({ id, eventId: "e", title: id });
const J = (id: string): JudgeRecord => ({ id, eventId: "e", name: id });

describe("3-cycle detection", () => {
	it("findThreeCycles detects A>B>C>A and canonicalizes", () => {
		const cycles = findThreeCycles([
			{ winner: "a", loser: "b" },
			{ winner: "b", loser: "c" },
			{ winner: "c", loser: "a" },
		]);
		expect(cycles.length).toBe(1);
	});
	it("per-judge and global cycles, sample cap honored", () => {
		const projects = [P("a"), P("b"), P("c")];
		const judges = [J("j1")];
		const comparisons = [
			C({ projectAId: "a", projectBId: "b", decision: "win_a" }), // a>b
			C({ projectAId: "b", projectBId: "c", decision: "win_a" }), // b>c
			C({ projectAId: "c", projectBId: "a", decision: "win_a" }), // c>a
		];
		const ratings = computeBradleyTerryRatings({ projects, comparisons });
		const report = analyzeJudging({ projects, judges, comparisons, ratings, maxCycleSamples: 1 });
		expect(report.judgeCycles.totalCount).toBe(1);
		expect(report.globalCycles.totalCount).toBe(1);
		expect(report.judgeCycles.samples.length).toBeLessThanOrEqual(1);
	});
});

describe("fast votes & position bias", () => {
	it("fast votes detected only under threshold with duration present", () => {
		const projects = [P("a"), P("b"), P("c"), P("d")];
		const judges = [J("j1")];
		const comparisons = [
			C({ projectAId: "a", projectBId: "b", decision: "win_a", durationMs: 500 }),
			C({ projectAId: "c", projectBId: "d", decision: "win_a", durationMs: 30000 }),
			C({ projectAId: "a", projectBId: "c", decision: "win_a", durationMs: null }),
		];
		const ratings = computeBradleyTerryRatings({ projects, comparisons });
		const report = analyzeJudging({ projects, judges, comparisons, ratings });
		expect(report.fastVotes.total).toBe(1);
		expect(report.judgeMetrics[0]?.fastVotes).toBe(1);
	});
	it("position bias triggers only at >= minVotes", () => {
		const projects = [P("a"), P("b")];
		const judges = [J("j1"), J("j2")];
		const comparisons: ComparisonRecord[] = [];
		// j1: 5 unanimous left picks (below min 6) -> no alert
		for (let i = 0; i < 5; i++) comparisons.push(C({ judgeId: "j1", decision: "win_a" }));
		// j2: 8 unanimous left picks -> alert
		for (let i = 0; i < 8; i++) comparisons.push(C({ judgeId: "j2", decision: "win_a" }));
		const ratings = computeBradleyTerryRatings({ projects, comparisons });
		const report = analyzeJudging({ projects, judges, comparisons, ratings });
		const m1 = report.judgeMetrics.find((m) => m.judgeId === "j1");
		const m2 = report.judgeMetrics.find((m) => m.judgeId === "j2");
		expect(m1?.positionBiasAlert).toBe(false);
		expect(m2?.positionBiasAlert).toBe(true);
		expect(report.positionBiasAlerts).toContain("j2");
		expect(report.positionBiasAlerts).not.toContain("j1");
	});
	it("consensus agreement & log loss sanity", () => {
		const projects = [P("a"), P("b")];
		const judges = [J("j1")];
		const comparisons: ComparisonRecord[] = [];
		for (let i = 0; i < 20; i++) comparisons.push(C({ judgeId: "j1", decision: "win_a" }));
		const ratings = computeBradleyTerryRatings({ projects, comparisons });
		const report = analyzeJudging({ projects, judges, comparisons, ratings });
		const m = report.judgeMetrics[0];
		expect(m?.consensusAgreementRate).toBe(1);
		expect(m?.meanLogLoss).not.toBeNull();
		expect(m?.meanLogLoss ?? 99).toBeLessThan(Math.log(2)); // better than coin flip
	});
	it("exposure skew alerts for 0-exposure projects", () => {
		const projects = [P("a"), P("b"), P("c")];
		const judges = [J("j1")];
		const comparisons: ComparisonRecord[] = [];
		for (let i = 0; i < 6; i++)
			comparisons.push(C({ projectAId: "a", projectBId: "b", decision: "win_a" }));
		const ratings = computeBradleyTerryRatings({ projects, comparisons });
		const report = analyzeJudging({ projects, judges, comparisons, ratings });
		const cEntry = report.exposureSkew.underexposed.find((u) => u.projectId === "c");
		expect(cEntry?.severity).toBe("alert");
		expect(report.exposureSkew.severity).toBe("alert");
		expect(report.disconnectedComponents.length).toBeGreaterThanOrEqual(2);
	});
	it("superseded comparisons excluded from diagnostics", () => {
		const projects = [P("a"), P("b")];
		const judges = [J("j1")];
		const comparisons = [C({ decision: "win_a", durationMs: 100, supersededBy: "x" })];
		const ratings = computeBradleyTerryRatings({ projects, comparisons });
		const report = analyzeJudging({ projects, judges, comparisons, ratings });
		expect(report.fastVotes.total).toBe(0);
	});
});
