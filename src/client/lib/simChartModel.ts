/**
 * Pure SVG chart geometry for the Sim Lab convergence chart: turns simulation
 * checkpoints into finite path strings, axis ticks and plot coordinates, and
 * formats metric values / deltas. Zero DOM imports; re-exported from
 * `simLabModel.ts`.
 */
import type { SimulationCheckpoint } from "../../core/types";

export type SimMetric = "spearman" | "top3" | "ndcg5";

export const SIM_METRICS: readonly SimMetric[] = ["spearman", "top3", "ndcg5"];

export const SIM_METRIC_LABELS: Record<SimMetric, string> = {
	spearman: "Spearman Rank",
	top3: "Top-3 Recall",
	ndcg5: "NDCG@5",
};

export interface SimChartPad {
	top: number;
	right: number;
	bottom: number;
	left: number;
}

export const SIM_CHART_PAD: SimChartPad = { top: 16, right: 16, bottom: 28, left: 44 };

export interface SimChartPoint {
	fraction: number;
	bt: number;
	star: number;
	x: number;
	btY: number;
	starY: number;
}

export interface SimChartYTick {
	value: number;
	y: number;
	label: string;
}

export interface SimChartXTick {
	fraction: number;
	x: number;
	label: string;
}

export interface SimChartGeometry {
	metric: SimMetric;
	width: number;
	height: number;
	pad: SimChartPad;
	plot: { left: number; top: number; right: number; bottom: number; width: number; height: number };
	yMin: number;
	yMax: number;
	btPath: string;
	starPath: string;
	points: SimChartPoint[];
	yTicks: SimChartYTick[];
	xTicks: SimChartXTick[];
	hasData: boolean;
}

const NICE_STEPS = [0.05, 0.1, 0.2, 0.25, 0.5] as const;

function round2(value: number): number {
	return Math.round(value * 100) / 100;
}

function clamp01(value: number): number {
	return Math.min(1, Math.max(0, value));
}

/** Plain value readout (no sign): Spearman/NDCG as 0.00, Top-3 as a percentage. */
export function formatMetricValue(metric: SimMetric, value: number): string {
	if (!Number.isFinite(value)) return "—";
	if (metric === "top3") return `${Math.round(value * 100)}%`;
	return value.toFixed(2);
}

/** Signed BT − Star delta: "+0.21" or "-0.08"; Top-3 in percentage points. */
export function formatMetricDelta(metric: SimMetric, delta: number): string {
	if (!Number.isFinite(delta)) return "—";
	const sign = delta >= 0 ? "+" : "-";
	if (metric === "top3") return `${sign}${Math.round(Math.abs(delta) * 100)} pts`;
	return `${sign}${Math.abs(delta).toFixed(2)}`;
}

function axisTickLabel(metric: SimMetric, value: number): string {
	if (metric === "top3" || metric === "ndcg5") return `${Math.round(value * 100)}%`;
	return Number(value.toFixed(2)).toString();
}

function metricPair(
	checkpoint: SimulationCheckpoint,
	metric: SimMetric,
): { bt: number; star: number } {
	if (metric === "top3") return { bt: checkpoint.top3Bt, star: checkpoint.top3Star };
	if (metric === "ndcg5") return { bt: checkpoint.ndcg5Bt, star: checkpoint.ndcg5Star };
	return { bt: checkpoint.spearmanBt, star: checkpoint.spearmanStar };
}

function axisDomain(metric: SimMetric, values: readonly number[]): { min: number; max: number } {
	const hardMin = metric === "spearman" ? -1 : 0;
	const hardMax = 1;
	if (values.length === 0) return { min: hardMin, max: hardMax };
	let lo = Math.min(...values);
	let hi = Math.max(...values);
	if (hi - lo < 0.25) {
		const mid = (hi + lo) / 2;
		lo = mid - 0.125;
		hi = mid + 0.125;
	}
	const rawStep = (hi - lo) / 4;
	const step = NICE_STEPS.find((s) => s >= rawStep) ?? NICE_STEPS[NICE_STEPS.length - 1] ?? 0.5;
	let min = Math.floor(lo / step) * step;
	let max = Math.ceil(hi / step) * step;
	if (max - min < step * 2) max = min + step * 2;
	min = Math.max(hardMin, round2(min));
	max = Math.min(hardMax, round2(max));
	if (max - min < step) max = Math.min(hardMax, round2(min + step));
	return { min, max };
}

