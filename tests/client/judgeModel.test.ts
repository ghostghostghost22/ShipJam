import { describe, expect, it } from "vitest";
import {
	actingJudgeId,
	buildRubricInput,
	clampDurationMs,
	computeJudgeProgress,
	countDecisiveVotes,
	DECISION_PILL,
	DECISION_TONE,
	describeDecision,
	emptyRubricDraft,
	isDecisive,
	MAX_DURATION_MS,
	nowMs,
	parseJudgeKeyAction,
	RUBRIC_CRITERIA,
	RUBRIC_MAX,
	RUBRIC_MIN,
	remainingLabel,
	terminalReasonCopy,
} from "../../src/client/lib/judgeModel";
import type { ComparisonRecord, PairSelectionReason } from "../../src/core/types";

function cmp(over: Partial<ComparisonRecord>): ComparisonRecord {
	return {
		id: "c1",
		eventId: "e1",
		judgeId: "j1",
		projectAId: "a",
		projectBId: "b",
		decision: "win_a",
		supersededBy: null,
		...over,
	};
}

describe("clampDurationMs", () => {
	it("rounds to a non-negative integer within 0..3_600_000", () => {
		expect(clampDurationMs(0)).toBe(0);
		expect(clampDurationMs(-42)).toBe(0);
		expect(clampDurationMs(1234.6)).toBe(1235);
		expect(clampDurationMs(1234.2)).toBe(1234);
		expect(clampDurationMs(MAX_DURATION_MS)).toBe(MAX_DURATION_MS);
		expect(clampDurationMs(MAX_DURATION_MS + 999)).toBe(MAX_DURATION_MS);
	});

	it("returns 0 for non-finite input", () => {
		expect(clampDurationMs(Number.NaN)).toBe(0);
		expect(clampDurationMs(Number.POSITIVE_INFINITY)).toBe(0);
		expect(clampDurationMs(Number.NEGATIVE_INFINITY)).toBe(0);
	});

	it("matches the Worker's 3_600_000 ms ceiling", () => {
		expect(MAX_DURATION_MS).toBe(3_600_000);
	});
});

describe("computeJudgeProgress", () => {
	it("computes a rounded percent toward the fatigue cap", () => {
		expect(computeJudgeProgress(5, 20)).toEqual({ count: 5, cap: 20, percent: 25 });
		expect(computeJudgeProgress(1, 3)).toEqual({ count: 1, cap: 3, percent: 33 });
		expect(computeJudgeProgress(2, 3)).toEqual({ count: 2, cap: 3, percent: 67 });
	});

	it("clamps percent to 0..100 and handles no cap", () => {
		expect(computeJudgeProgress(30, 20)).toEqual({ count: 30, cap: 20, percent: 100 });
		expect(computeJudgeProgress(5, null)).toEqual({ count: 5, cap: null, percent: 0 });
		expect(computeJudgeProgress(0, 0)).toEqual({ count: 0, cap: 0, percent: 0 });
	});

	it("sanitizes non-finite and negative inputs", () => {
		expect(computeJudgeProgress(-3, 10)).toEqual({ count: 0, cap: 10, percent: 0 });
		expect(computeJudgeProgress(Number.NaN, Number.POSITIVE_INFINITY)).toEqual({
			count: 0,
			cap: null,
			percent: 0,
		});
		expect(computeJudgeProgress(4.9, 8.9)).toEqual({ count: 4, cap: 8, percent: 50 });
	});
});

describe("parseJudgeKeyAction", () => {
	it("maps A/ArrowLeft, B/ArrowRight, S and Z (upper and lower case)", () => {
		expect(parseJudgeKeyAction({ key: "a" })).toBe("win_a");
		expect(parseJudgeKeyAction({ key: "A" })).toBe("win_a");
		expect(parseJudgeKeyAction({ key: "ArrowLeft" })).toBe("win_a");
		expect(parseJudgeKeyAction({ key: "b" })).toBe("win_b");
		expect(parseJudgeKeyAction({ key: "B" })).toBe("win_b");
		expect(parseJudgeKeyAction({ key: "ArrowRight" })).toBe("win_b");
		expect(parseJudgeKeyAction({ key: "s" })).toBe("skip");
		expect(parseJudgeKeyAction({ key: "S" })).toBe("skip");
		expect(parseJudgeKeyAction({ key: "z" })).toBe("undo");
		expect(parseJudgeKeyAction({ key: "Z" })).toBe("undo");
	});

	it("ignores unrelated keys and modified shortcuts", () => {
		expect(parseJudgeKeyAction({ key: "Enter" })).toBeNull();
		expect(parseJudgeKeyAction({ key: "a", metaKey: true })).toBeNull();
		expect(parseJudgeKeyAction({ key: "a", ctrlKey: true })).toBeNull();
		expect(parseJudgeKeyAction({ key: "a", altKey: true })).toBeNull();
		expect(parseJudgeKeyAction({ key: "z", metaKey: true })).toBeNull();
	});

	it("ignores keys typed into inputs, textareas, selects or contentEditable", () => {
		for (const tag of ["INPUT", "input", "TEXTAREA", "SELECT"]) {
			expect(parseJudgeKeyAction({ key: "a", targetTagName: tag })).toBeNull();
		}
		expect(parseJudgeKeyAction({ key: "s", targetIsContentEditable: true })).toBeNull();
		expect(parseJudgeKeyAction({ key: "s", targetTagName: "BUTTON" })).toBe("skip");
		expect(parseJudgeKeyAction({ key: "z", targetTagName: "DIV" })).toBe("undo");
	});
});

