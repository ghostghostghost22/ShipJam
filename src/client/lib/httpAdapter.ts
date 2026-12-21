/**
 * HttpApiAdapter — ShipJamApi over the Cloudflare Worker REST API.
 * Every path, method, query and body below mirrors src/worker/routes/*.ts.
 * Non-GET/HEAD requests always carry `Content-Type: application/json` (CSRF guard).
 */
import type {
	AudienceSummary,
	AuditLogEntry,
	BallotRecord,
	CreatedInviteResult,
	CreateEventInput,
	EventBundle,
	EventBundleResult,
	EventDetail,
	EventSettingsPatch,
	EventSummary,
	FloorLayout,
	InviteInput,
	JudgeConfigPatch,
	LoginInput,
	ProjectInput,
	ProjectPatch,
	RubricScoreInput,
	RubricScoreRecord,
	SanitizedJudge,
	SessionInfo,
	ShipJamApi,
	SubmitComparisonInput,
	SystemStatus,
	UploadFileLike,
	UserRole,
} from "../../core/api";
import { ApiError } from "../../core/api";
import type {
	ComparisonRecord,
	DiagnosticsReport,
	EventPhase,
	PairSelectionResult,
	ProjectRecord,
	RatingsResult,
} from "../../core/types";
import { describeErrorBody, enc, etagVersion, type ParsedErrorBody, withQuery } from "./httpErrors";

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface HttpAdapterOptions {
	fetchFn?: FetchFn;
	/** Origin prefix, e.g. "" (same origin) or "http://localhost:8787". */
	baseUrl?: string;
}

interface RequestOptions {
	/** JSON request body for mutating requests; `{}` is sent when omitted. */
	body?: unknown;
	/** Raw binary body for the image upload route (sent with `contentType`). */
	rawBody?: BodyInit;
	/** Content-Type paired with `rawBody`; replaces the JSON default. */
	contentType?: string;
	headers?: Record<string, string>;
}

export class HttpApiAdapter implements ShipJamApi {
	private readonly fetchFn: FetchFn;
	private readonly baseUrl: string;
	/** Last seen bundle ETag + version, per slug. */
	private readonly bundleEtag = new Map<string, { etag: string; version: number }>();

	constructor(opts: HttpAdapterOptions = {}) {
		const injected = opts.fetchFn;
		this.fetchFn =
			injected ??
			((input, init) => {
				const f = globalThis.fetch;
				if (!f) throw new ApiError(0, "network_error", "Network requests are unavailable here");
				return f.call(globalThis, input, init);
			});
		this.baseUrl = (opts.baseUrl ?? "").replace(/\/+$/, "");
	}

	// ─── Transport ───────────────────────────────────────────────────────

	private async raw(method: string, path: string, opts: RequestOptions = {}): Promise<Response> {
		const headers: Record<string, string> = { Accept: "application/json", ...(opts.headers ?? {}) };
		const init: RequestInit = { method, credentials: "same-origin", headers };
		const mutating = method !== "GET" && method !== "HEAD";
		if (mutating && opts.rawBody !== undefined) {
			headers["Content-Type"] = opts.contentType ?? "application/octet-stream";
			init.body = opts.rawBody;
		} else if (mutating) {
			headers["Content-Type"] = "application/json";
			init.body = JSON.stringify(opts.body ?? {});
		}
		try {
			return await this.fetchFn(`${this.baseUrl}${path}`, init);
		} catch (err) {
			if (err instanceof ApiError) throw err;
			throw new ApiError(
				0,
				"network_error",
				"Could not reach the ShipJam API. Check your connection and try again.",
			);
		}
	}

	private async toError(res: Response): Promise<ApiError> {
		let text = "";
		try {
			text = await res.text();
		} catch {
			/* body unreadable */
		}
		let parsed: ParsedErrorBody = {};
		if (text) {
			try {
				const json: unknown = JSON.parse(text);
				if (json && typeof json === "object") parsed = json as ParsedErrorBody;
			} catch {
				/* non-JSON error page */
			}
		}
		const code = typeof parsed.code === "string" && parsed.code ? parsed.code : "http_error";
		const fallback = res.statusText
			? `Request failed (${res.status} ${res.statusText})`
			: `Request failed (${res.status})`;
		return new ApiError(res.status, code, describeErrorBody(parsed, fallback));
	}

