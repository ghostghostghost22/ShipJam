/**
 * Picks a cover-image URL that is both safe and worth requesting.
 *  - Accepts `http(s)` URLs and Worker-served `/api/uploads/events/...` paths;
 *    `javascript:`, `data:` and every other scheme stay rejected.
 *  - Treats RFC 2606 placeholder hosts (`*.example`, `*.invalid`,
 *    `example.com|net|org`) as "no image": they can never resolve, and the
 *    seed uses them for demo data. Returning null keeps the procedural cover
 *    art and avoids a doomed network request (and its console error).
 */
import { safeImageUrlSchema } from "../../core/schemas";

export function isReservedPlaceholderHost(hostname: string): boolean {
	const host = hostname.toLowerCase();
	return (
		host === "example.com" ||
		host === "example.net" ||
		host === "example.org" ||
		host.endsWith(".example") ||
		host.endsWith(".invalid")
	);
}

export function loadableImageUrl(url: string | null | undefined): string | null {
	const trimmed = url?.trim();
	if (!trimmed) return null;
	if (!safeImageUrlSchema.safeParse(trimmed).success) return null;
	if (trimmed.startsWith("/")) return trimmed;
	try {
		const parsed = new URL(trimmed);
		if (isReservedPlaceholderHost(parsed.hostname)) return null;
	} catch {
		return null;
	}
	return trimmed;
}
