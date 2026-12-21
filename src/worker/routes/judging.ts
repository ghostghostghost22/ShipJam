/**
 * Judges, invites, pairwise judging, rubric scores, rankings + diagnostics.
 */
import type { Hono } from "hono";
import type { InviteRecord, RubricScoreRecord } from "../../core/api";
import { ApiError } from "../../core/api";
import { computeBradleyTerryRatings } from "../../core/bradleyTerry";
import { analyzeJudging } from "../../core/diagnostics";
import { hasCoiConflict, isWithdrawn, selectNextPair } from "../../core/matchmaking";
import { comparisonInputSchema, judgeInputSchema, normalizeCoiTags } from "../../core/schemas";
import type { ComparisonRecord, ProjectRecord, RatingsResult } from "../../core/types";
import { randomId, randomToken, sha256Hex } from "../auth/crypto";
import type { ComparisonRow, EventRow, UserRow, WorkerJudge } from "../db/rows";
import {
	buildAuditStatement,
	bumpEventStatement,
	loadComparisons,
	loadJudgeById,
	loadJudges,
	loadProjects,
	loadTracks,
	mapComparison,
	sanitizeJudge,
	toJudgeRecord,
} from "../db/rows";
import { enforceRateLimit, readJson } from "../http/security";
import { type EmailDeliveryResult, isValidEmail, sendInviteEmail } from "../integrations/resend";
import type { AppEnv, Viewer } from "../types";

function bad(message: string): never {
	throw ApiError.badRequest(message);
}

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

interface RankingsLoad {
	result: RatingsResult;
	cache: "HIT" | "MISS";
	computeMs: number;
}

/**
 * Bradley-Terry ratings with a D1 snapshot cache keyed by (event_id, track_key).
 * A cached snapshot is reused only while its event_version matches the event's
 * current version, so every mutation invalidates it.
 */
export async function loadRankingsCached(
	db: D1Database,
	event: EventRow,
	trackId?: string,
): Promise<RankingsLoad> {
	const trackKey = trackId ?? "__all__";
	const snap = await db
		.prepare(
			"SELECT event_version, results_json FROM rating_snapshots WHERE event_id = ? AND track_key = ?",
		)
		.bind(event.id, trackKey)
		.first<{ event_version: number; results_json: string }>();
	if (snap && snap.event_version === event.version) {
		try {
			return { result: JSON.parse(snap.results_json) as RatingsResult, cache: "HIT", computeMs: 0 };
		} catch {
			/* corrupted snapshot: recompute below */
		}
	}

	const started = performance.now();
	const [projects, comparisons] = await Promise.all([
		loadProjects(db, event.id),
		loadComparisons(db, event.id, true),
	]);
	let result: RatingsResult;
	if (trackId) {
		const scoped = projects.filter((p) => p.trackIds?.includes(trackId));
		const ids = new Set(scoped.map((p) => p.id));
		result = computeBradleyTerryRatings({
			projects: scoped.map((p) => ({ ...p, trackId })),
			comparisons: comparisons.filter((c) => ids.has(c.projectAId) && ids.has(c.projectBId)),
			trackId,
		});
	} else {
		result = computeBradleyTerryRatings({ projects, comparisons });
	}
	const computeMs = performance.now() - started;
	await db
		.prepare(
			`INSERT INTO rating_snapshots (event_id, track_key, event_version, computed_at, results_json)
			 VALUES (?, ?, ?, ?, ?)
			 ON CONFLICT(event_id, track_key) DO UPDATE SET
			   event_version = excluded.event_version, computed_at = excluded.computed_at, results_json = excluded.results_json`,
		)
		.bind(event.id, trackKey, event.version, new Date().toISOString(), JSON.stringify(result))
		.run();
	return { result, cache: "MISS", computeMs };
}

/** Judge to attribute a vote to: the viewer's judge id, else first checked-in judge, else first judge. */
async function targetJudge(db: D1Database, event: EventRow, viewer: Viewer): Promise<WorkerJudge> {
	if (viewer.judgeId) {
		const j = await loadJudgeById(db, event.id, viewer.judgeId);
		if (j) return j;
	}
	const judges = await loadJudges(db, event.id);
	const picked = judges.find((j) => j.checkedIn) ?? judges[0];
	if (!picked) throw ApiError.notFound("No judge record available for this event");
	return picked;
}

function etagMatches(header: string | undefined, etag: string): boolean {
	if (!header) return false;
	return header
		.split(",")
		.map((s) => s.trim())
		.some((candidate) => candidate === "*" || candidate === etag || candidate === `W/${etag}`);
}

