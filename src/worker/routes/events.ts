/**
 * System + event lifecycle + auth/demo-session routes.
 */
import type { Hono } from "hono";
import type {
	CreateEventInput,
	EventDetail,
	EventSummary,
	FloorZone,
	SessionInfo,
	TrackInfo,
	UserRole,
} from "../../core/api";
import { ApiError } from "../../core/api";
import { eventCreateInputSchema, eventSlugSchema } from "../../core/schemas";
import type { EventPhase, ScoringMode } from "../../core/types";
import { NORTHSTAR_SLUG } from "../../seed/northstar2026";
import { hashPassword, randomId, randomToken, sha256Hex, verifyPassword } from "../auth/crypto";
import {
	clearSessionCookie,
	guestViewer,
	issueSession,
	revokeCurrentSession,
	viewerForUserId,
} from "../auth/session";
import { resetNorthstarSeed } from "../db/bootstrap";
import {
	buildAuditStatement,
	getEventCounts,
	getEventRowById,
	getEventRowBySlug,
	loadEventBundleParts,
	loadJudgeById,
	mapEventSummary,
} from "../db/rows";
import { enforceRateLimit, readJson } from "../http/security";
import { notifyDiscordPhaseChange, runInBackground } from "../integrations/discord";
import type { AppEnv, Viewer } from "../types";

