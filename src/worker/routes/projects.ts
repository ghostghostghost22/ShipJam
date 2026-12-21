/**
 * Project routes: team submission/edit/withdraw + organizer floor placement.
 */
import type { Hono } from "hono";
import type { ProjectInput, ProjectPatch } from "../../core/api";
import { ApiError } from "../../core/api";
import {
	normalizeCoiTags,
	projectInputSchema,
	safeHttpUrlSchema,
	safeImageUrlSchema,
} from "../../core/schemas";
import type { ProjectRecord } from "../../core/types";
import { randomId } from "../auth/crypto";
import type { ProjectRow } from "../db/rows";
import {
	buildAuditStatement,
	bumpEventStatement,
	loadProjectById,
	loadProjectTracks,
	loadTracks,
} from "../db/rows";
import { readJson } from "../http/security";
import type { AppEnv, Viewer } from "../types";

function bad(message: string): never {
	throw ApiError.badRequest(message);
}

function isValidUrl(value: string): boolean {
	return safeHttpUrlSchema.safeParse(value).success;
}

function parseTags(value: unknown, field: string, maxItems: number, maxLen: number): string[] {
	if (!Array.isArray(value) || value.length > maxItems)
		bad(`${field} must be an array of at most ${maxItems} strings`);
	const out: string[] = [];
	for (const item of value as unknown[]) {
		if (typeof item !== "string" || item.length > maxLen) bad(`Invalid entry in ${field}`);
		const trimmed = item.trim();
		if (trimmed) out.push(trimmed);
	}
	return out;
}

async function validateTrackIds(db: D1Database, eventId: string, raw: unknown): Promise<string[]> {
	if (!Array.isArray(raw) || raw.length > 8) bad("trackIds must be an array of at most 8 track ids");
	const known = new Set((await loadTracks(db, eventId)).map((t) => t.info.id));
	const out: string[] = [];
	for (const item of raw as unknown[]) {
		if (typeof item !== "string" || !known.has(item)) bad(`Unknown track: ${String(item)}`);
		if (!out.includes(item)) out.push(item);
	}
	return out;
}

function assertTeamPhase(phase: string): void {
	if (phase !== "registration" && phase !== "submissions") {
		throw ApiError.phaseLocked(`Projects are locked in phase "${phase}"`);
	}
}

function assertTeamOwnsProject(viewer: Viewer, projectId: string): void {
	if (viewer.role === "organizer") return;
	if (viewer.role !== "team" || viewer.teamProjectId !== projectId) {
		throw ApiError.forbidden("You can only modify your own team's project");
	}
}

