/**
 * Seeded demo dataset: "Northstar Hack 2026".
 * Pure TypeScript, zero DOM/Node/Cloudflare imports. Fully deterministic:
 * generated from a fixed timestamp anchor + mulberry32 PRNG (no Date.now()).
 */
import type { EventDetail, FloorLayout } from "../core/api";
import { computeBradleyTerryRatings, pairwiseWinProbability } from "../core/bradleyTerry";
import { createPrng } from "../core/prng";
import type { NorthstarSeed, SeedJudge, SeedProject } from "../core/seedTypes";
import type { ComparisonRecord } from "../core/types";

export const NORTHSTAR_SEED_TIME = "2026-11-14T18:00:00.000Z";
export const NORTHSTAR_SLUG = "northstar-2026";
export const NORTHSTAR_SEED_VERSION = 1;

/** Demo-only organizer credential for the seeded Northstar event. Not a secret. */
export const NORTHSTAR_DEMO_ORGANIZER_EMAIL = "organizer@northstar-demo.example";
export const NORTHSTAR_DEMO_ORGANIZER_PASSWORD = "northstar-demo";

const BASE_MS = new Date(NORTHSTAR_SEED_TIME).getTime();
const at = (minutes: number, seconds = 0): string =>
	new Date(BASE_MS + minutes * 60_000 + seconds * 1000).toISOString();

const TRACKS = [
	{ id: "ai-agents", name: "AI & Agents", color: "#2B6CB0", sponsor: "Lumen Labs" },
	{ id: "civic-campus", name: "Civic & Campus", color: "#0E7490", sponsor: "City of Northstar" },
	{ id: "dev-tools", name: "Dev Tools", color: "#B45309", sponsor: "Patchwork Systems" },
	{ id: "creative-tech", name: "Creative Tech", color: "#DB2777", sponsor: "Fernwood Studios" },
] as const;

const FLOOR_LAYOUT: FloorLayout = {
	width: 1000,
	height: 600,
	zones: [
		{ id: "stage", label: "Stage", kind: "stage", x: 350, y: 10, width: 300, height: 70 },
		{
			id: "checkin",
			label: "Check-In Desk",
			kind: "check-in",
			x: 30,
			y: 500,
			width: 200,
			height: 70,
		},
		{ id: "snacks", label: "Snack Bar", kind: "food", x: 780, y: 500, width: 190, height: 70 },
		{
			id: "aisle-ai",
			label: "AI & Agents Aisle",
			kind: "track",
			x: 40,
			y: 110,
			width: 440,
			height: 170,
			trackId: "ai-agents",
		},
		{
			id: "aisle-civic",
			label: "Civic & Campus Aisle",
			kind: "track",
			x: 520,
			y: 110,
			width: 440,
			height: 170,
			trackId: "civic-campus",
		},
		{
			id: "aisle-dev",
			label: "Dev Tools Aisle",
			kind: "track",
			x: 40,
			y: 310,
			width: 440,
			height: 170,
			trackId: "dev-tools",
		},
		{
			id: "aisle-creative",
			label: "Creative Tech Aisle",
			kind: "track",
			x: 520,
			y: 310,
			width: 440,
			height: 170,
			trackId: "creative-tech",
		},
	],
};

