/**
 * Pure organizer-console model: phase pipeline metadata + transition warnings,
 * coverage exposure rows, duration/invite/filename formatting and safe
 * audit-log detail summaries. Zero DOM imports.
 */
import { isWithdrawn } from "../../core/matchmaking";
import type {
	EventPhase,
	ProjectRecord,
	ProjectStatus,
	RatingEntry,
	SeparationStatus,
} from "../../core/types";
import type { Tone } from "./uiTypes";

// ─── Phase pipeline ──────────────────────────────────────────────────────

export const PHASE_ORDER: readonly EventPhase[] = [
	"registration",
	"submissions",
	"judging",
	"deliberation",
	"published",
];

export interface PhaseInfo {
	label: string;
	summary: string;
}

export const PHASE_INFO: Record<EventPhase, PhaseInfo> = {
	registration: {
		label: "Registration",
		summary: "Teams create and edit projects; judging and audience ballots are closed.",
	},
	submissions: {
		label: "Submissions",
		summary: "Teams can still create and edit projects; judging and audience ballots are closed.",
	},
	judging: {
		label: "Judging",
		summary:
			"Team edits are locked. Judges vote on pairs and audience ballots are open while results stay hidden.",
	},
	deliberation: {
		label: "Deliberation",
		summary:
			"Judging closes. Audience ballots stay open and results remain hidden until the event is published.",
	},
	published: {
		label: "Published",
		summary:
			"Results are public for everyone — rankings, confidence intervals and audience standings.",
	},
};

/** Honest one-liner describing what moving from `from` to `to` would change. */
export function phaseTransitionWarning(
	from: EventPhase,
	to: EventPhase,
): { tone: Tone; message: string } {
	if (from === to) {
		return {
			tone: "neutral",
			message: `The event is already in the ${PHASE_INFO[to].label} phase.`,
		};
	}
	switch (to) {
		case "registration":
			return {
				tone: "warn",
				message:
					"Moving back to Registration locks judge voting and audience ballots, and teams can once again create and edit projects.",
			};
		case "submissions":
			return {
				tone: "warn",
				message:
					"Reopening Submissions unlocks team project edits and closes judge voting and audience ballots.",
			};
		case "judging":
			return {
				tone: "info",
				message:
					"Moving to Judging locks team project edits and opens pairwise voting for checked-in judges, plus audience ballots.",
			};
		case "deliberation":
			return {
				tone: "info",
				message:
					"Moving to Deliberation closes judge voting while results stay hidden from the public; audience ballots remain open.",
			};
		case "published":
			return {
				tone: "alert",
				message:
					"Publishing exposes final rankings, confidence intervals and audience standings publicly to every viewer.",
			};
	}
}

// ─── Coverage exposure rows ──────────────────────────────────────────────

export type ExposureFlag = "zero" | "low" | "ok";

export interface ExposureRow {
	projectId: string;
	title: string;
	tableCode?: string;
	trackIds: string[];
	status: ProjectStatus;
	/** Number of effective comparisons the project took part in. */
	exposure: number;
	flag: ExposureFlag;
	wins: number;
	losses: number;
	ties: number;
	ratingElo: number;
	rank: number;
	separationStatus: SeparationStatus;
}

export interface ExposureSummary {
	/** Active projects, most under-judged first. */
	active: ExposureRow[];
	/** Withdrawn projects, listed separately and excluded from the median. */
	withdrawn: ExposureRow[];
	/** Median exposure across active projects (0 when there are none). */
	medianExposure: number;
}

