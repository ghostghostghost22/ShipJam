import { describe, expect, it } from "vitest";
import {
	activeSlugForRoute,
	DEFAULT_EVENT_SLUG,
	eventSectionForRoute,
	formatRoute,
	galleryPath,
	joinPath,
	judgePath,
	labPath,
	mapPath,
	organizerPath,
	parseRoute,
	printPath,
	projectPath,
	type Route,
	resultsPath,
	teamPath,
	votePath,
} from "../../src/client/lib/router";

describe("parseRoute", () => {
	it("serves the flagship demo on /", () => {
		expect(parseRoute("/")).toEqual({ name: "gallery", slug: "northstar-2026" });
		expect(DEFAULT_EVENT_SLUG).toBe("northstar-2026");
	});

	it("parses the event gallery route", () => {
		expect(parseRoute("/e/northstar-2026")).toEqual({ name: "gallery", slug: "northstar-2026" });
		expect(parseRoute("/e/harbor-2027")).toEqual({ name: "gallery", slug: "harbor-2027" });
	});

	it("parses the project detail route", () => {
		expect(parseRoute("/e/northstar-2026/p/p01")).toEqual({
			name: "project",
			slug: "northstar-2026",
			projectId: "p01",
		});
	});

	it("strips trailing slashes and repeated slashes at the end", () => {
		expect(parseRoute("/e/foo/")).toEqual({ name: "gallery", slug: "foo" });
		expect(parseRoute("/e/foo/p/p1/")).toEqual({ name: "project", slug: "foo", projectId: "p1" });
		expect(parseRoute("/new/")).toEqual({ name: "create" });
	});

	it("parses /new as the create route", () => {
		expect(parseRoute("/new")).toEqual({ name: "create" });
	});

	it("ignores query strings and hashes", () => {
		expect(parseRoute("/?utm_source=poster")).toEqual({ name: "gallery", slug: "northstar-2026" });
		expect(parseRoute("/e/foo?tab=grid#top")).toEqual({ name: "gallery", slug: "foo" });
		expect(parseRoute("/e/foo/p/p1?x=1#y")).toEqual({
			name: "project",
			slug: "foo",
			projectId: "p1",
		});
	});

	it("decodes percent-encoding in segments", () => {
		expect(parseRoute("/e/my%20event")).toEqual({ name: "gallery", slug: "my event" });
		expect(parseRoute("/e/my%20event/p/p%2F1")).toEqual({
			name: "project",
			slug: "my event",
			projectId: "p/1",
		});
		expect(parseRoute("/e/caf%C3%A9")).toEqual({ name: "gallery", slug: "café" });
	});

	it("never throws on malformed percent-encoding — returns not_found", () => {
		for (const bad of ["/e/%E0%A4%A", "/e/%", "/e/ok/p/%ZZ", "/e/%C0%AF/p/p1"]) {
			expect(() => parseRoute(bad), bad).not.toThrow();
			expect(parseRoute(bad), bad).toEqual({ name: "not_found", path: bad });
		}
	});

	it("returns not_found for unknown or incomplete paths", () => {
		for (const path of [
			"/foo",
			"/foo/bar",
			"/e",
			"/e/",
			"/e/a/p",
			"/e/a/p/b/c",
			"/e/a/x/b",
			"/NEW",
			"/new/extra",
			"/projects/p01",
		]) {
			const route = parseRoute(path);
			if (path === "/e/") {
				// "/e/" collapses to "/e" — still not a gallery.
				expect(route.name).toBe("not_found");
			} else {
				expect(route, path).toEqual({ name: "not_found", path });
			}
		}
	});

	it("treats empty or missing input as the root route", () => {
		expect(parseRoute("")).toEqual({ name: "gallery", slug: "northstar-2026" });
	});

	it("normalizes a missing leading slash", () => {
		expect(parseRoute("new")).toEqual({ name: "create" });
		expect(parseRoute("e/foo")).toEqual({ name: "gallery", slug: "foo" });
	});

	it("parses judge, team and join section routes", () => {
		expect(parseRoute("/e/northstar-2026/judge")).toEqual({ name: "judge", slug: "northstar-2026" });
		expect(parseRoute("/e/harbor-2027/team/")).toEqual({ name: "team", slug: "harbor-2027" });
		expect(parseRoute("/e/harbor-2027/join")).toEqual({ name: "join", slug: "harbor-2027" });
		expect(parseRoute("/e/harbor-2027/join")).not.toHaveProperty("token");
	});

	it("parses invite-token join URLs and decodes the token", () => {
		expect(parseRoute("/e/harbor-2027/join/tok_abc-123")).toEqual({
			name: "join",
			slug: "harbor-2027",
			token: "tok_abc-123",
		});
		expect(parseRoute("/e/harbor-2027/join/tok%2F1?ref=email#top")).toEqual({
			name: "join",
			slug: "harbor-2027",
			token: "tok/1",
		});
	});

	it("parses vote and results section routes", () => {
		expect(parseRoute("/e/northstar-2026/vote")).toEqual({ name: "vote", slug: "northstar-2026" });
		expect(parseRoute("/e/harbor-2027/vote/")).toEqual({ name: "vote", slug: "harbor-2027" });
		expect(parseRoute("/e/northstar-2026/results")).toEqual({
			name: "results",
			slug: "northstar-2026",
		});
		expect(parseRoute("/e/my%20event/results?track=ai#chart")).toEqual({
			name: "results",
			slug: "my event",
		});
	});

	it("parses the organizer command center route", () => {
		expect(parseRoute("/e/northstar-2026/organizer")).toEqual({
			name: "organizer",
			slug: "northstar-2026",
		});
		expect(parseRoute("/e/harbor-2027/organizer/")).toEqual({
			name: "organizer",
			slug: "harbor-2027",
		});
		expect(parseRoute("/e/my%20event/organizer?tab=judges#invites")).toEqual({
			name: "organizer",
			slug: "my event",
		});
	});

	it("parses the floor map, sim lab and print center routes", () => {
		expect(parseRoute("/e/northstar-2026/map")).toEqual({ name: "map", slug: "northstar-2026" });
		expect(parseRoute("/e/harbor-2027/map/")).toEqual({ name: "map", slug: "harbor-2027" });
		expect(parseRoute("/e/northstar-2026/lab")).toEqual({ name: "lab", slug: "northstar-2026" });
		expect(parseRoute("/e/northstar-2026/print")).toEqual({ name: "print", slug: "northstar-2026" });
		expect(parseRoute("/e/my%20event/print?tab=certs#qr")).toEqual({
			name: "print",
			slug: "my event",
		});
		expect(parseRoute("/e/northstar-2026/MAP")).toEqual({
			name: "not_found",
			path: "/e/northstar-2026/MAP",
		});
	});

	it("rejects malformed join, judge, team, vote, results, organizer, map, lab and print paths", () => {
		for (const bad of [
			"/e/a/join/b/c",
			"/e/a/judge/extra",
			"/e/a/team/x",
			"/e/a/vote/x",
			"/e/a/results/x",
			"/e/a/organizer/x",
			"/e/a/map/x",
			"/e/a/lab/x",
			"/e/a/print/x",
			"/e/a/map/extra/deep",
			"/e/%ZZ/judge",
			"/e/%ZZ/vote",
			"/e/%ZZ/results",
			"/e/%ZZ/organizer",
			"/e/%ZZ/map",
			"/e/%ZZ/lab",
			"/e/%ZZ/print",
			"/e/a/join/%ZZ",
			"/judge",
			"/vote",
			"/results",
			"/organizer",
			"/map",
			"/lab",
			"/print",
		]) {
			expect(parseRoute(bad), bad).toEqual({ name: "not_found", path: bad });
		}
	});
});

