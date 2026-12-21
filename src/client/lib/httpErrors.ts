/**
 * Pure helpers shared by HttpApiAdapter: URL building, ETag version parsing and
 * turning the Worker's `{ error, code, issues? }` body into a concise message.
 */
export interface ParsedErrorBody {
	error?: unknown;
	code?: unknown;
	issues?: Array<{ path?: unknown; message?: unknown }>;
}

export function enc(segment: string): string {
	return encodeURIComponent(segment);
}

/** Appends the defined entries of `query` as a query string (URL-encoded). */
export function withQuery(
	path: string,
	query: Record<string, string | number | boolean | undefined>,
): string {
	const params = new URLSearchParams();
	for (const [k, v] of Object.entries(query)) {
		if (v !== undefined) params.set(k, String(v));
	}
	const qs = params.toString();
	return qs ? `${path}?${qs}` : path;
}

/** Reads the numeric version out of a bundle ETag like `"v12-organizer"`. */
export function etagVersion(etag: string | null | undefined): number | undefined {
	if (!etag) return undefined;
	const m = /v(\d+)-/.exec(etag);
	return m ? Number(m[1]) : undefined;
}

/** Turns `{ error, code, issues? }` into a concise human message (max 3 issues). */
export function describeErrorBody(body: ParsedErrorBody, fallback: string): string {
	const base = typeof body.error === "string" && body.error ? body.error : fallback;
	if (!Array.isArray(body.issues) || body.issues.length === 0) return base;
	const parts = body.issues.slice(0, 3).map((issue) => {
		const message = typeof issue?.message === "string" ? issue.message : "invalid value";
		const rawPath = issue?.path;
		const pathStr = Array.isArray(rawPath)
			? rawPath.filter((p) => p !== undefined && p !== null).join(".")
			: typeof rawPath === "string"
				? rawPath
				: "";
		return pathStr ? `${pathStr}: ${message}` : message;
	});
	if (parts.length === 0) return base;
	const suffix =
		body.issues.length > parts.length ? ` (+${body.issues.length - parts.length} more)` : "";
	return `${base} — ${parts.join("; ")}${suffix}`;
}
