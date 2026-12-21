/**
 * Pure gallery query model: search matching, track membership, sorting and
 * filtering. Kept DOM-free so behavior is easy to reason about and test.
 */
import { isWithdrawn } from "../../core/matchmaking";
import type { ProjectRecord } from "../../core/types";

export type SortKey = "table" | "title" | "newest" | "tracks";
export type ViewMode = "grid" | "list";
export type TrackFilter = "all" | "saved" | `track:${string}`;

export const SORT_KINDS: readonly SortKey[] = ["table", "title", "newest", "tracks"];

export const SORT_LABELS: Record<SortKey, string> = {
	table: "Table Code",
	title: "A–Z",
	newest: "Newest",
	tracks: "Most Tracks",
};

/** Union of a project's primary track and any additional track ids. */
export function trackIdsOf(p: ProjectRecord): string[] {
	const ids = new Set<string>();
	if (p.trackId) ids.add(p.trackId);
	for (const id of p.trackIds ?? []) ids.add(id);
	return [...ids];
}

export function searchTerms(query: string): string[] {
	return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

function searchHaystack(p: ProjectRecord): string {
	return [p.title, p.tagline, p.description, p.tableCode, p.teamName, ...(p.techTags ?? [])]
		.filter((v): v is string => typeof v === "string" && v.length > 0)
		.join(" ")
		.toLowerCase();
}

export function matchesQuery(p: ProjectRecord, terms: readonly string[]): boolean {
	if (terms.length === 0) return true;
	const hay = searchHaystack(p);
	return terms.every((t) => hay.includes(t));
}

export function compareProjects(a: ProjectRecord, b: ProjectRecord, sort: SortKey): number {
	switch (sort) {
		case "table": {
			if (a.tableCode && b.tableCode) {
				const c = a.tableCode.localeCompare(b.tableCode, undefined, { numeric: true });
				if (c !== 0) return c;
			} else if (a.tableCode) return -1;
			else if (b.tableCode) return 1;
			return a.title.localeCompare(b.title);
		}
		case "newest": {
			const ca = a.createdAt ?? "";
			const cb = b.createdAt ?? "";
			if (ca !== cb) return cb.localeCompare(ca);
			return a.title.localeCompare(b.title);
		}
		case "tracks": {
			const diff = trackIdsOf(b).length - trackIdsOf(a).length;
			return diff !== 0 ? diff : a.title.localeCompare(b.title);
		}
		default:
			return a.title.localeCompare(b.title);
	}
}

/** Counts projects per track id (a project counts once per track it belongs to). */
export function countByTrack(projects: readonly ProjectRecord[]): Map<string, number> {
	const counts = new Map<string, number>();
	for (const p of projects) {
		for (const id of trackIdsOf(p)) counts.set(id, (counts.get(id) ?? 0) + 1);
	}
	return counts;
}

export interface GallerySelection {
	query: string;
	includeWithdrawn: boolean;
	trackFilter: TrackFilter;
	bookmarks: ReadonlySet<string>;
	sort: SortKey;
}

/** Applies search + withdrawn visibility + the active track/saved pill, then sorts. */
export function selectVisibleProjects(
	projects: readonly ProjectRecord[],
	sel: GallerySelection,
): ProjectRecord[] {
	const terms = searchTerms(sel.query);
	let list = projects.filter(
		(p) => (sel.includeWithdrawn || !isWithdrawn(p)) && matchesQuery(p, terms),
	);
	if (sel.trackFilter === "saved") {
		list = list.filter((p) => sel.bookmarks.has(p.id));
	} else if (sel.trackFilter !== "all") {
		const trackId = sel.trackFilter.slice("track:".length);
		list = list.filter((p) => trackIdsOf(p).includes(trackId));
	}
	return [...list].sort((a, b) => compareProjects(a, b, sel.sort));
}
