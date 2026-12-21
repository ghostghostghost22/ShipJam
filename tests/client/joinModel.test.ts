import { describe, expect, it } from "vitest";
import {
	INVITE_TOKEN_MAX,
	isPlausibleInviteToken,
	isRealSession,
	loginErrorMessage,
	normalizeInviteToken,
	postAuthPath,
	redeemErrorMessage,
} from "../../src/client/lib/joinModel";

describe("normalizeInviteToken", () => {
	it("trims a raw token", () => {
		expect(normalizeInviteToken("  abc_123-XYZ  ")).toBe("abc_123-XYZ");
	});

	it("extracts the token from a pasted invite URL", () => {
		expect(normalizeInviteToken("https://shipjam.example/e/harbor-2027/join/tok_abc-123")).toBe(
			"tok_abc-123",
		);
		expect(normalizeInviteToken("/e/harbor-2027/join/tok%2F1?utm=email#top")).toBe("tok%2F1");
		expect(normalizeInviteToken("tok_abc/extra?x=1")).toBe("tok_abc");
	});

	it("checks plausibility bounds", () => {
		expect(isPlausibleInviteToken("short")).toBe(false);
		expect(isPlausibleInviteToken("tok_abc_123")).toBe(true);
		expect(isPlausibleInviteToken("has space inside")).toBe(false);
		expect(isPlausibleInviteToken("x".repeat(INVITE_TOKEN_MAX + 1))).toBe(false);
	});
});

describe("auth error copy", () => {
	it("maps redeem statuses to distinct, non-empty messages", () => {
		const msgs = [404, 403, 409, 429].map((s) => redeemErrorMessage(s, "fallback"));
		for (const m of msgs) expect(m.length).toBeGreaterThan(0);
		expect(new Set(msgs).size).toBe(4);
		expect(redeemErrorMessage(404, "x").toLowerCase()).toContain("valid");
		expect(redeemErrorMessage(403, "x").toLowerCase()).toContain("expired");
		expect(redeemErrorMessage(409, "x").toLowerCase()).toContain("used");
		expect(redeemErrorMessage(429, "x").toLowerCase()).toContain("too many");
		expect(redeemErrorMessage(500, "Server exploded")).toBe("Server exploded");
		expect(redeemErrorMessage(500, "")).toContain("Could not redeem");
	});

	it("maps login statuses", () => {
		expect(loginErrorMessage(401, "x").toLowerCase()).toContain("invalid email or password");
		expect(loginErrorMessage(429, "x").toLowerCase()).toContain("too many");
		expect(loginErrorMessage(500, "Boom")).toBe("Boom");
		expect(loginErrorMessage(500, "")).toContain("Could not sign in");
	});
});

describe("post-auth helpers", () => {
	it("routes each role to its landing page", () => {
		expect(postAuthPath("judge", "northstar-2026")).toBe("/e/northstar-2026/judge");
		expect(postAuthPath("team", "harbor-2027")).toBe("/e/harbor-2027/team");
		expect(postAuthPath("organizer", "harbor-2027")).toBe("/e/harbor-2027");
		expect(postAuthPath("organizer", "northstar-2026")).toBe("/");
		expect(postAuthPath("public", "harbor-2027")).toBe("/e/harbor-2027");
	});

	it("detects only real, non-demo sessions", () => {
		expect(isRealSession(null)).toBe(false);
		expect(isRealSession({ authenticated: false, isDemoSession: false })).toBe(false);
		expect(isRealSession({ authenticated: true, isDemoSession: true })).toBe(false);
		expect(isRealSession({ authenticated: true, isDemoSession: false })).toBe(true);
	});
});
