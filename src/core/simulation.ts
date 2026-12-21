import { computeBradleyTerryRatings, pairwiseWinProbability } from "./bradleyTerry";
import { selectNextPair } from "./matchmaking";
import { createPrng } from "./prng";
import { simulationConfigSchema } from "./schemas";
import type {
	ComparisonRecord,
	JudgeRecord,
	ProjectRecord,
	SimulationCheckpoint,
	SimulationConfig,
	SimulationPreset,
	SimulationResult,
} from "./types";

export const SIMULATION_PRESETS: Record<string, SimulationPreset> = {
	balancedExpo: {
		name: "balancedExpo",
		numProjects: 20,
		numJudges: 8,
		trials: 3,
		pairsPerJudge: 25,
		noiseStdDev: 0.5,
		judgeBiasStdDev: 0.4,
		randomVoteRate: 0.05,
		coiDensity: 0.1,
	},
	harshJudges: {
		name: "harshJudges",
		numProjects: 20,
		numJudges: 8,
		trials: 3,
		pairsPerJudge: 25,
		noiseStdDev: 0.6,
		judgeBiasStdDev: 1.5,
		randomVoteRate: 0.05,
		coiDensity: 0.1,
	},
	noisySparse: {
		name: "noisySparse",
		numProjects: 24,
		numJudges: 6,
		trials: 3,
		pairsPerJudge: 12,
		noiseStdDev: 1.0,
		judgeBiasStdDev: 0.6,
		randomVoteRate: 0.2,
		coiDensity: 0.25,
	},
};

function ranksFromScores(scores: number[]): number[] {
	const order = scores
		.map((_, i) => i)
		.sort((a, b) => {
			const d = (scores[b] as number) - (scores[a] as number);
			return d !== 0 ? d : a - b;
		});
	const ranks = new Array<number>(scores.length).fill(0);
	order.forEach((idx, pos) => {
		ranks[idx] = pos + 1;
	});
	return ranks;
}

function pearson(x: number[], y: number[]): number {
	const n = x.length;
	if (n === 0) return 0;
	const mx = x.reduce((s, v) => s + v, 0) / n;
	const my = y.reduce((s, v) => s + v, 0) / n;
	let num = 0;
	let dx = 0;
	let dy = 0;
	for (let i = 0; i < n; i++) {
		const a = (x[i] as number) - mx;
		const b = (y[i] as number) - my;
		num += a * b;
		dx += a * a;
		dy += b * b;
	}
	const den = Math.sqrt(dx * dy);
	return den === 0 ? 0 : num / den;
}

function spearman(trueQ: number[], estScores: number[]): number {
	return pearson(ranksFromScores(trueQ), ranksFromScores(estScores));
}

function topKSet(scores: number[], k: number): Set<number> {
	const order = scores
		.map((_, i) => i)
		.sort((a, b) => (scores[b] as number) - (scores[a] as number) || a - b);
	return new Set(order.slice(0, k));
}

function top3Hit(trueQ: number[], est: number[]): number {
	const t = topKSet(trueQ, 3);
	const e = topKSet(est, 3);
	let hit = 0;
	for (const v of e) if (t.has(v)) hit += 1;
	return hit / 3;
}

function ndcg5(trueQ: number[], est: number[]): number {
	const min = Math.min(...trueQ);
	const rel = trueQ.map((v) => v - min);
	const orderEst = est
		.map((_, i) => i)
		.sort((a, b) => (est[b] as number) - (est[a] as number) || a - b);
	const ideal = [...rel].sort((a, b) => b - a);
	const dcg = (ord: number[]) =>
		ord.slice(0, 5).reduce((s, idx, pos) => s + (rel[idx] as number) / Math.log2(pos + 2), 0);
	const idcg = ideal.slice(0, 5).reduce((s, v, pos) => s + v / Math.log2(pos + 2), 0);
	return idcg === 0 ? 0 : dcg(orderEst) / idcg;
}

