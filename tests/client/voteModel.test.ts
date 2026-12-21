import { describe, expect, it } from "vitest";
import {
	classifyBallotError,
	computeBallotPct,
	filterEligibleBallotProjects,
	toggleBallotPick,
} from "../../src/client/lib/voteModel";
import type { ProjectRecord } from "../../src/core/types";

function project(id: string, over: Partial<ProjectRecord> = {}): ProjectRecord {
	return {
		id,
		eventId: "e1",
		title: `Project ${id}`,
		tagline: "A tagline",
		trackId: "t1",
		...over,
	};
}

describe("toggleBallotPick", () => {
	it("adds a project when under the limit", () => {
		expect(toggleBallotPick([], "a", 3)).toEqual({ next: ["a"], limitHit: false });
		expect(toggleBallotPick(["a"], "b", 3)).toEqual({ next: ["a", "b"], limitHit: false });
	});

	it("enforces the max-pick limit without mutating the current selection", () => {
		const current = ["a", "b", "c"];
		const result = toggleBallotPick(current, "d", 3);
		expect(result.next).toEqual(["a", "b", "c"]);
		expect(result.limitHit).toBe(true);
		expect(current).toEqual(["a", "b", "c"]);
	});

	it("always allows toggling an already-picked project off, even at the limit", () => {
		expect(toggleBallotPick(["a", "b", "c"], "b", 3)).toEqual({
			next: ["a", "c"],
			limitHit: false,
		});
	});

	it("handles a zero limit and non-finite limits safely", () => {
		expect(toggleBallotPick([], "a", 0)).toEqual({ next: [], limitHit: true });
		expect(toggleBallotPick(["a"], "a", 0)).toEqual({ next: [], limitHit: false });
		expect(toggleBallotPick([], "a", Number.NaN)).toEqual({ next: [], limitHit: true });
	});
});

describe("filterEligibleBallotProjects", () => {
	const projects = [
		project("a", { title: "Solar Robot", trackId: "ai", trackIds: ["ai"] }),
		project("b", { title: "Campus Bus", trackId: "civic" }),
		project("c", { title: "Solar Sensor", trackId: "civic", status: "withdrawn" }),
		project("d", { title: "Legacy Solar", trackId: "ai", withdrawn: true }),
		project("e", { title: "Dev Linter", trackId: "dev", techTags: ["solar"] }),
	];

	it("excludes withdrawn projects (both status and legacy flag)", () => {
		const ids = filterEligibleBallotProjects(projects, { query: "", trackId: "" }).map((p) => p.id);
		expect(ids).toEqual(["a", "b", "e"]);
		expect(ids).not.toContain("c");
		expect(ids).not.toContain("d");
	});

	it("filters by search query and track id", () => {
		expect(
			filterEligibleBallotProjects(projects, { query: "solar", trackId: "" }).map((p) => p.id),
		).toEqual(["a", "e"]);
		expect(
			filterEligibleBallotProjects(projects, { query: "solar", trackId: "civic" }).map((p) => p.id),
		).toEqual([]);
		expect(
			filterEligibleBallotProjects(projects, { query: "", trackId: "ai" }).map((p) => p.id),
		).toEqual(["a"]);
		expect(
			filterEligibleBallotProjects(projects, { query: "", trackId: "all" }).map((p) => p.id),
		).toEqual(["a", "b", "e"]);
	});
});

describe("computeBallotPct", () => {
	it("returns a rounded share and 0 for an empty ballot box", () => {
		expect(computeBallotPct(1, 3)).toBe(33);
		expect(computeBallotPct(2, 3)).toBe(67);
		expect(computeBallotPct(3, 3)).toBe(100);
		expect(computeBallotPct(0, 0)).toBe(0);
		expect(computeBallotPct(5, 0)).toBe(0);
		expect(computeBallotPct(Number.NaN, 10)).toBe(0);
	});
});

describe("classifyBallotError", () => {
	it("separates already-voted 409 from phase-locked 409", () => {
		expect(classifyBallotError(409, "conflict")).toBe("recorded");
		expect(classifyBallotError(409, "phase_locked")).toBe("closed");
		expect(classifyBallotError(409, "")).toBe("recorded");
	});

	it("maps rate limit, disabled, validation and unknown statuses", () => {
		expect(classifyBallotError(429, "rate_limited")).toBe("rate_limited");
		expect(classifyBallotError(403, "forbidden")).toBe("disabled");
		expect(classifyBallotError(400, "validation_error")).toBe("validation");
		expect(classifyBallotError(500, "internal")).toBe("unknown");
	});
});
