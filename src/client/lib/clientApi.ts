/**
 * Dual-mode client API bootstrap.
 *  - D1 attached  -> HttpApiAdapter against the real Worker
 *  - demo / offline -> DemoLocalAdapter (browser-persisted session state)
 */
import type { ShipJamApi, SystemStatus } from "../../core/api";
import { DemoLocalAdapter } from "./demoAdapter";
import { type FetchFn, HttpApiAdapter } from "./httpAdapter";

export interface ClientApi {
	api: ShipJamApi;
	status: SystemStatus;
}

function demoStatus(): SystemStatus {
	return {
		ok: true,
		service: "shipjam",
		mode: "demo",
		integrations: { resend: false, discord: false, r2: false },
		timestamp: new Date().toISOString(),
	};
}

function defaultFetch(): FetchFn | undefined {
	const f = globalThis.fetch;
	return f ? (input, init) => f.call(globalThis, input, init) : undefined;
}

export async function createClientApi(opts?: { fetchFn?: FetchFn }): Promise<ClientApi> {
	const fetchFn = opts?.fetchFn ?? defaultFetch();
	if (fetchFn) {
		try {
			const res = await fetchFn("/api/system/status", {
				method: "GET",
				credentials: "same-origin",
				headers: { Accept: "application/json" },
			});
			if (res.ok) {
				const status = (await res.json()) as Partial<SystemStatus> | null;
				if (status && status.ok === true && status.service === "shipjam") {
					const merged: SystemStatus = {
						ok: true,
						service: "shipjam",
						mode: status.mode === "d1" ? "d1" : "demo",
						integrations: {
							resend: Boolean(status.integrations?.resend),
							discord: Boolean(status.integrations?.discord),
							r2: Boolean(status.integrations?.r2),
						},
						timestamp: typeof status.timestamp === "string" ? status.timestamp : new Date().toISOString(),
					};
					if (merged.mode === "d1") {
						return { api: new HttpApiAdapter({ fetchFn }), status: merged };
					}
					return { api: new DemoLocalAdapter(), status: merged };
				}
			}
		} catch {
			/* Worker unreachable (e.g. static preview): fall back to the browser demo adapter */
		}
	}
	return { api: new DemoLocalAdapter(), status: demoStatus() };
}
