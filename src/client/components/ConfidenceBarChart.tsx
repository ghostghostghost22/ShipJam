/**
 * ConfidenceBarChart — pure SVG 95% CI error-bar chart for Bradley-Terry Elo
 * ratings (zero chart libraries). One horizontal row per active project with
 * an aligned Elo axis, 1500 baseline, CI whisker coloured by separation status
 * and a point-estimate marker. Stacks cleanly at 390px; no label overlap.
 */
import type { ReactNode } from "react";
import type { SeparationStatus } from "../../core/types";
import type { RankedRow } from "../lib/resultsModel";
import { chartTicks, computeChartDomain, formatElo, formatProbPct } from "../lib/resultsModel";
import { navigate, projectPath } from "../lib/router";
import { Badge, cx, FOCUS_RING, type Tone } from "./Ui";

const VB_W = 420;
const PAD_X = 10;
/** Fixed SVG height per row (matches the viewBox height so nothing distorts). */
const ROW_H = 44;
const AXIS_H = 22;

function xFor(elo: number, minElo: number, maxElo: number): number {
	const span = maxElo - minElo || 1;
	const t = Math.min(1, Math.max(0, (elo - minElo) / span));
	return PAD_X + t * (VB_W - 2 * PAD_X);
}

const STATUS_META: Record<SeparationStatus, { label: string; tone: Tone; color: string }> = {
	locked: { label: "Locked", tone: "ok", color: "var(--ok)" },
	close: { label: "Close", tone: "warn", color: "var(--warn)" },
	unranked: { label: "Unranked", tone: "neutral", color: "var(--border-strong)" },
};

function AxisSvg({ minElo, maxElo, ticks }: { minElo: number; maxElo: number; ticks: number[] }) {
	return (
		<svg
			viewBox={`0 0 ${VB_W} ${AXIS_H}`}
			className="h-6 w-full"
			aria-hidden="true"
			focusable="false"
		>
			{ticks.map((tick, i) => {
				const anchor = i === 0 ? "start" : i === ticks.length - 1 ? "end" : "middle";
				return (
					<text
						key={tick}
						x={xFor(tick, minElo, maxElo)}
						y={AXIS_H - 7}
						textAnchor={anchor}
						fontSize={10}
						fill="var(--text-faint)"
						className="font-mono"
					>
						{tick}
					</text>
				);
			})}
		</svg>
	);
}

interface RowSvgProps {
	row: RankedRow;
	minElo: number;
	maxElo: number;
	ticks: number[];
}

function RowSvg({ row, minElo, maxElo, ticks }: RowSvgProps) {
	const e = row.entry;
	const meta = STATUS_META[e.separationStatus];
	const low = xFor(Math.min(e.ciLowElo, e.ratingElo), minElo, maxElo);
	const high = xFor(Math.max(e.ciHighElo, e.ratingElo), minElo, maxElo);
	const pointX = xFor(e.ratingElo, minElo, maxElo);
	const cy = ROW_H / 2;
	const title = row.project?.title ?? e.projectId;
	const markerColor =
		row.rank === 1 && e.separationStatus === "locked" ? "var(--ok)" : "var(--accent)";
	return (
		<svg
			viewBox={`0 0 ${VB_W} ${ROW_H}`}
			className="h-auto w-full"
			role="img"
			aria-label={`${title}: Elo ${formatElo(e.ratingElo)}, 95% confidence interval ${formatElo(e.ciLowElo)} to ${formatElo(e.ciHighElo)}, ${meta.label}`}
			focusable="false"
		>
			{ticks.map((tick) => (
				<line
					key={tick}
					x1={xFor(tick, minElo, maxElo)}
					x2={xFor(tick, minElo, maxElo)}
					y1={0}
					y2={ROW_H}
					stroke="var(--border)"
					strokeWidth={1}
				/>
			))}
			{minElo <= 1500 && maxElo >= 1500 ? (
				<line
					x1={xFor(1500, minElo, maxElo)}
					x2={xFor(1500, minElo, maxElo)}
					y1={0}
					y2={ROW_H}
					stroke="var(--border-strong)"
					strokeWidth={1}
					strokeDasharray="3 3"
				/>
			) : null}
			<line
				x1={low}
				x2={high}
				y1={cy}
				y2={cy}
				stroke={meta.color}
				strokeWidth={5}
				strokeLinecap="round"
				opacity={e.separationStatus === "unranked" ? 0.7 : 0.9}
			/>
			<line x1={low} x2={low} y1={cy - 7} y2={cy + 7} stroke={meta.color} strokeWidth={1.5} />
			<line x1={high} x2={high} y1={cy - 7} y2={cy + 7} stroke={meta.color} strokeWidth={1.5} />
			<circle
				cx={pointX}
				cy={cy}
				r={4.5}
				fill={markerColor}
				stroke="var(--surface)"
				strokeWidth={1.5}
			/>
		</svg>
	);
}

