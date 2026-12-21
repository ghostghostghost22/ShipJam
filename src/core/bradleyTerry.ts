import type {
	ComparisonRecord,
	ProjectRecord,
	RatingEntry,
	RatingsResult,
	SeparationStatus,
} from "./types";

export const ELO_SCALE = 400 / Math.LN10;
export const LOCKED_THRESHOLD = 0.85;
export const COVARIANCE_MAX_N = 120;

export function pairwiseWinProbability(thetaA: number, thetaB: number): number {
	const d = thetaA - thetaB;
	if (d >= 0) {
		const e = Math.exp(-d);
		return 1 / (1 + e);
	}
	const e = Math.exp(d);
	return e / (1 + e);
}

function isActive(c: ComparisonRecord): boolean {
	return c.supersededBy == null && c.decision !== "skip" && c.decision !== "coi";
}

interface PairAgg {
	n: number;
	wI: number; // fractional wins for i (lower index)
	wJ: number;
}

// Flat row-major Float64Array matrices (index i*n+j) — avoids nested-array allocs in hot loops.
function choleskyFlat(matrix: Float64Array, n: number): Float64Array | null {
	const L = new Float64Array(n * n);
	for (let i = 0; i < n; i++) {
		for (let j = 0; j <= i; j++) {
			let sum = matrix[i * n + j] as number;
			for (let k = 0; k < j; k++) sum -= (L[i * n + k] as number) * (L[j * n + k] as number);
			if (i === j) {
				if (sum <= 0) return null;
				L[i * n + j] = Math.sqrt(sum);
			} else {
				const denom = L[j * n + j] as number;
				if (denom === 0) return null;
				L[i * n + j] = sum / denom;
			}
		}
	}
	return L;
}

function invertViaCholeskyFlat(L: Float64Array, n: number): Float64Array {
	// Invert L (lower triangular), then Cov = L^{-T} L^{-1}
	const invL = new Float64Array(n * n);
	for (let i = 0; i < n; i++) {
		const diag = L[i * n + i] as number;
		invL[i * n + i] = 1 / diag;
		for (let j = 0; j < i; j++) {
			let sum = 0;
			for (let k = j; k < i; k++) sum += (L[i * n + k] as number) * (invL[k * n + j] as number);
			invL[i * n + j] = -sum / diag;
		}
	}
	const cov = new Float64Array(n * n);
	for (let i = 0; i < n; i++) {
		for (let j = 0; j < n; j++) {
			let s = 0;
			for (let k = Math.max(i, j); k < n; k++)
				s += (invL[k * n + i] as number) * (invL[k * n + j] as number);
			cov[i * n + j] = s;
		}
	}
	return cov;
}

function normalCdf(z: number): number {
	// Abramowitz-Stegun via erf approximation
	const x = z / Math.SQRT2;
	const sign = x < 0 ? -1 : 1;
	const ax = Math.abs(x);
	const t = 1 / (1 + 0.3275911 * ax);
	const poly =
		t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
	const erf = sign * (1 - poly * Math.exp(-ax * ax));
	return 0.5 * (1 + erf);
}

export interface BradleyTerryInput {
	projects: readonly ProjectRecord[];
	comparisons: readonly ComparisonRecord[];
	trackId?: string;
	priorLambda?: number;
	maxIterations?: number;
	tolerance?: number;
	includeGlobalInTrack?: boolean;
}

