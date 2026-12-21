/**
 * JudgePairStage — renders the current pair (two ComparisonCards, optional
 * hybrid rubric panels and JudgeControls) plus the loading, error and terminal
 * states. The vote-history panel lives alongside it in JudgeArenaPage.
 */
import { CheckCircle2, OctagonAlert, RotateCcw } from "lucide-react";
import type { EventBundle, ShipJamApi } from "../../core/api";
import type { Decision, PairSelectionReason, SelectedPair } from "../../core/types";
import { terminalReasonCopy } from "../lib/judgeModel";
import type { PushToast } from "../lib/uiTypes";
import { ComparisonCard } from "./ComparisonCard";
import { JudgeControls } from "./JudgeControls";
import { RubricPanel } from "./RubricPanel";
import { Button, EmptyState } from "./Ui";

export interface JudgePairStageProps {
	slug: string;
	api: ShipJamApi;
	event: EventBundle["event"];
	pair: SelectedPair | null;
	/** Why no pair was returned (used when `pair` is null). */
	reason: PairSelectionReason;
	pairKey: string;
	pairError: string | null;
	loadingPair: boolean;
	submitting: boolean;
	trackId: string;
	note: string;
	latestActiveId: string | null;
	undoingId: string | null;
	onNoteChange: (value: string) => void;
	onDecision: (decision: Decision) => void;
	onUndoLatest: () => void;
	onRetry: () => void;
	onClearTrack: () => void;
	pushToast: PushToast;
}

export function JudgePairStage({
	slug,
	api,
	event,
	pair,
	reason,
	pairKey,
	pairError,
	loadingPair,
	submitting,
	trackId,
	note,
	latestActiveId,
	undoingId,
	onNoteChange,
	onDecision,
	onUndoLatest,
	onRetry,
	onClearTrack,
	pushToast,
}: JudgePairStageProps) {
	if (pairError) {
		return (
			<EmptyState
				icon={<OctagonAlert size={20} aria-hidden="true" />}
				title="Could not load the next pair"
				description={pairError}
				action={
					<Button variant="secondary" onClick={onRetry}>
						<RotateCcw size={14} aria-hidden="true" />
						Retry
					</Button>
				}
			/>
		);
	}

	if (loadingPair && !pair) {
		return (
			<div role="status" aria-label="Loading next pair" className="grid gap-4 md:grid-cols-2">
				{["a", "b"].map((k) => (
					<div key={k} className="sj-shimmer h-80 rounded-xl border border-line bg-surface" />
				))}
			</div>
		);
	}

	if (!pair) {
		const terminal = terminalReasonCopy(reason);
		return (
			<EmptyState
				icon={<CheckCircle2 size={20} aria-hidden="true" />}
				title={terminal.title}
				description={`${terminal.body} ${terminal.tip}`}
				action={
					<div className="flex flex-wrap justify-center gap-2">
						{trackId ? (
							<Button variant="secondary" onClick={onClearTrack}>
								Switch to all tracks
							</Button>
						) : null}
						<Button variant="primary" onClick={onRetry}>
							Check again
						</Button>
					</div>
				}
			/>
		);
	}

	const hybrid = event.scoringMode === "hybrid";
	const sides = [
		{ side: "A" as const, project: pair.projectA, projectId: pair.projectAId },
		{ side: "B" as const, project: pair.projectB, projectId: pair.projectBId },
	];

	return (
		<>
			<div className="grid gap-4 md:grid-cols-2">
				{sides.map(({ side, project, projectId }) => (
					<div key={side} className="flex min-w-0 flex-col gap-3">
						<ComparisonCard
							key={`${side}-${pairKey}`}
							side={side}
							project={project}
							tracks={event.tracks}
							disabled={submitting}
							onPrefer={() => onDecision(side === "A" ? "win_a" : "win_b")}
						/>
						{hybrid ? (
							<RubricPanel
								key={`R${side}-${pairKey}`}
								slug={slug}
								side={side}
								projectId={projectId}
								projectTitle={project.title}
								api={api}
								onToast={pushToast}
							/>
						) : null}
					</div>
				))}
			</div>

			<JudgeControls
				key={`ctrl-${pairKey}`}
				titleA={pair.projectA.title}
				titleB={pair.projectB.title}
				onDecision={onDecision}
				onUndo={onUndoLatest}
				canUndo={Boolean(latestActiveId) && undoingId === null}
				busy={submitting}
				note={note}
				onNoteChange={onNoteChange}
			/>
		</>
	);
}