export interface ConfidenceBarChartProps {
	slug: string;
	rows: readonly RankedRow[];
	emptyState?: ReactNode;
}

export function ConfidenceBarChart({ slug, rows, emptyState }: ConfidenceBarChartProps) {
	const domain = computeChartDomain(rows.map((r) => r.entry));
	// 200-Elo gridline intervals snapped to multiples of 200 (1200, 1400, 1600 …).
	const ticks = chartTicks(domain, 200, true);

	if (rows.length === 0) {
		return <>{emptyState ?? null}</>;
	}

	return (
		<figure className="m-0">
			<figcaption className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
				<span>
					<span className="font-semibold text-ink">95% confidence intervals</span> — point marker is the
					Elo estimate; the bar shows the plausible range.
				</span>
				<span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
					<span className="inline-flex items-center gap-1.5">
						<span aria-hidden="true" className="inline-block h-1 w-3 rounded-full bg-ok" />
						Locked
					</span>
					<span className="inline-flex items-center gap-1.5">
						<span aria-hidden="true" className="inline-block h-1 w-3 rounded-full bg-warn" />
						Close
					</span>
					<span className="inline-flex items-center gap-1.5">
						<span aria-hidden="true" className="inline-block h-1 w-3 rounded-full bg-line-strong" />
						Unranked
					</span>
				</span>
			</figcaption>

			{/* Mobile axis (chart spans the full row width here). */}
			<div className="px-2 sm:hidden">
				<AxisSvg minElo={domain.minElo} maxElo={domain.maxElo} ticks={ticks} />
			</div>

			{/* Desktop axis aligned with the chart column. */}
			<div className="hidden px-2 sm:grid sm:grid-cols-[216px_minmax(0,1fr)_auto] sm:items-end sm:gap-x-4">
				<span aria-hidden="true" />
				<AxisSvg minElo={domain.minElo} maxElo={domain.maxElo} ticks={ticks} />
				<span aria-hidden="true" />
			</div>

			<ol className="mt-0.5 space-y-1">
				{rows.map((row) => {
					const e = row.entry;
					const meta = STATUS_META[e.separationStatus];
					const title = row.project?.title ?? e.projectId;
					const href = projectPath(slug, e.projectId);
					const halfWidth = Math.max(0, (e.ciHighElo - e.ciLowElo) / 2);
					return (
						<li
							key={e.projectId}
							className="group grid grid-cols-1 gap-x-4 gap-y-1.5 rounded-lg px-2 py-2 transition-colors hover:bg-subtle/60 focus-within:bg-subtle/60 sm:grid-cols-[216px_minmax(0,1fr)_auto] sm:items-center"
						>
							{/* Rank + project link */}
							<div className="flex min-w-0 items-center gap-2">
								<span className="inline-flex h-6 min-w-7 shrink-0 items-center justify-center rounded-md border border-line bg-surface px-1.5 font-mono text-[11px] font-semibold text-muted">
									#{row.rank}
								</span>
								<div className="min-w-0">
									<a
										href={href}
										onClick={(ev) => {
											if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;
											ev.preventDefault();
											navigate(href);
										}}
										className={cx(
											"block truncate text-sm font-semibold text-ink hover:text-accent",
											FOCUS_RING,
										)}
									>
										{title}
									</a>
									<p className="truncate font-mono text-[11px] text-faint">
										{row.project?.tableCode ? `Table ${row.project.tableCode}` : "Table unassigned"}
									</p>
								</div>
							</div>

							{/* CI chart */}
							<div className="min-w-0">
								<RowSvg row={row} minElo={domain.minElo} maxElo={domain.maxElo} ticks={ticks} />
							</div>

							{/* Numbers + status */}
							<div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:max-w-44 sm:flex-col sm:items-end sm:gap-0.5">
								<p className="whitespace-nowrap font-mono text-sm font-semibold tabular-nums text-ink">
									{formatElo(e.ratingElo)}
									<span className="ml-1 text-xs font-normal text-muted">±{Math.round(halfWidth)}</span>
								</p>
								<div className="flex items-center gap-2">
									<span
										className="whitespace-nowrap font-mono text-[11px] text-muted"
										title={`${e.wins} wins, ${e.losses} losses, ${e.ties} ties`}
									>
										{e.wins}–{e.losses}–{e.ties}
									</span>
									<Badge tone={meta.tone}>{meta.label}</Badge>
								</div>
							</div>

							{/* Detail line: visible on mobile, on hover/focus on desktop */}
							<p className="text-[11px] text-muted sm:col-start-2 sm:hidden sm:group-hover:block sm:group-focus-within:block">
								P(beats next): <span className="font-mono">{formatProbPct(e.probBeatsNext)}</span> ·{" "}
								{e.comparisons} comparisons
							</p>
						</li>
					);
				})}
			</ol>
		</figure>
	);
}
