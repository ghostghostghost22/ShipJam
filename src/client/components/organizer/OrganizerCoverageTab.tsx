/**
 * OrganizerCoverageTab — "Coverage": exposure KPIs from the latest ratings,
 * disconnected-component warning, and every project's effective comparison
 * count flagged against half the active median (most under-judged first).
 */
import { BarChart3, Network } from "lucide-react";
import { type MouseEvent, useEffect, useMemo, useState } from "react";
import type { EventBundle, ShipJamApi } from "../../../core/api";
import { ApiError } from "../../../core/api";
import type { RatingsResult, SeparationStatus } from "../../../core/types";
import { computeExposureRows, type ExposureFlag, type ExposureRow } from "../../lib/organizerModel";
import { navigate, projectPath } from "../../lib/router";
import { ResultsNotice } from "../ResultsParts";
import { Badge, type Tone } from "../Ui";
import { ErrorRow, KpiTile, LoadingRow, Panel } from "./OrganizerUi";

export interface OrganizerCoverageTabProps {
	slug: string;
	api: ShipJamApi;
	bundle: EventBundle;
}

const FLAG_COLOR: Record<ExposureFlag, string> = {
	zero: "var(--alert)",
	low: "var(--warn)",
	ok: "var(--ok)",
};

const FLAG_LABEL: Record<ExposureFlag, string> = {
	zero: "No comparisons",
	low: "Under half the median",
	ok: "Healthy exposure",
};

const SEPARATION_TONE: Record<SeparationStatus, Tone> = {
	locked: "ok",
	close: "warn",
	unranked: "neutral",
};

const SEPARATION_LABEL: Record<SeparationStatus, string> = {
	locked: "Locked",
	close: "Close",
	unranked: "Unranked",
};

function linkClick(href: string) {
	return (e: MouseEvent) => {
		if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
		e.preventDefault();
		navigate(href);
	};
}

function ExposureItem({
	slug,
	row,
	maxExposure,
	trackNames,
}: {
	slug: string;
	row: ExposureRow;
	maxExposure: number;
	trackNames: Map<string, { name: string; color: string }>;
}) {
	const href = projectPath(slug, row.projectId);
	const pct = maxExposure > 0 ? Math.round((row.exposure / maxExposure) * 100) : 0;
	return (
		<li className="rounded-lg border border-line bg-surface px-3 py-2.5">
			<div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
				<div className="min-w-0 flex-1">
					<div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
						{row.tableCode ? (
							<span className="font-mono text-[11px] text-faint">{row.tableCode}</span>
						) : null}
						<a
							href={href}
							onClick={linkClick(href)}
							className="min-w-0 break-words text-sm font-medium text-ink underline-offset-2 hover:text-accent hover:underline"
						>
							{row.title}
						</a>
						<span className="flex items-center gap-1" aria-hidden="true">
							{row.trackIds.map((id) => {
								const track = trackNames.get(id);
								return (
									<span
										key={id}
										title={track?.name ?? id}
										className="inline-block h-2 w-2 shrink-0 rounded-full"
										style={{ backgroundColor: track?.color ?? "var(--border-strong)" }}
									/>
								);
							})}
						</span>
					</div>
					<p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted">
						<span className="font-mono tabular-nums">
							W {row.wins} · L {row.losses} · T {row.ties}
						</span>
						<span aria-hidden="true">·</span>
						<span className="font-mono tabular-nums">Elo {row.ratingElo.toFixed(0)}</span>
						<span aria-hidden="true">·</span>
						<span>{FLAG_LABEL[row.flag]}</span>
					</p>
				</div>

				<div className="flex shrink-0 items-center gap-2">
					<div className="w-20 sm:w-28">
						<div className="h-2 w-full overflow-hidden rounded-full bg-subtle">
							<div
								className="h-full rounded-full transition-[width]"
								style={{
									width: `${row.exposure > 0 ? Math.max(pct, 4) : 0}%`,
									backgroundColor: FLAG_COLOR[row.flag],
								}}
							/>
						</div>
					</div>
					<span className="w-14 text-right font-mono text-xs font-semibold tabular-nums text-ink">
						{row.exposure}
						<span className="ml-0.5 font-normal text-faint">cmp</span>
					</span>
					<Badge tone={SEPARATION_TONE[row.separationStatus]} className="min-w-16 justify-center">
						{SEPARATION_LABEL[row.separationStatus]}
					</Badge>
				</div>
			</div>
		</li>
	);
}

