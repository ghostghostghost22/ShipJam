/**
 * ResultsPage — public / organizer Results & Confidence-Interval Leaderboard.
 * Anti-anchoring gate: the API returns 403 for public/team/judge viewers while
 * judging is live and results are not public. Organizers get an explicit
 * preview banner. Withdrawn projects are excluded from award ranks.
 */
import { BarChart3, Loader2, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { EventBundle, SessionInfo, ShipJamApi, UserRole } from "../../core/api";
import { ApiError } from "../../core/api";
import type { ComparisonRecord, RatingsResult } from "../../core/types";
import { ConfidenceBarChart } from "../components/ConfidenceBarChart";
import { FilterPills } from "../components/FilterPills";
import { HeadToHeadMatrix } from "../components/HeadToHeadMatrix";
import { RankedTable } from "../components/RankedTable";
import {
	ComponentsNotice,
	ResultsFootnote,
	ResultsHiddenGate,
	ResultsKpis,
	ResultsNotice,
} from "../components/ResultsParts";
import { Button, EmptyState } from "../components/Ui";
import { partitionRankings } from "../lib/resultsModel";

export interface ResultsPageProps {
	slug: string;
	api: ShipJamApi;
	bundle: EventBundle;
	session: SessionInfo | null;
	onSwitchRole: (role: UserRole) => void;
	switchingRole: boolean;
	onRefresh: () => void;
}

export function ResultsPage(props: ResultsPageProps) {
	const { slug, api, bundle, session, onSwitchRole, switchingRole, onRefresh } = props;
	const event = bundle.event;
	const role: UserRole = session?.role ?? "public";
	const isOrganizer = role === "organizer";
	// Strictly organizer-only: a judge's listComparisons returns only their own
	// votes, which must never be shown as a global head-to-head matrix.
	const canReadComparisons = isOrganizer;
	const version = bundle.serverVersion;

	const [trackId, setTrackId] = useState("");
	const [tick, setTick] = useState(0);
	const [ratings, setRatings] = useState<RatingsResult | null>(null);
	const [loading, setLoading] = useState(true);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [forbidden, setForbidden] = useState(false);
	const [comparisons, setComparisons] = useState<ComparisonRecord[] | null>(null);
	const [comparisonsDenied, setComparisonsDenied] = useState(false);

	// Rankings refresh whenever track, role, event version (live sync) or retry changes.
	useEffect(() => {
		let cancelled = false;
		setLoading(true);
		setLoadError(null);
		api
			.getRankings(slug, trackId ? { trackId } : undefined)
			.then((result) => {
				if (cancelled) return;
				setForbidden(false);
				setRatings(result);
			})
			.catch((err: unknown) => {
				if (cancelled) return;
				if (err instanceof ApiError && err.status === 403) {
					setForbidden(true);
					setRatings(null);
				} else {
					setRatings(null);
					setLoadError(err instanceof ApiError ? err.message : "Could not load results.");
				}
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [api, slug, trackId, role, version, tick]);

	// Pairwise records power the head-to-head matrix (organizer only).
	useEffect(() => {
		if (!canReadComparisons) {
			setComparisons(null);
			setComparisonsDenied(false);
			return;
		}
		let cancelled = false;
		api
			.listComparisons(slug, { limit: 1000, includeSuperseded: true })
			.then((rows) => {
				if (cancelled) return;
				setComparisons(rows);
				setComparisonsDenied(false);
			})
			.catch((err: unknown) => {
				if (cancelled) return;
				setComparisons(null);
				setComparisonsDenied(err instanceof ApiError && err.status === 403);
			});
		return () => {
			cancelled = true;
		};
	}, [api, slug, canReadComparisons, role, version]);

	const partitioned = useMemo(
		() => (ratings ? partitionRankings(ratings.entries, bundle.projects) : null),
		[ratings, bundle.projects],
	);

	const trackOptions = useMemo(
		() => [{ key: "", label: "Overall" }, ...event.tracks.map((t) => ({ key: t.id, label: t.name }))],
		[event.tracks],
	);

	const retry = () => {
		setTick((t) => t + 1);
		onRefresh();
	};

	// ── Anti-anchoring gate ────────────────────────────────────────────
	if (forbidden) {
		return (
			<ResultsHiddenGate
				slug={slug}
				isDemo={event.isDemo}
				switchingRole={switchingRole}
				onSwitchRole={onSwitchRole}
			/>
		);
	}

	const showPreviewBanner =
		isOrganizer && event.phase !== "published" && !event.resultsPublic && !forbidden;

	return (
		<div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-5 sm:px-6 sm:py-7">
			<header className="flex flex-col gap-1">
				<p className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">Results</p>
				<h1 className="font-display text-2xl font-bold tracking-tight text-ink">
					Results &amp; confidence intervals
				</h1>
				<p className="text-sm text-muted">
					{event.name} · how the leaderboard stands right now
					{loading ? <span className="ml-2 text-xs text-faint">Refreshing…</span> : null}
				</p>
			</header>

			{showPreviewBanner ? (
				<ResultsNotice
					tone="info"
					title="Organizer preview — hidden from public, teams, and judges until published."
				/>
			) : null}

			{ratings && ratings.components.length > 1 ? (
				<ComponentsNotice count={ratings.components.length} />
			) : null}

			{ratings?.isInsufficientData ? (
				<ResultsNotice tone="warn" title="Not enough comparisons yet for stable ratings.">
					Ratings start at 1500 until projects have been compared. Treat early standings as a rough
					snapshot.
				</ResultsNotice>
			) : null}

			<div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
				<FilterPills
					label="Filter results by track"
					options={trackOptions}
					value={trackId}
					onChange={setTrackId}
				/>
				{ratings ? (
					<span className="shrink-0 text-[11px] text-faint">
						Showing{" "}
						{trackId ? (event.tracks.find((t) => t.id === trackId)?.name ?? trackId) : "all tracks"}
					</span>
				) : null}
			</div>

			{loadError && !ratings ? (
				<EmptyState
					icon={<BarChart3 size={20} aria-hidden="true" />}
					title="Could not load results"
					description={loadError}
					action={
						<Button variant="secondary" onClick={retry}>
							<RefreshCw size={14} aria-hidden="true" />
							Retry
						</Button>
					}
				/>
			) : !ratings || !partitioned ? (
				<div
					role="status"
					className="flex items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 py-14 text-sm text-muted"
				>
					<Loader2 size={16} className="animate-spin" aria-hidden="true" />
					Loading rankings…
				</div>
			) : (
				<>
					<ResultsKpis ratings={ratings} />

					{loadError ? (
						<p role="alert" className="text-xs text-alert">
							{loadError}
						</p>
					) : null}

					<section
						aria-label="Confidence interval chart"
						className="rounded-xl border border-line bg-surface p-3 sm:p-4"
					>
						<h2 className="mb-2 font-display text-base font-semibold text-ink">
							Elo rating with 95% confidence interval
						</h2>
						<ConfidenceBarChart
							slug={slug}
							rows={partitioned.active}
							emptyState={
								<p className="rounded-lg border border-dashed border-line-strong px-4 py-8 text-center text-sm text-muted">
									No active projects are ranked in this view yet.
								</p>
							}
						/>
					</section>

					<section
						aria-label="Full ranked table"
						className="rounded-xl border border-line bg-surface p-3 sm:p-4"
					>
						<RankedTable slug={slug} rankings={partitioned} />
					</section>

					<section
						aria-label="Head-to-head results"
						className="rounded-xl border border-line bg-surface p-3 sm:p-4"
					>
						<h2 className="font-display text-base font-semibold text-ink">Head-to-head matrix</h2>
						<p className="mb-3 mt-0.5 text-xs text-muted">
							Direct win–loss records among the top active projects (organizer view).
						</p>
						{comparisons && partitioned.active.length >= 2 ? (
							<HeadToHeadMatrix rows={partitioned.active} comparisons={comparisons} />
						) : comparisonsDenied || !canReadComparisons ? (
							<p className="rounded-lg border border-dashed border-line-strong px-3 py-4 text-sm text-muted">
								Detailed matchup matrix is organizer-only.
							</p>
						) : partitioned.active.length < 2 ? (
							<p className="text-sm text-muted">
								At least two ranked active projects are needed for a matchup matrix.
							</p>
						) : (
							<p role="status" className="text-sm text-muted">
								Loading matchup matrix…
							</p>
						)}
					</section>

					<ResultsFootnote />
				</>
			)}
		</div>
	);
}
