import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import type { EventBundle, ShipJamApi, SystemStatus, UserRole } from "../core/api";
import { ApiError } from "../core/api";
import { AppShell } from "./components/AppShell";
import {
	BootErrorNotice,
	EventLoadErrorNotice,
	EventMissingNotice,
	LoadingScreen,
	ModalLoading,
	NotFoundPage,
	ProjectMissingDialog,
	SkeletonGrid,
} from "./components/AppStates";
import { CreateEventModal, EventContent } from "./components/EventContent";
import { ProjectDetailDrawer } from "./components/ProjectDetailDrawer";
import { ToastRegion } from "./components/Ui";
import { loadBookmarks, toggleBookmark } from "./lib/bookmarks";
import { createClientApi } from "./lib/clientApi";
import { useLiveSync } from "./lib/liveSync";
import {
	activeSlugForRoute,
	DEFAULT_EVENT_SLUG,
	eventSectionForRoute,
	galleryPath,
	navigate,
	projectPath,
	useRoute,
} from "./lib/router";
import { ROLE_LABEL } from "./lib/uiTypes";
import { useEventData } from "./lib/useEventData";
import { useTheme } from "./lib/useTheme";
import { useToasts } from "./lib/useToasts";

export function App() {
	const { route } = useRoute();

	const [api, setApi] = useState<ShipJamApi | null>(null);
	const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
	const [bootError, setBootError] = useState<string | null>(null);
	const { themeMode, resolvedTheme, toggle: handleToggleTheme } = useTheme();

	const [bookmarks, setBookmarks] = useState<Set<string>>(() => new Set());
	const { toasts, pushToast, dismissToast } = useToasts();

	const [createOpen, setCreateOpen] = useState(false);
	const [switchingRole, setSwitchingRole] = useState(false);
	const [resetting, setResetting] = useState(false);
	const [signingOut, setSigningOut] = useState(false);

	// ── Boot: API mode ───────────────────────────────────────────────────
	useEffect(() => {
		let cancelled = false;
		createClientApi()
			.then(({ api: readyApi, status }) => {
				if (cancelled) return;
				setApi(readyApi);
				setSystemStatus(status);
			})
			.catch(() => {
				if (!cancelled)
					setBootError("Could not start the ShipJam client. Reload the page to try again.");
			});
		return () => {
			cancelled = true;
		};
	}, []);

	// ── Which event is on screen? ────────────────────────────────────────
	const activeSlug = activeSlugForRoute(route);
	const section = eventSectionForRoute(route);
	const modalOpen = createOpen || route.name === "create";

	const {
		events,
		bundle: activeBundle,
		loadingBundle,
		bundleError,
		eventMissing,
		session,
		refreshBundle,
		refreshEvents,
		invalidateBundle,
		applyBundle,
	} = useEventData(api, activeSlug);

	// ── Adaptive ETag live sync for the active event ─────────────────────
	const live = useLiveSync({
		slug: activeSlug,
		api,
		currentVersion: activeBundle?.serverVersion ?? null,
		enabled: Boolean(api && activeSlug && activeBundle),
		onNewVersion: useCallback(
			(next: EventBundle) => {
				applyBundle(next);
				void refreshEvents();
			},
			[applyBundle, refreshEvents],
		),
	});

	// ── Bookmarks for the active slug ────────────────────────────────────
	useEffect(() => {
		setBookmarks(activeSlug ? loadBookmarks(activeSlug) : new Set());
	}, [activeSlug]);

	// ── Actions ──────────────────────────────────────────────────────────
	const handleSelectEvent = (slug: string) => {
		setCreateOpen(false);
		navigate(galleryPath(slug));
	};

	const handleSwitchRole = async (role: UserRole) => {
		if (!api || !activeSlug || switchingRole || resetting) return;
		setSwitchingRole(true);
		try {
			// Omitting actorId lets both adapters pick realistic defaults
			// (first checked-in judge / first project's team).
			const nextSession = await api.switchDemoRole(activeSlug, role);
			pushToast(`Viewing as ${ROLE_LABEL[nextSession.role]} · ${nextSession.displayName}`, "ok");
			refreshBundle();
		} catch (err) {
			pushToast(err instanceof ApiError ? err.message : "Could not switch roles.", "alert");
		} finally {
			setSwitchingRole(false);
		}
	};

	const handleResetDemo = async () => {
		if (!api || !activeSlug || resetting) return;
		setResetting(true);
		try {
			await api.resetDemo(activeSlug);
			invalidateBundle(activeSlug);
			setBookmarks(loadBookmarks(activeSlug));
			await refreshEvents();
			refreshBundle();
			pushToast("Demo event reset to its seeded state", "ok");
		} catch (err) {
			pushToast(err instanceof ApiError ? err.message : "Could not reset the demo.", "alert");
		} finally {
			setResetting(false);
		}
	};

	const handleSignOut = useCallback(async () => {
		if (!api || !activeSlug || signingOut) return;
		setSigningOut(true);
		try {
			await api.logout(activeSlug);
			await refreshEvents();
			refreshBundle();
			pushToast("Signed out.", "info");
		} catch (err) {
			pushToast(err instanceof ApiError ? err.message : "Could not sign out.", "alert");
		} finally {
			setSigningOut(false);
		}
	}, [api, activeSlug, signingOut, refreshEvents, refreshBundle, pushToast]);

	const handleContentRefresh = useCallback(() => {
		void refreshEvents();
		refreshBundle();
	}, [refreshEvents, refreshBundle]);

	const handleToggleBookmark = (projectId: string) => {
		if (!activeSlug) return;
		setBookmarks(new Set(toggleBookmark(activeSlug, projectId)));
	};

	const openProject = (projectId: string) => {
		if (!activeSlug) return;
		navigate(projectPath(activeSlug, projectId));
	};

	const closeDrawer = () => {
		if (route.name === "project") navigate(galleryPath(route.slug), { replace: true });
	};

	const openCreate = () => setCreateOpen(true);
	const closeCreate = () => {
		setCreateOpen(false);
		// Deep link (/new) falls back to the gallery of the flagship demo.
		if (route.name === "create") navigate(galleryPath(DEFAULT_EVENT_SLUG), { replace: true });
	};

	const handleEventCreated = (detail: { slug: string }) => {
		invalidateBundle(detail.slug);
		void refreshEvents();
	};

	const handleOpenCreatedEvent = (slug: string) => {
		setCreateOpen(false);
		invalidateBundle(slug);
		void refreshEvents();
		navigate(galleryPath(slug));
	};

	// ── Derived view state ───────────────────────────────────────────────
	const drawerProject = useMemo(() => {
		if (route.name !== "project" || !activeBundle) return null;
		if (route.slug !== activeBundle.event.slug) return null;
		return activeBundle.projects.find((p) => p.id === route.projectId) ?? null;
	}, [route, activeBundle]);

	const drawerMissing = route.name === "project" && activeBundle !== null && drawerProject === null;

	// ── Render ───────────────────────────────────────────────────────────
	if (route.name === "not_found") {
		return <NotFoundPage path={route.path} onHome={() => navigate("/")} />;
	}
	if (bootError) return <BootErrorNotice message={bootError} />;
	if (!api || !systemStatus) return <LoadingScreen label="Starting ShipJam…" />;

	const showGallerySkeleton = loadingBundle && !activeBundle && !bundleError && !eventMissing;
	const hasGallery = activeBundle !== null && !eventMissing;

	return (
		<AppShell
			systemStatus={systemStatus}
			events={events}
			activeSlug={activeSlug}
			bundle={hasGallery ? activeBundle : null}
			session={session}
			section={section}
			themeMode={themeMode}
			resolvedTheme={resolvedTheme}
			onToggleTheme={handleToggleTheme}
			onSelectEvent={handleSelectEvent}
			onCreateEvent={openCreate}
			onSwitchRole={(role) => void handleSwitchRole(role)}
			onResetDemo={() => void handleResetDemo()}
			onSignOut={() => void handleSignOut()}
			switchingRole={switchingRole}
			resetting={resetting}
			signingOut={signingOut}
			live={live}
		>
			{eventMissing ? (
				<EventMissingNotice
					slug={activeSlug ?? ""}
					onHome={() => navigate(galleryPath(DEFAULT_EVENT_SLUG))}
				/>
			) : bundleError ? (
				<EventLoadErrorNotice message={bundleError} onRetry={handleContentRefresh} />
			) : showGallerySkeleton ? (
				<SkeletonGrid />
			) : hasGallery && activeSlug ? (
				<EventContent
					route={route}
					slug={activeSlug}
					api={api}
					bundle={activeBundle}
					systemStatus={systemStatus}
					session={session}
					bookmarks={bookmarks}
					onToggleBookmark={handleToggleBookmark}
					onOpenProject={openProject}
					onSwitchRole={(role) => void handleSwitchRole(role)}
					switchingRole={switchingRole}
					onRefresh={handleContentRefresh}
					onSignedIn={handleContentRefresh}
					onSignOut={() => void handleSignOut()}
					signingOut={signingOut}
					pushToast={pushToast}
				/>
			) : null}

			{drawerProject && activeSlug ? (
				<ProjectDetailDrawer
					slug={activeSlug}
					project={drawerProject}
					tracks={activeBundle?.event.tracks ?? []}
					isBookmarked={bookmarks.has(drawerProject.id)}
					onToggleBookmark={handleToggleBookmark}
					onClose={closeDrawer}
					onToast={pushToast}
				/>
			) : null}

			{drawerMissing && activeSlug ? <ProjectMissingDialog onClose={closeDrawer} /> : null}

			{modalOpen ? (
				<Suspense fallback={<ModalLoading />}>
					<CreateEventModal
						api={api}
						mode={systemStatus.mode}
						onClose={closeCreate}
						onCreated={handleEventCreated}
						onOpen={handleOpenCreatedEvent}
					/>
				</Suspense>
			) : null}

			<ToastRegion toasts={toasts} onDismiss={dismissToast} />
		</AppShell>
	);
}
