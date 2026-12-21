/**
 * AudienceVoteParts — selectable project card and the sticky bottom Ballot Tray
 * (selected pills, Clear, 2-click Submit confirmation).
 */
import { Check, CheckCircle2, Loader2, Megaphone, X } from "lucide-react";
import type { MouseEvent } from "react";
import type { ProjectRecord } from "../../core/types";
import type { VoteBanner } from "../lib/ballotFeedback";
import { galleryPath, navigate, resultsPath } from "../lib/router";
import { PRIMARY_LINK, SECONDARY_LINK } from "./JudgeGates";
import { Button, cx, EmptyState, FOCUS_RING } from "./Ui";

const BANNER_STYLES: Record<VoteBanner["tone"], string> = {
	ok: "border-ok/30 bg-ok-soft",
	warn: "border-warn/35 bg-warn-soft",
	alert: "border-alert/30 bg-alert-soft",
	info: "border-info/30 bg-info-soft",
};

/** Dismissible banner for ballot success / abuse / lifecycle feedback. */
export function VoteBannerNotice({
	banner,
	onDismiss,
}: {
	banner: VoteBanner;
	onDismiss: () => void;
}) {
	return (
		<div
			role={banner.tone === "alert" ? "alert" : "status"}
			className={cx(
				"flex items-start justify-between gap-3 rounded-xl border px-3.5 py-3 text-sm",
				BANNER_STYLES[banner.tone],
			)}
		>
			<div className="flex min-w-0 items-start gap-2.5">
				{banner.tone === "ok" ? (
					<CheckCircle2 size={17} aria-hidden="true" className="mt-0.5 shrink-0 text-ok" />
				) : null}
				<div className="min-w-0">
					<p className="font-semibold text-ink">{banner.title}</p>
					{banner.body ? <p className="mt-0.5 text-muted">{banner.body}</p> : null}
				</div>
			</div>
			<button
				type="button"
				aria-label="Dismiss message"
				onClick={onDismiss}
				className={cx("rounded p-0.5 text-muted hover:text-ink", FOCUS_RING)}
			>
				<X size={14} aria-hidden="true" />
			</button>
		</div>
	);
}

function linkClick(href: string) {
	return (e: MouseEvent) => {
		if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
		e.preventDefault();
		navigate(href);
	};
}

/** Empty state when the event has audience voting disabled. */
export function AudienceVoteDisabled({ slug }: { slug: string }) {
	const resultsHref = resultsPath(slug);
	const expoHref = galleryPath(slug);
	return (
		<div className="mx-auto w-full max-w-2xl px-4 py-6 sm:px-6 sm:py-8">
			<EmptyState
				icon={<Megaphone size={20} aria-hidden="true" />}
				title="Audience voting is turned off for this event."
				description="The organizer hasn't enabled Audience Choice ballots. You can still browse the expo and check the leaderboard."
				action={
					<div className="flex flex-wrap justify-center gap-2">
						<a href={resultsHref} onClick={linkClick(resultsHref)} className={PRIMARY_LINK}>
							View results
						</a>
						<a href={expoHref} onClick={linkClick(expoHref)} className={SECONDARY_LINK}>
							Back to expo
						</a>
					</div>
				}
			/>
		</div>
	);
}

export interface BallotProjectCardProps {
	project: ProjectRecord;
	selected: boolean;
	disabled?: boolean;
	onToggle: () => void;
}

export function BallotProjectCard({
	project,
	selected,
	disabled,
	onToggle,
}: BallotProjectCardProps) {
	return (
		<button
			type="button"
			aria-pressed={selected}
			disabled={disabled}
			onClick={onToggle}
			className={cx(
				"group relative flex w-full flex-col rounded-xl border p-3.5 text-left transition-colors disabled:pointer-events-none disabled:opacity-60",
				selected
					? "border-[var(--accent)] bg-[var(--accent-soft)]"
					: "border-line bg-surface hover:border-line-strong hover:bg-subtle/40",
				FOCUS_RING,
			)}
		>
			<div className="flex items-start justify-between gap-2">
				<div className="min-w-0">
					<p className="font-mono text-[11px] text-faint">
						{project.tableCode ? `Table ${project.tableCode}` : "Table unassigned"}
						{project.teamName ? ` · ${project.teamName}` : ""}
					</p>
					<p
						className={cx(
							"mt-0.5 font-display text-[15px] font-semibold leading-snug",
							selected ? "text-accent" : "text-ink",
						)}
					>
						{project.title}
					</p>
				</div>
				<span
					aria-hidden="true"
					className={cx(
						"mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-colors",
						selected
							? "border-[var(--accent)] bg-accent text-accent-ink"
							: "border-line-strong bg-surface text-transparent",
					)}
				>
					<Check size={14} strokeWidth={3} />
				</span>
			</div>
			{project.tagline ? (
				<p className="mt-1.5 line-clamp-2 text-sm text-muted">{project.tagline}</p>
			) : null}
			{selected ? (
				<span className="mt-2.5 inline-flex w-fit items-center gap-1 rounded-full border border-accent/25 bg-surface px-2 py-0.5 text-[11px] font-semibold text-accent">
					Picked for your ballot
				</span>
			) : null}
		</button>
	);
}

