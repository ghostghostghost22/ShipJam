/**
 * AppChrome — secondary shell pieces extracted from AppShell: brand mark,
 * Demo Sandbox bar (role switcher + 2-click reset), status dot, footer and
 * phase badge metadata.
 */
import { Check, FlaskConical, RotateCcw, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { EventDetail, SystemStatus, UserRole } from "../../core/api";
import type { EventPhase } from "../../core/types";
import type { Tone } from "../lib/uiTypes";
import { Button, cx, FOCUS_RING } from "./Ui";

export const PHASE_META: Record<EventPhase, { label: string; tone: Tone }> = {
	registration: { label: "Registration", tone: "info" },
	submissions: { label: "Submissions Open", tone: "info" },
	judging: { label: "Judging Open", tone: "accent" },
	deliberation: { label: "Deliberation", tone: "warn" },
	published: { label: "Published", tone: "ok" },
};

const ROLE_OPTIONS: Array<{ role: UserRole; label: string }> = [
	{ role: "public", label: "Public" },
	{ role: "team", label: "Team" },
	{ role: "judge", label: "Judge" },
	{ role: "organizer", label: "Organizer" },
];

export function LogoMark() {
	return (
		<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
			<rect x="1" y="1" width="22" height="22" rx="6" fill="var(--accent)" />
			<path d="M6.2 17 L12 5.6 L17.8 17 Z" fill="var(--accent-ink)" />
			<circle cx="12" cy="13.6" r="1.7" fill="var(--accent)" />
		</svg>
	);
}

function Dot({ tone }: { tone: "ok" | "warn" | "faint" }) {
	const color = tone === "ok" ? "bg-ok" : tone === "warn" ? "bg-warn" : "bg-faint";
	return <span aria-hidden="true" className={cx("inline-block h-1.5 w-1.5 rounded-full", color)} />;
}

export interface DemoSandboxBarProps {
	systemStatus: SystemStatus;
	event: EventDetail | null;
	activeSlug: string | null;
	activeRole: UserRole;
	switchingRole: boolean;
	resetting: boolean;
	onSwitchRole: (role: UserRole) => void;
	onResetDemo: () => void;
}

export function DemoSandboxBar(props: DemoSandboxBarProps) {
	const {
		systemStatus,
		event,
		activeSlug,
		activeRole,
		switchingRole,
		resetting,
		onSwitchRole,
		onResetDemo,
	} = props;
	const [confirmReset, setConfirmReset] = useState(false);

	useEffect(() => {
		if (!confirmReset) return;
		const t = window.setTimeout(() => setConfirmReset(false), 5000);
		return () => window.clearTimeout(t);
	}, [confirmReset]);
	useEffect(() => {
		setConfirmReset(false);
	}, [activeSlug]);

	if (!event?.isDemo && systemStatus.mode !== "demo") return null;

	const canSwitchRole = event?.isDemo === true;
	const canReset = event?.isDemo === true && event.slug === "northstar-2026";
	const demoMode = systemStatus.mode === "demo";
	const demoLabel = demoMode ? "Demo mode (no D1 attached)" : "Demo sandbox";
	const demoNote = demoMode
		? "Changes save in this browser session only"
		: "Seeded sample event — safe to experiment";

	return (
		<div className="sj-no-print border-b border-accent/20 bg-accent-soft">
			<div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-2 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 sm:gap-y-2 sm:px-6">
				<div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 sm:flex-1 sm:basis-52">
					<FlaskConical size={14} aria-hidden="true" className="shrink-0 text-accent" />
					<span className="font-semibold text-ink">{demoLabel}</span>
					{/* Wrap to its own line on narrow screens instead of truncating the note. */}
					<span className="min-w-0 basis-full text-muted sm:basis-auto">{demoNote}</span>
				</div>

				<div className="flex flex-wrap items-center gap-2">
					{canSwitchRole ? (
						<fieldset className="m-0 flex min-w-0 items-center rounded-lg border border-line-strong/70 bg-surface/80 p-0.5">
							<legend className="sr-only">Demo role switcher</legend>
							{ROLE_OPTIONS.map((opt) => {
								const active = activeRole === opt.role;
								return (
									<button
										key={opt.role}
										type="button"
										aria-pressed={active}
										disabled={switchingRole || resetting}
										onClick={() => {
											if (!active) onSwitchRole(opt.role);
										}}
										className={cx(
											"rounded-md px-2 py-1 text-xs font-medium transition-colors disabled:opacity-60 sm:px-2.5",
											FOCUS_RING,
											active
												? "bg-accent text-accent-ink shadow-sm"
												: "text-muted hover:bg-subtle hover:text-ink",
										)}
									>
										{opt.label}
									</button>
								);
							})}
						</fieldset>
					) : null}

					{canReset ? (
						confirmReset ? (
							<div className="flex flex-wrap items-center gap-1.5">
								<span className="text-ink">Reset demo data?</span>
								<Button
									size="sm"
									variant="danger"
									disabled={resetting}
									onClick={() => {
										setConfirmReset(false);
										onResetDemo();
									}}
								>
									<Check size={13} aria-hidden="true" />
									{resetting ? "Resetting…" : "Yes, reset"}
								</Button>
								<Button
									size="sm"
									variant="ghost"
									disabled={resetting}
									onClick={() => setConfirmReset(false)}
								>
									<X size={13} aria-hidden="true" />
									Cancel
								</Button>
							</div>
						) : (
							<Button
								size="sm"
								variant="ghost"
								disabled={resetting || switchingRole}
								onClick={() => setConfirmReset(true)}
							>
								<RotateCcw size={13} aria-hidden="true" />
								Reset demo
							</Button>
						)
					) : null}
				</div>
			</div>
		</div>
	);
}

export function ShellFooter({ systemStatus }: { systemStatus: SystemStatus }) {
	const integrations = systemStatus.integrations;
	return (
		<footer className="sj-no-print border-t border-line bg-surface/60">
			<div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-3 text-xs text-muted sm:px-6">
				<p className="min-w-0">ShipJam · Open-source hackathon &amp; demo-day platform</p>
				<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
					{systemStatus.mode === "d1" ? (
						<span className="inline-flex items-center gap-1.5">
							<Dot tone="ok" />
							D1 Live
						</span>
					) : (
						<span className="inline-flex items-center gap-1.5">
							<Dot tone="warn" />
							Browser Demo
						</span>
					)}
					{integrations.resend ? (
						<span className="inline-flex items-center gap-1.5" title="Resend email configured">
							<Dot tone="ok" />
							Email
						</span>
					) : null}
					{integrations.discord ? (
						<span className="inline-flex items-center gap-1.5" title="Discord webhook configured">
							<Dot tone="ok" />
							Discord
						</span>
					) : null}
					{integrations.r2 ? (
						<span className="inline-flex items-center gap-1.5" title="R2 uploads bucket attached">
							<Dot tone="ok" />
							Uploads
						</span>
					) : null}
				</div>
			</div>
		</footer>
	);
}