export function computeBradleyTerryRatings(input: BradleyTerryInput): RatingsResult {
	const {
		projects,
		comparisons,
		trackId,
		priorLambda = 0.5,
		maxIterations = 200,
		tolerance = 1e-9,
		includeGlobalInTrack = true,
	} = input;
	const lambda = Math.max(priorLambda, 1e-9);

	const eligible = trackId ? projects.filter((p) => p.trackId === trackId) : [...projects];
	const indexById = new Map<string, number>();
	eligible.forEach((p, i) => {
		indexById.set(p.id, i);
	});
	const n = eligible.length;

	const emptyResult = (entries: RatingEntry[]): RatingsResult => ({
		entries,
		components: eligible.map((p) => [p.id]),
		covarianceAvailable: false,
		totalEffectiveComparisons: 0,
		meanExposure: 0,
		minExposure: 0,
		maxExposure: 0,
		exposureStdDev: 0,
		isInsufficientData: true,
	});

	if (n === 0) {
		return {
			entries: [],
			components: [],
			covarianceAvailable: false,
			totalEffectiveComparisons: 0,
			meanExposure: 0,
			minExposure: 0,
			maxExposure: 0,
			exposureStdDev: 0,
			isInsufficientData: true,
		};
	}

	const inTrack = (c: ComparisonRecord): boolean => {
		if (!trackId) return true;
		if (c.trackId != null) return c.trackId === trackId;
		return includeGlobalInTrack;
	};

	// Aggregate pair data + per-project counts + union-find (deterministic order)
	const pairMap = new Map<string, PairAgg>();
	const wins = new Array<number>(n).fill(0);
	const losses = new Array<number>(n).fill(0);
	const ties = new Array<number>(n).fill(0);
	const parent = Array.from({ length: n }, (_, i) => i);
	const find = (x: number): number => {
		let r = x;
		while ((parent[r] as number) !== r) r = parent[r] as number;
		let cur = x;
		while ((parent[cur] as number) !== r) {
			const nxt = parent[cur] as number;
			parent[cur] = r;
			cur = nxt;
		}
		return r;
	};
	const union = (a: number, b: number) => {
		const ra = find(a);
		const rb = find(b);
		if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
	};

	let totalEffective = 0;
	const activePairs: Array<{ i: number; j: number; agg: PairAgg }> = [];

	for (const c of comparisons) {
		if (!isActive(c) || !inTrack(c)) continue;
		const ia = indexById.get(c.projectAId);
		const ib = indexById.get(c.projectBId);
		if (ia === undefined || ib === undefined || ia === ib) continue;
		const [i, j] = ia < ib ? [ia, ib] : [ib, ia];
		const key = `${i}:${j}`;
		let agg = pairMap.get(key);
		if (!agg) {
			agg = { n: 0, wI: 0, wJ: 0 };
			pairMap.set(key, agg);
		}
		agg.n += 1;
		totalEffective += 1;
		union(i, j);
		// Fractional wins, expressed in (i,j) orientation. A/B swap + win swap is invariant.
		if (c.decision === "tie") {
			agg.wI += 0.5;
			agg.wJ += 0.5;
			ties[ia] = (ties[ia] as number) + 1;
			ties[ib] = (ties[ib] as number) + 1;
		} else {
			const winnerIsA = (c.decision === "win_a") === (c.projectAId === eligible[i]?.id);
			// winnerIsA means winner is project i
			if (winnerIsA) {
				agg.wI += 1;
				wins[i] = (wins[i] as number) + 1;
				losses[j] = (losses[j] as number) + 1;
			} else {
				agg.wJ += 1;
				wins[j] = (wins[j] as number) + 1;
				losses[i] = (losses[i] as number) + 1;
			}
		}
	}
	for (const [key, agg] of pairMap) {
		const [is, js] = key.split(":");
		activePairs.push({ i: Number(is), j: Number(js), agg });
	}
	activePairs.sort((a, b) => a.i - b.i || a.j - b.j);

	const compMap = new Map<number, string[]>();
	for (let i = 0; i < n; i++) {
		const r = find(i);
		const arr = compMap.get(r) ?? [];
		arr.push((eligible[i] as ProjectRecord).id);
		compMap.set(r, arr);
	}
	const components = [...compMap.values()].sort((a, b) => ((a[0] ?? "") < (b[0] ?? "") ? -1 : 1));
	const componentIdByIndex = new Array<number>(n).fill(0);
	components.forEach((comp, ci) => {
		for (const id of comp) {
			const idx = indexById.get(id);
			if (idx !== undefined) componentIdByIndex[idx] = ci;
		}
	});

	const exposure = eligible.map(
		(_, i) => (wins[i] as number) + (losses[i] as number) + (ties[i] as number),
	);
	const meanExposure = n ? exposure.reduce((s, v) => s + v, 0) / n : 0;
	const exposureStdDev = n
		? Math.sqrt(exposure.reduce((s, v) => s + (v - meanExposure) ** 2, 0) / n)
		: 0;

	if (n === 1 || totalEffective === 0) {
		const entries: RatingEntry[] = eligible.map((p, i) => ({
			projectId: p.id,
			theta: 0,
			ratingElo: 1500,
			stdError: 0,
			ciLowElo: 1500,
			ciHighElo: 1500,
			wins: wins[i] as number,
			losses: losses[i] as number,
			ties: ties[i] as number,
			comparisons: exposure[i] as number,
			componentId: componentIdByIndex[i] as number,
			rank: 1,
			separationStatus: (exposure[i] as number) === 0 ? "unranked" : "close",
			probBeatsNext: null,
		}));
		return {
			...emptyResult(entries),
			meanExposure,
			minExposure: Math.min(...exposure, 0),
			maxExposure: Math.max(...exposure, 0),
			exposureStdDev,
		};
	}

	// Damped Newton-Raphson on penalized log-likelihood (strictly concave for lambda>0).
	// Convergence tolerance is a max-gradient check loosened to 1e-7 (well below any
	// display resolution: 1e-7 theta ~ 2e-5 Elo points) so sparse big-N fits finish fast;
	// Newton steps are accepted greedily and only backtracked if the log-likelihood drops.
	let theta = new Array<number>(n).fill(0);
	const gradTolerance = Math.max(tolerance, 1e-7);
	const logLik = (th: number[]): number => {
		let ll = -0.5 * lambda * th.reduce((s, v) => s + v * v, 0);
		for (const { i, j, agg } of activePairs) {
			const ti = th[i] as number;
			const tj = th[j] as number;
			const m = Math.max(ti, tj);
			const logSumExp = m + Math.log(Math.exp(ti - m) + Math.exp(tj - m));
			ll += agg.wI * ti + agg.wJ * tj - agg.n * logSumExp;
		}
		return ll;
	};

	for (let iter = 0; iter < maxIterations; iter++) {
		const grad = new Float64Array(n);
		const info = new Float64Array(n * n);
		for (let i = 0; i < n; i++) {
			info[i * n + i] = lambda;
			grad[i] = -lambda * (theta[i] as number);
		}
		for (const { i, j, agg } of activePairs) {
			const pi = pairwiseWinProbability(theta[i] as number, theta[j] as number);
			const pj = 1 - pi;
			grad[i] = (grad[i] as number) + agg.wI - agg.n * pi;
			grad[j] = (grad[j] as number) + agg.wJ - agg.n * pj;
			const w = agg.n * pi * pj;
			info[i * n + i] = (info[i * n + i] as number) + w;
			info[j * n + j] = (info[j * n + j] as number) + w;
			info[i * n + j] = (info[i * n + j] as number) - w;
			info[j * n + i] = (info[j * n + i] as number) - w;
		}
		let gradNorm = 0;
		for (const g of grad) gradNorm = Math.max(gradNorm, Math.abs(g));
		if (gradNorm < gradTolerance) break;

		// Solve info * step = grad via Cholesky (info is SPD due to lambda on diagonal)
		const L = choleskyFlat(info, n);
		let step: number[];
		if (L) {
			// forward solve L y = grad, back solve L^T step = y
			const y = new Float64Array(n);
			for (let i = 0; i < n; i++) {
				let s = grad[i] as number;
				for (let k = 0; k < i; k++) s -= (L[i * n + k] as number) * (y[k] as number);
				y[i] = s / (L[i * n + i] as number);
			}
			step = new Array<number>(n).fill(0);
			for (let i = n - 1; i >= 0; i--) {
				let s = y[i] as number;
				for (let k = i + 1; k < n; k++) s -= (L[k * n + i] as number) * (step[k] as number);
				step[i] = s / (L[i * n + i] as number);
			}
		} else {
			step = Array.from(grad, (g, i) => g / ((info[i * n + i] as number) || lambda));
		}

		// Greedy accept; backtracking line search only if the full step decreases LL.
		const curLL = logLik(theta);
		let alpha = 1;
		let improved = false;
		for (let ls = 0; ls < 40; ls++) {
			const cand = theta.map((v, i) => v + alpha * (step[i] as number));
			if (logLik(cand) >= curLL - 1e-12) {
				theta = cand;
				improved = true;
				break;
			}
			alpha *= 0.5;
		}
		if (!improved) break;
	}

	// Recompute Fisher information at optimum for covariance
	const info = new Float64Array(n * n);
	for (let i = 0; i < n; i++) info[i * n + i] = lambda;
	for (const { i, j, agg } of activePairs) {
		const pi = pairwiseWinProbability(theta[i] as number, theta[j] as number);
		const w = agg.n * pi * (1 - pi);
		info[i * n + i] = (info[i * n + i] as number) + w;
		info[j * n + j] = (info[j * n + j] as number) + w;
		info[i * n + j] = (info[i * n + j] as number) - w;
		info[j * n + i] = (info[j * n + i] as number) - w;
	}

	let cov: Float64Array | null = null;
	let covarianceAvailable = false;
	if (n <= COVARIANCE_MAX_N) {
		const L = choleskyFlat(info, n);
		if (L) {
			cov = invertViaCholeskyFlat(L, n);
			covarianceAvailable = true;
		}
	}
	const stdErrors = theta.map((_, i) => {
		if (cov) {
			const v = cov[i * n + i] as number;
			return v > 0 && Number.isFinite(v) ? Math.sqrt(v) : 0;
		}
		const d = info[i * n + i] as number;
		return d > 0 ? Math.sqrt(1 / d) : 0;
	});

	const order = eligible
		.map((_, i) => i)
		.sort((a, b) => {
			const d = (theta[b] as number) - (theta[a] as number);
			if (d !== 0) return d;
			return a - b;
		});
	const rankByIndex = new Array<number>(n).fill(0);
	order.forEach((idx, pos) => {
		rankByIndex[idx] = pos + 1;
	});

	const entries: RatingEntry[] = eligible.map((p, i) => {
		const th = theta[i] as number;
		const se = stdErrors[i] as number;
		const elo = 1500 + ELO_SCALE * th;
		const ciHalf = 1.96 * se * ELO_SCALE;
		const pos = (rankByIndex[i] as number) - 1;
		const nextIdx = order[pos + 1];
		let probBeatsNext: number | null = null;
		let separationStatus: SeparationStatus;
		if ((exposure[i] as number) === 0) {
			separationStatus = "unranked";
		} else if (nextIdx === undefined) {
			separationStatus = "locked";
			probBeatsNext = null;
		} else {
			let varDiff: number;
			if (covarianceAvailable && cov) {
				varDiff =
					(cov[i * n + i] as number) +
					(cov[nextIdx * n + nextIdx] as number) -
					2 * (cov[i * n + nextIdx] as number);
			} else {
				varDiff = (stdErrors[i] as number) ** 2 + (stdErrors[nextIdx] as number) ** 2;
			}
			const sd = varDiff > 0 ? Math.sqrt(varDiff) : 0;
			const diff = th - (theta[nextIdx] as number);
			probBeatsNext = sd > 0 ? normalCdf(diff / sd) : diff > 0 ? 1 : diff < 0 ? 0 : 0.5;
			separationStatus =
				probBeatsNext >= LOCKED_THRESHOLD &&
				(exposure[i] as number) >= 1 &&
				(exposure[nextIdx] as number) >= 1
					? "locked"
					: "close";
		}
		return {
			projectId: p.id,
			theta: th,
			ratingElo: elo,
			stdError: se,
			ciLowElo: elo - ciHalf,
			ciHighElo: elo + ciHalf,
			wins: wins[i] as number,
			losses: losses[i] as number,
			ties: ties[i] as number,
			comparisons: exposure[i] as number,
			componentId: componentIdByIndex[i] as number,
			rank: rankByIndex[i] as number,
			separationStatus,
			probBeatsNext,
		};
	});

	return {
		entries,
		components,
		covarianceAvailable,
		totalEffectiveComparisons: totalEffective,
		meanExposure,
		minExposure: Math.min(...exposure),
		maxExposure: Math.max(...exposure),
		exposureStdDev,
		isInsufficientData: n < 2 || totalEffective === 0,
	};
}