export interface BallotTrayProps {
	picks: readonly string[];
	titleOf: (projectId: string) => string;
	maxPicks: number;
	votingClosed: boolean;
	recorded: boolean;
	submitting: boolean;
	confirmOpen: boolean;
	onRemove: (projectId: string) => void;
	onClear: () => void;
	onSubmitClick: () => void;
	onConfirm: () => void;
	onCancelConfirm: () => void;
}

export function BallotTray(props: BallotTrayProps) {
	const {
		picks,
		titleOf,
		maxPicks,
		votingClosed,
		recorded,
		submitting,
		confirmOpen,
		onRemove,
		onClear,
		onSubmitClick,
		onConfirm,
		onCancelConfirm,
	} = props;

	return (
		<section
			aria-label="Your ballot"
			className="sticky bottom-0 z-20 mt-5 rounded-t-xl border border-line-strong/70 bg-surface/95 px-3 pb-3 pt-2.5 shadow-xl backdrop-blur-md supports-[backdrop-filter]:bg-surface/90 sm:bottom-3 sm:rounded-xl"
		>
			<div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-2">
						<p className="text-xs font-semibold text-ink">Your ballot</p>
						<span
							className={cx(
								"rounded-full border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums",
								picks.length > 0
									? "border-accent/25 bg-accent-soft text-accent"
									: "border-line bg-subtle text-muted",
							)}
						>
							{picks.length} / {maxPicks} picked
						</span>
					</div>
					{picks.length > 0 ? (
						<ul className="sj-scroll-x mt-1.5 flex flex-wrap gap-1.5" aria-label="Picked projects">
							{picks.map((id) => (
								<li key={id}>
									<span className="inline-flex max-w-56 items-center gap-1 rounded-full border border-line-strong bg-surface py-0.5 pl-2.5 pr-1 text-xs text-ink">
										<span className="truncate">{titleOf(id)}</span>
										<button
											type="button"
											onClick={() => onRemove(id)}
											disabled={submitting || recorded}
											aria-label={`Remove ${titleOf(id)} from your ballot`}
											className={cx(
												"inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-muted hover:bg-subtle hover:text-ink disabled:pointer-events-none disabled:opacity-50",
												FOCUS_RING,
											)}
										>
											<X size={11} aria-hidden="true" />
										</button>
									</span>
								</li>
							))}
						</ul>
					) : (
						<p className="mt-1 text-xs text-muted">
							{recorded
								? "Your ballot is in — one ballot per device."
								: `Pick up to ${maxPicks} ${maxPicks === 1 ? "project" : "projects"} you think deserve the Audience Choice award.`}
						</p>
					)}
				</div>

				<div className="flex shrink-0 flex-wrap items-center gap-1.5">
					{recorded ? (
						<span className="inline-flex items-center gap-1.5 rounded-full border border-ok/25 bg-ok-soft px-2.5 py-1 text-xs font-semibold text-ok">
							<Check size={13} aria-hidden="true" />
							Ballot recorded
						</span>
					) : (
						<>
							<Button
								variant="ghost"
								size="sm"
								disabled={picks.length === 0 || submitting}
								onClick={onClear}
							>
								Clear
							</Button>
							{confirmOpen ? (
								<>
									<Button
										variant="primary"
										size="sm"
										className="h-9"
										disabled={submitting}
										onClick={onConfirm}
									>
										{submitting ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}
										{submitting ? "Casting…" : "Cast final ballot?"}
									</Button>
									<Button variant="ghost" size="sm" disabled={submitting} onClick={onCancelConfirm}>
										Cancel
									</Button>
								</>
							) : (
								<Button
									variant="primary"
									size="sm"
									className="h-9"
									disabled={picks.length === 0 || votingClosed || submitting}
									onClick={onSubmitClick}
								>
									{picks.length === 0 ? "Submit ballot" : `Submit ballot (${picks.length})`}
								</Button>
							)}
						</>
					)}
				</div>
			</div>
		</section>
	);
}
