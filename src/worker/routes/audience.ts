/**
 * Audience ballots/summary, audit log, and organizer exports.
 */
import type { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import type { AudienceSummary, AuditLogEntry, BallotRecord } from "../../core/api";
import { ApiError } from "../../core/api";
import { buildComparisonsCsv, buildRankingsCsv, buildWinnersMarkdown } from "../../core/csv";
import { randomId, randomToken, sha256Hex } from "../auth/crypto";
import { isHttps, VOTER_COOKIE } from "../auth/session";
import type { AuditRow } from "../db/rows";
import {
	bumpEventStatement,
	loadComparisons,
	loadJudges,
	loadProjects,
	loadTracks,
	mapAuditRow,
	toJudgeRecord,
} from "../db/rows";
import { enforceRateLimit, readJson } from "../http/security";
import type { AppEnv } from "../types";
import { loadRankingsCached } from "./judging";

const VOTER_TOKEN_RE = /^[A-Za-z0-9_-]{20,200}$/;
const VOTER_COOKIE_MAX_AGE = 365 * 24 * 3600;

function bad(message: string): never {
	throw ApiError.badRequest(message);
}

export function registerAudienceRoutes(app: Hono<AppEnv>): void {
	app.get("/api/events/:slug/audience", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		const viewer = c.get("viewer");
		const row = await db
			.prepare(
				"SELECT COUNT(DISTINCT voter_fingerprint_hash) AS voters FROM ballots WHERE event_id = ?",
			)
			.bind(event.id)
			.first<{ voters: number }>();
		const voters = Number(row?.voters ?? 0);
		const live =
			viewer.role === "organizer" || event.results_public === 1 || event.phase === "published";
		let topProjects: Array<{ projectId: string; votes: number }> = [];
		if (live) {
			const top = await db
				.prepare(
					`SELECT project_id AS projectId, COUNT(*) AS votes FROM ballots
					 WHERE event_id = ? GROUP BY project_id ORDER BY votes DESC, project_id ASC`,
				)
				.bind(event.id)
				.all<{ projectId: string; votes: number }>();
			topProjects = (top.results ?? []).map((r) => ({
				projectId: r.projectId,
				votes: Number(r.votes),
			}));
		}
		const summary: AudienceSummary = {
			enabled: event.audience_enabled === 1,
			totalBallots: voters,
			distinctVoters: voters,
			maxPicks: event.audience_max_picks,
			masked: !live,
			topProjects,
		};
		return c.json(summary);
	});

	app.post("/api/events/:slug/ballots", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		await enforceRateLimit(c, db, { scope: `ballot:${event.id}`, limit: 10, windowMs: 60_000 });
		if (event.audience_enabled !== 1) {
			throw ApiError.forbidden("Audience voting is disabled for this event");
		}
		if (event.phase === "registration" || event.phase === "submissions") {
			throw ApiError.phaseLocked("Audience voting is not open yet");
		}
		const body = await readJson(c);
		const rawIds = body.projectIds;
		if (!Array.isArray(rawIds) || rawIds.length === 0) bad("Pick at least one project");
		if (rawIds.length > event.audience_max_picks) {
			bad(`You may pick at most ${event.audience_max_picks} projects`);
		}
		const projectIds: string[] = [];
		for (const id of rawIds as unknown[]) {
			if (typeof id !== "string" || !id || id.length > 128) bad("Invalid project id");
			if (projectIds.includes(id)) bad("Duplicate projects in ballot");
			projectIds.push(id);
		}
		for (const id of projectIds) {
			const p = await db
				.prepare("SELECT id, status FROM projects WHERE event_id = ? AND id = ?")
				.bind(event.id, id)
				.first<{ id: string; status: string }>();
			if (!p) bad(`Unknown project: ${id}`);
			if (p.status === "withdrawn") bad("Cannot vote for a withdrawn project");
		}

		let voterToken = getCookie(c, VOTER_COOKIE);
		if (!voterToken || !VOTER_TOKEN_RE.test(voterToken)) {
			voterToken = randomToken(24);
			setCookie(c, VOTER_COOKIE, voterToken, {
				httpOnly: true,
				sameSite: "Lax",
				path: "/",
				secure: isHttps(c),
				maxAge: VOTER_COOKIE_MAX_AGE,
			});
		}
		// Only a domain-separated SHA-256 of the voter cookie is stored — never the raw token.
		const voterHash = await sha256Hex(`shipjam-voter:${event.id}:${voterToken}`);
		const existing = await db
			.prepare("SELECT 1 AS x FROM ballots WHERE event_id = ? AND voter_fingerprint_hash = ? LIMIT 1")
			.bind(event.id, voterHash)
			.first<{ x: number }>();
		if (existing) throw ApiError.conflict("This device has already voted in this event");

		const now = new Date().toISOString();
		const ballotId = randomId("bal");
		const statements: D1PreparedStatement[] = projectIds.map((projectId, i) =>
			db
				.prepare(
					`INSERT INTO ballots (id, event_id, voter_fingerprint_hash, project_id, created_at)
					 VALUES (?, ?, ?, ?, ?)`,
				)
				.bind(`${ballotId}-${i}`, event.id, voterHash, projectId, now),
		);
		statements.push(bumpEventStatement(db, event.id, now));
		try {
			await db.batch(statements);
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			if (/UNIQUE|constraint/i.test(msg)) {
				throw ApiError.conflict("This device has already voted in this event");
			}
			throw err;
		}
		const record: BallotRecord = {
			id: ballotId,
			eventSlug: event.slug,
			voterFingerprint: voterHash,
			projectIds,
			createdAt: now,
		};
		return c.json(record, 201);
	});

	app.get("/api/events/:slug/audit", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		if (c.get("viewer").role !== "organizer") {
			throw ApiError.forbidden("Only organizers can read the audit log");
		}
		const limitRaw = c.req.query("limit");
		let limit = 200;
		if (limitRaw !== undefined) {
			if (!/^\d+$/.test(limitRaw)) bad("limit must be a non-negative integer");
			limit = Math.min(1000, Number(limitRaw));
		}
		const res = await db
			.prepare(
				"SELECT * FROM audit_logs WHERE event_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?",
			)
			.bind(event.id, limit)
			.all<AuditRow>();
		const logs: AuditLogEntry[] = (res.results ?? []).map((r) => mapAuditRow(r, event.slug));
		return c.json(logs);
	});

	app.get("/api/events/:slug/exports/rankings.csv", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		if (c.get("viewer").role !== "organizer") {
			throw ApiError.forbidden("Only organizers can export results");
		}
		const trackId = c.req.query("track") || undefined;
		const [loaded, projects] = await Promise.all([
			loadRankingsCached(db, event, trackId),
			loadProjects(db, event.id),
		]);
		const csv = buildRankingsCsv(loaded.result.entries, new Map(projects.map((p) => [p.id, p])));
		c.header("Content-Type", "text/csv; charset=utf-8");
		c.header("Content-Disposition", `attachment; filename="rankings-${event.slug}.csv"`);
		return c.body(csv);
	});

	app.get("/api/events/:slug/exports/comparisons.csv", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		if (c.get("viewer").role !== "organizer") {
			throw ApiError.forbidden("Only organizers can export results");
		}
		const [projects, judges, comparisons] = await Promise.all([
			loadProjects(db, event.id),
			loadJudges(db, event.id),
			loadComparisons(db, event.id, true),
		]);
		const csv = buildComparisonsCsv(
			comparisons,
			new Map(projects.map((p) => [p.id, p])),
			new Map(judges.map((j) => [j.id, toJudgeRecord(j)])),
		);
		c.header("Content-Type", "text/csv; charset=utf-8");
		c.header("Content-Disposition", `attachment; filename="comparisons-${event.slug}.csv"`);
		return c.body(csv);
	});

	app.get("/api/events/:slug/exports/winners.md", async (c) => {
		const db = c.get("db");
		const event = c.get("event");
		if (c.get("viewer").role !== "organizer") {
			throw ApiError.forbidden("Only organizers can export results");
		}
		const trackId = c.req.query("track") || undefined;
		const [loaded, projects, tracks] = await Promise.all([
			loadRankingsCached(db, event, trackId),
			loadProjects(db, event.id),
			loadTracks(db, event.id),
		]);
		const trackLabel = trackId
			? (tracks.find((t) => t.info.id === trackId)?.info.name ?? trackId)
			: "All tracks";
		const md = buildWinnersMarkdown(
			event.title,
			trackLabel,
			loaded.result.entries,
			new Map(projects.map((p) => [p.id, p])),
		);
		c.header("Content-Type", "text/markdown; charset=utf-8");
		c.header("Content-Disposition", `attachment; filename="winners-${event.slug}.md"`);
		return c.body(md);
	});
}
