/**
 * Local Workers-runtime test harness.
 *
 * - Bundles the real Worker (`src/worker/index.ts`) with esbuild.
 * - Runs it inside Miniflare's workerd with a real local D1 database (or none).
 * - Provides a tiny cookie-jar HTTP client so tests exercise the real HTTP
 *   surface: cookies, CSRF headers, ETags and status codes.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");

let cachedBundle: string | null = null;

export async function workerBundle(): Promise<string> {
	if (cachedBundle) return cachedBundle;
	const result = await build({
		entryPoints: [path.join(repoRoot, "src/worker/index.ts")],
		bundle: true,
		format: "esm",
		platform: "neutral",
		target: "es2022",
		write: false,
		conditions: ["workerd", "worker", "browser"],
		mainFields: ["module", "main"],
		logLevel: "silent",
	});
	const out = result.outputFiles[0];
	if (!out) throw new Error("esbuild produced no output");
	cachedBundle = out.text;
	return cachedBundle;
}

export interface HarnessOptions {
	/** Attach a fresh local D1 database as binding DB (default true). */
	withD1?: boolean;
	/** Attach a fresh local R2 bucket as binding UPLOADS (default false). */
	withR2?: boolean;
	/** Attach a tiny stub ASSETS service (HTML + hashed JS/CSS/font responses). */
	withAssets?: boolean;
	/** Intercepts outbound fetch() calls from inside the Worker (Resend/Discord mocks). */
	outboundService?: (request: Request) => Response | Promise<Response>;
	/** Extra plain-text vars/secrets for the Worker env. */
	bindings?: Record<string, string>;
}

export interface Harness {
	mf: Miniflare;
	db: D1Database;
	r2: R2Bucket | null;
	withD1: boolean;
	dispose(): Promise<void>;
	/** Raw dispatch without cookie management. */
	dispatch(url: string, init?: RequestInit): Promise<Response>;
	/** New cookie-jar client with its own IP. */
	client(ip?: string): ApiClient;
}

/** Minimal static-asset server used to exercise the Worker's HTML/asset pass-through. */
const ASSETS_WORKER_SCRIPT = `
const HTML = '<!doctype html><html lang="en"><head><title>ShipJam</title></head><body><div id="root"></div></body></html>';
export default {
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/" || path === "/new" || path.startsWith("/e/")) {
			return new Response(HTML, {
				headers: {
					"content-type": "text/html; charset=utf-8",
					"cache-control": "public, max-age=0, must-revalidate",
				},
			});
		}
		if (path.startsWith("/assets/")) {
			if (path.endsWith(".js")) {
				return new Response("export{}", {
					headers: {
						"content-type": "text/javascript; charset=utf-8",
						"cache-control": "public, max-age=31536000, immutable",
					},
				});
			}
			if (path.endsWith(".css")) {
				return new Response("body{}", {
					headers: {
						"content-type": "text/css; charset=utf-8",
						"cache-control": "public, max-age=31536000, immutable",
					},
				});
			}
			if (path.endsWith(".woff2")) {
				return new Response("wOF2", {
					headers: {
						"content-type": "font/woff2",
						"cache-control": "public, max-age=31536000, immutable",
					},
				});
			}
		}
		return new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } });
	},
};
`;

export async function createHarness(options: HarnessOptions = {}): Promise<Harness> {
	const script = await workerBundle();
	const withD1 = options.withD1 !== false;
	const withR2 = options.withR2 === true;
	const main: Record<string, unknown> = {
		name: "shipjam-worker",
		modules: true,
		script,
		compatibilityDate: "2026-12-20",
		compatibilityFlags: ["nodejs_compat"],
	};
	if (withD1) main.d1Databases = { DB: "shipjam-local-test" };
	if (withR2) main.r2Buckets = { UPLOADS: "shipjam-uploads-test" };
	if (options.outboundService) main.outboundService = options.outboundService;
	// Plain-text vars/secrets (e.g. RESEND_API_KEY, DISCORD_WEBHOOK_URL).
	if (options.bindings) main.bindings = { ...options.bindings };

	let v4: Record<string, unknown>;
	if (options.withAssets) {
		main.serviceBindings = { ASSETS: "shipjam-assets-test" };
		v4 = {
			workers: [
				main,
				{
					name: "shipjam-assets-test",
					modules: true,
					script: ASSETS_WORKER_SCRIPT,
					compatibilityDate: "2026-12-20",
				},
			],
		};
	} else {
		v4 = main;
	}

	const mf = new Miniflare(
		convertV4MiniflareOptions(v4 as unknown as Parameters<typeof convertV4MiniflareOptions>[0]),
	);
	const db = withD1
		? ((await mf.getD1Database("DB")) as unknown as D1Database)
		: (null as unknown as D1Database);
	const r2 = withR2 ? ((await mf.getR2Bucket("UPLOADS")) as unknown as R2Bucket) : null;

	const harness: Harness = {
		mf,
		db,
		r2,
		withD1,
		dispose: () => mf.dispose(),
		dispatch: (url, init) => mf.dispatchFetch(url, init as never) as unknown as Promise<Response>,
		client: (ip) => new ApiClient(harness, ip ?? "203.0.113.10"),
	};
	return harness;
}