export function runSimulation(input: SimulationConfig): SimulationResult {
	const parsed = simulationConfigSchema.parse(input);
	const config: Required<SimulationConfig> = {
		noiseStdDev: 0.5,
		judgeBiasStdDev: 0.5,
		randomVoteRate: 0.05,
		coiDensity: 0.1,
		...parsed,
	};
	const checkpointCount = 10;
	const plannedAttempts = config.numJudges * config.pairsPerJudge;
	const checkpointThresholds = Array.from({ length: checkpointCount }, (_, i) =>
		Math.ceil(((i + 1) / checkpointCount) * plannedAttempts),
	);

	const agg: SimulationCheckpoint[] = checkpointThresholds.map((_, i) => ({
		fraction: (i + 1) / checkpointCount,
		spearmanBt: 0,
		spearmanStar: 0,
		top3Bt: 0,
		top3Star: 0,
		ndcg5Bt: 0,
		ndcg5Star: 0,
	}));

	let snapshot: SimulationResult["snapshot"] = [];
	let totalTraversalComparisons = 0;
	let totalStarVisits = 0;

	for (let trial = 0; trial < config.trials; trial++) {
		const rng = createPrng(config.seed + trial * 1000003);
		const trueQuality = Array.from({ length: config.numProjects }, () => rng.nextGaussian());

		const projects: ProjectRecord[] = trueQuality.map((_, i) => ({
			id: `p${i}`,
			eventId: "sim",
			title: `Project ${i}`,
			coiTags: [`cluster-${i % 5}`],
			status: "active",
		}));

		const judges: JudgeRecord[] = [];
		const judgeBias: number[] = [];
		// Each judge is assigned a primary subset of projects (their "track slice").
		// Pairwise compares only within a judge's slice; star mode rates the same slice.
		// This is realistic (no judge sees everything) and is where raw star averages break
		// under harsh/generous heterogeneity: a project seen only by harsh judges looks
		// terrible in raw averages, but BT compares only within-judge outcomes, so
		// judge-level generosity cancels out of pairwise preferences.
		const judgeProjectSets: Array<Set<number>> = [];
		for (let j = 0; j < config.numJudges; j++) {
			judgeBias.push(rng.nextGaussian() * config.judgeBiasStdDev);
			const coiTags: string[] = [];
			for (let c = 0; c < 5; c++) if (rng.next() < config.coiDensity) coiTags.push(`cluster-${c}`);
			judges.push({
				id: `j${j}`,
				eventId: "sim",
				name: `Judge ${j}`,
				coiTags,
				maxPairs: config.pairsPerJudge,
			});
			const set = new Set<number>();
			for (let i = j; i < config.numProjects; i += config.numJudges) set.add(i);
			for (let k = 0; k < 3; k++) set.add(rng.randInt(config.numProjects));
			judgeProjectSets.push(set);
		}

		// Fair-budget accounting (exact):
		// - Pairwise mode spends `pairsPerJudge` votes per judge; each vote shows 2 projects.
		// - Star mode receives the SAME project-visits: for every pairwise vote actually cast,
		//   the same judge rates BOTH shown projects (2 star visits per pairwise vote).
		// Hence totalStarVisits === 2 * totalTraversalComparisons by construction.
		const comparisons: ComparisonRecord[] = [];
		const starSum = new Array<number>(config.numProjects).fill(0);
		const starCount = new Array<number>(config.numProjects).fill(0);
		let attempts = 0;
		let cpIdx = 0;

		const starScores = () =>
			trueQuality.map((_, i) =>
				(starCount[i] as number) > 0 ? (starSum[i] as number) / (starCount[i] as number) : -Infinity,
			);
		const recordCheckpoint = () => {
			const bt = computeBradleyTerryRatings({ projects, comparisons });
			const thetaByIdx = projects.map((p) => bt.entries.find((e) => e.projectId === p.id)?.theta ?? 0);
			const ss = starScores();
			const a = agg[cpIdx] as SimulationCheckpoint;
			a.spearmanBt += spearman(trueQuality, thetaByIdx) / config.trials;
			a.spearmanStar +=
				spearman(
					trueQuality,
					ss.map((v) => (Number.isFinite(v) ? v : -1e9)),
				) / config.trials;
			a.top3Bt += top3Hit(trueQuality, thetaByIdx) / config.trials;
			a.top3Star +=
				top3Hit(
					trueQuality,
					ss.map((v) => (Number.isFinite(v) ? v : -1e9)),
				) / config.trials;
			a.ndcg5Bt += ndcg5(trueQuality, thetaByIdx) / config.trials;
			a.ndcg5Star +=
				ndcg5(
					trueQuality,
					ss.map((v) => (Number.isFinite(v) ? v : -1e9)),
				) / config.trials;
			cpIdx += 1;
		};

		for (let j = 0; j < judges.length; j++) {
			const judge = judges[j] as JudgeRecord;
			const bias = judgeBias[j] as number;
			const myProjects = projects.filter((_, i) => (judgeProjectSets[j] as Set<number>).has(i));
			for (let k = 0; k < config.pairsPerJudge; k++) {
				attempts += 1;
				const ratings = computeBradleyTerryRatings({ projects, comparisons });
				const sel = selectNextPair({
					projects: myProjects,
					judge,
					comparisons,
					ratings,
					seed: config.seed + trial * 7919 + attempts * 31,
				});
				if (sel.pair) {
					const aId = sel.pair.projectAId;
					const bId = sel.pair.projectBId;
					const ia = Number(aId.slice(1));
					const ib = Number(bId.slice(1));
					const qa = trueQuality[ia] as number;
					const qb = trueQuality[ib] as number;
					let decision: ComparisonRecord["decision"];
					if (rng.next() < config.randomVoteRate) {
						const r = rng.next();
						decision = r < 1 / 3 ? "win_a" : r < 2 / 3 ? "win_b" : "tie";
					} else if (rng.next() < 0.08) {
						decision = "tie";
					} else {
						const pA = pairwiseWinProbability(
							qa / (0.5 + config.noiseStdDev),
							qb / (0.5 + config.noiseStdDev),
						);
						decision = rng.next() < pA ? "win_a" : "win_b";
					}
					comparisons.push({
						id: `c${comparisons.length}`,
						eventId: "sim",
						judgeId: judge.id,
						projectAId: aId,
						projectBId: bId,
						decision,
					});
					totalTraversalComparisons += 1;
					// Star visits: same judge scores both projects shown.
					for (const idx of [ia, ib]) {
						const q = trueQuality[idx] as number;
						const raw = 3 + 0.9 * q + bias + rng.nextGaussian() * Math.max(config.noiseStdDev, 0.1);
						const star = Math.min(5, Math.max(1, Math.round(raw)));
						starSum[idx] = (starSum[idx] as number) + star;
						starCount[idx] = (starCount[idx] as number) + 1;
						totalStarVisits += 1;
					}
				}
				while (cpIdx < checkpointCount && attempts >= (checkpointThresholds[cpIdx] as number)) {
					recordCheckpoint();
				}
			}
		}
		while (cpIdx < checkpointCount) recordCheckpoint();

		if (trial === config.trials - 1) {
			const bt = computeBradleyTerryRatings({ projects, comparisons });
			const thetaByIdx = projects.map((p) => bt.entries.find((e) => e.projectId === p.id)?.theta ?? 0);
			const ss = starScores();
			const trueRanks = ranksFromScores(trueQuality);
			const btRanks = ranksFromScores(thetaByIdx);
			const starRanks = ranksFromScores(ss.map((v) => (Number.isFinite(v) ? v : -1e9)));
			snapshot = projects.map((p, i) => ({
				projectId: p.id,
				trueQuality: trueQuality[i] as number,
				trueRank: trueRanks[i] as number,
				btRank: btRanks[i] as number,
				starRank: starRanks[i] as number,
				btRating: bt.entries.find((e) => e.projectId === p.id)?.ratingElo ?? null,
				starAverage:
					(starCount[i] as number) > 0 ? (starSum[i] as number) / (starCount[i] as number) : null,
			}));
		}
	}

	const last = agg[agg.length - 1] as SimulationCheckpoint;
	return {
		config,
		checkpoints: agg,
		btSpearman: last.spearmanBt,
		starSpearman: last.spearmanStar,
		btTop3: last.top3Bt,
		starTop3: last.top3Star,
		btNdcg5: last.ndcg5Bt,
		starNdcg5: last.ndcg5Star,
		totalTraversalComparisons,
		totalStarVisits,
		evaluationBudgetAccounting:
			"Pairwise: 1 vote per shown pair. Star: the same judge rates BOTH projects in each pairwise-shown pair (2 star visits per pairwise vote), so totalStarVisits = 2 * totalTraversalComparisons — identical project-evaluation budget.",
		snapshot,
	};
}
