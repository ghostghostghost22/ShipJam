/**
 * Pure audience-ballot model: pick toggling with max-pick limit, eligible
 * project filtering (withdrawn projects excluded) and share math. Zero DOM.
 */
import { isWithdrawn } from "../../core/matchmaking";
import type { ProjectRecord } from "../../core/types";
import { matchesQuery, searchTerms, trackIdsOf } from "./galleryModel";

export interface TogglePickResult {
	next: string[];
	/** True when adding would exceed `maxPicks` — selection is left unchanged. */
	limitHit: boolean;
}

/** Adds/removes a project from a ballot pick list without ever exceeding `maxPicks`. */
export function toggleBallotPick(
	current: readonly string[],
	projectId: string,
	maxPicks: number,
): TogglePickResult {
	const limit = Number.isFinite(maxPicks) ? Math.max(0, Math.floor(maxPicks)) : 0;
	if (current.includes(projectId)) {
		return { next: current.filter((id) => id !== projectId), limitHit: false };
	}
	if (current.length >= limit) {
		return { next: [...current], limitHit: true };
	}
	return { next: [...current, projectId], limitHit: false };
}

export interface BallotFilterOptions {
	query: string;
	/** Track id to filter by, or "" / "all" for every track. */
	trackId: string;
}

/** Active projects matching a search query and optional track id. */
export function filterEligibleBallotProjects(
	projects: readonly ProjectRecord[],
	opts: BallotFilterOptions,
): ProjectRecord[] {
	const terms = searchTerms(opts.query);
	const track = opts.trackId && opts.trackId !== "all" ? opts.trackId : null;
	return projects.filter((p) => {
		if (isWithdrawn(p)) return false;
		if (track && !trackIdsOf(p).includes(track)) return false;
		return matchesQuery(p, terms);
	});
}

/** Whole-number share of ballots (0 when there are no ballots yet). */
export function computeBallotPct(votes: number, totalVotes: number): number {
	if (!Number.isFinite(votes) || !Number.isFinite(totalVotes) || totalVotes <= 0) return 0;
	return Math.min(100, Math.max(0, Math.round((votes / totalVotes) * 100)));
}

export type BallotErrorKind =
	"recorded" | "rate_limited" | "disabled" | "closed" | "validation" | "unknown";

/**
 * Maps a ballot failure to a UI category. Note both "already voted" and
 * "voting not open in this phase" are HTTP 409 — the `code` tells them apart
 * (`phase_locked` vs `conflict`).
 */
export function classifyBallotError(status: number, code: string): BallotErrorKind {
	if (status === 409) return code === "phase_locked" ? "closed" : "recorded";
	if (status === 429) return "rate_limited";
	if (status === 403) return "disabled";
	if (status === 400) return "validation";
	return "unknown";
}
