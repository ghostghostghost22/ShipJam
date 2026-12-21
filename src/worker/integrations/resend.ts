/**
 * Optional Resend transactional email adapter for invite delivery.
 *
 * Completely inactive unless `RESEND_API_KEY` is bound: the caller still gets
 * a `{ sent: false, reason }` result and the invite endpoint stays 201. The
 * adapter never throws and never logs the API key, invite token or URL.
 */
import type { Env } from "../types";

export interface InviteEmailInput {
	to: string;
	eventTitle: string;
	role: string;
	/** Absolute invite URL — only ever placed inside the email body. */
	inviteUrl: string;
	label?: string;
}

export type EmailDeliveryReason = "resend_not_configured" | "missing_recipient" | "provider_error";

export interface EmailDeliveryResult {
	sent: boolean;
	reason?: EmailDeliveryReason;
	status?: number;
}

export const DEFAULT_RESEND_FROM = "ShipJam <onboarding@resend.dev>";
const RESEND_ENDPOINT = "https://api.resend.com/emails";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(raw: string): boolean {
	const value = raw.trim();
	return value.length > 0 && value.length <= 254 && EMAIL_RE.test(value);
}

export function escapeHtml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

const ROLE_LABEL: Record<string, string> = {
	judge: "judge",
	team: "team",
	organizer: "organizer",
};

/** Builds the escaped invite email body. Exported for tests. */
export function renderInviteEmailHtml(input: InviteEmailInput): string {
	const title = escapeHtml(input.eventTitle);
	const role = escapeHtml(ROLE_LABEL[input.role] ?? input.role);
	const label = input.label ? ` (${escapeHtml(input.label)})` : "";
	const url = escapeHtml(input.inviteUrl);
	return [
		`<h1>You're invited to ${title}</h1>`,
		`<p>You've been invited to join <strong>${title}</strong> on ShipJam as a ${role}${label}.</p>`,
		`<p><a href="${url}">Accept your invite</a></p>`,
		"<p>This invite link is single-use — do not forward it.</p>",
	].join("\n");
}

export async function sendInviteEmail(
	env: Env,
	input: InviteEmailInput,
): Promise<EmailDeliveryResult> {
	if (!env.RESEND_API_KEY) return { sent: false, reason: "resend_not_configured" };
	const to = input.to.trim();
	if (!to || !isValidEmail(to)) return { sent: false, reason: "missing_recipient" };

	const from = env.RESEND_FROM?.trim() || DEFAULT_RESEND_FROM;
	const subject = `You're invited to ${input.eventTitle} on ShipJam`;
	const payload = {
		from,
		to: [to],
		subject,
		text: `You've been invited to join ${input.eventTitle} on ShipJam as a ${ROLE_LABEL[input.role] ?? input.role}. Accept your invite: ${input.inviteUrl}`,
		html: renderInviteEmailHtml(input),
	};

	try {
		const res = await fetch(RESEND_ENDPOINT, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${env.RESEND_API_KEY}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify(payload),
			signal: AbortSignal.timeout(5000),
		});
		if (!res.ok) return { sent: false, reason: "provider_error", status: res.status };
		return { sent: true };
	} catch {
		// Network error / timeout — invite creation must still succeed.
		return { sent: false, reason: "provider_error" };
	}
}