export function registerProjectRoutes(app: Hono<AppEnv>): void {
	app.post("/api/events/:slug/projects", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		const viewer = c.get("viewer");
		if (viewer.role !== "team" && viewer.role !== "organizer") {
			throw ApiError.forbidden("Requires role: team or organizer");
		}
		assertTeamPhase(event.phase);
		const body = await readJson(c);

		const parsed = projectInputSchema.safeParse({ ...body, eventId: event.slug });
		if (!parsed.success) bad(parsed.error.issues[0]?.message ?? "Invalid project input");
		const title = parsed.data.title.trim();
		if (!title || title.length > 200) bad("Invalid title");
		if (body.tagline !== undefined) {
			if (typeof body.tagline !== "string" || body.tagline.length > 200) bad("Invalid tagline");
		}
		if (body.teamName !== undefined) {
			if (typeof body.teamName !== "string" || body.teamName.length > 120) bad("Invalid teamName");
		}
		if (body.tableCode !== undefined) {
			if (typeof body.tableCode !== "string" || !body.tableCode || body.tableCode.length > 16) {
				bad("Invalid tableCode");
			}
		}
		if (
			body.mapX !== undefined &&
			(typeof body.mapX !== "number" ||
				!Number.isFinite(body.mapX) ||
				body.mapX < 0 ||
				body.mapX > 1000)
		) {
			bad("mapX out of bounds");
		}
		if (
			body.mapY !== undefined &&
			(typeof body.mapY !== "number" ||
				!Number.isFinite(body.mapY) ||
				body.mapY < 0 ||
				body.mapY > 600)
		) {
			bad("mapY out of bounds");
		}

		let trackIds: string[] = [];
		if (body.trackIds !== undefined) trackIds = await validateTrackIds(db, event.id, body.trackIds);
		if (body.trackId !== undefined) {
			if (typeof body.trackId !== "string") bad("Invalid trackId");
			const known = new Set((await loadTracks(db, event.id)).map((t) => t.info.id));
			if (!known.has(body.trackId)) bad(`Unknown track: ${body.trackId}`);
			trackIds = [body.trackId, ...trackIds.filter((t) => t !== body.trackId)];
		}
		const techTags = body.techTags !== undefined ? parseTags(body.techTags, "techTags", 50, 40) : [];
		const teamMembers =
			body.teamMembers !== undefined ? parseTags(body.teamMembers, "teamMembers", 50, 120) : [];

		if (viewer.role === "team" && viewer.teamProjectId !== null) {
			throw ApiError.conflict("Your team already has a project — edit it instead of creating another");
		}

		const now = new Date().toISOString();
		const projectId = randomId("prj");
		const ownerUserId = viewer.role === "team" ? viewer.userId : null;
		const statements: D1PreparedStatement[] = [
			db
				.prepare(
					`INSERT INTO projects
					 (id, event_id, owner_user_id, title, tagline, team_name, description, demo_url, repo_url, image_url,
					  image_key, tech_tags_json, team_members_json, table_code, map_x, map_y, coi_tags_json, status,
					  created_at, updated_at)
					 VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
				)
				.bind(
					projectId,
					event.id,
					ownerUserId,
					title,
					body.tagline ?? null,
					body.teamName ?? null,
					parsed.data.description ?? null,
					parsed.data.url ?? null,
					parsed.data.imageUrl ?? null,
					JSON.stringify(techTags),
					JSON.stringify(teamMembers),
					body.tableCode ?? null,
					body.mapX ?? null,
					body.mapY ?? null,
					JSON.stringify(parsed.data.coiTags ?? []),
					now,
					now,
				),
			...trackIds.map((trackId) =>
				db
					.prepare("INSERT INTO project_tracks (project_id, track_id) VALUES (?, ?)")
					.bind(projectId, trackId),
			),
			buildAuditStatement(db, {
				id: randomId("aud"),
				eventId: event.id,
				actorUserId: viewer.userId,
				actorRole: viewer.role,
				action: "project.created",
				targetType: "project",
				targetId: projectId,
				detail: title,
				createdAt: now,
			}),
			bumpEventStatement(db, event.id, now),
		];
		await db.batch(statements);
		const record = await loadProjectById(db, event.id, projectId);
		if (!record) throw new Error("Project missing after insert");
		return c.json(record, 201);
	});

	app.patch("/api/events/:slug/projects/:projectId", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		const viewer = c.get("viewer");
		const projectId = c.req.param("projectId");
		if (viewer.role !== "team" && viewer.role !== "organizer") {
			throw ApiError.forbidden("Requires role: team or organizer");
		}
		const row = await db
			.prepare("SELECT * FROM projects WHERE event_id = ? AND id = ?")
			.bind(event.id, projectId)
			.first<ProjectRow>();
		if (!row) throw ApiError.notFound("Project not found");
		assertTeamOwnsProject(viewer, projectId);
		if (viewer.role === "team") assertTeamPhase(event.phase);

		const body = (await readJson(c)) as ProjectPatch & Record<string, unknown>;

		let title = row.title;
		if (body.title !== undefined) {
			if (typeof body.title !== "string" || !body.title.trim() || body.title.trim().length > 200) {
				bad("Invalid title");
			}
			title = body.title.trim();
		}
		let tagline = row.tagline;
		if (body.tagline !== undefined) {
			if (typeof body.tagline !== "string" || body.tagline.length > 200) bad("Invalid tagline");
			tagline = body.tagline;
		}
		let description = row.description;
		if (body.description !== undefined) {
			if (typeof body.description !== "string" || body.description.length > 5000) {
				bad("Invalid description");
			}
			description = body.description;
		}
		let demoUrl = row.demo_url;
		if (body.url !== undefined) {
			if (body.url === null || body.url === "") demoUrl = null;
			else if (typeof body.url !== "string" || !isValidUrl(body.url))
				bad("url must be a valid http(s) URL");
			else demoUrl = body.url;
		}
		let imageUrl = row.image_url;
		if (body.imageUrl !== undefined) {
			if (body.imageUrl === null || body.imageUrl === "") imageUrl = null;
			else if (
				typeof body.imageUrl !== "string" ||
				!safeImageUrlSchema.safeParse(body.imageUrl).success
			) {
				bad("imageUrl must be a valid http(s) URL or an uploaded image path");
			} else imageUrl = body.imageUrl;
		}
		let teamName = row.team_name;
		if (body.teamName !== undefined) {
			if (typeof body.teamName !== "string" || body.teamName.length > 120) bad("Invalid teamName");
			teamName = body.teamName;
		}
		let techTagsJson = row.tech_tags_json;
		if (body.techTags !== undefined) {
			techTagsJson = JSON.stringify(parseTags(body.techTags, "techTags", 50, 40));
		}
		let teamMembersJson = row.team_members_json;
		if (body.teamMembers !== undefined) {
			teamMembersJson = JSON.stringify(parseTags(body.teamMembers, "teamMembers", 50, 120));
		}
		let coiTagsJson = row.coi_tags_json;
		if (body.coiTags !== undefined) {
			if (!Array.isArray(body.coiTags) || body.coiTags.length > 50) bad("coiTags must be an array");
			coiTagsJson = JSON.stringify(normalizeCoiTags(body.coiTags as string[]));
		}
		let status = row.status;
		if (body.status !== undefined) {
			if (body.status !== "active" && body.status !== "withdrawn") bad("Invalid status");
			status = body.status;
		}
		let tableCode = row.table_code;
		if (body.tableCode !== undefined) {
			if (typeof body.tableCode !== "string" || !body.tableCode || body.tableCode.length > 16) {
				bad("Invalid tableCode");
			}
			tableCode = body.tableCode;
		}
		let mapX = row.map_x;
		if (body.mapX !== undefined) {
			if (
				typeof body.mapX !== "number" ||
				!Number.isFinite(body.mapX) ||
				body.mapX < 0 ||
				body.mapX > 1000
			) {
				bad("mapX out of bounds");
			}
			mapX = body.mapX;
		}
		let mapY = row.map_y;
		if (body.mapY !== undefined) {
			if (
				typeof body.mapY !== "number" ||
				!Number.isFinite(body.mapY) ||
				body.mapY < 0 ||
				body.mapY > 600
			) {
				bad("mapY out of bounds");
			}
			mapY = body.mapY;
		}

		let tracksChanged = false;
		let trackIds: string[] | null = null;
		if (body.trackIds !== undefined) {
			trackIds = await validateTrackIds(db, event.id, body.trackIds);
			tracksChanged = true;
		}
		if (body.trackId !== undefined) {
			if (typeof body.trackId !== "string") bad("Invalid trackId");
			const known = new Set((await loadTracks(db, event.id)).map((t) => t.info.id));
			if (!known.has(body.trackId)) bad(`Unknown track: ${body.trackId}`);
			const base = trackIds ?? (await loadProjectTracks(db, projectId));
			trackIds = [body.trackId, ...base.filter((t) => t !== body.trackId)];
			tracksChanged = true;
		}

		const now = new Date().toISOString();
		const statements: D1PreparedStatement[] = [
			db
				.prepare(
					`UPDATE projects SET title = ?, tagline = ?, team_name = ?, description = ?, demo_url = ?, image_url = ?,
					 tech_tags_json = ?, team_members_json = ?, coi_tags_json = ?, status = ?, table_code = ?, map_x = ?,
					 map_y = ?, updated_at = ? WHERE event_id = ? AND id = ?`,
				)
				.bind(
					title,
					tagline,
					teamName,
					description,
					demoUrl,
					imageUrl,
					techTagsJson,
					teamMembersJson,
					coiTagsJson,
					status,
					tableCode,
					mapX,
					mapY,
					now,
					event.id,
					projectId,
				),
		];
		if (tracksChanged && trackIds) {
			statements.push(db.prepare("DELETE FROM project_tracks WHERE project_id = ?").bind(projectId));
			for (const t of trackIds) {
				statements.push(
					db
						.prepare("INSERT INTO project_tracks (project_id, track_id) VALUES (?, ?)")
						.bind(projectId, t),
				);
			}
		}
		statements.push(
			buildAuditStatement(db, {
				id: randomId("aud"),
				eventId: event.id,
				actorUserId: viewer.userId,
				actorRole: viewer.role,
				action: "project.updated",
				targetType: "project",
				targetId: projectId,
				detail: title,
				createdAt: now,
			}),
			bumpEventStatement(db, event.id, now),
		);
		await db.batch(statements);
		const record = await loadProjectById(db, event.id, projectId);
		if (!record) throw new Error("Project missing after update");
		return c.json(record);
	});

	app.post("/api/events/:slug/projects/:projectId/withdraw", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		const viewer = c.get("viewer");
		const projectId = c.req.param("projectId");
		if (viewer.role !== "team" && viewer.role !== "organizer") {
			throw ApiError.forbidden("Requires role: team or organizer");
		}
		const row = await db
			.prepare("SELECT * FROM projects WHERE event_id = ? AND id = ?")
			.bind(event.id, projectId)
			.first<ProjectRow>();
		if (!row) throw ApiError.notFound("Project not found");
		assertTeamOwnsProject(viewer, projectId);
		if (viewer.role === "team") assertTeamPhase(event.phase);
		if (row.status === "withdrawn") throw ApiError.conflict("Project already withdrawn");

		const now = new Date().toISOString();
		await db.batch([
			db
				.prepare(
					"UPDATE projects SET status = 'withdrawn', updated_at = ? WHERE event_id = ? AND id = ?",
				)
				.bind(now, event.id, projectId),
			buildAuditStatement(db, {
				id: randomId("aud"),
				eventId: event.id,
				actorUserId: viewer.userId,
				actorRole: viewer.role,
				action: "project.withdrawn",
				targetType: "project",
				targetId: projectId,
				detail: row.title,
				createdAt: now,
			}),
			bumpEventStatement(db, event.id, now),
		]);
		const record: ProjectRecord | null = await loadProjectById(db, event.id, projectId);
		if (!record) throw new Error("Project missing after withdraw");
		return c.json(record);
	});

	app.put("/api/events/:slug/projects/:projectId/position", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		const viewer = c.get("viewer");
		if (viewer.role !== "organizer") throw ApiError.forbidden("Only organizers can move tables");
		const projectId = c.req.param("projectId");
		const row = await db
			.prepare("SELECT id, table_code FROM projects WHERE event_id = ? AND id = ?")
			.bind(event.id, projectId)
			.first<{ id: string; table_code: string | null }>();
		if (!row) throw ApiError.notFound("Project not found");
		const body = await readJson(c);
		const { mapX, mapY, tableCode } = body;
		if (
			typeof mapX !== "number" ||
			typeof mapY !== "number" ||
			!Number.isFinite(mapX) ||
			!Number.isFinite(mapY) ||
			mapX < 0 ||
			mapX > 1000 ||
			mapY < 0 ||
			mapY > 600
		) {
			bad("Position out of room bounds (0..1000 x 0..600)");
		}
		let nextTable = row.table_code;
		if (tableCode !== undefined) {
			if (typeof tableCode !== "string" || !tableCode || tableCode.length > 16)
				bad("Invalid tableCode");
			nextTable = tableCode;
		}
		const now = new Date().toISOString();
		await db.batch([
			db
				.prepare(
					"UPDATE projects SET table_code = ?, map_x = ?, map_y = ?, updated_at = ? WHERE event_id = ? AND id = ?",
				)
				.bind(nextTable, Math.round(mapX), Math.round(mapY), now, event.id, projectId),
			buildAuditStatement(db, {
				id: randomId("aud"),
				eventId: event.id,
				actorUserId: viewer.userId,
				actorRole: viewer.role,
				action: "project.position_updated",
				targetType: "project",
				targetId: projectId,
				createdAt: now,
			}),
			bumpEventStatement(db, event.id, now),
		]);
		const record = await loadProjectById(db, event.id, projectId);
		if (!record) throw new Error("Project missing after position update");
		return c.json(record);
	});
}

export type { ProjectInput };
