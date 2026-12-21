import { describe, expect, it } from "vitest";
import { computeBradleyTerryRatings } from "../../src/core/bradleyTerry";
import {
	buildRankingsCsv,
	buildWinnersMarkdown,
	escapeMarkdownCell,
	neutralizeCsvCell,
} from "../../src/core/csv";
import type { ProjectRecord } from "../../src/core/types";

describe("neutralizeCsvCell", () => {
	it("RFC-4180: commas, quotes, newlines quoted + quotes doubled", () => {
		expect(neutralizeCsvCell("a,b")).toBe('"a,b"');
		expect(neutralizeCsvCell('say "hi"')).toBe('"say ""hi"""');
		expect(neutralizeCsvCell("line\nbreak")).toBe('"line\nbreak"');
		expect(neutralizeCsvCell("plain")).toBe("plain");
	});
	it("formula injection neutralized for =, +, -, @, leading tab/space/CR", () => {
		for (const bad of ["=2+5", "+cmd", "-2+3", "@SUM(A1)", "\t=evil", " =evil", "\r=evil"]) {
			const out = neutralizeCsvCell(bad);
			// RFC-4180 quoting wraps the neutralized cell, so the ' may follow a leading "
			expect(out.startsWith("'") || out.startsWith("\"'"), bad).toBe(true);
		}
		expect(neutralizeCsvCell("=2+5")).toBe("'=2+5");
	});
	it("finite numbers (incl. negative) stay plain numeric", () => {
		expect(neutralizeCsvCell(-3.5)).toBe("-3.5");
		expect(neutralizeCsvCell(0)).toBe("0");
		expect(neutralizeCsvCell(1500.25)).toBe("1500.25");
		// string "-3" is text starting with '-' -> neutralized, but numeric -3 is not
		expect(neutralizeCsvCell("-3")).toBe("'-3");
	});
});

describe("escapeMarkdownCell", () => {
	it("escapes pipes/backslashes, collapses newlines", () => {
		expect(escapeMarkdownCell("a|b")).toBe("a\\|b");
		expect(escapeMarkdownCell("a\\b")).toBe("a\\\\b");
		expect(escapeMarkdownCell("a\nb\rc")).toBe("a b c");
	});
});

describe("builders", () => {
	it("rankings CSV and winners markdown render with escaping", () => {
		const projects: ProjectRecord[] = [
			{ id: "a", eventId: "e", title: "Cool, App", trackId: "t" },
			{ id: "b", eventId: "e", title: "=evil|app", trackId: "t" },
		];
		const comparisons = [
			{
				id: "c1",
				eventId: "e",
				judgeId: "j1",
				projectAId: "a",
				projectBId: "b",
				decision: "win_a" as const,
			},
			{
				id: "c2",
				eventId: "e",
				judgeId: "j1",
				projectAId: "a",
				projectBId: "b",
				decision: "win_a" as const,
			},
		];
		const ratings = computeBradleyTerryRatings({ projects, comparisons });
		const map = new Map(projects.map((p) => [p.id, p]));
		const csv = buildRankingsCsv(ratings.entries, map);
		expect(csv).toContain('"Cool, App"');
		expect(csv).toContain("'=evil|app");
		const md = buildWinnersMarkdown("My | Event", "Main", ratings.entries, map);
		expect(md).toContain("My \\| Event");
		expect(md).toContain("\\=evil\\|app".replace("\\=", "=")); // pipe escaped; '=' left intact in markdown
		expect(md).not.toContain("=evil|app");
	});
});
