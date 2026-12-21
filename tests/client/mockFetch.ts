/**
 * Shared fetch mock + fixtures for the HttpApiAdapter / createClientApi tests.
 * Records every call (url, method, lower-cased headers, raw body, credentials).
 */
import type { FetchFn } from "../../src/client/lib/httpAdapter";
import type { EventBundle, SystemStatus } from "../../src/core/api";
import { ApiError } from "../../src/core/api";

export interface RecordedCall {
	url: string;
	method: string;
	headers: Record<string, string>;
	body: string | undefined;
	/** Original body for non-string payloads (e.g. the image upload `Blob`). */
	rawBody: unknown;
	credentials: RequestCredentials | undefined;
}

export interface MockReply {
	status?: number;
	body?: unknown;
	text?: string;
	headers?: Record<string, string>;
	statusText?: string;
}

export function mockFetch(
	replies: MockReply | Array<MockReply | ((call: RecordedCall) => MockReply)> = {},
) {
	const calls: RecordedCall[] = [];
	const queue = Array.isArray(replies) ? [...replies] : null;
	const fetchFn: FetchFn = async (url, init) => {
		const headers: Record<string, string> = {};
		const rawHeaders = (init?.headers ?? {}) as Record<string, string>;
		for (const [k, v] of Object.entries(rawHeaders)) headers[k.toLowerCase()] = v;
		const call: RecordedCall = {
			url,
			method: init?.method ?? "GET",
			headers,
			body: typeof init?.body === "string" ? init.body : undefined,
			rawBody: init?.body,
			credentials: init?.credentials,
		};
		calls.push(call);
		let reply: MockReply;
		if (queue) {
			const next = queue.shift() ?? { status: 200, body: {} };
			reply = typeof next === "function" ? next(call) : next;
		} else {
			reply = replies as MockReply;
		}
		const status = reply.status ?? 200;
		const noBody = status === 204 || status === 304;
		const payload =
			reply.text !== undefined
				? reply.text
				: reply.body !== undefined
					? JSON.stringify(reply.body)
					: noBody
						? null
						: "{}";
		return new Response(payload, {
			status,
			statusText: reply.statusText ?? "",
			headers:
				reply.headers ??
				(reply.text !== undefined
					? { "content-type": "text/csv" }
					: { "content-type": "application/json" }),
		});
	};
	return { fetchFn, calls };
}

export async function catchApiError(fn: () => Promise<unknown>): Promise<ApiError> {
	try {
		await fn();
	} catch (err) {
		if (err instanceof ApiError) return err;
		throw err;
	}
	throw new Error("expected ApiError to be thrown");
}

export const STATUS: SystemStatus = {
	ok: true,
	service: "shipjam",
	mode: "d1",
	integrations: { resend: false, discord: true, r2: false },
	timestamp: "2026-12-20T12:00:00.000Z",
};

export const BUNDLE = {
	event: { slug: "northstar-2026", name: "Northstar Hack 2026", phase: "judging" },
	projects: [],
	judges: [],
	stats: { projectCount: 0, judgeCount: 0, comparisonCount: 0, trackCount: 0 },
	serverVersion: 3,
} as unknown as EventBundle;
