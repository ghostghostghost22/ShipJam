/**
 * OrganizerPage — the lazy-loaded Organizer Command Center at
 * `/e/:slug/organizer`. Organizer-only, with five inner tabs:
 * Phase & Settings, Judges & Invites, Coverage, Diagnostics, Exports & Audit.
 * Each tab re-fetches when the live bundle version advances.
 */
import { Loader2, ShieldAlert } from "lucide-react";
import { type MouseEvent, useState } from "react";
import type { EventBundle, SessionInfo, ShipJamApi, SystemStatus, UserRole } from "../../core/api";
import { PRIMARY_LINK, SECONDARY_LINK } from "../components/JudgeGates";
import { OrganizerCoverageTab } from "../components/organizer/OrganizerCoverageTab";
import { OrganizerDiagnosticsTab } from "../components/organizer/OrganizerDiagnosticsTab";
import { OrganizerExportsTab } from "../components/organizer/OrganizerExportsTab";
import { OrganizerJudgesTab } from "../components/organizer/OrganizerJudgesTab";
import { OrganizerOverviewTab } from "../components/organizer/OrganizerOverviewTab";
import {
	ORGANIZER_PANEL_ID,
	OrganizerTabBar,
	type OrganizerTabKey,
	organizerTabId,
} from "../components/organizer/OrganizerTabBar";
import { LoadingRow } from "../components/organizer/OrganizerUi";
import { Badge, Button, cx, EmptyState } from "../components/Ui";
import { PHASE_INFO } from "../lib/organizerModel";
import { joinPath, navigate } from "../lib/router";
import type { PushToast } from "../lib/uiTypes";
import { ROLE_LABEL } from "../lib/uiTypes";

export interface OrganizerPageProps {
	slug: string;
	api: ShipJamApi;
	bundle: EventBundle;
	session: SessionInfo | null;
	systemStatus: SystemStatus;
	onSwitchRole: (role: UserRole) => void;
	switchingRole: boolean;
	onRefresh: () => void;
	pushToast: PushToast;
}

function joinLinkClick(href: string) {
	return (e: MouseEvent) => {
		if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
		e.preventDefault();
		navigate(href);
	};
}

export function OrganizerPage(props: OrganizerPageProps) {
	const {
		slug,
		api,
		bundle,
		session,
		systemStatus,
		onSwitchRole,
		switchingRole,
		onRefresh,
		pushToast,
	} = props;
	const [tab, setTab] = useState<OrganizerTabKey>("overview");
	const event = bundle.event;

	if (!session) {
		return (
			<div className="mx-auto w-full max-w-2xl px-4 py-6 sm:px-6 sm:py-8">
				<LoadingRow label="Checking organizer access…" />
			</div>
		);
	}

	if (session.role !== "organizer") {
		const isDemo = event.isDemo;
		const joinHref = joinPath(slug);
		return (
			<div className="mx-auto w-full max-w-2xl px-4 py-6 sm:px-6 sm:py-8">
				<EmptyState
					icon={<ShieldAlert size={20} aria-hidden="true" />}
					title="Organizer access required"
					description={
						isDemo
							? `You're viewing ${event.name} as ${ROLE_LABEL[session.role]}. This demo event lets you switch roles instantly to explore the Organizer Command Center.`
							: `You're signed in as ${ROLE_LABEL[session.role]}. Sign in with an organizer invite or organizer account to manage this event — judges, teams and public viewers can't open these controls.`
					}
					action={
						isDemo ? (
							<Button variant="primary" disabled={switchingRole} onClick={() => onSwitchRole("organizer")}>
								{switchingRole ? (
									<Loader2 size={14} className="animate-spin" aria-hidden="true" />
								) : (
									<ShieldAlert size={14} aria-hidden="true" />
								)}
								{switchingRole ? "Switching…" : "Switch to Organizer"}
							</Button>
						) : (
							<a href={joinHref} onClick={joinLinkClick(joinHref)} className={PRIMARY_LINK}>
								Sign in as organizer
							</a>
						)
					}
				/>
				{isDemo ? (
					<p className="mt-3 text-center text-xs text-muted">
						Prefer to stay in your current role?{" "}
						<a
							href={joinPath(slug)}
							onClick={joinLinkClick(joinHref)}
							className={cx(SECONDARY_LINK, "ml-1")}
						>
							Open Join / Sign in
						</a>
					</p>
				) : null}
			</div>
		);
	}

	return (
		<div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-5 sm:px-6 sm:py-7">
			<header className="flex flex-col gap-1">
				<p className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">
					Organizer console
				</p>
				<div className="flex flex-wrap items-center gap-2">
					<h1 className="font-display text-2xl font-bold tracking-tight text-ink">
						Organizer Command Center
					</h1>
					<Badge tone="accent">Now: {PHASE_INFO[event.phase].label}</Badge>
				</div>
				<p className="text-sm text-muted">
					{event.name} — phase, judges, coverage, integrity diagnostics and exports. Changes apply live
					to every open page.
				</p>
			</header>

			<OrganizerTabBar active={tab} onChange={setTab} />

			<div id={ORGANIZER_PANEL_ID} role="tabpanel" aria-labelledby={organizerTabId(tab)}>
				{tab === "overview" ? (
					<OrganizerOverviewTab
						slug={slug}
						api={api}
						bundle={bundle}
						systemStatus={systemStatus}
						onChanged={onRefresh}
						pushToast={pushToast}
					/>
				) : tab === "judges" ? (
					<OrganizerJudgesTab
						slug={slug}
						api={api}
						bundle={bundle}
						onRefresh={onRefresh}
						pushToast={pushToast}
					/>
				) : tab === "coverage" ? (
					<OrganizerCoverageTab slug={slug} api={api} bundle={bundle} />
				) : tab === "diagnostics" ? (
					<OrganizerDiagnosticsTab slug={slug} api={api} bundle={bundle} />
				) : (
					<OrganizerExportsTab slug={slug} api={api} bundle={bundle} pushToast={pushToast} />
				)}
			</div>
		</div>
	);
}
