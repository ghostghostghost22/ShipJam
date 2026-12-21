import { describe, expect, it } from "vitest";
import {
	clampSliderValue,
	DEFAULT_SIM_SEED,
	formatMetricDelta,
	formatMetricValue,
	formatSliderValue,
	nextSeed,
	PRESET_META,
	resolveSimConfig,
	SIM_METRIC_LABELS,
	SIM_METRICS,
	SIM_PRESET_ORDER,
	SIM_SLIDER_FIELDS,
	summarizeSimAdvantage,
} from "../../src/client/lib/simLabModel";
import { simulationConfigSchema } from "../../src/core/schemas";
import { runSimulation, SIMULATION_PRESETS } from "../../src/core/simulation";
import type { SimulationPreset, SimulationPresetName } from "../../src/core/types";

describe("deterministic nextSeed", () => {
	it("is pure, positive and changes on every step", () => {
		const a = nextSeed(DEFAULT_SIM_SEED);
		expect(a).toBe(nextSeed(DEFAULT_SIM_SEED));
		expect(Number.isInteger(a)).toBe(true);
		expect(a).toBeGreaterThan(0);
		expect(a).not.toBe(DEFAULT_SIM_SEED);
		const seen = new Set<number>([DEFAULT_SIM_SEED]);
		let cur = DEFAULT_SIM_SEED;
		for (let i = 0; i < 50; i++) {
			const next = nextSeed(cur);
			expect(next).toBeGreaterThan(0);
			expect(next).toBeLessThanOrEqual(0xffffffff);
			expect(seen.has(next)).toBe(false);
			seen.add(next);
			cur = next;
		}
	});

	it("handles non-finite and zero input without returning 0", () => {
		for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -1, 0]) {
			const out = nextSeed(bad);
			expect(Number.isInteger(out)).toBe(true);
			expect(out).toBeGreaterThan(0);
		}
		expect(nextSeed(0 - 0x9e3779b9)).toBeGreaterThan(0);
	});
});

describe("slider bounds mirror simulationConfigSchema", () => {
	it("covers every numeric config field and matches the Zod min/max", () => {
		const shape = simulationConfigSchema.shape;
		const keys: string[] = SIM_SLIDER_FIELDS.map((f) => f.key).sort();
		const schemaKeys: string[] = [
			"numProjects",
			"numJudges",
			"trials",
			"pairsPerJudge",
			"noiseStdDev",
			"judgeBiasStdDev",
			"randomVoteRate",
			"coiDensity",
		].sort();
		expect(keys).toEqual(schemaKeys);
		for (const field of SIM_SLIDER_FIELDS) {
			const parsedMin = shape[field.key].safeParse(-1);
			const parsedMax = shape[field.key].safeParse(1e9);
			expect(parsedMin.success, `${field.key} rejects -1`).toBe(false);
			expect(parsedMax.success, `${field.key} rejects 1e9`).toBe(false);
			expect(shape[field.key].safeParse(field.min).success, `${field.key} accepts min`).toBe(true);
			expect(shape[field.key].safeParse(field.max).success, `${field.key} accepts max`).toBe(true);
		}
	});

	it("clamps out-of-range, NaN and rounds to the slider step", () => {
		const projects = SIM_SLIDER_FIELDS.find((f) => f.key === "numProjects");
		const bias = SIM_SLIDER_FIELDS.find((f) => f.key === "judgeBiasStdDev");
		const random = SIM_SLIDER_FIELDS.find((f) => f.key === "randomVoteRate");
		if (!projects || !bias || !random) throw new Error("missing slider metadata");
		expect(clampSliderValue(projects, 0)).toBe(2);
		expect(clampSliderValue(projects, 999)).toBe(60);
		expect(clampSliderValue(projects, 12.7)).toBe(13);
		expect(clampSliderValue(projects, Number.NaN)).toBe(2);
		expect(clampSliderValue(bias, 1.26)).toBeCloseTo(1.3, 6);
		expect(clampSliderValue(bias, -5)).toBe(0);
		expect(clampSliderValue(random, 0.333)).toBeCloseTo(0.33, 6);
		expect(clampSliderValue(random, 4)).toBe(1);
	});

	it("formats slider values with stable precision", () => {
		expect(formatSliderValue("numProjects", 20)).toBe("20");
		expect(formatSliderValue("judgeBiasStdDev", 1.5)).toBe("1.5");
		expect(formatSliderValue("randomVoteRate", 0.05)).toBe("0.05");
		expect(formatSliderValue("coiDensity", 0.25)).toBe("0.25");
	});

	it("preset order, labels and resolveSimConfig line up with the core presets", () => {
		expect(SIM_PRESET_ORDER).toEqual(["balancedExpo", "harshJudges", "noisySparse"]);
		for (const name of SIM_PRESET_ORDER) {
			expect(PRESET_META[name].label.length).toBeGreaterThan(0);
			expect(PRESET_META[name].description.length).toBeGreaterThan(0);
			const preset = SIMULATION_PRESETS[name] as SimulationPreset;
			const config = resolveSimConfig(preset, DEFAULT_SIM_SEED);
			expect(config.seed).toBe(DEFAULT_SIM_SEED);
			expect(config.numProjects).toBe(preset.numProjects);
			expect(simulationConfigSchema.safeParse(config).success, name).toBe(true);
		}
		expect(SIM_METRICS).toEqual(["spearman", "top3", "ndcg5"]);
		expect(SIM_METRIC_LABELS.spearman).toBe("Spearman Rank");
		expect(SIM_METRIC_LABELS.top3).toBe("Top-3 Recall");
		expect(SIM_METRIC_LABELS.ndcg5).toBe("NDCG@5");
	});
});

