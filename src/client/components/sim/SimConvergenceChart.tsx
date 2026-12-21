/**
 * SimConvergenceChart — responsive pure-SVG convergence chart (zero chart libs):
 * Bradley-Terry (`--accent`, solid) vs raw 1–5 star averages (`--info`, dashed)
 * across ~10 budget checkpoints, with metric pills and a hover/focus crosshair
 * readout showing exact BT vs Star values.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { SimulationCheckpoint } from "../../../core/types";
import {
	buildSimChartPoints,
	formatMetricValue,
	SIM_METRIC_LABELS,
	SIM_METRICS,
	type SimMetric,
} from "../../lib/simLabModel";
import { cx, FOCUS_RING } from "../Ui";

export interface SimConvergenceChartProps {
	checkpoints: readonly SimulationCheckpoint[];
	metric: SimMetric;
	onMetricChange: (metric: SimMetric) => void;
}

export function SimConvergenceChart({
	checkpoints,
	metric,
	onMetricChange,
}: SimConvergenceChartProps) {
	const wrapRef = useRef<HTMLDivElement | null>(null);
	const [width, setWidth] = useState(640);
	const [active, setActive] = useState<number | null>(null);

	useEffect(() => {
		const el = wrapRef.current;
		if (!el) return;
		const update = () => {
			const w = el.clientWidth;
			if (w > 0) setWidth(Math.max(280, Math.round(w)));
		};
		update();
		if (typeof ResizeObserver === "undefined") {
			window.addEventListener("resize", update);
			return () => window.removeEventListener("resize", update);
		}
		const ro = new ResizeObserver(update);
		ro.observe(el);
		return () => ro.disconnect();
	}, []);

	const height = width < 460 ? 224 : 272;
	const geo = useMemo(
		() => buildSimChartPoints(checkpoints, metric, width, height),
		[checkpoints, metric, width, height],
	);
	const { plot } = geo;

	const activeIdx = active !== null && active >= 0 && active < geo.points.length ? active : null;
	const focusPoint = activeIdx !== null ? geo.points[activeIdx] : undefined;
	const finalPoint = geo.points[geo.points.length - 1];
	const shown = focusPoint ?? finalPoint;
	const labelEvery = geo.width < 430 ? 2 : 1;

	const metricLabel = SIM_METRIC_LABELS[metric];
	const ariaLabel = finalPoint
		? `${metricLabel} convergence: Bradley-Terry ${formatMetricValue(metric, finalPoint.bt)} versus raw star averages ${formatMetricValue(metric, finalPoint.star)} at the final checkpoint.`
		: `${metricLabel} convergence chart with no checkpoints yet.`;

	return (
		<section className="min-w-0 rounded-xl border border-line bg-surface p-3 sm:p-4">
			<div className="flex flex-wrap items-start justify-between gap-2">
				<div className="min-w-0">
					<h2 className="font-display text-base font-semibold text-ink">
						Accuracy over the vote budget
					</h2>
					<p className="mt-0.5 text-xs leading-relaxed text-muted">
						X-axis: share of the planned votes cast. Hover or focus a checkpoint for exact values.
					</p>
				</div>
				<fieldset className="m-0 flex shrink-0 flex-nowrap items-center rounded-lg border border-line bg-bg p-0.5">
					<legend className="sr-only">Chart metric</legend>
					{SIM_METRICS.map((m) => {
						const on = metric === m;
						return (
							<button
								key={m}
								type="button"
								aria-pressed={on}
								onClick={() => onMetricChange(m)}
								className={cx(
									"inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-md px-2 text-[11px] font-medium transition-colors sm:px-2.5 sm:text-xs",
									on ? "bg-subtle text-ink" : "text-muted hover:text-ink",
									FOCUS_RING,
								)}
							>
								{SIM_METRIC_LABELS[m]}
							</button>
						);
					})}
				</fieldset>
			</div>

			<div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
				<span className="inline-flex items-center gap-1.5 text-muted">
					<span aria-hidden="true" className="h-0.5 w-4 rounded-full bg-accent" />
					Bradley-Terry
				</span>
				<span className="inline-flex items-center gap-1.5 text-muted">
					<span aria-hidden="true" className="h-0 w-4 border-t-2 border-dashed border-info" />
					Raw 1–5 stars
				</span>
				<span className="ml-auto font-mono text-[11px] tabular-nums text-ink" aria-live="polite">
					{shown
						? `${activeIdx !== null ? "At" : "Final"} ${Math.round(shown.fraction * 100)}% · BT ${formatMetricValue(metric, shown.bt)} · Stars ${formatMetricValue(metric, shown.star)}`
						: "No checkpoints"}
				</span>
			</div>

			<div ref={wrapRef} className="relative mt-2 w-full" onPointerLeave={() => setActive(null)}>
				{geo.points.length === 0 ? (
					<div className="flex h-44 items-center justify-center rounded-lg border border-dashed border-line text-xs text-muted">
						Run a simulation to plot convergence.
					</div>
				) : (
					<>
						<svg
							width={geo.width}
							height={geo.height}
							viewBox={`0 0 ${geo.width} ${geo.height}`}
							role="img"
							aria-label={ariaLabel}
							className="block h-auto w-full select-none"
						>
							<title>{ariaLabel}</title>

							{/* Gridlines + Y axis ticks */}
							{geo.yTicks.map((t) => (
								<g key={`y-${t.value}`}>
									<line
										x1={plot.left}
										x2={plot.right}
										y1={t.y}
										y2={t.y}
										stroke="var(--border)"
										strokeWidth={1}
									/>
									<text
										x={plot.left - 6}
										y={t.y + 3}
										textAnchor="end"
										fontSize={10}
										fill="var(--text-faint)"
										className="font-mono"
									>
										{t.label}
									</text>
								</g>
							))}
							{metric === "spearman" && geo.yMin < 0 && geo.yMax > 0 ? (
								<line
									x1={plot.left}
									x2={plot.right}
									y1={plot.top + (1 - (0 - geo.yMin) / (geo.yMax - geo.yMin)) * plot.height}
									y2={plot.top + (1 - (0 - geo.yMin) / (geo.yMax - geo.yMin)) * plot.height}
									stroke="var(--border-strong)"
									strokeWidth={1}
								/>
							) : null}

							{/* X axis ticks */}
							{geo.xTicks.map((t, i) =>
								i % labelEvery === 0 || i === geo.xTicks.length - 1 ? (
									<text
										key={`x-${t.x}-${i}`}
										x={t.x}
										y={plot.bottom + 16}
										textAnchor="middle"
										fontSize={10}
										fill="var(--text-faint)"
										className="font-mono"
									>
										{t.label}
									</text>
								) : null,
							)}

							{/* Series: raw stars first (dashed), BT on top (solid) */}
							{geo.starPath ? (
								<path
									d={geo.starPath}
									fill="none"
									stroke="var(--info)"
									strokeWidth={2}
									strokeDasharray="5 4"
									strokeLinecap="round"
									strokeLinejoin="round"
								/>
							) : null}
							{geo.btPath ? (
								<path
									d={geo.btPath}
									fill="none"
									stroke="var(--accent)"
									strokeWidth={2.4}
									strokeLinecap="round"
									strokeLinejoin="round"
								/>
							) : null}

							{geo.points.map((p, i) => (
								<g key={`pt-${i}`}>
									<circle cx={p.x} cy={p.starY} r={2.2} fill="var(--info)" />
									<circle cx={p.x} cy={p.btY} r={2.6} fill="var(--accent)" />
								</g>
							))}

							{/* Hover / focus crosshair */}
							{focusPoint ? (
								<g pointerEvents="none">
									<line
										x1={focusPoint.x}
										x2={focusPoint.x}
										y1={plot.top}
										y2={plot.bottom}
										stroke="var(--border-strong)"
										strokeWidth={1}
										strokeDasharray="3 3"
									/>
									<circle
										cx={focusPoint.x}
										cy={focusPoint.starY}
										r={4.5}
										fill="var(--info)"
										stroke="var(--surface)"
										strokeWidth={1.5}
									/>
									<circle
										cx={focusPoint.x}
										cy={focusPoint.btY}
										r={5}
										fill="var(--accent)"
										stroke="var(--surface)"
										strokeWidth={1.5}
									/>
								</g>
							) : null}
						</svg>

						{/* Keyboard/touch targets per checkpoint, aligned over the plot */}
						{geo.points.map((p, i) => (
							<button
								key={`hit-${i}`}
								type="button"
								aria-pressed={activeIdx === i}
								aria-label={`Checkpoint ${Math.round(p.fraction * 100)} percent: Bradley-Terry ${formatMetricValue(metric, p.bt)}, raw 1–5 stars ${formatMetricValue(metric, p.star)}`}
								onPointerEnter={() => setActive(i)}
								onFocus={() => setActive(i)}
								onBlur={() => setActive((cur) => (cur === i ? null : cur))}
								onClick={() => setActive(i)}
								className="absolute cursor-default rounded-sm opacity-0 focus-visible:bg-accent-soft/70 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent)]"
								style={{
									left: `${(p.x / geo.width) * 100}%`,
									top: `${(plot.top / geo.height) * 100}%`,
									width: `${(plot.width / geo.points.length / geo.width) * 100}%`,
									height: `${((plot.height + 16) / geo.height) * 100}%`,
									transform: "translateX(-50%)",
								}}
							/>
						))}
					</>
				)}
			</div>
		</section>
	);
}
