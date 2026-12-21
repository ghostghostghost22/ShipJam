import { describe, expect, it } from "vitest";
import {
	formatAgo,
	HIDDEN_POLL_MS,
	MAX_BACKOFF_MS,
	nextPollDelayMs,
	VISIBLE_POLL_MS,
} from "../../src/client/lib/liveSync";

describe("nextPollDelayMs", () => {
	it("polls every 5s in a visible tab and every 20s in a hidden tab", () => {
		expect(VISIBLE_POLL_MS).toBe(5_000);
		expect(HIDDEN_POLL_MS).toBe(20_000);
		expect(nextPollDelayMs(false, 0)).toBe(5_000);
		expect(nextPollDelayMs(true, 0)).toBe(20_000);
	});

	it("backs off exponentially on consecutive errors", () => {
		expect(nextPollDelayMs(false, 1)).toBe(10_000);
		expect(nextPollDelayMs(false, 2)).toBe(20_000);
		expect(nextPollDelayMs(false, 3)).toBe(40_000);
		expect(nextPollDelayMs(false, 4)).toBe(60_000);
	});

	it("caps backoff at 60s even after many errors", () => {
		expect(MAX_BACKOFF_MS).toBe(60_000);
		expect(nextPollDelayMs(false, 5)).toBe(60_000);
		expect(nextPollDelayMs(false, 50)).toBe(60_000);
		expect(nextPollDelayMs(true, 3)).toBe(40_000);
	});

	it("treats negative or non-finite error counts as zero", () => {
		expect(nextPollDelayMs(false, -2)).toBe(5_000);
		expect(nextPollDelayMs(false, Number.NaN)).toBe(5_000);
		expect(nextPollDelayMs(true, Number.NaN)).toBe(20_000);
	});
});

describe("formatAgo", () => {
	it("formats recent, seconds and minutes", () => {
		expect(formatAgo(0)).toBe("just now");
		expect(formatAgo(1_200)).toBe("just now");
		expect(formatAgo(4_000)).toBe("4s ago");
		expect(formatAgo(59_999)).toBe("59s ago");
		expect(formatAgo(60_000)).toBe("1m ago");
		expect(formatAgo(185_000)).toBe("3m ago");
		expect(formatAgo(Number.NaN)).toBe("just now");
	});
});
