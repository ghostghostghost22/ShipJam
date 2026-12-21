import { describe, expect, it } from "vitest";
import {
	absoluteProjectUrl,
	buildCertificateEntries,
	certificateAwardLabel,
	comparePrintableProjects,
	displayUrl,
	filterPrintableProjects,
	naturalCompare,
} from "../../src/client/lib/printModel";
import type { ProjectRecord, RatingEntry } from "../../src/core/types";

function project(id: string, over: Partial<ProjectRecord> = {}): ProjectRecord {
	return { id, eventId: "e1", title: `Project ${id}`, ...over };
}

function entry(projectId: string, rank: number, elo = 1500): RatingEntry {
	return {
		projectId,
		theta: (elo - 1500) / 400,
		ratingElo: elo,
		stdError: 0.2,
		ciLowElo: elo - 60,
		ciHighElo: elo + 60,
		wins: 2,
		losses: 1,
		ties: 0,
		comparisons: 3,
		componentId: 0,
		rank,
		separationStatus: "locked",
		probBeatsNext: 0.6,
	};
}

describe("natural sort + tent ordering", () => {
	it("sorts table codes naturally (A2 before A10) and case-insensitively", () => {
		expect(naturalCompare("A2", "A10")).toBeLessThan(0);
		expect(naturalCompare("a10", "A2")).toBeGreaterThan(0);
		expect(naturalCompare("B1", "A9")).toBeGreaterThan(0);
		expect(naturalCompare("A3", "a3")).toBe(0);
	});

	it("puts tables without a code last, then orders by title and id", () => {
		const list = [
			project("p1", { title: "Zeta", tableCode: undefined }),
			project("p2", { title: "Alpha", tableCode: "A10" }),
			project("p3", { title: "Beta", tableCode: "A2" }),
			project("p4", { title: "No Table", tableCode: "  " }),
			project("p5", { title: "Alpha", tableCode: "A10" }),
			project("p0", { title: "Aardvark", tableCode: undefined }),
		];
		const sorted = [...list].sort(comparePrintableProjects).map((p) => p.id);
		expect(sorted).toEqual(["p3", "p2", "p5", "p0", "p4", "p1"]);
	});

	it("excludes withdrawn projects from table tents by default and filters by track", () => {
		const projects = [
			project("a", { tableCode: "A1", trackId: "ai" }),
			project("b", { tableCode: "A2", trackId: "ai", status: "withdrawn" }),
			project("c", { tableCode: "A3", trackId: "ai", withdrawn: true }),
			project("d", { tableCode: "B1", trackIds: ["civic"] }),
			project("e", { tableCode: "B2", trackIds: ["civic", "ai"] }),
		];
		expect(filterPrintableProjects(projects, null).map((p) => p.id)).toEqual(["a", "d", "e"]);
		expect(filterPrintableProjects(projects, "").map((p) => p.id)).toEqual(["a", "d", "e"]);
		expect(filterPrintableProjects(projects, undefined).map((p) => p.id)).toEqual(["a", "d", "e"]);
		expect(filterPrintableProjects(projects, "ai").map((p) => p.id)).toEqual(["a", "e"]);
		expect(filterPrintableProjects(projects, "civic").map((p) => p.id)).toEqual(["d", "e"]);
		expect(filterPrintableProjects(projects, "missing")).toEqual([]);
		expect(filterPrintableProjects(projects, "ai", true).map((p) => p.id)).toEqual([
			"a",
			"b",
			"c",
			"e",
		]);
	});
});

