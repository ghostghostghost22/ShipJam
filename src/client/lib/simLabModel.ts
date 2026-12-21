/**
 * Pure Sim Lab model: preset copy, deterministic seed stepping, slider bounds
 * that mirror `simulationConfigSchema`, and the BT-vs-star advantage summary.
 * Chart geometry + metric formatting live in `simChartModel.ts` and are
 * re-exported here so pages/tests have a single import surface. Zero DOM imports.
 */
import type {
	SimulationConfig,
	SimulationPreset,
	SimulationPresetName,
	SimulationResult,
	SimulationSnapshotEntry,
} from "../../core/types";

export * from "./simChartModel";

/**
 * Default seed shown on first load. Chosen so the default `harshJudges` preset
 * shows a clear Bradley-Terry advantage on all three metrics while
 * `balancedExpo` stays near zero (the gap depends on the scenario).
 */
export const DEFAULT_SIM_SEED = 20261207;

/** Expands a preset + seed into a fully-populated config (defaults match `runSimulation`). */
export function resolveSimConfig(
	preset: SimulationPreset,
	seed: number,
): Required<SimulationConfig> {
	return {
		seed,
		numProjects: preset.numProjects,
		numJudges: preset.numJudges,
		trials: preset.trials,
		pairsPerJudge: preset.pairsPerJudge,
		noiseStdDev: preset.noiseStdDev ?? 0.5,
		judgeBiasStdDev: preset.judgeBiasStdDev ?? 0.5,
		randomVoteRate: preset.randomVoteRate ?? 0.05,
		coiDensity: preset.coiDensity ?? 0.1,
	};
}

/** Preset pill order (default selection in the UI is `harshJudges`). */
export const SIM_PRESET_ORDER: readonly SimulationPresetName[] = [
	"balancedExpo",
	"harshJudges",
	"noisySparse",
];

export const PRESET_META: Record<SimulationPresetName, { label: string; description: string }> = {
	balancedExpo: {
		label: "Balanced Expo",
		description: "Mild judge bias — both methods track quality fairly well.",
	},
	harshJudges: {
		label: "Harsh Judges",
		description: "Same vote budget, but some judges grade far harder than others.",
	},
	noisySparse: {
		label: "Noisy & Sparse",
		description: "More projects, fewer judges and pairs, noisy and random votes.",
	},
};

// ─── Deterministic seed stepping ─────────────────────────────────────────

/**
 * Pure integer hash + golden-ratio increment. Same input → same output, never
 * `Math.random()`. Returns a positive 32-bit integer.
 */
export function nextSeed(current: number): number {
	let x = Number.isFinite(current) ? Math.trunc(current) >>> 0 : DEFAULT_SIM_SEED;
	x = (x + 0x9e3779b9) >>> 0;
	x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
	x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
	x = (x ^ (x >>> 16)) >>> 0;
	return x === 0 ? 1 : x;
}

// ─── Slider metadata (bounds mirror simulationConfigSchema) ──────────────

export type SimSliderKey =
	| "numProjects"
	| "numJudges"
	| "pairsPerJudge"
	| "trials"
	| "judgeBiasStdDev"
	| "noiseStdDev"
	| "randomVoteRate"
	| "coiDensity";

export interface SimSliderField {
	key: SimSliderKey;
	label: string;
	min: number;
	max: number;
	step: number;
	/** Schema range shown next to the label, e.g. "2–60". */
	range: string;
}

