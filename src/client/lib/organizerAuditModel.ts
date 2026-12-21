/**
 * Audit-log detail formatting: turns `AuditLogEntry.detail` (string, JSON
 * string, nested object, primitive, circular value or missing) into a safe,
 * single-line summary without ever throwing. Re-exported by organizerModel.
 */
import type { AuditLogEntry } from "../../core/api";

const MAX_DETAIL_LENGTH = 160;

function summarizeValue(value: unknown, depth = 0, seen?: WeakSet<object>): string {
	if (value === null || value === undefined) return "";
	if (typeof value === "string") return value.trim();
	if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
		return String(value);
	}
	if (typeof value === "function" || typeof value === "symbol") return "[value]";
	if (typeof value !== "object") return "";
	const visited = seen ?? new WeakSet<object>();
	if (visited.has(value)) return "[circular]";
	visited.add(value);
	if (Array.isArray(value)) {
		if (value.length === 0) return "[]";
		return value
			.slice(0, 4)
			.map((item) => summarizeValue(item, depth + 1, visited))
			.filter(Boolean)
			.join(", ");
	}
	if (depth >= 2) return "{…}";
	const entries = Object.entries(value as Record<string, unknown>);
	if (entries.length === 0) return "{}";
	return entries
		.slice(0, 6)
		.map(([key, item]) => {
			const text = summarizeValue(item, depth + 1, visited);
			return text ? `${key}: ${text}` : `${key}: ∅`;
		})
		.join(" · ");
}

/**
 * Safe, single-line human summary of an audit entry's detail/metadata. Handles
 * missing, primitive, JSON-string, nested-object and circular values without
 * throwing; falls back to the target id when there is nothing to show.
 */
export function formatAuditDetail(entry: AuditLogEntry | null | undefined): string {
	if (!entry || typeof entry !== "object") return "—";
	const raw: unknown = (entry as { detail?: unknown }).detail;
	let text = "";
	if (typeof raw === "string") {
		const trimmed = raw.trim();
		if (/^[[{]/.test(trimmed)) {
			try {
				text = summarizeValue(JSON.parse(trimmed));
			} catch {
				text = trimmed;
			}
		} else {
			text = trimmed;
		}
	} else if (raw !== undefined && raw !== null) {
		text = summarizeValue(raw);
	}
	if (!text) {
		text = typeof entry.targetId === "string" && entry.targetId ? `Target: ${entry.targetId}` : "—";
	}
	text = text.replace(/\s+/g, " ").trim();
	return text.length > MAX_DETAIL_LENGTH
		? `${text.slice(0, MAX_DETAIL_LENGTH - 1).trimEnd()}…`
		: text;
}