/**
 * Turns simulation checkpoints into an SVG-ready geometry object. Pure and
 * total: non-finite values are dropped, an empty checkpoint list yields empty
 * path strings (`""`), finite axis ticks and `hasData: false`.
 */
export function buildSimChartPoints(
	checkpoints: readonly SimulationCheckpoint[],
	metric: SimMetric,
	width: number,
	height: number,
	pad: Partial<SimChartPad> = {},
): SimChartGeometry {
	const w = Number.isFinite(width) && width > 0 ? width : 640;
	const h = Number.isFinite(height) && height > 0 ? height : 260;
	const resolvedPad: SimChartPad = {
		top: pad.top ?? SIM_CHART_PAD.top,
		right: pad.right ?? SIM_CHART_PAD.right,
		bottom: pad.bottom ?? SIM_CHART_PAD.bottom,
		left: pad.left ?? SIM_CHART_PAD.left,
	};
	const plotW = Math.max(1, w - resolvedPad.left - resolvedPad.right);
	const plotH = Math.max(1, h - resolvedPad.top - resolvedPad.bottom);
	const left = resolvedPad.left;
	const top = resolvedPad.top;
	const right = left + plotW;
	const bottom = top + plotH;

	const rows = (checkpoints ?? [])
		.map((cp) => ({ fraction: cp.fraction, ...metricPair(cp, metric) }))
		.filter((r) => Number.isFinite(r.fraction) && Number.isFinite(r.bt) && Number.isFinite(r.star));

	const values = rows.flatMap((r) => [r.bt, r.star]);
	const domain = axisDomain(metric, values);
	const span = domain.max - domain.min || 1;
	const yFor = (v: number) =>
		top + (1 - (Math.min(domain.max, Math.max(domain.min, v)) - domain.min) / span) * plotH;
	const xFor = (fraction: number) => left + clamp01(fraction) * plotW;

	const yTicks: SimChartYTick[] = [];
	const tickSpan = domain.max - domain.min;
	if (Number.isFinite(tickSpan) && tickSpan > 0) {
		const rawStep = tickSpan / 4;
		const step = NICE_STEPS.find((s) => s >= rawStep - 1e-9) ?? 0.5;
		const count = Math.min(12, Math.floor(tickSpan / step + 1e-6));
		for (let i = 0; i <= count; i++) {
			const value = round2(Math.min(domain.max, domain.min + i * step));
			yTicks.push({ value, y: round2(yFor(value)), label: axisTickLabel(metric, value) });
		}
	}

	const points: SimChartPoint[] = rows.map((r) => {
		const x = round2(xFor(r.fraction));
		return {
			fraction: r.fraction,
			bt: r.bt,
			star: r.star,
			x,
			btY: round2(yFor(r.bt)),
			starY: round2(yFor(r.star)),
		};
	});
	const xTicks: SimChartXTick[] = points.map((p) => ({
		fraction: p.fraction,
		x: p.x,
		label: `${Math.round(clamp01(p.fraction) * 100)}%`,
	}));
	const pathOf = (pick: (p: SimChartPoint) => number): string =>
		points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${pick(p)}`).join(" ");

	return {
		metric,
		width: w,
		height: h,
		pad: resolvedPad,
		plot: { left, top, right, bottom, width: plotW, height: plotH },
		yMin: domain.min,
		yMax: domain.max,
		btPath: points.length > 0 ? pathOf((p) => p.btY) : "",
		starPath: points.length > 0 ? pathOf((p) => p.starY) : "",
		points,
		yTicks,
		xTicks,
		hasData: points.length > 0,
	};
}
