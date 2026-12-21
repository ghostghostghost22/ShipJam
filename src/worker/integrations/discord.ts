/**
 * Optional Discord webhook notifier for event phase changes.
 *
 * Inactive unless `DISCORD_WEBHOOK_URL` is bound AND validates as a real
 * Discord webhook URL (SSRF guard: https only, exact Discord hostname, strict
 * webhook path). Never throws; callers fire-and-forget via `waitUntil`.
 */
import type { Env } from "../types";

export interface DiscordPhaseChangeInput {
	eventTitle: string;
	slug: string;
	phase: string;
	/** Request origin (http/https only) used to link to the event. */
	origin: string;
}

export type DiscordNotifyReason =
	"discord_not_configured" | "invalid_webhook_url" | "provider_error";

export interface DiscordNotifyResult {
	sent: boolean;
	reason?: DiscordNotifyReason;
	status?: number;
}

const WEBHOOK_PATH_RE = /^\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+$/;
const DISCORD_HOSTS = new Set(["discord.com", "discordapp.com"]);

/** https only, hostname exactly discord.com / discordapp.com, strict webhook path. */
export function isValidDiscordWebhookUrl(raw: string): boolean {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		return false;
	}
	if (url.protocol !== "https:") return false;
	if (url.username || url.password) return false;
	if (url.port && url.port !== "443") return false;
	if (!DISCORD_HOSTS.has(url.hostname.toLowerCase())) return false;
	return WEBHOOK_PATH_RE.test(url.pathname);
}

function safeEventOrigin(origin: string): string | null {
	try {
		const url = new URL(origin);
		return url.protocol === "http:" || url.protocol === "https:" ? url.origin : null;
	} catch {
		return null;
	}
}

/** Builds the webhook payload with mentions disabled. Exported for tests. */
export function buildPhaseChangePayload(input: DiscordPhaseChangeInput): Record<string, unknown> {
	const origin = safeEventOrigin(input.origin);
	const link = origin ? ` ${origin}/e/${encodeURIComponent(input.slug)}` : "";
	return {
		content: `ShipJam: "${input.eventTitle}" moved to phase **${input.phase}**.${link}`,
		allowed_mentions: { parse: [] },
	};
}

export async function notifyDiscordPhaseChange(
	env: Env,
	input: DiscordPhaseChangeInput,
): Promise<DiscordNotifyResult> {
	const raw = env.DISCORD_WEBHOOK_URL?.trim();
	if (!raw) return { sent: false, reason: "discord_not_configured" };
	if (!isValidDiscordWebhookUrl(raw)) return { sent: false, reason: "invalid_webhook_url" };

	try {
		const res = await fetch(raw, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(buildPhaseChangePayload(input)),
			signal: AbortSignal.timeout(5000),
		});
		if (!res.ok) return { sent: false, reason: "provider_error", status: res.status };
		return { sent: true };
	} catch {
		return { sent: false, reason: "provider_error" };
	}
}

/**
 * Runs a never-throwing promise in the background. Uses `waitUntil` when an
 * ExecutionContext exists (production Workers) and falls back to a detached
 * promise in environments without one (some Miniflare/test setups).
 */
export function runInBackground(
	c: { readonly executionCtx: unknown },
	task: Promise<unknown>,
): void {
	const safe = task.catch(() => undefined);
	let ctx: { waitUntil?: (promise: Promise<unknown>) => void } | undefined;
	try {
		ctx = c.executionCtx as { waitUntil?: (promise: Promise<unknown>) => void } | undefined;
	} catch {
		ctx = undefined;
	}
	if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(safe);
	else void safe;
}
