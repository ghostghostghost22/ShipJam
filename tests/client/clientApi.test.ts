import { describe, expect, it } from "vitest";
import { createClientApi } from "../../src/client/lib/clientApi";
import { DemoLocalAdapter } from "../../src/client/lib/demoAdapter";
import { HttpApiAdapter } from "../../src/client/lib/httpAdapter";
import type { SystemStatus } from "../../src/core/api";
import { mockFetch, STATUS } from "./mockFetch";

describe("createClientApi dual-mode bootstrap", () => {
	it("chooses HttpApiAdapter when /api/system/status reports mode d1", async () => {
		const mock = mockFetch({ status: 200, body: STATUS });
		const { api, status } = await createClientApi({ fetchFn: mock.fetchFn });
		expect(api).toBeInstanceOf(HttpApiAdapter);
		expect(status.mode).toBe("d1");
		expect(status.integrations.discord).toBe(true);
		expect(mock.calls[0]?.url).toBe("/api/system/status");
	});

	it("chooses DemoLocalAdapter when the Worker reports mode demo", async () => {
		const demo: SystemStatus = {
			ok: true,
			service: "shipjam",
			mode: "demo",
			integrations: { resend: false, discord: false, r2: true },
			timestamp: "2026-12-20T12:00:00.000Z",
		};
		const mock = mockFetch({ status: 200, body: demo });
		const { api, status } = await createClientApi({ fetchFn: mock.fetchFn });
		expect(api).toBeInstanceOf(DemoLocalAdapter);
		expect(status.mode).toBe("demo");
		// Preserved from the Worker response (the D1-less Worker still reports bound R2).
		expect(status.integrations.r2).toBe(true);
	});

	it("falls back to DemoLocalAdapter when the status request fails or returns garbage", async () => {
		const offline = await createClientApi({
			fetchFn: async () => {
				throw new TypeError("offline");
			},
		});
		expect(offline.api).toBeInstanceOf(DemoLocalAdapter);
		expect(offline.status.mode).toBe("demo");
		expect(offline.status.integrations).toEqual({ resend: false, discord: false, r2: false });

		const html = await createClientApi({
			fetchFn: async () => new Response("<html>not json</html>", { status: 200 }),
		});
		expect(html.api).toBeInstanceOf(DemoLocalAdapter);
		expect(html.status.mode).toBe("demo");

		const notFound = await createClientApi({
			fetchFn: async () => new Response("nope", { status: 404 }),
		});
		expect(notFound.api).toBeInstanceOf(DemoLocalAdapter);
		expect(notFound.status.mode).toBe("demo");
	});

	it("the fallback DemoLocalAdapter actually works (lists the seeded event)", async () => {
		const { api } = await createClientApi({
			fetchFn: async () => new Response("nope", { status: 500 }),
		});
		const events = await api.listEvents();
		expect(events.map((e) => e.slug)).toContain("northstar-2026");
	});
});
