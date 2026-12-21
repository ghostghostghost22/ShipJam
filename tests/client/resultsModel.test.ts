import { describe, expect, it } from "vitest";
import {
	buildHeadToHeadMatrix,
	chartTicks,
	computeChartDomain,
	formatElo,
	formatProbPct,
	partitionRankings,
} from "../../src/client/lib/resultsModel";
import type { ComparisonRecord, ProjectRecord, RatingEntry } from "../../src/core/types";

function entry(over: Partial<RatingEntry> & { projectId: string }): RatingEntry {
	return {
		theta: 0,
		ratingElo: 1500,
		stdError: 0.2,
		ciLowElo: 1440,
		ciHighElo: 1560,
		wins: 1,
		losses: 1,
		ties: 0,
		comparisons: 2,
		componentId: 0,
		rank: 1,
		separationStatus: "close",
		probBeatsNext: 0.6,
		...over,
	};
}

function project(id: string, over: Partial<ProjectRecord> = {}): ProjectRecord {
	return { id, eventId: "e1", title: `Project ${id}`, ...over };
}

function cmp(over: Partial<ComparisonRecord>): ComparisonRecord {
	return {
		id: "c1",
		eventId: "e1",
		judgeId: "j1",
		projectAId: "a",
		projectBId: "b",
		decision: "win_a",
		supersededBy: null,
		...over,
	};
}

describe("partitionRankings", () => {
	it("excludes withdrawn projects from award ranks while keeping them listed", () => {
		const entries = [
			entry({ projectId: "w", rank: 1, ratingElo: 1700 }),
			entry({ projectId: "a", rank: 2, ratingElo: 1620 }),
			entry({ projectId: "b", rank: 3, ratingElo: 1540 }),
		];
		const projects = [project("w", { status: "withdrawn" }), project("a"), project("b")];
		const frozen = JSON.parse(JSON.stringify(entries)) as RatingEntry[];

		const { active, withdrawn } = partitionRankings(entries, projects);
		expect(active.map((r) => r.entry.projectId)).toEqual(["a", "b"]);
		expect(active.map((r) => r.rank)).toEqual([1, 2]);
		expect(active.map((r) => r.entry.rank)).toEqual([1, 2]);
		expect(withdrawn.map((r) => r.entry.projectId)).toEqual(["w"]);
		expect(withdrawn[0]?.project?.status).toBe("withdrawn");
		// Source entries are never mutated.
		expect(entries).toEqual(frozen);
	});

	it("also treats the legacy `withdrawn: true` flag as withdrawn and keeps unknown projects active", () => {
		const entries = [
			entry({ projectId: "legacy", rank: 1, ratingElo: 1690 }),
			entry({ projectId: "ghost", rank: 2, ratingElo: 1500 }),
		];
		const { active, withdrawn } = partitionRankings(entries, [
			project("legacy", { withdrawn: true }),
		]);
		expect(withdrawn.map((r) => r.entry.projectId)).toEqual(["legacy"]);
		expect(active.map((r) => r.entry.projectId)).toEqual(["ghost"]);
		expect(active[0]?.project).toBeNull();
		expect(active[0]?.rank).toBe(1);
	});

	it("orders active rows by their source rank and handles empty input", () => {
		const entries = [
			entry({ projectId: "b", rank: 2, ratingElo: 1600 }),
			entry({ projectId: "a", rank: 1, ratingElo: 1500 }),
		];
		const { active } = partitionRankings(entries, [project("a"), project("b")]);
		expect(active.map((r) => r.entry.projectId)).toEqual(["a", "b"]);
		expect(partitionRankings([], [])).toEqual({ active: [], withdrawn: [] });
	});
});

