import type { Context } from "hono";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { ApiError } from "../core/api";
import { resolveViewer } from "./auth/session";
import { ensureDatabase } from "./db/bootstrap";
import { getEventRowBySlug } from "./db/rows";
import { mapError } from "./http/errors";
import { applySecurityHeaders, csrfGuard, HTML_CSP, securityHeaders } from "./http/security";
import { registerAudienceRoutes } from "./routes/audience";
import { registerEventRoutes } from "./routes/events";
import { registerJudgingRoutes } from "./routes/judging";
import { registerProjectRoutes } from "./routes/projects";
import { registerUploadRoutes } from "./routes/uploads";
import type { AppEnv } from "./types";

export type { Env } from "./types";

const app = new Hono<AppEnv>();

app.use("*", securityHeaders);

/** Every data route needs D1; without it the Worker stays in Demo Mode and returns 503. */
const requireDatabase = createMiddleware<AppEnv>(async (c, next) => {
	const db = c.env.DB;
	if (!db) {
		throw new ApiError(503, "d1_not_bound", "D1 database is not attached");
	}
	await ensureDatabase(db);
	c.set("db", db);
	await next();
});
app.use("/api/events", requireDatabase);
app.use("/api/events/*", requireDatabase);

// CSRF / content-type / body-size guard for every mutating API route.
app.use("/api/*", csrfGuard);

/** Loads the event (by slug) and the viewer session scoped strictly to that event. */
const loadEventContext = createMiddleware<AppEnv>(async (c, next) => {
	const db = c.get("db");
	const slug = c.req.param("slug");
	if (!slug) throw ApiError.notFound("Event not found");
	const event = await getEventRowBySlug(db, slug);
	if (!event) throw ApiError.notFound(`Event not found: ${slug}`);
	c.set("event", event);
	c.set("viewer", await resolveViewer(c, db, event));
	await next();
});
app.use("/api/events/:slug", loadEventContext);
app.use("/api/events/:slug/*", loadEventContext);

registerEventRoutes(app);
registerProjectRoutes(app);
registerJudgingRoutes(app);
registerAudienceRoutes(app);
registerUploadRoutes(app);

app.all("/api/*", (c) => c.json({ error: "Not found", code: "not_found" }, 404));

/**
 * Static assets + SPA fallback. HTML documents get the strict CSP and frame
 * protections; hashed JS/CSS/font assets pass through with their original
 * Content-Type and Cache-Control untouched.
 */
app.all("*", async (c) => {
	const res = await c.env.ASSETS.fetch(c.req.raw);
	const headers = new Headers(res.headers);
	const contentType = (headers.get("content-type") ?? "").toLowerCase();
	if (contentType.includes("text/html")) {
		headers.set("Content-Security-Policy", HTML_CSP);
		headers.set("X-Content-Type-Options", "nosniff");
		headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
		headers.set("X-Frame-Options", "DENY");
	}
	const record: Record<string, string> = {};
	headers.forEach((value, key) => {
		record[key] = value;
	});
	return c.body(res.body as unknown as ReadableStream, res.status as ContentfulStatusCode, record);
});

function errorResponse(c: Context<AppEnv>, status: number, body: unknown) {
	const res = c.json(body as object, status as ContentfulStatusCode);
	applySecurityHeaders(res.headers);
	res.headers.set("Cache-Control", "no-store");
	return res;
}

app.onError((err, c) => {
	const mapped = mapError(err);
	if (mapped.status >= 500) {
		// Never leak SQLite details or stack traces to clients.
		console.error("Unhandled error", err instanceof Error ? err.message : String(err));
	}
	return errorResponse(c, mapped.status, mapped.body);
});

export default app;
