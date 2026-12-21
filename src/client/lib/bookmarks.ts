/**
 * Local project bookmarks — stored per event slug in localStorage.
 * All storage access is guarded so private browsing / quota errors never throw.
 */
const KEY_PREFIX = "shipjam_bookmarks:";
const MAX_BOOKMARKS = 500;

function storageKey(slug: string): string {
	return `${KEY_PREFIX}${slug}`;
}

function readRaw(slug: string): string | null {
	try {
		return globalThis.localStorage?.getItem(storageKey(slug)) ?? null;
	} catch {
		return null;
	}
}

function writeRaw(slug: string, ids: readonly string[]): void {
	try {
		globalThis.localStorage?.setItem(storageKey(slug), JSON.stringify(ids.slice(0, MAX_BOOKMARKS)));
	} catch {
		/* storage unavailable: bookmarks simply do not persist */
	}
}

export function loadBookmarks(slug: string): Set<string> {
	const raw = readRaw(slug);
	if (!raw) return new Set();
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return new Set();
		const out = new Set<string>();
		for (const item of parsed) {
			if (typeof item === "string" && item) out.add(item);
			if (out.size >= MAX_BOOKMARKS) break;
		}
		return out;
	} catch {
		return new Set();
	}
}

export function saveBookmarks(slug: string, ids: Iterable<string>): void {
	writeRaw(
		slug,
		[...new Set(ids)].filter((id) => typeof id === "string" && id.length > 0),
	);
}

export function isBookmarked(slug: string, projectId: string): boolean {
	return loadBookmarks(slug).has(projectId);
}

/** Adds or removes a project id and returns the updated set. */
export function toggleBookmark(slug: string, projectId: string): Set<string> {
	const next = loadBookmarks(slug);
	if (next.has(projectId)) next.delete(projectId);
	else next.add(projectId);
	saveBookmarks(slug, next);
	return next;
}
