import { describe, expect, it } from "vitest";
import {
	expiryPresetToIso,
	formatDurationSec,
	formatInviteShareUrl,
	INVITE_EXPIRY_HOURS,
	parseTagList,
	safeDownloadFilename,
} from "../../src/client/lib/organizerModel";

describe("formatDurationSec", () => {
	it("formats milliseconds as seconds with one decimal", () => {
		expect(formatDurationSec(14200)).toBe("14.2s");
		expect(formatDurationSec(999)).toBe("1.0s");
		expect(formatDurationSec(0)).toBe("0.0s");
		expect(formatDurationSec(960)).toBe("1.0s");
	});

	it("returns an em dash for missing, invalid or negative-garbage values", () => {
		expect(formatDurationSec(null)).toBe("—");
		expect(formatDurationSec(undefined)).toBe("—");
		expect(formatDurationSec(Number.NaN)).toBe("—");
		expect(formatDurationSec(Number.POSITIVE_INFINITY)).toBe("—");
		expect(formatDurationSec(-500)).toBe("0.0s");
	});
});

describe("formatInviteShareUrl", () => {
	it("passes absolute http(s) URLs through unchanged", () => {
		expect(
			formatInviteShareUrl(
				"https://northstar-demo.example/e/northstar-2026/join/tok_1",
				"https://app.example",
			),
		).toBe("https://northstar-demo.example/e/northstar-2026/join/tok_1");
		expect(formatInviteShareUrl("http://localhost:8787/e/x/join/t", "https://app.example")).toBe(
			"http://localhost:8787/e/x/join/t",
		);
	});

	it("joins relative URLs to the origin without double slashes", () => {
		expect(formatInviteShareUrl("/e/northstar-2026/join/tok_1", "https://shipjam.example")).toBe(
			"https://shipjam.example/e/northstar-2026/join/tok_1",
		);
		expect(formatInviteShareUrl("/e/n/join/t", "https://shipjam.example///")).toBe(
			"https://shipjam.example/e/n/join/t",
		);
		expect(formatInviteShareUrl("e/n/join/t", "https://shipjam.example/")).toBe(
			"https://shipjam.example/e/n/join/t",
		);
		expect(formatInviteShareUrl("///e/n/join/t", "https://shipjam.example")).toBe(
			"https://shipjam.example/e/n/join/t",
		);
	});

	it("handles missing origin or URL pieces", () => {
		expect(formatInviteShareUrl("  /e/n/join/t  ", " https://shipjam.example/ ")).toBe(
			"https://shipjam.example/e/n/join/t",
		);
		expect(formatInviteShareUrl("/e/n/join/t", "")).toBe("/e/n/join/t");
		expect(formatInviteShareUrl("", "https://shipjam.example")).toBe("https://shipjam.example");
		expect(formatInviteShareUrl("", "")).toBe("/");
	});
});

describe("safeDownloadFilename", () => {
	it("builds prefixed, lower-case names with a safe extension", () => {
		expect(safeDownloadFilename("northstar-2026", "rankings.csv")).toBe(
			"shipjam-northstar-2026-rankings.csv",
		);
		expect(safeDownloadFilename("northstar-2026", "comparisons.csv")).toBe(
			"shipjam-northstar-2026-comparisons.csv",
		);
		expect(safeDownloadFilename("northstar-2026", "winners.md")).toBe(
			"shipjam-northstar-2026-winners.md",
		);
		expect(safeDownloadFilename("northstar-2026", "rankings")).toBe(
			"shipjam-northstar-2026-rankings.csv",
		);
	});

	it("strips path separators and unsafe characters", () => {
		expect(safeDownloadFilename("../My Event!!", "rankings.csv")).toBe(
			"shipjam-my-event-rankings.csv",
		);
		expect(safeDownloadFilename("a\\b/c", "rankings")).toBe("shipjam-a-b-c-rankings.csv");
		const fromSuffix = safeDownloadFilename("s", "../../evil.csv");
		expect(fromSuffix).toBe("shipjam-s-evil.csv");
		expect(fromSuffix).not.toMatch(/[/\\]/);
		expect(safeDownloadFilename("My_Event.v2", "Winners.MD")).toBe("shipjam-my_event-v2-winners.md");
	});

	it("falls back for empty slugs and suffixes", () => {
		expect(safeDownloadFilename("", "")).toBe("shipjam-event-export.csv");
		expect(safeDownloadFilename("!!!", "  ")).toBe("shipjam-event-export.csv");
		expect(safeDownloadFilename(".", "../")).toBe("shipjam-event-export.csv");
	});
});

describe("invite expiry presets and tag parsing", () => {
	const now = Date.UTC(2026, 0, 1, 0, 0, 0);

	it("maps presets to future ISO timestamps", () => {
		expect(INVITE_EXPIRY_HOURS).toEqual({ "24h": 24, "72h": 72, "7d": 168 });
		expect(expiryPresetToIso("24h", now)).toBe(new Date(now + 86_400_000).toISOString());
		expect(expiryPresetToIso("72h", now)).toBe(new Date(now + 3 * 86_400_000).toISOString());
		expect(expiryPresetToIso("7d", now)).toBe(new Date(now + 7 * 86_400_000).toISOString());
		expect(Date.parse(expiryPresetToIso("24h", now))).toBeGreaterThan(now);
	});

	it("splits comma or newline separated tags, trimming and de-duplicating", () => {
		expect(parseTagList("northstar labs, robotics club, , northstar labs")).toEqual([
			"northstar labs",
			"robotics club",
		]);
		expect(parseTagList("alpha\nbeta , gamma\n\nalpha")).toEqual(["alpha", "beta", "gamma"]);
		expect(parseTagList("  spaced  ,  ")).toEqual(["spaced"]);
		expect(parseTagList("")).toEqual([]);
		expect(parseTagList(" , \n ")).toEqual([]);
		// Case is preserved here; the judge editor lower-cases before sending.
		expect(parseTagList("Labs, labs")).toEqual(["Labs", "labs"]);
	});
});