describe("computeChartDomain", () => {
	it("falls back to [1300, 1700] when there are no entries", () => {
		expect(computeChartDomain([])).toEqual({ minElo: 1300, maxElo: 1700 });
	});

	it("pads the CI span by 25 and rounds outward to multiples of 50", () => {
		const domain = computeChartDomain([
			entry({ projectId: "a", ratingElo: 1642, ciLowElo: 1594, ciHighElo: 1690 }),
			entry({ projectId: "b", ratingElo: 1480, ciLowElo: 1430, ciHighElo: 1530 }),
		]);
		// low 1430 - 25 = 1405 -> 1400 ; high 1690 + 25 = 1715 -> 1750
		expect(domain).toEqual({ minElo: 1400, maxElo: 1750 });
	});

	it("enforces a minimum 200 Elo span", () => {
		const domain = computeChartDomain([
			entry({ projectId: "a", ratingElo: 1500, ciLowElo: 1490, ciHighElo: 1510 }),
		]);
		expect(domain.maxElo - domain.minElo).toBeGreaterThanOrEqual(200);
		expect(domain.minElo % 50).toBe(0);
		expect(domain.maxElo % 50).toBe(0);
		expect(domain.minElo).toBeLessThanOrEqual(1490);
		expect(domain.maxElo).toBeGreaterThanOrEqual(1510);
	});

	it("produces ascending axis ticks that include both ends", () => {
		const ticks = chartTicks({ minElo: 1400, maxElo: 1750 });
		expect(ticks[0]).toBe(1400);
		expect(ticks[ticks.length - 1]).toBe(1750);
		for (let i = 1; i < ticks.length; i += 1) {
			expect(ticks[i] as number).toBeGreaterThan(ticks[i - 1] as number);
		}
	});

	it("can align ticks to 200-Elo gridline multiples for the confidence chart", () => {
		const ticks = chartTicks({ minElo: 1230, maxElo: 2010 }, 200, true);
		expect(ticks).toEqual([1400, 1600, 1800, 2000]);
		expect(chartTicks({ minElo: 1300, maxElo: 1700 }, 200, true)).toEqual([1400, 1600]);
		// Non-aligned ticks keep the original endpoint-inclusive behaviour.
		expect(chartTicks({ minElo: 1300, maxElo: 1700 }, 200)).toEqual([1300, 1500, 1700]);
	});
});

describe("buildHeadToHeadMatrix", () => {
	it("computes symmetric counts and ignores superseded, skip and coi records", () => {
		const comparisons = [
			cmp({ id: "1", projectAId: "a", projectBId: "b", decision: "win_a" }),
			cmp({ id: "2", projectAId: "a", projectBId: "b", decision: "win_b" }),
			cmp({ id: "3", projectAId: "b", projectBId: "a", decision: "tie" }),
			cmp({ id: "4", projectAId: "a", projectBId: "b", decision: "win_a", supersededBy: "u1" }),
			cmp({ id: "5", projectAId: "a", projectBId: "b", decision: "skip" }),
			cmp({ id: "6", projectAId: "a", projectBId: "b", decision: "coi" }),
			// Outside the requested project list → ignored.
			cmp({ id: "7", projectAId: "a", projectBId: "zzz", decision: "win_a" }),
			cmp({ id: "8", projectAId: "a", projectBId: "a", decision: "win_a" }),
		];
		const matrix = buildHeadToHeadMatrix(["a", "b"], comparisons);

		const ab = matrix.get("a")?.get("b");
		const ba = matrix.get("b")?.get("a");
		expect(ab).toEqual({ wins: 1, losses: 1, ties: 1, total: 3, winRate: 1 / 3 });
		expect(ba).toEqual({ wins: 1, losses: 1, ties: 1, total: 3, winRate: 1 / 3 });

		const aa = matrix.get("a")?.get("a");
		expect(aa).toEqual({ wins: 0, losses: 0, ties: 0, total: 0, winRate: 0 });
	});

	it("counts win_b as a win for project B and reports zero records for unplayed pairs", () => {
		const matrix = buildHeadToHeadMatrix(
			["a", "b", "c"],
			[
				cmp({ id: "1", projectAId: "a", projectBId: "b", decision: "win_b" }),
				cmp({ id: "2", projectAId: "a", projectBId: "b", decision: "win_b" }),
				cmp({ id: "3", projectAId: "b", projectBId: "c", decision: "win_b" }),
			],
		);
		expect(matrix.get("a")?.get("b")).toEqual({
			wins: 0,
			losses: 2,
			ties: 0,
			total: 2,
			winRate: 0,
		});
		expect(matrix.get("b")?.get("a")?.winRate).toBe(1);
		// win_b means projectBId ("c") beat projectAId ("b").
		expect(matrix.get("b")?.get("c")).toEqual({
			wins: 0,
			losses: 1,
			ties: 0,
			total: 1,
			winRate: 0,
		});
		expect(matrix.get("c")?.get("b")?.wins).toBe(1);
		expect(matrix.get("c")?.get("a")).toEqual({
			wins: 0,
			losses: 0,
			ties: 0,
			total: 0,
			winRate: 0,
		});
	});
});

describe("formatting", () => {
	it("formats probabilities as whole percentages and null as an em dash", () => {
		expect(formatProbPct(0.94)).toBe("94%");
		expect(formatProbPct(0.944)).toBe("94%");
		expect(formatProbPct(1)).toBe("100%");
		expect(formatProbPct(0)).toBe("0%");
		expect(formatProbPct(1.4)).toBe("100%");
		expect(formatProbPct(-0.2)).toBe("0%");
		expect(formatProbPct(null)).toBe("—");
		expect(formatProbPct(Number.NaN)).toBe("—");
	});

	it("rounds Elo scores", () => {
		expect(formatElo(1642.4)).toBe("1642");
		expect(formatElo(1642.6)).toBe("1643");
		expect(formatElo(1500)).toBe("1500");
		expect(formatElo(Number.NaN)).toBe("—");
	});
});
