/**
 * JoinPage — centered invite redemption + organizer sign-in (max-w-lg).
 * Invite tokens are prefilled from `/e/:slug/join/:token` but NEVER redeemed
 * automatically: link-preview crawlers and accidental refreshes would otherwise
 * burn single-use invites. The visitor must click "Accept invite".
 */
import { LogOut, ShieldCheck } from "lucide-react";
import type { EventBundle, SessionInfo, ShipJamApi } from "../../core/api";
import { InviteCard, OrganizerSignInCard } from "../components/JoinCards";
import { Badge, Button } from "../components/Ui";
import { isRealSession, postAuthPath } from "../lib/joinModel";
import { navigate } from "../lib/router";
import { type PushToast, ROLE_LABEL } from "../lib/uiTypes";

export interface JoinPageProps {
	slug: string;
	api: ShipJamApi;
	bundle: EventBundle;
	session: SessionInfo | null;
	initialToken?: string;
	/** Refreshes session + bundle + event list after a successful sign-in. */
	onSignedIn: () => void;
	onSignOut: () => void;
	signingOut: boolean;
	pushToast: PushToast;
}

export function JoinPage({
	slug,
	api,
	bundle,
	session,
	initialToken,
	onSignedIn,
	onSignOut,
	signingOut,
	pushToast,
}: JoinPageProps) {
	const event = bundle.event;
	const realSession = isRealSession(session);

	const handleSignedIn = (next: SessionInfo) => {
		onSignedIn();
		navigate(postAuthPath(next.role, slug), { replace: true });
	};

	return (
		<div className="mx-auto w-full max-w-lg px-4 py-6 sm:px-6 sm:py-10">
			<header className="mb-5 text-center">
				<p className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">Join / Sign in</p>
				<h1 className="mt-0.5 font-display text-2xl font-bold tracking-tight break-words text-ink">
					{event.name}
				</h1>
				<p className="mt-1 text-sm text-muted">
					Redeem an invite to judge, manage your team&apos;s project, or sign in as the organizer.
				</p>
			</header>

			<div className="space-y-4">
				{session === null ? (
					<p role="status" className="text-center text-xs text-muted">
						Checking your session…
					</p>
				) : realSession && session ? (
					<section
						aria-label="Current session"
						className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ok/30 bg-ok-soft p-4"
					>
						<div className="flex min-w-0 items-center gap-2.5">
							<span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface text-ok">
								<ShieldCheck size={17} aria-hidden="true" />
							</span>
							<div className="min-w-0">
								<p className="text-sm font-semibold text-ink">Signed in as {ROLE_LABEL[session.role]}</p>
								<p className="truncate text-xs text-muted">{session.displayName}</p>
							</div>
						</div>
						<div className="flex items-center gap-2">
							<Badge tone="ok">{ROLE_LABEL[session.role]}</Badge>
							<Button
								size="sm"
								variant="secondary"
								disabled={signingOut}
								onClick={onSignOut}
								className="min-h-9"
							>
								<LogOut size={14} aria-hidden="true" />
								{signingOut ? "Signing out…" : "Sign out"}
							</Button>
						</div>
					</section>
				) : null}

				{initialToken && !realSession ? (
					<p className="rounded-lg border border-info/25 bg-info-soft px-3 py-2 text-xs text-info">
						Your invite link is ready. Confirm below to redeem it — invites are single-use, so we never
						redeem automatically when the page loads.
					</p>
				) : null}

				<InviteCard
					slug={slug}
					api={api}
					initialToken={initialToken}
					switching={realSession}
					onSignedIn={handleSignedIn}
					pushToast={pushToast}
				/>

				{realSession ? (
					<p className="text-center text-xs text-muted">
						Organizer? You&apos;re already signed in — sign out above to switch accounts, or use the
						organizer sign-in card below.
					</p>
				) : null}

				<OrganizerSignInCard
					slug={slug}
					api={api}
					isDemoEvent={event.isDemo}
					onSignedIn={handleSignedIn}
					pushToast={pushToast}
				/>
			</div>
		</div>
	);
}
