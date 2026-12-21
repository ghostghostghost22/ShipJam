/**
 * Shared API contract for ShipJam.
 * Pure TypeScript types only — zero DOM, fetch, React, or Cloudflare types.
 * Implemented by DemoLocalAdapter and HttpApiAdapter.
 */
import type {
	ComparisonRecord,
	DiagnosticsReport,
	EventPhase,
	JudgeRecord,
	PairSelectionResult,
	ProjectRecord,
	RatingsResult,
	ScoringMode,
} from "./types";

export class ApiError extends Error {
	readonly status: number;
	readonly code: string;
	constructor(status: number, code: string, message: string) {
		super(message);
		this.name = "ApiError";
		this.status = status;
		this.code = code;
	}
	static badRequest(message = "Validation failed"): ApiError {
		return new ApiError(400, "validation_error", message);
	}
	static unauthorized(message = "Authentication required"): ApiError {
		return new ApiError(401, "unauthorized", message);
	}
	static forbidden(message = "Forbidden"): ApiError {
		return new ApiError(403, "forbidden", message);
	}
	static notFound(message = "Not found"): ApiError {
		return new ApiError(404, "not_found", message);
	}
	static conflict(message = "Conflict"): ApiError {
		return new ApiError(409, "conflict", message);
	}
	static phaseLocked(message = "Event is not in a phase that allows this action"): ApiError {
		return new ApiError(409, "phase_locked", message);
	}
	static rateLimited(message = "Rate limited"): ApiError {
		return new ApiError(429, "rate_limited", message);
	}
}

export type UserRole = "public" | "team" | "judge" | "organizer";

export interface SystemStatus {
	ok: true;
	service: "shipjam";
	mode: "d1" | "demo";
	integrations: { resend: boolean; discord: boolean; r2: boolean };
	timestamp: string;
}

export interface SessionInfo {
	authenticated: boolean;
	role: UserRole;
	userId: string | null;
	displayName: string;
	judgeId?: string | null;
	teamProjectId?: string | null;
	isDemoSession: boolean;
}

export interface FloorZone {
	id: string;
	label: string;
	kind: "stage" | "check-in" | "track" | "food" | "other";
	x: number;
	y: number;
	width: number;
	height: number;
	trackId?: string;
}

export interface FloorLayout {
	width: 1000;
	height: 600;
	zones: FloorZone[];
}

export interface EventSummary {
	slug: string;
	name: string;
	phase: EventPhase;
	scoringMode: ScoringMode;
	isDemo: boolean;
	version: number;
	projectCount: number;
	judgeCount: number;
	comparisonCount: number;
	resultsPublic: boolean;
	audienceEnabled: boolean;
}

export interface EventDetail extends EventSummary {
	description?: string;
	tracks: TrackInfo[];
	floorLayout: FloorLayout;
	audienceMaxPicks: number;
	/** One-time organizer recovery token — only returned from createEvent, never from bundles. */
	recoveryToken?: string;
}

export interface CreateEventInput extends EventCreateInput {
	organizerName?: string;
	organizerEmail?: string;
	organizerPassword?: string;
	tracks?: Array<{ name: string; color?: string; sponsor?: string }>;
}

export interface LoginInput {
	email: string;
	password: string;
}

export interface TrackInfo {
	id: string;
	eventId: string;
	name: string;
	color: string;
	sponsor?: string;
	description?: string;
}

export interface SanitizedJudge {
	id: string;
	name: string;
	trackIds: string[];
	checkedIn: boolean;
	maxPairs?: number;
	/** Organizer-only fields — never populated for public/team/judge viewers. */
	email?: string;
	coiTags?: string[];
	excludedProjectIds?: string[];
}

export interface EventBundleSummaryStats {
	projectCount: number;
	judgeCount: number;
	comparisonCount: number;
	trackCount: number;
	meanExposure: number;
	minExposure: number;
	maxExposure: number;
	coverageRatio: number;
}

export interface EventBundle {
	event: EventDetail;
	projects: ProjectRecord[];
	judges: SanitizedJudge[];
	stats: EventBundleSummaryStats;
	serverVersion: number;
}

export type EventBundleResult =
	{ notModified: true; version: number } | { notModified: false; bundle: EventBundle };

export interface InviteRecord {
	id: string;
	eventSlug: string;
	role: Exclude<UserRole, "public">;
	label?: string;
	createdAt: string;
	expiresAt?: string;
	usedAt?: string | null;
	revoked: boolean;
}

export interface CreatedInviteResult {
	invite: InviteRecord;
	token: string;
	url: string;
	/** Present only when `sendToEmail` was supplied. */
	emailDelivery?: InviteEmailDelivery;
}

export interface AuditLogEntry {
	id: string;
	eventSlug: string;
	actorId: string;
	actorRole: UserRole;
	action: string;
	targetId?: string;
	detail?: string;
	createdAt: string;
}

export interface AudienceSummary {
	enabled: boolean;
	totalBallots: number;
	distinctVoters: number;
	maxPicks: number;
	masked: boolean;
	topProjects: Array<{ projectId: string; votes: number }>;
}

export interface BallotRecord {
	id: string;
	eventSlug: string;
	voterFingerprint: string;
	projectIds: string[];
	createdAt: string;
}

export interface RubricScoreRecord {
	id: string;
	eventSlug: string;
	judgeId: string;
	projectId: string;
	scores: Record<string, number>;
	comment?: string;
	createdAt: string;
}

export interface ProjectSummaryStats {
	projectId: string;
	comparisons: number;
	wins: number;
	losses: number;
	ties: number;
	winRate: number | null;
	ratingElo: number | null;
	rank: number | null;
}