// id, trackId, extraTrack?, title, tagline, team, table, x, y, coiTags, techTags, members, strength
const PROJECT_ROWS: Array<{
	id: string;
	trackId: string;
	extraTrackId?: string;
	title: string;
	tagline: string;
	team: string;
	table: string;
	x: number;
	y: number;
	coi: string[];
	tech: string[];
	members: string[];
	strength: number;
	desc: string;
}> = [
	{
		id: "p01",
		trackId: "ai-agents",
		title: "Roommate Roulette",
		tagline: "Haggle the chore chart, settle it by vote.",
		team: "Pine Hall Council",
		table: "A1",
		x: 90,
		y: 150,
		coi: ["pine-hall"],
		tech: ["TypeScript", "WebSockets"],
		members: ["Maya Chen", "Jonas Beck"],
		strength: 1.1,
		desc:
			"A chore-trading board where suitemates auction dish duty and the fridge whiteboard finally tells the truth. Votes decay weekly so grievances expire before Thanksgiving break.",
	},
	{
		id: "p02",
		trackId: "ai-agents",
		title: "Tabula Rasa Tutors",
		tagline: "Office-hours answers with receipts.",
		team: "Basement Scholars",
		table: "A2",
		x: 190,
		y: 150,
		coi: ["cs-society"],
		tech: ["Python", "LLM"],
		members: ["Priya Nair", "Sam Okafor"],
		strength: 0.4,
		desc:
			"TAs record a 90-second explanation and Tabula Rasa turns it into a searchable, cited study card. Every claim links back to the timestamp it came from.",
	},
	{
		id: "p03",
		trackId: "ai-agents",
		extraTrackId: "creative-tech",
		title: "Moodboard FM",
		tagline: "Turn a vibe board into a playable mixtape.",
		team: "Side B Collective",
		table: "A3",
		x: 290,
		y: 150,
		coi: ["audio-guild"],
		tech: ["Web Audio", "Spotify API"],
		members: ["Leo Martins", "Ana Ruiz"],
		strength: 0.1,
		desc:
			"Drop in photos and colors; Moodboard FM sequences a DJ set whose energy curve follows your board. Includes a tempo map you can scrub like a timeline.",
	},
	{
		id: "p04",
		trackId: "ai-agents",
		title: "Proof or It Didn't Happen",
		tagline: "Lab-notebook claims, checked against raw data.",
		team: "Table 4 Energy",
		table: "A4",
		x: 390,
		y: 150,
		coi: ["northstar-robotics"],
		tech: ["Rust", "WASM"],
		members: ["Ken Watanabe", "Lucia Ferre"],
		strength: 0.7,
		desc:
			"Students pin a claim to the exact sensor log that supports it, and reviewers replay the run. Disagreements become annotated branches instead of hallway arguments.",
	},
	{
		id: "p05",
		trackId: "civic-campus",
		extraTrackId: "dev-tools",
		title: "Bus Bench Bulletin",
		tagline: "The shelter signs nobody reads, finally useful.",
		team: "Route 12 Regulars",
		table: "B1",
		x: 560,
		y: 150,
		coi: ["civic-lab"],
		tech: ["React", "SMS"],
		members: ["Grace Liu", "Omar Haddad"],
		strength: 0.85,
		desc:
			"Riders text a stop code and get the next three buses in plain language, plus a one-tap 'this stop is dark' report. Works on a flip phone by design.",
	},
	{
		id: "p06",
		trackId: "civic-campus",
		title: "Library Seat Radar",
		tagline: "See a free seat before you carry your laptop there.",
		team: "Quiet Floor",
		table: "B2",
		x: 660,
		y: 150,
		coi: ["pine-hall"],
		tech: ["Computer Vision", "Edge"],
		members: ["Nora Schmidt", "Dev Patel"],
		strength: 0.2,
		desc:
			"A privacy-first seat counter that reports only counts per zone, never faces. The map shifts color as floors fill during finals week.",
	},
	{
		id: "p07",
		trackId: "civic-campus",
		title: "Pantry Ledger",
		tagline: "Dignified stock counts for the campus food pantry.",
		team: "Sunday Crew",
		table: "B3",
		x: 760,
		y: 150,
		coi: ["civic-lab"],
		tech: ["Go", "QR Codes"],
		members: ["Fatima Ali", "Tom Becker"],
		strength: 0.55,
		desc:
			"Volunteers scan donations in and out with a single shared ledger; no names are ever attached to pickups. Counts sync when the basement Wi-Fi decides to cooperate.",
	},
	{
		id: "p08",
		trackId: "civic-campus",
		extraTrackId: "creative-tech",
		title: "Night Market Atlas",
		tagline: "Map the food trucks before the line moves.",
		team: "Lantern Row",
		table: "B4",
		x: 860,
		y: 150,
		coi: ["audio-guild"],
		tech: ["Mapbox", "WebRTC"],
		members: ["Hana Kim", "Marco Silva"],
		strength: 0.3,
		desc:
			"Truck vendors drop a pin and a menu photo; students see live wait estimates from a rolling headcount. Saturday's route becomes next week's plan.",
	},
	{
		id: "p09",
		trackId: "dev-tools",
		title: "Diff Theater",
		tagline: "Code review as a narrated replay.",
		team: "Merge Conflict Club",
		table: "C1",
		x: 90,
		y: 350,
		coi: ["cs-society"],
		tech: ["TypeScript", "Monaco"],
		members: ["Iris Wang", "Felix Roth"],
		strength: 0.95,
		desc:
			"Pull requests play back like game replays — reviewers scrub the exact keystrokes that produced a hunk. Junior devs finally learn why the senior winced.",
	},
	{
		id: "p10",
		trackId: "dev-tools",
		title: "Flake Hunter",
		tagline: "Name the flaky test before it names your weekend.",
		team: "Green Build Society",
		table: "C2",
		x: 190,
		y: 350,
		coi: ["cs-society"],
		tech: ["Python", "CI Hooks"],
		members: ["Ruth Adler", "Victor Mensah"],
		strength: 0.5,
		desc:
			"Flake Hunter correlates test failures with timing, order, and shared fixtures, then posts a one-line verdict. It quarantines with evidence, not vibes.",
	},
	{
		id: "p11",
		trackId: "dev-tools",
		title: "Changelog Choir",
		tagline: "Release notes that sing in plain English.",
		team: "Version Bump",
		table: "C3",
		x: 290,
		y: 350,
		coi: ["northstar-robotics"],
		tech: ["Node", "LLM"],
		members: ["Sofia Marino", "Ben Kaur"],
		strength: 0.15,
		desc:
			"Changelog Choir reads the diff and writes release notes in three registers: exec summary, dev notes, and haiku. Ships as a tiny CLI in 40 MB of resolve.",
	},
	{
		id: "p12",
		trackId: "dev-tools",
		title: "Localhost Lost & Found",
		tagline: "Claim the port, spare the roommate's dev server.",
		team: "Port 3001",
		table: "C4",
		x: 390,
		y: 350,
		coi: ["pine-hall"],
		tech: ["Rust", "CLI"],
		members: ["Elena Petrova", "Chris Dubois"],
		strength: 0.65,
		desc:
			"A polite registry for local dev ports on shared machines: who owns 5173, how long, and what happens when the demo dies. Expiry is enforced with a paper-trail log.",
	},
	{
		id: "p13",
		trackId: "creative-tech",
		title: "Pocket Orchestra Pit",
		tagline: "Conduct the dorm hallway, politely.",
		team: "String Section",
		table: "D1",
		x: 560,
		y: 350,
		coi: ["audio-guild"],
		tech: ["Web Audio", "MIDI"],
		members: ["June Park", "Silas Greene"],
		strength: 0.75,
		desc:
			"Point your phone at a hallway and conduct a synthesized string section that follows your hand. Volume-aware ducking keeps the 2 a.m. etiquette intact.",
	},
	{
		id: "p14",
		trackId: "creative-tech",
		title: "Zine Press Arcade",
		tagline: "Print a zine, play the cabinet it came with.",
		team: "Half Fold",
		table: "D2",
		x: 660,
		y: 350,
		coi: ["civic-lab"],
		tech: ["Canvas", "WebGL"],
		members: ["Mina Osei", "Ravi Anand"],
		strength: 0.25,
		desc:
			"Each page of the zine is a tiny game level; finishing a page unlocks its print layout. The cabinet runs on a salvaged laptop with questionable ventilation.",
	},
	{
		id: "p15",
		trackId: "creative-tech",
		extraTrackId: "civic-campus",
		title: "Wayfinding Quilt",
		tagline: "A fabric campus map stitched from lost-and-found.",
		team: "Third Floor Stitchers",
		table: "D3",
		x: 760,
		y: 350,
		coi: ["pine-hall"],
		tech: ["Sensors", "Textiles"],
		members: ["Agnes Varga", "Paul Mensah"],
		strength: 0.45,
		desc:
			"A soft wall map lights squares as visitors tap their route; lost items appear as little embroidered pins. Freshmen stop asking where the registrar lives.",
	},
	{
		id: "p16",
		trackId: "creative-tech",
		title: "Echo Chamber Karaoke",
		tagline: "Your shower voice, harmonized by physics.",
		team: "Encore Ensemble",
		table: "D4",
		x: 860,
		y: 350,
		coi: ["audio-guild"],
		tech: ["DSP", "WASM"],
		members: ["Tara Singh", "Hugo Almeida"],
		strength: -0.1,
		desc:
			"Echo Chamber models bathroom reverb in real time and adds a harmony a third above whatever brave note you attempted. Crowd favorite at the demo mic check.",
	},
];

