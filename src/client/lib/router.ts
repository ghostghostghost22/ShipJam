/**
 * Zero-dependency pathname router (pure parse/format + tiny History hook).
 * Parse/format never touch the DOM, so they run cleanly in Node tests.
 */
import { useEffect, useMemo, useState } from "react";

export const DEFAULT_EVENT_SLUG = "northstar-2026";

export type Route =
	| { name: "gallery"; slug: string }
	| { name: "project"; slug: string; projectId: string }
	| { name: "map"; slug: string }
	| { name: "judge"; slug: string }
	| { name: "team"; slug: string }
	| { name: "vote"; slug: string }
	| { name: "results"; slug: string }
	| { name: "lab"; slug: string }
	| { name: "print"; slug: string }
	| { name: "organizer"; slug: string }
	| { name: "join"; slug: string; token?: string }
	| { name: "create" }
	| { name: "not_found"; path: string };

/** Event sections that share the sub-nav bar. */
export type EventSection =
	"expo" | "map" | "judge" | "team" | "vote" | "results" | "lab" | "print" | "organizer" | "join";

/** Slug-less event sub-pages (`/e/:slug/<section>`). */
const SIMPLE_SECTIONS = [
	"map",
	"judge",
	"team",
	"vote",
	"results",
	"lab",
	"print",
	"organizer",
	"join",
] as const;

type SimpleSection = (typeof SIMPLE_SECTIONS)[number];

function isSimpleSection(value: string | undefined): value is SimpleSection {
	return value !== undefined && (SIMPLE_SECTIONS as readonly string[]).includes(value);
}

function safeDecode(segment: string): string | null {
	try {
		return decodeURIComponent(segment);
	} catch {
		return null;
	}
}

/** Parses a pathname (query/hash are ignored). Never throws. */
export function parseRoute(pathname: string): Route {
	const raw = typeof pathname === "string" && pathname ? pathname : "/";
	let path = raw;
	const q = path.indexOf("?");
	if (q >= 0) path = path.slice(0, q);
	const h = path.indexOf("#");
	if (h >= 0) path = path.slice(0, h);
	if (!path.startsWith("/")) path = `/${path}`;
	path = path.replace(/\/+$/, "") || "/";

	if (path === "/") return { name: "gallery", slug: DEFAULT_EVENT_SLUG };
	if (path === "/new") return { name: "create" };

	const parts = path.slice(1).split("/");
	if (parts[0] === "e" && parts.length === 2) {
		const slug = safeDecode(parts[1] as string);
		if (!slug) return { name: "not_found", path: raw };
		return { name: "gallery", slug };
	}
	if (parts[0] === "e" && parts.length === 4 && parts[2] === "p") {
		const slug = safeDecode(parts[1] as string);
		const projectId = safeDecode(parts[3] as string);
		if (!slug || !projectId) return { name: "not_found", path: raw };
		return { name: "project", slug, projectId };
	}
	if (parts[0] === "e" && parts.length === 3) {
		const slug = safeDecode(parts[1] as string);
		const section = parts[2];
		if (!slug) return { name: "not_found", path: raw };
		if (isSimpleSection(section)) return { name: section, slug };
	}
	if (parts[0] === "e" && parts.length === 4 && parts[2] === "join") {
		const slug = safeDecode(parts[1] as string);
		const token = safeDecode(parts[3] as string);
		if (!slug || !token) return { name: "not_found", path: raw };
		return { name: "join", slug, token };
	}
	return { name: "not_found", path: raw };
}

/** Formats a route into a canonical path. The flagship demo is served at "/". */
export function formatRoute(route: Route): string {
	switch (route.name) {
		case "gallery":
			return route.slug === DEFAULT_EVENT_SLUG ? "/" : `/e/${encodeURIComponent(route.slug)}`;
		case "project":
			return `/e/${encodeURIComponent(route.slug)}/p/${encodeURIComponent(route.projectId)}`;
		case "map":
		case "judge":
		case "team":
		case "vote":
		case "results":
		case "lab":
		case "print":
		case "organizer":
			return `/e/${encodeURIComponent(route.slug)}/${route.name}`;
		case "join":
			return route.token
				? `/e/${encodeURIComponent(route.slug)}/join/${encodeURIComponent(route.token)}`
				: `/e/${encodeURIComponent(route.slug)}/join`;
		case "create":
			return "/new";
		case "not_found":
			return route.path.startsWith("/") ? route.path : "/";
	}
}

export function galleryPath(slug: string): string {
	return formatRoute({ name: "gallery", slug });
}

export function projectPath(slug: string, projectId: string): string {
	return formatRoute({ name: "project", slug, projectId });
}

export function mapPath(slug: string): string {
	return formatRoute({ name: "map", slug });
}

export function judgePath(slug: string): string {
	return formatRoute({ name: "judge", slug });
}

export function teamPath(slug: string): string {
	return formatRoute({ name: "team", slug });
}

export function votePath(slug: string): string {
	return formatRoute({ name: "vote", slug });
}

export function resultsPath(slug: string): string {
	return formatRoute({ name: "results", slug });
}

export function labPath(slug: string): string {
	return formatRoute({ name: "lab", slug });
}

export function printPath(slug: string): string {
	return formatRoute({ name: "print", slug });
}

export function organizerPath(slug: string): string {
	return formatRoute({ name: "organizer", slug });
}

export function joinPath(slug: string, token?: string): string {
	return formatRoute({ name: "join", slug, token });
}

/** Slug of the event a route belongs to (null for 404; flagship for /new). */
export function activeSlugForRoute(route: Route): string | null {
	switch (route.name) {
		case "not_found":
			return null;
		case "create":
			return DEFAULT_EVENT_SLUG;
		default:
			return route.slug;
	}
}

/** Sub-nav tab highlighted for a route (null when no event section applies). */
export function eventSectionForRoute(route: Route): EventSection | null {
	switch (route.name) {
		case "gallery":
		case "project":
		case "create":
			return "expo";
		case "map":
			return "map";
		case "judge":
			return "judge";
		case "team":
			return "team";
		case "vote":
			return "vote";
		case "results":
			return "results";
		case "lab":
			return "lab";
		case "print":
			return "print";
		case "organizer":
			return "organizer";
		case "join":
			return "join";
		default:
			return null;
	}
}

/** Pushes (or replaces) history and notifies `useRoute`. Falls back to a hard load. */
export function navigate(path: string, opts?: { replace?: boolean }): void {
	if (typeof window === "undefined") return;
	try {
		if (opts?.replace) window.history.replaceState(null, "", path);
		else window.history.pushState(null, "", path);
		window.dispatchEvent(new PopStateEvent("popstate"));
	} catch {
		window.location.assign(path);
	}
}

export interface UseRouteResult {
	route: Route;
	pathname: string;
}

export function useRoute(): UseRouteResult {
	const [pathname, setPathname] = useState<string>(() =>
		typeof window === "undefined" ? "/" : window.location.pathname,
	);
	useEffect(() => {
		const onChange = () => setPathname(window.location.pathname);
		window.addEventListener("popstate", onChange);
		return () => window.removeEventListener("popstate", onChange);
	}, []);
	const route = useMemo(() => parseRoute(pathname), [pathname]);
	return { route, pathname };
}