	private async json<T>(method: string, path: string, opts?: RequestOptions): Promise<T> {
		const res = await this.raw(method, path, opts);
		if (!res.ok) throw await this.toError(res);
		if (res.status === 204) return undefined as T;
		return (await res.json()) as T;
	}

	private async text(method: string, path: string): Promise<string> {
		const res = await this.raw(method, path);
		if (!res.ok) throw await this.toError(res);
		return res.text();
	}

	private event(slug: string, suffix = ""): string {
		return `/api/events/${enc(slug)}${suffix}`;
	}

	// ─── System + events ─────────────────────────────────────────────────

	getSystemStatus(): Promise<SystemStatus> {
		return this.json("GET", "/api/system/status");
	}

	listEvents(): Promise<EventSummary[]> {
		return this.json("GET", "/api/events");
	}

	async getEventBundle(slug: string, opts?: { ifVersion?: number }): Promise<EventBundleResult> {
		const cached = this.bundleEtag.get(slug);
		const headers: Record<string, string> = {};
		if (cached?.etag) headers["If-None-Match"] = cached.etag;
		const path = withQuery(this.event(slug), { ifVersion: opts?.ifVersion });
		const res = await this.raw("GET", path, { headers });
		if (res.status === 304) {
			const version = cached?.version ?? opts?.ifVersion ?? etagVersion(res.headers.get("etag")) ?? 0;
			return { notModified: true, version };
		}
		if (!res.ok) throw await this.toError(res);
		const bundle = (await res.json()) as EventBundle;
		const etag = res.headers.get("etag");
		const version = typeof bundle.serverVersion === "number" ? bundle.serverVersion : 0;
		if (etag) this.bundleEtag.set(slug, { etag, version });
		return { notModified: false, bundle };
	}

	createEvent(input: CreateEventInput): Promise<EventDetail> {
		return this.json("POST", "/api/events", { body: input });
	}

	loginOrganizer(slug: string, input: LoginInput): Promise<SessionInfo> {
		return this.json("POST", this.event(slug, "/auth/login"), { body: input });
	}

	redeemInvite(slug: string, token: string): Promise<SessionInfo> {
		return this.json("POST", this.event(slug, "/auth/redeem"), { body: { token } });
	}

	async logout(slug: string): Promise<void> {
		await this.json("POST", this.event(slug, "/auth/logout"), { body: {} });
	}

	updateEventPhase(slug: string, phase: EventPhase): Promise<EventDetail> {
		return this.json("PATCH", this.event(slug, "/phase"), { body: { phase } });
	}

	updateEventSettings(slug: string, patch: EventSettingsPatch): Promise<EventDetail> {
		return this.json("PATCH", this.event(slug, "/settings"), { body: patch });
	}

	updateFloorLayout(slug: string, layout: FloorLayout): Promise<EventDetail> {
		return this.json("PUT", this.event(slug, "/floor-layout"), { body: layout });
	}

	getSession(slug: string): Promise<SessionInfo> {
		return this.json("GET", this.event(slug, "/session"));
	}

	switchDemoRole(slug: string, role: UserRole, actorId?: string): Promise<SessionInfo> {
		const body: Record<string, unknown> = { role };
		if (actorId !== undefined) body.actorId = actorId;
		return this.json("POST", this.event(slug, "/demo/role"), { body });
	}

	resetDemo(slug: string): Promise<EventDetail> {
		return this.json("POST", this.event(slug, "/demo/reset"), { body: {} });
	}

	// ─── Projects ────────────────────────────────────────────────────────

	createProject(slug: string, input: ProjectInput): Promise<ProjectRecord> {
		return this.json("POST", this.event(slug, "/projects"), { body: input });
	}

	updateProject(slug: string, projectId: string, input: ProjectPatch): Promise<ProjectRecord> {
		return this.json("PATCH", this.event(slug, `/projects/${enc(projectId)}`), { body: input });
	}

	withdrawProject(slug: string, projectId: string): Promise<ProjectRecord> {
		return this.json("POST", this.event(slug, `/projects/${enc(projectId)}/withdraw`), { body: {} });
	}

