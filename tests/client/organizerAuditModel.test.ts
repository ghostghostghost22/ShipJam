import { describe, expect, it } from "vitest";
import { formatAuditDetail } from "../../src/client/lib/organizerAuditModel";
import type { AuditLogEntry } from "../../src/core/api";

function audit(over: Partial<AuditLogEntry> = {}): AuditLogEntry {
	return {
		id: "aud-1",
		eventSlug: "northstar-2026",
		actorId: "organizer@northstar-demo.example",
		actorRole: "organizer",
		action: "event.settings_updated",
		createdAt: "2026-01-01T00:00:00.000Z",
		...over,
	};
}

describe("formatAuditDetail", () => {
	it("handles missing entries, missing details and target fallbacks", () => {
		expect(formatAuditDetail(null)).toBe("—");
		expect(formatAuditDetail(undefined)).toBe("—");
		expect(formatAuditDetail(audit())).toBe("—");
		expect(formatAuditDetail(audit({ targetId: "judge-1" }))).toBe("Target: judge-1");
		expect(formatAuditDetail(audit({ detail: "   ", targetId: "judge-1" }))).toBe("Target: judge-1");
	});

	it("trims and collapses plain string details", () => {
		expect(formatAuditDetail(audit({ detail: " judging -> published " }))).toBe(
			"judging -> published",
		);
		expect(formatAuditDetail(audit({ detail: "line one\n\t line   two" }))).toBe("line one line two");
		expect(formatAuditDetail(audit({ detail: "judge invite" }))).toBe("judge invite");
	});

	it("summarizes JSON strings, arrays and nested objects safely", () => {
		expect(formatAuditDetail(audit({ detail: '{"phase":"judging","maxUses":3}' }))).toBe(
			"phase: judging · maxUses: 3",
		);
		expect(formatAuditDetail(audit({ detail: "[1,2,3,4,5]" }))).toBe("1, 2, 3, 4");
		expect(formatAuditDetail(audit({ detail: "[]" }))).toBe("[]");
		expect(formatAuditDetail(audit({ detail: "{}" }))).toBe("{}");
		expect(formatAuditDetail(audit({ detail: "{not json}" }))).toBe("{not json}");
		expect(formatAuditDetail(audit({ detail: "{broken\n  json" }))).toBe("{broken json");
	});

	it("handles non-string detail values, cycles and depth limits", () => {
		const asUnknown = (detail: unknown) => audit({ detail: detail as string });
		expect(formatAuditDetail(asUnknown(42))).toBe("42");
		expect(formatAuditDetail(asUnknown(false))).toBe("false");
		expect(formatAuditDetail(asUnknown({ a: { b: { c: 1 } }, d: null }))).toBe("a: b: {…} · d: ∅");
		expect(formatAuditDetail(asUnknown({ items: [1, 2, 3, 4, 5, 6] }))).toBe("items: 1, 2, 3, 4");
		expect(formatAuditDetail(asUnknown({ fn: () => 1 }))).toBe("fn: [value]");
		const circular: Record<string, unknown> = { name: "loop" };
		circular.self = circular;
		expect(formatAuditDetail(asUnknown(circular))).toBe("name: loop · self: [circular]");
	});

	it("truncates very long details to a single 160-character line", () => {
		const long = formatAuditDetail(audit({ detail: "x".repeat(400) }));
		expect(long.length).toBe(160);
		expect(long.endsWith("…")).toBe(true);
		expect(long.startsWith("xxx")).toBe(true);
	});
});