const PHASES: EventPhase[] = [
	"registration",
	"submissions",
	"judging",
	"deliberation",
	"published",
];
const ZONE_KINDS = new Set(["stage", "check-in", "track", "food", "other"]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

async function detailFor(db: D1Database, eventId: string): Promise<EventDetail> {
	const row = await getEventRowById(db, eventId);
	if (!row) throw ApiError.notFound("Event not found");
	const parts = await loadEventBundleParts(db, row);
	return parts.event;
}

function auditEvent(
	viewer: Viewer,
	session?: SessionInfo,
): { actorUserId: string | null; actorRole: UserRole } {
	return {
		actorUserId: viewer.userId,
		actorRole: session?.role ?? viewer.role,
	};
}

export function registerEventRoutes(app: Hono<AppEnv>): void {
	// ─── System ──────────────────────────────────────────────────────────

	app.get("/api/system/status", (c) => {
		const env = c.env;
		return c.json({
			ok: true,
			service: "shipjam",
			mode: env.DB ? "d1" : "demo",
			integrations: {
				resend: Boolean(env.RESEND_API_KEY),
				discord: Boolean(env.DISCORD_WEBHOOK_URL),
				r2: Boolean(env.UPLOADS),
			},
			timestamp: new Date().toISOString(),
		});
	});

	app.get("/api/health", (c) =>
		c.json({
			ok: true,
			service: "shipjam",
			mode: c.env.DB ? "d1" : "demo",
			timestamp: new Date().toISOString(),
		}),
	);

	// ─── Event list / create ─────────────────────────────────────────────

	app.get("/api/events", async (c) => {
		const db = c.get("db");
		const res = await db.prepare("SELECT * FROM events ORDER BY created_at, slug").all();
		const rows = (res.results ?? []) as unknown as import("../db/rows").EventRow[];
		const summaries: EventSummary[] = await Promise.all(
			rows.map(async (row) => mapEventSummary(row, await getEventCounts(db, row.id))),
		);
		return c.json(summaries);
	});

	app.post("/api/events", async (c) => {
		const db = c.get("db");
		await enforceRateLimit(c, db, { scope: "createEvent", limit: 20, windowMs: 10 * 60_000 });
		const body = await readJson(c);

		const parsed = eventCreateInputSchema.safeParse(body);
		if (!parsed.success) {
			throw ApiError.badRequest(parsed.error.issues[0]?.message ?? "Invalid event input");
		}
		const slug = eventSlugSchema.parse(parsed.data.slug);

		const rawEmail = body.organizerEmail;
		const rawPassword = body.organizerPassword;
		const rawOrganizerName = body.organizerName;
		if (rawEmail !== undefined && typeof rawEmail !== "string") {
			throw ApiError.badRequest("organizerEmail must be a string");
		}
		if (rawPassword !== undefined && typeof rawPassword !== "string") {
			throw ApiError.badRequest("organizerPassword must be a string");
		}
		if ((rawEmail === undefined) !== (rawPassword === undefined)) {
			throw ApiError.badRequest("organizerEmail and organizerPassword must be provided together");
		}
		let organizerEmail: string | undefined;
		let organizerPassword: string | undefined;
		if (typeof rawEmail === "string" && typeof rawPassword === "string") {
			organizerEmail = rawEmail.trim().toLowerCase();
			organizerPassword = rawPassword;
			if (!EMAIL_RE.test(organizerEmail) || organizerEmail.length > 254) {
				throw ApiError.badRequest("Invalid organizer email");
			}
			if (organizerPassword.length < 10 || organizerPassword.length > 200) {
				throw ApiError.badRequest("Organizer password must be 10–200 characters");
			}
		}
		if (
			rawOrganizerName !== undefined &&
			(typeof rawOrganizerName !== "string" || !rawOrganizerName.trim())
		) {
			throw ApiError.badRequest("Invalid organizerName");
		}
		const organizerName =
			typeof rawOrganizerName === "string" ? rawOrganizerName.trim().slice(0, 120) : "Organizer";

		const rawTracks = body.tracks;
		const tracksInput: Array<{ name: string; color: string; sponsor?: string }> = [];
		if (rawTracks !== undefined) {
			if (!Array.isArray(rawTracks) || rawTracks.length > 12) {
				throw ApiError.badRequest("tracks must be an array of at most 12 entries");
			}
			for (const t of rawTracks) {
				if (!isRecord(t) || typeof t.name !== "string" || !t.name.trim() || t.name.trim().length > 80) {
					throw ApiError.badRequest("Invalid track name");
				}
				const name = t.name.trim();
				if (tracksInput.some((x) => x.name.toLowerCase() === name.toLowerCase())) {
					throw ApiError.badRequest(`Duplicate track name: ${name}`);
				}
				const color =
					typeof t.color === "string" && /^#[0-9a-fA-F]{6}$/.test(t.color) ? t.color : "#6B7280";
				const sponsor =
					typeof t.sponsor === "string" && t.sponsor.trim() ? t.sponsor.trim().slice(0, 80) : undefined;
				tracksInput.push({ name, color, sponsor });
			}
		}
		if (tracksInput.length === 0) tracksInput.push({ name: "General", color: "#6B7280" });

		const resultsPublic = body.resultsPublic ?? false;
		const audienceEnabled = body.audienceEnabled ?? true;
		const audienceMaxPicks = body.audienceMaxPicks ?? 3;
		if (typeof resultsPublic !== "boolean" || typeof audienceEnabled !== "boolean") {
			throw ApiError.badRequest("resultsPublic and audienceEnabled must be booleans");
		}
		if (
			!Number.isInteger(audienceMaxPicks) ||
			(audienceMaxPicks as number) < 1 ||
			(audienceMaxPicks as number) > 10
		) {
			throw ApiError.badRequest("audienceMaxPicks must be an integer 1..10");
		}

		const existing = await getEventRowBySlug(db, slug);
		if (existing) throw ApiError.conflict(`Event slug already exists: ${slug}`);

		const now = new Date().toISOString();
		const eventId = randomId("evt");
		const organizerId = randomId("org");
		const passwordHash =
			organizerEmail && organizerPassword ? await hashPassword(organizerPassword) : null;

		const tracks: TrackInfo[] = tracksInput.map((t, i) => ({
			id: `${slug}-t${i + 1}`,
			eventId,
			name: t.name,
			color: t.color,
			sponsor: t.sponsor,
		}));
		const recoveryToken = randomToken(32);
		const recoveryHash = await sha256Hex(recoveryToken);
		const recoveryInviteId = randomId("inv");
		const recoveryExpiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();

		const statements: D1PreparedStatement[] = [
			db
				.prepare(
					`INSERT INTO events
					 (id, slug, title, description, phase, scoring_mode, audience_enabled, audience_max_picks,
					  results_public, version, floor_layout_json, is_demo, created_at, updated_at)
					 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, ?, ?)`,
				)
				.bind(
					eventId,
					slug,
					parsed.data.name.trim(),
					parsed.data.description ?? null,
					parsed.data.phase ?? "registration",
					parsed.data.scoringMode ?? "pairwise",
					audienceEnabled ? 1 : 0,
					audienceMaxPicks,
					resultsPublic ? 1 : 0,
					JSON.stringify({ width: 1000, height: 600, zones: [] }),
					now,
					now,
				),
			...tracks.map((t, i) =>
				db
					.prepare(
						`INSERT INTO tracks (id, event_id, name, color, sponsor_name, max_winners, sort_order)
						 VALUES (?, ?, ?, ?, ?, 1, ?)`,
					)
					.bind(t.id, eventId, t.name, t.color, t.sponsor ?? null, i),
			),
			db
				.prepare(
					`INSERT INTO users
					 (id, event_id, role, display_name, email, password_hash, coi_tags_json, track_scope_json,
					  excluded_project_ids_json, max_pairs, checked_in, created_at)
					 VALUES (?, ?, 'organizer', ?, ?, ?, '[]', '[]', '[]', NULL, 1, ?)`,
				)
				.bind(organizerId, eventId, organizerName, organizerEmail ?? null, passwordHash, now),
			db
				.prepare(
					`INSERT INTO invites
					 (id, event_id, role, token_hash, label, track_scope_json, project_id, judge_id, max_uses, uses,
					  expires_at, created_at)
					 VALUES (?, ?, 'organizer', ?, 'Organizer recovery', '[]', NULL, NULL, 1, 0, ?, ?)`,
				)
				.bind(recoveryInviteId, eventId, recoveryHash, recoveryExpiresAt, now),
			buildAuditStatement(db, {
				id: randomId("aud"),
				eventId,
				actorUserId: organizerId,
				actorRole: "organizer",
				action: "event.created",
				targetType: "event",
				targetId: eventId,
				detail: `${parsed.data.name.trim()} created`,
				createdAt: now,
			}),
		];
		await db.batch(statements);

		const eventRow = await getEventRowById(db, eventId);
		if (!eventRow) throw new Error("Event row missing after insert");
		await issueSession(c, db, eventRow, organizerId, now);
		const detail = await detailFor(db, eventId);
		return c.json({ ...detail, recoveryToken }, 201);
	});

	// ─── Event-scoped routes (c.get("event") + c.get("viewer") set by middleware) ──

	app.get("/api/events/:slug", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		const viewer = c.get("viewer");
		const isOrg = viewer.role === "organizer";
		const roleScope = isOrg
			? "organizer"
			: viewer.role === "team"
				? `team-${viewer.teamProjectId ?? "none"}`
				: viewer.role;
		const etag = `"v${event.version}-${roleScope}"`;

		const ifNoneMatch = c.req.header("if-none-match");
		const ifVersionRaw = c.req.query("ifVersion");
		const ifVersion =
			ifVersionRaw !== undefined && /^\d+$/.test(ifVersionRaw) ? Number(ifVersionRaw) : undefined;
		const etagMatches =
			ifNoneMatch
				?.split(",")
				.map((s) => s.trim())
				.some((candidate) => candidate === "*" || candidate === etag || candidate === `W/${etag}`) ??
			false;
		c.header("ETag", etag);
		c.header("Cache-Control", "private, max-age=0, must-revalidate");
		if (etagMatches || (ifVersion !== undefined && ifVersion === event.version)) {
			return c.body(null, 304);
		}

		const parts = await loadEventBundleParts(db, event);
		const projects = parts.projects.map((p) => {
			const canSeeCoi = isOrg || (viewer.role === "team" && viewer.teamProjectId === p.id);
			if (canSeeCoi) return { ...p, coiTags: [...(p.coiTags ?? [])] };
			const { coiTags: _hidden, ...rest } = p;
			return rest;
		});
		const judges = parts.judges.map((j) => {
			const out: import("../../core/api").SanitizedJudge = {
				id: j.id,
				name: j.name,
				trackIds: [...j.trackIds],
				checkedIn: j.checkedIn,
				maxPairs: j.maxPairs,
			};
			if (isOrg) {
				out.email = j.email;
				out.coiTags = [...j.coiTags];
				out.excludedProjectIds = [...j.excludedProjectIds];
			}
			return out;
		});
		const coverage = computeCoverage(parts.projects, parts.comparisons);
		return c.json({
			event: parts.event,
			projects,
			judges,
			stats: {
				projectCount: parts.projects.length,
				judgeCount: parts.judges.length,
				comparisonCount: parts.comparisons.length,
				trackCount: parts.tracks.length,
				meanExposure: coverage.meanExposure,
				minExposure: coverage.minExposure,
				maxExposure: coverage.maxExposure,
				coverageRatio: coverage.coverageRatio,
			},
			serverVersion: event.version,
		});
	});

	app.patch("/api/events/:slug/phase", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		const viewer = c.get("viewer");
		if (viewer.role !== "organizer") throw ApiError.forbidden("Only organizers can change the phase");
		const body = await readJson(c);
		const phase = body.phase;
		if (typeof phase !== "string" || !PHASES.includes(phase as EventPhase)) {
			throw ApiError.badRequest("Invalid phase");
		}
		const now = new Date().toISOString();
		await db.batch([
			db
				.prepare("UPDATE events SET phase = ?, version = version + 1, updated_at = ? WHERE id = ?")
				.bind(phase, now, event.id),
			buildAuditStatement(db, {
				id: randomId("aud"),
				eventId: event.id,
				...auditEvent(viewer),
				action: "event.phase_changed",
				targetType: "event",
				targetId: event.id,
				detail: `${event.phase} -> ${phase}`,
				createdAt: now,
			}),
		]);
		const detail = await detailFor(db, event.id);
		// Optional Discord webhook: fire-and-forget, never blocks or fails the phase change.
		let origin = "";
		try {
			origin = new URL(c.req.url).origin;
		} catch {
			origin = "";
		}
		runInBackground(
			c,
			notifyDiscordPhaseChange(c.env, {
				eventTitle: event.title,
				slug: event.slug,
				phase,
				origin,
			}),
		);
		return c.json(detail);
	});

	app.patch("/api/events/:slug/settings", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		const viewer = c.get("viewer");
		if (viewer.role !== "organizer") throw ApiError.forbidden("Only organizers can change settings");
		const body = await readJson(c);

		let title = event.title;
		if (body.name !== undefined) {
			if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 200) {
				throw ApiError.badRequest("Invalid name");
			}
			title = body.name.trim();
		}
		let description = event.description;
		if (body.description !== undefined) {
			if (typeof body.description !== "string" || body.description.length > 5000) {
				throw ApiError.badRequest("Invalid description");
			}
			description = body.description;
		}
		let scoringMode: ScoringMode = event.scoring_mode;
		if (body.scoringMode !== undefined) {
			if (body.scoringMode !== "pairwise" && body.scoringMode !== "hybrid") {
				throw ApiError.badRequest("Invalid scoringMode");
			}
			scoringMode = body.scoringMode;
		}
		let resultsPublic = event.results_public === 1;
		if (body.resultsPublic !== undefined) {
			if (typeof body.resultsPublic !== "boolean")
				throw ApiError.badRequest("resultsPublic must be a boolean");
			resultsPublic = body.resultsPublic;
		}
		let audienceEnabled = event.audience_enabled === 1;
		if (body.audienceEnabled !== undefined) {
			if (typeof body.audienceEnabled !== "boolean") {
				throw ApiError.badRequest("audienceEnabled must be a boolean");
			}
			audienceEnabled = body.audienceEnabled;
		}
		let audienceMaxPicks = event.audience_max_picks;
		if (body.audienceMaxPicks !== undefined) {
			if (
				typeof body.audienceMaxPicks !== "number" ||
				!Number.isInteger(body.audienceMaxPicks) ||
				body.audienceMaxPicks < 1 ||
				body.audienceMaxPicks > 10
			) {
				throw ApiError.badRequest("audienceMaxPicks must be an integer 1..10");
			}
			audienceMaxPicks = body.audienceMaxPicks;
		}

		const now = new Date().toISOString();
		await db.batch([
			db
				.prepare(
					`UPDATE events SET title = ?, description = ?, scoring_mode = ?, results_public = ?, audience_enabled = ?,
					 audience_max_picks = ?, version = version + 1, updated_at = ? WHERE id = ?`,
				)
				.bind(
					title,
					description,
					scoringMode,
					resultsPublic ? 1 : 0,
					audienceEnabled ? 1 : 0,
					audienceMaxPicks,
					now,
					event.id,
				),
			buildAuditStatement(db, {
				id: randomId("aud"),
				eventId: event.id,
				...auditEvent(viewer),
				action: "event.settings_updated",
				targetType: "event",
				targetId: event.id,
				createdAt: now,
			}),
		]);
		return c.json(await detailFor(db, event.id));
	});

	app.put("/api/events/:slug/floor-layout", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		const viewer = c.get("viewer");
		if (viewer.role !== "organizer")
			throw ApiError.forbidden("Only organizers can change the floor layout");
		const body = await readJson(c);
		if (body.width !== 1000 || body.height !== 600) {
			throw ApiError.badRequest("Floor layout must be 1000x600");
		}
		if (!Array.isArray(body.zones) || body.zones.length > 100) {
			throw ApiError.badRequest("zones must be an array of at most 100 entries");
		}
		const zones: FloorZone[] = [];
		for (const z of body.zones) {
			if (!isRecord(z)) throw ApiError.badRequest("Invalid zone");
			const { id, label, kind, x, y, width, height, trackId } = z;
			if (typeof id !== "string" || !id || id.length > 64)
				throw ApiError.badRequest("Invalid zone id");
			if (typeof label !== "string" || !label.trim() || label.length > 120) {
				throw ApiError.badRequest("Invalid zone label");
			}
			if (typeof kind !== "string" || !ZONE_KINDS.has(kind))
				throw ApiError.badRequest("Invalid zone kind");
			const nums = [x, y, width, height];
			if (nums.some((n) => typeof n !== "number" || !Number.isFinite(n) || n < 0)) {
				throw ApiError.badRequest("Invalid zone bounds");
			}
			const [zx, zy, zw, zh] = nums as number[];
			if ((zx as number) + (zw as number) > 1000 || (zy as number) + (zh as number) > 600) {
				throw ApiError.badRequest("Zone exceeds room bounds");
			}
			const zone: FloorZone = {
				id,
				label: label.trim(),
				kind: kind as FloorZone["kind"],
				x: zx as number,
				y: zy as number,
				width: zw as number,
				height: zh as number,
			};
			if (typeof trackId === "string" && trackId) zone.trackId = trackId;
			zones.push(zone);
		}

		const now = new Date().toISOString();
		await db.batch([
			db
				.prepare(
					"UPDATE events SET floor_layout_json = ?, version = version + 1, updated_at = ? WHERE id = ?",
				)
				.bind(JSON.stringify({ width: 1000, height: 600, zones }), now, event.id),
			buildAuditStatement(db, {
				id: randomId("aud"),
				eventId: event.id,
				...auditEvent(viewer),
				action: "floor_layout.updated",
				targetType: "event",
				targetId: event.id,
				createdAt: now,
			}),
		]);
		return c.json(await detailFor(db, event.id));
	});

	app.post("/api/events/:slug/demo/reset", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		if (event.is_demo !== 1) throw ApiError.forbidden("Only demo events can be reset");
		if (event.slug !== NORTHSTAR_SLUG)
			throw ApiError.forbidden("Only the seeded demo event can be reset");
		await resetNorthstarSeed(db, event.id);
		clearSessionCookie(c);
		return c.json(await detailFor(db, event.id));
	});

	// ─── Session / auth ──────────────────────────────────────────────────

	app.get("/api/events/:slug/session", (c) => c.json(c.get("viewer").session));

	app.post("/api/events/:slug/demo/role", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		if (event.is_demo !== 1) {
			throw ApiError.forbidden("Role switching is only available for demo events");
		}
		const body = await readJson(c);
		const role = body.role;
		const actorId = body.actorId;
		if (typeof role !== "string" || !["public", "team", "judge", "organizer"].includes(role)) {
			throw ApiError.badRequest("Invalid role");
		}
		if (actorId !== undefined && typeof actorId !== "string")
			throw ApiError.badRequest("Invalid actorId");

		if (role === "public") {
			await revokeCurrentSession(c, db, event.id);
			return c.json(guestViewer(event).session);
		}

		const now = new Date().toISOString();
		let userId: string;
		if (role === "organizer") {
			const organizer = await db
				.prepare(
					"SELECT id FROM users WHERE event_id = ? AND role = 'organizer' ORDER BY rowid LIMIT 1",
				)
				.bind(event.id)
				.first<{ id: string }>();
			if (!organizer) throw ApiError.notFound("No organizer exists for this event");
			userId = organizer.id;
		} else if (role === "judge") {
			let judgeId: string | undefined;
			if (actorId) {
				const j = await loadJudgeById(db, event.id, actorId);
				if (j) judgeId = j.id;
			} else {
				const j = await db
					.prepare(
						"SELECT id FROM users WHERE event_id = ? AND role = 'judge' ORDER BY checked_in DESC, rowid LIMIT 1",
					)
					.bind(event.id)
					.first<{ id: string }>();
				judgeId = j?.id;
			}
			if (!judgeId) throw ApiError.notFound("No judges exist in this event");
			userId = judgeId;
		} else {
			let projectId: string | undefined;
			if (actorId) {
				const p = await db
					.prepare("SELECT id FROM projects WHERE event_id = ? AND id = ?")
					.bind(event.id, actorId)
					.first<{ id: string }>();
				if (p) projectId = p.id;
			} else {
				const p = await db
					.prepare("SELECT id FROM projects WHERE event_id = ? ORDER BY rowid LIMIT 1")
					.bind(event.id)
					.first<{ id: string }>();
				projectId = p?.id;
			}
			if (!projectId) throw ApiError.notFound("No projects exist in this event yet");
			const proj = await db
				.prepare("SELECT id, title, team_name FROM projects WHERE event_id = ? AND id = ?")
				.bind(event.id, projectId)
				.first<{ id: string; title: string; team_name: string | null }>();
			if (!proj) throw ApiError.notFound("Project not found");
			userId = `team-${proj.id}`;
			await db
				.prepare(
					`INSERT OR IGNORE INTO users
					 (id, event_id, role, display_name, email, password_hash, coi_tags_json, track_scope_json,
					  excluded_project_ids_json, max_pairs, checked_in, created_at)
					 VALUES (?, ?, 'team', ?, NULL, NULL, '[]', '[]', '[]', NULL, 0, ?)`,
				)
				.bind(userId, event.id, proj.team_name ?? proj.title, now)
				.run();
		}

		await issueSession(c, db, event, userId, now);
		const viewer = await viewerForUserId(db, event, userId);
		if (!viewer) throw new Error("Viewer missing after demo role switch");
		return c.json(viewer.session);
	});

	app.post("/api/events/:slug/auth/login", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		await enforceRateLimit(c, db, { scope: `login:${event.id}`, limit: 10, windowMs: 15 * 60_000 });
		const body = await readJson(c);
		if (
			typeof body.email !== "string" ||
			typeof body.password !== "string" ||
			body.email.length > 254 ||
			body.password.length > 200
		) {
			throw ApiError.unauthorized("Invalid email or password");
		}
		const email = body.email.trim().toLowerCase();
		const row = await db
			.prepare(
				`SELECT * FROM users
				 WHERE event_id = ? AND role = 'organizer' AND lower(email) = ? AND password_hash IS NOT NULL
				 LIMIT 1`,
			)
			.bind(event.id, email)
			.first<import("../db/rows").UserRow>();
		let ok = false;
		if (row?.password_hash) ok = await verifyPassword(body.password, row.password_hash);
		if (!row || !ok) throw ApiError.unauthorized("Invalid email or password");

		const now = new Date().toISOString();
		await issueSession(c, db, event, row.id, now);
		await buildAuditStatement(db, {
			id: randomId("aud"),
			eventId: event.id,
			actorUserId: row.id,
			actorRole: "organizer",
			action: "auth.login",
			targetType: "user",
			targetId: row.id,
			createdAt: now,
		}).run();
		const viewer = await viewerForUserId(db, event, row.id);
		if (!viewer) throw new Error("Viewer missing after login");
		return c.json(viewer.session);
	});

	app.post("/api/events/:slug/auth/redeem", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		await enforceRateLimit(c, db, { scope: `redeem:${event.id}`, limit: 10, windowMs: 15 * 60_000 });
		const body = await readJson(c);
		if (typeof body.token !== "string" || body.token.length < 16 || body.token.length > 256) {
			throw ApiError.notFound("Invite not found");
		}
		const tokenHash = await sha256Hex(body.token);
		const invite = await db
			.prepare("SELECT * FROM invites WHERE token_hash = ? AND event_id = ? LIMIT 1")
			.bind(tokenHash, event.id)
			.first<import("../db/rows").InviteRow>();
		if (!invite) throw ApiError.notFound("Invite not found");
		const now = new Date().toISOString();
		if (invite.expires_at && invite.expires_at <= now) {
			throw ApiError.forbidden("Invite has expired");
		}
		if (invite.uses >= invite.max_uses) throw ApiError.conflict("Invite has already been used");

		const consumed = await db
			.prepare(
				`UPDATE invites SET uses = uses + 1
				 WHERE id = ? AND uses < max_uses AND (expires_at IS NULL OR expires_at > ?)`,
			)
			.bind(invite.id, now)
			.run();
		if ((consumed.meta.changes ?? 0) !== 1) throw ApiError.conflict("Invite has already been used");

		let userId: string;
		const statements: D1PreparedStatement[] = [];
		if (invite.role === "organizer") {
			const existing = await db
				.prepare(
					"SELECT id FROM users WHERE event_id = ? AND role = 'organizer' ORDER BY rowid LIMIT 1",
				)
				.bind(event.id)
				.first<{ id: string }>();
			if (existing) {
				userId = existing.id;
			} else {
				userId = randomId("org");
				statements.push(
					db
						.prepare(
							`INSERT INTO users
							 (id, event_id, role, display_name, email, password_hash, coi_tags_json, track_scope_json,
							  excluded_project_ids_json, max_pairs, checked_in, created_at)
							 VALUES (?, ?, 'organizer', ?, NULL, NULL, '[]', '[]', '[]', NULL, 1, ?)`,
						)
						.bind(userId, event.id, invite.label ?? "Organizer", now),
				);
			}
		} else if (invite.role === "judge") {
			let judgeId: string | undefined;
			if (invite.judge_id) {
				const j = await loadJudgeById(db, event.id, invite.judge_id);
				if (j) judgeId = j.id;
			}
			if (judgeId) {
				userId = judgeId;
			} else {
				userId = randomId("jdg");
				statements.push(
					db
						.prepare(
							`INSERT INTO users
							 (id, event_id, role, display_name, email, password_hash, coi_tags_json, track_scope_json,
							  excluded_project_ids_json, max_pairs, checked_in, created_at)
							 VALUES (?, ?, 'judge', ?, NULL, NULL, '[]', ?, '[]', NULL, 0, ?)`,
						)
						.bind(userId, event.id, invite.label ?? "Judge", invite.track_scope_json || "[]", now),
				);
			}
		} else {
			userId = randomId("tm");
			statements.push(
				db
					.prepare(
						`INSERT INTO users
						 (id, event_id, role, display_name, email, password_hash, coi_tags_json, track_scope_json,
						  excluded_project_ids_json, max_pairs, checked_in, created_at)
						 VALUES (?, ?, 'team', ?, NULL, NULL, '[]', '[]', '[]', NULL, 0, ?)`,
					)
					.bind(userId, event.id, invite.label ?? "Team", now),
			);
			if (invite.project_id) {
				statements.push(
					db
						.prepare(
							"UPDATE projects SET owner_user_id = ?, updated_at = ? WHERE id = ? AND event_id = ? AND owner_user_id IS NULL",
						)
						.bind(userId, now, invite.project_id, event.id),
				);
			}
		}

		statements.push(
			buildAuditStatement(db, {
				id: randomId("aud"),
				eventId: event.id,
				actorUserId: userId,
				actorRole: invite.role,
				action: "invite.redeemed",
				targetType: "invite",
				targetId: invite.id,
				createdAt: now,
			}),
			db
				.prepare("UPDATE events SET version = version + 1, updated_at = ? WHERE id = ?")
				.bind(now, event.id),
		);
		await db.batch(statements);
		await issueSession(c, db, event, userId, now);
		const viewer = await viewerForUserId(db, event, userId);
		if (!viewer) throw new Error("Viewer missing after invite redemption");
		return c.json(viewer.session);
	});

	app.post("/api/events/:slug/auth/logout", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		await revokeCurrentSession(c, db, event.id);
		return c.json({ ok: true });
	});
}

// Local imports kept at the bottom to avoid a cycle in the coverage helper.
import { computeCoverageStats } from "../../core/matchmaking";
import type { ComparisonRecord, ProjectRecord } from "../../core/types";

function computeCoverage(
	projects: readonly ProjectRecord[],
	comparisons: readonly ComparisonRecord[],
) {
	return computeCoverageStats(projects, comparisons);
}

export type { CreateEventInput, EventSummary };
