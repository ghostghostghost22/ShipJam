/**
 * Phase 8 optional integrations (Resend invite email, Discord phase webhook)
 * and the strict SPA HTML CSP. Outbound fetch() calls from inside the Worker
 * are captured with Miniflare's `outboundService`; nothing reaches the
 * network. R2 upload storage is covered in `tests/worker/uploads.test.ts`.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
	buildPhaseChangePayload,
	isValidDiscordWebhookUrl,
	notifyDiscordPhaseChange,
} from "../../src/worker/integrations/discord";
import type { Env } from "../../src/worker/types";
import { createFixture } from "./fixtures";
import { createHarness, type Harness } from "./harness";

const HTML_CSP =
	"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' https: data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'";

interface Captured {
	url: string;
	method: string;
	authorization: string | null;
	body: string;
}

const harnesses: Harness[] = [];
afterEach(async () => {
	await Promise.all(harnesses.splice(0).map((h) => h.dispose()));
});

async function tracked(options: Parameters<typeof createHarness>[0]) {
	const h = await createHarness(options);
	harnesses.push(h);
	return h;
}

function outboundSpy(reply: () => Response) {
	const calls: Captured[] = [];
	const handler = async (request: Request): Promise<Response> => {
		calls.push({
			url: request.url,
			method: request.method,
			authorization: request.headers.get("authorization"),
			body: await request.text(),
		});
		return reply();
	};
	return { calls, handler };
}

async function waitFor(check: () => boolean, ms = 2000): Promise<void> {
	const started = Date.now();
	while (!check() && Date.now() - started < ms) {
		await new Promise((resolve) => setTimeout(resolve, 15));
	}
}

describe("Resend invite email", () => {
	it("is skipped when RESEND_API_KEY is unset and never calls fetch", async () => {
		const spy = outboundSpy(() => new Response("{}", { status: 200 }));
		const h = await tracked({ outboundService: spy.handler });
		const fx = await createFixture(h, { slug: "resend-off", phase: "submissions" });
		const res = await fx.org.json<{
			token: string;
			url: string;
			emailDelivery: { sent: boolean; reason: string };
		}>("POST", `${fx.base}/invites`, {
			role: "judge",
			label: "Email off",
			sendToEmail: "judge@example.com",
		});
		expect(res.status).toBe(201);
		expect(res.body.emailDelivery).toEqual({ sent: false, reason: "resend_not_configured" });
		expect(res.body.token).toBeTruthy();
		expect(res.body.url).toContain("/join/");
		expect(spy.calls).toHaveLength(0);
	});

	it("escapes HTML in the email body and never puts the API key in the payload", async () => {
		const secret = "re_test_secret_key_123";
		const spy = outboundSpy(() => new Response(JSON.stringify({ id: "email_1" }), { status: 200 }));
		const h = await tracked({
			bindings: { RESEND_API_KEY: secret },
			outboundService: spy.handler,
		});
		const fx = await createFixture(h, {
			slug: "resend-on",
			name: 'Northstar <script>alert("x")</script> & Friends',
		});
		const res = await fx.org.json<{
			url: string;
			emailDelivery: { sent: boolean };
		}>("POST", `${fx.base}/invites`, {
			role: "judge",
			label: 'Guest <img src=x onerror="alert(1)">',
			sendToEmail: "judge@example.com",
		});
		expect(res.status).toBe(201);
		expect(res.body.emailDelivery).toEqual({ sent: true });
		expect(spy.calls).toHaveLength(1);
		const call = spy.calls[0] as Captured;
		expect(call.url).toBe("https://api.resend.com/emails");
		expect(call.method).toBe("POST");
		expect(call.authorization).toBe(`Bearer ${secret}`);
		expect(call.body).not.toContain(secret);
		const payload = JSON.parse(call.body) as {
			from: string;
			to: string[];
			subject: string;
			html: string;
			text: string;
		};
		expect(payload.to).toEqual(["judge@example.com"]);
		expect(payload.from).toBe("ShipJam <onboarding@resend.dev>");
		expect(payload.html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
		expect(payload.html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
		expect(payload.html).not.toContain("<script>");
		expect(payload.html).not.toContain("<img src=x");
		expect(payload.html).toContain(`${res.body.url}`);
		expect(payload.text).toContain("Northstar <script>");
		expect(payload.text).toContain(res.body.url);
	});

	it("returns sent:false on provider 500 while invite creation still returns 201", async () => {
		const spy = outboundSpy(() => new Response("upstream exploded", { status: 500 }));
		const h = await tracked({
			bindings: { RESEND_API_KEY: "re_test_key_500" },
			outboundService: spy.handler,
		});
		const fx = await createFixture(h, { slug: "resend-500" });
		const res = await fx.org.json<{ token: string; emailDelivery: unknown }>(
			"POST",
			`${fx.base}/invites`,
			{ role: "team", label: "Team", sendToEmail: "team@example.com" },
		);
		expect(res.status).toBe(201);
		expect(res.body.token).toBeTruthy();
		expect(res.body.emailDelivery).toEqual({
			sent: false,
			reason: "provider_error",
			status: 500,
		});
		// Invalid recipient is rejected before any provider call.
		const bad = await fx.org.json("POST", `${fx.base}/invites`, {
			role: "judge",
			sendToEmail: "not-an-email",
		});
		expect(bad.status).toBe(400);
		expect(spy.calls).toHaveLength(1);
		// Omitting sendToEmail preserves the original response shape.
		const plain = await fx.org.json<Record<string, unknown>>("POST", `${fx.base}/invites`, {
			role: "judge",
		});
		expect(plain.status).toBe(201);
		expect("emailDelivery" in plain.body).toBe(false);
		expect(spy.calls).toHaveLength(1);
	});
});

describe("Discord webhook", () => {
	it("rejects non-Discord, non-https and malformed webhook URLs (SSRF guard)", () => {
		const bad = [
			"http://discord.com/api/webhooks/123456789/abc",
			"https://evil.com/api/webhooks/123456789/abc",
			"https://discord.com/other",
			"https://discord.com/api/webhooks/123456789/abc/extra",
			"https://discord.com/api/webhooks/not-a-number/abc",
			"https://discord.com.evil.com/api/webhooks/123456789/abc",
			"https://127.0.0.1/api/webhooks/123456789/abc",
			"https://localhost/api/webhooks/123456789/abc",
			"https://[::1]/api/webhooks/123456789/abc",
			"https://user:pass@discord.com/api/webhooks/123456789/abc",
			"https://discordapp.com/api/v10/webhooks/123456789/abc",
			"discord.com/api/webhooks/123456789/abc",
			"",
		];
		for (const url of bad) expect(isValidDiscordWebhookUrl(url), url).toBe(false);
		expect(isValidDiscordWebhookUrl("https://discord.com/api/webhooks/123456789/abc_DEF-1.2")).toBe(
			true,
		);
		expect(isValidDiscordWebhookUrl("https://discordapp.com/api/webhooks/42/token")).toBe(true);
	});

	it("returns a reason instead of throwing when unset or invalid", async () => {
		const fakeEnv = (webhook?: string): Env =>
			({ DISCORD_WEBHOOK_URL: webhook, ASSETS: {} as Fetcher }) as Env;
		const input = { eventTitle: "T", slug: "s", phase: "judging", origin: "http://localhost" };
		expect(await notifyDiscordPhaseChange(fakeEnv(), input)).toEqual({
			sent: false,
			reason: "discord_not_configured",
		});
		expect(
			await notifyDiscordPhaseChange(fakeEnv("https://evil.com/api/webhooks/1/x"), input),
		).toEqual({ sent: false, reason: "invalid_webhook_url" });
		const payload = buildPhaseChangePayload(input);
		expect(payload.allowed_mentions).toEqual({ parse: [] });
	});

	it("posts allowed_mentions {parse: []} on phase change and stays 200 even if Discord fails", async () => {
		const webhook = "https://discord.com/api/webhooks/123456789/abc_DEF-1";
		let status = 204;
		const spy = outboundSpy(() => new Response(null, { status }));
		const h = await tracked({
			bindings: { DISCORD_WEBHOOK_URL: webhook },
			outboundService: spy.handler,
		});
		const fx = await createFixture(h, { slug: "discord-on", name: "Discord Demo" });
		const first = await fx.org.json("PATCH", `${fx.base}/phase`, { phase: "deliberation" });
		expect(first.status).toBe(200);
		await waitFor(() => spy.calls.length >= 1);
		expect(spy.calls).toHaveLength(1);
		const call = spy.calls[0] as Captured;
		expect(call.url).toBe(webhook);
		expect(call.method).toBe("POST");
		const payload = JSON.parse(call.body) as { content: string; allowed_mentions: unknown };
		expect(payload.allowed_mentions).toEqual({ parse: [] });
		expect(payload.content).toContain("Discord Demo");
		expect(payload.content).toContain("deliberation");

		status = 500;
		const second = await fx.org.json("PATCH", `${fx.base}/phase`, { phase: "published" });
		expect(second.status).toBe(200);
		await waitFor(() => spy.calls.length >= 2);
		expect(spy.calls).toHaveLength(2);
	});

	it("never calls outbound fetch when the configured webhook URL is invalid", async () => {
		const spy = outboundSpy(() => new Response(null, { status: 204 }));
		const h = await tracked({
			bindings: { DISCORD_WEBHOOK_URL: "https://evil.example/api/webhooks/1/abc" },
			outboundService: spy.handler,
		});
		const fx = await createFixture(h, { slug: "discord-bad", phase: "judging" });
		const res = await fx.org.json("PATCH", `${fx.base}/phase`, { phase: "deliberation" });
		expect(res.status).toBe(200);
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(spy.calls).toHaveLength(0);
	});
});

describe("SPA HTML CSP + static asset pass-through", () => {
	it("adds strict CSP and frame headers to HTML but leaves hashed assets untouched", async () => {
		const h = await tracked({ withD1: false, withAssets: true });
		for (const path of ["/", "/e/northstar-2026"]) {
			const res = await h.dispatch(`http://localhost${path}`);
			expect(res.status, path).toBe(200);
			expect(res.headers.get("content-type")).toContain("text/html");
			expect(res.headers.get("content-security-policy")).toBe(HTML_CSP);
			expect(res.headers.get("x-content-type-options")).toBe("nosniff");
			expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
			expect(res.headers.get("x-frame-options")).toBe("DENY");
		}

		const assets: Array<[string, string]> = [
			["/assets/index-abc123.js", "text/javascript; charset=utf-8"],
			["/assets/index-abc123.css", "text/css; charset=utf-8"],
			["/assets/font-abc123.woff2", "font/woff2"],
		];
		for (const [path, type] of assets) {
			const res = await h.dispatch(`http://localhost${path}`);
			expect(res.status, path).toBe(200);
			expect(res.headers.get("content-type"), path).toBe(type);
			expect(res.headers.get("cache-control"), path).toBe("public, max-age=31536000, immutable");
			expect(res.headers.get("content-security-policy"), path).toBeNull();
		}
	});
});
