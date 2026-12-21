import type {
	AuditLogEntry,
	BallotRecord,
	EventDetail,
	InviteRecord,
	RubricScoreRecord,
	SanitizedJudge,
} from "./api";
import type { ComparisonRecord, ProjectRecord } from "./types";

export interface SeedProject extends ProjectRecord {
	tagline: string;
	trackIds: string[];
	techTags: string[];
	tableCode?: string;
	mapX?: number;
	mapY?: number;
	teamMembers: string[];
}

export interface SeedJudge extends SanitizedJudge {
	eventId: string;
	email: string;
	coiTags: string[];
	excludedProjectIds: string[];
	maxPairs?: number;
}

export interface NorthstarSeed {
	event: EventDetail;
	projects: SeedProject[];
	judges: SeedJudge[];
	comparisons: ComparisonRecord[];
	ballots: BallotRecord[];
	auditLogs: AuditLogEntry[];
	invites: InviteRecord[];
	rubricScores: RubricScoreRecord[];
	version: number;
	isDemo: true;
}