/** COI tags are organizer/team-owner-only; judges never receive them. */
function stripProjectCoi(p: ProjectRecord): ProjectRecord {
	const { coiTags: _hidden, ...rest } = p;
	return rest;
}

async function loadProjectForCoi(
	db: D1Database,
	eventId: string,
	projectId: string,
): Promise<ProjectRecord | null> {
	const row = await db
		.prepare("SELECT * FROM projects WHERE event_id = ? AND id = ?")
		.bind(eventId, projectId)
		.first<import("../db/rows").ProjectRow>();
	if (!row) return null;
	const tracks = await db
		.prepare("SELECT track_id AS trackId FROM project_tracks WHERE project_id = ? ORDER BY rowid")
		.bind(projectId)
		.all<{ trackId: string }>();
	const trackIds = (tracks.results ?? []).map((t) => t.trackId);
	return {
		id: row.id,
		eventId: row.event_id,
		trackId: trackIds[0],
		trackIds,
		title: row.title,
		coiTags: JSON.parse(row.coi_tags_json || "[]") as string[],
		status: row.status,
		withdrawn: row.status === "withdrawn",
	};
}

export function registerJudgingRoutes(app: Hono<AppEnv>): void {
	// ─── Judges + invites (organizer) ────────────────────────────────────

	app.get("/api/events/:slug/judges", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		if (c.get("viewer").role !== "organizer") {
			throw ApiError.forbidden("Only organizers can list judges");
		}
		const judges = await loadJudges(db, event.id);
		return c.json(judges.map((j) => sanitizeJudge(j, true)));
	});

	app.post("/api/events/:slug/invites", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		const viewer = c.get("viewer");
		if (viewer.role !== "organizer") throw ApiError.forbidden("Only organizers can create invites");
		const body = await readJson(c);
		const role = body.role;
		if (role !== "organizer" && role !== "judge" && role !== "team") bad("Invalid invite role");
		let label: string | undefined;
		if (body.label !== undefined) {
			if (typeof body.label !== "string" || body.label.length > 120) bad("Invalid invite label");
			label = body.label.trim() || undefined;
		}
		let judgeId: string | undefined;
		if (body.judgeId !== undefined) {
			if (typeof body.judgeId !== "string") bad("Invalid judgeId");
			const judge = await loadJudgeById(db, event.id, body.judgeId);
			if (!judge) throw ApiError.notFound("Judge not found");
			judgeId = judge.id;
		}
		let projectId: string | undefined;
		if (body.projectId !== undefined) {
			if (typeof body.projectId !== "string") bad("Invalid projectId");
			const project = await db
				.prepare("SELECT id FROM projects WHERE event_id = ? AND id = ?")
				.bind(event.id, body.projectId)
				.first<{ id: string }>();
			if (!project) throw ApiError.notFound("Project not found");
			projectId = project.id;
		}
		let expiresAt: string | undefined;
		if (body.expiresAt !== undefined) {
			if (typeof body.expiresAt !== "string") bad("Invalid expiresAt");
			const ts = Date.parse(body.expiresAt);
			if (!Number.isFinite(ts)) bad("Invalid expiresAt");
			if (ts <= Date.now()) bad("expiresAt must be in the future");
			expiresAt = new Date(ts).toISOString();
		}
		let maxUses = 1;
		if (body.maxUses !== undefined) {
			if (
				typeof body.maxUses !== "number" ||
				!Number.isInteger(body.maxUses) ||
				body.maxUses < 1 ||
				body.maxUses > 1000
			) {
				bad("maxUses must be an integer 1..1000");
			}
			maxUses = body.maxUses;
		}
		// Optional invite email recipient. Validated when present; omitting it
		// keeps the response shape identical to earlier callers.
		let sendToEmail: string | undefined;
		if (body.sendToEmail !== undefined && body.sendToEmail !== null && body.sendToEmail !== "") {
			if (typeof body.sendToEmail !== "string" || !isValidEmail(body.sendToEmail)) {
				bad("Invalid sendToEmail");
			}
			sendToEmail = body.sendToEmail.trim();
		}

		const now = new Date().toISOString();
		const id = randomId("inv");
		const token = randomToken(32);
		const tokenHash = await sha256Hex(token);
		await db.batch([
			db
				.prepare(
					`INSERT INTO invites
					 (id, event_id, role, token_hash, label, track_scope_json, project_id, judge_id, max_uses, uses, expires_at, created_at)
					 VALUES (?, ?, ?, ?, ?, '[]', ?, ?, ?, 0, ?, ?)`,
				)
				.bind(
					id,
					event.id,
					role,
					tokenHash,
					label ?? null,
					projectId ?? null,
					judgeId ?? null,
					maxUses,
					expiresAt ?? null,
					now,
				),
			buildAuditStatement(db, {
				id: randomId("aud"),
				eventId: event.id,
				actorUserId: viewer.userId,
				actorRole: viewer.role,
				action: "invite.created",
				targetType: "invite",
				targetId: id,
				detail: `${role} invite`,
				createdAt: now,
			}),
			bumpEventStatement(db, event.id, now),
		]);
		const invite: InviteRecord = {
			id,
			eventSlug: event.slug,
			role,
			label,
			createdAt: now,
			expiresAt,
			usedAt: null,
			revoked: false,
		};
		const url = `/e/${event.slug}/join/${token}`;
		let emailDelivery: EmailDeliveryResult | undefined;
		if (sendToEmail) {
			let origin = "";
			try {
				origin = new URL(c.req.url).origin;
			} catch {
				origin = "";
			}
			// Email failure never blocks invite creation — the link is returned either way.
			emailDelivery = await sendInviteEmail(c.env, {
				to: sendToEmail,
				eventTitle: event.title,
				role,
				inviteUrl: origin ? `${origin}${url}` : url,
				label,
			});
		}
		return c.json({ invite, token, url, ...(emailDelivery ? { emailDelivery } : {}) }, 201);
	});

	app.patch("/api/events/:slug/judges/:judgeId", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		const viewer = c.get("viewer");
		if (viewer.role !== "organizer") throw ApiError.forbidden("Only organizers can configure judges");
		const judgeId = c.req.param("judgeId");
		const row = await db
			.prepare("SELECT * FROM users WHERE event_id = ? AND role = 'judge' AND id = ?")
			.bind(event.id, judgeId)
			.first<UserRow>();
		if (!row) throw ApiError.notFound("Judge not found");
		const body = await readJson(c);

		let name = row.display_name;
		if (body.name !== undefined) {
			if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 120) {
				bad("Invalid judge name");
			}
			name = body.name.trim();
		}
		let trackScope = JSON.parse(row.track_scope_json || "[]") as string[];
		if (body.trackIds !== undefined) {
			if (!Array.isArray(body.trackIds) || body.trackIds.length > 20) bad("trackIds must be an array");
			const known = new Set((await loadTracks(db, event.id)).map((t) => t.info.id));
			const out: string[] = [];
			for (const t of body.trackIds as unknown[]) {
				if (typeof t !== "string" || !known.has(t)) bad(`Unknown track: ${String(t)}`);
				if (!out.includes(t)) out.push(t);
			}
			trackScope = out;
		}
		let coiTags = normalizeCoiTags(JSON.parse(row.coi_tags_json || "[]") as string[]);
		if (body.coiTags !== undefined) {
			if (!Array.isArray(body.coiTags)) bad("coiTags must be an array");
			const parsed = judgeInputSchema.safeParse({ eventId: event.slug, name, coiTags: body.coiTags });
			if (!parsed.success) bad(parsed.error.issues[0]?.message ?? "Invalid COI tags");
			coiTags = parsed.data.coiTags ?? [];
		}
		let excluded = JSON.parse(row.excluded_project_ids_json || "[]") as string[];
		if (body.excludedProjectIds !== undefined) {
			if (!Array.isArray(body.excludedProjectIds) || body.excludedProjectIds.length > 500) {
				bad("excludedProjectIds must be an array of at most 500 ids");
			}
			const out: string[] = [];
			for (const id of body.excludedProjectIds as unknown[]) {
				if (typeof id !== "string" || !id || id.length > 128) bad("Invalid excluded project id");
				if (!out.includes(id)) out.push(id);
			}
			excluded = out;
		}
		let maxPairs = row.max_pairs;
		if (body.maxPairs !== undefined) {
			if (
				typeof body.maxPairs !== "number" ||
				!Number.isInteger(body.maxPairs) ||
				body.maxPairs < 0 ||
				body.maxPairs > 10_000
			) {
				bad("Invalid maxPairs");
			}
			maxPairs = body.maxPairs;
		}
		let checkedIn = row.checked_in === 1;
		if (body.checkedIn !== undefined) {
			if (typeof body.checkedIn !== "boolean") bad("checkedIn must be a boolean");
			checkedIn = body.checkedIn;
		}

		const now = new Date().toISOString();
		await db.batch([
			db
				.prepare(
					`UPDATE users SET display_name = ?, track_scope_json = ?, coi_tags_json = ?, excluded_project_ids_json = ?,
					 max_pairs = ?, checked_in = ? WHERE event_id = ? AND role = 'judge' AND id = ?`,
				)
				.bind(
					name,
					JSON.stringify(trackScope),
					JSON.stringify(coiTags),
					JSON.stringify(excluded),
					maxPairs,
					checkedIn ? 1 : 0,
					event.id,
					judgeId,
				),
			buildAuditStatement(db, {
				id: randomId("aud"),
				eventId: event.id,
				actorUserId: viewer.userId,
				actorRole: viewer.role,
				action: "judge.config_updated",
				targetType: "user",
				targetId: judgeId,
				createdAt: now,
			}),
			bumpEventStatement(db, event.id, now),
		]);
		const updated = await loadJudgeById(db, event.id, judgeId);
		if (!updated) throw new Error("Judge missing after update");
		return c.json(sanitizeJudge(updated, true));
	});

	// ─── Pairwise judging ────────────────────────────────────────────────

	app.get("/api/events/:slug/judging/next-pair", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		const viewer = c.get("viewer");
		if (viewer.role !== "judge" && viewer.role !== "organizer") {
			throw ApiError.forbidden("Requires role: judge or organizer");
		}
		if (event.phase !== "judging") {
			throw ApiError.phaseLocked("Pairwise judging is only available in the judging phase");
		}
		const judge = await targetJudge(db, event, viewer);
		const trackId = c.req.query("trackId") || undefined;
		const [projects, comparisons] = await Promise.all([
			loadProjects(db, event.id),
			loadComparisons(db, event.id, true),
		]);
		const candidates = (
			trackId ? projects.filter((p) => p.trackIds?.includes(trackId)) : projects
		).map((p) => (trackId ? { ...p, trackId } : p));
		const ratings = computeBradleyTerryRatings({ projects, comparisons });
		const result = selectNextPair({
			projects: candidates,
			judge: toJudgeRecord(judge),
			comparisons,
			ratings,
			trackId,
			seed: event.version * 7919 + comparisons.length * 31 + 17,
		});
		const isOrg = viewer.role === "organizer";
		const safeResult =
			!isOrg && result.pair
				? {
						...result,
						pair: {
							...result.pair,
							projectA: stripProjectCoi(result.pair.projectA),
							projectB: stripProjectCoi(result.pair.projectB),
						},
					}
				: result;
		return c.json(safeResult);
	});

	app.post("/api/events/:slug/comparisons", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		const viewer = c.get("viewer");
		if (viewer.role !== "judge" && viewer.role !== "organizer") {
			throw ApiError.forbidden("Requires role: judge or organizer");
		}
		await enforceRateLimit(c, db, { scope: `comparison:${event.id}`, limit: 300, windowMs: 60_000 });
		if (event.phase !== "judging") throw ApiError.phaseLocked("Judging is not open");
		const body = await readJson(c);
		const judge = await targetJudge(db, event, viewer);
		const parsed = comparisonInputSchema.safeParse({
			...body,
			eventId: event.slug,
			judgeId: judge.id,
		});
		if (!parsed.success) bad(parsed.error.issues[0]?.message ?? "Invalid comparison");
		const { projectAId, projectBId, decision } = parsed.data;
		if (projectAId === projectBId) bad("A project cannot be compared with itself");
		const [aRec, bRec] = await Promise.all([
			loadProjectForCoi(db, event.id, projectAId),
			loadProjectForCoi(db, event.id, projectBId),
		]);
		if (!aRec || !bRec) throw ApiError.notFound("Project not found");
		if (isWithdrawn(aRec) || isWithdrawn(bRec)) {
			throw ApiError.conflict("Cannot judge a withdrawn project");
		}
		if (decision !== "coi" && decision !== "skip") {
			if (hasCoiConflict(toJudgeRecord(judge), aRec) || hasCoiConflict(toJudgeRecord(judge), bRec)) {
				throw new ApiError(
					409,
					"coi_violation",
					"Conflict of interest: this judge cannot score this project. Flag COI instead.",
				);
			}
		}
		let trackId: string | undefined;
		if (body.trackId !== undefined) {
			if (typeof body.trackId !== "string") bad("Invalid trackId");
			const known = new Set((await loadTracks(db, event.id)).map((t) => t.info.id));
			if (!known.has(body.trackId)) bad(`Unknown track: ${body.trackId}`);
			trackId = body.trackId;
		}
		const winnerId = decision === "win_a" ? projectAId : decision === "win_b" ? projectBId : null;
		const now = new Date().toISOString();
		const id = randomId("cmp");
		await db.batch([
			db
				.prepare(
					`INSERT INTO comparisons
					 (id, event_id, judge_id, track_id, project_a_id, project_b_id, winner_id, decision, duration_ms, note, superseded_by, created_at)
					 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)`,
				)
				.bind(
					id,
					event.id,
					judge.id,
					trackId ?? null,
					projectAId,
					projectBId,
					winnerId,
					decision,
					parsed.data.durationMs ?? null,
					now,
				),
			buildAuditStatement(db, {
				id: randomId("aud"),
				eventId: event.id,
				actorUserId: viewer.userId,
				actorRole: viewer.role,
				action: "comparison.submitted",
				targetType: "comparison",
				targetId: id,
				detail: `${projectAId} vs ${projectBId}: ${decision}`,
				createdAt: now,
			}),
			bumpEventStatement(db, event.id, now),
		]);
		const row = await db
			.prepare("SELECT * FROM comparisons WHERE event_id = ? AND id = ?")
			.bind(event.id, id)
			.first<ComparisonRow>();
		if (!row) throw new Error("Comparison missing after insert");
		const record: ComparisonRecord = mapComparison(row);
		return c.json(record, 201);
	});

	app.post("/api/events/:slug/comparisons/:id/undo", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		const viewer = c.get("viewer");
		if (viewer.role !== "judge" && viewer.role !== "organizer") {
			throw ApiError.forbidden("Requires role: judge or organizer");
		}
		if (event.phase !== "judging") throw ApiError.phaseLocked("Judging is not open");
		const comparisonId = c.req.param("id");
		const row = await db
			.prepare("SELECT * FROM comparisons WHERE event_id = ? AND id = ?")
			.bind(event.id, comparisonId)
			.first<ComparisonRow>();
		if (!row) throw ApiError.notFound("Comparison not found");
		if (viewer.role === "judge" && row.judge_id !== viewer.judgeId) {
			throw ApiError.forbidden("You can only undo your own comparisons");
		}
		if (row.superseded_by != null) throw ApiError.conflict("Comparison already undone");
		const now = new Date().toISOString();
		const supersededBy = `undo-${randomId("u")}`;
		await db.batch([
			db
				.prepare(
					"UPDATE comparisons SET superseded_by = ? WHERE event_id = ? AND id = ? AND superseded_by IS NULL",
				)
				.bind(supersededBy, event.id, comparisonId),
			buildAuditStatement(db, {
				id: randomId("aud"),
				eventId: event.id,
				actorUserId: viewer.userId,
				actorRole: viewer.role,
				action: "comparison.undone",
				targetType: "comparison",
				targetId: comparisonId,
				createdAt: now,
			}),
			bumpEventStatement(db, event.id, now),
		]);
		const updated = await db
			.prepare("SELECT * FROM comparisons WHERE event_id = ? AND id = ?")
			.bind(event.id, comparisonId)
			.first<ComparisonRow>();
		if (!updated) throw new Error("Comparison missing after undo");
		return c.json(mapComparison(updated));
	});

	app.put("/api/events/:slug/rubrics", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		const viewer = c.get("viewer");
		if (viewer.role !== "judge" && viewer.role !== "organizer") {
			throw ApiError.forbidden("Requires role: judge or organizer");
		}
		if (event.phase !== "judging" && event.phase !== "deliberation") {
			throw ApiError.phaseLocked("Rubric scoring is not open");
		}
		const body = await readJson(c);
		if (typeof body.projectId !== "string" || !body.projectId) bad("projectId is required");
		if (!isRecord(body.scores) || Object.keys(body.scores).length === 0) {
			bad("scores must be a non-empty object");
		}
		const scores: Record<string, number> = {};
		for (const [k, v] of Object.entries(body.scores)) {
			if (k.length > 64 || typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 10) {
				bad("Rubric scores must be finite numbers 0..10");
			}
			scores[k] = v;
		}
		if (body.comment !== undefined) {
			if (typeof body.comment !== "string" || body.comment.length > 4000) bad("Comment too long");
		}
		const projectId = body.projectId;
		const project = await loadProjectForCoi(db, event.id, projectId);
		if (!project) throw ApiError.notFound("Project not found");
		if (isWithdrawn(project)) throw ApiError.conflict("Cannot score a withdrawn project");
		const judge = await targetJudge(db, event, viewer);
		const now = new Date().toISOString();
		const id = randomId("rub");
		const criteria = JSON.stringify({ scores, comment: body.comment ?? null });
		await db.batch([
			db
				.prepare(
					`INSERT INTO rubric_scores (id, event_id, judge_id, project_id, criteria_json, created_at)
					 VALUES (?, ?, ?, ?, ?, ?)
					 ON CONFLICT(event_id, judge_id, project_id) DO UPDATE SET
					   criteria_json = excluded.criteria_json, created_at = excluded.created_at`,
				)
				.bind(id, event.id, judge.id, projectId, criteria, now),
			buildAuditStatement(db, {
				id: randomId("aud"),
				eventId: event.id,
				actorUserId: viewer.userId,
				actorRole: viewer.role,
				action: "rubric.saved",
				targetType: "project",
				targetId: projectId,
				createdAt: now,
			}),
			bumpEventStatement(db, event.id, now),
		]);
		const saved = await db
			.prepare("SELECT * FROM rubric_scores WHERE event_id = ? AND judge_id = ? AND project_id = ?")
			.bind(event.id, judge.id, projectId)
			.first<{ id: string; criteria_json: string; created_at: string }>();
		if (!saved) throw new Error("Rubric missing after upsert");
		const parsedSaved = JSON.parse(saved.criteria_json) as {
			scores: Record<string, number>;
			comment: string | null;
		};
		const record: RubricScoreRecord = {
			id: saved.id,
			eventSlug: event.slug,
			judgeId: judge.id,
			projectId,
			scores: parsedSaved.scores,
			comment: parsedSaved.comment ?? undefined,
			createdAt: saved.created_at,
		};
		return c.json(record);
	});

	app.get("/api/events/:slug/comparisons", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		const viewer = c.get("viewer");
		if (viewer.role !== "judge" && viewer.role !== "organizer") {
			throw ApiError.forbidden("Requires role: judge or organizer");
		}
		const includeSuperseded = c.req.query("includeSuperseded") === "true";
		const limitRaw = c.req.query("limit");
		const limit = limitRaw !== undefined && /^\d+$/.test(limitRaw) ? Number(limitRaw) : undefined;
		let list = await loadComparisons(db, event.id, includeSuperseded);
		if (viewer.role === "judge") list = list.filter((x) => x.judgeId === viewer.judgeId);
		list = [...list].sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
		if (limit !== undefined) list = list.slice(0, Math.max(0, limit));
		return c.json(list);
	});

	// ─── Rankings + diagnostics ──────────────────────────────────────────

	app.get("/api/events/:slug/rankings", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		const viewer = c.get("viewer");
		const allowed =
			viewer.role === "organizer" || event.results_public === 1 || event.phase === "published";
		if (!allowed) {
			throw ApiError.forbidden(
				"Rankings are not public yet — results are published at the awards ceremony",
			);
		}
		const trackId = c.req.query("trackId") || undefined;
		const safeTrack = (trackId ?? "all").replace(/[^a-zA-Z0-9_-]/g, "_");
		const etag = `"rank-v${event.version}-${safeTrack}-${viewer.role}"`;
		c.header("ETag", etag);
		c.header("Cache-Control", "private, max-age=0, must-revalidate");
		if (etagMatches(c.req.header("if-none-match"), etag)) {
			return c.body(null, 304);
		}
		const loaded = await loadRankingsCached(db, event, trackId);
		c.header("X-ShipJam-Cache", loaded.cache);
		c.header("X-ShipJam-Compute-Ms", loaded.computeMs.toFixed(2));
		return c.json(loaded.result);
	});

	app.get("/api/events/:slug/diagnostics", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		if (c.get("viewer").role !== "organizer") {
			throw ApiError.forbidden("Only organizers can view diagnostics");
		}
		const [loaded, projects, judges, comparisons] = await Promise.all([
			loadRankingsCached(db, event),
			loadProjects(db, event.id),
			loadJudges(db, event.id),
			loadComparisons(db, event.id, true),
		]);
		const report = analyzeJudging({
			projects,
			judges: judges.map(toJudgeRecord),
			comparisons,
			ratings: loaded.result,
		});
		return c.json(report);
	});
}
