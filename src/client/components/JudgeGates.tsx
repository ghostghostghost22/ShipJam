/**
 * JudgeGates — role gate and phase-closed banner for the Judging Arena.
 */
import { Clock, Gavel, Loader2 } from "lucide-react";
import type { UserRole } from "../../core/api";
import type { EventPhase } from "../../core/types";
import { joinPath, navigate } from "../lib/router";
import { ROLE_LABEL } from "../lib/uiTypes";
import { PHASE_META } from "./AppChrome";
import { Button, EmptyState } from "./Ui";

export const LINK_BASE =
	"inline-flex h-9 items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]";
export const PRIMARY_LINK = `${LINK_BASE} border border-transparent bg-accent text-accent-ink hover:bg-accent-hover`;
export const SECONDARY_LINK = `${LINK_BASE} border border-line-strong bg-surface text-ink hover:bg-subtle`;

export interface JudgeRoleGateProps {
	slug: string;
	role: UserRole;
	isDemoEvent: boolean;
	switchingRole: boolean;
	onSwitchRole: (role: UserRole) => void;
}

export function JudgeRoleGate({
	slug,
	role,
	isDemoEvent,
	switchingRole,
	onSwitchRole,
}: JudgeRoleGateProps) {
	const roleName = ROLE_LABEL[role];
	const description = isDemoEvent
		? `You're viewing as ${roleName}. Switch to Judge to try the pairwise arena instantly, or redeem an invite link.`
		: role === "public"
			? "Sign in with your judge invite to start comparing projects."
			: `Judges and organizers can enter the arena. You're currently signed in as ${roleName}.`;
	return (
		<div className="mx-auto max-w-2xl">
			<EmptyState
				icon={<Gavel size={20} aria-hidden="true" />}
				title="The arena is for judges"
				description={description}
				action={
					<div className="flex flex-wrap justify-center gap-2">
						{isDemoEvent ? (
							<Button variant="primary" disabled={switchingRole} onClick={() => onSwitchRole("judge")}>
								{switchingRole ? (
									<Loader2 size={14} className="animate-spin" aria-hidden="true" />
								) : (
									<Gavel size={14} aria-hidden="true" />
								)}
								Switch to Judge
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

export function PhaseClosedBanner({ phase }: { phase: EventPhase }) {
	const meta = PHASE_META[phase];
	const copy =
		phase === "registration" || phase === "submissions"
			? "Projects are still being collected. Pairwise judging opens when the organizer moves the event into Judging."
			: phase === "deliberation"
				? "Pairwise voting closed when the event entered Deliberation. Your saved history is read-only below."
				: "The event is published and pairwise voting is closed. Your saved history is read-only below.";
	return (
		<div
			role="status"
			className="flex items-start gap-3 rounded-xl border border-warn/30 bg-warn-soft p-4 text-sm"
		>
			<Clock size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-warn" />
			<div className="min-w-0">
				<p className="font-semibold text-ink">
					Judging isn&apos;t open — event is in {meta.label} ({phase})
				</p>
				<p className="mt-0.5 text-muted">{copy}</p>
			</div>
		</div>
	);
}
