/**
 * Pure Print Center model: printable table-tent ordering (natural table-code
 * sort, withdrawn excluded by default), award-certificate entries (withdrawn
 * projects can never win an award) and safe absolute project URLs for QR codes.
 */
import { isWithdrawn } from "../../core/matchmaking";
import type { ProjectRecord, RatingEntry } from "../../core/types";
import { partitionRankings } from "./resultsModel";
import { projectPath } from "./router";

/** Human/natural string compare ("A2" before "A10", case-insensitive). */
export function naturalCompare(a: string, b: string): number {
	return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

function trackIdsOf(project: ProjectRecord): string[] {
	const ids =
		project.trackIds && project.trackIds.length > 0
			? project.trackIds
			: project.trackId
				? [project.trackId]
				: [];
	return [...new Set(ids)];
}

/** Natural sort by table code (tables without a code go last), then title. */
export function comparePrintableProjects(a: ProjectRecord, b: ProjectRecord): number {
	const ta = (a.tableCode ?? "").trim();
	const tb = (b.tableCode ?? "").trim();
	if (ta && tb) {
		const byTable = naturalCompare(ta, tb);
		if (byTable !== 0) return byTable;
	} else if (ta) {
		return -1;
	} else if (tb) {
		return 1;
	}
	const byTitle = naturalCompare(a.title ?? "", b.title ?? "");
	if (byTitle !== 0) return byTitle;
	return a.id.localeCompare(b.id);
}

/**
 * Projects that get a QR table tent. Withdrawn projects are excluded unless
 * `includeWithdrawn` is true; `trackId` null/empty means every track.
 */
export function filterPrintableProjects(
	projects: readonly ProjectRecord[],
	trackId: string | null | undefined,
	includeWithdrawn = false,
): ProjectRecord[] {
	const wanted = trackId?.trim() ? trackId : null;
	return projects
		.filter((p) => {
			if (!includeWithdrawn && isWithdrawn(p)) return false;
			if (wanted && !trackIdsOf(p).includes(wanted)) return false;
			return true;
		})
		.sort(comparePrintableProjects);
}

export interface CertificateEntry {
	/** Sequential active rank (1-based) — withdrawn projects are skipped. */
	rank: number;
	projectId: string;
	title: string;
	teamName: string;
	tableCode?: string;
	elo: number;
	trackLabel: string;
}

/**
 * Builds award certificate rows using `partitionRankings`, so withdrawn
 * projects can never win: if the #1 project withdrew, the next active project
 * becomes rank 1. Returns ranks 1..topN (clamped to the active list length).
 */
export function buildCertificateEntries(
	entries: readonly RatingEntry[],
	projects: readonly ProjectRecord[],
	trackLabel: string,
	topN = 3,
): CertificateEntry[] {
	const { active } = partitionRankings(entries, projects);
	const limit = Number.isFinite(topN) ? Math.max(0, Math.min(active.length, Math.floor(topN))) : 0;
	return active.slice(0, limit).map((row, index) => {
		const project = row.project;
		return {
			rank: index + 1,
			projectId: row.entry.projectId,
			title: project?.title?.trim() || row.entry.projectId,
			teamName: project?.teamName?.trim() || "Unaffiliated team",
			tableCode: project?.tableCode?.trim() || undefined,
			elo: row.entry.ratingElo,
			trackLabel,
		};
	});
}

/** Ribbon text for a certificate row ("1st Place" for the winner, else "Finalist"). */
export function certificateAwardLabel(rank: number): string {
	return rank === 1 ? "1st Place" : "Finalist";
}

const SAFE_ORIGIN_RE = /^https?:\/\/[^\s]+$/i;

/**
 * Absolute URL a table-tent QR code points at. Only http(s) origins are
 * honoured; anything else (empty, `javascript:`, junk) falls back to the
 * same-origin relative path so the QR value is never an unsafe scheme.
 */
export function absoluteProjectUrl(origin: string, slug: string, projectId: string): string {
	const path = projectPath(slug, projectId);
	const trimmed = (origin ?? "").trim();
	if (!trimmed || !SAFE_ORIGIN_RE.test(trimmed)) return path;
	return `${trimmed.replace(/\/+$/, "")}${path}`;
}

/** Compact URL printed under the QR code (scheme stripped, trailing slash removed). */
export function displayUrl(url: string): string {
	return (url ?? "").replace(/^https?:\/\//i, "").replace(/\/+$/, "");
}
