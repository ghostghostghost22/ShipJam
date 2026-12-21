/**
 * DiagnosticsTables — presentational pieces for the Diagnostics tab:
 * integrity summary strip, left-pick position meter and per-judge metrics.
 */
import type { SanitizedJudge } from "../../../core/api";
import type { DiagnosticsReport, JudgeDiagnosticMetrics } from "../../../core/types";
import { Badge, cx, type Tone } from "../Ui";

const DOT_TONE: Record<Tone, string> = {
	neutral: "bg-[var(--border-strong)]",
	accent: "bg-[var(--accent)]",
	ok: "bg-[var(--ok)]",
	warn: "bg-[var(--warn)]",
	alert: "bg-[var(--alert)]",
	info: "bg-[var(--info)]",
};

function SummaryTile({
	label,
	value,
	hint,
	tone,
}: {
	label: string;
	value: string;
	hint?: string;
	tone: Tone;
}) {
	return (
		<div className="rounded-lg border border-line bg-surface px-2.5 py-2">
			<p className="flex items-start gap-1.5 text-[11px] font-semibold uppercase leading-snug tracking-[0.02em] text-faint">
				<span
					aria-hidden="true"
					className={cx("mt-1 inline-block h-1.5 w-1.5 shrink-0 rounded-full", DOT_TONE[tone])}
				/>
				<span className="min-w-0">{label}</span>
			</p>
			<p className="mt-0.5 font-mono text-lg font-semibold leading-tight tabular-nums text-ink">
				{value}
				{hint ? <span className="ml-1 text-[11px] font-normal text-faint">{hint}</span> : null}
			</p>
		</div>
	);
}

/** Alert summary strip: one tile per integrity signal, coloured by severity. */
export function DiagnosticsSummaryStrip({ report }: { report: DiagnosticsReport }) {
	const bias = report.positionBiasAlerts.length;
	const fast = report.fastVotes.total;
	const globalCycles = report.globalCycles.totalCount;
	const judgeCycles = report.judgeCycles.totalCount;
	const groups = report.disconnectedComponents.length;
	const under = report.exposureSkew.underexposed.length;
	const skewTone: Tone =
		report.exposureSkew.severity === "alert"
			? "alert"
			: report.exposureSkew.severity === "warn"
				? "warn"
				: "ok";

	const tiles: Array<{ label: string; value: string; hint?: string; tone: Tone }> = [
		{
			label: "Position-bias alerts",
			value: String(bias),
			hint: bias > 0 ? "review" : "clear",
			tone: bias > 0 ? "alert" : "ok",
		},
		{
			label: "Fast votes",
			value: String(fast),
			hint: "under 10s",
			tone: fast > 0 ? "warn" : "ok",
		},
		{
			label: "Global 3-cycles",
			value: String(globalCycles),
			tone: globalCycles > 0 ? "warn" : "ok",
		},
		{
			label: "Per-judge 3-cycles",
			value: String(judgeCycles),
			tone: judgeCycles > 0 ? "warn" : "ok",
		},
		{
			label: "Disconnected groups",
			value: String(groups),
			tone: groups > 1 ? "warn" : "ok",
		},
		{
			label: "Under-exposed projects",
			value: String(under),
			hint: under > 0 ? `median ${report.exposureSkew.medianExposure.toFixed(1)}` : undefined,
			tone: under > 0 ? skewTone : "ok",
		},
		{
			label: "COI flags",
			value: String(report.coiFlags),
			hint: "recusals",
			tone: "info",
		},
	];

	return (
		<div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
			{tiles.map((tile) => (
				<SummaryTile key={tile.label} {...tile} />
			))}
		</div>
	);
}

function formatRate(rate: number | null): string {
	return rate === null || !Number.isFinite(rate) ? "—" : `${Math.round(rate * 100)}%`;
}

function formatLogLoss(value: number | null): string {
	return value === null || !Number.isFinite(value) ? "—" : value.toFixed(2);
}

