/**
 * Opaque cookie sessions. Only SHA-256 hex hashes of tokens are stored in D1;
 * every lookup is scoped to the event resolved from the URL slug, so a session
 * for Event A can never act on Event B.
 */
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { UserRole } from "../../core/api";
import { ApiError } from "../../core/api";
import type { EventRow, SessionUserRow } from "../db/rows";
import type { AppEnv, Viewer } from "../types";
import { randomId, randomToken, sha256Hex } from "./crypto";

export const SESSION_COOKIE = "sj_session";
export const VOTER_COOKIE = "sj_voter";
const SESSION_TTL_SECONDS = 12 * 60 * 60;
const TOKEN_RE = /^[A-Za-z0-9_-]{20,200}$/;

export function isHttps(c: Context<AppEnv>): boolean {
	try {
		return new URL(c.req.url).protocol === "https:";
	} catch {
		return true;
	}
}

export function guestViewer(event: EventRow): Viewer {
	return {
		session: {
			authenticated: false,
			role: "public",
			userId: null,
			displayName: "Visitor",
			judgeId: null,
			teamProjectId: null,
			isDemoSession: event.is_demo === 1,
		},
		userId: null,
		role: "public",
		judgeId: null,
		teamProjectId: null,
	};
}

export async function resolveViewer(
	c: Context<AppEnv>,
	db: D1Database,
	event: EventRow,
): Promise<Viewer> {
	const token = getCookie(c, SESSION_COOKIE);
	if (!token || !TOKEN_RE.test(token)) return guestViewer(event);

	const tokenHash = await sha256Hex(token);
	const now = new Date().toISOString();
	const row = await db
		.prepare(
			`SELECT s.id AS session_id, s.expires_at, u.*
			 FROM sessions s JOIN users u ON u.id = s.user_id
			 WHERE s.token_hash = ? AND s.event_id = ? AND s.revoked_at IS NULL AND s.expires_at > ?
			 LIMIT 1`,
		)
		.bind(tokenHash, event.id, now)
		.first<SessionUserRow>();
	if (!row) return guestViewer(event);
	return buildViewer(db, event, row);
}

/** Resolves the session payload for a known user in an event (after issuing a fresh cookie). */
export async function viewerForUserId(
	db: D1Database,
	event: EventRow,
	userId: string,
): Promise<Viewer | null> {
	const row = await db
		.prepare("SELECT * FROM users WHERE id = ? AND event_id = ? LIMIT 1")
		.bind(userId, event.id)
		.first<SessionUserRow>();
	return row ? buildViewer(db, event, row) : null;
}

async function buildViewer(db: D1Database, event: EventRow, row: SessionUserRow): Promise<Viewer> {
	let judgeId: string | null = null;
	let teamProjectId: string | null = null;
	if (row.role === "judge") {
		judgeId = row.id;
	} else if (row.role === "team") {
		const owned = await db
			.prepare(
				"SELECT id FROM projects WHERE event_id = ? AND owner_user_id = ? ORDER BY rowid LIMIT 1",
			)
			.bind(event.id, row.id)
			.first<{ id: string }>();
		teamProjectId = owned?.id ?? (row.id.startsWith("team-") ? row.id.slice(5) : null);
	}

	const session = {
		authenticated: true,
		role: row.role,
		userId: row.id,
		displayName: row.display_name,
		judgeId,
		teamProjectId,
		isDemoSession: event.is_demo === 1,
	};
	return {
		session,
		userId: row.id,
		role: row.role,
		judgeId,
		teamProjectId,
	};
}

export function requireRole(viewer: Viewer, roles: readonly UserRole[], message?: string): void {
	if (!roles.includes(viewer.role)) {
		throw ApiError.forbidden(message ?? `Requires role: ${roles.join(" or ")}`);
	}
}

export async function issueSession(
	c: Context<AppEnv>,
	db: D1Database,
	event: EventRow,
	userId: string,
	now: string,
): Promise<{ token: string; expiresAt: string }> {
	const token = randomToken(32);
	const tokenHash = await sha256Hex(token);
	const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
	await db
		.prepare(
			`INSERT INTO sessions (id, user_id, event_id, token_hash, expires_at, revoked_at, created_at)
			 VALUES (?, ?, ?, ?, ?, NULL, ?)`,
		)
		.bind(randomId("ses"), userId, event.id, tokenHash, expiresAt, now)
		.run();
	setCookie(c, SESSION_COOKIE, token, {
		httpOnly: true,
		sameSite: "Lax",
		path: "/",
		secure: isHttps(c),
		maxAge: SESSION_TTL_SECONDS,
	});
	return { token, expiresAt };
}

export function clearSessionCookie(c: Context<AppEnv>): void {
	deleteCookie(c, SESSION_COOKIE, {
		httpOnly: true,
		sameSite: "Lax",
		path: "/",
		secure: isHttps(c),
	});
}

/** Revokes exactly the presented session token (if any) and clears the cookie. */
export async function revokeCurrentSession(
	c: Context<AppEnv>,
	db: D1Database,
	eventId: string,
): Promise<void> {
	const token = getCookie(c, SESSION_COOKIE);
	if (token && TOKEN_RE.test(token)) {
		const tokenHash = await sha256Hex(token);
		await db
			.prepare(
				"UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND event_id = ? AND revoked_at IS NULL",
			)
			.bind(new Date().toISOString(), tokenHash, eventId)
			.run();
	}
	clearSessionCookie(c);
}
