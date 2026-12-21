/**
 * Automatic, idempotent D1 bootstrap.
 *
 * - Per-isolate cache (WeakSet keyed by the D1 binding) plus one fast
 *   sqlite_master check so DDL never runs on every request.
 * - Empty databases (e.g. FreeCode preview with a fresh D1 binding) get the
 *   full schema + the deterministic Northstar 2026 demo seed.
 * - Seeding is skipped whenever an event with slug northstar-2026 exists, and
 *   every seed INSERT is OR IGNORE, so concurrent cold starts cannot duplicate
 *   or overwrite organizer edits.
 */

import type { SeedProject } from "../../core/seedTypes";
import {
	createNorthstar2026Seed,
	NORTHSTAR_DEMO_ORGANIZER_EMAIL,
	NORTHSTAR_DEMO_ORGANIZER_PASSWORD,
	NORTHSTAR_SEED_TIME,
	NORTHSTAR_SLUG,
} from "../../seed/northstar2026";
import { hashPasswordWithSalt, sha256Hex } from "../auth/crypto";
import { SCHEMA_STATEMENTS } from "./schemaSql";

const TABLE_NAMES = [
	"events",
	"tracks",
	"users",
	"sessions",
	"invites",
	"projects",
	"project_tracks",
	"comparisons",
	"rubric_scores",
	"ballots",
	"rating_snapshots",
	"rate_buckets",
	"audit_logs",
] as const;

const readyDatabases = new WeakSet<object>();

/** 16-byte fixed salt for the demo-only organizer password hash (not a secret). */
const DEMO_ORGANIZER_SALT = new TextEncoder().encode("shipjam-demo-slt");

async function seedStatements(db: D1Database): Promise<D1PreparedStatement[]> {
	const seed = createNorthstar2026Seed();
	const eventId = NORTHSTAR_SLUG;
	const statements: D1PreparedStatement[] = [];
	const at = NORTHSTAR_SEED_TIME;

	statements.push(
		db
			.prepare(
				`INSERT OR IGNORE INTO events
				 (id, slug, title, description, phase, scoring_mode, audience_enabled, audience_max_picks,
				  results_public, version, floor_layout_json, is_demo, created_at, updated_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.bind(
				eventId,
				seed.event.slug,
				seed.event.name,
				seed.event.description ?? null,
				seed.event.phase,
				seed.event.scoringMode,
				seed.event.audienceEnabled ? 1 : 0,
				seed.event.audienceMaxPicks,
				seed.event.resultsPublic ? 1 : 0,
				seed.version,
				JSON.stringify(seed.event.floorLayout),
				1,
				at,
				at,
			),
	);

	seed.event.tracks.forEach((t, i) => {
		statements.push(
			db
				.prepare(
					`INSERT OR IGNORE INTO tracks (id, event_id, name, color, sponsor_name, max_winners, sort_order)
					 VALUES (?, ?, ?, ?, ?, 1, ?)`,
				)
				.bind(t.id, eventId, t.name, t.color || "#6B7280", t.sponsor ?? null, i),
		);
	});

	// Seeded organizer (demo credential, PBKDF2-hashed like any other organizer).
	const organizerHash = await hashPasswordWithSalt(
		NORTHSTAR_DEMO_ORGANIZER_PASSWORD,
		DEMO_ORGANIZER_SALT,
	);
	statements.push(
		db
			.prepare(
				`INSERT OR IGNORE INTO users
				 (id, event_id, role, display_name, email, password_hash, coi_tags_json, track_scope_json,
				  excluded_project_ids_json, max_pairs, checked_in, created_at)
				 VALUES (?, ?, 'organizer', ?, ?, ?, '[]', '[]', '[]', NULL, 1, ?)`,
			)
			.bind(
				`org-${eventId}`,
				eventId,
				"Northstar Organizers",
				NORTHSTAR_DEMO_ORGANIZER_EMAIL,
				organizerHash,
				at,
			),
	);

	for (const j of seed.judges) {
		statements.push(
			db
				.prepare(
					`INSERT OR IGNORE INTO users
					 (id, event_id, role, display_name, email, password_hash, coi_tags_json, track_scope_json,
					  excluded_project_ids_json, max_pairs, checked_in, created_at)
					 VALUES (?, ?, 'judge', ?, ?, NULL, ?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					j.id,
					eventId,
					j.name,
					j.email,
					JSON.stringify(j.coiTags ?? []),
					JSON.stringify(j.trackIds ?? []),
					JSON.stringify(j.excludedProjectIds ?? []),
					j.maxPairs ?? null,
					j.checkedIn ? 1 : 0,
					at,
				),
		);
	}

	for (const p of seed.projects as SeedProject[]) {
		statements.push(
			db
				.prepare(
					`INSERT OR IGNORE INTO projects
					 (id, event_id, owner_user_id, title, tagline, team_name, description, demo_url, repo_url, image_url,
					  image_key, tech_tags_json, team_members_json, table_code, map_x, map_y, coi_tags_json, status,
					  created_at, updated_at)
					 VALUES (?, ?, NULL, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					p.id,
					eventId,
					p.title,
					p.tagline ?? null,
					p.teamName ?? null,
					p.description ?? null,
					p.url ?? null,
					p.imageUrl ?? null,
					JSON.stringify(p.techTags ?? []),
					JSON.stringify(p.teamMembers ?? []),
					p.tableCode ?? null,
					p.mapX ?? null,
					p.mapY ?? null,
					JSON.stringify(p.coiTags ?? []),
					p.withdrawn || p.status === "withdrawn" ? "withdrawn" : "active",
					p.createdAt ?? at,
					p.createdAt ?? at,
				),
		);
		const tracks: string[] = [];
		if (p.trackId) tracks.push(p.trackId);
		for (const t of p.trackIds ?? []) if (!tracks.includes(t)) tracks.push(t);
		for (const trackId of tracks) {
			statements.push(
				db
					.prepare("INSERT OR IGNORE INTO project_tracks (project_id, track_id) VALUES (?, ?)")
					.bind(p.id, trackId),
			);
		}
	}

	for (const c of seed.comparisons) {
		const winnerId =
			c.decision === "win_a" ? c.projectAId : c.decision === "win_b" ? c.projectBId : null;
		statements.push(
			db
				.prepare(
					`INSERT OR IGNORE INTO comparisons
					 (id, event_id, judge_id, track_id, project_a_id, project_b_id, winner_id, decision, duration_ms,
					  note, superseded_by, created_at)
					 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
				)
				.bind(
					c.id,
					eventId,
					c.judgeId,
					c.trackId ?? null,
					c.projectAId,
					c.projectBId,
					winnerId,
					c.decision,
					c.durationMs ?? null,
					c.supersededBy ?? null,
					c.createdAt ?? at,
				),
		);
	}

	const voterHashes = new Map<string, string>();
	for (const b of seed.ballots) {
		let hash = voterHashes.get(b.voterFingerprint);
		if (!hash) {
			hash = await sha256Hex(`shipjam-seed-voter:${b.voterFingerprint}`);
			voterHashes.set(b.voterFingerprint, hash);
		}
		b.projectIds.forEach((projectId, i) => {
			statements.push(
				db
					.prepare(
						`INSERT OR IGNORE INTO ballots (id, event_id, voter_fingerprint_hash, project_id, created_at)
						 VALUES (?, ?, ?, ?, ?)`,
					)
					.bind(`${b.id}-${i}`, eventId, hash, projectId, b.createdAt ?? at),
			);
		});
	}

	for (const a of seed.auditLogs) {
		statements.push(
			db
				.prepare(
					`INSERT OR IGNORE INTO audit_logs
					 (id, event_id, actor_user_id, action, target_type, target_id, metadata_json, created_at)
					 VALUES (?, ?, ?, ?, NULL, ?, ?, ?)`,
				)
				.bind(
					a.id,
					eventId,
					a.actorId,
					a.action,
					a.targetId ?? null,
					JSON.stringify({ actorRole: a.actorRole, detail: a.detail }),
					a.createdAt,
				),
		);
	}

	return statements;
}