const UNDERJUDGED = new Set(["p06", "p16"]);

const JUDGES: SeedJudge[] = [
	{
		id: "j-maya",
		eventId: NORTHSTAR_SLUG,
		name: "Maya Okonkwo",
		email: "maya.okonkwo@northstar-demo.example",
		trackIds: ["ai-agents", "dev-tools"],
		coiTags: ["cs-society"],
		excludedProjectIds: [],
		checkedIn: true,
		maxPairs: 60,
	},
	{
		id: "j-tomas",
		eventId: NORTHSTAR_SLUG,
		name: "Tomás Rivera",
		email: "tomas.rivera@northstar-demo.example",
		trackIds: ["civic-campus"],
		coiTags: ["civic-lab"],
		excludedProjectIds: [],
		checkedIn: true,
		maxPairs: 60,
	},
	{
		id: "j-priya",
		eventId: NORTHSTAR_SLUG,
		name: "Priya Raman",
		email: "priya.raman@northstar-demo.example",
		trackIds: ["creative-tech", "ai-agents"],
		coiTags: ["audio-guild"],
		excludedProjectIds: [],
		checkedIn: true,
		maxPairs: 60,
	},
	{
		id: "j-eli",
		eventId: NORTHSTAR_SLUG,
		name: "Eli Whitaker",
		email: "eli.whitaker@northstar-demo.example",
		trackIds: ["dev-tools"],
		coiTags: ["northstar-robotics"],
		excludedProjectIds: [],
		checkedIn: true,
		maxPairs: 60,
	},
	{
		id: "j-sanne",
		eventId: NORTHSTAR_SLUG,
		name: "Sanne Verhoeven",
		email: "sanne.verhoeven@northstar-demo.example",
		trackIds: ["civic-campus", "creative-tech"],
		coiTags: ["pine-hall"],
		excludedProjectIds: [],
		checkedIn: true,
		maxPairs: 60,
	},
	{
		id: "j-devon",
		eventId: NORTHSTAR_SLUG,
		name: "Devon Park",
		email: "devon.park@northstar-demo.example",
		trackIds: ["ai-agents"],
		coiTags: [],
		excludedProjectIds: [],
		checkedIn: false,
		maxPairs: 60,
	},
];

