/**
 * Pure judging-arena model: duration clamping, progress math, keyboard mapping,
 * terminal-state copy, rubric criteria and decision labels. Zero DOM imports.
 */
import type { RubricScoreInput } from "../../core/api";
import type { ComparisonRecord, Decision, PairSelectionReason } from "../../core/types";
import type { Tone } from "./uiTypes";

/** Client-side cap for a single vote's duration (matches the Worker's schema bound). */
export const MAX_DURATION_MS = 3_600_000;

export function clampDurationMs(ms: number): number {
	if (!Number.isFinite(ms)) return 0;
	return Math.min(MAX_DURATION_MS, Math.max(0, Math.round(ms)));
}

/** High-resolution clock for timing a vote (falls back to Date.now()). */
export function nowMs(): number {
	return typeof performance !== "undefined" && typeof performance.now === "function"
		? performance.now()
		: Date.now();
}

export interface JudgeProgress {
	count: number;
	cap: number | null;
	percent: number;
}

/** Badge copy for the remaining workload: votes left toward the cap, or pairs in queue. */
export function remainingLabel(remaining: number | null, cap: number | null): string | null {
	if (remaining === null) return null;
	if (cap !== null) return `${remaining} of ${cap} votes left`;
	return `${remaining} ${remaining === 1 ? "pair" : "pairs"} in queue`;
}

/**
 * Progress toward a judge's optional fatigue cap. `percent` is 0 when no cap is
 * set (or the cap is zero); otherwise it is clamped to 0..100.
 */
export function computeJudgeProgress(
	decisiveCount: number,
	maxPairs: number | null,
): JudgeProgress {
	const count = Number.isFinite(decisiveCount) ? Math.max(0, Math.floor(decisiveCount)) : 0;
	const cap =
		maxPairs !== null && Number.isFinite(maxPairs) ? Math.max(0, Math.floor(maxPairs)) : null;
	const percent = cap && cap > 0 ? Math.min(100, Math.max(0, Math.round((count / cap) * 100))) : 0;
	return { count, cap, percent };
}

// ─── Keyboard shortcuts ──────────────────────────────────────────────────

export type JudgeKeyAction = "win_a" | "win_b" | "skip" | "undo";

export interface JudgeKeyEventLike {
	key: string;
	metaKey?: boolean;
	ctrlKey?: boolean;
	altKey?: boolean;
	targetTagName?: string;
	targetIsContentEditable?: boolean;
}

const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

const KEY_ACTIONS: Record<string, JudgeKeyAction> = {
	a: "win_a",
	A: "win_a",
	ArrowLeft: "win_a",
	b: "win_b",
	B: "win_b",
	ArrowRight: "win_b",
	s: "skip",
	S: "skip",
	z: "undo",
	Z: "undo",
};

/**
 * Maps a keydown-ish event to a judge action. Returns null for modified
 * shortcuts (Ctrl/Meta/Alt) and whenever focus sits in a text field.
 */
export function parseJudgeKeyAction(e: JudgeKeyEventLike): JudgeKeyAction | null {
	if (e.metaKey || e.ctrlKey || e.altKey) return null;
	const tag = e.targetTagName?.toUpperCase();
	if (tag && EDITABLE_TAGS.has(tag)) return null;
	if (e.targetIsContentEditable) return null;
	return KEY_ACTIONS[e.key] ?? null;
}

// ─── Terminal states ─────────────────────────────────────────────────────

export interface TerminalCopy {
	title: string;
	body: string;
	tip: string;
}

const TERMINAL_COPY: Record<PairSelectionReason, TerminalCopy> = {
	ok: {
		title: "No pair to show",
		body: "The pair selector did not return a comparison right now.",
		tip: "Try switching tracks, or refresh to ask for the next pair again.",
	},
	all_pairs_judged: {
		title: "You've judged every available pair",
		body:
			"There are no unjudged pairs left for you in this scope. Undo a recent vote in your history if you want to revisit one.",
		tip: "If the event has more than one track, switch tracks above to keep going.",
	},
	fatigue_cap_reached: {
		title: "Fatigue cap reached",
		body:
			"You've hit your assigned comparison limit. Your votes are saved and count toward the results.",
		tip: "Undo a recent vote in your history if you think one needs a second look.",
	},
	insufficient_eligible_projects: {
		title: "Not enough eligible projects",
		body:
			"Fewer than two projects are available for you in this scope. Withdrawn projects and conflicts of interest are excluded automatically.",
		tip: "Try another track, or ask an organizer to check your COI tags and track scope.",
	},
};

