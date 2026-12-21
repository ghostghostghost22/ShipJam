/**
 * D1 row shapes + mappers to the shared API/domain types in src/core.
 * All SQL here is parameterized with .bind(...).
 */
import type {
	EventDetail,
	EventSummary,
	FloorLayout,
	ProjectSummaryStats,
	SanitizedJudge,
	TrackInfo,
	UserRole,
} from "../../core/api";
import type {
	ComparisonRecord,
	Decision,
	EventPhase,
	JudgeRecord,
	ProjectRecord,
	ProjectStatus,
	ScoringMode,
} from "../../core/types";

export interface EventRow {
	id: string;
	slug: string;
	title: string;
	description: string | null;
	phase: EventPhase;
	scoring_mode: ScoringMode;
	audience_enabled: number;
	audience_max_picks: number;
	results_public: number;
	version: number;
	floor_layout_json: string;
	is_demo: number;
	created_at: string;
	updated_at: string;
}

export interface EventCounts {
	projectCount: number;
	judgeCount: number;
	comparisonCount: number;
}

export interface TrackRow {
	id: string;
	event_id: string;
	name: string;
	color: string;
	sponsor_name: string | null;
	max_winners: number;
	sort_order: number;
}

export interface ProjectRow {
	id: string;
	event_id: string;
	owner_user_id: string | null;
	title: string;
	tagline: string | null;
	team_name: string | null;
	description: string | null;
	demo_url: string | null;
	repo_url: string | null;
	image_url: string | null;
	image_key: string | null;
	tech_tags_json: string;
	team_members_json: string;
	table_code: string | null;
	map_x: number | null;
	map_y: number | null;
	coi_tags_json: string;
	status: ProjectStatus;
	created_at: string;
	updated_at: string;
}

export interface UserRow {
	id: string;
	event_id: string;
	role: "organizer" | "judge" | "team";
	display_name: string;
	email: string | null;
	password_hash: string | null;
	coi_tags_json: string;
	track_scope_json: string;
	excluded_project_ids_json: string;
	max_pairs: number | null;
	checked_in: number;
	created_at: string;
}

export interface SessionUserRow extends UserRow {
	session_id: string;
	expires_at: string;
}

export interface ComparisonRow {
	id: string;
	event_id: string;
	judge_id: string;
	track_id: string | null;
	project_a_id: string;
	project_b_id: string;
	winner_id: string | null;
	decision: Decision;
	duration_ms: number | null;
	note: string | null;
	superseded_by: string | null;
	created_at: string;
}

export interface InviteRow {
	id: string;
	event_id: string;
	role: "organizer" | "judge" | "team";
	token_hash: string;
	label: string | null;
	track_scope_json: string;
	project_id: string | null;
	judge_id: string | null;
	max_uses: number;
	uses: number;
	expires_at: string | null;
	created_at: string;
}

export interface BallotRow {
	id: string;
	event_id: string;
	voter_fingerprint_hash: string;
	project_id: string;
	created_at: string;
}

export interface AuditRow {
	id: string;
	event_id: string;
	actor_user_id: string | null;
	action: string;
	target_type: string | null;
	target_id: string | null;
	metadata_json: string;
	created_at: string;
}

export interface WorkerJudge extends SanitizedJudge {
	eventId: string;
	email: string;
	coiTags: string[];
	excludedProjectIds: string[];
}

export function parseJson<T>(raw: string | null | undefined, fallback: T): T {
	if (!raw) return fallback;
	try {
		return JSON.parse(raw) as T;
	} catch {
		return fallback;
	}
}