describe("default scenario (harshJudges preset + default seed)", () => {
	it("gives Bradley-Terry a crisp positive advantage on all three metrics", () => {
		const preset = SIMULATION_PRESETS.harshJudges as SimulationPreset;
		const res = runSimulation(resolveSimConfig(preset, DEFAULT_SIM_SEED));
		const summary = summarizeSimAdvantage(res);
		expect(summary.spearmanDelta).toBeGreaterThan(0.15);
		expect(summary.top3Delta).toBeGreaterThan(0.25);
		expect(summary.ndcg5Delta).toBeGreaterThan(0.15);
		expect(summary.spearmanDelta).toBeCloseTo(res.btSpearman - res.starSpearman, 10);
		expect(summary.top3Delta).toBeCloseTo(res.btTop3 - res.starTop3, 10);
		expect(summary.ndcg5Delta).toBeCloseTo(res.btNdcg5 - res.starNdcg5, 10);
		expect(summary.snapshotByTrueRank.length).toBe(preset.numProjects);
	});

	it("balancedExpo keeps the gap much smaller than harshJudges", () => {
		const harsh = summarizeSimAdvantage(
			runSimulation(
				resolveSimConfig(SIMULATION_PRESETS.harshJudges as SimulationPreset, DEFAULT_SIM_SEED),
			),
		);
		const balanced = summarizeSimAdvantage(
			runSimulation(
				resolveSimConfig(SIMULATION_PRESETS.balancedExpo as SimulationPreset, DEFAULT_SIM_SEED),
			),
		);
		expect(balanced.spearmanDelta).toBeLessThan(harsh.spearmanDelta);
		expect(Math.abs(balanced.spearmanDelta)).toBeLessThan(0.2);
	});
});

describe("summarizeSimAdvantage", () => {
	function snap(projectId: string, trueRank: number, btRank: number, starRank: number) {
		return {
			projectId,
			trueQuality: 1 - trueRank * 0.1,
			trueRank,
			btRank,
			starRank,
			btRating: 1,
			starAverage: 4,
		};
	}

	it("sorts rows by true rank, marks top-3 membership and counts exact hits", () => {
		const summary = summarizeSimAdvantage({
			btSpearman: 0.8,
			starSpearman: 0.5,
			btTop3: 0.75,
			starTop3: 0.25,
			btNdcg5: 0.9,
			starNdcg5: 0.6,
			snapshot: [
				snap("p3", 3, 3, 9),
				snap("p1", 1, 1, 1),
				snap("p2", 2, 4, 2),
				snap("p4", 4, 2, 4),
				snap("p5", 5, 5, 3),
			],
		});
		expect(summary.snapshotByTrueRank.map((r) => r.projectId)).toEqual([
			"p1",
			"p2",
			"p3",
			"p4",
			"p5",
		]);
		expect(summary.top3Size).toBe(3);
		expect(summary.snapshotByTrueRank.filter((r) => r.isTrueTop3).map((r) => r.projectId)).toEqual([
			"p1",
			"p2",
			"p3",
		]);
		// BT: true-top-3 projects ranked in top 3 by BT = p1 (1), p2 (4 no), p3 (3 yes) => 2.
		expect(summary.btTop3Hits).toBe(2);
		// Stars: p1 (1 yes), p2 (2 yes), p3 (9 no) => 2.
		expect(summary.starTop3Hits).toBe(2);
		expect(summary.spearmanDelta).toBeCloseTo(0.3, 10);
		expect(summary.top3Delta).toBeCloseTo(0.5, 10);
		expect(summary.ndcg5Delta).toBeCloseTo(0.3, 10);
	});

	it("handles an empty or tiny snapshot safely", () => {
		const empty = summarizeSimAdvantage({
			btSpearman: 0,
			starSpearman: 0,
			btTop3: 0,
			starTop3: 0,
			btNdcg5: 0,
			starNdcg5: 0,
			snapshot: [],
		});
		expect(empty.top3Size).toBe(0);
		expect(empty.snapshotByTrueRank).toEqual([]);
		expect(empty.btTop3Hits).toBe(0);

		const one = summarizeSimAdvantage({
			btSpearman: 1,
			starSpearman: 1,
			btTop3: 1,
			starTop3: 1,
			btNdcg5: 1,
			starNdcg5: 1,
			snapshot: [snap("p1", 1, 1, 1)],
		});
		expect(one.top3Size).toBe(1);
		expect(one.btTop3Hits).toBe(1);
		expect(one.starTop3Hits).toBe(1);
	});
});

describe("metric formatting", () => {
	it("formats plain values and signed deltas per metric", () => {
		expect(formatMetricValue("spearman", 0.6283)).toBe("0.63");
		expect(formatMetricValue("ndcg5", 0.8266)).toBe("0.83");
		expect(formatMetricValue("top3", 0.556)).toBe("56%");
		expect(formatMetricValue("spearman", Number.NaN)).toBe("—");
		expect(formatMetricDelta("spearman", 0.231)).toBe("+0.23");
		expect(formatMetricDelta("ndcg5", -0.034)).toBe("-0.03");
		expect(formatMetricDelta("top3", 0.444)).toBe("+44 pts");
		expect(formatMetricDelta("top3", -0.111)).toBe("-11 pts");
		expect(formatMetricDelta("spearman", Number.POSITIVE_INFINITY)).toBe("—");
	});
});

// Keep the preset name type referenced so a preset rename breaks this test file loudly.
const presetNames: SimulationPresetName[] = [...SIM_PRESET_ORDER];
void presetNames;