export function terminalReasonCopy(reason: PairSelectionReason): TerminalCopy {
	return TERMINAL_COPY[reason] ?? TERMINAL_COPY.ok;
}

// ─── Decisions ───────────────────────────────────────────────────────────

export const DECISION_PILL: Record<Decision, string> = {
	win_a: "A > B",
	win_b: "B > A",
	tie: "Tie",
	skip: "Skip",
	coi: "COI",
};

export const DECISION_TONE: Record<Decision, Tone> = {
	win_a: "accent",
	win_b: "accent",
	tie: "info",
	skip: "neutral",
	coi: "warn",
};

/** Short human sentence for a saved vote, used inside the undo toast. */
export function describeDecision(decision: Decision, titleA: string, titleB: string): string {
	switch (decision) {
		case "win_a":
			return `A over B — ${titleA} beats ${titleB}`;
		case "win_b":
			return `B over A — ${titleB} beats ${titleA}`;
		case "tie":
			return `Tie — ${titleA} vs ${titleB}`;
		case "skip":
			return `Skipped — ${titleA} vs ${titleB}`;
		case "coi":
			return `COI flagged — ${titleA} vs ${titleB}`;
	}
}

/** Only decisive votes (win_a | win_b | tie) consume a judge's fatigue cap. */
export function isDecisive(decision: Decision): boolean {
	return decision === "win_a" || decision === "win_b" || decision === "tie";
}

/** Judge the viewer's next pair belongs to: own judge id, else first checked-in, else first. */
export function actingJudgeId(
	judgeId: string | null | undefined,
	judges: ReadonlyArray<{ id: string; checkedIn?: boolean }>,
): string | null {
	if (judgeId) return judgeId;
	return (judges.find((j) => j.checkedIn) ?? judges[0])?.id ?? null;
}

/** Active (non-superseded) decisive votes for one judge — drives progress. */
export function countDecisiveVotes(
	comparisons: readonly ComparisonRecord[],
	judgeId: string | null,
): number {
	if (!judgeId) return 0;
	let n = 0;
	for (const c of comparisons) {
		if (c.judgeId !== judgeId || c.supersededBy != null) continue;
		if (isDecisive(c.decision)) n += 1;
	}
	return n;
}

// ─── Hybrid rubric ───────────────────────────────────────────────────────

/**
 * The Worker (`PUT /api/events/:slug/rubrics`) and DemoAdapter both accept
 * `scores: Record<string, number>` with non-empty keys (<= 64 chars) and finite
 * values 0..10 — there is no server-side criteria whitelist. The UI offers
 * three optional 1–5 criteria using these stable keys.
 */
export interface RubricCriterion {
	key: "execution" | "impact" | "craft";
	label: string;
	hint: string;
}

export const RUBRIC_CRITERIA: readonly RubricCriterion[] = [
	{ key: "execution", label: "Execution", hint: "Does it work, and how complete is it?" },
	{ key: "impact", label: "Impact", hint: "Does it solve a real problem for real users?" },
	{ key: "craft", label: "Craft", hint: "Quality of design, engineering and demo." },
];

export const RUBRIC_MIN = 1;
export const RUBRIC_MAX = 5;

export type RubricDraft = Record<RubricCriterion["key"], number | null>;

export function emptyRubricDraft(): RubricDraft {
	return { execution: null, impact: null, craft: null };
}

/** Builds the API input with only the criteria the judge actually scored. */
export function buildRubricInput(projectId: string, draft: RubricDraft): RubricScoreInput | null {
	const scores: Record<string, number> = {};
	for (const c of RUBRIC_CRITERIA) {
		const value = draft[c.key];
		if (value !== null && Number.isFinite(value)) {
			scores[c.key] = Math.min(RUBRIC_MAX, Math.max(RUBRIC_MIN, Math.round(value)));
		}
	}
	if (Object.keys(scores).length === 0) return null;
	return { projectId, scores };
}
