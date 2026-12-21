/**
 * Team portal chrome: role gate, phase-lock banner and the project summary
 * header (cover art, table badge, status pill, expo link, 2-click withdraw).
 */
import { Check, ExternalLink, Layers, Loader2, Lock, X } from "lucide-react";
import type { TrackInfo, UserRole } from "../../core/api";
import { isWithdrawn } from "../../core/matchmaking";
import type { EventPhase, ProjectRecord } from "../../core/types";
import { joinPath, navigate, projectPath } from "../lib/router";
import { ROLE_LABEL } from "../lib/uiTypes";
import { PHASE_META } from "./AppChrome";
import { projectTrackIds } from "./ComparisonCard";
import { CoverArt } from "./CoverArt";
import { PRIMARY_LINK, SECONDARY_LINK } from "./JudgeGates";
import { Badge, Button, EmptyState } from "./Ui";

export function TeamRoleGate(props: {
	slug: string;
	role: UserRole;
	isDemoEvent: boolean;
	switchingRole: boolean;
	onSwitchRole: (role: UserRole) => void;
}) {
	const { slug, role, isDemoEvent, switchingRole, onSwitchRole } = props;
	const roleName = ROLE_LABEL[role];
	const description = isDemoEvent
		? `You're viewing as ${roleName}. Switch to Team to manage a submission, or redeem an invite link.`
		: role === "public"
			? "Sign in with your team invite to submit and edit your project."
			: `Only teams and organizers can manage submissions. You're currently signed in as ${roleName}.`;
	return (
		<div className="mx-auto max-w-2xl">
			<EmptyState
				icon={<Layers size={20} aria-hidden="true" />}
				title="Your team's submission portal"
				description={description}
				action={
					<div className="flex flex-wrap justify-center gap-2">
						{isDemoEvent ? (
							<Button variant="primary" disabled={switchingRole} onClick={() => onSwitchRole("team")}>
								{switchingRole ? (
									<Loader2 size={14} className="animate-spin" aria-hidden="true" />
								) : (
									<Layers size={14} aria-hidden="true" />
								)}
								Switch to Team
							</Button>
						) : null}
						<a
							href={joinPath(slug)}
							onClick={(e) => {
								e.preventDefault();
								navigate(joinPath(slug));
							}}
							className={isDemoEvent ? SECONDARY_LINK : PRIMARY_LINK}
						>
							{isDemoEvent ? "Redeem an invite" : "Join / Sign in"}
						</a>
					</div>
				}
			/>
		</div>
	);
}

export function SubmissionLockBanner({ phase, role }: { phase: EventPhase; role: UserRole }) {
	const meta = PHASE_META[phase];
	const copy =
		role === "organizer"
			? "Teams can no longer create, edit or withdraw projects. Organizers can still correct existing projects, but new project submissions are closed."
			: "Your project is read-only now. It stays on the expo floor and in the judging pool if it was active.";
	return (
		<div
			role="status"
			className="flex items-start gap-3 rounded-xl border border-warn/30 bg-warn-soft p-4 text-sm"
		>
			<Lock size={17} aria-hidden="true" className="mt-0.5 shrink-0 text-warn" />
			<div className="min-w-0">
				<p className="font-semibold text-ink">
					Submissions are locked — event is in {meta.label} ({phase})
				</p>
				<p className="mt-0.5 text-muted">{copy}</p>
			</div>
		</div>
	);
}

export interface TeamProjectHeaderProps {
	slug: string;
	project: ProjectRecord;
	tracks: readonly TrackInfo[];
	canWithdraw: boolean;
	withdrawing: boolean;
	confirming: boolean;
	onAskWithdraw: () => void;
	onCancelWithdraw: () => void;
	onConfirmWithdraw: () => void;
}

export function TeamProjectHeader(props: TeamProjectHeaderProps) {
	const {
		slug,
		project,
		tracks,
		canWithdraw,
		withdrawing,
		confirming,
		onAskWithdraw,
		onCancelWithdraw,
		onConfirmWithdraw,
	} = props;
	const withdrawn = isWithdrawn(project);
	const firstTrackId = projectTrackIds(project)[0];
	const tint = tracks.find((t) => t.id === firstTrackId)?.color;
	const expoHref = projectPath(slug, project.id);

	return (
		<section
			aria-label="Your project"
			className="overflow-hidden rounded-xl border border-line bg-surface shadow-sm"
		>
			<div className="flex flex-col sm:flex-row">
				<div className="relative aspect-[2/1] w-full shrink-0 overflow-hidden bg-subtle sm:aspect-[16/9] sm:w-56">
					<CoverArt
						projectId={project.id}
						title={project.title}
						trackColor={tint}
						imageUrl={project.imageUrl}
						className="absolute inset-0 h-full w-full"
					/>
				</div>
				<div className="flex min-w-0 flex-1 flex-col gap-2.5 p-4 sm:p-5">
					<div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
						<h2 className="min-w-0 font-display text-xl font-bold tracking-tight break-words text-ink">
							{project.title}
						</h2>
						<Badge tone={withdrawn ? "warn" : "ok"} className="shrink-0">
							{withdrawn ? "Withdrawn" : "Active"}
						</Badge>
					</div>
					{project.tagline ? (
						<p className="text-sm leading-relaxed text-muted">{project.tagline}</p>
					) : null}
					<div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
						<Badge tone="neutral" className="font-mono">
							Table {project.tableCode?.trim() || "unassigned"}
						</Badge>
						<a
							href={expoHref}
							onClick={(e) => {
								if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
								e.preventDefault();
								navigate(expoHref);
							}}
							className="inline-flex min-h-8 items-center gap-1 rounded-md px-1.5 text-xs font-semibold text-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
						>
							View in Expo
							<ExternalLink size={12} aria-hidden="true" />
						</a>
						{canWithdraw && !withdrawn ? (
							<div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
								{confirming ? (
									<>
										<span className="text-xs font-medium text-ink">
											Withdraw {project.title}? It leaves judging and the expo.
										</span>
										<Button size="sm" variant="danger" disabled={withdrawing} onClick={onConfirmWithdraw}>
											{withdrawing ? (
												<Loader2 size={13} className="animate-spin" aria-hidden="true" />
											) : (
												<Check size={13} aria-hidden="true" />
											)}
											{withdrawing ? "Withdrawing…" : "Yes, withdraw"}
										</Button>
										<Button size="sm" variant="ghost" disabled={withdrawing} onClick={onCancelWithdraw}>
											<X size={13} aria-hidden="true" />
											Cancel
										</Button>
									</>
								) : (
									<Button size="sm" variant="ghost" onClick={onAskWithdraw}>
										Withdraw project
									</Button>
								)}
							</div>
						) : null}
					</div>
				</div>
			</div>
		</section>
	);
}