/** Horizontal 0–100% meter with a fixed 50% centre line and a marker dot. */
export function LeftPickMeter({ rate, alert }: { rate: number | null; alert: boolean }) {
	if (rate === null || !Number.isFinite(rate)) {
		return <span className="text-xs text-faint">—</span>;
	}
	const pct = Math.min(100, Math.max(0, rate * 100));
	return (
		<div className="flex items-center gap-2">
			<div
				aria-hidden="true"
				className="relative h-5 w-20 shrink-0 rounded-full bg-subtle"
				title="Marker centred at 50% = balanced left/right picks"
			>
				<span className="absolute left-1/2 top-1/2 h-3.5 w-px -translate-x-1/2 -translate-y-1/2 bg-[var(--border-strong)]" />
				<span
					className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[var(--surface)]"
					style={{
						left: `${pct}%`,
						backgroundColor: alert ? "var(--alert)" : "var(--info)",
					}}
				/>
			</div>
			<span
				className={cx(
					"w-9 text-right font-mono text-xs tabular-nums",
					alert ? "font-semibold text-alert" : "text-ink",
				)}
			>
				{formatRate(rate)}
			</span>
		</div>
	);
}

function MetricRow({ metric, judgeName }: { metric: JudgeDiagnosticMetrics; judgeName: string }) {
	return (
		<tr className="border-b border-line align-middle last:border-b-0">
			<th scope="row" className="px-3 py-2.5 text-left">
				<p className="text-sm font-medium text-ink">{judgeName}</p>
				<p className="font-mono text-[10px] text-faint">{metric.judgeId}</p>
			</th>
			<td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs tabular-nums text-ink">
				{metric.totalVotes}
				<span className="ml-1.5 text-[10px] font-normal text-faint">
					{metric.skips} skip · {metric.coiFlags} COI
				</span>
			</td>
			<td className="px-3 py-2.5">
				<LeftPickMeter rate={metric.leftPickRate} alert={metric.positionBiasAlert} />
			</td>
			<td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs tabular-nums text-ink">
				{formatRate(metric.consensusAgreementRate)}
			</td>
			<td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs tabular-nums text-ink">
				{formatLogLoss(metric.meanLogLoss)}
			</td>
			<td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs tabular-nums text-muted">
				{metric.medianDurationMs === null ? "—" : `${(metric.medianDurationMs / 1000).toFixed(1)}s`}
			</td>
			<td className="px-3 py-2.5">
				<div className="flex flex-wrap gap-1">
					{metric.positionBiasAlert ? <Badge tone="alert">Position bias</Badge> : null}
					{metric.fastVotes > 0 ? <Badge tone="warn">{metric.fastVotes} fast</Badge> : null}
					{!metric.positionBiasAlert && metric.fastVotes === 0 ? (
						<span className="text-xs text-faint">—</span>
					) : null}
				</div>
			</td>
		</tr>
	);
}

/** Per-judge integrity table: volume, left-pick meter, consensus, log-loss, speed. */
export function JudgeIntegrityTable({
	report,
	judges,
}: {
	report: DiagnosticsReport;
	judges: readonly SanitizedJudge[];
}) {
	if (report.judgeMetrics.length === 0) {
		return (
			<p className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">
				No judges are registered for this event yet.
			</p>
		);
	}
	const nameById = new Map(judges.map((j) => [j.id, j.name] as const));
	return (
		<div>
			<div className="sj-scroll-x overflow-x-auto rounded-lg border border-line">
				<table className="w-full min-w-[52rem] border-collapse text-sm">
					<caption className="sr-only">
						Per-judge integrity metrics: decisive votes, skips, COI recusals, left-pick rate, consensus
						agreement, mean log-loss, median duration and alerts.
					</caption>
					<thead>
						<tr className="border-b border-line bg-subtle/50 text-left text-[11px] uppercase tracking-[0.08em] text-faint">
							<th scope="col" className="px-3 py-2 font-semibold">
								Judge
							</th>
							<th scope="col" className="px-3 py-2 font-semibold">
								Decisive votes
							</th>
							<th scope="col" className="px-3 py-2 font-semibold">
								Left-pick % (A)
							</th>
							<th scope="col" className="px-3 py-2 font-semibold">
								Consensus
							</th>
							<th scope="col" className="px-3 py-2 font-semibold">
								Mean log-loss
							</th>
							<th scope="col" className="px-3 py-2 font-semibold">
								Median time
							</th>
							<th scope="col" className="px-3 py-2 font-semibold">
								Flags
							</th>
						</tr>
					</thead>
					<tbody>
						{report.judgeMetrics.map((metric) => (
							<MetricRow
								key={metric.judgeId}
								metric={metric}
								judgeName={nameById.get(metric.judgeId) ?? metric.judgeId}
							/>
						))}
					</tbody>
				</table>
			</div>
			<p className="mt-2 text-[11px] leading-relaxed text-muted">
				Left-pick % is the share of a judge&apos;s decisive picks that chose the project shown on the
				left (A). The meter is centred at 50%; a red marker means the bias alert fired.
			</p>
		</div>
	);
}
