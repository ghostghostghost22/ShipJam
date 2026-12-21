declare const performance: { now: () => number };

import { describe, expect, it } from "vitest";
import { runSimulation, SIMULATION_PRESETS } from "../../src/core/simulation";

describe("simulation", () => {
	it("deterministic replay: same seed -> deep-equal output", () => {
		const cfg = { seed: 12345, numProjects: 12, numJudges: 4, trials: 2, pairsPerJudge: 12 };
		const a = runSimulation(cfg);
		const b = runSimulation(cfg);
		expect(a).toEqual(b);
	});
	it("harshJudges: BT materially outperforms star averages (Spearman + Top-3)", () => {
		const preset = SIMULATION_PRESETS["harshJudges"] as NonNullable<
			(typeof SIMULATION_PRESETS)[string]
		>;
		const res = runSimulation({ ...preset, seed: 42 });
		// BT is invariant to judge generosity bias; raw stars are not.
		expect(res.btSpearman).toBeGreaterThan(res.starSpearman + 0.05);
		expect(res.btTop3).toBeGreaterThanOrEqual(res.starTop3);
		expect(res.totalStarVisits).toBe(2 * res.totalTraversalComparisons);
		expect(res.checkpoints.length).toBe(10);
		expect(res.snapshot.length).toBe(preset.numProjects);
	});
	it("balancedExpo runs fast and cleanly", () => {
		const preset = SIMULATION_PRESETS["balancedExpo"] as NonNullable<
			(typeof SIMULATION_PRESETS)[string]
		>;
		const t0 = performance.now();
		const res = runSimulation({ ...preset, seed: 7 });
		const dt = performance.now() - t0;
		expect(dt).toBeLessThan(1500);
		expect(Number.isFinite(res.btSpearman)).toBe(true);
		expect(res.btSpearman).toBeGreaterThan(0.3);
		for (const cp of res.checkpoints) {
			expect(Number.isFinite(cp.spearmanBt)).toBe(true);
			expect(Number.isFinite(cp.ndcg5Star)).toBe(true);
		}
	});
	it("noisySparse completes with finite metrics", () => {
		const preset = SIMULATION_PRESETS["noisySparse"] as NonNullable<
			(typeof SIMULATION_PRESETS)[string]
		>;
		const res = runSimulation({ ...preset, seed: 99 });
		expect(Number.isFinite(res.btSpearman)).toBe(true);
		expect(res.totalStarVisits).toBe(2 * res.totalTraversalComparisons);
	});
});
