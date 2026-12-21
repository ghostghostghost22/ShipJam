/**
 * Pure form model for the Team Submission Portal: state shape, tag parsing,
 * validation against the same bounds as `POST/PATCH /api/events/:slug/projects`,
 * dirty tracking and payload builders. Zero React / DOM imports.
 */
import type { ProjectInput, ProjectPatch } from "../../core/api";
import { normalizeCoiTags, safeHttpUrlSchema, safeImageUrlSchema } from "../../core/schemas";
import type { ProjectRecord } from "../../core/types";

export const PROJECT_LIMITS = {
	title: 200,
	tagline: 200,
	description: 5000,
	teamName: 120,
	members: 50,
	memberLen: 120,
	techTags: 50,
	techTagLen: 40,
	coiTags: 50,
	coiTagLen: 64,
	imageBytes: 5 * 1024 * 1024,
	tracks: 8,
} as const;

const COI_TAG_RE = /^[a-z0-9][a-z0-9 _.-]*$/;

export interface ProjectFormState {
	title: string;
	tagline: string;
	description: string;
	url: string;
	imageUrl: string;
	teamName: string;
	teamMembers: string;
	trackIds: string[];
	techTags: string;
	coiTags: string;
}

export type ProjectField = keyof ProjectFormState;
export type ProjectFieldErrors = Partial<Record<ProjectField, string>>;

export interface TrackOption {
	id: string;
	name?: string;
}

export function emptyProjectForm(trackId?: string): ProjectFormState {
	return {
		title: "",
		tagline: "",
		description: "",
		url: "",
		imageUrl: "",
		teamName: "",
		teamMembers: "",
		trackIds: trackId ? [trackId] : [],
		techTags: "",
		coiTags: "",
	};
}

export function projectToForm(project: ProjectRecord | null | undefined): ProjectFormState {
	if (!project) return emptyProjectForm();
	const members = project.teamMembers ?? [];
	const tags = project.techTags ?? [];
	const coi = project.coiTags ?? [];
	const trackIds =
		project.trackIds && project.trackIds.length > 0
			? [...project.trackIds]
			: project.trackId
				? [project.trackId]
				: [];
	return {
		title: project.title ?? "",
		tagline: project.tagline ?? "",
		description: project.description ?? "",
		url: project.url ?? "",
		imageUrl: project.imageUrl ?? "",
		teamName: project.teamName ?? "",
		teamMembers: members.join(", "),
		trackIds,
		techTags: tags.join(", "),
		coiTags: coi.join(", "),
	};
}

/**
 * Splits a free-form tag input on commas, semicolons and newlines, trims each
 * entry, drops blanks and de-duplicates case-insensitively (first spelling wins).
 */
export function parseTagList(input: string): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	for (const raw of input.split(/[,;\n\r]+/)) {
		const item = raw.trim().replace(/\s+/g, " ");
		if (!item) continue;
		const key = item.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		out.push(item);
	}
	return out;
}

function isHttpUrl(value: string): boolean {
	return safeHttpUrlSchema.safeParse(value).success;
}

function isSafeImageUrl(value: string): boolean {
	return safeImageUrlSchema.safeParse(value).success;
}

export interface ProjectValidation {
	errors: ProjectFieldErrors;
	input?: ProjectInput;
}

