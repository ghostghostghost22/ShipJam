/**
 * liveSync — adaptive ETag polling for the active event bundle.
 * No WebSockets, no Durable Objects: just conditional GETs on a timer that
 * slows down in hidden tabs and backs off exponentially on errors.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { EventBundle, ShipJamApi } from "../../core/api";
import { ApiError } from "../../core/api";

export const VISIBLE_POLL_MS = 5_000;
export const HIDDEN_POLL_MS = 20_000;
export const MAX_BACKOFF_MS = 60_000;
/** Returning to a visible tab triggers an immediate check if the last one is older than this. */
export const STALE_CHECK_MS = 5_000;

/** Delay before the next poll: 5s visible, 20s hidden, 5s·2^min(errors,4) capped at 60s on error. */
export function nextPollDelayMs(hidden: boolean, consecutiveErrors: number): number {
	const errors = Number.isFinite(consecutiveErrors) ? Math.max(0, Math.floor(consecutiveErrors)) : 0;
	if (errors > 0) {
		return Math.min(MAX_BACKOFF_MS, VISIBLE_POLL_MS * 2 ** Math.min(errors, 4));
	}
	return hidden ? HIDDEN_POLL_MS : VISIBLE_POLL_MS;
}

/** Formats "time since last check" as a compact relative label ("just now", "4s ago", "2m ago"). */
export function formatAgo(ms: number): string {
	if (!Number.isFinite(ms) || ms < 1_500) return "just now";
	const seconds = Math.floor(ms / 1000);
	if (seconds < 60) return `${seconds}s ago`;
	const minutes = Math.floor(seconds / 60);
	return `${minutes}m ago`;
}

export interface UseLiveSyncOptions {
	slug: string | null;
	api: ShipJamApi | null;
	currentVersion: number | null;
	enabled: boolean;
	onNewVersion: (bundle: EventBundle) => void;
}

export interface LiveSyncState {
	paused: boolean;
	setPaused: (paused: boolean) => void;
	lastCheckedAt: number | null;
	lastUpdatedAt: number | null;
	syncError: string | null;
	checkNow: () => void;
}

export function useLiveSync({
	slug,
	api,
	currentVersion,
	enabled,
	onNewVersion,
}: UseLiveSyncOptions): LiveSyncState {
	const [paused, setPaused] = useState(false);
	const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);
	const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
	const [syncError, setSyncError] = useState<string | null>(null);
	const [kick, setKick] = useState(0);

	const versionRef = useRef<number | null>(currentVersion);
	const onNewVersionRef = useRef(onNewVersion);
	versionRef.current = currentVersion;
	onNewVersionRef.current = onNewVersion;

	// Fresh event → forget the previous event's freshness timestamps.
	useEffect(() => {
		setLastCheckedAt(null);
		setLastUpdatedAt(null);
		setSyncError(null);
	}, [slug]);

	const checkNow = useCallback(() => setKick((k) => k + 1), []);

	useEffect(() => {
		if (!api || !slug || !enabled || paused) return;
		let cancelled = false;
		let timer: number | null = null;
		let failures = 0;
		let lastCheck = 0;
		let inFlight = false;

		const clearTimer = () => {
			if (timer !== null) {
				window.clearTimeout(timer);
				timer = null;
			}
		};

		const schedule = () => {
			clearTimer();
			if (cancelled) return;
			const hidden = typeof document !== "undefined" && document.hidden;
			timer = window.setTimeout(
				() => {
					void check();
				},
				nextPollDelayMs(hidden, failures),
			);
		};

		const check = async () => {
			if (cancelled || inFlight) return;
			inFlight = true;
			clearTimer();
			try {
				const ifVersion = versionRef.current;
				const result = await api.getEventBundle(slug, ifVersion !== null ? { ifVersion } : undefined);
				if (cancelled) return;
				failures = 0;
				lastCheck = Date.now();
				setSyncError(null);
				setLastCheckedAt(lastCheck);
				if (!result.notModified) {
					versionRef.current = result.bundle.serverVersion;
					setLastUpdatedAt(lastCheck);
					onNewVersionRef.current(result.bundle);
				}
			} catch (err) {
				if (cancelled) return;
				failures += 1;
				setSyncError(
					err instanceof ApiError ? err.message : "Live updates are temporarily unavailable.",
				);
			} finally {
				inFlight = false;
				if (!cancelled) schedule();
			}
		};

		const onVisibility = () => {
			if (typeof document === "undefined") return;
			if (document.hidden) {
				schedule();
				return;
			}
			const stale = Date.now() - lastCheck > STALE_CHECK_MS;
			if (lastCheck === 0 || stale) void check();
			else schedule();
		};

		document.addEventListener("visibilitychange", onVisibility);
		void check();
		return () => {
			cancelled = true;
			clearTimer();
			document.removeEventListener("visibilitychange", onVisibility);
		};
	}, [api, slug, enabled, paused, kick]);

	return {
		paused,
		setPaused,
		lastCheckedAt,
		lastUpdatedAt,
		syncError,
		checkNow,
	};
}
