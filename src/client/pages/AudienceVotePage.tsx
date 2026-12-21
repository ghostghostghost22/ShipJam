/**
 * AudienceVotePage — Audience Choice voting: search/track-filtered active
 * project cards, max-pick ballot with a sticky tray + 2-click submit, clear
 * handling of 409/429/403 abuse & lifecycle errors, and (masked or live)
 * Audience Choice standings below.
 */
import { Search, SearchX } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { AudienceSummary, EventBundle, ShipJamApi } from "../../core/api";
import { ApiError } from "../../core/api";
import { AudienceStandings } from "../components/AudienceStandings";
import {
	AudienceVoteDisabled,
	BallotProjectCard,
	BallotTray,
	VoteBannerNotice,
} from "../components/AudienceVoteParts";
import { FilterPills } from "../components/FilterPills";
import { Badge, Button, EmptyState, Input } from "../components/Ui";
import {
	ALREADY_VOTED_BANNER,
	BALLOT_RECORDED_BANNER,
	ballotErrorBanner,
	type VoteBanner,
} from "../lib/ballotFeedback";
import type { PushToast } from "../lib/uiTypes";
import {
	classifyBallotError,
	filterEligibleBallotProjects,
	toggleBallotPick,
} from "../lib/voteModel";

export interface AudienceVotePageProps {
	slug: string;
	api: ShipJamApi;
	bundle: EventBundle;
	onRefresh: () => void;
	pushToast: PushToast;
}