describe("formatRoute", () => {
	it("canonicalizes the flagship demo to / and other galleries to /e/:slug", () => {
		expect(formatRoute({ name: "gallery", slug: "northstar-2026" })).toBe("/");
		expect(formatRoute({ name: "gallery", slug: "harbor-2027" })).toBe("/e/harbor-2027");
	});

	it("formats project, create and not_found routes", () => {
		expect(formatRoute({ name: "project", slug: "northstar-2026", projectId: "p01" })).toBe(
			"/e/northstar-2026/p/p01",
		);
		expect(formatRoute({ name: "create" })).toBe("/new");
		expect(formatRoute({ name: "not_found", path: "/nope" })).toBe("/nope");
		expect(formatRoute({ name: "not_found", path: "relative" })).toBe("/");
	});

	it("percent-encodes path segments", () => {
		expect(formatRoute({ name: "gallery", slug: "my event" })).toBe("/e/my%20event");
		expect(formatRoute({ name: "project", slug: "a/b", projectId: "p 1?x" })).toBe(
			"/e/a%2Fb/p/p%201%3Fx",
		);
	});

	it("formats judge, team and join routes (never collapsed to /)", () => {
		expect(formatRoute({ name: "judge", slug: "northstar-2026" })).toBe("/e/northstar-2026/judge");
		expect(formatRoute({ name: "team", slug: "harbor-2027" })).toBe("/e/harbor-2027/team");
		expect(formatRoute({ name: "join", slug: "harbor-2027" })).toBe("/e/harbor-2027/join");
		expect(formatRoute({ name: "join", slug: "harbor-2027", token: "tok 1" })).toBe(
			"/e/harbor-2027/join/tok%201",
		);
		expect(judgePath("northstar-2026")).toBe("/e/northstar-2026/judge");
		expect(teamPath("northstar-2026")).toBe("/e/northstar-2026/team");
		expect(joinPath("northstar-2026")).toBe("/e/northstar-2026/join");
		expect(joinPath("northstar-2026", "abc_123")).toBe("/e/northstar-2026/join/abc_123");
	});

	it("formats vote and results routes (never collapsed to /)", () => {
		expect(formatRoute({ name: "vote", slug: "northstar-2026" })).toBe("/e/northstar-2026/vote");
		expect(formatRoute({ name: "results", slug: "harbor-2027" })).toBe("/e/harbor-2027/results");
		expect(formatRoute({ name: "vote", slug: "my event" })).toBe("/e/my%20event/vote");
		expect(votePath("northstar-2026")).toBe("/e/northstar-2026/vote");
		expect(resultsPath("northstar-2026")).toBe("/e/northstar-2026/results");
		expect(resultsPath("harbor-2027")).toBe("/e/harbor-2027/results");
	});

	it("formats the organizer command center route (never collapsed to /)", () => {
		expect(formatRoute({ name: "organizer", slug: "northstar-2026" })).toBe(
			"/e/northstar-2026/organizer",
		);
		expect(formatRoute({ name: "organizer", slug: "harbor-2027" })).toBe("/e/harbor-2027/organizer");
		expect(formatRoute({ name: "organizer", slug: "my event" })).toBe("/e/my%20event/organizer");
		expect(organizerPath("northstar-2026")).toBe("/e/northstar-2026/organizer");
		expect(organizerPath("harbor-2027")).toBe("/e/harbor-2027/organizer");
	});

	it("formats map, lab and print routes (never collapsed to /)", () => {
		expect(formatRoute({ name: "map", slug: "northstar-2026" })).toBe("/e/northstar-2026/map");
		expect(formatRoute({ name: "lab", slug: "harbor-2027" })).toBe("/e/harbor-2027/lab");
		expect(formatRoute({ name: "print", slug: "my event" })).toBe("/e/my%20event/print");
		expect(mapPath("northstar-2026")).toBe("/e/northstar-2026/map");
		expect(labPath("northstar-2026")).toBe("/e/northstar-2026/lab");
		expect(printPath("northstar-2026")).toBe("/e/northstar-2026/print");
		expect(labPath("a/b")).toBe("/e/a%2Fb/lab");
		expect(printPath("harbor-2027")).toBe("/e/harbor-2027/print");
	});

	it("maps routes to their active event slug and sub-nav section", () => {
		expect(activeSlugForRoute({ name: "map", slug: "x" })).toBe("x");
		expect(activeSlugForRoute({ name: "lab", slug: "x" })).toBe("x");
		expect(activeSlugForRoute({ name: "print", slug: "x" })).toBe("x");
		expect(activeSlugForRoute({ name: "judge", slug: "x" })).toBe("x");
		expect(activeSlugForRoute({ name: "team", slug: "x" })).toBe("x");
		expect(activeSlugForRoute({ name: "join", slug: "x" })).toBe("x");
		expect(activeSlugForRoute({ name: "vote", slug: "x" })).toBe("x");
		expect(activeSlugForRoute({ name: "results", slug: "x" })).toBe("x");
		expect(activeSlugForRoute({ name: "organizer", slug: "x" })).toBe("x");
		expect(activeSlugForRoute({ name: "create" })).toBe(DEFAULT_EVENT_SLUG);
		expect(activeSlugForRoute({ name: "not_found", path: "/x" })).toBeNull();

		expect(eventSectionForRoute({ name: "gallery", slug: "x" })).toBe("expo");
		expect(eventSectionForRoute({ name: "project", slug: "x", projectId: "p" })).toBe("expo");
		expect(eventSectionForRoute({ name: "judge", slug: "x" })).toBe("judge");
		expect(eventSectionForRoute({ name: "team", slug: "x" })).toBe("team");
		expect(eventSectionForRoute({ name: "join", slug: "x", token: "t" })).toBe("join");
		expect(eventSectionForRoute({ name: "vote", slug: "x" })).toBe("vote");
		expect(eventSectionForRoute({ name: "results", slug: "x" })).toBe("results");
		expect(eventSectionForRoute({ name: "organizer", slug: "x" })).toBe("organizer");
		expect(eventSectionForRoute({ name: "map", slug: "x" })).toBe("map");
		expect(eventSectionForRoute({ name: "lab", slug: "x" })).toBe("lab");
		expect(eventSectionForRoute({ name: "print", slug: "x" })).toBe("print");
		expect(eventSectionForRoute({ name: "not_found", path: "/x" })).toBeNull();
	});

	it("round-trips every route kind through parseRoute", () => {
		const routes: Route[] = [
			{ name: "gallery", slug: "northstar-2026" },
			{ name: "gallery", slug: "harbor-2027" },
			{ name: "gallery", slug: "my event" },
			{ name: "project", slug: "northstar-2026", projectId: "p01" },
			{ name: "project", slug: "my event", projectId: "p/1" },
			{ name: "judge", slug: "northstar-2026" },
			{ name: "team", slug: "harbor-2027" },
			{ name: "vote", slug: "northstar-2026" },
			{ name: "vote", slug: "my event" },
			{ name: "results", slug: "harbor-2027" },
			{ name: "results", slug: "my event" },
			{ name: "organizer", slug: "northstar-2026" },
			{ name: "organizer", slug: "my event" },
			{ name: "map", slug: "northstar-2026" },
			{ name: "map", slug: "my event" },
			{ name: "lab", slug: "harbor-2027" },
			{ name: "lab", slug: "my event" },
			{ name: "print", slug: "northstar-2026" },
			{ name: "print", slug: "my event" },
			{ name: "join", slug: "harbor-2027" },
			{ name: "join", slug: "northstar-2026", token: "tok_abc-123" },
			{ name: "join", slug: "my event", token: "a/b c" },
			{ name: "create" },
		];
		for (const r of routes) {
			expect(parseRoute(formatRoute(r)), JSON.stringify(r)).toEqual(r);
		}
		expect(parseRoute(formatRoute({ name: "not_found", path: "/missing" }))).toEqual({
			name: "not_found",
			path: "/missing",
		});
	});

	it("helpers match formatRoute", () => {
		expect(galleryPath("northstar-2026")).toBe("/");
		expect(galleryPath("b")).toBe("/e/b");
		expect(projectPath("northstar-2026", "p01")).toBe("/e/northstar-2026/p/p01");
	});
});