interface RequestOptions {
	body?: unknown;
	rawBody?: string;
	/** Raw binary body (sent as-is; pair with a `content-type` header). */
	rawBytes?: Uint8Array;
	headers?: Record<string, string>;
	/** Skip automatic Content-Type on mutating requests. */
	noContentType?: boolean;
}

export class ApiClient {
	readonly cookies = new Map<string, string>();

	constructor(
		private readonly harness: Harness,
		public ip: string,
	) {}

	clearCookies(): void {
		this.cookies.clear();
	}

	async request(method: string, urlPath: string, options: RequestOptions = {}): Promise<Response> {
		const headers: Record<string, string> = {};
		if (this.ip) headers["cf-connecting-ip"] = this.ip;
		if (this.cookies.size > 0) {
			headers.cookie = [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
		}
		const upper = method.toUpperCase();
		const isMutating = upper !== "GET" && upper !== "HEAD";
		let body: string | Uint8Array | undefined;
		if (options.rawBytes !== undefined) body = options.rawBytes;
		else if (options.rawBody !== undefined) body = options.rawBody;
		else if (options.body !== undefined) body = JSON.stringify(options.body);
		if (isMutating && !options.noContentType) headers["content-type"] = "application/json";
		for (const [k, v] of Object.entries(options.headers ?? {})) {
			// Allow tests to delete a default header by passing an empty value.
			const lower = k.toLowerCase();
			if (v === "" && lower !== "cookie") {
				delete headers[lower];
				continue;
			}
			headers[lower] = v;
		}
		const fullUrl = /^https?:\/\//.test(urlPath) ? urlPath : `http://localhost${urlPath}`;
		const res = await this.harness.dispatch(fullUrl, { method: upper, headers, body });
		this.absorbCookies(res);
		return res;
	}

	get(urlPath: string, options?: RequestOptions): Promise<Response> {
		return this.request("GET", urlPath, options);
	}
	post(urlPath: string, body?: unknown, options?: RequestOptions): Promise<Response> {
		return this.request("POST", urlPath, { ...options, body: body ?? {} });
	}
	put(urlPath: string, body?: unknown, options?: RequestOptions): Promise<Response> {
		return this.request("PUT", urlPath, { ...options, body: body ?? {} });
	}
	patch(urlPath: string, body?: unknown, options?: RequestOptions): Promise<Response> {
		return this.request("PATCH", urlPath, { ...options, body: body ?? {} });
	}
	delete(urlPath: string, options?: RequestOptions): Promise<Response> {
		return this.request("DELETE", urlPath, options);
	}

	/** Convenience: JSON request returning parsed body. */
	async json<T = unknown>(
		method: string,
		urlPath: string,
		body?: unknown,
		options?: RequestOptions,
	) {
		const res = await this.request(method, urlPath, { ...options, body });
		const text = await res.text();
		let parsed: unknown;
		try {
			parsed = text ? JSON.parse(text) : undefined;
		} catch {
			parsed = text;
		}
		return { status: res.status, headers: res.headers, body: parsed as T };
	}

	private absorbCookies(res: Response): void {
		const setCookies =
			typeof res.headers.getSetCookie === "function"
				? res.headers.getSetCookie()
				: res.headers.get("set-cookie")
					? [res.headers.get("set-cookie") as string]
					: [];
		for (const raw of setCookies) {
			const first = raw.split(";")[0] ?? "";
			const eq = first.indexOf("=");
			if (eq <= 0) continue;
			const name = first.slice(0, eq).trim();
			const value = first.slice(eq + 1).trim();
			const expired = /max-age=0\b/i.test(raw) || value === "";
			if (expired) this.cookies.delete(name);
			else this.cookies.set(name, value);
		}
	}
}

/** Direct DB helpers for assertions. */
export async function dbAll<T = Record<string, unknown>>(
	db: D1Database,
	sql: string,
	...params: unknown[]
): Promise<T[]> {
	const res = await db
		.prepare(sql)
		.bind(...params)
		.all<T>();
	return (res.results ?? []) as T[];
}

export async function dbFirst<T = Record<string, unknown>>(
	db: D1Database,
	sql: string,
	...params: unknown[]
): Promise<T | null> {
	return (await db
		.prepare(sql)
		.bind(...params)
		.first<T>()) as T | null;
}
