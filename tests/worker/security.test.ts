import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ZodError, z } from "zod";
import { ApiError } from "../../src/core/api";
import { mapError } from "../../src/worker/http/errors";
import { MAX_JSON_BYTES, readJson } from "../../src/worker/http/security";
import { createFixture, type EventFixture } from "./fixtures";
import { createHarness, dbAll, type Harness } from "./harness";

function assertSecurityHeaders(headers: Headers): void {
	expect(headers.get("x-content-type-options")).toBe("nosniff");
	expect(headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
	expect(headers.get("x-frame-options")).toBe("DENY");
}

describe("security: cookies, CSRF/content-type/size, headers, error mapping", () => {
	let h: Harness;
	let fx: EventFixture;

	beforeAll(async () => {
		h = await createHarness();
		fx = await createFixture(h, { slug: "sec-event", phase: "submissions" });
	});
	afterAll(async () => {
		await h.dispose();
	});

	it("session cookies: HttpOnly, SameSite=Lax, Path=/, Secure only on https", async () => {
		const httpsCreate = await h.dispatch("https://localhost/api/events", {
			method: "POST",
			headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.60" },
			body: JSON.stringify({ slug: "https-probe", name: "HTTPS Probe" }),
		});
		expect(httpsCreate.status).toBe(201);
		const httpsCookie = httpsCreate.headers.getSetCookie?.()[0] ?? "";
		expect(httpsCookie).toMatch(/^sj_session=[A-Za-z0-9_-]{43};/);
		expect(httpsCookie).toMatch(/HttpOnly/i);
		expect(httpsCookie).toMatch(/SameSite=Lax/i);
		expect(httpsCookie).toMatch(/Path=\//);
		expect(httpsCookie).toMatch(/Secure/i);
		expect(httpsCookie).toMatch(/Max-Age=43200/);

		const httpCreate = await h.dispatch("http://localhost/api/events", {
			method: "POST",
			headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.61" },
			body: JSON.stringify({ slug: "http-probe", name: "HTTP Probe" }),
		});
		expect(httpCreate.status).toBe(201);
		const httpCookie = httpCreate.headers.getSetCookie?.()[0] ?? "";
		expect(httpCookie).toMatch(/^sj_session=[A-Za-z0-9_-]{43};/);
		expect(httpCookie).toMatch(/HttpOnly/i);
		expect(httpCookie).toMatch(/SameSite=Lax/i);
		expect(httpCookie).toMatch(/Path=\//);
		expect(httpCookie).not.toMatch(/Secure/i);

		// Tokens are 32 random bytes (base64url, 43 chars) and unique per issuance.
		const tokenA = httpCookie.split(";")[0]?.split("=")[1] ?? "";
		const tokenB = httpsCookie.split(";")[0]?.split("=")[1] ?? "";
		expect(tokenA).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(tokenB).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(tokenA).not.toBe(tokenB);

		// Logout clears the cookie with matching attributes (Secure over https, Max-Age=0).
		const logout = await h.dispatch("https://localhost/api/events/http-probe/auth/logout", {
			method: "POST",
			headers: {
				"content-type": "application/json",
				"cf-connecting-ip": "203.0.113.61",
				cookie: `sj_session=${tokenA}`,
			},
			body: "{}",
		});
		expect(logout.status).toBe(200);
		const cleared = logout.headers.getSetCookie?.()[0] ?? "";
		expect(cleared).toMatch(/^sj_session=;/);
		expect(cleared).toMatch(/Max-Age=0/i);
		expect(cleared).toMatch(/HttpOnly/i);
		expect(cleared).toMatch(/SameSite=Lax/i);
		expect(cleared).toMatch(/Path=\//);
		expect(cleared).toMatch(/Secure/i);
	});

	it("voter cookie on ballots is HttpOnly, SameSite=Lax, Path=/ and long-lived", async () => {
		await fx.org.json("PATCH", `${fx.base}/phase`, { phase: "judging" });
		const voter = h.client("203.0.113.62");
		const res = await voter.post(`${fx.base}/ballots`, { projectIds: [fx.p1Id] });
		expect(res.status).toBe(201);
		const raw = res.headers.getSetCookie?.().find((c) => c.startsWith("sj_voter=")) ?? "";
		expect(raw).toMatch(/^sj_voter=[A-Za-z0-9_-]{32};/);
		expect(raw).toMatch(/HttpOnly/i);
		expect(raw).toMatch(/SameSite=Lax/i);
		expect(raw).toMatch(/Path=\//);
		expect(raw).toMatch(/Max-Age=31536000/);
	});

	it("CSRF: mismatched Origin -> 403, Sec-Fetch-Site: cross-site -> 403, same-origin passes", async () => {
		const loginUrl = `${fx.base}/auth/login`;
		const fresh = () => h.client("203.0.113.70");

		const evilOrigin = await fresh().json(
			"POST",
			loginUrl,
			{
				email: "a@b.example",
				password: "wrong-password",
			},
			{ headers: { origin: "https://evil.example" } },
		);
		expect(evilOrigin.status).toBe(403);
		expect(evilOrigin.body).toMatchObject({ code: "forbidden" });

		const nullOrigin = await fresh().json(
			"POST",
			loginUrl,
			{ email: "a", password: "b" },
			{ headers: { origin: "null" } },
		);
		expect(nullOrigin.status).toBe(403);

		const crossSite = await fresh().json(
			"POST",
			loginUrl,
			{ email: "a", password: "b" },
			{
				headers: { "sec-fetch-site": "cross-site" },
			},
		);
		expect(crossSite.status).toBe(403);
		expect(crossSite.body).toMatchObject({ code: "forbidden" });

		// Same-origin requests pass the CSRF layer (reach the handler -> 401 invalid credentials).
		const sameOrigin = await fresh().json(
			"POST",
			loginUrl,
			{ email: "a@b.example", password: "wrong-password" },
			{
				headers: { origin: "http://localhost", "sec-fetch-site": "same-origin" },
			},
		);
		expect(sameOrigin.status).toBe(401);
		expect(sameOrigin.body).toMatchObject({ code: "unauthorized" });

		// Existing privileged session cannot be abused cross-origin (state is unchanged).
		const before = await fx.org.json<{ code: string }>("DELETE", `${fx.base}/phase`, undefined, {
			headers: { origin: "https://attacker.example" },
		});
		expect([403, 404]).toContain(before.status);
		const phasePatch = await fx.org.json(
			"PATCH",
			`${fx.base}/phase`,
			{ phase: "published" },
			{
				headers: { origin: "https://attacker.example" },
			},
		);
		expect(phasePatch.status).toBe(403);
		expect(phasePatch.body).toMatchObject({ code: "forbidden" });
		const still = await fx.pub.json<{ event: { phase: string } }>("GET", fx.base);
		expect(still.body.event.phase).toBe("judging");
	});

	it("Content-Type must be application/json -> 415; parameters like charset are accepted", async () => {
		const fresh = () => h.client("203.0.113.71");
		const url = `${fx.base}/auth/login`;

		expect(
			(await fresh().json("POST", url, { email: "a", password: "b" }, { noContentType: true })).status,
		).toBe(415);
		expect(
			(
				await fresh().json(
					"POST",
					url,
					{ email: "a", password: "b" },
					{ headers: { "content-type": "text/plain" } },
				)
			).status,
		).toBe(415);
		const form = await fresh().json("POST", url, undefined, {
			rawBody: "email=a&password=b",
			headers: { "content-type": "application/x-www-form-urlencoded" },
		});
		expect(form.status).toBe(415);
		expect(form.body).toMatchObject({ code: "unsupported_media_type" });

		const withCharset = await fresh().json(
			"POST",
			url,
			{ email: "a@b.example", password: "wrong-password" },
			{
				headers: { "content-type": "application/json; charset=utf-8" },
			},
		);
		expect(withCharset.status).toBe(401);
	});

	it("body size: >64 KB rejected with 413; exactly at the guard layer nothing is processed", async () => {
		const big = `{"email":"${"a".repeat(MAX_JSON_BYTES + 100)}","password":"x"}`;
		const res = await h.client("203.0.113.72").json("POST", `${fx.base}/auth/login`, undefined, {
			rawBody: big,
		});
		expect(res.status).toBe(413);
		expect(res.body).toMatchObject({ code: "payload_too_large" });

		// Mutating route with an empty JSON body still passes CSRF and hits handler validation.
		const empty = await h
			.client("203.0.113.73")
			.json("POST", `${fx.base}/projects`, undefined, { rawBody: "" });
		expect(empty.status).toBe(403); // unauthenticated; CSRF layer did not reject it
	});

	it("security headers on success, 404 and error responses; API 404s are JSON", async () => {
		const bundle = await fx.pub.get(fx.base);
		expect(bundle.status).toBe(200);
		assertSecurityHeaders(bundle.headers);

		const unknownEvent = await fx.pub.json<{ error: string; code: string }>(
			"GET",
			"/api/events/no-such-event",
		);
		expect(unknownEvent.status).toBe(404);
		expect(unknownEvent.body).toMatchObject({ code: "not_found" });
		expect(unknownEvent.headers.get("cache-control")).toBe("no-store");
		assertSecurityHeaders(unknownEvent.headers);
		expect(JSON.stringify(unknownEvent.body)).not.toMatch(/stack|at .*\.ts/i);

		const unknownRoute = await fx.pub.json<{ error: string; code: string }>(
			"GET",
			"/api/does/not/exist",
		);
		expect(unknownRoute.status).toBe(404);
		expect(unknownRoute.body).toEqual({ error: "Not found", code: "not_found" });
		assertSecurityHeaders(unknownRoute.headers);

		const denied = await fx.pub.json("GET", `${fx.base}/audit`);
		expect(denied.status).toBe(403);
		expect(denied.headers.get("cache-control")).toBe("no-store");
		assertSecurityHeaders(denied.headers);
	});

	it("rate limiting stores only hashed bucket keys, never the raw IP", async () => {
		const ip = "203.0.113.88";
		const client = h.client(ip);
		await client.json("POST", `${fx.base}/auth/login`, {
			email: "x@y.example",
			password: "nope-nope-nope",
		});

		const rows = await dbAll<{ bucket_key: string }>(h.db, "SELECT bucket_key FROM rate_buckets");
		expect(rows.length).toBeGreaterThan(0);
		for (const row of rows) {
			expect(row.bucket_key).toMatch(/^[0-9a-f]{64}$/);
			expect(row.bucket_key).not.toContain(ip);
		}
		// Keep the value referenced so the intent (raw IP never persisted) is explicit.
		expect(JSON.stringify(rows)).not.toContain(ip);
	});

	it("error mapper: ApiError -> exact status/code/message; ZodError -> 400 concise issues; unknown -> generic 500", () => {
		const apiErr = mapError(new ApiError(409, "phase_locked", "Locked now"));
		expect(apiErr).toEqual({ status: 409, body: { error: "Locked now", code: "phase_locked" } });

		let zodErr: unknown;
		try {
			z.object({ title: z.string().min(3), count: z.number().int() }).parse({
				title: "x",
				count: "no",
			});
		} catch (e) {
			zodErr = e;
		}
		expect(zodErr).toBeInstanceOf(ZodError);
		const zres = mapError(zodErr);
		expect(zres.status).toBe(400);
		expect(zres.body).toMatchObject({ error: "Validation failed", code: "validation_error" });
		const issues = zres.body.issues as Array<{ path: string; message: string }>;
		expect(issues.length).toBe(2);
		expect(issues.map((i) => i.path).sort()).toEqual(["count", "title"]);

		const leaky = new Error(
			"SQLITE_CONSTRAINT: UNIQUE failed on table sessions; password_hash=pbkdf2$secret",
		);
		const unknown = mapError(leaky);
		expect(unknown).toEqual({
			status: 500,
			body: { error: "Internal server error", code: "internal_error" },
		});
		expect(JSON.stringify(unknown.body)).not.toMatch(/SQLITE|sessions|password_hash/);
		// Non-Error throwables are also collapsed.
		expect(mapError("raw string with secrets")).toEqual({
			status: 500,
			body: { error: "Internal server error", code: "internal_error" },
		});
	});

	it("readJson helper enforces object shape, JSON syntax and the 64 KB byte cap", async () => {
		const fakeContext = (text: string) =>
			({ req: { text: async () => text } }) as unknown as Parameters<typeof readJson>[0];

		expect(await readJson(fakeContext(""))).toEqual({});
		expect(await readJson(fakeContext("  "))).toEqual({});
		expect(await readJson(fakeContext('{"a":1}'))).toEqual({ a: 1 });

		await expect(readJson(fakeContext("{bad json"))).rejects.toMatchObject({ status: 400 });
		await expect(readJson(fakeContext("[1,2,3]"))).rejects.toMatchObject({ status: 400 });
		await expect(readJson(fakeContext('"just a string"'))).rejects.toMatchObject({ status: 400 });
		await expect(readJson(fakeContext("null"))).rejects.toMatchObject({ status: 400 });

		// Multi-byte characters count by UTF-8 byte length, not code units.
		const multiByte = `{"s":"${"é".repeat(MAX_JSON_BYTES / 2 + 10)}"}`;
		expect(multiByte.length).toBeLessThan(MAX_JSON_BYTES);
		await expect(readJson(fakeContext(multiByte))).rejects.toMatchObject({
			status: 413,
			code: "payload_too_large",
		});
	});
});
