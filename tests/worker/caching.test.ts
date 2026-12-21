import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { EventDetail } from "../../src/core/api";
import type { RatingsResult } from "../../src/core/types";
import { createFixture, type EventFixture } from "./fixtures";
import { createHarness, dbAll, dbFirst, type Harness } from "./harness";

interface BundleShape {
	event: EventDetail;
	serverVersion: number;
	projects: Array<{ id: string; title?: string; coiTags?: string[] }>;
}

describe("ETag + snapshot caching", () => {
	let h: Harness;
	let fx: EventFixture;

	beforeAll(async () => {
		h = await createHarness();
		fx = await createFixture(h, { slug: "cache-event", phase: "submissions" });
	});
	afterAll(async () => {
		await h.dispose();
	});

	it("bundle ETag encodes version + role scope, differs per role, and honours If-None-Match", async () => {
		const org = await fx.org.json<BundleShape>("GET", fx.base);
		const pub = await fx.pub.json<BundleShape>("GET", fx.base);
		const judge = await fx.judge.json<BundleShape>("GET", fx.base);
		const team = await fx.team.json<BundleShape>("GET", fx.base);
		const version = org.body.serverVersion;
		expect(version).toBe(org.body.event.version);

		expect(org.headers.get("etag")).toBe(`"v${version}-organizer"`);
		expect(pub.headers.get("etag")).toBe(`"v${version}-public"`);
		expect(judge.headers.get("etag")).toBe(`"v${version}-judge"`);
		expect(team.headers.get("etag")).toBe(`"v${version}-team-${fx.p1Id}"`);
		// Same version, four different representations -> four different ETags.
		expect(new Set([org, pub, judge, team].map((r) => r.headers.get("etag"))).size).toBe(4);
		for (const r of [org, pub, judge, team]) {
			expect(r.headers.get("cache-control")).toBe("private, max-age=0, must-revalidate");
			expect(r.headers.get("x-content-type-options")).toBe("nosniff");
		}

		// If-None-Match with the current ETag -> 304 with empty body and validators.
		const pubEtag = pub.headers.get("etag") ?? "";
		const notModified = await fx.pub.get(fx.base, { headers: { "if-none-match": pubEtag } });
		expect(notModified.status).toBe(304);
		expect(await notModified.text()).toBe("");
		expect(notModified.headers.get("etag")).toBe(pubEtag);
		expect(notModified.headers.get("cache-control")).toBe("private, max-age=0, must-revalidate");
		expect(notModified.headers.get("x-frame-options")).toBe("DENY");

		// Weak comparison, list form and "*" also produce 304.
		expect((await fx.pub.get(fx.base, { headers: { "if-none-match": `W/${pubEtag}` } })).status).toBe(
			304,
		);
		expect(
			(await fx.pub.get(fx.base, { headers: { "if-none-match": `"nope", ${pubEtag}` } })).status,
		).toBe(304);
		expect((await fx.pub.get(fx.base, { headers: { "if-none-match": "*" } })).status).toBe(304);
		// Someone else's ETag (organizer's) does NOT match the public representation.
		expect(
			(await fx.pub.get(fx.base, { headers: { "if-none-match": org.headers.get("etag") ?? "" } }))
				.status,
		).toBe(200);
		// Non-matching ETag -> full 200.
		expect((await fx.pub.get(fx.base, { headers: { "if-none-match": '"v0-public"' } })).status).toBe(
			200,
		);

		// Legacy ifVersion query hint.
		const byVersion = await fx.pub.get(`${fx.base}?ifVersion=${version}`);
		expect(byVersion.status).toBe(304);
		expect((await fx.pub.get(`${fx.base}?ifVersion=${version + 1}`)).status).toBe(200);
		expect((await fx.pub.get(`${fx.base}?ifVersion=abc`)).status).toBe(200);
	});

	it("a mutation bumps version, invalidates old ETags and changes the bundle", async () => {
		const before = await fx.pub.json<BundleShape>("GET", fx.base);
		const oldVersion = before.body.serverVersion;
		const oldEtag = before.headers.get("etag") ?? "";

		const patched = await fx.team.json<{ id: string }>("PATCH", `${fx.base}/projects/${fx.p1Id}`, {
			tagline: "cache invalidation check",
		});
		expect(patched.status).toBe(200);

		const stale = await fx.pub.get(fx.base, { headers: { "if-none-match": oldEtag } });
		expect(stale.status).toBe(200);
		const fresh = await fx.pub.json<BundleShape>("GET", fx.base);
		expect(fresh.body.serverVersion).toBe(oldVersion + 1);
		expect(fresh.headers.get("etag")).toBe(`"v${oldVersion + 1}-public"`);

		// Failed/no-op mutations do not bump the version.
		const denied = await fx.pub.json("PATCH", `${fx.base}/phase`, { phase: "judging" });
		expect(denied.status).toBe(403);
		expect((await fx.pub.json<BundleShape>("GET", fx.base)).body.serverVersion).toBe(oldVersion + 1);
	});

	it("rankings snapshot cache: MISS -> HIT, invalidated on mutation, keyed per track", async () => {
		expect((await fx.org.json("PATCH", `${fx.base}/phase`, { phase: "judging" })).status).toBe(200);

		const first = await fx.org.json<RatingsResult>("GET", `${fx.base}/rankings`);
		expect(first.status).toBe(200);
		expect(first.headers.get("x-shipjam-cache")).toBe("MISS");
		const missMs = Number(first.headers.get("x-shipjam-compute-ms"));
		expect(Number.isFinite(missMs)).toBe(true);
		expect(missMs).toBeGreaterThanOrEqual(0);

		const evRow = await dbFirst<{ version: number }>(
			h.db,
			"SELECT version FROM events WHERE id = ?",
			fx.eventId,
		);
		const snap = await dbFirst<{ event_version: number; track_key: string; results_json: string }>(
			h.db,
			"SELECT event_version, track_key, results_json FROM rating_snapshots WHERE event_id = ? AND track_key = '__all__'",
			fx.eventId,
		);
		expect(snap?.event_version).toBe(evRow?.version);
		expect(JSON.parse(snap?.results_json ?? "{}")).toMatchObject({ entries: first.body.entries });

		const second = await fx.org.json<RatingsResult>("GET", `${fx.base}/rankings`);
		expect(second.status).toBe(200);
		expect(second.headers.get("x-shipjam-cache")).toBe("HIT");
		expect(Number(second.headers.get("x-shipjam-compute-ms"))).toBe(0);
		expect(second.body).toEqual(first.body);

		// A mutation (judge vote) bumps version -> snapshot is stale -> recompute.
		const vote = await fx.judge.json("POST", `${fx.base}/comparisons`, {
			projectAId: fx.p1Id,
			projectBId: fx.p2Id,
			decision: "win_a",
		});
		expect(vote.status).toBe(201);
		const afterVote = await fx.org.json<RatingsResult>("GET", `${fx.base}/rankings`);
		expect(afterVote.status).toBe(200);
		expect(afterVote.headers.get("x-shipjam-cache")).toBe("MISS");
		const snap2 = await dbFirst<{ event_version: number }>(
			h.db,
			"SELECT event_version FROM rating_snapshots WHERE event_id = ? AND track_key = '__all__'",
			fx.eventId,
		);
		const newVersion = (
			await dbFirst<{ version: number }>(h.db, "SELECT version FROM events WHERE id = ?", fx.eventId)
		)?.version;
		expect(snap2?.event_version).toBe(newVersion);
		expect(snap2?.event_version).toBe((evRow?.version ?? 0) + 1);

		// Track-scoped cache rows are separate (t1 = p1 + p2; t2 = p2 only).
		const t1 = await fx.org.json<RatingsResult>("GET", `${fx.base}/rankings?trackId=${fx.t1}`);
		expect(t1.status).toBe(200);
		expect(t1.headers.get("x-shipjam-cache")).toBe("MISS");
		expect(t1.body.entries.map((e) => e.projectId).sort()).toEqual([fx.p1Id, fx.p2Id].sort());
		const t2 = await fx.org.json<RatingsResult>("GET", `${fx.base}/rankings?trackId=${fx.t2}`);
		expect(t2.body.entries.map((e) => e.projectId)).toEqual([fx.p2Id]);
		const keys = await dbAll<{ track_key: string }>(
			h.db,
			"SELECT track_key FROM rating_snapshots WHERE event_id = ? ORDER BY track_key",
			fx.eventId,
		);
		expect(keys.map((k) => k.track_key).sort()).toEqual(["__all__", fx.t1, fx.t2].sort());

		// A later all-tracks request is still a HIT (track-scoped computation did not invalidate it).
		expect((await fx.org.json("GET", `${fx.base}/rankings`)).headers.get("x-shipjam-cache")).toBe(
			"HIT",
		);
	});

	it("rankings ETag is scoped by version, track and role; once public, roles get distinct ETags", async () => {
		const orgRank = await fx.org.json<RatingsResult>("GET", `${fx.base}/rankings`);
		const version = (
			await dbFirst<{ version: number }>(h.db, "SELECT version FROM events WHERE id = ?", fx.eventId)
		)?.version;
		const orgEtag = `"rank-v${version}-all-organizer"`;
		expect(orgRank.headers.get("etag")).toBe(orgEtag);
		expect(orgRank.headers.get("cache-control")).toBe("private, max-age=0, must-revalidate");
		expect(
			(await fx.org.get(`${fx.base}/rankings`, { headers: { "if-none-match": orgEtag } })).status,
		).toBe(304);
		// Conditional check happens before computing: a HIT-less 304 leaves the cache header unset.
		const notModified = await fx.org.get(`${fx.base}/rankings`, {
			headers: { "if-none-match": orgEtag },
		});
		expect(notModified.headers.get("x-shipjam-cache")).toBeNull();

		// Public is still forbidden; no ETag leaks to unauthorized callers.
		const denied = await fx.pub.get(`${fx.base}/rankings`);
		expect(denied.status).toBe(403);
		expect(denied.headers.get("etag")).toBeNull();

		// Publish results: public/judge/team can now read and receive their own role-scoped ETag.
		expect((await fx.org.json("PATCH", `${fx.base}/settings`, { resultsPublic: true })).status).toBe(
			200,
		);
		const newVersion = (
			await dbFirst<{ version: number }>(h.db, "SELECT version FROM events WHERE id = ?", fx.eventId)
		)?.version;
		expect(newVersion).toBe((version ?? 0) + 1);
		const pubRank = await fx.pub.json<RatingsResult>("GET", `${fx.base}/rankings`);
		expect(pubRank.status).toBe(200);
		expect(pubRank.headers.get("etag")).toBe(`"rank-v${newVersion}-all-public"`);
		expect(pubRank.headers.get("x-shipjam-cache")).toBe("MISS"); // version changed -> snapshot recomputed
		const second = await fx.pub.json<RatingsResult>("GET", `${fx.base}/rankings`);
		expect(second.headers.get("x-shipjam-cache")).toBe("HIT");
		// Organizer's old ETag doesn't satisfy the public representation.
		expect(
			(await fx.pub.get(`${fx.base}/rankings`, { headers: { "if-none-match": orgEtag } })).status,
		).toBe(200);
		const judgeRank = await fx.judge.json<RatingsResult>("GET", `${fx.base}/rankings`);
		expect(judgeRank.headers.get("etag")).toBe(`"rank-v${newVersion}-all-judge"`);
	});
});
