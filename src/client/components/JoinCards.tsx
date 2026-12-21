/**
 * JoinCards — invite redemption card (explicit click-to-redeem, never on mount)
 * and organizer email/password sign-in card for the Join / Sign-in page.
 */
import { KeyRound, Loader2, LogIn, ShieldCheck } from "lucide-react";
import { type FormEvent, useState } from "react";
import type { SessionInfo, ShipJamApi } from "../../core/api";
import { ApiError } from "../../core/api";
import {
	INVITE_TOKEN_MAX,
	loginErrorMessage,
	normalizeInviteToken,
	redeemErrorMessage,
} from "../lib/joinModel";
import { type PushToast, ROLE_LABEL } from "../lib/uiTypes";
import { Field } from "./FormField";
import { Button, Input } from "./Ui";

export interface InviteCardProps {
	slug: string;
	api: ShipJamApi;
	initialToken?: string;
	/** True when a real session is already active — switches copy to "another invite". */
	switching: boolean;
	onSignedIn: (next: SessionInfo) => void;
	pushToast: PushToast;
}

export function InviteCard({
	slug,
	api,
	initialToken,
	switching,
	onSignedIn,
	pushToast,
}: InviteCardProps) {
	const [token, setToken] = useState(initialToken ?? "");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const submit = async (e: FormEvent<HTMLFormElement>) => {
		e.preventDefault();
		if (busy) return;
		const normalized = normalizeInviteToken(token);
		if (!normalized) {
			setError("Paste the invite token from your invite link first.");
			return;
		}
		setBusy(true);
		setError(null);
		try {
			// Explicit user action only: single-use tokens must never burn on page load.
			const next = await api.redeemInvite(slug, normalized);
			setToken("");
			pushToast(`Signed in as ${ROLE_LABEL[next.role]}`, "ok");
			onSignedIn(next);
		} catch (err) {
			if (err instanceof ApiError) setError(redeemErrorMessage(err.status, err.message));
			else setError("Could not redeem this invite. Check your connection and try again.");
		} finally {
			setBusy(false);
		}
	};

	return (
		<section
			aria-labelledby="invite-card-heading"
			className="rounded-xl border border-line bg-surface p-4 shadow-sm sm:p-5"
		>
			<div className="flex items-start gap-3">
				<span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
					<KeyRound size={17} aria-hidden="true" />
				</span>
				<div className="min-w-0">
					<h2 id="invite-card-heading" className="font-display text-base font-bold text-ink">
						{switching ? "Redeem another invite" : "Join with an invite"}
					</h2>
					<p className="mt-0.5 text-sm text-muted">
						Judges, teams and co-organizers each get a single-use invite link. Paste its token and choose{" "}
						<span className="font-medium text-ink">Accept invite</span>.
					</p>
				</div>
			</div>

			<form onSubmit={submit} noValidate className="mt-4 space-y-3">
				<Field
					id="invite-token"
					label="Invite token"
					error={error ?? undefined}
					hint={
						initialToken
							? "We filled in the token from your link. Nothing happens until you accept it."
							: "Paste the token or the full invite link — it never redeems automatically."
					}
				>
					<Input
						id="invite-token"
						name="invite-token"
						value={token}
						onChange={(e) => {
							setToken(e.target.value.slice(0, INVITE_TOKEN_MAX + 512));
							if (error) setError(null);
						}}
						placeholder="Paste invite token or link"
						autoComplete="off"
						autoCapitalize="none"
						spellCheck={false}
						maxLength={INVITE_TOKEN_MAX + 512}
						invalid={Boolean(error)}
						className="font-mono text-[13px]"
					/>
				</Field>
				<Button type="submit" variant="primary" disabled={busy} className="min-h-11 w-full">
					{busy ? (
						<Loader2 size={15} className="animate-spin" aria-hidden="true" />
					) : (
						<KeyRound size={15} aria-hidden="true" />
					)}
					{busy ? "Redeeming…" : "Accept invite"}
				</Button>
			</form>
		</section>
	);
}

export interface OrganizerSignInCardProps {
	slug: string;
	api: ShipJamApi;
	isDemoEvent: boolean;
	onSignedIn: (next: SessionInfo) => void;
	pushToast: PushToast;
}

export function OrganizerSignInCard({
	slug,
	api,
	isDemoEvent,
	onSignedIn,
	pushToast,
}: OrganizerSignInCardProps) {
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const submit = async (e: FormEvent<HTMLFormElement>) => {
		e.preventDefault();
		if (busy) return;
		if (!email.trim() || !password) {
			setError("Enter your organizer email and password.");
			return;
		}
		setBusy(true);
		setError(null);
		try {
			const next = await api.loginOrganizer(slug, { email: email.trim(), password });
			setPassword("");
			pushToast(`Signed in as ${ROLE_LABEL[next.role]}`, "ok");
			onSignedIn(next);
		} catch (err) {
			if (err instanceof ApiError) setError(loginErrorMessage(err.status, err.message));
			else setError("Could not sign in. Check your connection and try again.");
		} finally {
			setBusy(false);
		}
	};

	return (
		<section
			aria-labelledby="organizer-card-heading"
			className="rounded-xl border border-line bg-surface p-4 shadow-sm sm:p-5"
		>
			<div className="flex items-start gap-3">
				<span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-subtle text-muted">
					<LogIn size={17} aria-hidden="true" />
				</span>
				<div className="min-w-0">
					<h2 id="organizer-card-heading" className="font-display text-base font-bold text-ink">
						Organizer sign-in
					</h2>
					<p className="mt-0.5 text-sm text-muted">
						Use the email and password set when the event was created.
					</p>
				</div>
			</div>

			<form onSubmit={submit} noValidate className="mt-4 space-y-3">
				<Field id="organizer-email" label="Email">
					<Input
						id="organizer-email"
						type="email"
						name="email"
						autoComplete="username"
						value={email}
						onChange={(e) => {
							setEmail(e.target.value);
							if (error) setError(null);
						}}
						placeholder="you@example.com"
						invalid={Boolean(error)}
					/>
				</Field>
				<Field id="organizer-password" label="Password" error={error ?? undefined}>
					<Input
						id="organizer-password"
						type="password"
						name="password"
						autoComplete="current-password"
						value={password}
						onChange={(e) => {
							setPassword(e.target.value);
							if (error) setError(null);
						}}
						placeholder="Your organizer password"
						invalid={Boolean(error)}
					/>
				</Field>
				<Button type="submit" variant="secondary" disabled={busy} className="min-h-11 w-full">
					{busy ? (
						<Loader2 size={15} className="animate-spin" aria-hidden="true" />
					) : (
						<LogIn size={15} aria-hidden="true" />
					)}
					{busy ? "Signing in…" : "Sign in as organizer"}
				</Button>
			</form>

			{isDemoEvent ? (
				<p className="mt-4 flex items-start gap-1.5 border-t border-line pt-3 text-xs text-faint">
					<ShieldCheck size={13} aria-hidden="true" className="mt-0.5 shrink-0" />
					<span>
						Previewing the demo event? The role switcher in the banner at the top of the page lets you try
						each role instantly — no password needed.
					</span>
				</p>
			) : null}
		</section>
	);
}
