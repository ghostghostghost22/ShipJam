export type EventPhase = "registration" | "submissions" | "judging" | "deliberation" | "published";
export type ScoringMode = "pairwise" | "hybrid";
export type Decision = "win_a" | "win_b" | "tie" | "skip" | "coi";
export type ProjectStatus = "active" | "withdrawn";
export type SeparationStatus = "locked" | "close" | "unranked";
export type Severity = "info" | "warn" | "alert";

export interface TrackRecord {
	id: string;
	eventId: string;
	name: string;
	description?: string;
	color?: string;
	sponsor?: string;
	createdAt?: string;
}

export interface ProjectRecord {
	id: string;
	eventId: string;
	trackId?: string;
	trackIds?: readonly string[];
	title: string;
	tagline?: string;
	description?: string;
	url?: string;
	imageUrl?: string;
	teamName?: string;
	teamMembers?: readonly string[];
	techTags?: readonly string[];
	tableCode?: string;
	mapX?: number;
	mapY?: number;
	coiTags?: readonly string[];
	status?: ProjectStatus;
	withdrawn?: boolean;
	createdAt?: string;
}

export interface JudgeRecord {
	id: string;
	eventId: string;
	name: string;
	email?: string;
	trackIds?: readonly string[];
	checkedIn?: boolean;
	coiTags?: readonly string[];
	excludedProjectIds?: readonly string[];
	maxPairs?: number;
	createdAt?: string;
}

export interface ComparisonRecord {
	id: string;
	eventId: string;
	judgeId: string;
	projectAId: string;
	projectBId: string;
	decision: Decision;
	trackId?: string;
	durationMs?: number | null;
	supersededBy?: string | null;
	createdAt?: string;
}

export interface RatingEntry {
	projectId: string;
	theta: number;
	ratingElo: number;
	stdError: number;
	ciLowElo: number;
	ciHighElo: number;
	wins: number;
	losses: number;
	ties: number;
	comparisons: number;
	componentId: number;
	rank: number;
	separationStatus: SeparationStatus;
	probBeatsNext: number | null;
}

export interface RatingsResult {
	entries: RatingEntry[];
	components: string[][];
	covarianceAvailable: boolean;
	totalEffectiveComparisons: number;
	meanExposure: number;
	minExposure: number;
	maxExposure: number;
	exposureStdDev: number;
	isInsufficientData: boolean;
}

export interface CoverageStats {
	totalProjects: number;
	totalComparisons: number;
	distinctJudgedPairs: number;
	possiblePairs: number;
	coverageRatio: number;
	meanExposure: number;
	minExposure: number;
	maxExposure: number;
	exposureStdDev: number;
	underexposedProjectIds: string[];
	components: string[][];
	disconnectedComponentCount: number;
	exposureByProject: Record<string, number>;
}

export type PairSelectionReason =
	"ok" | "fatigue_cap_reached" | "insufficient_eligible_projects" | "all_pairs_judged";

export interface SelectedPair {
	projectAId: string;
	projectBId: string;
	projectA: ProjectRecord;
	projectB: ProjectRecord;
	score: number;
	bridgesComponents: boolean;
}

export interface PairSelectionResult {
	pair: SelectedPair | null;
	reason: PairSelectionReason;
	eligibleProjectCount: number;
	candidatePairCount: number;
}

export interface JudgeDiagnosticMetrics {
	judgeId: string;
	totalVotes: number;
	skips: number;
	coiFlags: number;
	fastVotes: number;
	medianDurationMs: number | null;
	leftPickRate: number | null;
	consensusAgreementRate: number | null;
	meanLogLoss: number | null;
	positionBiasAlert: boolean;
}

export interface CycleReport {
	totalCount: number;
	samples: string[][];
}

export interface ExposureSkewProject {
	projectId: string;
	exposure: number;
	severity: Severity;
}

export interface DiagnosticsReport {
	fastVotes: { total: number; byJudge: Record<string, number>; comparisonIds: string[] };
	judgeCycles: CycleReport & { byJudge: Record<string, CycleReport> };
	globalCycles: CycleReport;
	judgeMetrics: JudgeDiagnosticMetrics[];
	exposureSkew: {
		medianExposure: number;
		underexposed: ExposureSkewProject[];
		severity: Severity;
	};
	coiFlags: number;
	disconnectedComponents: string[][];
	positionBiasAlerts: string[];
}

export interface SimulationConfig {
	seed: number;
	numProjects: number;
	numJudges: number;
	trials: number;
	pairsPerJudge: number;
	noiseStdDev?: number;
	judgeBiasStdDev?: number;
	randomVoteRate?: number;
	coiDensity?: number;
}

export type SimulationPresetName = "balancedExpo" | "harshJudges" | "noisySparse";
export type SimulationPreset = Omit<SimulationConfig, "seed"> & { name: SimulationPresetName };

export interface SimulationCheckpoint {
	fraction: number;
	spearmanBt: number;
	spearmanStar: number;
	top3Bt: number;
	top3Star: number;
	ndcg5Bt: number;
	ndcg5Star: number;
}

export interface SimulationSnapshotEntry {
	projectId: string;
	trueQuality: number;
	trueRank: number;
	btRank: number;
	starRank: number;
	btRating: number | null;
	starAverage: number | null;
}

export interface SimulationResult {
	config: Required<SimulationConfig>;
	checkpoints: SimulationCheckpoint[];
	btSpearman: number;
	starSpearman: number;
	btTop3: number;
	starTop3: number;
	btNdcg5: number;
	starNdcg5: number;
	totalTraversalComparisons: number;
	totalStarVisits: number;
	evaluationBudgetAccounting: string;
	snapshot: SimulationSnapshotEntry[];
}