	updateProjectTablePosition(
		slug: string,
		projectId: string,
		pos: { tableCode?: string; mapX: number; mapY: number },
	): Promise<ProjectRecord> {
		return this.json("PUT", this.event(slug, `/projects/${enc(projectId)}/position`), { body: pos });
	}

	uploadProjectImage(slug: string, projectId: string, file: UploadFileLike): Promise<ProjectRecord> {
		// Raw binary POST — the only mutating route exempt from the JSON content-type rule.
		return this.json("POST", this.event(slug, `/projects/${enc(projectId)}/image`), {
			rawBody: file as unknown as BodyInit,
			contentType: file.type || "application/octet-stream",
		});
	}

	// ─── Judges + judging ────────────────────────────────────────────────

	listJudges(slug: string): Promise<SanitizedJudge[]> {
		return this.json("GET", this.event(slug, "/judges"));
	}

	createInvite(slug: string, input: InviteInput): Promise<CreatedInviteResult> {
		return this.json("POST", this.event(slug, "/invites"), { body: input });
	}

	toggleJudgeCheckIn(slug: string, judgeId: string, checkedIn: boolean): Promise<SanitizedJudge> {
		return this.updateJudgeConfig(slug, judgeId, { checkedIn });
	}

	updateJudgeConfig(
		slug: string,
		judgeId: string,
		patch: JudgeConfigPatch,
	): Promise<SanitizedJudge> {
		return this.json("PATCH", this.event(slug, `/judges/${enc(judgeId)}`), { body: patch });
	}

	getNextPair(slug: string, opts?: { trackId?: string }): Promise<PairSelectionResult> {
		return this.json(
			"GET",
			withQuery(this.event(slug, "/judging/next-pair"), { trackId: opts?.trackId }),
		);
	}

	submitComparison(slug: string, input: SubmitComparisonInput): Promise<ComparisonRecord> {
		return this.json("POST", this.event(slug, "/comparisons"), { body: input });
	}

	undoComparison(slug: string, comparisonId: string): Promise<ComparisonRecord> {
		return this.json("POST", this.event(slug, `/comparisons/${enc(comparisonId)}/undo`), {
			body: {},
		});
	}

	saveRubricScore(slug: string, input: RubricScoreInput): Promise<RubricScoreRecord> {
		return this.json("PUT", this.event(slug, "/rubrics"), { body: input });
	}

	listComparisons(
		slug: string,
		opts?: { limit?: number; includeSuperseded?: boolean },
	): Promise<ComparisonRecord[]> {
		return this.json(
			"GET",
			withQuery(this.event(slug, "/comparisons"), {
				limit: opts?.limit,
				includeSuperseded: opts?.includeSuperseded ? "true" : undefined,
			}),
		);
	}

	getRankings(slug: string, opts?: { trackId?: string }): Promise<RatingsResult> {
		return this.json("GET", withQuery(this.event(slug, "/rankings"), { trackId: opts?.trackId }));
	}

	getDiagnostics(slug: string): Promise<DiagnosticsReport> {
		return this.json("GET", this.event(slug, "/diagnostics"));
	}

	// ─── Audience + audit + exports ──────────────────────────────────────

	getAudienceSummary(slug: string): Promise<AudienceSummary> {
		return this.json("GET", this.event(slug, "/audience"));
	}

	castBallot(slug: string, projectIds: string[]): Promise<BallotRecord> {
		return this.json("POST", this.event(slug, "/ballots"), { body: { projectIds } });
	}

	getAuditLogs(slug: string, opts?: { limit?: number }): Promise<AuditLogEntry[]> {
		return this.json("GET", withQuery(this.event(slug, "/audit"), { limit: opts?.limit }));
	}

	exportRankingsCsv(slug: string, trackId?: string): Promise<string> {
		// Worker reads the `track` query param for exports.
		return this.text("GET", withQuery(this.event(slug, "/exports/rankings.csv"), { track: trackId }));
	}

	exportComparisonsCsv(slug: string): Promise<string> {
		return this.text("GET", this.event(slug, "/exports/comparisons.csv"));
	}

	exportWinnersMarkdown(slug: string, trackId?: string): Promise<string> {
		return this.text("GET", withQuery(this.event(slug, "/exports/winners.md"), { track: trackId }));
	}
}

export { ApiError };