export function AudienceVotePage({
	slug,
	api,
	bundle,
	onRefresh,
	pushToast,
}: AudienceVotePageProps) {
	const event = bundle.event;
	const maxPicks = event.audienceMaxPicks;
	const votingClosed = event.phase === "registration" || event.phase === "submissions";

	const [picks, setPicks] = useState<string[]>([]);
	const [query, setQuery] = useState("");
	const [trackId, setTrackId] = useState("");
	const [summary, setSummary] = useState<AudienceSummary | null>(null);
	const [summaryLoading, setSummaryLoading] = useState(true);
	const [summaryError, setSummaryError] = useState<string | null>(null);
	const [summaryTick, setSummaryTick] = useState(0);
	const [submitting, setSubmitting] = useState(false);
	const [confirmOpen, setConfirmOpen] = useState(false);
	const [recorded, setRecorded] = useState(false);
	const [banner, setBanner] = useState<VoteBanner | null>(null);

	// Standings refresh after each cast and whenever live sync advances the bundle.
	useEffect(() => {
		let cancelled = false;
		setSummaryLoading(true);
		api
			.getAudienceSummary(slug)
			.then((next) => {
				if (cancelled) return;
				setSummary(next);
				setSummaryError(null);
			})
			.catch((err: unknown) => {
				if (cancelled) return;
				setSummaryError(err instanceof ApiError ? err.message : "Could not load audience standings.");
			})
			.finally(() => {
				if (!cancelled) setSummaryLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [api, slug, bundle.serverVersion, summaryTick]);

	// Auto-cancel the 2-click confirmation after a few seconds.
	useEffect(() => {
		if (!confirmOpen) return;
		const t = window.setTimeout(() => setConfirmOpen(false), 4000);
		return () => window.clearTimeout(t);
	}, [confirmOpen]);

	const eligible = useMemo(
		() => filterEligibleBallotProjects(bundle.projects, { query, trackId }),
		[bundle.projects, query, trackId],
	);
	const titleById = useMemo(
		() => new Map(bundle.projects.map((p) => [p.id, p.title])),
		[bundle.projects],
	);
	const trackOptions = useMemo(
		() => [
			{ key: "", label: "All tracks" },
			...event.tracks.map((t) => ({ key: t.id, label: t.name })),
		],
		[event.tracks],
	);
	const titleOf = (id: string) => titleById.get(id) ?? id;

	const togglePick = (projectId: string) => {
		if (recorded || votingClosed) return;
		const result = toggleBallotPick(picks, projectId, maxPicks);
		if (result.limitHit) {
			pushToast(`You can pick up to ${maxPicks} projects. Remove one to swap it out.`, "info");
			return;
		}
		setPicks(result.next);
		setConfirmOpen(false);
	};

	const submitBallot = async () => {
		if (submitting || picks.length === 0) return;
		setSubmitting(true);
		try {
			await api.castBallot(slug, picks);
			setRecorded(true);
			setPicks([]);
			setBanner(BALLOT_RECORDED_BANNER);
			pushToast("Ballot recorded — thanks for voting!", "ok");
			setSummaryTick((t) => t + 1);
			onRefresh();
		} catch (err) {
			const kind = err instanceof ApiError ? classifyBallotError(err.status, err.code) : "unknown";
			if (kind === "recorded") {
				setRecorded(true);
				setPicks([]);
				setBanner(ALREADY_VOTED_BANNER);
			} else {
				setBanner(ballotErrorBanner(err));
			}
		} finally {
			setConfirmOpen(false);
			setSubmitting(false);
		}
	};

	if (!event.audienceEnabled) return <AudienceVoteDisabled slug={slug} />;

	const statusBadge = recorded
		? { label: "Ballot recorded", tone: "ok" as const }
		: votingClosed
			? { label: "Opens after submissions", tone: "warn" as const }
			: { label: "Voting open", tone: "ok" as const };

	return (
		<div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-5 sm:px-6 sm:py-7">
			<header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
				<div className="min-w-0">
					<p className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">Audience Choice</p>
					<h1 className="mt-0.5 font-display text-2xl font-bold tracking-tight text-ink">
						Audience Choice voting
					</h1>
					<p className="mt-1 text-sm text-muted">
						{event.name} · one ballot per device, up to {maxPicks}{" "}
						{maxPicks === 1 ? "project" : "projects"}.
					</p>
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<Badge tone="accent">
						Pick up to {maxPicks} {maxPicks === 1 ? "project" : "projects"}
					</Badge>
					<Badge tone={statusBadge.tone}>{statusBadge.label}</Badge>
				</div>
			</header>

			{votingClosed ? (
				<div
					role="status"
					className="rounded-xl border border-warn/35 bg-warn-soft px-3.5 py-3 text-sm"
				>
					<p className="font-semibold text-ink">Audience voting isn&apos;t open yet</p>
					<p className="mt-0.5 text-muted">
						Ballots open after the submission phase. You can preview the projects below in the meantime.
					</p>
				</div>
			) : null}

			{banner ? <VoteBannerNotice banner={banner} onDismiss={() => setBanner(null)} /> : null}

			<div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
				<div className="relative w-full lg:max-w-md">
					<Search
						size={15}
						aria-hidden="true"
						className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint"
					/>
					<Input
						type="search"
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder="Search projects or teams…"
						aria-label="Search projects to vote for"
						className="pl-9 [&::-webkit-search-cancel-button]:hidden"
					/>
				</div>
				<FilterPills
					label="Filter projects by track"
					options={trackOptions}
					value={trackId}
					onChange={setTrackId}
				/>
			</div>

			{eligible.length === 0 ? (
				<EmptyState
					icon={<SearchX size={20} aria-hidden="true" />}
					title={
						bundle.projects.length === 0
							? "No projects to vote for yet"
							: "No projects match your filters"
					}
					description={
						bundle.projects.length === 0
							? "Once teams submit their projects they'll appear here for Audience Choice voting."
							: "Try a different search term or switch back to All tracks."
					}
					action={
						query || trackId ? (
							<Button
								variant="secondary"
								onClick={() => {
									setQuery("");
									setTrackId("");
								}}
							>
								Clear filters
							</Button>
						) : undefined
					}
				/>
			) : (
				<div className="grid grid-cols-1 gap-3 pb-28 sm:grid-cols-2 lg:grid-cols-3">
					{eligible.map((project) => (
						<BallotProjectCard
							key={project.id}
							project={project}
							selected={picks.includes(project.id)}
							disabled={recorded || votingClosed}
							onToggle={() => togglePick(project.id)}
						/>
					))}
				</div>
			)}

			<BallotTray
				picks={picks}
				titleOf={titleOf}
				maxPicks={maxPicks}
				votingClosed={votingClosed}
				recorded={recorded}
				submitting={submitting}
				confirmOpen={confirmOpen}
				onRemove={(id) => {
					setPicks((prev) => prev.filter((p) => p !== id));
					setConfirmOpen(false);
				}}
				onClear={() => {
					setPicks([]);
					setConfirmOpen(false);
				}}
				onSubmitClick={() => setConfirmOpen(true)}
				onConfirm={() => void submitBallot()}
				onCancelConfirm={() => setConfirmOpen(false)}
			/>

			<AudienceStandings
				slug={slug}
				summary={summary}
				projects={bundle.projects}
				loading={summaryLoading}
				error={summaryError}
			/>
		</div>
	);
}
