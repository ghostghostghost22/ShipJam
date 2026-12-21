declare const performance: { now: () => number };

import { describe, expect, it } from "vitest";
import { computeBradleyTerryRatings, pairwiseWinProbability } from "../../src/core/bradleyTerry";
import { createPrng } from "../../src/core/prng";
import type { ComparisonRecord, ProjectRecord } from "../../src/core/types";

const proj = (id: string, trackId?: string): ProjectRecord => ({
	id,
	eventId: "e",
	trackId,
	title: id,
});
const cmp = (over: Partial<ComparisonRecord>): ComparisonRecord => ({
	id: "cx",
	eventId: "e",
	judgeId: "j1",
	projectAId: "a",
	projectBId: "b",
	decision: "win_a",
	...over,
});
let seq = 0;
const C = (over: Partial<ComparisonRecord>): ComparisonRecord => ({
	...cmp(over),
	id: `c${seq++}`,
});

describe("edge cases", () => {
	it("0 projects", () => {
		const r = computeBradleyTerryRatings({ projects: [], comparisons: [] });
		expect(r.entries).toEqual([]);
		expect(r.isInsufficientData).toBe(true);
	});
	it("1 project, 0 comparisons: no NaN", () => {
		const r = computeBradleyTerryRatings({ projects: [proj("a")], comparisons: [] });
		expect(r.entries[0]?.ratingElo).toBe(1500);
		expect(Number.isFinite(r.entries[0]?.theta ?? NaN)).toBe(true);
	});
	it("0 comparisons with several projects: all finite, unranked", () => {
		const r = computeBradleyTerryRatings({ projects: [proj("a"), proj("b")], comparisons: [] });
		for (const e of r.entries) {
			expect(Number.isFinite(e.theta)).toBe(true);
			expect(e.separationStatus).toBe("unranked");
		}
	});
	it("undefeated & 0-win stay finite (L2 prior)", () => {
		const cs = [
			C({ projectAId: "a", projectBId: "b", decision: "win_a" }),
			C({ projectAId: "a", projectBId: "b", decision: "win_a" }),
			C({ projectAId: "a", projectBId: "b", decision: "win_a" }),
		];
		const r = computeBradleyTerryRatings({ projects: [proj("a"), proj("b")], comparisons: cs });
		for (const e of r.entries) {
			expect(Number.isFinite(e.theta)).toBe(true);
			expect(Number.isFinite(e.ratingElo)).toBe(true);
			expect(Number.isFinite(e.stdError)).toBe(true);
		}
		expect(r.entries.find((e) => e.projectId === "a")?.theta).toBeGreaterThan(0);
		expect(r.entries.find((e) => e.projectId === "b")?.theta).toBeLessThan(0);
	});
	it("2-player analytic: symmetric wins -> theta ~ 0; one-sided ratio sanity", () => {
		const cs = [C({ decision: "win_a" }), C({ decision: "win_b" })];
		const r = computeBradleyTerryRatings({ projects: [proj("a"), proj("b")], comparisons: cs });
		expect(Math.abs(r.entries[0]?.theta ?? 9)).toBeLessThan(0.05);
		// Undefeated 3-0: theta ratio implied p(a beats b) well above 0.5 but finite
		const cs2 = [C({ decision: "win_a" }), C({ decision: "win_a" }), C({ decision: "win_a" })];
		const r2 = computeBradleyTerryRatings({ projects: [proj("a"), proj("b")], comparisons: cs2 });
		const ta = r2.entries.find((e) => e.projectId === "a")?.theta ?? 0;
		const tb = r2.entries.find((e) => e.projectId === "b")?.theta ?? 0;
		expect(pairwiseWinProbability(ta, tb)).toBeGreaterThan(0.6);
		expect(pairwiseWinProbability(ta, tb)).toBeLessThan(0.99);
	});
});