/** Median of a numeric list (average of the two middle values for even counts). */
export function median(values: readonly number[]): number {
	if (values.length === 0) return 0;
	const sorted = [...values].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	if (sorted.length % 2 === 1) return sorted[mid] as number;
	return ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** `zero` = never compared, `low` = under half the median, otherwise `ok`. */
export function exposureFlag(exposure: number, medianExposure: number): ExposureFlag {
	if (!Number.isFinite(exposure) || exposure <= 0) return "zero";
	if (medianExposure > 0 && exposure < medianExposure * 0.5) return "low";
	return "ok";
}

function trackIdsFor(project: ProjectRecord): string[] {
	const ids =
		project.trackIds && project.trackIds.length > 0
			? project.trackIds
			: project.trackId
				? [project.trackId]
				: [];
	return [...new Set(ids)];
}

function byExposureAsc(a: ExposureRow, b: ExposureRow): number {
	return (
		a.exposure - b.exposure ||
		(a.tableCode ?? "").localeCompare(b.tableCode ?? "") ||
		a.title.localeCompare(b.title) ||
		a.projectId.localeCompare(b.projectId)
	);
}

/**
 * Joins rating entries with project records, splits withdrawn projects out of
 * the coverage view, flags under-exposed active projects against the active
 * median and sorts them ascending (most under-judged first).
 */
export function computeExposureRows(
	entries: readonly RatingEntry[],
	projects: readonly ProjectRecord[],
): ExposureSummary {
	const projectById = new Map(projects.map((p) => [p.id, p]));
	const joined = entries.map((entry) => {
		const project = projectById.get(entry.projectId) ?? null;
		const status: ProjectStatus = project && isWithdrawn(project) ? "withdrawn" : "active";
		return { entry, project, status };
	});
	const activeBase = joined.filter((row) => row.status === "active");
	const medianExposure = median(activeBase.map((row) => Math.max(0, row.entry.comparisons)));
	const toRow = (row: (typeof joined)[number]): ExposureRow => {
		const exposure = Math.max(0, row.entry.comparisons);
		return {
			projectId: row.entry.projectId,
			title: row.project?.title ?? row.entry.projectId,
			tableCode: row.project?.tableCode,
			trackIds: row.project ? trackIdsFor(row.project) : [],
			status: row.status,
			exposure,
			flag: exposureFlag(exposure, medianExposure),
			wins: row.entry.wins,
			losses: row.entry.losses,
			ties: row.entry.ties,
			ratingElo: row.entry.ratingElo,
			rank: row.entry.rank,
			separationStatus: row.entry.separationStatus,
		};
	};
	return {
		active: activeBase.map(toRow).sort(byExposureAsc),
		withdrawn: joined
			.filter((row) => row.status === "withdrawn")
			.map(toRow)
			.sort(byExposureAsc),
		medianExposure,
	};
}

// ─── Formatting helpers ──────────────────────────────────────────────────

/** Duration in seconds with one decimal ("14.2s"), or "—" when unknown. */
export function formatDurationSec(ms: number | null | undefined): string {
	if (ms === null || ms === undefined || !Number.isFinite(ms)) return "—";
	return `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
}

/**
 * Turns the invite URL returned by the API into an absolute share URL.
 * Already-absolute `http(s)` URLs pass through unchanged; relative paths are
 * joined to `origin` without double slashes.
 */
export function formatInviteShareUrl(returnedUrl: string, origin: string): string {
	const url = typeof returnedUrl === "string" ? returnedUrl.trim() : "";
	if (/^https?:\/\//i.test(url)) return url;
	const base = (typeof origin === "string" ? origin.trim() : "").replace(/\/+$/, "");
	const rel = url.replace(/^\/+/, "");
	if (!rel) return base || "/";
	return base ? `${base}/${rel}` : `/${rel}`;
}

function sanitizePart(value: string): string {
	return value
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[^a-z0-9._-]+/g, "-")
		.replace(/-+/g, "-")
		.replace(/^[-.]+|[-.]+$/g, "");
}

/**
 * Safe `download` attribute value, e.g. `shipjam-northstar-2026-rankings.csv`.
 * Strips path separators and unsafe characters; a suffix without an extension
 * defaults to `.csv`.
 */
export function safeDownloadFilename(slug: string, suffix: string): string {
	const safeSlug =
		sanitizePart(slug)
			.replace(/\./g, "-")
			.replace(/^-+|-+$/g, "") || "event";
	let safeSuffix = sanitizePart(suffix.replace(/\.+/g, "."));
	if (!safeSuffix) safeSuffix = "export.csv";
	if (!safeSuffix.includes(".")) safeSuffix = `${safeSuffix}.csv`;
	return `shipjam-${safeSlug}-${safeSuffix}`;
}

// ─── Invite expiry presets ───────────────────────────────────────────────

export type InviteExpiryPreset = "24h" | "72h" | "7d";

export const INVITE_EXPIRY_HOURS: Record<InviteExpiryPreset, number> = {
	"24h": 24,
	"72h": 72,
	"7d": 168,
};

/** Converts an expiry preset into a future ISO timestamp for `createInvite`. */
export function expiryPresetToIso(preset: InviteExpiryPreset, nowMs: number): string {
	return new Date(nowMs + INVITE_EXPIRY_HOURS[preset] * 3_600_000).toISOString();
}

/** Splits a comma-separated tag input into trimmed, de-duplicated tags. */
export function parseTagList(input: string): string[] {
	const out: string[] = [];
	for (const part of input.split(/[,\n]/)) {
		const tag = part.trim();
		if (tag && !out.includes(tag)) out.push(tag);
	}
	return out;
}

// Audit helpers live in their own module; re-exported for a single import site.
export { formatAuditDetail } from "./organizerAuditModel";