describe("certificates", () => {
	it("excludes withdrawn projects and promotes the next active project to #1", () => {
		const entries = [
			entry("w", 1, 1750),
			entry("a", 2, 1660),
			entry("b", 3, 1580),
			entry("c", 4, 1510),
		];
		const projects = [
			project("w", {
				title: "Withdrawn Winner",
				teamName: "Ghosts",
				tableCode: "A1",
				status: "withdrawn",
			}),
			project("a", { title: "Alpha", teamName: "Team A", tableCode: "A2" }),
			project("b", { title: "Beta", tableCode: "A3" }),
			project("c", { title: "Gamma", teamName: "Team C" }),
		];
		const certs = buildCertificateEntries(entries, projects, "Overall", 3);
		expect(certs.map((c) => c.projectId)).toEqual(["a", "b", "c"]);
		expect(certs.map((c) => c.rank)).toEqual([1, 2, 3]);
		expect(certs[0]).toEqual({
			rank: 1,
			projectId: "a",
			title: "Alpha",
			teamName: "Team A",
			tableCode: "A2",
			elo: 1660,
			trackLabel: "Overall",
		});
		expect(certs[1]?.teamName).toBe("Unaffiliated team");
		expect(certs[1]?.tableCode).toBe("A3");
		expect(certs[2]?.tableCode).toBeUndefined();
		expect(certs.some((c) => c.projectId === "w")).toBe(false);
		expect(certificateAwardLabel(certs[0]?.rank ?? 0)).toBe("1st Place");
		expect(certificateAwardLabel(certs[1]?.rank ?? 0)).toBe("Finalist");
		expect(certificateAwardLabel(3)).toBe("Finalist");
	});

	it("clamps Top N to available active entries and handles empty input", () => {
		const entries = [entry("w", 1), entry("a", 2)];
		const projects = [project("w", { status: "withdrawn" }), project("a")];
		expect(
			buildCertificateEntries(entries, projects, "AI & Agents", 5).map((c) => c.projectId),
		).toEqual(["a"]);
		expect(buildCertificateEntries(entries, projects, "AI & Agents", 0)).toEqual([]);
		expect(buildCertificateEntries(entries, projects, "AI & Agents", 1.9).length).toBe(1);
		expect(buildCertificateEntries(entries, projects, "AI & Agents", Number.NaN)).toEqual([]);
		expect(buildCertificateEntries([], projects, "Overall", 3)).toEqual([]);
	});

	it("falls back to the projectId when a project record is missing or untitled", () => {
		const entries = [entry("ghost", 1, 1600), entry("blank", 2, 1550)];
		const projects = [project("blank", { title: "   " })];
		const certs = buildCertificateEntries(entries, projects, "Overall", 2);
		expect(certs[0]).toMatchObject({
			projectId: "ghost",
			title: "ghost",
			teamName: "Unaffiliated team",
		});
		expect(certs[1]).toMatchObject({ projectId: "blank", title: "blank", rank: 2 });
	});
});

describe("safe QR URLs", () => {
	it("builds absolute URLs only for http(s) origins and falls back to the relative path", () => {
		expect(absoluteProjectUrl("https://shipjam.example", "northstar-2026", "p01")).toBe(
			"https://shipjam.example/e/northstar-2026/p/p01",
		);
		expect(absoluteProjectUrl("http://localhost:5173/", "my event", "p 1")).toBe(
			"http://localhost:5173/e/my%20event/p/p%201",
		);
		for (const bad of [
			"",
			"   ",
			"javascript:alert(1)",
			"data:text/html,hi",
			"ftp://example.com",
			"not a url",
			"https://exa mple.com",
		]) {
			expect(absoluteProjectUrl(bad, "northstar-2026", "p01"), bad).toBe("/e/northstar-2026/p/p01");
		}
	});

	it("displayUrl strips the scheme and trailing slashes", () => {
		expect(displayUrl("https://shipjam.example/e/northstar-2026/p/p01")).toBe(
			"shipjam.example/e/northstar-2026/p/p01",
		);
		expect(displayUrl("http://localhost:5173/")).toBe("localhost:5173");
		expect(displayUrl("/e/northstar-2026/p/p01")).toBe("/e/northstar-2026/p/p01");
	});
});
