/**
 * Phase 8 R2 project image storage: magic-byte detection, key validation,
 * `r2_not_bound` in Demo Mode, role/phase/size sniffing and safe serving.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
	detectImageMime,
	isValidUploadKey,
	mimeForKey,
	UPLOAD_CSP,
} from "../../src/worker/integrations/r2";
import { createFixture } from "./fixtures";
import { createHarness, dbFirst, type Harness } from "./harness";

const PNG_BYTES = new Uint8Array([
	0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

const harnesses: Harness[] = [];
afterEach(async () => {
	await Promise.all(harnesses.splice(0).map((h) => h.dispose()));
});

async function tracked(options: Parameters<typeof createHarness>[0]) {
	const h = await createHarness(options);
	harnesses.push(h);
	return h;
}

describe("R2 project image uploads", () => {
	it("detects image types from magic bytes only and validates storage keys", () => {
		expect(detectImageMime(PNG_BYTES)).toEqual({ mime: "image/png", ext: "png" });
		expect(detectImageMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toEqual({
			mime: "image/jpeg",
			ext: "jpg",
		});
		const webp = new Uint8Array(12);
		webp.set([0x52, 0x49, 0x46, 0x46], 0);
		webp.set([0x57, 0x45, 0x42, 0x50], 8);
		expect(detectImageMime(webp)).toEqual({ mime: "image/webp", ext: "webp" });
		expect(
			detectImageMime(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'>")),
		).toBeNull();
		expect(detectImageMime(new TextEncoder().encode("GIF89a...."))).toBeNull();
		expect(detectImageMime(new Uint8Array([0x4d, 0x5a, 0x90, 0x00]))).toBeNull();
		expect(isValidUploadKey("events/northstar-2026/prj_a/img_b.png")).toBe(true);
		expect(isValidUploadKey("events/northstar-2026/prj_a/img_b.svg")).toBe(false);
		expect(isValidUploadKey("events/../secret.png")).toBe(false);
		expect(isValidUploadKey("events/a/b/../../secret.png")).toBe(false);
		expect(mimeForKey("events/a/b/c.jpg")).toBe("image/jpeg");
		expect(mimeForKey("events/a/b/c.html")).toBeNull();
	});

	it("returns 503 r2_not_bound when the UPLOADS bucket is not attached", async () => {
		const h = await tracked({});
		const fx = await createFixture(h, { slug: "r2-off" });
		const res = await fx.org.json<{ error: string; code: string }>(
			"POST",
			`${fx.base}/projects/${fx.p1Id}/image`,
			undefined,
			{ rawBytes: PNG_BYTES, noContentType: true, headers: { "content-type": "image/png" } },
		);
		expect(res.status).toBe(503);
		expect(res.body).toEqual({
			error: "R2 image storage is not attached",
			code: "r2_not_bound",
		});
	});

	it("enforces ownership/phase, magic bytes, size limit; stores, serves and rejects traversal", async () => {
		const h = await tracked({ withR2: true });
		const fx = await createFixture(h, { slug: "r2-on" });
		const upload = (client: typeof fx.org, projectId: string, bytes: Uint8Array, type: string) =>
			client.request("POST", `${fx.base}/projects/${projectId}/image`, {
				rawBytes: bytes,
				noContentType: true,
				headers: { "content-type": type },
			});
		const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');
		const html = new TextEncoder().encode("<html><body><script>alert(1)</script></body></html>");

		// Owner team cannot upload to another project; judges are rejected outright.
		expect((await upload(fx.team, fx.p2Id, PNG_BYTES, "image/png")).status).toBe(403);
		expect((await upload(fx.judge, fx.p1Id, PNG_BYTES, "image/png")).status).toBe(403);

		// Disguised SVG / HTML / GIF as image/png are rejected by magic-byte sniffing.
		expect((await upload(fx.org, fx.p1Id, svg, "image/png")).status).toBe(415);
		expect((await upload(fx.org, fx.p1Id, html, "image/png")).status).toBe(415);
		expect(
			(await upload(fx.org, fx.p1Id, new TextEncoder().encode("GIF89a......"), "image/png")).status,
		).toBe(415);
		// Oversized payload (> 5 MB) is rejected.
		const tooBig = new Uint8Array(5 * 1024 * 1024 + 1);
		tooBig.set(PNG_BYTES.subarray(0, 8), 0);
		expect((await upload(fx.org, fx.p1Id, tooBig, "image/png")).status).toBe(413);

		// Team upload works during registration, then the phase lock closes it.
		const teamOk = await upload(fx.team, fx.p1Id, PNG_BYTES, "image/png");
		expect(teamOk.status).toBe(200);
		expect((await fx.org.json("PATCH", `${fx.base}/phase`, { phase: "judging" })).status).toBe(200);
		expect((await upload(fx.team, fx.p1Id, PNG_BYTES, "image/png")).status).toBe(409);

		// Organizer upload still works while judging and bumps events.version.
		const versionBefore = (
			await dbFirst<{ version: number }>(h.db, "SELECT version FROM events WHERE id = ?", fx.eventId)
		)?.version;
		const res = await upload(fx.org, fx.p2Id, PNG_BYTES, "image/png");
		expect(res.status).toBe(200);
		const versionAfter = (
			await dbFirst<{ version: number }>(h.db, "SELECT version FROM events WHERE id = ?", fx.eventId)
		)?.version;
		expect(versionAfter).toBe((versionBefore ?? 0) + 1);

		const row = await dbFirst<{ image_key: string; image_url: string }>(
			h.db,
			"SELECT image_key, image_url FROM projects WHERE event_id = ? AND id = ?",
			fx.eventId,
			fx.p2Id,
		);
		const key = row?.image_key ?? "";
		expect(key).toMatch(new RegExp(`^events/${fx.eventId}/${fx.p2Id}/[A-Za-z0-9_-]+\\.png$`));
		expect(row?.image_url).toBe(`/api/uploads/${key}`);
		const created = (await res.json()) as { imageUrl?: string };
		expect(created.imageUrl).toBe(`/api/uploads/${key}`);

		// Stored object is served with verified MIME + sandbox CSP + nosniff + immutable cache.
		const served = await fx.pub.get(`/api/uploads/${key}`);
		expect(served.status).toBe(200);
		expect(served.headers.get("content-type")).toBe("image/png");
		expect(served.headers.get("x-content-type-options")).toBe("nosniff");
		expect(served.headers.get("content-security-policy")).toBe(UPLOAD_CSP);
		expect(served.headers.get("content-security-policy")).toBe("sandbox; default-src 'none'");
		expect(served.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
		expect(new Uint8Array(await served.arrayBuffer())).toEqual(PNG_BYTES);

		// Traversal / unknown shapes are never served.
		const stored = await h.r2?.list();
		expect(stored?.objects.map((o) => o.key)).toContain(key);
		for (const badKey of [
			"/api/uploads/..%2Fsecret",
			"/api/uploads/events%2F..%2F..%2Fsecret.png",
			"/api/uploads/events/a/b/missing.png",
			"/api/uploads/events/a/b/file.svg",
		]) {
			const denied = await fx.pub.get(badKey);
			expect([403, 404]).toContain(denied.status);
			expect(await denied.text()).not.toContain("events/");
		}
	});
});
