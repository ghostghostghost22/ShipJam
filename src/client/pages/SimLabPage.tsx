/**
 * SimLabPage — 100% local Monte Carlo Sim Lab (`/e/:slug/lab`). Runs the pure
 * core `runSimulation` in the browser (zero server calls, debounced ~80 ms),
 * reports the measured runtime and compares Bradley-Terry with raw 1–5 stars.
 */
import { FlaskConical, Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { EventBundle } from "../../core/api";
import { runSimulation, SIMULATION_PRESETS } from "../../core/simulation";
import type {
	SimulationConfig,
	SimulationPreset,
	SimulationPresetName,
	SimulationResult,
} from "../../core/types";
import { SimControlsPanel } from "../components/sim/SimControlsPanel";
import { SimConvergenceChart } from "../components/sim/SimConvergenceChart";
import { SimRankComparison } from "../components/sim/SimRankComparison";
import { Badge, cx } from "../components/Ui";
import {
	clampSliderValue,
	DEFAULT_SIM_SEED,
	formatMetricDelta,
	formatMetricValue,
	nextSeed,
	PRESET_META,
	resolveSimConfig,
	SIM_METRIC_LABELS,
	SIM_SLIDER_FIELDS,
	type SimMetric,
	type SimSliderKey,
	summarizeSimAdvantage,
} from "../lib/simLabModel";

const DEBOUNCE_MS = 80;
const DEFAULT_PRESET: SimulationPresetName = "harshJudges";

function presetFor(name: SimulationPresetName): SimulationPreset {
	const preset = SIMULATION_PRESETS[name];
	if (!preset) throw new Error(`Unknown simulation preset: ${name}`);
	return preset;
}

function sameSimConfig(a: Required<SimulationConfig>, b: Required<SimulationConfig>): boolean {
	return (
		a.seed === b.seed &&
		a.numProjects === b.numProjects &&
		a.numJudges === b.numJudges &&
		a.trials === b.trials &&
		a.pairsPerJudge === b.pairsPerJudge &&
		a.noiseStdDev === b.noiseStdDev &&
		a.judgeBiasStdDev === b.judgeBiasStdDev &&
		a.randomVoteRate === b.randomVoteRate &&
		a.coiDensity === b.coiDensity
	);
}

interface SimRun {
	config: Required<SimulationConfig>;
	result: SimulationResult;
	ms: number;
}

function runAndTime(config: Required<SimulationConfig>): SimRun {
	const t0 = performance.now();
	const result = runSimulation(config);
	return { config, result, ms: performance.now() - t0 };
}

function initialRun(): SimRun {
	return runAndTime(resolveSimConfig(presetFor(DEFAULT_PRESET), DEFAULT_SIM_SEED));
}

type DeltaDirection = "ok" | "alert" | "neutral";

function directionOf(delta: number): DeltaDirection {
	if (!Number.isFinite(delta) || Math.abs(delta) < 0.0005) return "neutral";
	return delta > 0 ? "ok" : "alert";
}

const DELTA_TEXT: Record<DeltaDirection, string> = {
	ok: "text-ok",
	alert: "text-alert",
	neutral: "text-ink",
};

function DeltaTile({
	label,
	deltaText,
	btText,
	starText,
	direction,
}: {
	label: string;
	deltaText: string;
	btText: string;
	starText: string;
	direction: DeltaDirection;
}) {
	return (
		<div className="flex h-full min-w-0 flex-col justify-between gap-1 rounded-xl border border-line bg-surface px-3 py-2.5">
			<p className="truncate text-[10px] font-semibold uppercase tracking-[0.1em] text-faint">
				{label}
			</p>
			<p
				className={cx(
					"font-mono text-xl font-semibold leading-tight tabular-nums",
					DELTA_TEXT[direction],
				)}
			>
				{deltaText}
			</p>
			<p className="truncate font-mono text-[11px] tabular-nums text-muted">
				BT {btText} · Stars {starText}
			</p>
		</div>
	);
}

export interface SimLabPageProps {
	bundle: EventBundle;
}

export function SimLabPage({ bundle }: SimLabPageProps) {
	const [presetName, setPresetName] = useState<SimulationPresetName>(DEFAULT_PRESET);
	const [state, setState] = useState<SimRun>(initialRun);
	const [config, setConfig] = useState<Required<SimulationConfig>>(state.config);
	const [metric, setMetric] = useState<SimMetric>("spearman");
	const customized = !sameSimConfig(resolveSimConfig(presetFor(presetName), config.seed), config);

	const pending = !sameSimConfig(state.config, config);
	useEffect(() => {
		if (!pending) return;
		const timer = window.setTimeout(() => setState(runAndTime(config)), DEBOUNCE_MS);
		return () => window.clearTimeout(timer);
	}, [config, pending]);

	const summary = useMemo(() => summarizeSimAdvantage(state.result), [state.result]);
	const sliderFields = useMemo(() => new Map(SIM_SLIDER_FIELDS.map((f) => [f.key, f])), []);

	const handlePresetChange = (name: SimulationPresetName) => {
		setPresetName(name);
		setConfig(resolveSimConfig(presetFor(name), config.seed));
	};
	const handleSliderChange = (key: SimSliderKey, value: number) => {
		const field = sliderFields.get(key);
		if (!field) return;
		const next = clampSliderValue(field, value);
		setConfig((prev) => (prev[key] === next ? prev : { ...prev, [key]: next }));
	};
	const handleNewSeed = () => setConfig((prev) => ({ ...prev, seed: nextSeed(prev.seed) }));
	const handleResetPreset = () => setConfig(resolveSimConfig(presetFor(presetName), config.seed));

	const deltas: Array<{
		metric: SimMetric;
		label: string;
		delta: number;
		bt: number;
		star: number;
	}> = [
		{
			metric: "spearman",
			label: "Spearman Δ",
			delta: summary.spearmanDelta,
			bt: summary.btSpearman,
			star: summary.starSpearman,
		},
		{
			metric: "top3",
			label: "Top-3 Δ",
			delta: summary.top3Delta,
			bt: summary.btTop3,
			star: summary.starTop3,
		},
		{
			metric: "ndcg5",
			label: "NDCG@5 Δ",
			delta: summary.ndcg5Delta,
			bt: summary.btNdcg5,
			star: summary.starNdcg5,
		},
	];

	return (
		<div className="mx-auto max-w-6xl space-y-4 px-4 py-5 sm:px-6 sm:py-6">
			<header className="min-w-0">
				<div className="flex flex-wrap items-center gap-2">
					<span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-faint">
						<FlaskConical size={13} aria-hidden="true" />
						Sim Lab
					</span>
					<Badge tone="neutral">Runs locally · no server calls</Badge>
					<Badge tone={customized ? "info" : "accent"}>
						{customized ? "Custom sliders" : `${PRESET_META[presetName].label} preset`}
					</Badge>
				</div>
				<h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-ink sm:text-[1.75rem]">
					Why pairwise beats star averages
				</h1>
				<p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted">
					A Monte Carlo test bench for {bundle.event.name}: simulated projects with hidden true quality,
					simulated judges with limited attention, and two scoring methods given the same vote budget.
				</p>
			</header>

			<div className="rounded-xl border border-info/25 bg-info-soft px-3.5 py-3 text-xs leading-relaxed text-ink sm:text-sm">
				<p>
					Each simulated judge only sees a slice of the projects, so raw 1–5 star averages mix a
					project&apos;s quality with whoever happened to rate it — a harsh judge&apos;s favourites look
					worse than they are, and a generous judge&apos;s favourites look better.
				</p>
				<p className="mt-1">
					Bradley-Terry only uses within-judge win/loss outcomes, so judge harshness largely cancels out;
					if every judge rated every project, the gap between the two methods would shrink. That is why
					the gap below depends on the scenario, not just on the math.
				</p>
			</div>

			<div className="grid gap-4 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)] lg:items-start">
				<SimControlsPanel
					presetName={presetName}
					config={config}
					onPresetChange={handlePresetChange}
					onSliderChange={handleSliderChange}
					onNewSeed={handleNewSeed}
					onResetPreset={handleResetPreset}
				/>

				<div className="min-w-0 space-y-4">
					<div className="flex flex-wrap items-center justify-between gap-2 text-xs">
						<p className="text-muted">
							<span className="font-semibold text-ink">{config.numProjects} projects</span> ·{" "}
							{config.numJudges} judges · {config.pairsPerJudge} pairs each · {config.trials} trial
							{config.trials === 1 ? "" : "s"}
						</p>
						<p className="inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-muted">
							{pending ? (
								<>
									<Loader2 size={12} aria-hidden="true" className="animate-spin" />
									Running simulation…
								</>
							) : (
								<>
									Completed in{" "}
									<span className="font-semibold text-ink">{Math.max(1, Math.round(state.ms))} ms</span>
								</>
							)}
						</p>
					</div>

					<div className="grid gap-2.5 sm:grid-cols-3" aria-busy={pending}>
						{deltas.map((d) => (
							<DeltaTile
								key={d.metric}
								label={d.label}
								deltaText={formatMetricDelta(d.metric, d.delta)}
								btText={formatMetricValue(d.metric, d.bt)}
								starText={formatMetricValue(d.metric, d.star)}
								direction={directionOf(d.delta)}
							/>
						))}
					</div>
					<p className="text-[11px] leading-relaxed text-faint">
						Δ = Bradley-Terry minus raw 1–5 star average across averaged trials. Positive{" "}
						<span className="text-ok">green</span> means pairwise ranking tracked true quality better;
						Top-3 is shown in percentage points (average overlap with the true top 3).
					</p>

					<SimConvergenceChart
						checkpoints={state.result.checkpoints}
						metric={metric}
						onMetricChange={setMetric}
					/>

					<p className="text-[11px] leading-relaxed text-faint">
						Current chart metric:{" "}
						<span className="font-medium text-muted">{SIM_METRIC_LABELS[metric]}</span>. Budget check:{" "}
						{state.result.totalTraversalComparisons} pairwise votes and {state.result.totalStarVisits}{" "}
						star ratings were spent — identical project-evaluation budget for both methods.
					</p>

					<SimRankComparison summary={summary} />
				</div>
			</div>
		</div>
	);
}