/** Validates the form against Worker + DemoAdapter bounds. */
export function validateProjectForm(
	state: ProjectFormState,
	tracks: readonly TrackOption[],
): ProjectValidation {
	const errors: ProjectFieldErrors = {};

	const title = state.title.trim();
	if (!title) errors.title = "Project title is required.";
	else if (title.length > PROJECT_LIMITS.title)
		errors.title = `Title must be ${PROJECT_LIMITS.title} characters or fewer.`;

	if (state.tagline.length > PROJECT_LIMITS.tagline)
		errors.tagline = `Tagline must be ${PROJECT_LIMITS.tagline} characters or fewer.`;
	if (state.description.length > PROJECT_LIMITS.description)
		errors.description = `Description must be ${PROJECT_LIMITS.description.toLocaleString("en-US")} characters or fewer.`;

	const url = state.url.trim();
	if (url && !isHttpUrl(url)) errors.url = "Enter a valid http(s) URL, e.g. https://demo.example.";
	const imageUrl = state.imageUrl.trim();
	if (imageUrl && !isSafeImageUrl(imageUrl))
		errors.imageUrl = "Enter a valid http(s) image URL or upload an image (PNG/JPG/WebP, max 5 MB).";

	if (state.teamName.length > PROJECT_LIMITS.teamName)
		errors.teamName = `Team name must be ${PROJECT_LIMITS.teamName} characters or fewer.`;

	const members = parseTagList(state.teamMembers);
	if (members.length > PROJECT_LIMITS.members)
		errors.teamMembers = `List at most ${PROJECT_LIMITS.members} team members.`;
	else if (members.some((m) => m.length > PROJECT_LIMITS.memberLen))
		errors.teamMembers = `Each team member must be ${PROJECT_LIMITS.memberLen} characters or fewer.`;

	const known = new Set(tracks.map((t) => t.id));
	const trackIds = state.trackIds.filter((id) => known.has(id));
	if (trackIds.length === 0) errors.trackIds = "Pick at least one track.";
	else if (trackIds.length > PROJECT_LIMITS.tracks)
		errors.trackIds = `Pick at most ${PROJECT_LIMITS.tracks} tracks.`;

	const techTags = parseTagList(state.techTags);
	if (techTags.length > PROJECT_LIMITS.techTags)
		errors.techTags = `Add at most ${PROJECT_LIMITS.techTags} tech tags.`;
	else if (techTags.some((t) => t.length > PROJECT_LIMITS.techTagLen))
		errors.techTags = `Each tech tag must be ${PROJECT_LIMITS.techTagLen} characters or fewer.`;

	const rawCoi = parseTagList(state.coiTags);
	const coiTags = normalizeCoiTags(rawCoi);
	if (coiTags.length > PROJECT_LIMITS.coiTags)
		errors.coiTags = `Add at most ${PROJECT_LIMITS.coiTags} conflict tags.`;
	else if (
		rawCoi.some(
			(t) =>
				t.length > PROJECT_LIMITS.coiTagLen || t.includes(",") || !COI_TAG_RE.test(t.toLowerCase()),
		)
	) {
		errors.coiTags =
			"Conflict tags may only use letters, digits, spaces and _ . - (64 characters max).";
	}

	if (Object.keys(errors).length > 0) return { errors };

	const input: ProjectInput = {
		title,
		tagline: state.tagline.trim(),
		description: state.description.trim(),
		url,
		imageUrl,
		teamName: state.teamName.trim(),
		teamMembers: members,
		trackIds,
		trackId: trackIds[0],
		techTags,
		coiTags,
	};
	return { errors, input };
}

/** Payload for `POST /projects` — empty optional fields are omitted, not sent as "". */
export function buildProjectCreateInput(state: ProjectFormState): ProjectInput {
	const input: ProjectInput = {
		title: state.title.trim(),
		trackIds: [...state.trackIds],
		trackId: state.trackIds[0],
		teamMembers: parseTagList(state.teamMembers),
		techTags: parseTagList(state.techTags),
		coiTags: normalizeCoiTags(parseTagList(state.coiTags)),
	};
	const tagline = state.tagline.trim();
	const description = state.description.trim();
	const url = state.url.trim();
	const imageUrl = state.imageUrl.trim();
	const teamName = state.teamName.trim();
	if (tagline) input.tagline = tagline;
	if (description) input.description = description;
	if (url) input.url = url;
	if (imageUrl) input.imageUrl = imageUrl;
	if (teamName) input.teamName = teamName;
	return input;
}

/** Payload for `PATCH /projects/:id` — empty strings clear optional fields. */
export function buildProjectPatch(state: ProjectFormState): ProjectPatch {
	return {
		title: state.title.trim(),
		tagline: state.tagline.trim(),
		description: state.description.trim(),
		url: state.url.trim(),
		imageUrl: state.imageUrl.trim(),
		teamName: state.teamName.trim(),
		teamMembers: parseTagList(state.teamMembers),
		trackIds: [...state.trackIds],
		trackId: state.trackIds[0],
		techTags: parseTagList(state.techTags),
		coiTags: normalizeCoiTags(parseTagList(state.coiTags)),
	};
}

function sameTrackSet(a: readonly string[], b: readonly string[]): boolean {
	const sa = new Set(a);
	const sb = new Set(b);
	if (sa.size !== sb.size) return false;
	for (const id of sa) if (!sb.has(id)) return false;
	return true;
}

/** True when any field differs from the baseline snapshot (drives the Save indicator). */
export function isProjectFormDirty(current: ProjectFormState, baseline: ProjectFormState): boolean {
	const keys: ProjectField[] = [
		"title",
		"tagline",
		"description",
		"url",
		"imageUrl",
		"teamName",
		"teamMembers",
		"techTags",
		"coiTags",
	];
	for (const k of keys) {
		if (current[k] !== baseline[k]) return true;
	}
	return !sameTrackSet(current.trackIds, baseline.trackIds);
}

/** Toggles a track id in the selection, preserving event track order via `order`. */
export function toggleTrackId(
	current: readonly string[],
	id: string,
	order: readonly string[],
): string[] {
	const set = new Set(current);
	if (set.has(id)) set.delete(id);
	else set.add(id);
	return order.filter((t) => set.has(t));
}
