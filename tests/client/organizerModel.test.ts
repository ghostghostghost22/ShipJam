import { describe, expect, it } from "vitest";
import {
	computeExposureRows,
	exposureFlag,
	median,
	PHASE_INFO,
	PHASE_ORDER,
	phaseTransitionWarning,
} from "../../src/client/lib/organizerModel";
import type { ProjectRecord, RatingEntry } from "../../src/core/types";

function rating(projectId: string, over: Partial<RatingEntry> = {}): RatingEntry {
	return {
		projectId,
		theta: 0,
		ratingElo: 1500,
		stdError: 1,
		ciLowElo: 1400,
		ciHighElo: 1600,
		wins: 0,
		losses: 0,
		ties: 0,
		comparisons: 0,
		componentId: 0,
		rank: 1,
		separationStatus: "close",
		probBeatsNext: null,
		...over,
	};
}

function project(id: string, over: Partial<ProjectRecord> = {}): ProjectRecord {
	return { id, eventId: "northstar-2026", title: `Project ${id}`, ...over };
}

describe("phase pipeline metadata", () => {
	it("orders the five phases from registration to published", () => {
		expect(PHASE_ORDER).toEqual([
			"registration",
			"submissions",
			"judging",
			"deliberation",
			"published",
		]);
	});

	it("has a label and summary for every phase", () => {
		for (const phase of PHASE_ORDER) {
			expect(PHASE_INFO[phase].label.length).toBeGreaterThan(2);
			expect(PHASE_INFO[phase].summary.length).toBeGreaterThan(10);
		}
	});

	it("describes same-phase moves as neutral no-ops", () => {
		for (const phase of PHASE_ORDER) {
			const warning = phaseTransitionWarning(phase, phase);
			expect(warning.tone).toBe("neutral");
			expect(warning.message).toContain(PHASE_INFO[phase].label);
		}
	});

	it("assigns escalation tones to transitions", () => {
		expect(phaseTransitionWarning("judging", "registration").tone).toBe("warn");
		expect(phaseTransitionWarning("judging", "submissions").tone).toBe("warn");
		expect(phaseTransitionWarning("registration", "judging").tone).toBe("info");
		expect(phaseTransitionWarning("judging", "deliberation").tone).toBe("info");
		expect(phaseTransitionWarning("deliberation", "published").tone).toBe("alert");
		expect(phaseTransitionWarning("registration", "published").tone).toBe("alert");
	});

	it("returns a meaningful message for every ordered pair", () => {
		const tones = new Set(["neutral", "accent", "ok", "warn", "alert", "info"]);
		for (const from of PHASE_ORDER) {
			for (const to of PHASE_ORDER) {
				const warning = phaseTransitionWarning(from, to);
				expect(tones.has(warning.tone)).toBe(true);
				expect(warning.message.length).toBeGreaterThan(20);
			}
		}
		expect(phaseTransitionWarning("judging", "published").message.toLowerCase()).toContain("public");
	});
});

