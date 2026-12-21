/**
 * Security middleware + helpers: headers, CSRF/content-type/size guards,
 * JSON body reader, and D1-backed sliding-window rate limiting.
 */
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { ApiError } from "../../core/api";
import { sha256Hex } from "../auth/crypto";
import { MAX_IMAGE_BYTES } from "../integrations/r2";
import type { AppEnv } from "../types";

export const MAX_JSON_BYTES = 64 * 1024;

export const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** Strict CSP for SPA HTML documents (no inline scripts; bundled styles/fonts only). */
export const HTML_CSP =
	"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' https: data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'";

/** `POST /api/events/:slug/projects/:projectId/image` — the only raw-binary upload route. */
const IMAGE_UPLOAD_PATH_RE = /^\/api\/events\/[^/]+\/projects\/[^/]+\/image$/;

export function applySecurityHeaders(headers: Headers): void {
	headers.set("X-Content-Type-Options", "nosniff");
	headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
	headers.set("X-Frame-Options", "DENY");
	if (!headers.has("Cache-Control")) headers.set("Cache-Control", "no-store");
}

export const securityHeaders = createMiddleware<AppEnv>(async (c, next) => {
	c.header("X-Content-Type-Options", "nosniff");
	c.header("Referrer-Policy", "strict-origin-when-cross-origin");
	c.header("X-Frame-Options", "DENY");
	c.header("Cache-Control", "no-store");
	await next();
	// Routes that opted into conditional caching keep their Cache-Control.
});

/**
 * CSRF + media type + coarse body-size guard for every mutating /api route.
 * - mismatched Origin (when present) vs request origin -> 403
 * - Sec-Fetch-Site: cross-site -> 403
 * - non application/json content type -> 415
 * - Content-Length > 64 KB -> 413
 */
export const csrfGuard = createMiddleware<AppEnv>(async (c, next) => {
	if (!MUTATING_METHODS.has(c.req.method.toUpperCase())) {
		await next();
		return;
	}

	const origin = c.req.header("origin");
	if (origin !== undefined) {
		let requestOrigin = "";
		try {
			requestOrigin = new URL(c.req.url).origin;
		} catch {
			requestOrigin = "";
		}
		if (!requestOrigin || origin.toLowerCase() !== requestOrigin.toLowerCase()) {
			throw ApiError.forbidden("Cross-origin request rejected");
		}
	}

	const fetchSite = c.req.header("sec-fetch-site");
	if (fetchSite && fetchSite.toLowerCase() === "cross-site") {
		throw ApiError.forbidden("Cross-site request rejected");
	}

	// The project image upload is the ONLY route that accepts a raw binary body.
	// Origin + Sec-Fetch-Site checks above still apply; the route itself enforces
	// the 5 MB limit (Content-Length and actual bytes) and magic-byte sniffing.
	let isImageUpload = false;
	try {
		isImageUpload =
			c.req.method.toUpperCase() === "POST" && IMAGE_UPLOAD_PATH_RE.test(new URL(c.req.url).pathname);
	} catch {
		isImageUpload = false;
	}
	if (isImageUpload) {
		const declaredUpload = Number(c.req.header("content-length") ?? "0");
		if (Number.isFinite(declaredUpload) && declaredUpload > MAX_IMAGE_BYTES) {
			throw new ApiError(413, "payload_too_large", "Image exceeds the 5 MB limit");
		}
		await next();
		return;
	}

	const contentType = (c.req.header("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
	if (contentType !== "application/json") {
		throw new ApiError(415, "unsupported_media_type", "Content-Type must be application/json");
	}

	const declared = Number(c.req.header("content-length") ?? "0");
	if (Number.isFinite(declared) && declared > MAX_JSON_BYTES) {
		throw new ApiError(413, "payload_too_large", "Request body exceeds 64 KB");
	}

	await next();
});

/** Reads and size-checks a JSON body. Empty body is treated as {}. */
export async function readJson(c: Context<AppEnv>): Promise<Record<string, unknown>> {
	const text = await c.req.text();
	if (new TextEncoder().encode(text).byteLength > MAX_JSON_BYTES) {
		throw new ApiError(413, "payload_too_large", "Request body exceeds 64 KB");
	}
	if (!text.trim()) return {};
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		throw ApiError.badRequest("Invalid JSON body");
	}
	if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
		throw ApiError.badRequest("JSON body must be an object");
	}
	return parsed as Record<string, unknown>;
}

/** Client IP from Cloudflare / local headers. Only ever stored as a keyed hash. */
export function clientIp(c: Context<AppEnv>): string {
	const cf = c.req.header("cf-connecting-ip");
	if (cf) return cf.trim();
	const xff = c.req.header("x-forwarded-for");
	if (xff) return (xff.split(",")[0] ?? "").trim() || "local";
	return "local";
}

export interface RateLimitOptions {
	scope: string;
	limit: number;
	windowMs: number;
}

/**
 * Sliding-window counter approximation backed by D1 `rate_buckets`.
 * Stores only SHA-256 bucket keys (domain-separated scope + hashed IP + window),
 * never raw IP addresses. Two adjacent windows are weighted to avoid boundary bursts.
 */
export async function enforceRateLimit(
	c: Context<AppEnv>,
	db: D1Database,
	{ scope, limit, windowMs }: RateLimitOptions,
): Promise<void> {
	const nowMs = Date.now();
	const windowStart = Math.floor(nowMs / windowMs) * windowMs;
	const prevStart = windowStart - windowMs;
	const ip = clientIp(c);
	const keyFor = (ws: number) => sha256Hex(`shipjam-rl-v1:${scope}:${ws}:${ip}`);
	const [currentKey, prevKey] = await Promise.all([keyFor(windowStart), keyFor(prevStart)]);

	const results = await db.batch([
		db
			.prepare(
				`INSERT INTO rate_buckets (bucket_key, window_start, count) VALUES (?, ?, 1)
				 ON CONFLICT(bucket_key) DO UPDATE SET count = count + 1, window_start = excluded.window_start`,
			)
			.bind(currentKey, windowStart),
		db.prepare("SELECT count FROM rate_buckets WHERE bucket_key = ?").bind(currentKey),
		db.prepare("SELECT count FROM rate_buckets WHERE bucket_key = ?").bind(prevKey),
	]);

	const currentCount = Number(
		(results[1]?.results?.[0] as { count?: number } | undefined)?.count ?? 0,
	);
	const prevCount = Number((results[2]?.results?.[0] as { count?: number } | undefined)?.count ?? 0);
	const elapsed = nowMs - windowStart;
	const weighted = currentCount + prevCount * (1 - elapsed / windowMs);
	if (weighted > limit) {
		throw ApiError.rateLimited("Too many requests — please slow down and try again shortly");
	}
}
