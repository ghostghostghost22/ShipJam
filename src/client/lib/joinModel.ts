/**
 * Pure helpers for the Join / Sign-in page: error copy mapping for invite
 * redemption and organizer login, token normalization, and post-auth landing
 * paths. Zero React / DOM imports.
 */
import type { UserRole } from "../../core/api";
import { galleryPath, judgePath, teamPath } from "./router";

export const INVITE_TOKEN_MIN = 16;
export const INVITE_TOKEN_MAX = 256;

/** Trims a pasted token or invite URL down to the raw token segment. */
export function normalizeInviteToken(input: string): string {
	let value = input.trim();
	// Accept a full invite URL (…/join/<token>) or a path pasted into the field.
	const joinIdx = value.lastIndexOf("/join/");
	if (joinIdx >= 0) value = value.slice(joinIdx + "/join/".length);
	const q = value.search(/[?#]/);
	if (q >= 0) value = value.slice(0, q);
	const slash = value.indexOf("/");
	if (slash >= 0) value = value.slice(0, slash);
	return value.trim();
}

/** Client-side shape check; the server remains the source of truth. */
export function isPlausibleInviteToken(token: string): boolean {
	return token.length >= 8 && token.length <= INVITE_TOKEN_MAX && !/\s/.test(token);
}

/** Human copy for a failed invite redemption: 404 invalid, 403 expired, 409 used, 429 limited. */
export function redeemErrorMessage(status: number, fallback: string): string {
	switch (status) {
		case 404:
			return "This invite link isn’t valid. Check that you copied the whole link, or ask the organizer for a new one.";
		case 403:
			return "This invite has expired. Ask the organizer to issue a fresh invite link.";
		case 409:
			return "This invite has already been used. Invite links work only once — ask the organizer for a new one.";
		case 429:
			return "Too many invite attempts. Wait a few minutes and try again.";
		default:
			return fallback || "Could not redeem this invite. Please try again.";
	}
}

/** Human copy for a failed organizer sign-in: 401 bad credentials, 429 limited. */
export function loginErrorMessage(status: number, fallback: string): string {
	switch (status) {
		case 401:
			return "Invalid email or password. Check your credentials and try again.";
		case 429:
			return "Too many sign-in attempts. Wait a few minutes and try again.";
		default:
			return fallback || "Could not sign in. Please try again.";
	}
}

/** Where a freshly signed-in user lands: judge → arena, team → portal, organizer → expo. */
export function postAuthPath(role: UserRole, slug: string): string {
	if (role === "judge") return judgePath(slug);
	if (role === "team") return teamPath(slug);
	return galleryPath(slug);
}

/** True when a real (non-demo) authenticated session is active. */
export function isRealSession(
	session: { authenticated: boolean; isDemoSession: boolean } | null,
): boolean {
	return Boolean(session?.authenticated && !session.isDemoSession);
}
