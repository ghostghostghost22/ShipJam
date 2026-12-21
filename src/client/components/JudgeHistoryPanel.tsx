/**
 * JudgeHistoryPanel — the viewer's latest 25 comparisons (including undone ones)
 * with decision pills, timestamps, durations and an Undo action for active rows
 * while judging is open. Re-fetches whenever `refreshKey` changes.
 */
import { History, Loader2, RotateCcw, Undo2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { ShipJamApi } from "../../core/api";
import { ApiError } from "../../core/api";
import type { ComparisonRecord, ProjectRecord } from "../../core/types";
import { DECISION_PILL, DECISION_TONE } from "../lib/judgeModel";
import { Badge, Button, cx, FOCUS_RING } from "./Ui";

export interface JudgeHistoryPanelProps {
	slug: string;
	api: ShipJamApi;
	projects: readonly ProjectRecord[];
	refreshKey: number;
	judgingActive: boolean;
	onUndo: (comparisonId: string) => void;
	undoingId?: string | null;
	className?: string;
}

function formatWhen(iso: string | undefined): string {
	if (!iso) return "Unknown time";
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return iso;
	return d.toLocaleString(undefined, {
		month: "short",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	});
}

function formatDuration(ms: number | null | undefined): string | null {
	if (ms == null || !Number.isFinite(ms)) return null;
	if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
	return `${Math.round(ms / 1000)}s`;
}

export function JudgeHistoryPanel({
	slug,
	api,
	projects,
	refreshKey,
	judgingActive,
	onUndo,
	undoingId,
	className,
}: JudgeHistoryPanelProps) {
	const [rows, setRows] = useState<ComparisonRecord[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [reloadTick, setReloadTick] = useState(0);

	const load = useCallback(() => setReloadTick((t) => t + 1), []);

	useEffect(() => {
		let cancelled = false;
		setLoading(true);
		setError(null);
		api
			.listComparisons(slug, { limit: 25, includeSuperseded: true })
			.then((list) => {
				if (!cancelled) setRows(list);
			})
			.catch((err: unknown) => {
				if (cancelled) return;
				setError(err instanceof ApiError ? err.message : "Could not load vote history.");
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [api, slug, refreshKey, reloadTick]);

	const titleOf = (id: string) => projects.find((p) => p.id === id)?.title ?? id;

	return (
		<section
			aria-label="Vote history"
			className={cx("rounded-xl border border-line bg-surface", className)}
		>
			<header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
				<h2 className="inline-flex items-center gap-2 font-display text-sm font-semibold text-ink">
					<History size={15} aria-hidden="true" className="text-muted" />
					Vote history
				</h2>
				<span className="font-mono text-[11px] text-faint">
					{rows.length > 0 ? `${rows.length} shown` : "Latest 25"}
				</span>
			</header>

			<div className="px-4 py-2">
				{error ? (
					<div className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm text-alert">
						<span className="min-w-0 break-words">{error}</span>
						<Button size="sm" variant="secondary" onClick={load}>
							<RotateCcw size={13} aria-hidden="true" />
							Retry
						</Button>
					</div>
				) : loading && rows.length === 0 ? (
					<div role="status" aria-label="Loading vote history" className="space-y-3 py-3">
						{["a", "b", "c"].map((k) => (
							<div key={k} className="flex items-center gap-3">
								<div className="sj-shimmer h-5 w-16 rounded-full bg-subtle" />
								<div className="sj-shimmer h-3.5 flex-1 rounded bg-subtle" />
							</div>
						))}
					</div>
				) : rows.length === 0 ? (
					<p className="py-6 text-center text-sm text-muted">
						No votes yet — your decisions will show up here.
					</p>
				) : (
					<ol className="divide-y divide-line">
						{rows.map((c) => {
							const undone = c.supersededBy != null;
							const duration = formatDuration(c.durationMs);
							const busy = undoingId === c.id;
							return (
								<li key={c.id} className="flex items-start gap-2 py-2.5">
									<div className="min-w-0 flex-1">
										<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
											<Badge tone={DECISION_TONE[c.decision]} className="shrink-0 font-mono">
												{DECISION_PILL[c.decision] ?? c.decision}
											</Badge>
											<span
												className={cx(
													"min-w-0 truncate text-sm",
													undone ? "text-faint line-through" : "text-ink",
												)}
											>
												{titleOf(c.projectAId)} <span className="text-faint">vs</span> {titleOf(c.projectBId)}
											</span>
											{undone ? (
												<Badge tone="warn" className="shrink-0">
													Undone
												</Badge>
											) : null}
										</div>
										<p className="mt-0.5 text-[11px] text-muted">
											{formatWhen(c.createdAt)}
											{duration ? ` · ${duration}` : ""}
										</p>
									</div>
									{!undone && judgingActive ? (
										<button
											type="button"
											disabled={busy}
											onClick={() => onUndo(c.id)}
											aria-label={`Undo vote: ${titleOf(c.projectAId)} vs ${titleOf(c.projectBId)}`}
											className={cx(
												"inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-muted transition-colors hover:bg-subtle hover:text-ink disabled:opacity-50",
												FOCUS_RING,
											)}
										>
											{busy ? (
												<Loader2 size={13} className="animate-spin" aria-hidden="true" />
											) : (
												<Undo2 size={13} aria-hidden="true" />
											)}
											Undo
										</button>
									) : null}
								</li>
							);
						})}
					</ol>
				)}
			</div>
		</section>
	);
}
