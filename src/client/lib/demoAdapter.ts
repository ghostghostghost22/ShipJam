/**
 * DemoLocalAdapter — complete in-browser implementation of ShipJamApi.
 *
 * Storage: pluggable StorageLike (getItem/setItem/removeItem). Defaults to
 * window.sessionStorage when available (quota errors swallowed), else an
 * in-memory Map — so it runs identically in Node tests with no DOM.
 *
 * RBAC is enforced honestly (demo mirrors production):
 *  - public:    read bundle (sanitized), list events, rankings ONLY when
 *               resultsPublic || phase === "published", audience summary
 *               (masked until published/resultsPublic), cast ballot.
 *  - team:      public + create/edit/withdraw OWN project while phase is
 *               registration|submissions (409 phase_locked after that).
 *  - judge:     getNextPair/submitComparison/undo own/saveRubricScore/list own
 *               comparisons while phase === "judging"; rankings readable.
 *  - organizer: everything, incl. diagnostics, audit logs, exports, invites.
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
	InviteRecord,
	JudgeConfigPatch,
	LoginInput,
	ProjectInput,
	ProjectPatch,
	RubricScoreInput,
	RubricScoreRecord,
	SanitizedJudge,
	SessionInfo,
	ShipJamApi,
	SystemStatus,
	TrackInfo,
	UploadFileLike,
	UserRole,
} from "../../core/api";
import { ApiError } from "../../core/api";
import { computeBradleyTerryRatings } from "../../core/bradleyTerry";
import { buildComparisonsCsv, buildRankingsCsv, buildWinnersMarkdown } from "../../core/csv";
import { analyzeJudging } from "../../core/diagnostics";
import {
	computeCoverageStats,
	hasCoiConflict,
	isWithdrawn,
	selectNextPair,
} from "../../core/matchmaking";
import {
	comparisonInputSchema,
	eventCreateInputSchema,
	eventSlugSchema,
	judgeInputSchema,
	projectInputSchema,
	safeHttpUrlSchema,
	safeImageUrlSchema,
} from "../../core/schemas";
import type { SeedProject } from "../../core/seedTypes";
import type {
	ComparisonRecord,
	DiagnosticsReport,
	EventPhase,
	JudgeRecord,
	PairSelectionResult,
	ProjectRecord,
	RatingsResult,
} from "../../core/types";
import {
	createNorthstar2026Seed,
	NORTHSTAR_SEED_TIME,
	NORTHSTAR_SLUG,
} from "../../seed/northstar2026";

export interface StorageLike {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
}

export interface DemoAdapterOptions {
	storage?: StorageLike;
	now?: () => string;
}

const STORAGE_KEY = "shipjam.demo.v1";
const NORTHSTAR_VERSION = 1;
const PHASES: EventPhase[] = [
	"registration",
	"submissions",
	"judging",
	"deliberation",
	"published",
];

/** Demo-only organizer credential for the seeded Northstar event. Not a secret. */
export const DEMO_ORGANIZER_EMAIL = "organizer@northstar-demo.example";
export const DEMO_ORGANIZER_PASSWORD = "northstar-demo";

interface DemoEventState {
	event: EventDetail;
	tracks: TrackInfo[];
	projects: SeedProject[];
	judges: Array<JudgeRecord & { checkedIn: boolean; trackIds: string[]; email: string }>;
	comparisons: ComparisonRecord[];
	ballots: BallotRecord[];
	auditLogs: AuditLogEntry[];
	invites: Array<InviteRecord & { tokenHash: string; judgeId?: string; projectId?: string }>;
	rubricScores: RubricScoreRecord[];
	nextId: number;
}

interface DemoStoreState {
	events: Record<string, DemoEventState>;
	sessions: Record<string, SessionInfo>;
}

function memoryStorage(): StorageLike {
	const m = new Map<string, string>();
	return {
		getItem: (k) => m.get(k) ?? null,
		setItem: (k, v) => {
			m.set(k, v);
		},
		removeItem: (k) => {
			m.delete(k);
		},
	};
}

function defaultStorage(): StorageLike {
	try {
		const g = globalThis as unknown as { window?: { sessionStorage?: StorageLike } };
		const ss = g.window?.sessionStorage;
		if (ss) {
			// probe for quota/security errors (private browsing)
			const probe = "__shipjam_probe__";
			ss.setItem(probe, "1");
			ss.removeItem(probe);
			return ss;
		}
	} catch {
		// fall through to memory
	}
	return memoryStorage();
}