describe("terminalReasonCopy", () => {
	const reasons: PairSelectionReason[] = [
		"ok",
		"all_pairs_judged",
		"fatigue_cap_reached",
		"insufficient_eligible_projects",
	];
	it("returns distinct, non-empty copy for every reason", () => {
		const titles = new Set<string>();
		for (const reason of reasons) {
			const copy = terminalReasonCopy(reason);
			expect(copy.title.length).toBeGreaterThan(0);
			expect(copy.body.length).toBeGreaterThan(0);
			titles.add(copy.title);
		}
		expect(titles.size).toBe(reasons.length);
		expect(terminalReasonCopy("fatigue_cap_reached").title.toLowerCase()).toContain("fatigue cap");
		expect(terminalReasonCopy("all_pairs_judged").title.toLowerCase()).toContain("every");
	});

	it("falls back gracefully for an unknown reason", () => {
		expect(terminalReasonCopy("nope" as PairSelectionReason).title.length).toBeGreaterThan(0);
	});
});

describe("rubric criteria", () => {
	it("defines three 1–5 criteria keyed execution/impact/craft", () => {
		expect(RUBRIC_CRITERIA.map((c) => c.key)).toEqual(["execution", "impact", "craft"]);
		expect(RUBRIC_MIN).toBe(1);
		expect(RUBRIC_MAX).toBe(5);
		for (const c of RUBRIC_CRITERIA) {
			expect(c.label.length).toBeGreaterThan(0);
			expect(c.hint.length).toBeGreaterThan(0);
		}
	});

	it("builds a rubric input from only scored criteria, clamped to 1..5", () => {
		expect(buildRubricInput("p1", emptyRubricDraft())).toBeNull();
		const draft = { ...emptyRubricDraft(), execution: 9, craft: 0 };
		expect(buildRubricInput("p1", draft)).toEqual({
			projectId: "p1",
			scores: { execution: 5, craft: 1 },
		});
		const full = { execution: 4, impact: 2.4, craft: 5 };
		expect(buildRubricInput("p2", full)).toEqual({
			projectId: "p2",
			scores: { execution: 4, impact: 2, craft: 5 },
		});
	});
});

describe("decision helpers", () => {
	it("labels every decision with a pill and tone", () => {
		for (const d of ["win_a", "win_b", "tie", "skip", "coi"] as const) {
			expect(DECISION_PILL[d].length).toBeGreaterThan(0);
			expect(DECISION_TONE[d].length).toBeGreaterThan(0);
		}
		expect(describeDecision("win_a", "Alpha", "Beta")).toContain("Alpha");
		expect(describeDecision("win_b", "Alpha", "Beta")).toContain("Beta");
		expect(describeDecision("coi", "Alpha", "Beta").toLowerCase()).toContain("coi");
	});

	it("counts only active decisive votes for the acting judge", () => {
		expect(isDecisive("win_a")).toBe(true);
		expect(isDecisive("win_b")).toBe(true);
		expect(isDecisive("tie")).toBe(true);
		expect(isDecisive("skip")).toBe(false);
		expect(isDecisive("coi")).toBe(false);

		const rows: ComparisonRecord[] = [
			cmp({ id: "1", decision: "win_a" }),
			cmp({ id: "2", decision: "tie", judgeId: "j2" }),
			cmp({ id: "3", decision: "skip" }),
			cmp({ id: "4", decision: "coi" }),
			cmp({ id: "5", decision: "win_b", supersededBy: "undo-1" }),
			cmp({ id: "6", decision: "win_b" }),
		];
		expect(countDecisiveVotes(rows, "j1")).toBe(2);
		expect(countDecisiveVotes(rows, null)).toBe(0);
	});

	it("picks the acting judge id", () => {
		expect(actingJudgeId("j9", [{ id: "j1", checkedIn: true }])).toBe("j9");
		expect(
			actingJudgeId(null, [
				{ id: "j1", checkedIn: false },
				{ id: "j2", checkedIn: true },
			]),
		).toBe("j2");
		expect(actingJudgeId(undefined, [{ id: "j1", checkedIn: false }])).toBe("j1");
		expect(actingJudgeId(null, [])).toBeNull();
	});
});

describe("remainingLabel + nowMs", () => {
	it("labels the remaining workload with or without a fatigue cap", () => {
		expect(remainingLabel(null, 10)).toBeNull();
		expect(remainingLabel(3, 10)).toBe("3 of 10 votes left");
		expect(remainingLabel(0, 10)).toBe("0 of 10 votes left");
		expect(remainingLabel(1, null)).toBe("1 pair in queue");
		expect(remainingLabel(7, null)).toBe("7 pairs in queue");
	});

	it("returns a finite, non-negative clock reading", () => {
		const t = nowMs();
		expect(Number.isFinite(t)).toBe(true);
		expect(t).toBeGreaterThanOrEqual(0);
	});
});
