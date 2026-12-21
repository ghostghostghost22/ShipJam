import { describe, expect, it } from "vitest";
import { HttpApiAdapter } from "../../src/client/lib/httpAdapter";
import { mockFetch, type RecordedCall } from "./mockFetch";

describe("HttpApiAdapter wire contract for every method", () => {
	it("uses the exact Worker method, path and Content-Type rules", async () => {
		const mock = mockFetch();
		const api = new HttpApiAdapter({ fetchFn: mock.fetchFn });
		const layout = { width: 1000 as const, height: 600 as const, zones: [] };

		const cases: Array<{
			run: () => Promise<unknown>;
			method: string;
			path: string;
			mutates: boolean;
		}> = [
			{ run: () => api.getSystemStatus(), method: "GET", path: "/api/system/status", mutates: false },
			{ run: () => api.listEvents(), method: "GET", path: "/api/events", mutates: false },
			{ run: () => api.getEventBundle("s"), method: "GET", path: "/api/events/s", mutates: false },
			{ run: () => api.getSession("s"), method: "GET", path: "/api/events/s/session", mutates: false },
			{ run: () => api.listJudges("s"), method: "GET", path: "/api/events/s/judges", mutates: false },
			{
				run: () => api.getNextPair("s"),
				method: "GET",
				path: "/api/events/s/judging/next-pair",
				mutates: false,
			},
			{
				run: () => api.getNextPair("s", { trackId: "t 1" }),
				method: "GET",
				path: "/api/events/s/judging/next-pair?trackId=t+1",
				mutates: false,
			},
			{
				run: () => api.listComparisons("s"),
				method: "GET",
				path: "/api/events/s/comparisons",
				mutates: false,
			},
			{
				run: () => api.getRankings("s"),
				method: "GET",
				path: "/api/events/s/rankings",
				mutates: false,
			},
			{
				run: () => api.getRankings("s", { trackId: "t1" }),
				method: "GET",
				path: "/api/events/s/rankings?trackId=t1",
				mutates: false,
			},
			{
				run: () => api.getDiagnostics("s"),
				method: "GET",
				path: "/api/events/s/diagnostics",
				mutates: false,
			},
			{
				run: () => api.getAudienceSummary("s"),
				method: "GET",
				path: "/api/events/s/audience",
				mutates: false,
			},
			{
				run: () => api.getAuditLogs("s", { limit: 25 }),
				method: "GET",
				path: "/api/events/s/audit?limit=25",
				mutates: false,
			},
			{ run: () => api.getAuditLogs("s"), method: "GET", path: "/api/events/s/audit", mutates: false },
			{
				run: () => api.createEvent({ slug: "s", name: "S" }),
				method: "POST",
				path: "/api/events",
				mutates: true,
			},
			{
				run: () => api.loginOrganizer("s", { email: "a@b.co", password: "pw" }),
				method: "POST",
				path: "/api/events/s/auth/login",
				mutates: true,
			},
			{
				run: () => api.redeemInvite("s", "tok"),
				method: "POST",
				path: "/api/events/s/auth/redeem",
				mutates: true,
			},
			{ run: () => api.logout("s"), method: "POST", path: "/api/events/s/auth/logout", mutates: true },
			{
				run: () => api.updateEventPhase("s", "judging"),
				method: "PATCH",
				path: "/api/events/s/phase",
				mutates: true,
			},
			{
				run: () => api.updateEventSettings("s", { resultsPublic: true }),
				method: "PATCH",
				path: "/api/events/s/settings",
				mutates: true,
			},
			{
				run: () => api.updateFloorLayout("s", layout),
				method: "PUT",
				path: "/api/events/s/floor-layout",
				mutates: true,
			},
			{
				run: () => api.switchDemoRole("s", "judge"),
				method: "POST",
				path: "/api/events/s/demo/role",
				mutates: true,
			},
			{
				run: () => api.switchDemoRole("s", "team", "p1"),
				method: "POST",
				path: "/api/events/s/demo/role",
				mutates: true,
			},
			{
				run: () => api.resetDemo("s"),
				method: "POST",
				path: "/api/events/s/demo/reset",
				mutates: true,
			},
			{
				run: () => api.createProject("s", { title: "T" }),
				method: "POST",
				path: "/api/events/s/projects",
				mutates: true,
			},
			{
				run: () => api.updateProject("s", "p1", { title: "T2" }),
				method: "PATCH",
				path: "/api/events/s/projects/p1",
				mutates: true,
			},
			{
				run: () => api.withdrawProject("s", "p1"),
				method: "POST",
				path: "/api/events/s/projects/p1/withdraw",
				mutates: true,
			},
			{
				run: () => api.updateProjectTablePosition("s", "p1", { mapX: 10, mapY: 20, tableCode: "A1" }),
				method: "PUT",
				path: "/api/events/s/projects/p1/position",
				mutates: true,
			},
			{
				run: () => api.createInvite("s", { role: "judge" }),
				method: "POST",
				path: "/api/events/s/invites",
				mutates: true,
			},
			{
				run: () => api.toggleJudgeCheckIn("s", "j1", true),
				method: "PATCH",
				path: "/api/events/s/judges/j1",
				mutates: true,
			},
			{
				run: () => api.updateJudgeConfig("s", "j1", { maxPairs: 12 }),
				method: "PATCH",
				path: "/api/events/s/judges/j1",
				mutates: true,
			},
			{
				run: () => api.submitComparison("s", { projectAId: "a", projectBId: "b", decision: "tie" }),
				method: "POST",
				path: "/api/events/s/comparisons",
				mutates: true,
			},
			{
				run: () => api.undoComparison("s", "c1"),
				method: "POST",
				path: "/api/events/s/comparisons/c1/undo",
				mutates: true,
			},
			{
				run: () => api.saveRubricScore("s", { projectId: "p1", scores: { impact: 5 } }),
				method: "PUT",
				path: "/api/events/s/rubrics",
				mutates: true,
			},
			{
				run: () => api.castBallot("s", ["p1"]),
				method: "POST",
				path: "/api/events/s/ballots",
				mutates: true,
			},
			{
				run: () => api.exportRankingsCsv("s"),
				method: "GET",
				path: "/api/events/s/exports/rankings.csv",
				mutates: false,
			},
			{
				run: () => api.exportComparisonsCsv("s"),
				method: "GET",
				path: "/api/events/s/exports/comparisons.csv",
				mutates: false,
			},
			{
				run: () => api.exportWinnersMarkdown("s", "t1"),
				method: "GET",
				path: "/api/events/s/exports/winners.md?track=t1",
				mutates: false,
			},
		];

		for (const c of cases) {
			const before = mock.calls.length;
			await c.run();
			const call = mock.calls[before] as RecordedCall;
			expect(call.method, `${c.method} ${c.path}`).toBe(c.method);
			expect(call.url, `${c.method} ${c.path}`).toBe(c.path);
			expect(call.credentials).toBe("same-origin");
			if (c.mutates) {
				expect(call.headers["content-type"], `Content-Type for ${c.method} ${c.path}`).toBe(
					"application/json",
				);
				expect(() => JSON.parse(call.body ?? ""), `JSON body for ${c.method} ${c.path}`).not.toThrow();
			} else {
				expect(call.headers["content-type"], `no Content-Type for GET ${c.path}`).toBeUndefined();
				expect(call.body).toBeUndefined();
			}
		}
		expect(mock.calls).toHaveLength(cases.length);
	});

	it("uploads project images as a raw binary POST with the file's MIME type", async () => {
		const mock = mockFetch();
		const api = new HttpApiAdapter({ fetchFn: mock.fetchFn });
		const file = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" });
		await api.uploadProjectImage("s", "p 1", file);

		const call = mock.calls[0] as RecordedCall;
		expect(call.method).toBe("POST");
		expect(call.url).toBe("/api/events/s/projects/p%201/image");
		expect(call.credentials).toBe("same-origin");
		expect(call.headers["content-type"]).toBe("image/png");
		// The binary body is forwarded untouched, never JSON-wrapped.
		expect(call.rawBody).toBe(file);
		expect(call.body).toBeUndefined();

		// A file without a MIME type falls back to application/octet-stream rather than JSON.
		const untyped = new Blob([new Uint8Array([1, 2, 3])]);
		await api.uploadProjectImage("s", "p1", untyped);
		expect(mock.calls[1]?.headers["content-type"]).toBe("application/octet-stream");
	});

	it("sends the actorId only when provided on switchDemoRole", async () => {
		const mock = mockFetch();
		const api = new HttpApiAdapter({ fetchFn: mock.fetchFn });
		await api.switchDemoRole("s", "judge");
		expect(JSON.parse(mock.calls[0]?.body ?? "null")).toEqual({ role: "judge" });
		await api.switchDemoRole("s", "team", "p-9");
		expect(JSON.parse(mock.calls[1]?.body ?? "null")).toEqual({ role: "team", actorId: "p-9" });
	});
});