describe("computeExposureRows", () => {
	const projects: ProjectRecord[] = [
		project("p1", { title: "Alpha", tableCode: "A1", trackIds: ["t1", "t1", "t2"] }),
		project("p2", { title: "Beta", tableCode: "B2", trackId: "t2" }),
		project("p3", { title: "Gamma", tableCode: "C3", trackIds: ["t3"] }),
		project("p4", { title: "Delta", tableCode: "D4", trackIds: [] }),
		project("p5", { title: "Epsilon", tableCode: "E5", trackIds: ["t1"] }),
		project("w1", { title: "Withdrawn One", tableCode: "W1", status: "withdrawn" }),
		project("w2", { title: "Withdrawn Legacy", tableCode: "W2", withdrawn: true }),
	];
	const entries: RatingEntry[] = [
		rating("p1", {
			comparisons: 1,
			wins: 1,
			ties: 0,
			losses: 0,
			ratingElo: 1542.4,
			rank: 2,
			separationStatus: "close",
		}),
		rating("p2", {
			comparisons: 4,
			wins: 2,
			losses: 2,
			ties: 0,
			rank: 3,
			separationStatus: "locked",
		}),
		rating("p3", { comparisons: 4, wins: 1, losses: 1, ties: 2, rank: 4, separationStatus: "close" }),
		rating("p4", {
			comparisons: 10,
			wins: 8,
			losses: 2,
			ties: 0,
			ratingElo: 1620,
			rank: 1,
			separationStatus: "locked",
		}),
		rating("p5", { comparisons: 0, rank: 6, separationStatus: "unranked" }),
		rating("ghost", { comparisons: 4, rank: 5, separationStatus: "unranked" }),
		rating("w1", { comparisons: 2 }),
		rating("w2", { comparisons: 20 }),
	];

	it("splits withdrawn projects out, flags against the active median and sorts ascending", () => {
		const result = computeExposureRows(entries, projects);
		// Active exposures: [0, 1, 4, 4, 4, 10] -> median 4 (withdrawn 2 and 20 are excluded).
		expect(result.medianExposure).toBe(4);
		expect(result.active.map((r) => r.projectId)).toEqual(["p5", "p1", "ghost", "p2", "p3", "p4"]);
		expect(result.active.map((r) => r.flag)).toEqual(["zero", "low", "ok", "ok", "ok", "ok"]);
		expect(result.active.every((r) => r.status === "active")).toBe(true);
		expect(result.withdrawn.map((r) => r.projectId)).toEqual(["w1", "w2"]);
		expect(result.withdrawn.every((r) => r.status === "withdrawn")).toBe(true);
	});

	it("joins project metadata and copies rating fields", () => {
		const result = computeExposureRows(entries, projects);
		const byId = new Map(result.active.map((r) => [r.projectId, r]));
		const p1 = byId.get("p1");
		expect(p1).toMatchObject({
			title: "Alpha",
			tableCode: "A1",
			trackIds: ["t1", "t2"],
			exposure: 1,
			wins: 1,
			losses: 0,
			ties: 0,
			ratingElo: 1542.4,
			rank: 2,
			separationStatus: "close",
		});
		expect(byId.get("p2")?.trackIds).toEqual(["t2"]);
		expect(byId.get("p4")?.trackIds).toEqual([]);
		expect(byId.get("p5")?.exposure).toBe(0);
		// Missing project records still surface using the id as the title.
		expect(byId.get("ghost")).toMatchObject({
			title: "ghost",
			tableCode: undefined,
			trackIds: [],
			exposure: 4,
		});
		const withdrawn = new Map(result.withdrawn.map((r) => [r.projectId, r]));
		expect(withdrawn.get("w1")?.title).toBe("Withdrawn One");
		expect(withdrawn.get("w2")?.exposure).toBe(20);
	});

	it("handles an empty entry list, a single project and even-count medians", () => {
		expect(computeExposureRows([], projects)).toEqual({
			active: [],
			withdrawn: [],
			medianExposure: 0,
		});
		const single = computeExposureRows([rating("p2", { comparisons: 3 })], projects);
		expect(single.medianExposure).toBe(3);
		expect(single.active[0]).toMatchObject({ projectId: "p2", flag: "ok" });
		const even = computeExposureRows(
			[rating("p1", { comparisons: 2 }), rating("p2", { comparisons: 4 })],
			projects,
		);
		expect(even.medianExposure).toBe(3);
		expect(even.active.map((r) => r.flag)).toEqual(["ok", "ok"]);
	});

	it("computes medians and exposure flags", () => {
		expect(median([])).toBe(0);
		expect(median([5])).toBe(5);
		expect(median([10, 2, 4])).toBe(4);
		expect(median([4, 2])).toBe(3);
		expect(exposureFlag(0, 4)).toBe("zero");
		expect(exposureFlag(-1, 4)).toBe("zero");
		expect(exposureFlag(Number.NaN, 4)).toBe("zero");
		expect(exposureFlag(1.99, 4)).toBe("low");
		expect(exposureFlag(2, 4)).toBe("ok");
		expect(exposureFlag(5, 0)).toBe("ok");
	});
});
