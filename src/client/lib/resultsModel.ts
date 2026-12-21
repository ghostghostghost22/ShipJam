/**
 * Pure results-leaderboard model: withdrawn-project partitioning, chart domain,
 * pairwise head-to-head matrix and score formatting. Zero DOM imports.
 */
import { isWithdrawn } from "../../core/matchmaking";
import type { ComparisonRecord, ProjectRecord, RatingEntry } from "../../core/types";

export interface RankedRow {
	/** Entry with `rank` recomputed among active (non-withdrawn) projects. */
	entry: RatingEntry;
	project: ProjectRecord | null;
	rank: number;
}

export interface PartitionedRankings {
	active: RankedRow[];
	withdrawn: RankedRow[];
}

function byRankThenElo(a: RatingEntry, b: RatingEntry): number {
	return a.rank - b.rank || b.ratingElo - a.ratingElo || a.projectId.localeCompare(b.projectId);
}

/**
 * Splits ranking entries into award-eligible active rows and withdrawn rows.
 * Withdrawn projects keep their data but are excluded from ranks 1..K; active
 * rows get a clean sequential `rank` without mutating the source entries.
 */
export function partitionRankings(
	entries: readonly RatingEntry[],
	projects: readonly ProjectRecord[],
): PartitionedRankings {
	const projectById = new Map(projects.map((p) => [p.id, p]));
	const activeEntries: RatingEntry[] = [];
	const withdrawnEntries: RatingEntry[] = [];
	for (const entry of entries) {
		const project = projectById.get(entry.projectId) ?? null;
		if (project && isWithdrawn(project)) withdrawnEntries.push(entry);
		else activeEntries.push(entry);
	}
	activeEntries.sort(byRankThenElo);
	withdrawnEntries.sort(
		(a, b) => b.ratingElo - a.ratingElo || a.projectId.localeCompare(b.projectId),
	);
	return {
		active: activeEntries.map((entry, i) => ({
			entry: { ...entry, rank: i + 1 },
			project: projectById.get(entry.projectId) ?? null,
			rank: i + 1,
		})),
		withdrawn: withdrawnEntries.map((entry) => ({
			entry,
			project: projectById.get(entry.projectId) ?? null,
			rank: entry.rank,
		})),
	};
}

export interface ChartDomain {
	minElo: number;
	maxElo: number;
}

const DEFAULT_SPAN = 400;
const MIN_SPAN = 200;
const TICK_STEP = 50;

/** Padded Elo axis domain rounded outward to multiples of 50 (at least 200 wide). */
export function computeChartDomain(entries: readonly RatingEntry[]): ChartDomain {
	const values: number[] = [];
	for (const e of entries) {
		if (Number.isFinite(e.ratingElo)) values.push(e.ratingElo);
		if (Number.isFinite(e.ciLowElo)) values.push(e.ciLowElo);
		if (Number.isFinite(e.ciHighElo)) values.push(e.ciHighElo);
	}
	if (values.length === 0) {
		return { minElo: 1500 - DEFAULT_SPAN / 2, maxElo: 1500 + DEFAULT_SPAN / 2 };
	}
	let minElo = Math.floor((Math.min(...values) - 25) / TICK_STEP) * TICK_STEP;
	let maxElo = Math.ceil((Math.max(...values) + 25) / TICK_STEP) * TICK_STEP;
	if (maxElo - minElo < MIN_SPAN) {
		const mid = (minElo + maxElo) / 2;
		minElo = Math.floor((mid - MIN_SPAN / 2) / TICK_STEP) * TICK_STEP;
		maxElo = minElo + MIN_SPAN;
	}
	return { minElo, maxElo };
}

/**
 * Evenly spaced Elo tick values covering the domain. With `alignToStep` the
 * ticks land on multiples of `step` (e.g. 1200, 1400, 1600 …) instead of
 * starting at the raw domain minimum.
 */
export function chartTicks(domain: ChartDomain, step = 100, alignToStep = false): number[] {
	if (domain.maxElo <= domain.minElo) return [domain.minElo];
	if (alignToStep) {
		const ticks: number[] = [];
		let v = Math.ceil(domain.minElo / step) * step;
		if (v === domain.minElo && v !== 0) v = domain.minElo;
		for (; v <= domain.maxElo; v += step) ticks.push(v);
		return ticks.length > 0 ? ticks : [domain.minElo, domain.maxElo];
	}
	const ticks: number[] = [];
	for (let v = domain.minElo; v <= domain.maxElo; v += step) ticks.push(v);
	if (ticks[ticks.length - 1] !== domain.maxElo) ticks.push(domain.maxElo);
	return ticks;
}

export interface HeadToHeadCell {
	wins: number;
	losses: number;
	ties: number;
	total: number;
	/** Wins / total for the row project against the column project (0 when no games). */
	winRate: number;
}

/**
 * Pairwise record matrix for every ordered pair (rowId, colId). Superseded,
 * skip and COI comparisons are ignored. `matrix[row].get(col)` is the row
 * project's record versus the column project.
 */
export function buildHeadToHeadMatrix(
	projectIds: readonly string[],
	comparisons: readonly ComparisonRecord[],
): Map<string, Map<string, HeadToHeadCell>> {
	const ids = new Set(projectIds);
	const tally = new Map<string, { wins: number; losses: number; ties: number }>();
	const key = (a: string, b: string) => `${a}\u0000${b}`;
	const bump = (a: string, b: string, field: "wins" | "losses" | "ties") => {
		const k = key(a, b);
		const cur = tally.get(k) ?? { wins: 0, losses: 0, ties: 0 };
		cur[field] += 1;
		tally.set(k, cur);
	};
	for (const c of comparisons) {
		if (c.supersededBy != null) continue;
		if (c.decision === "skip" || c.decision === "coi") continue;
		if (!ids.has(c.projectAId) || !ids.has(c.projectBId) || c.projectAId === c.projectBId) continue;
		if (c.decision === "win_a") {
			bump(c.projectAId, c.projectBId, "wins");
			bump(c.projectBId, c.projectAId, "losses");
		} else if (c.decision === "win_b") {
			bump(c.projectBId, c.projectAId, "wins");
			bump(c.projectAId, c.projectBId, "losses");
		} else if (c.decision === "tie") {
			bump(c.projectAId, c.projectBId, "ties");
			bump(c.projectBId, c.projectAId, "ties");
		}
	}
	const matrix = new Map<string, Map<string, HeadToHeadCell>>();
	for (const rowId of projectIds) {
		const row = new Map<string, HeadToHeadCell>();
		for (const colId of projectIds) {
			const raw = tally.get(key(rowId, colId)) ?? { wins: 0, losses: 0, ties: 0 };
			const total = raw.wins + raw.losses + raw.ties;
			row.set(colId, {
				wins: raw.wins,
				losses: raw.losses,
				ties: raw.ties,
				total,
				winRate: total > 0 ? raw.wins / total : 0,
			});
		}
		matrix.set(rowId, row);
	}
	return matrix;
}

/** "94%" for a 0..1 probability, or "—" when null/not finite. */
export function formatProbPct(p: number | null): string {
	if (p === null || !Number.isFinite(p)) return "—";
	const clamped = Math.min(1, Math.max(0, p));
	return `${Math.round(clamped * 100)}%`;
}

/** Rounded Elo string ("1642"). */
export function formatElo(elo: number): string {
	return Number.isFinite(elo) ? String(Math.round(elo)) : "—";
}