export function OrganizerCoverageTab({ slug, api, bundle }: OrganizerCoverageTabProps) {
	const [ratings, setRatings] = useState<RatingsResult | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [tick, setTick] = useState(0);
	const [refreshing, setRefreshing] = useState(true);

	useEffect(() => {
		let cancelled = false;
		setRefreshing(true);
		api
			.getRankings(slug)
			.then((result) => {
				if (cancelled) return;
				setRatings(result);
				setError(null);
			})
			.catch((err) => {
				if (!cancelled) {
					setError(err instanceof ApiError ? err.message : "Could not load coverage data.");
				}
			})
			.finally(() => {
				if (!cancelled) setRefreshing(false);
			});
		return () => {
			cancelled = true;
		};
	}, [slug, api, bundle.serverVersion, tick]);

	const summary = useMemo(
		() => (ratings ? computeExposureRows(ratings.entries, bundle.projects) : null),
		[ratings, bundle.projects],
	);
	const trackNames = useMemo(
		() => new Map(bundle.event.tracks.map((t) => [t.id, { name: t.name, color: t.color }] as const)),
		[bundle.event.tracks],
	);
	const maxExposure = useMemo(() => {
		if (!summary) return 0;
		return [...summary.active, ...summary.withdrawn].reduce(
			(max, row) => Math.max(max, row.exposure),
			0,
		);
	}, [summary]);

	if (!ratings && refreshing) return <LoadingRow label="Loading coverage…" />;
	if (!ratings && error) return <ErrorRow message={error} onRetry={() => setTick((t) => t + 1)} />;
	if (!ratings || !summary) return null;

	const pendingJudges = bundle.judges.filter((j) => !j.checkedIn);
	const zeroCount = summary.active.filter((r) => r.flag === "zero").length;
	const lowCount = summary.active.filter((r) => r.flag === "low").length;

	return (
		<div className="space-y-4">
			<div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
				<KpiTile label="Mean exposure" value={ratings.meanExposure.toFixed(1)} hint="per project" />
				<KpiTile label="Min–max exposure" value={`${ratings.minExposure}–${ratings.maxExposure}`} />
				<KpiTile label="Std deviation" value={ratings.exposureStdDev.toFixed(2)} />
				<KpiTile label="Components" value={String(ratings.components.length)} hint="groups" />
			</div>

			{ratings.components.length > 1 ? (
				<ResultsNotice
					tone="warn"
					icon={<Network size={16} />}
					title={`${ratings.components.length} disconnected comparison groups detected — judge cross-group matchups so ranks are comparable.`}
				>
					Projects in separate groups have never been compared (directly or indirectly), so their ratings
					live on independent scales. Use the Judges tab to widen track scopes if needed.
				</ResultsNotice>
			) : null}

			{ratings.isInsufficientData ? (
				<ResultsNotice
					tone="info"
					icon={<BarChart3 size={16} />}
					title="Not enough comparisons yet for stable ratings"
				>
					Exposure numbers below are still real counts, but confidence intervals and ranks will stay
					noisy until judges log more pair votes.
				</ResultsNotice>
			) : null}

			{pendingJudges.length > 0 ? (
				<p className="rounded-lg border border-info/30 bg-info-soft px-3 py-2 text-xs leading-relaxed text-info">
					<span className="font-semibold">
						{pendingJudges.length} {pendingJudges.length === 1 ? "judge has" : "judges have"} not checked
						in yet.
					</span>{" "}
					Thin coverage often clears up once they check in and vote — nudge{" "}
					{pendingJudges
						.slice(0, 3)
						.map((j) => j.name)
						.join(", ")}
					{pendingJudges.length > 3 ? ` and ${pendingJudges.length - 3} more` : ""}.
				</p>
			) : null}

			<Panel
				title="Exposure by project"
				description={`Effective comparisons per active project, most under-judged first. Flags compare each project with half the active median (${summary.medianExposure.toFixed(1)} comparisons).`}
				actions={
					<div className="flex flex-wrap items-center gap-1.5">
						{zeroCount > 0 ? <Badge tone="alert">{zeroCount} with zero</Badge> : null}
						{lowCount > 0 ? <Badge tone="warn">{lowCount} below half</Badge> : null}
						<Badge tone="neutral">{summary.active.length} active</Badge>
						{refreshing ? <span className="text-[11px] text-faint">Refreshing…</span> : null}
					</div>
				}
			>
				{error ? (
					<div className="mb-3">
						<ErrorRow message={error} onRetry={() => setTick((t) => t + 1)} />
					</div>
				) : null}
				{summary.active.length === 0 ? (
					<p className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">
						No active projects with rating entries yet.
					</p>
				) : (
					<ul className="space-y-2">
						{summary.active.map((row) => (
							<ExposureItem
								key={row.projectId}
								slug={slug}
								row={row}
								maxExposure={maxExposure}
								trackNames={trackNames}
							/>
						))}
					</ul>
				)}

				{summary.withdrawn.length > 0 ? (
					<div className="mt-4">
						<p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.1em] text-faint">
							Withdrawn — excluded from the median and awards ({summary.withdrawn.length})
						</p>
						<ul className="space-y-2 opacity-80">
							{summary.withdrawn.map((row) => (
								<ExposureItem
									key={row.projectId}
									slug={slug}
									row={row}
									maxExposure={maxExposure}
									trackNames={trackNames}
								/>
							))}
						</ul>
					</div>
				) : null}

				<p className="mt-3 text-[11px] text-muted">
					Exposure counts effective (non-superseded) comparisons; ties count as exposure. Flag colours:{" "}
					<span className="font-medium text-alert">red = never compared</span>,{" "}
					<span className="font-medium text-warn">amber = under half the median</span>,{" "}
					<span className="font-medium text-ok">green = healthy</span>.
				</p>
			</Panel>
		</div>
	);
}
