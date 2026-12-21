/**
 * AppShell — sticky header (logo, event switcher, create, phase, theme, sign out, role),
 * conditional Demo Sandbox bar (role switcher + 2-click reset), underline event sub-nav,
 * and footer. Chrome pieces live in AppChrome.tsx to keep this file small.
 */
import { LogOut, Moon, Plus, Sun } from "lucide-react";
import type { ReactNode } from "react";
import type {
	EventBundle,
	EventSummary,
	SessionInfo,
	SystemStatus,
	UserRole,
} from "../../core/api";
import type { LiveSyncState } from "../lib/liveSync";
import { type EventSection, navigate } from "../lib/router";
import type { ResolvedTheme, ThemeMode } from "../lib/theme";
import { ROLE_LABEL } from "../lib/uiTypes";
import { DemoSandboxBar, LogoMark, PHASE_META, ShellFooter } from "./AppChrome";
import { LiveIndicator } from "./LiveIndicator";
import { SubNav, shouldShowJoinTab } from "./SubNav";
import { Badge, Button, Select } from "./Ui";

export { PHASE_META };

export interface AppShellProps {
	systemStatus: SystemStatus;
	events: EventSummary[];
	activeSlug: string | null;
	bundle: EventBundle | null;
	session: SessionInfo | null;
	section: EventSection | null;
	themeMode: ThemeMode;
	resolvedTheme: ResolvedTheme;
	onToggleTheme: () => void;
	onSelectEvent: (slug: string) => void;
	onCreateEvent: () => void;
	onSwitchRole: (role: UserRole) => void;
	onResetDemo: () => void;
	onSignOut: () => void;
	switchingRole: boolean;
	resetting: boolean;
	signingOut?: boolean;
	/** Live-sync state rendered as the freshness pill inside SubNav. */
	live?: LiveSyncState | null;
	children: ReactNode;
}

export function AppShell(props: AppShellProps) {
	const {
		systemStatus,
		events,
		activeSlug,
		bundle,
		session,
		section,
		resolvedTheme,
		onToggleTheme,
		onSelectEvent,
		onCreateEvent,
		onSwitchRole,
		onResetDemo,
		onSignOut,
		switchingRole,
		resetting,
		signingOut,
		live,
		children,
	} = props;

	const event = bundle?.event ?? null;
	const activeRole: UserRole = session?.role ?? "public";
	const phaseMeta = event ? PHASE_META[event.phase] : null;
	const roleName = session?.displayName?.trim() || ROLE_LABEL[activeRole];
	const hasActiveEventInList = activeSlug ? events.some((e) => e.slug === activeSlug) : true;
	const canSignOut = Boolean(session?.authenticated && !session.isDemoSession);
	const showJoin = shouldShowJoinTab({
		authenticated: session?.authenticated ?? false,
		role: activeRole,
		isDemoEvent: event?.isDemo ?? false,
	});

	return (
		<div className="flex min-h-screen flex-col bg-bg text-ink">
			<DemoSandboxBar
				systemStatus={systemStatus}
				event={event}
				activeSlug={activeSlug}
				activeRole={activeRole}
				switchingRole={switchingRole}
				resetting={resetting}
				onSwitchRole={onSwitchRole}
				onResetDemo={onResetDemo}
			/>

			{/* ── Sticky Header + Sub-nav ──────────────────────────────────── */}
			<div className="sj-no-print sticky top-0 z-30">
				<header className="border-b border-line bg-bg/90 backdrop-blur-md supports-[backdrop-filter]:bg-bg/80">
					<div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-2 gap-y-1.5 px-4 py-2 sm:h-14 sm:flex-nowrap sm:gap-3 sm:px-6 sm:py-0">
						<a
							href="/"
							onClick={(e) => {
								e.preventDefault();
								navigate("/");
							}}
							className="flex shrink-0 items-center gap-2 rounded-md text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
						>
							<LogoMark />
							<span className="font-display text-[17px] font-bold tracking-tight">ShipJam</span>
						</a>

						<Select
							aria-label="Switch event"
							value={activeSlug ?? ""}
							onChange={(e) => {
								const slug = e.target.value;
								if (slug && slug !== activeSlug) onSelectEvent(slug);
							}}
							className="h-8 min-w-0 max-w-[10.5rem] flex-1 basis-24 text-xs sm:max-w-[15rem] sm:flex-none sm:basis-auto sm:text-sm"
						>
							{activeSlug === null ? <option value="">Select an event…</option> : null}
							{activeSlug !== null && !hasActiveEventInList ? (
								<option value={activeSlug}>{activeSlug}</option>
							) : null}
							{events.map((ev) => (
								<option key={ev.slug} value={ev.slug}>
									{ev.name}
									{ev.isDemo ? " (demo)" : ""}
								</option>
							))}
						</Select>

						<Button size="sm" variant="secondary" className="shrink-0" onClick={onCreateEvent}>
							<Plus size={14} aria-hidden="true" />
							<span className="hidden xs:inline sm:inline">Create event</span>
							<span className="xs:hidden sm:hidden">New</span>
						</Button>

						<div className="ml-auto flex items-center gap-1.5 sm:gap-2">
							{phaseMeta ? (
								<Badge tone={phaseMeta.tone} className="whitespace-nowrap">
									{phaseMeta.label}
								</Badge>
							) : null}

							<button
								type="button"
								onClick={onToggleTheme}
								aria-label={resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
								title={resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
								className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-muted transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
							>
								{resolvedTheme === "dark" ? (
									<Sun size={15} aria-hidden="true" />
								) : (
									<Moon size={15} aria-hidden="true" />
								)}
							</button>

							{canSignOut ? (
								<Button
									size="sm"
									variant="ghost"
									className="shrink-0"
									disabled={signingOut}
									onClick={onSignOut}
									aria-label="Sign out"
									title="Sign out"
								>
									<LogOut size={14} aria-hidden="true" />
									<span>{signingOut ? "Signing out…" : "Sign out"}</span>
								</Button>
							) : null}

							<Badge
								tone={activeRole === "public" ? "neutral" : "accent"}
								title={`Signed in as ${roleName} (${ROLE_LABEL[activeRole]})`}
								className="max-w-[8.5rem] sm:max-w-[13rem]"
							>
								<span className="font-semibold">{ROLE_LABEL[activeRole]}</span>
								<span className="text-muted">·</span>
								<span className="truncate">{roleName}</span>
							</Badge>
						</div>
					</div>
				</header>

				{activeSlug ? (
					<SubNav
						slug={activeSlug}
						section={section}
						showJoin={showJoin}
						live={live ? <LiveIndicator live={live} /> : undefined}
					/>
				) : null}
			</div>

			<main className="min-w-0 flex-1">{children}</main>

			<ShellFooter systemStatus={systemStatus} />
		</div>
	);
}
