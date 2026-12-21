import { describe, expect, it } from "vitest";
import {
	coiTagSchema,
	eventCreateInputSchema,
	eventSlugSchema,
	normalizeCoiTags,
	safeHttpUrlSchema,
	simulationConfigSchema,
} from "../../src/core/schemas";

describe("safeHttpUrlSchema", () => {
	it("accepts http/https", () => {
		expect(safeHttpUrlSchema.safeParse("https://example.com/x?y=1").success).toBe(true);
		expect(safeHttpUrlSchema.safeParse("http://example.com").success).toBe(true);
	});
	it("rejects dangerous schemes and malformed", () => {
		for (const bad of [
			"javascript:alert(1)",
			"data:text/html,hi",
			"vbscript:x",
			"file:///etc/passwd",
			"not a url",
			"",
			"ftp://x.com",
			"//example.com",
		]) {
			expect(safeHttpUrlSchema.safeParse(bad).success, bad).toBe(false);
		}
	});
	it("enforces max length 2048", () => {
		const long = `https://example.com/${"a".repeat(2100)}`;
		expect(safeHttpUrlSchema.safeParse(long).success).toBe(false);
	});
});

describe("eventSlugSchema", () => {
	it("accepts valid slugs", () => {
		expect(eventSlugSchema.safeParse("shipjam-2026").success).toBe(true);
		expect(eventSlugSchema.safeParse("a1b").success).toBe(true);
	});
	it("rejects invalid slugs", () => {
		for (const bad of ["", "a", "-abc", "abc-", "Abc", "a_b", "a b", "a".repeat(60)]) {
			expect(eventSlugSchema.safeParse(bad).success, bad).toBe(false);
		}
	});
});

describe("COI normalization", () => {
	it("trims, lowercases, dedupes", () => {
		expect(normalizeCoiTags([" Foo ", "foo", "BAR", "bar", ""])).toEqual(["foo", "bar"]);
		expect(normalizeCoiTags(undefined)).toEqual([]);
		expect(normalizeCoiTags(null)).toEqual([]);
	});
	it("coiTagSchema normalizes case/space", () => {
		expect(coiTagSchema.parse("  MIT  ")).toBe("mit");
	});
});

describe("simulation bounds", () => {
	const base = { seed: 1, numProjects: 10, numJudges: 5, trials: 3, pairsPerJudge: 10 };
	it("accepts in-bounds", () => expect(simulationConfigSchema.safeParse(base).success).toBe(true));
	it("rejects over caps", () => {
		expect(simulationConfigSchema.safeParse({ ...base, numProjects: 61 }).success).toBe(false);
		expect(simulationConfigSchema.safeParse({ ...base, numJudges: 101 }).success).toBe(false);
		expect(simulationConfigSchema.safeParse({ ...base, trials: 51 }).success).toBe(false);
		expect(simulationConfigSchema.safeParse({ ...base, pairsPerJudge: 61 }).success).toBe(false);
	});
	it("eventCreateInput validates slug", () => {
		expect(eventCreateInputSchema.safeParse({ slug: "ok-slug-1", name: "X" }).success).toBe(true);
		expect(eventCreateInputSchema.safeParse({ slug: "Bad Slug", name: "X" }).success).toBe(false);
	});
});
