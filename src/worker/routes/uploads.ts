/**
 * Optional R2-backed project image uploads.
 *
 * - `POST /api/events/:slug/projects/:projectId/image` — raw image body (PNG,
 *   JPEG or WebP sniffed from magic bytes, max 5 MB), owner team while
 *   registration|submissions, or organizer.
 * - `GET /api/uploads/:key{.+}` — serves stored images with the verified MIME
 *   type, `nosniff`, a sandbox CSP and immutable caching.
 *
 * Everything returns 503 `r2_not_bound` when the `UPLOADS` bucket is absent.
 */
import type { Hono } from "hono";
import { ApiError } from "../../core/api";
import { randomId } from "../auth/crypto";
import { buildAuditStatement, bumpEventStatement, loadProjectById } from "../db/rows";
import {
	detectImageMime,
	isValidUploadKey,
	MAX_IMAGE_BYTES,
	mimeForKey,
	UPLOAD_CACHE_CONTROL,
	UPLOAD_CSP,
	uploadUrlForKey,
} from "../integrations/r2";
import type { AppEnv } from "../types";

function r2NotBound(): never {
	throw new ApiError(503, "r2_not_bound", "R2 image storage is not attached");
}

export function registerUploadRoutes(app: Hono<AppEnv>): void {
	app.post("/api/events/:slug/projects/:projectId/image", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		const viewer = c.get("viewer");
		const projectId = c.req.param("projectId");
		if (viewer.role !== "team" && viewer.role !== "organizer") {
			throw ApiError.forbidden("Requires role: team or organizer");
		}
		const project = await loadProjectById(db, event.id, projectId);
		if (!project) throw ApiError.notFound("Project not found");
		if (viewer.role === "team") {
			if (viewer.teamProjectId !== projectId) {
				throw ApiError.forbidden("You can only modify your own team's project");
			}
			if (event.phase !== "registration" && event.phase !== "submissions") {
				throw ApiError.phaseLocked(`Projects are locked in phase "${event.phase}"`);
			}
		}

		const uploads = c.env.UPLOADS;
		if (!uploads) r2NotBound();

		const declared = Number(c.req.header("content-length") ?? "0");
		if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) {
			throw new ApiError(413, "payload_too_large", "Image exceeds the 5 MB limit");
		}
		const buffer = await c.req.arrayBuffer();
		const bytes = new Uint8Array(buffer);
		if (bytes.byteLength === 0) throw ApiError.badRequest("Image body is empty");
		if (bytes.byteLength > MAX_IMAGE_BYTES) {
			throw new ApiError(413, "payload_too_large", "Image exceeds the 5 MB limit");
		}
		const detected = detectImageMime(bytes);
		if (!detected) {
			throw new ApiError(
				415,
				"unsupported_media_type",
				"Only PNG, JPEG and WebP images are supported",
			);
		}

		const key = `events/${event.id}/${projectId}/${randomId("img")}.${detected.ext}`;
		await uploads.put(key, bytes, { httpMetadata: { contentType: detected.mime } });

		const now = new Date().toISOString();
		const imageUrl = uploadUrlForKey(key);
		await db.batch([
			db
				.prepare(
					"UPDATE projects SET image_key = ?, image_url = ?, updated_at = ? WHERE event_id = ? AND id = ?",
				)
				.bind(key, imageUrl, now, event.id, projectId),
			buildAuditStatement(db, {
				id: randomId("aud"),
				eventId: event.id,
				actorUserId: viewer.userId,
				actorRole: viewer.role,
				action: "project.image_uploaded",
				targetType: "project",
				targetId: projectId,
				detail: `Uploaded ${detected.mime}`,
				createdAt: now,
			}),
			bumpEventStatement(db, event.id, now),
		]);

		const record = await loadProjectById(db, event.id, projectId);
		if (!record) throw new Error("Project missing after image upload");
		return c.json(record);
	});

	app.get("/api/uploads/:key{.+}", async (c) => {
		const key = c.req.param("key");
		const uploads = c.env.UPLOADS;
		if (!uploads) r2NotBound();
		const mime = mimeForKey(key);
		if (!mime || !isValidUploadKey(key)) throw ApiError.notFound("Upload not found");
		const object = await uploads.get(key);
		if (!object) throw ApiError.notFound("Upload not found");
		return c.body(object.body as unknown as ReadableStream, 200, {
			"Content-Type": mime,
			"X-Content-Type-Options": "nosniff",
			"Content-Security-Policy": UPLOAD_CSP,
			"Cache-Control": UPLOAD_CACHE_CONTROL,
		});
	});
}
