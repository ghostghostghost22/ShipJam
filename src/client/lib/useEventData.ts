/**
 * useEventData — loads the event list plus the active event's bundle and
 * session; re-fetches on slug / refresh-tick changes. Keeps App.tsx small.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { EventBundle, EventSummary, SessionInfo, ShipJamApi } from "../../core/api";
import { ApiError } from "../../core/api";

export interface EventData {
	events: EventSummary[];
	/** Bundle for the active slug only (null while loading, missing or mismatched). */
	bundle: EventBundle | null;
	loadingBundle: boolean;
	bundleError: string | null;
	eventMissing: boolean;
	session: SessionInfo | null;
	refreshBundle: () => void;
	refreshEvents: () => Promise<void>;
	/** Drops the cached bundle for a slug (after reset / create / delete). */
	invalidateBundle: (slug: string) => void;
	/** Applies a fresh bundle pushed by live sync (ignored if it is for another slug). */
	applyBundle: (bundle: EventBundle) => void;
}

export function useEventData(api: ShipJamApi | null, activeSlug: string | null): EventData {
	const [events, setEvents] = useState<EventSummary[]>([]);
	const [bundle, setBundle] = useState<EventBundle | null>(null);
	const [loadingBundle, setLoadingBundle] = useState(false);
	const [bundleError, setBundleError] = useState<string | null>(null);
	const [eventMissing, setEventMissing] = useState(false);
	const [session, setSession] = useState<SessionInfo | null>(null);
	const [refreshTick, setRefreshTick] = useState(0);
	const bundlesRef = useRef(new Map<string, EventBundle>());
	/** Slug the current `session` belongs to; cleared only when the event changes. */
	const sessionSlugRef = useRef<string | null>(null);

	const refreshEvents = useCallback(async () => {
		if (!api) return;
		try {
			const list = await api.listEvents();
			setEvents(list);
		} catch {
			/* keep the previous list; bundle/session loading surfaces real errors */
		}
	}, [api]);

	const invalidateBundle = useCallback((slug: string) => {
		bundlesRef.current.delete(slug);
	}, []);

	const applyBundle = useCallback((next: EventBundle) => {
		bundlesRef.current.set(next.event.slug, next);
		setBundle((prev) => (prev && prev.event.slug === next.event.slug ? next : prev));
	}, []);

	const refreshBundle = useCallback(() => setRefreshTick((t) => t + 1), []);

	useEffect(() => {
		if (!api) return;
		void refreshEvents();
	}, [api, refreshEvents]);

	useEffect(() => {
		if (!api || !activeSlug) return;
		let cancelled = false;
		if (sessionSlugRef.current !== activeSlug) {
			sessionSlugRef.current = activeSlug;
			setSession(null);
		}
		setLoadingBundle(true);
		setBundleError(null);
		setEventMissing(false);
		(async () => {
			try {
				const result = await api.getEventBundle(activeSlug);
				if (cancelled) return;
				if (result.notModified) {
					const cached = bundlesRef.current.get(activeSlug);
					if (cached) setBundle(cached);
				} else {
					bundlesRef.current.set(activeSlug, result.bundle);
					setBundle(result.bundle);
				}
				const nextSession = await api.getSession(activeSlug);
				if (!cancelled) setSession(nextSession);
			} catch (err) {
				if (cancelled) return;
				if (err instanceof ApiError && err.status === 404) {
					setEventMissing(true);
					setBundle(null);
				} else {
					setBundleError(
						err instanceof ApiError
							? err.message
							: "Could not load this event. Check your connection and try again.",
					);
				}
			} finally {
				if (!cancelled) setLoadingBundle(false);
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [api, activeSlug, refreshTick]);

	const activeBundle = bundle && bundle.event.slug === activeSlug ? bundle : null;

	return {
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
	};
}
