/**
 * LiveIndicator — compact live-sync pill for the sub-nav: freshness dot,
 * "Live · 4s ago" label (click to check now) and an accessible pause toggle.
 */
import { Pause, Play, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import type { LiveSyncState } from "../lib/liveSync";
import { formatAgo } from "../lib/liveSync";
import { cx, FOCUS_RING } from "./Ui";

export interface LiveIndicatorProps {
	live: LiveSyncState;
}

export function LiveIndicator({ live }: LiveIndicatorProps) {
	const [now, setNow] = useState(() => Date.now());

	useEffect(() => {
		const id = window.setInterval(() => setNow(Date.now()), 1000);
		return () => window.clearInterval(id);
	}, []);

	const { paused, setPaused, lastCheckedAt, lastUpdatedAt, syncError, checkNow } = live;
	const hasError = syncError !== null;
	const dotClass = hasError || paused ? "bg-warn" : "bg-ok";
	const ago = lastCheckedAt !== null ? formatAgo(now - lastCheckedAt) : null;
	const detail = hasError
		? `Live updates retrying: ${syncError}`
		: paused
			? "Live updates paused — click refresh to check now"
			: lastUpdatedAt !== null
				? `Live · last update ${formatAgo(now - lastUpdatedAt)}`
				: "Live · checking for updates";
	const label = hasError ? "Retrying" : paused ? "Paused" : ago ? `Live · ${ago}` : "Live";

	return (
		<div className="flex items-center gap-0.5" title={detail}>
			<button
				type="button"
				onClick={checkNow}
				disabled={paused}
				title={detail}
				className={cx(
					"inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-2 text-[11px] font-medium text-muted transition-colors hover:bg-subtle hover:text-ink disabled:pointer-events-none disabled:opacity-60",
					FOCUS_RING,
				)}
			>
				<span aria-hidden="true" className={cx("inline-block h-1.5 w-1.5 rounded-full", dotClass)} />
				<span className="whitespace-nowrap tabular-nums">{label}</span>
				{/* Visible label stays the accessible name's start; sr-only text explains the click. */}
				<span className="sr-only">
					{hasError ? " — retry live updates now" : " — check for updates now"}
				</span>
				<RefreshCw size={11} aria-hidden="true" className="shrink-0 opacity-70" />
			</button>
			<button
				type="button"
				onClick={() => setPaused(!paused)}
				aria-label={paused ? "Resume live updates" : "Pause live updates"}
				aria-pressed={paused}
				title={paused ? "Resume live updates" : "Pause live updates"}
				className={cx(
					"inline-flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors hover:bg-subtle hover:text-ink",
					FOCUS_RING,
				)}
			>
				{paused ? <Play size={12} aria-hidden="true" /> : <Pause size={12} aria-hidden="true" />}
			</button>
		</div>
	);
}
