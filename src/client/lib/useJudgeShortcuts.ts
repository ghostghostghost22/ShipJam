/**
 * useJudgeShortcuts — window-level keyboard shortcuts for the Judging Arena:
 * A/← prefer A, B/→ prefer B, S skip, Z undo the latest active vote.
 * Shortcuts are ignored while typing in a field or with Ctrl/Meta/Alt held.
 */
import { useEffect } from "react";
import type { Decision } from "../../core/types";
import { parseJudgeKeyAction } from "./judgeModel";

export interface JudgeShortcutOptions {
	/** Only active while a pair is on screen and judging is open. */
	enabled: boolean;
	latestActiveId: string | null;
	onDecide: (decision: Decision) => void;
	onUndo: (comparisonId: string) => void;
}

export function useJudgeShortcuts({
	enabled,
	latestActiveId,
	onDecide,
	onUndo,
}: JudgeShortcutOptions): void {
	useEffect(() => {
		if (!enabled) return;
		const onKey = (e: KeyboardEvent) => {
			const target = e.target as HTMLElement | null;
			const action = parseJudgeKeyAction({
				key: e.key,
				metaKey: e.metaKey,
				ctrlKey: e.ctrlKey,
				altKey: e.altKey,
				targetTagName: target?.tagName,
				targetIsContentEditable: Boolean(target?.isContentEditable),
			});
			if (!action) return;
			e.preventDefault();
			if (action === "undo") {
				if (latestActiveId) onUndo(latestActiveId);
				return;
			}
			onDecide(action);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [enabled, latestActiveId, onDecide, onUndo]);
}
