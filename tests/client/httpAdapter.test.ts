import { describe, expect, it } from "vitest";
import { HttpApiAdapter } from "../../src/client/lib/httpAdapter";
import type { EventDetail } from "../../src/core/api";
import { ApiError } from "../../src/core/api";
import { BUNDLE, catchApiError, mockFetch, type RecordedCall, STATUS } from "./mockFetch";

describe("HttpApiAdapter transport", () => {
	it("getSystemStatus: GET /api/system/status with same-origin credentials and no Content-Type", async () => {
		const mock = mockFetch({ body: STATUS, headers: { "content-type": "application/json" } });
		const api = new HttpApiAdapter({ fetchFn: mock.fetchFn });
		const status = await api.getSystemStatus();
		expect(status).toEqual(STATUS);
		expect(mock.calls).toHaveLength(1);
		const call = mock.calls[0] as RecordedCall;
		expect(call.url).toBe("/api/system/status");
		expect(call.method).toBe("GET");
		expect(call.credentials).toBe("same-origin");
		expect(call.headers["content-type"]).toBeUndefined();
		expect(call.headers.accept).toBe("application/json");
		expect(call.body).toBeUndefined();
	});

	it("getEventBundle: sends If-None-Match from the last ETag and maps 304 to { notModified: true, version }", async () => {
		const mock = mockFetch([
			{ status: 200, body: BUNDLE, headers: { etag: '"v3-organizer"' } },
			{ status: 304, headers: { etag: '"v3-organizer"' } },
		]);
		const api = new HttpApiAdapter({ fetchFn: mock.fetchFn });

		const first = await api.getEventBundle("northstar-2026");
		expect(first.notModified).toBe(false);
		if (!first.notModified) expect(first.bundle.serverVersion).toBe(3);
		expect(mock.calls[0]?.url).toBe("/api/events/northstar-2026");
		expect(mock.calls[0]?.headers["if-none-match"]).toBeUndefined();

		const second = await api.getEventBundle("northstar-2026");
		expect(second).toEqual({ notModified: true, version: 3 });
		expect(mock.calls[1]?.url).toBe("/api/events/northstar-2026");
		expect(mock.calls[1]?.headers["if-none-match"]).toBe('"v3-organizer"');
		expect(mock.calls[1]?.method).toBe("GET");
	});

	it("getEventBundle: opts.ifVersion becomes ?ifVersion= and a 304 without a cached bundle falls back to that version", async () => {
		const mock = mockFetch({ status: 304 });
		const api = new HttpApiAdapter({ fetchFn: mock.fetchFn });
		const res = await api.getEventBundle("some-event", { ifVersion: 7 });
		expect(res).toEqual({ notModified: true, version: 7 });
		expect(mock.calls[0]?.url).toBe("/api/events/some-event?ifVersion=7");
	});

	it("getEventBundle: ETags are tracked per slug and slugs are URL-encoded", async () => {
		const mock = mockFetch([
			{ status: 200, body: BUNDLE, headers: { etag: '"v3-public"' } },
			{ status: 304 },
			{ status: 200, body: BUNDLE, headers: { etag: '"v3-public"' } },
			{ status: 304 },
		]);
		const api = new HttpApiAdapter({ fetchFn: mock.fetchFn });
		await api.getEventBundle("a b");
		expect(mock.calls[0]?.url).toBe("/api/events/a%20b");
		expect(await api.getEventBundle("a b")).toEqual({ notModified: true, version: 3 });
		expect(mock.calls[1]?.headers["if-none-match"]).toBe('"v3-public"');
		// A different slug must not reuse the first slug's ETag.
		await api.getEventBundle("other");
		expect(mock.calls[2]?.url).toBe("/api/events/other");
		expect(mock.calls[2]?.headers["if-none-match"]).toBeUndefined();
	});

	it("createEvent: POST /api/events with JSON content type and the full input body", async () => {
		const detail = {
			slug: "harbor-2027",
			name: "Harbor 2027",
			recoveryToken: "tok_once",
		} as unknown as EventDetail;
		const mock = mockFetch({ status: 201, body: detail });
		const api = new HttpApiAdapter({ fetchFn: mock.fetchFn });
		const input = {
			slug: "harbor-2027",
			name: "Harbor 2027",
			description: "A weekend build",
			audienceEnabled: true,
			audienceMaxPicks: 4,
			tracks: [{ name: "AI", color: "#D94826", sponsor: "Lumen" }],
			organizerEmail: "org@harbor.example",
			organizerPassword: "long-password-1",
		};
		const out = await api.createEvent(input);
		expect(out.recoveryToken).toBe("tok_once");
		const call = mock.calls[0] as RecordedCall;
		expect(call.method).toBe("POST");
		expect(call.url).toBe("/api/events");
		expect(call.headers["content-type"]).toBe("application/json");
		expect(call.credentials).toBe("same-origin");
		expect(JSON.parse(call.body ?? "null")).toEqual(input);
		expect(mock.calls[0]?.body).not.toContain("application/x-www-form-urlencoded");
	});

	it("submitComparison / undoComparison / castBallot: exact paths, methods and JSON bodies", async () => {
		const mock = mockFetch([
			{ status: 201, body: { id: "cmp-1" } },
			{ status: 200, body: { id: "cmp-1", supersededBy: "undo-u1" } },
			{ status: 201, body: { id: "bal-1", projectIds: ["p1"] } },
		]);
		const api = new HttpApiAdapter({ fetchFn: mock.fetchFn });

		await api.submitComparison("northstar-2026", {
			projectAId: "p01",
			projectBId: "p02",
			decision: "win_a",
			durationMs: 4200,
			trackId: "ai-agents",
		});
		await api.undoComparison("northstar-2026", "cmp-1");
		await api.castBallot("northstar-2026", ["p01", "p05"]);

		const [submit, undo, ballot] = mock.calls as [RecordedCall, RecordedCall, RecordedCall];
		expect(submit.method).toBe("POST");
		expect(submit.url).toBe("/api/events/northstar-2026/comparisons");
		expect(submit.headers["content-type"]).toBe("application/json");
		expect(JSON.parse(submit.body ?? "null")).toEqual({
			projectAId: "p01",
			projectBId: "p02",
			decision: "win_a",
			durationMs: 4200,
			trackId: "ai-agents",
		});

		expect(undo.method).toBe("POST");
		expect(undo.url).toBe("/api/events/northstar-2026/comparisons/cmp-1/undo");
		expect(undo.headers["content-type"]).toBe("application/json");
		expect(JSON.parse(undo.body ?? "null")).toEqual({});

		expect(ballot.method).toBe("POST");
		expect(ballot.url).toBe("/api/events/northstar-2026/ballots");
		expect(ballot.headers["content-type"]).toBe("application/json");
		expect(JSON.parse(ballot.body ?? "null")).toEqual({ projectIds: ["p01", "p05"] });
	});

	it("exports return raw text and use the `track` query parameter", async () => {
		const csv = 'rank,project\n1,"=HYPERLINK(""https://x"")"\n';
		const mock = mockFetch([
			{ status: 200, text: csv },
			{ status: 200, text: "a,b\n1,2\n" },
			{ status: 200, text: "# Winners\n" },
		]);
		const api = new HttpApiAdapter({ fetchFn: mock.fetchFn });
		expect(await api.exportRankingsCsv("northstar-2026", "ai-agents")).toBe(csv);
		expect(await api.exportComparisonsCsv("northstar-2026")).toBe("a,b\n1,2\n");
		expect(await api.exportWinnersMarkdown("northstar-2026")).toBe("# Winners\n");
		expect(mock.calls[0]?.url).toBe(
			"/api/events/northstar-2026/exports/rankings.csv?track=ai-agents",
		);
		expect(mock.calls[1]?.url).toBe("/api/events/northstar-2026/exports/comparisons.csv");
		expect(mock.calls[2]?.url).toBe("/api/events/northstar-2026/exports/winners.md");
		expect(mock.calls[0]?.headers["content-type"]).toBeUndefined();
	});

	it("maps error bodies to ApiError: 400 validation issues, 403, 503", async () => {
		const mock = mockFetch([
			{
				status: 400,
				body: {
					error: "Validation failed",
					code: "validation_error",
					issues: [
						{ path: ["slug"], message: "Invalid event slug" },
						{ path: ["tracks", 0, "name"], message: "Too small" },
						{ path: [], message: "Third issue" },
						{ path: [], message: "Fourth issue" },
					],
				},
			},
			{ status: 403, body: { error: "Requires role: judge or organizer", code: "forbidden" } },
			{ status: 503, body: { error: "D1 database is not attached", code: "d1_not_bound" } },
		]);
		const api = new HttpApiAdapter({ fetchFn: mock.fetchFn });

		const e400 = await catchApiError(() => api.createEvent({ slug: "x", name: "" }));
		expect(e400).toBeInstanceOf(ApiError);
		expect(e400.status).toBe(400);
		expect(e400.code).toBe("validation_error");
		expect(e400.message).toContain("Validation failed");
		expect(e400.message).toContain("slug: Invalid event slug");
		expect(e400.message).toContain("tracks.0.name: Too small");
		expect(e400.message).toContain("Third issue");
		expect(e400.message).toContain("(+1 more)");
		expect(e400.message).not.toContain("Fourth issue");

		const e403 = await catchApiError(() => api.getNextPair("northstar-2026"));
		expect(e403.status).toBe(403);
		expect(e403.code).toBe("forbidden");
		expect(e403.message).toBe("Requires role: judge or organizer");

		const e503 = await catchApiError(() => api.listEvents());
		expect(e503.status).toBe(503);
		expect(e503.code).toBe("d1_not_bound");
		expect(e503.message).toBe("D1 database is not attached");
		// listEvents is the third queued call.
		expect(mock.calls[2]?.url).toBe("/api/events");
	});

	it("falls back gracefully for non-JSON error pages and network failures", async () => {
		const mock = mockFetch({
			status: 502,
			text: "<html>Bad Gateway</html>",
			statusText: "Bad Gateway",
			headers: { "content-type": "text/html" },
		});
		const api = new HttpApiAdapter({ fetchFn: mock.fetchFn });
		const err = await catchApiError(() => api.listEvents());
		expect(err.status).toBe(502);
		expect(err.code).toBe("http_error");
		expect(err.message).toBe("Request failed (502 Bad Gateway)");

		const offline = new HttpApiAdapter({
			fetchFn: async () => {
				throw new TypeError("fetch failed");
			},
		});
		const netErr = await catchApiError(() => offline.getSystemStatus());
		expect(netErr.status).toBe(0);
		expect(netErr.code).toBe("network_error");
		expect(netErr.message).toMatch(/Could not reach the ShipJam API/);
	});

	it("supports a baseUrl prefix and encodes path parameters", async () => {
		const mock = mockFetch({ status: 200, body: [] });
		const api = new HttpApiAdapter({ fetchFn: mock.fetchFn, baseUrl: "http://localhost:8787/" });
		await api.listComparisons("ev", { limit: 5, includeSuperseded: true });
		expect(mock.calls[0]?.url).toBe(
			"http://localhost:8787/api/events/ev/comparisons?limit=5&includeSuperseded=true",
		);
		await api.undoComparison("ev", "cmp/with space");
		expect(mock.calls[1]?.url).toBe(
			"http://localhost:8787/api/events/ev/comparisons/cmp%2Fwith%20space/undo",
		);
	});
});
