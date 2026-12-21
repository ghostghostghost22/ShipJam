import { z } from "zod";

// URL is a runtime global in Workers/Node/browsers but is not in the ESNext-only
// core lib. Access it structurally via globalThis to keep core free of DOM/Node types.
type UrlCtor = new (value: string) => { protocol: string };
const UrlCtor: UrlCtor = (globalThis as unknown as { URL: UrlCtor }).URL;

export const safeHttpUrlSchema = z
	.string()
	.max(2048)
	.refine((v) => {
		try {
			const u = new UrlCtor(v);
			return u.protocol === "http:" || u.protocol === "https:";
		} catch {
			return false;
		}
	}, "URL must be a valid http(s) URL");

const UPLOADED_IMAGE_PATH_RE =
	/^\/api\/uploads\/events\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.(png|jpg|webp)$/;

/**
 * Safe cover-image reference: an http(s) URL or a Worker-served R2 upload path
 * (`/api/uploads/events/<event>/<project>/<id>.<png|jpg|webp>`). Relative paths
 * are limited to that exact shape, so `javascript:`, `data:`, `//host/...` and
 * every other scheme or path stay rejected.
 */
export const safeImageUrlSchema = z
	.string()
	.max(2048)
	.refine(
		(v) => UPLOADED_IMAGE_PATH_RE.test(v) || safeHttpUrlSchema.safeParse(v).success,
		"Image URL must be an http(s) URL or an uploaded image path",
	);

export const eventSlugSchema = z
	.string()
	.regex(/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/, "Invalid event slug");

export const coiTagSchema = z
	.string()
	.transform((s) => s.trim().toLowerCase())
	.pipe(
		z
			.string()
			.min(1)
			.max(64)
			.regex(/^[a-z0-9][a-z0-9 _.-]*$/, "Invalid COI tag"),
	);

export function normalizeCoiTags(tags: readonly string[] | undefined | null): string[] {
	if (!tags) return [];
	const seen = new Set<string>();
	const out: string[] = [];
	for (const raw of tags) {
		const tag = raw.trim().toLowerCase();
		if (!tag || tag.length > 64 || seen.has(tag)) continue;
		seen.add(tag);
		out.push(tag);
		if (out.length >= 50) break;
	}
	return out;
}

const idSchema = z.string().min(1).max(128);
const boundedString = (max: number) => z.string().max(max);

export const trackInputSchema = z.object({
	id: idSchema.optional(),
	eventId: idSchema,
	name: boundedString(120).min(1),
	description: boundedString(2000).optional(),
});

export const projectInputSchema = z.object({
	id: idSchema.optional(),
	eventId: idSchema,
	trackId: idSchema.optional(),
	title: boundedString(200).min(1),
	description: boundedString(5000).optional(),
	url: safeHttpUrlSchema.optional(),
	imageUrl: safeImageUrlSchema.optional(),
	teamName: boundedString(120).optional(),
	coiTags: z
		.array(coiTagSchema)
		.max(50)
		.optional()
		.transform((v) => (v ? normalizeCoiTags(v) : undefined)),
});

export const judgeInputSchema = z.object({
	id: idSchema.optional(),
	eventId: idSchema,
	name: boundedString(120).min(1),
	coiTags: z
		.array(coiTagSchema)
		.max(50)
		.optional()
		.transform((v) => (v ? normalizeCoiTags(v) : undefined)),
	excludedProjectIds: z.array(idSchema).max(500).optional(),
	maxPairs: z.number().int().min(0).max(10000).optional(),
});

export const comparisonInputSchema = z
	.object({
		id: idSchema.optional(),
		eventId: idSchema,
		judgeId: idSchema,
		projectAId: idSchema,
		projectBId: idSchema,
		decision: z.enum(["win_a", "win_b", "tie", "skip", "coi"]),
		trackId: idSchema.optional(),
		durationMs: z
			.number()
			.finite()
			.min(0)
			.max(24 * 60 * 60 * 1000)
			.nullable()
			.optional(),
	})
	.refine((v) => v.projectAId !== v.projectBId, {
		message: "projectAId must differ from projectBId",
		path: ["projectBId"],
	});

export const eventCreateInputSchema = z.object({
	id: idSchema.optional(),
	slug: eventSlugSchema,
	name: boundedString(200).min(1),
	description: boundedString(5000).optional(),
	phase: z.enum(["registration", "submissions", "judging", "deliberation", "published"]).optional(),
	scoringMode: z.enum(["pairwise", "hybrid"]).optional(),
});

export const simulationConfigSchema = z.object({
	seed: z.number().int().finite(),
	numProjects: z.number().int().min(2).max(60),
	numJudges: z.number().int().min(1).max(100),
	trials: z.number().int().min(1).max(50),
	pairsPerJudge: z.number().int().min(1).max(60),
	noiseStdDev: z.number().finite().min(0).max(10).optional(),
	judgeBiasStdDev: z.number().finite().min(0).max(10).optional(),
	randomVoteRate: z.number().finite().min(0).max(1).optional(),
	coiDensity: z.number().finite().min(0).max(1).optional(),
});