function buildProjects(): SeedProject[] {
	return PROJECT_ROWS.map((r) => ({
		id: r.id,
		eventId: NORTHSTAR_SLUG,
		trackId: r.trackId,
		trackIds: r.extraTrackId ? [r.trackId, r.extraTrackId] : [r.trackId],
		title: r.title,
		tagline: r.tagline,
		description: r.desc,
		url: `https://northstar-demo.example/projects/${r.id}`,
		imageUrl: `https://northstar-demo.example/projects/${r.id}/poster.png`,
		teamName: r.team,
		teamMembers: r.members,
		techTags: r.tech,
		tableCode: r.table,
		mapX: r.x,
		mapY: r.y,
		coiTags: r.coi,
		status: "active",
		createdAt: at(-1440),
	}));
}

const STRENGTH: Record<string, number> = Object.fromEntries(
	PROJECT_ROWS.map((r) => [r.id, r.strength]),
);

function buildComparisons(projects: SeedProject[]): ComparisonRecord[] {
	const rng = createPrng(20261114);
	const out: ComparisonRecord[] = [];
	let seq = 0;
	const push = (c: Omit<ComparisonRecord, "id" | "eventId">) => {
		out.push({ id: `cmp-${String(seq++).padStart(3, "0")}`, eventId: NORTHSTAR_SLUG, ...c });
	};

	// Intentional 3-cycle for judge j-maya: p01 > p04 > p09 > p01 (directions set below).
	const cycleEdges: Array<[string, string]> = [
		["p01", "p04"],
		["p04", "p09"],
		["p09", "p01"],
	];

	// Main decisive votes: ~128 over a 2-hour window, latency 15s–70s, latent-strength-driven
	// with Gaussian noise. Underexposed projects get a much lower sampling weight.
	const times: number[] = [];
	for (let i = 0; i < 128; i++) times.push(i);
	for (const t of times) {
		const minute = 18 + Math.floor(t * 0.9);
		const second = Math.floor(rng.next() * 55);
		const judge = JUDGES[Math.floor(rng.next() * 5)] as SeedJudge; // first five (checked-in)
		const pool = projects.filter((p) => {
			if (UNDERJUDGED.has(p.id) && rng.next() < 0.8) return false;
			if (judge.coiTags.some((tag) => (p.coiTags ?? []).includes(tag))) return false;
			return true;
		});
		if (pool.length < 2) continue;
		const a = pool[Math.floor(rng.next() * pool.length)] as SeedProject;
		let b = pool[Math.floor(rng.next() * pool.length)] as SeedProject;
		if (b.id === a.id) b = pool[(pool.indexOf(b) + 1) % pool.length] as SeedProject;
		const sa = (STRENGTH[a.id] ?? 0) + rng.nextGaussian() * 0.35;
		const sb = (STRENGTH[b.id] ?? 0) + rng.nextGaussian() * 0.35;
		const pA = pairwiseWinProbability(sa, sb);
		const roll = rng.next();
		const decision = roll < 0.06 ? "tie" : roll < pA ? "win_a" : "win_b";
		push({
			judgeId: judge.id,
			projectAId: a.id,
			projectBId: b.id,
			decision,
			trackId: a.trackId,
			durationMs: Math.round(15_000 + rng.next() * 55_000),
			supersededBy: null,
			createdAt: at(minute, second),
		});
	}

	// Cycle votes (j-maya) — appended last with late timestamps; directions create A>B>C>A.
	for (const [w, l] of cycleEdges) {
		push({
			judgeId: "j-maya",
			projectAId: w,
			projectBId: l,
			decision: "win_a",
			trackId: "ai-agents",
			durationMs: 42_000,
			supersededBy: null,
			createdAt: at(118, 5),
		});
	}

	// Extra decisive votes to lock the leader p01 vs the field (feeds "locked" separation):
	// p01 beats the three other AI-track projects repeatedly — enough evidence that
	// P(p01 > rank2) clears the 0.85 threshold under the full covariance.
	for (const opp of ["p02", "p03", "p04"]) {
		for (let i = 0; i < 10; i++) {
			push({
				judgeId: i % 2 === 0 ? "j-eli" : "j-devon",
				projectAId: "p01",
				projectBId: opp,
				decision: "win_a",
				trackId: "ai-agents",
				durationMs: 38_000,
				supersededBy: null,
				createdAt: at(105 + i, i * 7),
			});
		}
	}
	// Close #2/#3 race: p09 and p05 trade wins at near-even odds.
	const closePairs: Array<[string, string, string]> = [
		["p09", "p05", "win_a"],
		["p09", "p05", "win_b"],
		["p09", "p05", "win_a"],
		["p09", "p05", "win_b"],
		["p09", "p05", "tie"],
		["p09", "p05", "win_a"],
		["p05", "p09", "win_a"],
		["p05", "p09", "win_b"],
	];
	for (const [a, b, d] of closePairs) {
		push({
			judgeId: "j-tomas",
			projectAId: a,
			projectBId: b,
			decision: d as ComparisonRecord["decision"],
			trackId: "dev-tools",
			durationMs: 51_000,
			supersededBy: null,
			createdAt: at(112, 20),
		});
	}

	// Skips + COI flags (must NOT consume fatigue quota — Phase 2 audit semantics).
	push({
		judgeId: "j-priya",
		projectAId: "p13",
		projectBId: "p16",
		decision: "skip",
		durationMs: 4200,
		supersededBy: null,
		createdAt: at(60, 10),
	});
	push({
		judgeId: "j-sanne",
		projectAId: "p06",
		projectBId: "p15",
		decision: "skip",
		durationMs: 3100,
		supersededBy: null,
		createdAt: at(74, 10),
	});
	push({
		judgeId: "j-eli",
		projectAId: "p04",
		projectBId: "p11",
		decision: "coi",
		durationMs: 2600,
		supersededBy: null,
		createdAt: at(88, 10),
	});
	push({
		judgeId: "j-maya",
		projectAId: "p02",
		projectBId: "p10",
		decision: "coi",
		durationMs: 2900,
		supersededBy: null,
		createdAt: at(95, 10),
	});
	push({
		judgeId: "j-tomas",
		projectAId: "p07",
		projectBId: "p05",
		decision: "skip",
		durationMs: 5400,
		supersededBy: null,
		createdAt: at(99, 10),
	});

	// Fast votes concentrated on j-devon (5 < 10s) + 2 scattered.
	for (let i = 0; i < 5; i++) {
		const a = ["p09", "p10", "p12", "p04", "p11"][i] as string;
		const b = ["p02", "p03", "p01", "p06", "p15"][i] as string;
		push({
			judgeId: "j-devon",
			projectAId: a,
			projectBId: b,
			decision: i % 3 === 0 ? "tie" : "win_a",
			durationMs: 1800 + i * 1100,
			supersededBy: null,
			createdAt: at(50 + i * 9, i * 13),
		});
	}
	push({
		judgeId: "j-maya",
		projectAId: "p13",
		projectBId: "p14",
		decision: "win_a",
		durationMs: 7600,
		supersededBy: null,
		createdAt: at(66, 3),
	});
	push({
		judgeId: "j-sanne",
		projectAId: "p08",
		projectBId: "p15",
		decision: "win_b",
		durationMs: 8300,
		supersededBy: null,
		createdAt: at(71, 3),
	});

	// Undone votes: original + superseding replacement (append-only history).
	const undo1 = out.length;
	push({
		judgeId: "j-priya",
		projectAId: "p13",
		projectBId: "p03",
		decision: "win_a",
		durationMs: 47_000,
		supersededBy: null,
		createdAt: at(80, 15),
	});
	push({
		judgeId: "j-priya",
		projectAId: "p13",
		projectBId: "p03",
		decision: "win_b",
		durationMs: 29_000,
		supersededBy: null,
		createdAt: at(81, 15),
	});
	(out[undo1] as ComparisonRecord).supersededBy = out[undo1 + 1]?.id ?? null;
	const undo2 = out.length;
	push({
		judgeId: "j-eli",
		projectAId: "p10",
		projectBId: "p09",
		decision: "win_b",
		durationMs: 44_000,
		supersededBy: null,
		createdAt: at(90, 15),
	});
	push({
		judgeId: "j-eli",
		projectAId: "p10",
		projectBId: "p09",
		decision: "win_a",
		durationMs: 36_000,
		supersededBy: null,
		createdAt: at(91, 15),
	});
	(out[undo2] as ComparisonRecord).supersededBy = out[undo2 + 1]?.id ?? null;

	out.sort((x, y) => (x.createdAt ?? "").localeCompare(y.createdAt ?? ""));
	return out;
}

