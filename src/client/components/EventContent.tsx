/**
 * EventContent — picks the page for the current event route:
 * Expo gallery (eager), or the lazy-loaded Judge arena, Team portal, Join,
 * Results, Audience Vote and Organizer Command Center pages (each split into
 * its own chunk).
 */
import { lazy, type ReactNode, Suspense } from "react";
import type { EventBundle, SessionInfo, ShipJamApi, SystemStatus, UserRole } from "../../core/api";
import type { Route } from "../lib/router";
import type { PushToast } from "../lib/uiTypes";
import { ExpoGalleryPage } from "../pages/ExpoGalleryPage";
import { PageSkeleton } from "./AppStates";

const JudgeArenaPage = lazy(() =>
	import("../pages/JudgeArenaPage").then((m) => ({ default: m.JudgeArenaPage })),
);
const TeamPortalPage = lazy(() =>
	import("../pages/TeamPortalPage").then((m) => ({ default: m.TeamPortalPage })),
);
const JoinPage = lazy(() => import("../pages/JoinPage").then((m) => ({ default: m.JoinPage })));
const ResultsPage = lazy(() =>
	import("../pages/ResultsPage").then((m) => ({ default: m.ResultsPage })),
);
const AudienceVotePage = lazy(() =>
	import("../pages/AudienceVotePage").then((m) => ({ default: m.AudienceVotePage })),
);
const OrganizerPage = lazy(() =>
	import("../pages/OrganizerPage").then((m) => ({ default: m.OrganizerPage })),
);
const FloorMapPage = lazy(() =>
	import("../pages/FloorMapPage").then((m) => ({ default: m.FloorMapPage })),
);
const SimLabPage = lazy(() =>
	import("../pages/SimLabPage").then((m) => ({ default: m.SimLabPage })),
);
const PrintCenterPage = lazy(() =>
	import("../pages/PrintCenterPage").then((m) => ({ default: m.PrintCenterPage })),
);
/** Lazy create-event modal; App renders it inside its own Suspense fallback. */
export const CreateEventModal = lazy(() =>
	import("../pages/CreateEventModal").then((m) => ({ default: m.CreateEventModal })),
);

export interface EventContentProps {
	route: Route;
	slug: string;
	api: ShipJamApi;
	bundle: EventBundle;
	systemStatus: SystemStatus;
	session: SessionInfo | null;
	bookmarks: Set<string>;
	onToggleBookmark: (projectId: string) => void;
	onOpenProject: (projectId: string) => void;
	onSwitchRole: (role: UserRole) => void;
	switchingRole: boolean;
	onRefresh: () => void;
	onSignedIn: () => void;
	onSignOut: () => void;
	signingOut: boolean;
	pushToast: PushToast;
}

export function EventContent(props: EventContentProps) {
	const {
		route,
		slug,
		api,
		bundle,
		systemStatus,
		session,
		bookmarks,
		onToggleBookmark,
		onOpenProject,
		onSwitchRole,
		switchingRole,
		onRefresh,
		onSignedIn,
		onSignOut,
		signingOut,
		pushToast,
	} = props;

	if (route.name === "gallery" || route.name === "project" || route.name === "create") {
		return (
			<ExpoGalleryPage
				key={slug}
				slug={slug}
				bundle={bundle}
				session={session}
				bookmarks={bookmarks}
				onToggleBookmark={onToggleBookmark}
				onOpenProject={onOpenProject}
			/>
		);
	}

	let page: ReactNode;
	if (route.name === "judge") {
		page = (
			<JudgeArenaPage
				key={`judge-${slug}`}
				slug={slug}
				api={api}
				bundle={bundle}
				session={session}
				onSwitchRole={onSwitchRole}
				switchingRole={switchingRole}
				onRefresh={onRefresh}
				pushToast={pushToast}
			/>
		);
	} else if (route.name === "team") {
		page = (
			<TeamPortalPage
				key={`team-${slug}`}
				slug={slug}
				api={api}
				bundle={bundle}
				session={session}
				onSwitchRole={onSwitchRole}
				switchingRole={switchingRole}
				onRefresh={onRefresh}
				pushToast={pushToast}
				r2Enabled={systemStatus.integrations.r2}
			/>
		);
	} else if (route.name === "join") {
		page = (
			<JoinPage
				key={`join-${slug}-${route.token ?? ""}`}
				slug={slug}
				api={api}
				bundle={bundle}
				session={session}
				initialToken={route.token}
				onSignedIn={onSignedIn}
				onSignOut={onSignOut}
				signingOut={signingOut}
				pushToast={pushToast}
			/>
		);
	} else if (route.name === "results") {
		page = (
			<ResultsPage
				key={`results-${slug}`}
				slug={slug}
				api={api}
				bundle={bundle}
				session={session}
				onSwitchRole={onSwitchRole}
				switchingRole={switchingRole}
				onRefresh={onRefresh}
			/>
		);
	} else if (route.name === "vote") {
		page = (
			<AudienceVotePage
				key={`vote-${slug}`}
				slug={slug}
				api={api}
				bundle={bundle}
				onRefresh={onRefresh}
				pushToast={pushToast}
			/>
		);
	} else if (route.name === "map") {
		page = (
			<FloorMapPage
				key={`map-${slug}`}
				slug={slug}
				api={api}
				bundle={bundle}
				session={session}
				onRefresh={onRefresh}
				pushToast={pushToast}
			/>
		);
	} else if (route.name === "lab") {
		page = <SimLabPage key={`lab-${slug}`} bundle={bundle} />;
	} else if (route.name === "print") {
		page = (
			<PrintCenterPage
				key={`print-${slug}`}
				slug={slug}
				api={api}
				bundle={bundle}
				session={session}
				onSwitchRole={onSwitchRole}
				switchingRole={switchingRole}
			/>
		);
	} else if (route.name === "organizer") {
		page = (
			<OrganizerPage
				key={`organizer-${slug}`}
				slug={slug}
				api={api}
				bundle={bundle}
				session={session}
				systemStatus={systemStatus}
				onSwitchRole={onSwitchRole}
				switchingRole={switchingRole}
				onRefresh={onRefresh}
				pushToast={pushToast}
			/>
		);
	} else {
		return null;
	}

	return <Suspense fallback={<PageSkeleton />}>{page}</Suspense>;
}
