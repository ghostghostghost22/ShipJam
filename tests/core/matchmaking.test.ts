import { describe, expect, it } from "vitest";
import { computeBradleyTerryRatings } from "../../src/core/bradleyTerry";
import { hasCoiConflict, selectNextPair } from "../../src/core/matchmaking";
import { createPrng } from "../../src/core/prng";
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
const P = (id: string, over: Partial<ProjectRecord> = {}): ProjectRecord => ({
	id,
	eventId: "e",
	title: id,
	status: "active",
	...over,
});
const J = (over: Partial<JudgeRecord> = {}): JudgeRecord => ({
	id: "j1",
	eventId: "e",
	name: "Judge",
	...over,
});

describe("hard invariants (randomized, multi-seed)", () => {
	it("never COI, never self-pair, never withdrawn, never repeats decided pair", () => {
		for (let seed = 1; seed <= 60; seed++) {
			const rng = createPrng(seed * 17);
			const projects: ProjectRecord[] = Array.from({ length: 12 }, (_, i) =>
				P(`p${i}`, {
					coiTags: [i % 3 === 0 ? "acme" : `t${i}`],
					status: i === 11 ? "withdrawn" : "active",
				}),
			);
			const judge = J({ coiTags: ["acme"], excludedProjectIds: ["p5"] });
			const comparisons: ComparisonRecord[] = [];
			// existing decided pairs for this judge
			comparisons.push(C({ projectAId: "p1", projectBId: "p2", decision: "win_a" }));
			comparisons.push(C({ projectAId: "p3", projectBId: "p4", decision: "coi" }));
			const ratings = computeBradleyTerryRatings({ projects, comparisons });
			const res = selectNextPair({ projects, judge, comparisons, ratings, seed });
			if (res.pair) {
				const { projectA: A, projectB: B } = res.pair;
				expect(A.id).not.toBe(B.id);
				expect(hasCoiConflict(judge, A)).toBe(false);
				expect(hasCoiConflict(judge, B)).toBe(false);
				expect(A.id).not.toBe("p5");
				expect(B.id).not.toBe("p5");
				expect(A.status).not.toBe("withdrawn");
				expect(B.status).not.toBe("withdrawn");
				const key = [A.id, B.id].sort().join("|");
				expect(key).not.toBe("p1|p2");
				expect(key).not.toBe("p3|p4");
				void rng;
			}
		}
	});
	it("fatigue cap: only decisive/tie judgments consume quota (skip & coi do NOT)", () => {
		const judge = J({ maxPairs: 2 });
		const projects = [P("a"), P("b"), P("c"), P("d")];
		const comparisons = [
			C({ judgeId: "j1", projectAId: "a", projectBId: "b", decision: "skip" }),
			C({ judgeId: "j1", projectAId: "a", projectBId: "c", decision: "coi" }),
			C({ judgeId: "j1", projectAId: "a", projectBId: "d", decision: "coi" }),
			C({ judgeId: "j1", projectAId: "c", projectBId: "d", decision: "win_a" }),
		];
		// 1 decisive vote + skips/coi -> still under cap of 2 -> pair allowed
		const under = selectNextPair({ projects, judge, comparisons, seed: 1 });
		expect(under.pair).not.toBeNull();
		expect(under.reason).toBe("ok");
		// add second decisive vote + one more coi -> cap reached
		const capped = [
			...comparisons,
			C({ judgeId: "j1", projectAId: "b", projectBId: "c", decision: "tie" }),
			C({ judgeId: "j1", projectAId: "a", projectBId: "b", decision: "coi" }),
		];
		const atCap = selectNextPair({ projects, judge, comparisons: capped, seed: 1 });
		expect(atCap.pair).toBeNull();
		expect(atCap.reason).toBe("fatigue_cap_reached");
		// superseded decisive votes do not count either
		const superseded = [
			C({ judgeId: "j1", projectAId: "a", projectBId: "b", decision: "win_a", supersededBy: "x" }),
			C({ judgeId: "j1", projectAId: "c", projectBId: "d", decision: "win_a", supersededBy: "y" }),
		];
		const res = selectNextPair({ projects, judge, comparisons: superseded, seed: 1 });
		expect(res.pair).not.toBeNull();
	});
	it("fatigue cap honored", () => {
		const judge = J({ maxPairs: 1 });
		const comparisons = [C({})];
		const res = selectNextPair({ projects: [P("a"), P("b"), P("c")], judge, comparisons, seed: 1 });
		expect(res.pair).toBeNull();
		expect(res.reason).toBe("fatigue_cap_reached");
	});
	it("insufficient eligible projects", () => {
		const judge = J({ coiTags: ["x"] });
		const res = selectNextPair({
			projects: [P("a", { coiTags: ["x"] }), P("b", { coiTags: ["x"] })],
			judge,
			comparisons: [],
			seed: 1,
		});
		expect(res.pair).toBeNull();
		expect(res.reason).toBe("insufficient_eligible_projects");
	});
	it("all pairs judged -> terminal reason (and skip fallback)", () => {
		const judge = J({});
		const comparisons = [C({ projectAId: "a", projectBId: "b", decision: "win_a" })];
		const res = selectNextPair({ projects: [P("a"), P("b")], judge, comparisons, seed: 1 });
		expect(res.pair).toBeNull();
		expect(res.reason).toBe("all_pairs_judged");
		const skipped = [C({ projectAId: "a", projectBId: "b", decision: "skip" })];
		const res2 = selectNextPair({ projects: [P("a"), P("b")], judge, comparisons: skipped, seed: 1 });
		expect(res2.pair).not.toBeNull(); // falls back to skipped when nothing fresh
		const res3 = selectNextPair({
			projects: [P("a"), P("b")],
			judge,
			comparisons: skipped,
			seed: 1,
			excludeSkipped: true,
		});
		expect(res3.pair).toBeNull();
		expect(res3.reason).toBe("all_pairs_judged");
	});
	it("bridge priority: cross-component pair wins over in-component", () => {
		const projects = [P("a"), P("b"), P("c"), P("d")];
		// a-b decided by other judge (same component), c-d also... build two components: a-b, c-d
		const comparisons = [
			C({ judgeId: "other", projectAId: "a", projectBId: "b", decision: "win_a" }),
			C({ judgeId: "other", projectAId: "c", projectBId: "d", decision: "win_a" }),
		];
		const ratings = computeBradleyTerryRatings({ projects, comparisons });
		const res = selectNextPair({ projects, judge: J({}), comparisons, ratings, seed: 7 });
		expect(res.pair).not.toBeNull();
		expect(res.pair?.bridgesComponents).toBe(true);
		const ids = [res.pair?.projectAId, res.pair?.projectBId].sort();
		// cross-component means one from {a,b} and one from {c,d}
		expect(["a", "b"].includes(ids[0] as string)).toBe(true);
		expect(["c", "d"].includes(ids[1] as string)).toBe(true);
	});
	it("exposure balance beats uniform random: underexposed project selected", () => {
		const projects = [P("hot1"), P("hot2"), P("cold")];
		const comparisons: ComparisonRecord[] = [];
		for (let i = 0; i < 10; i++)
			comparisons.push(
				C({ judgeId: "other", projectAId: "hot1", projectBId: "hot2", decision: "win_a" }),
			);
		const ratings = computeBradleyTerryRatings({ projects, comparisons });
		const res = selectNextPair({ projects, judge: J({}), comparisons, ratings, seed: 3 });
		const ids = [res.pair?.projectAId, res.pair?.projectBId];
		expect(ids).toContain("cold");
	});
	it("left/right assignment ~50/50 over many seeds", () => {
		const projects = [P("a"), P("b")];
		let aLeft = 0;
		const N = 2000;
		for (let s = 0; s < N; s++) {
			const res = selectNextPair({ projects, judge: J({}), comparisons: [], seed: s + 1000 });
			if (res.pair?.projectAId === "a") aLeft += 1;
		}
		const frac = aLeft / N;
		expect(frac).toBeGreaterThan(0.44);
		expect(frac).toBeLessThan(0.56);
	});
	it("track filtering", () => {
		const projects = [
			P("a", { trackId: "t1" }),
			P("b", { trackId: "t1" }),
			P("c", { trackId: "t2" }),
		];
		const res = selectNextPair({ projects, judge: J({}), comparisons: [], trackId: "t1", seed: 5 });
		expect(res.pair).not.toBeNull();
		expect([res.pair?.projectAId, res.pair?.projectBId]).not.toContain("c");
	});
});
