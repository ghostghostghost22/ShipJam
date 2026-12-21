/**
 * JudgeArenaPage — mobile-first pairwise judging: role/phase gating, telemetry
 * bar, pair stage (cards + controls + hybrid rubric), keyboard shortcuts
 * (A/←, B/→, S, Z), undo toast, and vote history.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { EventBundle, SessionInfo, ShipJamApi, UserRole } from "../../core/api";
import { ApiError } from "../../core/api";
import type { Decision, PairSelectionResult } from "../../core/types";
import { JudgeRoleGate, PhaseClosedBanner } from "../components/JudgeGates";
import { JudgeHistoryPanel } from "../components/JudgeHistoryPanel";
import { JudgePairStage } from "../components/JudgePairStage";
import { JudgeTelemetryBar } from "../components/JudgeTelemetryBar";
import { Badge } from "../components/Ui";
import {
	actingJudgeId,
	clampDurationMs,
	computeJudgeProgress,
	countDecisiveVotes,
	describeDecision,
	remainingLabel as formatRemaining,
	nowMs,
} from "../lib/judgeModel";
import { loadJudgeNote, NOTE_MAX, saveJudgeNote } from "../lib/judgeNotes";
import type { PushToast } from "../lib/uiTypes";
import { useJudgeShortcuts } from "../lib/useJudgeShortcuts";

export interface JudgeArenaPageProps {
	slug: string;
	api: ShipJamApi;
	bundle: EventBundle;
	session: SessionInfo | null;
	onSwitchRole: (role: UserRole) => void;
	switchingRole: boolean;
	onRefresh: () => void;
	pushToast: PushToast;
}

export function JudgeArenaPage(props: JudgeArenaPageProps) {
	const { slug, api, bundle, session, onSwitchRole, switchingRole, onRefresh, pushToast } = props;
	const event = bundle.event;
	const role: UserRole = session?.role ?? "public";
	const canJudge = role === "judge" || role === "organizer";
	const judgeId = actingJudgeId(session?.judgeId, bundle.judges);
	const judge = bundle.judges.find((j) => j.id === judgeId) ?? null;

	const [trackId, setTrackId] = useState("");
	const [tick, setTick] = useState(0);
	const [pairResult, setPairResult] = useState<PairSelectionResult | null>(null);
	const [loadingPair, setLoadingPair] = useState(false);
	const [pairError, setPairError] = useState<string | null>(null);
	const [submitting, setSubmitting] = useState(false);
	const [undoingId, setUndoingId] = useState<string | null>(null);
	const [actionError, setActionError] = useState<string | null>(null);
	const [decisiveCount, setDecisiveCount] = useState(0);
	const [latestActiveId, setLatestActiveId] = useState<string | null>(null);
	const [note, setNote] = useState("");
	const startedAtRef = useRef(0);
	const undoingRef = useRef(false);
	const judging = event.phase === "judging";
	const pair = judging ? (pairResult?.pair ?? null) : null;
	const pairKey = pair ? `${pair.projectAId}|${pair.projectBId}` : "";
	const refresh = useCallback(() => {
		setTick((t) => t + 1);
		onRefresh();
	}, [onRefresh]);

	// Fetch the next pair + vote stats whenever track, event version or role changes.
	useEffect(() => {
		if (!canJudge) return;
		let cancelled = false;
		if (event.phase === "judging") {
			setLoadingPair(true);
			setPairError(null);
			api
				.getNextPair(slug, trackId ? { trackId } : undefined)
				.then((result) => {
					if (!cancelled) setPairResult(result);
				})
				.catch((err: unknown) => {
					if (cancelled) return;
					setPairResult(null);
					setPairError(err instanceof ApiError ? err.message : "Could not load the next pair.");
				})
				.finally(() => {
					if (!cancelled) setLoadingPair(false);
				});
		} else {
			setPairResult(null);
			setPairError(null);
			setLoadingPair(false);
		}
		api
			.listComparisons(slug, { limit: 500, includeSuperseded: true })
			.then((rows) => {
				if (cancelled) return;
				setDecisiveCount(countDecisiveVotes(rows, judgeId));
				// Only the acting judge's own votes are undoable from the shortcuts/controls.
				const mine = rows.filter((c) => c.supersededBy == null && c.judgeId === judgeId);
				setLatestActiveId(mine[0]?.id ?? null);
			})
			.catch(() => {
				/* progress + shortcut undo simply stay at their last known values */
			});
		return () => {
			cancelled = true;
		};
	}, [api, slug, trackId, tick, event.phase, canJudge, judgeId]);

	// Reset the pair timer and load any private note whenever the pair changes.
	useEffect(() => {
		if (!pairKey) return;
		startedAtRef.current = nowMs();
		setActionError(null);
		setNote(judgeId ? loadJudgeNote(slug, judgeId, pairKey) : "");
	}, [pairKey, tick, slug, judgeId]);

	const undo = useCallback(
		async (comparisonId: string, fromToast = false) => {
			if (undoingRef.current) return;
			undoingRef.current = true;
			setUndoingId(comparisonId);
			try {
				await api.undoComparison(slug, comparisonId);
				pushToast(fromToast ? "Vote undone — the pair is back in the queue." : "Vote undone.", "info");
				refresh();
			} catch (err) {
				pushToast(err instanceof ApiError ? err.message : "Could not undo that vote.", "alert");
			} finally {
				undoingRef.current = false;
				setUndoingId(null);
			}
		},
		[api, slug, pushToast, refresh],
	);
	const submit = useCallback(
		async (decision: Decision) => {
			if (!pair || submitting || event.phase !== "judging") return;
			setSubmitting(true);
			setActionError(null);
			const durationMs = clampDurationMs(nowMs() - (startedAtRef.current || nowMs()));
			try {
				const saved = await api.submitComparison(slug, {
					projectAId: pair.projectAId,
					projectBId: pair.projectBId,
					decision,
					durationMs,
					...(trackId ? { trackId } : {}),
				});
				pushToast(describeDecision(decision, pair.projectA.title, pair.projectB.title), "ok", {
					label: "Undo",
					onClick: () => {
						void undo(saved.id, true);
					},
				});
				refresh();
			} catch (err) {
				const msg =
					err instanceof ApiError ? err.message : "Could not save your decision. Please try again.";
				setActionError(msg);
				pushToast(msg, "alert");
			} finally {
				setSubmitting(false);
			}
		},
		[api, slug, pair, trackId, submitting, event.phase, pushToast, refresh, undo],
	);

	const decide = useCallback((decision: Decision) => void submit(decision), [submit]);
	const undoById = useCallback((id: string) => void undo(id), [undo]);
	useJudgeShortcuts({
		enabled: Boolean(pair) && canJudge && judging,
		latestActiveId,
		onDecide: decide,
		onUndo: undoById,
	});

	const handleNoteChange = (value: string) => {
		const next = value.slice(0, NOTE_MAX);
		setNote(next);
		if (judgeId && pairKey) saveJudgeNote(slug, judgeId, pairKey, next);
	};
	const progress = computeJudgeProgress(decisiveCount, judge?.maxPairs ?? null);
	const remaining =
		progress.cap !== null
			? Math.max(0, progress.cap - progress.count)
			: (pairResult?.candidatePairCount ?? null);
	const remainingLabel = formatRemaining(remaining, progress.cap);

	return (
		<div className="mx-auto max-w-5xl px-4 py-5 sm:px-6">
			<header className="mb-4 flex flex-wrap items-end justify-between gap-2">
				<div className="min-w-0">
					<p className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">
						Pairwise judging arena
					</p>
					<h1 className="font-display text-2xl font-bold tracking-tight break-words text-ink">
						{event.name}
					</h1>
				</div>
				{canJudge && judge ? (
					<Badge tone="accent" className="max-w-full font-mono">
						{judge.name}
					</Badge>
				) : null}
			</header>

			{session === null ? (
				<p role="status" className="text-sm text-muted">
					Checking your session…
				</p>
			) : !canJudge ? (
				<JudgeRoleGate
					slug={slug}
					role={role}
					isDemoEvent={event.isDemo}
					switchingRole={switchingRole}
					onSwitchRole={onSwitchRole}
				/>
			) : !judging ? (
				<div className="space-y-4">
					<PhaseClosedBanner phase={event.phase} />
					<JudgeHistoryPanel
						slug={slug}
						api={api}
						projects={bundle.projects}
						refreshKey={tick}
						judgingActive={false}
						onUndo={() => undefined}
					/>
				</div>
			) : (
				<div className="space-y-4">
					<JudgeTelemetryBar
						tracks={event.tracks}
						trackId={trackId}
						onTrackChange={(id) => {
							setTrackId(id);
							setPairResult(null);
							setPairError(null);
						}}
						progress={progress}
						judgeName={judge?.name ?? null}
						remainingLabel={remainingLabel}
						remainingTone={remaining === 0 ? "warn" : "info"}
					/>

					{actionError ? (
						<div
							role="alert"
							className="rounded-lg border border-alert/30 bg-alert-soft px-3 py-2 text-sm text-alert"
						>
							{actionError}
						</div>
					) : null}

					<JudgePairStage
						slug={slug}
						api={api}
						event={event}
						pair={pair}
						reason={pairResult?.reason ?? "ok"}
						pairKey={pairKey}
						pairError={pairError}
						loadingPair={loadingPair}
						submitting={submitting}
						trackId={trackId}
						note={note}
						latestActiveId={latestActiveId}
						undoingId={undoingId}
						onNoteChange={handleNoteChange}
						onDecision={decide}
						onUndoLatest={() => {
							if (latestActiveId) undoById(latestActiveId);
						}}
						onRetry={refresh}
						onClearTrack={() => {
							setTrackId("");
							setPairResult(null);
							setPairError(null);
						}}
						pushToast={pushToast}
					/>

					<JudgeHistoryPanel
						slug={slug}
						api={api}
						projects={bundle.projects}
						refreshKey={tick}
						judgingActive
						onUndo={undoById}
						undoingId={undoingId}
					/>
				</div>
			)}
		</div>
	);
}