function fingerprint(seed: number, n: number): string {
	let h = seed >>> 0;
	for (let i = 0; i < 24; i++) h = (Math.imul(h ^ (h >>> 7), 2654435761) + n) >>> 0;
	return `fp-${h.toString(16).padStart(8, "0")}`;
}

export function createNorthstar2026Seed(): NorthstarSeed {
	const projects = buildProjects();
	const comparisons = buildComparisons(projects);
	const rng = createPrng(777);

	// ~36 ballots: 12 voters × 3 picks from strength-weighted pool.
	const ballots = [];
	for (let v = 0; v < 12; v++) {
		const picks = new Set<string>();
		while (picks.size < 3) {
			const weighted = projects
				.map((p) => ({ id: p.id, w: Math.max(0.05, 1 + (STRENGTH[p.id] ?? 0)) }))
				.reduce((acc, cur) => acc + cur.w, 0);
			let r = rng.next() * weighted;
			for (const p of projects) {
				r -= Math.max(0.05, 1 + (STRENGTH[p.id] ?? 0));
				if (r <= 0) {
					picks.add(p.id);
					break;
				}
			}
		}
		ballots.push({
			id: `bal-${String(v).padStart(2, "0")}`,
			eventSlug: NORTHSTAR_SLUG,
			voterFingerprint: fingerprint(2026, v),
			projectIds: [...picks],
			createdAt: at(20 + v * 6, 11),
		});
	}

	const event: EventDetail = {
		slug: NORTHSTAR_SLUG,
		name: "Northstar Hack 2026",
		description:
			"48-hour student hackathon at Northstar Polytechnic. Demo day judging is live; audience picks close at the awards ceremony.",
		phase: "judging",
		scoringMode: "hybrid",
		isDemo: true,
		version: NORTHSTAR_SEED_VERSION,
		projectCount: projects.length,
		judgeCount: JUDGES.length,
		comparisonCount: comparisons.length,
		resultsPublic: false,
		audienceEnabled: true,
		audienceMaxPicks: 3,
		tracks: TRACKS.map((t) => ({ ...t, eventId: NORTHSTAR_SLUG })),
		floorLayout: FLOOR_LAYOUT,
	};

	const auditLogs = [
		{
			id: "a01",
			action: "event.created",
			actorId: "organizer-seed",
			actorRole: "organizer" as const,
			createdAt: at(-10080),
			detail: "Northstar Hack 2026 created",
		},
		{
			id: "a02",
			action: "event.phase_changed",
			actorId: "organizer-seed",
			actorRole: "organizer" as const,
			createdAt: at(-4320),
			detail: "registration -> submissions",
		},
		{
			id: "a03",
			action: "project.created",
			actorId: "team-p01",
			actorRole: "team" as const,
			targetId: "p01",
			createdAt: at(-4200),
		},
		{
			id: "a04",
			action: "event.phase_changed",
			actorId: "organizer-seed",
			actorRole: "organizer" as const,
			createdAt: at(-1440),
			detail: "submissions -> judging",
		},
		{
			id: "a05",
			action: "judge.checked_in",
			actorId: "j-maya",
			actorRole: "judge" as const,
			targetId: "j-maya",
			createdAt: at(-60),
		},
		{
			id: "a06",
			action: "judge.checked_in",
			actorId: "j-tomas",
			actorRole: "judge" as const,
			targetId: "j-tomas",
			createdAt: at(-55),
		},
		{
			id: "a07",
			action: "judge.checked_in",
			actorId: "j-priya",
			actorRole: "judge" as const,
			targetId: "j-priya",
			createdAt: at(-50),
		},
		{
			id: "a08",
			action: "judge.checked_in",
			actorId: "j-eli",
			actorRole: "judge" as const,
			targetId: "j-eli",
			createdAt: at(-48),
		},
		{
			id: "a09",
			action: "judge.checked_in",
			actorId: "j-sanne",
			actorRole: "judge" as const,
			targetId: "j-sanne",
			createdAt: at(-44),
		},
		{
			id: "a10",
			action: "audience.ballot_cast",
			actorId: "audience",
			actorRole: "public" as const,
			createdAt: at(30),
		},
	].map((a) => ({ eventSlug: NORTHSTAR_SLUG, ...a }));

	const seed: NorthstarSeed = {
		event,
		projects,
		judges: JUDGES.map((j) => ({
			...j,
			coiTags: [...j.coiTags],
			excludedProjectIds: [...j.excludedProjectIds],
			trackIds: [...j.trackIds],
		})),
		comparisons,
		ballots,
		auditLogs,
		invites: [],
		rubricScores: [],
		version: NORTHSTAR_SEED_VERSION,
		isDemo: true,
	};
	// Fresh deep clone guarantee: structured rebuild via JSON round-trip (pure data).
	return JSON.parse(JSON.stringify(seed)) as NorthstarSeed;
}

export function northstarComputedStats(seed: NorthstarSeed) {
	const ratings = computeBradleyTerryRatings({
		projects: seed.projects,
		comparisons: seed.comparisons,
	});
	return {
		locked: ratings.entries.filter((e) => e.separationStatus === "locked").length,
		close: ratings.entries.filter((e) => e.separationStatus === "close").length,
		unranked: ratings.entries.filter((e) => e.separationStatus === "unranked").length,
		totalComparisons: seed.comparisons.length,
		activeComparisons: ratings.totalEffectiveComparisons,
		minExposure: ratings.minExposure,
		maxExposure: ratings.maxExposure,
	};
}