export const SIM_SLIDER_FIELDS: readonly SimSliderField[] = [
	{ key: "numProjects", label: "Projects", min: 2, max: 60, step: 1, range: "2–60" },
	{ key: "numJudges", label: "Judges", min: 1, max: 100, step: 1, range: "1–100" },
	{ key: "pairsPerJudge", label: "Pairs per judge", min: 1, max: 60, step: 1, range: "1–60" },
	{ key: "trials", label: "Trials to average", min: 1, max: 50, step: 1, range: "1–50" },
	{
		key: "judgeBiasStdDev",
		label: "Judge harshness spread",
		min: 0,
		max: 10,
		step: 0.1,
		range: "0–10",
	},
	{ key: "noiseStdDev", label: "Vote noise", min: 0, max: 10, step: 0.1, range: "0–10" },
	{ key: "randomVoteRate", label: "Random vote rate", min: 0, max: 1, step: 0.01, range: "0–1" },
	{ key: "coiDensity", label: "Conflict density", min: 0, max: 1, step: 0.05, range: "0–1" },
];

/** Clamps and rounds a slider value into the schema bounds (keeps steps exact). */
export function clampSliderValue(field: SimSliderField, value: number): number {
	const safe = Number.isFinite(value) ? value : field.min;
	const clamped = Math.min(field.max, Math.max(field.min, safe));
	const steps = Math.round((clamped - field.min) / field.step);
	const snapped = field.min + steps * field.step;
	const rounded = Number(snapped.toFixed(4));
	return Math.min(field.max, Math.max(field.min, rounded));
}

export function formatSliderValue(key: SimSliderKey, value: number): string {
	if (key === "judgeBiasStdDev" || key === "noiseStdDev") return value.toFixed(1);
	if (key === "randomVoteRate" || key === "coiDensity") return value.toFixed(2);
	return String(Math.round(value));
}

// ─── Advantage summary ───────────────────────────────────────────────────

export interface SimSnapshotRow extends SimulationSnapshotEntry {
	isTrueTop3: boolean;
	isBtTop3: boolean;
	isStarTop3: boolean;
}

export interface SimAdvantageSummary {
	spearmanDelta: number;
	top3Delta: number;
	ndcg5Delta: number;
	btSpearman: number;
	starSpearman: number;
	btTop3: number;
	starTop3: number;
	btNdcg5: number;
	starNdcg5: number;
	/** Exact top-3 hits against ground truth in the final-trial snapshot (0..top3Size). */
	btTop3Hits: number;
	starTop3Hits: number;
	top3Size: number;
	/** Final-trial snapshot rows, ordered by true rank. */
	snapshotByTrueRank: SimSnapshotRow[];
}

type SimSummaryInput = Pick<
	SimulationResult,
	"btSpearman" | "starSpearman" | "btTop3" | "starTop3" | "btNdcg5" | "starNdcg5" | "snapshot"
>;

/** Summarises how much Bradley-Terry beats raw 1–5 star averages (positive = BT better). */
export function summarizeSimAdvantage(result: SimSummaryInput): SimAdvantageSummary {
	const snapshot = [...(result.snapshot ?? [])].sort(
		(a, b) => a.trueRank - b.trueRank || a.projectId.localeCompare(b.projectId),
	);
	const top3Size = Math.min(3, snapshot.length);
	const rows: SimSnapshotRow[] = snapshot.map((entry) => ({
		...entry,
		isTrueTop3: entry.trueRank <= top3Size,
		isBtTop3: entry.btRank <= top3Size,
		isStarTop3: entry.starRank <= top3Size,
	}));
	const countHits = (pick: (row: SimSnapshotRow) => boolean) =>
		rows.filter((row) => pick(row) && row.isTrueTop3).length;
	return {
		spearmanDelta: result.btSpearman - result.starSpearman,
		top3Delta: result.btTop3 - result.starTop3,
		ndcg5Delta: result.btNdcg5 - result.starNdcg5,
		btSpearman: result.btSpearman,
		starSpearman: result.starSpearman,
		btTop3: result.btTop3,
		starTop3: result.starTop3,
		btNdcg5: result.btNdcg5,
		starNdcg5: result.starNdcg5,
		btTop3Hits: countHits((row) => row.isBtTop3),
		starTop3Hits: countHits((row) => row.isStarTop3),
		top3Size,
		snapshotByTrueRank: rows,
	};
}