export interface EventCreateInput {
	slug: string;
	name: string;
	description?: string;
	phase?: EventPhase;
	scoringMode?: ScoringMode;
	resultsPublic?: boolean;
	audienceEnabled?: boolean;
	audienceMaxPicks?: number;
}

export interface EventSettingsPatch {
	name?: string;
	description?: string;
	scoringMode?: ScoringMode;
	resultsPublic?: boolean;
	audienceEnabled?: boolean;
	audienceMaxPicks?: number;
}

export interface ProjectInput {
	title: string;
	tagline?: string;
	description?: string;
	url?: string;
	imageUrl?: string;
	teamName?: string;
	trackId?: string;
	trackIds?: string[];
	techTags?: string[];
	tableCode?: string;
	mapX?: number;
	mapY?: number;
	coiTags?: string[];
	teamMembers?: string[];
}

export interface ProjectPatch extends Partial<ProjectInput> {
	status?: "active" | "withdrawn";
}

export interface JudgeInput {
	name: string;
	email?: string;
	trackIds?: string[];
	coiTags?: string[];
	excludedProjectIds?: string[];
	maxPairs?: number;
}

export interface JudgeConfigPatch {
	name?: string;
	trackIds?: string[];
	coiTags?: string[];
	excludedProjectIds?: string[];
	maxPairs?: number;
	checkedIn?: boolean;
}

/** Minimal binary payload accepted by the image upload route (browser `File`/`Blob`). */
export interface UploadFileLike {
	readonly type: string;
	readonly size: number;
	arrayBuffer(): Promise<ArrayBuffer>;
}

export interface InviteInput {
	role: Exclude<UserRole, "public">;
	label?: string;
	judgeId?: string;
	projectId?: string;
	expiresAt?: string;
	/** Maximum redemptions for this invite (default 1, max 1000). */
	maxUses?: number;
	/** Optional recipient for email delivery (only sent when Resend is configured). */
	sendToEmail?: string;
}

/** Result of an optional invite email attempt; invite creation succeeds regardless. */
export interface InviteEmailDelivery {
	sent: boolean;
	reason?: "resend_not_configured" | "missing_recipient" | "provider_error";
	status?: number;
}

export interface SubmitComparisonInput {
	projectAId: string;
	projectBId: string;
	decision: ComparisonRecord["decision"];
	durationMs?: number | null;
	trackId?: string;
}

export interface RubricScoreInput {
	projectId: string;
	scores: Record<string, number>;
	comment?: string;
}

export interface ShipJamApi {
	getSystemStatus(): Promise<SystemStatus>;
	listEvents(): Promise<EventSummary[]>;
	getEventBundle(slug: string, opts?: { ifVersion?: number }): Promise<EventBundleResult>;
	createEvent(input: CreateEventInput): Promise<EventDetail>;
	loginOrganizer(slug: string, input: LoginInput): Promise<SessionInfo>;
	updateEventPhase(slug: string, phase: EventPhase): Promise<EventDetail>;
	updateEventSettings(slug: string, patch: EventSettingsPatch): Promise<EventDetail>;
	updateFloorLayout(slug: string, layout: FloorLayout): Promise<EventDetail>;
	getSession(slug: string): Promise<SessionInfo>;
	switchDemoRole(slug: string, role: UserRole, actorId?: string): Promise<SessionInfo>;
	redeemInvite(slug: string, token: string): Promise<SessionInfo>;
	logout(slug: string): Promise<void>;
	createProject(slug: string, input: ProjectInput): Promise<ProjectRecord>;
	updateProject(slug: string, projectId: string, input: ProjectPatch): Promise<ProjectRecord>;
	withdrawProject(slug: string, projectId: string): Promise<ProjectRecord>;
	updateProjectTablePosition(
		slug: string,
		projectId: string,
		pos: { tableCode?: string; mapX: number; mapY: number },
	): Promise<ProjectRecord>;
	/** Optional R2 image upload; rejects with 503 `r2_not_bound` when storage is unset. */
	uploadProjectImage(slug: string, projectId: string, file: UploadFileLike): Promise<ProjectRecord>;
	listJudges(slug: string): Promise<SanitizedJudge[]>;
	createInvite(slug: string, input: InviteInput): Promise<CreatedInviteResult>;
	toggleJudgeCheckIn(slug: string, judgeId: string, checkedIn: boolean): Promise<SanitizedJudge>;
	updateJudgeConfig(slug: string, judgeId: string, patch: JudgeConfigPatch): Promise<SanitizedJudge>;
	getNextPair(slug: string, opts?: { trackId?: string }): Promise<PairSelectionResult>;
	submitComparison(slug: string, input: SubmitComparisonInput): Promise<ComparisonRecord>;
	undoComparison(slug: string, comparisonId: string): Promise<ComparisonRecord>;
	saveRubricScore(slug: string, input: RubricScoreInput): Promise<RubricScoreRecord>;
	listComparisons(
		slug: string,
		opts?: { limit?: number; includeSuperseded?: boolean },
	): Promise<ComparisonRecord[]>;
	getRankings(slug: string, opts?: { trackId?: string }): Promise<RatingsResult>;
	getDiagnostics(slug: string): Promise<DiagnosticsReport>;
	getAudienceSummary(slug: string): Promise<AudienceSummary>;
	castBallot(slug: string, projectIds: string[]): Promise<BallotRecord>;
	getAuditLogs(slug: string, opts?: { limit?: number }): Promise<AuditLogEntry[]>;
	exportRankingsCsv(slug: string, trackId?: string): Promise<string>;
	exportComparisonsCsv(slug: string): Promise<string>;
	exportWinnersMarkdown(slug: string, trackId?: string): Promise<string>;
	resetDemo(slug: string): Promise<EventDetail>;
}

export type { JudgeRecord };