async function seedNorthstarIfMissing(db: D1Database): Promise<void> {
	const existing = await db
		.prepare("SELECT id FROM events WHERE slug = ?")
		.bind(NORTHSTAR_SLUG)
		.first();
	if (existing) return;
	const statements = await seedStatements(db);
	await db.batch(statements);
}

export async function ensureDatabase(db: D1Database): Promise<void> {
	if (readyDatabases.has(db)) return;

	const placeholders = TABLE_NAMES.map(() => "?").join(",");
	const tableRow = await db
		.prepare(
			`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN (${placeholders})`,
		)
		.bind(...TABLE_NAMES)
		.first<{ n: number }>();

	if ((tableRow?.n ?? 0) === TABLE_NAMES.length) {
		// Schema already present — only verify the demo seed exists (fast indexed lookup).
		await seedNorthstarIfMissing(db);
		readyDatabases.add(db);
		return;
	}

	// Empty or partial database: idempotent DDL, then idempotent demo seed.
	await db.batch(SCHEMA_STATEMENTS.map((s) => db.prepare(s)));
	await seedNorthstarIfMissing(db);
	readyDatabases.add(db);
}

/** Atomically restores the seeded Northstar demo event (used by POST /demo/reset). */
export async function resetNorthstarSeed(db: D1Database, eventId: string): Promise<void> {
	const seed = createNorthstar2026Seed();
	const deletes: Array<[string, unknown]> = [
		["DELETE FROM ballots WHERE event_id = ?", eventId],
		["DELETE FROM rubric_scores WHERE event_id = ?", eventId],
		["DELETE FROM comparisons WHERE event_id = ?", eventId],
		[
			"DELETE FROM project_tracks WHERE project_id IN (SELECT id FROM projects WHERE event_id = ?)",
			eventId,
		],
		["DELETE FROM projects WHERE event_id = ?", eventId],
		["DELETE FROM invites WHERE event_id = ?", eventId],
		["DELETE FROM sessions WHERE event_id = ?", eventId],
		["DELETE FROM users WHERE event_id = ?", eventId],
		["DELETE FROM tracks WHERE event_id = ?", eventId],
		["DELETE FROM rating_snapshots WHERE event_id = ?", eventId],
		["DELETE FROM audit_logs WHERE event_id = ?", eventId],
		["DELETE FROM events WHERE id = ?", eventId],
		["DELETE FROM events WHERE slug = ? AND id <> ?", [seed.event.slug, eventId]],
	];
	const statements: D1PreparedStatement[] = deletes.map(([sql, params]) =>
		Array.isArray(params)
			? db.prepare(sql).bind(...(params as unknown[]))
			: db.prepare(sql).bind(params),
	);
	statements.push(...(await seedStatements(db)));
	await db.batch(statements);
	readyDatabases.add(db);
}