export function asStringArray(raw: string | null | undefined): string[] {
	const v = parseJson<unknown>(raw, []);
	return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

export function mapEventSummary(row: EventRow, counts: EventCounts): EventSummary {
	return {
		slug: row.slug,
		name: row.title,
		phase: row.phase,
		scoringMode: row.scoring_mode,
		isDemo: row.is_demo === 1,
		version: row.version,
		projectCount: counts.projectCount,
		judgeCount: counts.judgeCount,
		comparisonCount: counts.comparisonCount,
		resultsPublic: row.results_public === 1,
		audienceEnabled: row.audience_enabled === 1,
	};
}

export function mapTrack(row: TrackRow): TrackInfo {
	return {
		id: row.id,
		eventId: row.event_id,
		name: row.name,
		color: row.color,
		sponsor: row.sponsor_name ?? undefined,
	};
}

export function mapEventDetail(
	row: EventRow,
	tracks: TrackInfo[],
	counts: EventCounts,
): EventDetail {
	return {
		...mapEventSummary(row, counts),
		description: row.description ?? undefined,
		tracks,
		floorLayout: parseJson<FloorLayout>(row.floor_layout_json, {
			width: 1000,
			height: 600,
			zones: [],
		}),
		audienceMaxPicks: row.audience_max_picks,
	};
}

export function mapProject(row: ProjectRow, trackIds: readonly string[]): ProjectRecord {
	const ids = [...trackIds];
	return {
		id: row.id,
		eventId: row.event_id,
		trackId: ids[0],
		trackIds: ids,
		title: row.title,
		tagline: row.tagline ?? undefined,
		description: row.description ?? undefined,
		url: row.demo_url ?? undefined,
		imageUrl: row.image_url ?? undefined,
		teamName: row.team_name ?? undefined,
		teamMembers: asStringArray(row.team_members_json),
		techTags: asStringArray(row.tech_tags_json),
		tableCode: row.table_code ?? undefined,
		mapX: row.map_x ?? undefined,
		mapY: row.map_y ?? undefined,
		coiTags: asStringArray(row.coi_tags_json),
		status: row.status,
		withdrawn: row.status === "withdrawn",
		createdAt: row.created_at,
	};
}

export function mapJudge(row: UserRow): WorkerJudge {
	return {
		id: row.id,
		eventId: row.event_id,
		name: row.display_name,
		email: row.email ?? "",
		trackIds: asStringArray(row.track_scope_json),
		checkedIn: row.checked_in === 1,
		maxPairs: row.max_pairs ?? undefined,
		coiTags: asStringArray(row.coi_tags_json),
		excludedProjectIds: asStringArray(row.excluded_project_ids_json),
	};
}

export function sanitizeJudge(j: WorkerJudge, isOrganizer: boolean): SanitizedJudge {
	const out: SanitizedJudge = {
		id: j.id,
		name: j.name,
		trackIds: [...j.trackIds],
		checkedIn: j.checkedIn,
		maxPairs: j.maxPairs,
	};
	if (isOrganizer) {
		out.email = j.email;
		out.coiTags = [...j.coiTags];
		out.excludedProjectIds = [...j.excludedProjectIds];
	}
	return out;
}

export function toJudgeRecord(j: WorkerJudge): JudgeRecord {
	return {
		id: j.id,
		eventId: j.eventId,
		name: j.name,
		email: j.email,
		trackIds: [...j.trackIds],
		checkedIn: j.checkedIn,
		coiTags: [...j.coiTags],
		excludedProjectIds: [...j.excludedProjectIds],
		maxPairs: j.maxPairs,
	};
}

export function mapComparison(row: ComparisonRow): ComparisonRecord {
	return {
		id: row.id,
		eventId: row.event_id,
		judgeId: row.judge_id,
		projectAId: row.project_a_id,
		projectBId: row.project_b_id,
		decision: row.decision,
		trackId: row.track_id ?? undefined,
		durationMs: row.duration_ms,
		supersededBy: row.superseded_by,
		createdAt: row.created_at,
	};
}

// ─── Queries ───────────────────────────────────────────────────────────

export async function getEventRowBySlug(db: D1Database, slug: string): Promise<EventRow | null> {
	return db.prepare("SELECT * FROM events WHERE slug = ?").bind(slug).first<EventRow>();
}

export async function getEventRowById(db: D1Database, id: string): Promise<EventRow | null> {
	return db.prepare("SELECT * FROM events WHERE id = ?").bind(id).first<EventRow>();
}

export async function getEventCounts(db: D1Database, eventId: string): Promise<EventCounts> {
	const row = await db
		.prepare(
			`SELECT
				(SELECT COUNT(*) FROM projects WHERE event_id = ?1) AS projectCount,
				(SELECT COUNT(*) FROM users WHERE event_id = ?1 AND role = 'judge') AS judgeCount,
				(SELECT COUNT(*) FROM comparisons WHERE event_id = ?1) AS comparisonCount`,
		)
		.bind(eventId)
		.first<EventCounts>();
	return {
		projectCount: row?.projectCount ?? 0,
		judgeCount: row?.judgeCount ?? 0,
		comparisonCount: row?.comparisonCount ?? 0,
	};
}

export async function loadTracks(db: D1Database, eventId: string): Promise<WorkerTrack[]> {
	const res = await db
		.prepare("SELECT * FROM tracks WHERE event_id = ? ORDER BY sort_order, rowid")
		.bind(eventId)
		.all<TrackRow>();
	const rows = res.results ?? [];
	return rows.map((row) => ({ row, info: mapTrack(row) }));
}

export interface WorkerTrack {
	row: TrackRow;
	info: TrackInfo;
}

export async function loadProjects(db: D1Database, eventId: string): Promise<ProjectRecord[]> {
	const projectsRes = await db
		.prepare("SELECT * FROM projects WHERE event_id = ? ORDER BY rowid")
		.bind(eventId)
		.all<ProjectRow>();
	const ptRes = await db
		.prepare(
			`SELECT pt.project_id AS projectId, pt.track_id AS trackId
			 FROM project_tracks pt JOIN projects p ON p.id = pt.project_id
			 WHERE p.event_id = ? ORDER BY pt.rowid`,
		)
		.bind(eventId)
		.all<{ projectId: string; trackId: string }>();
	const byProject = new Map<string, string[]>();
	for (const r of ptRes.results ?? []) {
		const arr = byProject.get(r.projectId) ?? [];
		arr.push(r.trackId);
		byProject.set(r.projectId, arr);
	}
	return (projectsRes.results ?? []).map((row) => mapProject(row, byProject.get(row.id) ?? []));
}

export async function loadProjectTracks(db: D1Database, projectId: string): Promise<string[]> {
	const res = await db
		.prepare("SELECT track_id AS trackId FROM project_tracks WHERE project_id = ? ORDER BY rowid")
		.bind(projectId)
		.all<{ trackId: string }>();
	return (res.results ?? []).map((r) => r.trackId);
}

export async function loadProjectById(
	db: D1Database,
	eventId: string,
	projectId: string,
): Promise<ProjectRecord | null> {
	const row = await db
		.prepare("SELECT * FROM projects WHERE event_id = ? AND id = ?")
		.bind(eventId, projectId)
		.first<ProjectRow>();
	if (!row) return null;
	return mapProject(row, await loadProjectTracks(db, row.id));
}

export async function loadJudges(db: D1Database, eventId: string): Promise<WorkerJudge[]> {
	const res = await db
		.prepare("SELECT * FROM users WHERE event_id = ? AND role = 'judge' ORDER BY rowid")
		.bind(eventId)
		.all<UserRow>();
	return (res.results ?? []).map(mapJudge);
}

export async function loadJudgeById(
	db: D1Database,
	eventId: string,
	judgeId: string,
): Promise<WorkerJudge | null> {
	const row = await db
		.prepare("SELECT * FROM users WHERE event_id = ? AND role = 'judge' AND id = ?")
		.bind(eventId, judgeId)
		.first<UserRow>();
	return row ? mapJudge(row) : null;
}

export async function loadComparisons(
	db: D1Database,
	eventId: string,
	includeSuperseded = true,
): Promise<ComparisonRecord[]> {
	const sql = includeSuperseded
		? "SELECT * FROM comparisons WHERE event_id = ? ORDER BY rowid"
		: "SELECT * FROM comparisons WHERE event_id = ? AND superseded_by IS NULL ORDER BY rowid";
	const res = await db.prepare(sql).bind(eventId).all<ComparisonRow>();
	return (res.results ?? []).map(mapComparison);
}

export async function loadEventBundleParts(
	db: D1Database,
	eventRow: EventRow,
): Promise<{
	event: EventDetail;
	tracks: TrackInfo[];
	projects: ProjectRecord[];
	judges: WorkerJudge[];
	comparisons: ComparisonRecord[];
	counts: EventCounts;
}> {
	const [counts, workerTracks, projects, judges, comparisons] = await Promise.all([
		getEventCounts(db, eventRow.id),
		loadTracks(db, eventRow.id),
		loadProjects(db, eventRow.id),
		loadJudges(db, eventRow.id),
		loadComparisons(db, eventRow.id, true),
	]);
	const tracks = workerTracks.map((t) => t.info);
	return {
		event: mapEventDetail(eventRow, tracks, counts),
		tracks,
		projects,
		judges,
		comparisons,
		counts,
	};
}

export function buildAuditStatement(
	db: D1Database,
	input: {
		id: string;
		eventId: string;
		actorUserId: string | null;
		actorRole: UserRole;
		action: string;
		targetType?: string | null;
		targetId?: string | null;
		detail?: string | null;
		metadata?: Record<string, unknown>;
		createdAt: string;
	},
): D1PreparedStatement {
	const metadata = JSON.stringify({
		...(input.metadata ?? {}),
		actorRole: input.actorRole,
		detail: input.detail ?? undefined,
	});
	return db
		.prepare(
			`INSERT INTO audit_logs (id, event_id, actor_user_id, action, target_type, target_id, metadata_json, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		)
		.bind(
			input.id,
			input.eventId,
			input.actorUserId,
			input.action,
			input.targetType ?? null,
			input.targetId ?? null,
			metadata,
			input.createdAt,
		);
}

export function bumpEventStatement(
	db: D1Database,
	eventId: string,
	now: string,
): D1PreparedStatement {
	return db
		.prepare("UPDATE events SET version = version + 1, updated_at = ? WHERE id = ?")
		.bind(now, eventId);
}

export function mapAuditRow(
	row: AuditRow,
	eventSlug: string,
): import("../../core/api").AuditLogEntry {
	const meta = parseJson<{ actorRole?: UserRole; detail?: string }>(row.metadata_json, {});
	const roles: UserRole[] = ["public", "team", "judge", "organizer"];
	const actorRole = meta.actorRole && roles.includes(meta.actorRole) ? meta.actorRole : "organizer";
	return {
		id: row.id,
		eventSlug,
		actorId: row.actor_user_id ?? "guest",
		actorRole,
		action: row.action,
		targetId: row.target_id ?? undefined,
		detail: meta.detail,
		createdAt: row.created_at,
	};
}

export function mapProjectStatsRow(row: Record<string, unknown>): ProjectSummaryStats {
	return {
		projectId: String(row.projectId ?? ""),
		comparisons: Number(row.comparisons ?? 0),
		wins: Number(row.wins ?? 0),
		losses: Number(row.losses ?? 0),
		ties: Number(row.ties ?? 0),
		winRate: row.winRate == null ? null : Number(row.winRate),
		ratingElo: row.ratingElo == null ? null : Number(row.ratingElo),
		rank: row.rank == null ? null : Number(row.rank),
	};
}
