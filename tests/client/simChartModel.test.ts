import { describe, expect, it } from "vitest";
import {
	buildSimChartPoints,
	DEFAULT_SIM_SEED,
	resolveSimConfig,
	SIM_CHART_PAD,
	SIM_METRICS,
} from "../../src/client/lib/simLabModel";
import { runSimulation, SIMULATION_PRESETS } from "../../src/core/simulation";
import type { SimulationCheckpoint, SimulationPreset } from "../../src/core/types";

const cp = (fraction: number, bt: number, star: number): SimulationCheckpoint => ({
	fraction,
	spearmanBt: bt,
	spearmanStar: star,
	top3Bt: bt,
	top3Star: star,
	ndcg5Bt: bt,
	ndcg5Star: star,
});

describe("buildSimChartPoints", () => {
	it("returns empty, finite geometry with no checkpoints", () => {
		const geo = buildSimChartPoints([], "spearman", 600, 260);
		expect(geo.btPath).toBe("");
		expect(geo.starPath).toBe("");
		expect(geo.points).toEqual([]);
		expect(geo.xTicks).toEqual([]);
		expect(geo.hasData).toBe(false);
		expect(geo.yTicks.length).toBeGreaterThan(1);
		for (const tick of geo.yTicks) {
			expect(Number.isFinite(tick.value)).toBe(true);
			expect(Number.isFinite(tick.y)).toBe(true);
		}
		expect(Number.isFinite(geo.yMin)).toBe(true);
		expect(Number.isFinite(geo.yMax)).toBe(true);
		expect(geo.yMax).toBeGreaterThan(geo.yMin);
	});

	it("builds finite SVG paths and in-bounds coordinates for real checkpoints", () => {
		const preset = SIMULATION_PRESETS.harshJudges as SimulationPreset;
		const res = runSimulation(resolveSimConfig(preset, DEFAULT_SIM_SEED));
		for (const metric of SIM_METRICS) {
			const geo = buildSimChartPoints(res.checkpoints, metric, 640, 272);
			expect(geo.hasData).toBe(true);
			expect(geo.points.length).toBe(res.checkpoints.length);
			expect(geo.xTicks.length).toBe(res.checkpoints.length);
			expect(geo.btPath.startsWith("M")).toBe(true);
			expect(geo.starPath.startsWith("M")).toBe(true);
			expect(geo.btPath).not.toMatch(/NaN|Infinity|undefined/);
			expect(geo.starPath).not.toMatch(/NaN|Infinity|undefined/);
			for (const p of geo.points) {
				expect(Number.isFinite(p.x)).toBe(true);
				expect(Number.isFinite(p.btY)).toBe(true);
				expect(Number.isFinite(p.starY)).toBe(true);
				expect(p.x).toBeGreaterThanOrEqual(geo.plot.left);
				expect(p.x).toBeLessThanOrEqual(geo.plot.right + 0.01);
				expect(p.btY).toBeGreaterThanOrEqual(geo.plot.top);
				expect(p.btY).toBeLessThanOrEqual(geo.plot.bottom);
				expect(p.starY).toBeGreaterThanOrEqual(geo.plot.top);
				expect(p.starY).toBeLessThanOrEqual(geo.plot.bottom);
			}
			expect(geo.plot.left).toBe(SIM_CHART_PAD.left);
			expect(geo.plot.right).toBeLessThanOrEqual(640);
			expect(geo.plot.bottom).toBeLessThanOrEqual(272);
		}
	});

	it("keeps metric domains honest (spearman can go negative, top3/ndcg5 stay within 0..1)", () => {
		const neg = buildSimChartPoints([cp(0.5, -0.4, -0.6)], "spearman", 500, 240);
		expect(neg.yMin).toBeGreaterThanOrEqual(-1);
		expect(neg.yMin).toBeLessThan(-0.4);
		expect(neg.yMax).toBeLessThanOrEqual(1);
		const top3 = buildSimChartPoints([cp(0.5, 0.2, 0.9)], "top3", 500, 240);
		expect(top3.yMin).toBeGreaterThanOrEqual(0);
		expect(top3.yMax).toBeLessThanOrEqual(1);
		expect(top3.yTicks.every((t) => t.label.endsWith("%"))).toBe(true);
	});

	it("drops non-finite checkpoints and tolerates junk dimensions", () => {
		const dirty: SimulationCheckpoint[] = [
			cp(0.5, Number.NaN, 0.2),
			cp(0.25, Number.NaN, Number.NaN),
		];
		const geo = buildSimChartPoints(dirty, "spearman", 0, -10);
		expect(geo.hasData).toBe(false);
		expect(geo.btPath).toBe("");
		expect(geo.starPath).toBe("");
		expect(geo.width).toBe(640);
		expect(geo.height).toBe(260);
	});

	it("produces a finite single-point path", () => {
		const geo = buildSimChartPoints([cp(1, 0.5, 0.4)], "ndcg5", 480, 240);
		expect(geo.btPath).toMatch(/^M[\d.]+ [\d.]+$/);
		expect(geo.starPath).toMatch(/^M[\d.]+ [\d.]+$/);
		expect(geo.xTicks[0]?.label).toBe("100%");
	});
});