describe("symmetry", () => {
	it("A/B swap + win_a/win_b swap gives identical thetas (exact)", () => {
		const base = [
			C({ projectAId: "a", projectBId: "b", decision: "win_a" }),
			C({ projectAId: "a", projectBId: "c", decision: "win_b" }),
			C({ projectAId: "b", projectBId: "c", decision: "tie" }),
			C({ projectAId: "a", projectBId: "b", decision: "win_b" }),
		];
		const swapped = base.map((c) => ({
			...c,
			projectAId: c.projectBId,
			projectBId: c.projectAId,
			decision:
				c.decision === "win_a"
					? ("win_b" as const)
					: c.decision === "win_b"
						? ("win_a" as const)
						: c.decision,
		}));
		const projects = [proj("a"), proj("b"), proj("c")];
		const r1 = computeBradleyTerryRatings({ projects, comparisons: base });
		const r2 = computeBradleyTerryRatings({ projects, comparisons: swapped });
		const m1 = new Map(r1.entries.map((e) => [e.projectId, e.theta]));
		for (const e of r2.entries) expect(e.theta).toBeCloseTo(m1.get(e.projectId) as number, 9);
		for (const e of r1.entries) expect(Number.isFinite(e.theta)).toBe(true);
	});
});

describe("components & filtering", () => {
	it("disconnected components detected, still converges finite", () => {
		const cs = [
			C({ projectAId: "a", projectBId: "b", decision: "win_a" }),
			C({ projectAId: "c", projectBId: "d", decision: "win_a" }),
		];
		const r = computeBradleyTerryRatings({
			projects: [proj("a"), proj("b"), proj("c"), proj("d")],
			comparisons: cs,
		});
		expect(r.components.length).toBe(2);
		for (const e of r.entries) expect(Number.isFinite(e.theta)).toBe(true);
	});
	it("superseded / skip / coi ignored", () => {
		const cs = [
			C({ projectAId: "a", projectBId: "b", decision: "win_a" }),
			C({ projectAId: "a", projectBId: "b", decision: "win_b", supersededBy: "x" }),
			C({ projectAId: "a", projectBId: "b", decision: "skip" }),
			C({ projectAId: "a", projectBId: "b", decision: "coi" }),
		];
		const r = computeBradleyTerryRatings({ projects: [proj("a"), proj("b")], comparisons: cs });
		expect(r.totalEffectiveComparisons).toBe(1);
		expect(r.entries.find((e) => e.projectId === "a")?.wins).toBe(1);
	});
	it("track filtering: only track projects + both-in-track comparisons", () => {
		const projects = [proj("a", "t1"), proj("b", "t1"), proj("c", "t2")];
		const cs = [
			C({ projectAId: "a", projectBId: "b", decision: "win_a", trackId: "t1" }),
			C({ projectAId: "a", projectBId: "c", decision: "win_a", trackId: "t2" }),
		];
		const r = computeBradleyTerryRatings({ projects, comparisons: cs, trackId: "t1" });
		expect(r.entries.map((e) => e.projectId).sort()).toEqual(["a", "b"]);
		expect(r.totalEffectiveComparisons).toBe(1);
	});
	it("separation uses full covariance: strong evidence -> locked", () => {
		const cs: ComparisonRecord[] = [];
		for (let i = 0; i < 30; i++) cs.push(C({ projectAId: "a", projectBId: "b", decision: "win_a" }));
		const r = computeBradleyTerryRatings({ projects: [proj("a"), proj("b")], comparisons: cs });
		expect(r.covarianceAvailable).toBe(true);
		const top = r.entries.find((e) => e.rank === 1);
		expect(top?.probBeatsNext).toBeGreaterThan(0.85);
		expect(top?.separationStatus).toBe("locked");
	});
});

describe("performance", () => {
	it("80 projects + 400 comparisons < 50ms", () => {
		const rng = createPrng(42);
		const projects = Array.from({ length: 80 }, (_, i) => proj(`p${i}`));
		const cs: ComparisonRecord[] = [];
		for (let i = 0; i < 400; i++) {
			const a = Math.floor(rng.next() * 80);
			let b = Math.floor(rng.next() * 80);
			if (b === a) b = (b + 1) % 80;
			cs.push(
				C({ projectAId: `p${a}`, projectBId: `p${b}`, decision: rng.next() < 0.5 ? "win_a" : "win_b" }),
			);
		}
		const t0 = performance.now();
		const r = computeBradleyTerryRatings({ projects, comparisons: cs });
		const dt = performance.now() - t0;
		expect(r.entries.length).toBe(80);
		for (const e of r.entries) expect(Number.isFinite(e.theta)).toBe(true);
		expect(dt).toBeLessThan(50);
	});
});