/** Deterministic non-cryptographic demo hash (FNV-1a 32-bit ×2). NOT for production secrets. */
function demoHash(input: string): string {
	let h1 = 0x811c9dc5;
	let h2 = 0x01000193;
	for (let i = 0; i < input.length; i++) {
		const c = input.charCodeAt(i);
		h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
		h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
	}
	return `h${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

function clone<T>(v: T): T {
	return JSON.parse(JSON.stringify(v)) as T;
}

function seedToState(): DemoStoreState {
	const seed = createNorthstar2026Seed();
	const ev: DemoEventState = {
		event: clone(seed.event),
		tracks: clone(seed.event.tracks),
		projects: clone(seed.projects),
		judges: clone(seed.judges),
		comparisons: clone(seed.comparisons),
		ballots: clone(seed.ballots),
		auditLogs: clone(seed.auditLogs),
		invites: [],
		rubricScores: [],
		nextId: 1,
	};
	return { events: { [NORTHSTAR_SLUG]: ev }, sessions: {} };
}

function guestSession(isDemo: boolean): SessionInfo {
	return {
		authenticated: false,
		role: "public",
		userId: null,
		displayName: "Visitor",
		judgeId: null,
		teamProjectId: null,
		isDemoSession: isDemo,
	};
}

export class DemoLocalAdapter implements ShipJamApi {
	private state: DemoStoreState;
	private readonly storage: StorageLike;
	private readonly now: () => string;

	constructor(opts: DemoAdapterOptions = {}) {
		this.storage = opts.storage ?? defaultStorage();
		this.now = opts.now ?? (() => new Date().toISOString());
		this.state = this.load();
	}

	private load(): DemoStoreState {
		try {
			const raw = this.storage.getItem(STORAGE_KEY);
			if (raw) {
				const parsed = JSON.parse(raw) as DemoStoreState;
				if (parsed && typeof parsed === "object" && parsed.events && parsed.sessions) return parsed;
			}
		} catch {
			/* corrupted storage → reseed */
		}
		const fresh = seedToState();
		this.state = fresh;
		this.persist();
		return fresh;
	}

	private persist(): void {
		try {
			this.storage.setItem(STORAGE_KEY, JSON.stringify(this.state));
		} catch {
			// quota exceeded / storage disabled: keep in-memory state working
		}
	}

	private ev(slug: string): DemoEventState {
		const e = this.state.events[slug];
		if (!e) throw ApiError.notFound(`Event not found: ${slug}`);
		return e;
	}

	private sessionOf(slug: string): SessionInfo {
		const e = this.ev(slug);
		return this.state.sessions[slug] ?? guestSession(e.event.isDemo);
	}

	private requireRole(slug: string, roles: UserRole[]): SessionInfo {
		const s = this.sessionOf(slug);
		if (!roles.includes(s.role)) throw ApiError.forbidden(`Requires role: ${roles.join(" or ")}`);
		return s;
	}

	private bump(e: DemoEventState): void {
		e.event.version += 1;
		e.event.projectCount = e.projects.length;
		e.event.judgeCount = e.judges.length;
		e.event.comparisonCount = e.comparisons.length;
		this.persist();
	}

	private nextId(e: DemoEventState, prefix: string): string {
		const id = `${prefix}-${String(e.nextId).padStart(4, "0")}`;
		e.nextId += 1;
		return id;
	}

	private log(
		e: DemoEventState,
		s: SessionInfo,
		action: string,
		targetId?: string,
		detail?: string,
	): void {
		e.auditLogs.push({
			id: this.nextId(e, "aud"),
			eventSlug: e.event.slug,
			actorId: s.userId ?? "guest",
			actorRole: s.role,
			action,
			targetId,
			detail,
			createdAt: this.now(),
		});
	}

	private trackIdsOf(p: ProjectRecord): string[] {
		const ids = new Set<string>();
		if (p.trackId) ids.add(p.trackId);
		for (const t of p.trackIds ?? []) ids.add(t);
		return [...ids];
	}

	private toJudgeRecord(j: DemoEventState["judges"][number]): JudgeRecord {
		return {
			id: j.id,
			eventId: j.eventId,
			name: j.name,
			coiTags: j.coiTags,
			excludedProjectIds: j.excludedProjectIds,
			maxPairs: j.maxPairs,
		};
	}

	private ratingsFor(e: DemoEventState, trackId?: string): RatingsResult {
		if (trackId) {
			const inTrack = e.projects.filter((p) => this.trackIdsOf(p).includes(trackId));
			const inTrackIds = new Set(inTrack.map((p) => p.id));
			return computeBradleyTerryRatings({
				projects: inTrack.map((p) => ({ ...p, trackId })),
				comparisons: e.comparisons.filter(
					(c) => inTrackIds.has(c.projectAId) && inTrackIds.has(c.projectBId),
				),
			});
		}
		return computeBradleyTerryRatings({ projects: e.projects, comparisons: e.comparisons });
	}

	private publicSession(isDemo: boolean): SessionInfo {
		return guestSession(isDemo);
	}

	private canSeeResults(e: DemoEventState, s: SessionInfo): boolean {
		// Anti-anchoring: judges (like public/team) cannot read rankings while judging is
		// live unless results are explicitly public or the event is published. Organizer only.
		return s.role === "organizer" || e.event.resultsPublic || e.event.phase === "published";
	}

	private assertPhaseMutable(e: DemoEventState): void {
		if (e.event.phase !== "registration" && e.event.phase !== "submissions") {
			throw ApiError.phaseLocked(`Projects are locked in phase "${e.event.phase}"`);
		}
	}

	// ─── System / events ───────────────────────────────────────────────

	async getSystemStatus(): Promise<SystemStatus> {
		return {
			ok: true,
			service: "shipjam",
			mode: "demo",
			integrations: { resend: false, discord: false, r2: false },
			timestamp: this.now(),
		};
	}

	async listEvents(): Promise<EventSummary[]> {
		return Object.values(this.state.events).map((e) => ({
			slug: e.event.slug,
			name: e.event.name,
			phase: e.event.phase,
			scoringMode: e.event.scoringMode,
			isDemo: e.event.isDemo,
			version: e.event.version,
			projectCount: e.projects.length,
			judgeCount: e.judges.length,
			comparisonCount: e.comparisons.length,
			resultsPublic: e.event.resultsPublic,
			audienceEnabled: e.event.audienceEnabled,
		}));
	}

	async getEventBundle(slug: string, opts?: { ifVersion?: number }): Promise<EventBundleResult> {
		const e = this.ev(slug);
		const s = this.sessionOf(slug);
		if (opts?.ifVersion !== undefined && opts.ifVersion === e.event.version) {
			return { notModified: true, version: e.event.version };
		}
		const isOrg = s.role === "organizer";
		const stats = computeCoverageStats(e.projects, e.comparisons);
		const judges: SanitizedJudge[] = e.judges.map((j) => {
			const base: SanitizedJudge = {
				id: j.id,
				name: j.name,
				trackIds: [...j.trackIds],
				checkedIn: j.checkedIn,
				maxPairs: j.maxPairs,
			};
			if (isOrg) {
				base.email = j.email;
				base.coiTags = [...(j.coiTags ?? [])];
				base.excludedProjectIds = [...(j.excludedProjectIds ?? [])];
			}
			return base;
		});
		const projects: ProjectRecord[] = e.projects.map((p) => {
			const base: ProjectRecord = {
				id: p.id,
				eventId: p.eventId,
				trackId: p.trackId,
				trackIds: p.trackIds,
				title: p.title,
				tagline: p.tagline,
				description: p.description,
				url: p.url,
				imageUrl: p.imageUrl,
				teamName: p.teamName,
				teamMembers: p.teamMembers,
				techTags: p.techTags,
				tableCode: p.tableCode,
				mapX: p.mapX,
				mapY: p.mapY,
				status: p.status,
				withdrawn: p.withdrawn,
				createdAt: p.createdAt,
			};
			// COI tags: organizer sees all; a team sees only its own project's tags.
			if (isOrg || (s.role === "team" && s.teamProjectId === p.id)) {
				base.coiTags = [...(p.coiTags ?? [])];
			}
			return base;
		});
		const bundle: EventBundle = {
			event: clone(e.event),
			projects: clone(projects),
			judges,
			stats: {
				projectCount: e.projects.length,
				judgeCount: e.judges.length,
				comparisonCount: e.comparisons.length,
				trackCount: e.tracks.length,
				meanExposure: stats.meanExposure,
				minExposure: stats.minExposure,
				maxExposure: stats.maxExposure,
				coverageRatio: stats.coverageRatio,
			},
			serverVersion: e.event.version,
		};
		return { notModified: false, bundle };
	}

	async createEvent(input: CreateEventInput): Promise<EventDetail> {
		const parsed = eventCreateInputSchema.safeParse(input);
		if (!parsed.success)
			throw ApiError.badRequest(parsed.error.issues[0]?.message ?? "Invalid event input");
		const slug = eventSlugSchema.parse(parsed.data.slug);
		if (this.state.events[slug]) throw ApiError.conflict(`Event slug already exists: ${slug}`);
		const now = this.now();
		if (
			input.organizerEmail !== undefined &&
			!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.organizerEmail)
		) {
			throw ApiError.badRequest("Invalid organizer email");
		}
		if (input.organizerPassword !== undefined && input.organizerPassword.length < 10) {
			throw ApiError.badRequest("Organizer password must be at least 10 characters");
		}
		const tracks: TrackInfo[] = (input.tracks ?? []).slice(0, 12).map((t, i) => {
			const name = String(t.name ?? "").trim();
			if (!name || name.length > 80) throw ApiError.badRequest("Invalid track name");
			return {
				id: `${slug}-t${i + 1}`,
				eventId: slug,
				name,
				color: t.color ?? "#6B7280",
				sponsor: t.sponsor,
			};
		});
		const recoveryToken = `sj_recover_${slug}_${now}`;
		const ev: DemoEventState = {
			event: {
				slug,
				name: parsed.data.name,
				description: parsed.data.description,
				phase: parsed.data.phase ?? "registration",
				scoringMode: parsed.data.scoringMode ?? "pairwise",
				isDemo: true,
				version: 1,
				projectCount: 0,
				judgeCount: 0,
				comparisonCount: 0,
				resultsPublic: false,
				audienceEnabled: true,
				audienceMaxPicks: 3,
				tracks,
				floorLayout: { width: 1000, height: 600, zones: [] },
				recoveryToken,
			},
			tracks: clone(tracks),
			projects: [],
			judges: [],
			comparisons: [],
			ballots: [],
			auditLogs: [],
			invites: [],
			rubricScores: [],
			nextId: 1,
		};
		this.state.events[slug] = ev;
		this.state.sessions[slug] = {
			authenticated: true,
			role: "organizer",
			userId: `organizer-${slug}`,
			displayName: "Organizer (demo)",
			judgeId: null,
			teamProjectId: null,
			isDemoSession: true,
		};
		this.log(
			ev,
			this.state.sessions[slug] as SessionInfo,
			"event.created",
			undefined,
			`${parsed.data.name} created at ${now}`,
		);
		this.persist();
		return clone(ev.event);
	}

	async loginOrganizer(slug: string, input: LoginInput): Promise<SessionInfo> {
		const e = this.ev(slug);
		// Demo credential for the seeded demo event only — never used by production auth.
		const ok =
			e.event.isDemo &&
			slug === NORTHSTAR_SLUG &&
			input.email.trim().toLowerCase() === DEMO_ORGANIZER_EMAIL &&
			input.password === DEMO_ORGANIZER_PASSWORD;
		if (!ok) throw ApiError.unauthorized("Invalid email or password");
		const session: SessionInfo = {
			authenticated: true,
			role: "organizer",
			userId: `organizer-${slug}`,
			displayName: "Organizer (demo)",
			judgeId: null,
			teamProjectId: null,
			isDemoSession: true,
		};
		this.state.sessions[slug] = session;
		this.persist();
		return clone(session);
	}

	async updateEventPhase(slug: string, phase: EventPhase): Promise<EventDetail> {
		const e = this.ev(slug);
		const s = this.requireRole(slug, ["organizer"]);
		if (!PHASES.includes(phase)) throw ApiError.badRequest("Invalid phase");
		const prev = e.event.phase;
		e.event.phase = phase;
		this.log(e, s, "event.phase_changed", undefined, `${prev} -> ${phase}`);
		this.bump(e);
		return clone(e.event);
	}

	async updateEventSettings(slug: string, patch: EventSettingsPatch): Promise<EventDetail> {
		const e = this.ev(slug);
		const s = this.requireRole(slug, ["organizer"]);
		if (patch.name !== undefined) {
			if (!patch.name.trim() || patch.name.length > 200) throw ApiError.badRequest("Invalid name");
			e.event.name = patch.name.trim();
		}
		if (patch.description !== undefined) e.event.description = patch.description.slice(0, 5000);
		if (patch.scoringMode !== undefined) {
			if (patch.scoringMode !== "pairwise" && patch.scoringMode !== "hybrid")
				throw ApiError.badRequest("Invalid scoringMode");
			e.event.scoringMode = patch.scoringMode;
		}
		if (patch.resultsPublic !== undefined) e.event.resultsPublic = Boolean(patch.resultsPublic);
		if (patch.audienceEnabled !== undefined) e.event.audienceEnabled = Boolean(patch.audienceEnabled);
		if (patch.audienceMaxPicks !== undefined) {
			if (
				!Number.isInteger(patch.audienceMaxPicks) ||
				patch.audienceMaxPicks < 1 ||
				patch.audienceMaxPicks > 10
			) {
				throw ApiError.badRequest("audienceMaxPicks must be an integer 1..10");
			}
			e.event.audienceMaxPicks = patch.audienceMaxPicks;
		}
		this.log(e, s, "event.settings_updated");
		this.bump(e);
		return clone(e.event);
	}

	async updateFloorLayout(slug: string, layout: FloorLayout): Promise<EventDetail> {
		const e = this.ev(slug);
		const s = this.requireRole(slug, ["organizer"]);
		if (layout.width !== 1000 || layout.height !== 600)
			throw ApiError.badRequest("Floor layout must be 1000x600");
		for (const z of layout.zones) {
			if ([z.x, z.y, z.width, z.height].some((v) => !Number.isFinite(v) || v < 0))
				throw ApiError.badRequest("Invalid zone bounds");
			if (z.x + z.width > 1000 || z.y + z.height > 600)
				throw ApiError.badRequest("Zone exceeds room bounds");
		}
		e.event.floorLayout = clone(layout);
		this.log(e, s, "floor_layout.updated");
		this.bump(e);
		return clone(e.event);
	}

	async getSession(slug: string): Promise<SessionInfo> {
		this.ev(slug);
		return clone(this.sessionOf(slug));
	}

	async switchDemoRole(slug: string, role: UserRole, actorId?: string): Promise<SessionInfo> {
		const e = this.ev(slug);
		if (!e.event.isDemo) throw ApiError.forbidden("Role switching is only available for demo events");
		if (!["public", "team", "judge", "organizer"].includes(role))
			throw ApiError.badRequest("Invalid role");
		let session: SessionInfo;
		if (role === "public") {
			session = this.publicSession(true);
		} else if (role === "organizer") {
			session = {
				authenticated: true,
				role: "organizer",
				userId: `organizer-${slug}`,
				displayName: "Organizer (demo)",
				judgeId: null,
				teamProjectId: null,
				isDemoSession: true,
			};
		} else if (role === "judge") {
			const j = actorId
				? e.judges.find((x) => x.id === actorId)
				: (e.judges.find((x) => x.checkedIn) ?? e.judges[0]);
			if (!j)
				throw ApiError.notFound("No judges exist in this event — ask the organizer to add one first");
			session = {
				authenticated: true,
				role: "judge",
				userId: j.id,
				displayName: j.name,
				judgeId: j.id,
				teamProjectId: null,
				isDemoSession: true,
			};
		} else {
			const p = actorId ? e.projects.find((x) => x.id === actorId) : e.projects[0];
			if (!p) throw ApiError.notFound("No projects exist in this event yet");
			session = {
				authenticated: true,
				role: "team",
				userId: `team-${p.id}`,
				displayName: p.teamName ?? p.title,
				judgeId: null,
				teamProjectId: p.id,
				isDemoSession: true,
			};
		}
		this.state.sessions[slug] = session;
		this.persist();
		return clone(session);
	}

	async redeemInvite(slug: string, token: string): Promise<SessionInfo> {
		const e = this.ev(slug);
		const hash = demoHash(token);
		const inv = e.invites.find((i) => i.tokenHash === hash);
		if (!inv || inv.revoked) throw ApiError.notFound("Invite not found");
		if (inv.usedAt) throw ApiError.conflict("Invite already used");
		if (inv.expiresAt && inv.expiresAt < this.now()) throw ApiError.forbidden("Invite expired");
		inv.usedAt = this.now();
		let session: SessionInfo;
		if (inv.role === "judge") {
			const j = inv.judgeId ? e.judges.find((x) => x.id === inv.judgeId) : undefined;
			if (!j) throw ApiError.notFound("Judge for this invite no longer exists");
			session = {
				authenticated: true,
				role: "judge",
				userId: j.id,
				displayName: j.name,
				judgeId: j.id,
				teamProjectId: null,
				isDemoSession: e.event.isDemo,
			};
		} else if (inv.role === "team") {
			const p = inv.projectId ? e.projects.find((x) => x.id === inv.projectId) : undefined;
			session = {
				authenticated: true,
				role: "team",
				userId: `team-${p?.id ?? "new"}`,
				displayName: p?.teamName ?? p?.title ?? "Team (demo)",
				judgeId: null,
				teamProjectId: p?.id ?? null,
				isDemoSession: e.event.isDemo,
			};
		} else {
			session = {
				authenticated: true,
				role: "organizer",
				userId: `organizer-${slug}`,
				displayName: "Organizer",
				judgeId: null,
				teamProjectId: null,
				isDemoSession: e.event.isDemo,
			};
		}
		this.state.sessions[slug] = session;
		this.persist();
		return clone(session);
	}

	async logout(slug: string): Promise<void> {
		const e = this.ev(slug);
		this.state.sessions[slug] = guestSession(e.event.isDemo);
		this.persist();
	}

	// ─── Projects ──────────────────────────────────────────────────────

	private validateProjectUrls(input: ProjectPatch): void {
		const url = input.url;
		if (
			url !== undefined &&
			url !== "" &&
			url !== null &&
			!safeHttpUrlSchema.safeParse(url).success
		) {
			throw ApiError.badRequest("url must be a valid http(s) URL");
		}
		const imageUrl = input.imageUrl;
		if (
			imageUrl !== undefined &&
			imageUrl !== "" &&
			imageUrl !== null &&
			!safeImageUrlSchema.safeParse(imageUrl).success
		) {
			throw ApiError.badRequest("imageUrl must be a valid http(s) URL or an uploaded image path");
		}
	}

	async createProject(slug: string, input: ProjectInput): Promise<ProjectRecord> {
		const e = this.ev(slug);
		const s = this.requireRole(slug, ["team", "organizer"]);
		this.assertPhaseMutable(e);
		const parsed = projectInputSchema.safeParse({ ...input, eventId: slug });
		if (!parsed.success)
			throw ApiError.badRequest(parsed.error.issues[0]?.message ?? "Invalid project input");
		this.validateProjectUrls(input);
		if (input.mapX !== undefined && (input.mapX < 0 || input.mapX > 1000))
			throw ApiError.badRequest("mapX out of bounds");
		if (input.mapY !== undefined && (input.mapY < 0 || input.mapY > 600))
			throw ApiError.badRequest("mapY out of bounds");
		const id = this.nextId(e, "p");
		const record: SeedProject = {
			id,
			eventId: slug,
			trackId: input.trackId,
			trackIds: input.trackIds ?? (input.trackId ? [input.trackId] : []),
			title: parsed.data.title,
			tagline: input.tagline ?? "",
			description: parsed.data.description,
			url: parsed.data.url,
			imageUrl: parsed.data.imageUrl,
			teamName: input.teamName,
			teamMembers: input.teamMembers ?? [],
			techTags: input.techTags ?? [],
			tableCode: input.tableCode,
			mapX: input.mapX ?? 0,
			mapY: input.mapY ?? 0,
			coiTags: parsed.data.coiTags ?? [],
			status: "active",
			createdAt: this.now(),
		};
		e.projects.push(record);
		if (s.role === "team" && s.teamProjectId === null) {
			s.teamProjectId = id;
		}
		this.log(e, s, "project.created", id, record.title);
		this.bump(e);
		return clone(record);
	}

	private assertOwnsProject(e: DemoEventState, s: SessionInfo, projectId: string): void {
		if (s.role === "organizer") return;
		if (s.role !== "team" || s.teamProjectId !== projectId)
			throw ApiError.forbidden("You can only modify your own team's project");
		if (!e.projects.some((p) => p.id === projectId)) throw ApiError.notFound("Project not found");
	}

	async updateProject(slug: string, projectId: string, input: ProjectPatch): Promise<ProjectRecord> {
		const e = this.ev(slug);
		const s = this.requireRole(slug, ["team", "organizer"]);
		this.assertOwnsProject(e, s, projectId);
		// Mirrors the Worker: only teams are phase-locked; organizers can edit in any phase.
		if (s.role === "team") this.assertPhaseMutable(e);
		const p = e.projects.find((x) => x.id === projectId);
		if (!p) throw ApiError.notFound("Project not found");
		this.validateProjectUrls(input);
		if (input.title !== undefined) {
			if (!input.title.trim() || input.title.length > 200) throw ApiError.badRequest("Invalid title");
			p.title = input.title.trim();
		}
		if (input.tagline !== undefined) p.tagline = input.tagline.slice(0, 200);
		if (input.description !== undefined) p.description = input.description.slice(0, 5000);
		if (input.url !== undefined) p.url = input.url === "" ? undefined : input.url;
		if (input.imageUrl !== undefined) p.imageUrl = input.imageUrl === "" ? undefined : input.imageUrl;
		if (input.teamName !== undefined) p.teamName = input.teamName.slice(0, 120);
		if (input.trackId !== undefined) p.trackId = input.trackId;
		if (input.trackIds !== undefined) p.trackIds = [...input.trackIds];
		if (input.techTags !== undefined) p.techTags = [...input.techTags];
		if (input.teamMembers !== undefined) p.teamMembers = [...input.teamMembers];
		if (input.coiTags !== undefined) p.coiTags = [...input.coiTags];
		if (input.status !== undefined) {
			p.status = input.status;
			p.withdrawn = input.status === "withdrawn";
		}
		this.log(e, s, "project.updated", p.id, p.title);
		this.bump(e);
		return clone(p);
	}

	async withdrawProject(slug: string, projectId: string): Promise<ProjectRecord> {
		const e = this.ev(slug);
		const s = this.requireRole(slug, ["team", "organizer"]);
		this.assertOwnsProject(e, s, projectId);
		const p = e.projects.find((x) => x.id === projectId);
		if (!p) throw ApiError.notFound("Project not found");
		if (p.withdrawn) throw ApiError.conflict("Project already withdrawn");
		if (s.role === "team") this.assertPhaseMutable(e);
		p.withdrawn = true;
		p.status = "withdrawn";
		this.log(e, s, "project.withdrawn", p.id, p.title);
		this.bump(e);
		return clone(p);
	}

	async updateProjectTablePosition(
		slug: string,
		projectId: string,
		pos: { tableCode?: string; mapX: number; mapY: number },
	): Promise<ProjectRecord> {
		const e = this.ev(slug);
		const s = this.requireRole(slug, ["organizer"]);
		const p = e.projects.find((x) => x.id === projectId);
		if (!p) throw ApiError.notFound("Project not found");
		if (
			!Number.isFinite(pos.mapX) ||
			!Number.isFinite(pos.mapY) ||
			pos.mapX < 0 ||
			pos.mapX > 1000 ||
			pos.mapY < 0 ||
			pos.mapY > 600
		) {
			throw ApiError.badRequest("Position out of room bounds (0..1000 x 0..600)");
		}
		if (pos.tableCode !== undefined) {
			if (!pos.tableCode || pos.tableCode.length > 16) throw ApiError.badRequest("Invalid tableCode");
			p.tableCode = pos.tableCode;
		}
		p.mapX = Math.round(pos.mapX);
		p.mapY = Math.round(pos.mapY);
		this.log(e, s, "project.position_updated", p.id);
		this.bump(e);
		return clone(p);
	}

	async uploadProjectImage(
		_slug: string,
		_projectId: string,
		_file: UploadFileLike,
	): Promise<ProjectRecord> {
		// Demo mode has no R2 bucket; the UI never offers upload unless r2 is configured.
		throw new ApiError(503, "r2_not_bound", "R2 image storage is not attached");
	}

	// ─── Judges & invites ──────────────────────────────────────────────

	private sanitizeJudge(j: DemoEventState["judges"][number], isOrg: boolean): SanitizedJudge {
		const out: SanitizedJudge = {
			id: j.id,
			name: j.name,
			trackIds: [...j.trackIds],
			checkedIn: j.checkedIn,
			maxPairs: j.maxPairs,
		};
		if (isOrg) {
			out.email = j.email;
			out.coiTags = [...(j.coiTags ?? [])];
			out.excludedProjectIds = [...(j.excludedProjectIds ?? [])];
		}
		return out;
	}

	async listJudges(slug: string): Promise<SanitizedJudge[]> {
		const e = this.ev(slug);
		// Mirrors the Worker: the full judge roster (even sanitized) is organizer-only.
		this.requireRole(slug, ["organizer"]);
		return e.judges.map((j) => this.sanitizeJudge(j, true));
	}

	async createInvite(slug: string, input: InviteInput): Promise<CreatedInviteResult> {
		const e = this.ev(slug);
		const s = this.requireRole(slug, ["organizer"]);
		if (!["judge", "team", "organizer"].includes(input.role))
			throw ApiError.badRequest("Invalid invite role");
		const id = this.nextId(e, "inv");
		const rawToken = `sj_${id}_${demoHash(`${id}:${slug}:${e.event.version}`)}`;
		const invite: InviteRecord & { tokenHash: string; judgeId?: string; projectId?: string } = {
			id,
			eventSlug: slug,
			role: input.role,
			label: input.label,
			createdAt: this.now(),
			expiresAt: input.expiresAt,
			usedAt: null,
			revoked: false,
			tokenHash: demoHash(rawToken),
			judgeId: input.judgeId,
			projectId: input.projectId,
		};
		e.invites.push(invite);
		this.log(e, s, "invite.created", id, `${input.role} invite`);
		this.persist();
		const { tokenHash: _th, judgeId: _j, projectId: _p, ...publicInvite } = invite;
		return {
			invite: clone(publicInvite),
			token: rawToken,
			url: `https://northstar-demo.example/e/${slug}/join/${rawToken}`,
		};
	}

	async toggleJudgeCheckIn(
		slug: string,
		judgeId: string,
		checkedIn: boolean,
	): Promise<SanitizedJudge> {
		const e = this.ev(slug);
		const s = this.requireRole(slug, ["organizer"]);
		const j = e.judges.find((x) => x.id === judgeId);
		if (!j) throw ApiError.notFound("Judge not found");
		j.checkedIn = Boolean(checkedIn);
		this.log(e, s, checkedIn ? "judge.checked_in" : "judge.checked_out", j.id);
		this.bump(e);
		return this.sanitizeJudge(j, true);
	}

	async updateJudgeConfig(
		slug: string,
		judgeId: string,
		patch: JudgeConfigPatch,
	): Promise<SanitizedJudge> {
		const e = this.ev(slug);
		const s = this.requireRole(slug, ["organizer"]);
		const j = e.judges.find((x) => x.id === judgeId);
		if (!j) throw ApiError.notFound("Judge not found");
		if (patch.name !== undefined) {
			if (!patch.name.trim() || patch.name.length > 120)
				throw ApiError.badRequest("Invalid judge name");
			j.name = patch.name.trim();
		}
		if (patch.trackIds !== undefined) j.trackIds = [...patch.trackIds];
		if (patch.coiTags !== undefined) {
			const parsed = judgeInputSchema.safeParse({
				eventId: slug,
				name: j.name,
				coiTags: patch.coiTags,
			});
			if (!parsed.success)
				throw ApiError.badRequest(parsed.error.issues[0]?.message ?? "Invalid COI tags");
			j.coiTags = parsed.data.coiTags ?? [];
		}
		if (patch.excludedProjectIds !== undefined) j.excludedProjectIds = [...patch.excludedProjectIds];
		if (patch.maxPairs !== undefined) {
			if (!Number.isInteger(patch.maxPairs) || patch.maxPairs < 0 || patch.maxPairs > 10_000)
				throw ApiError.badRequest("Invalid maxPairs");
			j.maxPairs = patch.maxPairs;
		}
		this.log(e, s, "judge.config_updated", j.id);
		this.bump(e);
		return this.sanitizeJudge(j, true);
	}

	// ─── Judging ───────────────────────────────────────────────────────

	async getNextPair(slug: string, opts?: { trackId?: string }): Promise<PairSelectionResult> {
		const e = this.ev(slug);
		const s = this.requireRole(slug, ["judge", "organizer"]);
		if (e.event.phase !== "judging")
			throw ApiError.phaseLocked("Pairwise judging is only available in the judging phase");
		const judgeId = s.judgeId ?? e.judges.find((j) => j.checkedIn)?.id ?? e.judges[0]?.id;
		const judge = e.judges.find((j) => j.id === judgeId);
		if (!judge) throw ApiError.notFound("No judge record available");
		const ratings = this.ratingsFor(e);
		let candidates: SeedProject[] = e.projects;
		if (opts?.trackId)
			candidates = candidates.filter((p) => this.trackIdsOf(p).includes(opts.trackId as string));
		return selectNextPair({
			projects: candidates.map((p) => ({
				...p,
				trackId: opts?.trackId && this.trackIdsOf(p).includes(opts.trackId) ? opts.trackId : p.trackId,
			})),
			judge: this.toJudgeRecord(judge),
			comparisons: e.comparisons,
			ratings,
			trackId: opts?.trackId,
			seed: e.event.version * 7919 + e.comparisons.length * 31 + 17,
		});
	}

	async submitComparison(
		slug: string,
		input: {
			projectAId: string;
			projectBId: string;
			decision: ComparisonRecord["decision"];
			durationMs?: number | null;
			trackId?: string;
		},
	): Promise<ComparisonRecord> {
		const e = this.ev(slug);
		// Mirrors the Worker: organizers may also record votes (attributed to a judge).
		const s = this.requireRole(slug, ["judge", "organizer"]);
		if (e.event.phase !== "judging") throw ApiError.phaseLocked("Judging is not open");
		const fallbackJudgeId = e.judges.find((j) => j.checkedIn)?.id ?? e.judges[0]?.id ?? null;
		const actingJudgeId = s.judgeId ?? fallbackJudgeId;
		const parsed = comparisonInputSchema.safeParse({
			...input,
			eventId: slug,
			judgeId: actingJudgeId ?? "",
		});
		if (!parsed.success)
			throw ApiError.badRequest(parsed.error.issues[0]?.message ?? "Invalid comparison");
		if (input.projectAId === input.projectBId)
			throw ApiError.badRequest("A project cannot be compared with itself");
		const judge = e.judges.find((j) => j.id === actingJudgeId);
		if (!judge) throw ApiError.notFound("Judge not found");
		const a = e.projects.find((p) => p.id === input.projectAId);
		const b = e.projects.find((p) => p.id === input.projectBId);
		if (!a || !b) throw ApiError.notFound("Project not found");
		if (isWithdrawn(a) || isWithdrawn(b)) throw ApiError.conflict("Cannot judge a withdrawn project");
		const judgeRec = this.toJudgeRecord(judge);
		if (input.decision !== "coi" && input.decision !== "skip") {
			if (hasCoiConflict(judgeRec, a) || hasCoiConflict(judgeRec, b)) {
				throw new ApiError(
					409,
					"coi_violation",
					"Conflict of interest: this judge cannot score this project. Flag COI instead.",
				);
			}
		}
		const record: ComparisonRecord = {
			id: this.nextId(e, "cmp"),
			eventId: slug,
			judgeId: judge.id,
			projectAId: input.projectAId,
			projectBId: input.projectBId,
			decision: input.decision,
			trackId: input.trackId,
			durationMs: input.durationMs ?? null,
			supersededBy: null,
			createdAt: this.now(),
		};
		e.comparisons.push(record);
		this.log(
			e,
			s,
			"comparison.submitted",
			record.id,
			`${input.projectAId} vs ${input.projectBId}: ${input.decision}`,
		);
		this.bump(e);
		return clone(record);
	}

	async undoComparison(slug: string, comparisonId: string): Promise<ComparisonRecord> {
		const e = this.ev(slug);
		const s = this.requireRole(slug, ["judge", "organizer"]);
		if (e.event.phase !== "judging") throw ApiError.phaseLocked("Judging is not open");
		const c = e.comparisons.find((x) => x.id === comparisonId);
		if (!c) throw ApiError.notFound("Comparison not found");
		if (s.role === "judge" && c.judgeId !== s.judgeId)
			throw ApiError.forbidden("You can only undo your own comparisons");
		if (c.supersededBy != null) throw ApiError.conflict("Comparison already undone");
		c.supersededBy = `undo-${this.nextId(e, "u")}`;
		this.log(e, s, "comparison.undone", c.id);
		this.bump(e);
		return clone(c);
	}

	async saveRubricScore(slug: string, input: RubricScoreInput): Promise<RubricScoreRecord> {
		const e = this.ev(slug);
		// Mirrors the Worker: organizers may also save rubric scores (attributed to a judge).
		const s = this.requireRole(slug, ["judge", "organizer"]);
		if (e.event.phase !== "judging" && e.event.phase !== "deliberation")
			throw ApiError.phaseLocked("Rubric scoring is not open");
		const p = e.projects.find((x) => x.id === input.projectId);
		if (!p) throw ApiError.notFound("Project not found");
		if (isWithdrawn(p)) throw ApiError.conflict("Cannot score a withdrawn project");
		if (!input.scores || typeof input.scores !== "object" || Object.keys(input.scores).length === 0)
			throw ApiError.badRequest("scores must be a non-empty object");
		for (const [k, v] of Object.entries(input.scores)) {
			if (k.length > 64 || !Number.isFinite(v) || v < 0 || v > 10)
				throw ApiError.badRequest("Rubric scores must be finite numbers 0..10");
		}
		if ((input.comment ?? "").length > 4000) throw ApiError.badRequest("Comment too long");
		const actingJudgeId =
			s.judgeId ?? e.judges.find((j) => j.checkedIn)?.id ?? e.judges[0]?.id ?? null;
		if (!actingJudgeId) throw ApiError.notFound("No judge record available for this event");
		const existing = e.rubricScores.find(
			(r) => r.eventSlug === slug && r.judgeId === actingJudgeId && r.projectId === input.projectId,
		);
		const rec: RubricScoreRecord = {
			id: existing?.id ?? this.nextId(e, "rub"),
			eventSlug: slug,
			judgeId: actingJudgeId,
			projectId: input.projectId,
			scores: { ...input.scores },
			comment: input.comment,
			createdAt: this.now(),
		};
		if (existing) e.rubricScores[e.rubricScores.indexOf(existing)] = rec;
		else e.rubricScores.push(rec);
		this.log(e, s, "rubric.saved", rec.id, input.projectId);
		this.bump(e);
		return clone(rec);
	}

	async listComparisons(
		slug: string,
		opts?: { limit?: number; includeSuperseded?: boolean },
	): Promise<ComparisonRecord[]> {
		const e = this.ev(slug);
		const s = this.requireRole(slug, ["judge", "organizer"]);
		let list = e.comparisons;
		if (s.role === "judge") list = list.filter((c) => c.judgeId === s.judgeId);
		if (!opts?.includeSuperseded) list = list.filter((c) => c.supersededBy == null);
		const sorted = [...list].sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
		return clone(opts?.limit !== undefined ? sorted.slice(0, Math.max(0, opts.limit)) : sorted);
	}

	// ─── Results ───────────────────────────────────────────────────────

	async getRankings(slug: string, opts?: { trackId?: string }): Promise<RatingsResult> {
		const e = this.ev(slug);
		const s = this.sessionOf(slug);
		if (!this.canSeeResults(e, s)) {
			throw ApiError.forbidden(
				"Rankings are not public yet — results are published at the awards ceremony",
			);
		}
		return this.ratingsFor(e, opts?.trackId);
	}

	async getDiagnostics(slug: string): Promise<DiagnosticsReport> {
		const e = this.ev(slug);
		this.requireRole(slug, ["organizer"]);
		const ratings = this.ratingsFor(e);
		return analyzeJudging({
			projects: e.projects,
			judges: e.judges.map((j) => this.toJudgeRecord(j)),
			comparisons: e.comparisons,
			ratings,
		});
	}

	// ─── Audience ──────────────────────────────────────────────────────

	async getAudienceSummary(slug: string): Promise<AudienceSummary> {
		const e = this.ev(slug);
		const s = this.sessionOf(slug);
		const counts = new Map<string, number>();
		const voters = new Set<string>();
		for (const b of e.ballots) {
			voters.add(b.voterFingerprint);
			for (const pid of b.projectIds) counts.set(pid, (counts.get(pid) ?? 0) + 1);
		}
		const topProjects = [...counts.entries()]
			.map(([projectId, votes]) => ({ projectId, votes }))
			.sort((a, b) => b.votes - a.votes || a.projectId.localeCompare(b.projectId));
		// Mirrors the Worker: live results only for organizers until results are public/published.
		const live = s.role === "organizer" || e.event.resultsPublic || e.event.phase === "published";
		return {
			enabled: e.event.audienceEnabled,
			// Mirrors the Worker: totalBallots is the distinct-voter count (ballots
			// are one per voter fingerprint, so row count and voter count agree).
			totalBallots: voters.size,
			distinctVoters: voters.size,
			maxPicks: e.event.audienceMaxPicks,
			masked: !live,
			topProjects: live ? topProjects : [],
		};
	}

	async castBallot(slug: string, projectIds: string[]): Promise<BallotRecord> {
		const e = this.ev(slug);
		if (!e.event.audienceEnabled)
			throw ApiError.forbidden("Audience voting is disabled for this event");
		if (e.event.phase === "registration" || e.event.phase === "submissions")
			throw ApiError.phaseLocked("Audience voting is not open yet");
		if (!Array.isArray(projectIds) || projectIds.length === 0)
			throw ApiError.badRequest("Pick at least one project");
		if (projectIds.length > e.event.audienceMaxPicks)
			throw ApiError.badRequest(`You may pick at most ${e.event.audienceMaxPicks} projects`);
		if (new Set(projectIds).size !== projectIds.length)
			throw ApiError.badRequest("Duplicate projects in ballot");
		for (const id of projectIds) {
			const p = e.projects.find((x) => x.id === id);
			if (!p) throw ApiError.badRequest(`Unknown project: ${id}`);
			if (isWithdrawn(p)) throw ApiError.badRequest("Cannot vote for a withdrawn project");
		}
		const fp = `local-${slug}-voter`;
		if (e.ballots.some((b) => b.voterFingerprint === fp))
			throw ApiError.conflict("This device has already voted in this event");
		const record: BallotRecord = {
			id: this.nextId(e, "bal"),
			eventSlug: slug,
			voterFingerprint: fp,
			projectIds: [...projectIds],
			createdAt: this.now(),
		};
		e.ballots.push(record);
		this.log(e, this.sessionOf(slug), "audience.ballot_cast", record.id);
		this.bump(e);
		return clone(record);
	}

	// ─── Audit / exports / reset ───────────────────────────────────────

	async getAuditLogs(slug: string, opts?: { limit?: number }): Promise<AuditLogEntry[]> {
		const e = this.ev(slug);
		this.requireRole(slug, ["organizer"]);
		const sorted = [...e.auditLogs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
		return clone(opts?.limit !== undefined ? sorted.slice(0, Math.max(0, opts.limit)) : sorted);
	}

	async exportRankingsCsv(slug: string, trackId?: string): Promise<string> {
		const e = this.ev(slug);
		this.requireRole(slug, ["organizer"]);
		const ratings = this.ratingsFor(e, trackId);
		const scoped = trackId
			? e.projects.filter((p) => this.trackIdsOf(p).includes(trackId))
			: e.projects;
		return buildRankingsCsv(ratings.entries, new Map(scoped.map((p) => [p.id, p])));
	}

	async exportComparisonsCsv(slug: string): Promise<string> {
		const e = this.ev(slug);
		this.requireRole(slug, ["organizer"]);
		return buildComparisonsCsv(
			e.comparisons,
			new Map(e.projects.map((p) => [p.id, p])),
			new Map(e.judges.map((j) => [j.id, this.toJudgeRecord(j)])),
		);
	}

	async exportWinnersMarkdown(slug: string, trackId?: string): Promise<string> {
		const e = this.ev(slug);
		this.requireRole(slug, ["organizer"]);
		const ratings = this.ratingsFor(e, trackId);
		const scoped = trackId
			? e.projects.filter((p) => this.trackIdsOf(p).includes(trackId))
			: e.projects;
		const trackLabel = trackId
			? (e.tracks.find((t) => t.id === trackId)?.name ?? trackId)
			: "All tracks";
		return buildWinnersMarkdown(
			e.event.name,
			trackLabel,
			ratings.entries,
			new Map(scoped.map((p) => [p.id, p])),
		);
	}

	async resetDemo(slug: string): Promise<EventDetail> {
		const e = this.ev(slug);
		if (!e.event.isDemo || slug !== NORTHSTAR_SLUG)
			throw ApiError.forbidden("Only the seeded demo event can be reset");
		const fresh = seedToState();
		const seeded = fresh.events[NORTHSTAR_SLUG] as DemoEventState;
		e.event = seeded.event;
		e.tracks = seeded.tracks;
		e.projects = seeded.projects;
		e.judges = seeded.judges;
		e.comparisons = seeded.comparisons;
		e.ballots = seeded.ballots;
		e.auditLogs = seeded.auditLogs;
		e.invites = [];
		e.rubricScores = [];
		e.nextId = 1;
		e.event.version = NORTHSTAR_VERSION;
		this.state.sessions[slug] = guestSession(true);
		this.persist();
		return clone(e.event);
	}
}

export type { TrackInfo };
export { NORTHSTAR_SEED_TIME, NORTHSTAR_SLUG };
