import { pairwiseWinProbability } from "./bradleyTerry";
import { mulberry32 } from "./prng";
import { normalizeCoiTags } from "./schemas";
import type {
	ComparisonRecord,
	CoverageStats,
	JudgeRecord,
	PairSelectionResult,
	ProjectRecord,
	RatingsResult,
} from "./types";

export function hasCoiConflict(judge: JudgeRecord, project: ProjectRecord): boolean {
	if (judge.excludedProjectIds?.includes(project.id)) return true;
	const judgeTags = new Set(normalizeCoiTags(judge.coiTags));
	if (judgeTags.size === 0) return false;
	for (const tag of normalizeCoiTags(project.coiTags)) {
		if (judgeTags.has(tag)) return true;
	}
	return false;
}

export function isWithdrawn(p: ProjectRecord): boolean {
	return p.status === "withdrawn" || p.withdrawn === true;
}

function pairKey(a: string, b: string): string {
	return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function computeCoverageStats(
	projects: readonly ProjectRecord[],
	comparisons: readonly ComparisonRecord[],
): CoverageStats {
	const ids = projects.map((p) => p.id);
	const idSet = new Set(ids);
	const parent = new Map<string, string>(ids.map((id) => [id, id]));
	const find = (x: string): string => {
		let r = x;
		while (parent.get(r) !== r) r = parent.get(r) as string;
		let cur = x;
		while (parent.get(cur) !== r) {
			const nxt = parent.get(cur) as string;
			parent.set(cur, r);
			cur = nxt;
		}
		return r;
	};
	const union = (a: string, b: string) => {
		const ra = find(a);
		const rb = find(b);
		if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
	};
	const exposureByProject: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
	const judgedPairs = new Set<string>();
	let totalComparisons = 0;
	for (const c of comparisons) {
		if (c.supersededBy != null || !idSet.has(c.projectAId) || !idSet.has(c.projectBId)) continue;
		if (c.decision === "skip" || c.decision === "coi") continue;
		totalComparisons += 1;
		exposureByProject[c.projectAId] = (exposureByProject[c.projectAId] ?? 0) + 1;
		exposureByProject[c.projectBId] = (exposureByProject[c.projectBId] ?? 0) + 1;
		judgedPairs.add(pairKey(c.projectAId, c.projectBId));
		union(c.projectAId, c.projectBId);
	}
	const compMap = new Map<string, string[]>();
	for (const id of ids) {
		const r = find(id);
		const arr = compMap.get(r) ?? [];
		arr.push(id);
		compMap.set(r, arr);
	}
	const components = [...compMap.values()].sort((a, b) => ((a[0] ?? "") < (b[0] ?? "") ? -1 : 1));
	const exposures = ids.map((id) => exposureByProject[id] ?? 0);
	const meanExposure = ids.length ? exposures.reduce((s, v) => s + v, 0) / ids.length : 0;
	const exposureStdDev = ids.length
		? Math.sqrt(exposures.reduce((s, v) => s + (v - meanExposure) ** 2, 0) / ids.length)
		: 0;
	const sorted = [...exposures].sort((a, b) => a - b);
	const median = sorted.length
		? sorted.length % 2 === 1
			? (sorted[Math.floor(sorted.length / 2)] as number)
			: ((sorted[sorted.length / 2 - 1] as number) + (sorted[sorted.length / 2] as number)) / 2
		: 0;
	const underexposedProjectIds = ids.filter(
		(id) => (exposureByProject[id] ?? 0) === 0 || (exposureByProject[id] ?? 0) < median / 2,
	);
	const possiblePairs = (ids.length * (ids.length - 1)) / 2;
	return {
		totalProjects: ids.length,
		totalComparisons,
		distinctJudgedPairs: judgedPairs.size,
		possiblePairs,
		coverageRatio: possiblePairs > 0 ? judgedPairs.size / possiblePairs : 0,
		meanExposure,
		minExposure: exposures.length ? Math.min(...exposures) : 0,
		maxExposure: exposures.length ? Math.max(...exposures) : 0,
		exposureStdDev,
		underexposedProjectIds,
		components,
		disconnectedComponentCount: Math.max(0, components.length - 1),
		exposureByProject,
	};
}

export interface SelectNextPairInput {
	projects: readonly ProjectRecord[];
	judge: JudgeRecord;
	comparisons: readonly ComparisonRecord[];
	ratings?: RatingsResult | null;
	trackId?: string;
	seed: number;
	excludeSkipped?: boolean;
}

export function selectNextPair(input: SelectNextPairInput): PairSelectionResult {
	const {
		projects,
		judge,
		comparisons,
		ratings = null,
		trackId,
		seed,
		excludeSkipped = false,
	} = input;
	const rng = mulberry32(seed);

	// Fatigue cap: ONLY decisive non-superseded judgments (win_a | win_b | tie) consume a
	// judge's maxPairs quota. Flagging a COI or skipping a table must NOT burn a slot
	// (Phase 2 audit fix). Superseded (undone) votes likewise do not count.
	if (judge.maxPairs != null) {
		const mine = comparisons.filter(
			(c) =>
				c.judgeId === judge.id &&
				c.supersededBy == null &&
				(c.decision === "win_a" || c.decision === "win_b" || c.decision === "tie"),
		);
		if (mine.length >= judge.maxPairs) {
			return {
				pair: null,
				reason: "fatigue_cap_reached",
				eligibleProjectCount: 0,
				candidatePairCount: 0,
			};
		}
	}

	const eligible = projects.filter((p) => {
		if (isWithdrawn(p)) return false;
		if (trackId && p.trackId !== trackId) return false;
		if (hasCoiConflict(judge, p)) return false;
		return true;
	});
	if (eligible.length < 2) {
		return {
			pair: null,
			reason: "insufficient_eligible_projects",
			eligibleProjectCount: eligible.length,
			candidatePairCount: 0,
		};
	}

	const decidedByJudge = new Set<string>();
	const skippedByJudge = new Set<string>();
	const pairJudgedCount = new Map<string, number>();
	for (const c of comparisons) {
		if (c.supersededBy != null) continue;
		const key = pairKey(c.projectAId, c.projectBId);
		if (c.judgeId === judge.id) {
			if (
				c.decision === "win_a" ||
				c.decision === "win_b" ||
				c.decision === "tie" ||
				c.decision === "coi"
			)
				decidedByJudge.add(key);
			if (c.decision === "skip") skippedByJudge.add(key);
		}
		if (c.decision !== "skip" && c.decision !== "coi")
			pairJudgedCount.set(key, (pairJudgedCount.get(key) ?? 0) + 1);
	}

	const thetaById = new Map<string, number>();
	const seById = new Map<string, number>();
	const exposureById = new Map<string, number>();
	const compById = new Map<string, number>();
	if (ratings) {
		for (const e of ratings.entries) {
			thetaById.set(e.projectId, e.theta);
			seById.set(e.projectId, e.stdError);
			exposureById.set(e.projectId, e.comparisons);
			compById.set(e.projectId, e.componentId);
		}
	}
	// Fallback exposure from all comparisons if ratings absent/partial.
	if (!ratings) {
		for (const p of eligible) exposureById.set(p.id, 0);
		for (const c of comparisons) {
			if (c.supersededBy != null || c.decision === "skip" || c.decision === "coi") continue;
			exposureById.set(c.projectAId, (exposureById.get(c.projectAId) ?? 0) + 1);
			exposureById.set(c.projectBId, (exposureById.get(c.projectBId) ?? 0) + 1);
		}
	}
	const componentOf = (id: string): number => {
		if (compById.has(id)) return compById.get(id) as number;
		// Derive from union-find over all comparisons when ratings missing.
		return 0;
	};
	let derivedComp: Map<string, number> | null = null;
	if (!ratings) {
		const allIds = projects.map((p) => p.id);
		const stats = computeCoverageStats(projects, comparisons);
		derivedComp = new Map();
		stats.components.forEach((comp, ci) => {
			for (const id of comp) derivedComp?.set(id, ci);
		});
		void allIds;
	}
	const compOf = (id: string) => (derivedComp ? (derivedComp.get(id) ?? 0) : componentOf(id));

	type Cand = { a: ProjectRecord; b: ProjectRecord; score: number; bridges: boolean };
	const fresh: Cand[] = [];
	const skippedOnly: Cand[] = [];
	for (let i = 0; i < eligible.length; i++) {
		for (let j = i + 1; j < eligible.length; j++) {
			const a = eligible[i] as ProjectRecord;
			const b = eligible[j] as ProjectRecord;
			const key = pairKey(a.id, b.id);
			if (decidedByJudge.has(key)) continue;
			const ta = thetaById.get(a.id) ?? 0;
			const tb = thetaById.get(b.id) ?? 0;
			const p = pairwiseWinProbability(ta, tb);
			const info = p * (1 - p);
			const ea = exposureById.get(a.id) ?? 0;
			const eb = exposureById.get(b.id) ?? 0;
			const bridges = compOf(a.id) !== compOf(b.id);
			const judgedByOthers = pairJudgedCount.get(key) ?? 0;
			let score = 0;
			if (bridges) score += 1000;
			score += 10 * info;
			score += 0.5 * ((seById.get(a.id) ?? 0) + (seById.get(b.id) ?? 0));
			// Exposure balance dominates ordinary scoring (but not bridging).
			score += 100 / (1 + Math.min(ea, eb)) + 10 / (1 + ea + eb);
			score -= 2 * judgedByOthers;
			const cand: Cand = { a, b, score, bridges };
			if (skippedByJudge.has(key)) skippedOnly.push(cand);
			else fresh.push(cand);
		}
	}

	const pool = fresh.length > 0 ? fresh : excludeSkipped ? [] : skippedOnly;
	if (pool.length === 0) {
		return {
			pair: null,
			reason: "all_pairs_judged",
			eligibleProjectCount: eligible.length,
			candidatePairCount: 0,
		};
	}

	pool.sort((x, y) => {
		if (y.score !== x.score) return y.score - x.score;
		const kx = pairKey(x.a.id, x.b.id);
		const ky = pairKey(y.a.id, y.b.id);
		return kx < ky ? -1 : kx > ky ? 1 : 0;
	});
	const topScore = (pool[0] as Cand).score;
	const tied = pool.filter((c) => Math.abs(c.score - topScore) < 1e-12);
	const chosen = tied.length > 1 ? (tied[randIntFrom(rng, tied.length)] as Cand) : (pool[0] as Cand);

	// Deterministic 50/50 left/right assignment from seed.
	const flip = rng() < 0.5;
	const [first, second] = flip ? [chosen.b, chosen.a] : [chosen.a, chosen.b];
	return {
		pair: {
			projectAId: first.id,
			projectBId: second.id,
			projectA: first,
			projectB: second,
			score: chosen.score,
			bridgesComponents: chosen.bridges,
		},
		reason: "ok",
		eligibleProjectCount: eligible.length,
		candidatePairCount: pool.length,
	};
}

function randIntFrom(rng: () => number, maxExclusive: number): number {
	return Math.floor(rng() * maxExclusive);
}
