import { pairwiseWinProbability } from "./bradleyTerry";
import { computeCoverageStats } from "./matchmaking";
import type {
	ComparisonRecord,
	CycleReport,
	DiagnosticsReport,
	JudgeDiagnosticMetrics,
	JudgeRecord,
	ProjectRecord,
	RatingsResult,
	Severity,
} from "./types";

export interface AnalyzeJudgingInput {
	projects: readonly ProjectRecord[];
	judges: readonly JudgeRecord[];
	comparisons: readonly ComparisonRecord[];
	ratings: RatingsResult;
	fastVoteThresholdMs?: number;
	positionBiasMinVotes?: number;
	positionBiasThreshold?: number;
	maxCycleSamples?: number;
}

function median(values: number[]): number | null {
	if (values.length === 0) return null;
	const s = [...values].sort((a, b) => a - b);
	const m = Math.floor(s.length / 2);
	return s.length % 2 === 1 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

function winnerOf(c: ComparisonRecord): string | null {
	if (c.decision === "win_a") return c.projectAId;
	if (c.decision === "win_b") return c.projectBId;
	return null;
}

/** Detect directed 3-cycles A>B>C>A in a set of decisive edges. Returns all cycles (sorted triples). */
export function findThreeCycles(edges: Array<{ winner: string; loser: string }>): string[][] {
	const beats = new Map<string, Set<string>>();
	for (const e of edges) {
		const s = beats.get(e.winner) ?? new Set<string>();
		s.add(e.loser);
		beats.set(e.winner, s);
	}
	const nodes = [...beats.keys()].sort();
	const cycles: string[][] = [];
	for (const a of nodes) {
		for (const b of [...(beats.get(a) ?? [])].sort()) {
			if (b === a) continue;
			for (const c of [...(beats.get(b) ?? [])].sort()) {
				if (c === a || c === b) continue;
				if (beats.get(c)?.has(a)) {
					// Canonical rotation: start at lexicographically smallest node.
					const triple = [a, b, c];
					const minIdx = triple.indexOf([...triple].sort()[0] as string);
					const canon = [...triple.slice(minIdx), ...triple.slice(0, minIdx)];
					const key = canon.join(">");
					if (!cycles.some((x) => x.join(">") === key)) cycles.push(canon);
				}
			}
		}
	}
	cycles.sort((x, y) => x.join(">").localeCompare(y.join(">")));
	return cycles;
}

function cycleReport(all: string[][], cap: number): CycleReport {
	return { totalCount: all.length, samples: all.slice(0, Math.max(0, cap)) };
}

export function analyzeJudging(input: AnalyzeJudgingInput): DiagnosticsReport {
	const fastVoteThresholdMs = input.fastVoteThresholdMs ?? 10_000;
	const positionBiasMinVotes = input.positionBiasMinVotes ?? 6;
	const positionBiasThreshold = input.positionBiasThreshold ?? 0.75;
	const maxCycleSamples = input.maxCycleSamples ?? 25;

	const active = input.comparisons.filter((c) => c.supersededBy == null);
	const decisive = active.filter(
		(c) => c.decision === "win_a" || c.decision === "win_b" || c.decision === "tie",
	);
	const thetaById = new Map(input.ratings.entries.map((e) => [e.projectId, e.theta] as const));

	// Fast votes
	const fast = decisive.filter((c) => c.durationMs != null && c.durationMs < fastVoteThresholdMs);
	const fastByJudge: Record<string, number> = {};
	for (const c of fast) fastByJudge[c.judgeId] = (fastByJudge[c.judgeId] ?? 0) + 1;

	// Cycles: per-judge and global majority-edge graph
	const judgeIds = input.judges.map((j) => j.id);
	const byJudgeCycles: Record<string, CycleReport> = {};
	for (const jid of judgeIds) {
		const edges = decisive
			.filter((c) => c.judgeId === jid && winnerOf(c))
			.map((c) => ({
				winner: winnerOf(c) as string,
				loser: winnerOf(c) === c.projectAId ? c.projectBId : c.projectAId,
			}));
		byJudgeCycles[jid] = cycleReport(findThreeCycles(edges), maxCycleSamples);
	}
	const allJudgeCycles = Object.values(byJudgeCycles).reduce<CycleReport>(
		(acc, r) => ({
			totalCount: acc.totalCount + r.totalCount,
			samples: [...acc.samples, ...r.samples],
		}),
		{ totalCount: 0, samples: [] },
	);
	// Global majority edges
	const pairWins = new Map<string, { a: string; b: string; aWins: number; bWins: number }>();
	for (const c of decisive) {
		const w = winnerOf(c);
		if (!w) continue;
		const [x, y] =
			c.projectAId < c.projectBId ? [c.projectAId, c.projectBId] : [c.projectBId, c.projectAId];
		const key = `${x}|${y}`;
		const rec = pairWins.get(key) ?? { a: x, b: y, aWins: 0, bWins: 0 };
		if (w === rec.a) rec.aWins += 1;
		else rec.bWins += 1;
		pairWins.set(key, rec);
	}
	const globalEdges = [...pairWins.values()]
		.filter((r) => r.aWins !== r.bWins)
		.map((r) => (r.aWins > r.bWins ? { winner: r.a, loser: r.b } : { winner: r.b, loser: r.a }));
	const globalCycles = cycleReport(findThreeCycles(globalEdges), maxCycleSamples);

	// Per-judge metrics
	const judgeMetrics: JudgeDiagnosticMetrics[] = [];
	const positionBiasAlerts: string[] = [];
	for (const judge of input.judges) {
		const mine = active.filter((c) => c.judgeId === judge.id);
		const myDecisive = decisive.filter((c) => c.judgeId === judge.id);
		const durations = myDecisive.map((c) => c.durationMs).filter((d): d is number => d != null);
		const decisiveAB = myDecisive.filter((c) => c.decision === "win_a" || c.decision === "win_b");
		const aPicks = decisiveAB.filter((c) => c.decision === "win_a").length;
		const leftPickRate = decisiveAB.length ? aPicks / decisiveAB.length : null;
		const positionBiasAlert =
			decisiveAB.length >= positionBiasMinVotes &&
			leftPickRate != null &&
			(leftPickRate >= positionBiasThreshold || leftPickRate <= 1 - positionBiasThreshold);
		if (positionBiasAlert) positionBiasAlerts.push(judge.id);

		// Consensus agreement: among decisive votes where |theta gap| > epsilon, did judge pick higher-rated?
		let agree = 0;
		let agreeTotal = 0;
		let logLossSum = 0;
		let logLossN = 0;
		for (const c of myDecisive) {
			const ta = thetaById.get(c.projectAId);
			const tb = thetaById.get(c.projectBId);
			if (ta === undefined || tb === undefined) continue;
			const pA = pairwiseWinProbability(ta, tb);
			const eps = 1e-9;
			if (Math.abs(ta - tb) > eps) {
				agreeTotal += 1;
				const higher = ta > tb ? c.projectAId : c.projectBId;
				const picked = c.decision === "tie" ? null : winnerOf(c);
				if (picked === higher) agree += 1;
				else if (picked != null) {
					// disagreement counted implicitly
				}
			}
			if (c.decision === "win_a" || c.decision === "win_b") {
				const pPick = c.decision === "win_a" ? pA : 1 - pA;
				logLossSum += -Math.log(Math.max(pPick, 1e-12));
				logLossN += 1;
			} else {
				// tie: log loss vs 0.5 baseline for both is not meaningful; skip
			}
		}
		judgeMetrics.push({
			judgeId: judge.id,
			totalVotes: myDecisive.length,
			skips: mine.filter((c) => c.decision === "skip").length,
			coiFlags: mine.filter((c) => c.decision === "coi").length,
			fastVotes: fastByJudge[judge.id] ?? 0,
			medianDurationMs: median(durations),
			leftPickRate,
			consensusAgreementRate: agreeTotal ? agree / agreeTotal : null,
			meanLogLoss: logLossN ? logLossSum / logLossN : null,
			positionBiasAlert,
		});
	}

	// Exposure skew
	const stats = computeCoverageStats(input.projects, input.comparisons);
	const exposuresSorted = Object.values(stats.exposureByProject).sort((a, b) => a - b);
	const med = median(exposuresSorted) ?? 0;
	const underexposed = input.projects
		.map((p) => ({ projectId: p.id, exposure: stats.exposureByProject[p.id] ?? 0 }))
		.filter((x) => x.exposure === 0 || (med > 0 && x.exposure < med / 2))
		.map((x) => ({
			projectId: x.projectId,
			exposure: x.exposure,
			severity: (x.exposure === 0 ? "alert" : "warn") as Severity,
		}))
		.sort((a, b) => a.exposure - b.exposure || (a.projectId < b.projectId ? -1 : 1));
	const exposureSeverity: Severity = underexposed.some((u) => u.severity === "alert")
		? "alert"
		: underexposed.length > 0
			? "warn"
			: "info";

	return {
		fastVotes: {
			total: fast.length,
			byJudge: fastByJudge,
			comparisonIds: fast.map((c) => c.id),
		},
		judgeCycles: {
			totalCount: allJudgeCycles.totalCount,
			samples: [...allJudgeCycles.samples].slice(0, maxCycleSamples),
			byJudge: byJudgeCycles,
		},
		globalCycles,
		judgeMetrics,
		exposureSkew: { medianExposure: med, underexposed, severity: exposureSeverity },
		coiFlags: active.filter((c) => c.decision === "coi").length,
		disconnectedComponents: stats.components,
		positionBiasAlerts,
	};
}
