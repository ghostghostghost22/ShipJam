/**
 * Pure form model for CreateEventModal: state shape, slugify, and validation
 * against the same bounds as `POST /api/events` (eventCreateInputSchema).
 */
import type { CreateEventInput } from "../../core/api";
import { eventSlugSchema } from "../../core/schemas";

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const SLUG_HELP =
	"3–50 lowercase letters, digits or hyphens; must start and end with a letter or digit.";
export const MIN_TRACKS = 1;
export const MAX_TRACKS = 12;

export const STARTER_TRACKS: ReadonlyArray<{ name: string; color: string }> = [
	{ name: "AI & Agents", color: "#D94826" },
	{ name: "Civic & Campus", color: "#1D5A8A" },
	{ name: "Dev Tools", color: "#16794C" },
	{ name: "Creative Tech", color: "#A66308" },
];

export function slugifyTitle(input: string): string {
	return input
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 50)
		.replace(/-+$/g, "");
}

export interface TrackDraft {
	key: number;
	name: string;
	color: string;
	sponsor: string;
}

export interface FormState {
	title: string;
	slug: string;
	description: string;
	tracks: TrackDraft[];
	audienceEnabled: boolean;
	audienceMaxPicks: string;
	organizerEmail: string;
	organizerPassword: string;
}

export type FieldErrors = Partial<
	Record<"title" | "slug" | "description" | "tracks" | "maxPicks" | "organizer", string>
>;

export type ErrorKey = keyof FieldErrors;

export function initialFormState(): FormState {
	return {
		title: "",
		slug: "",
		description: "",
		tracks: STARTER_TRACKS.map((t, i) => ({ key: i + 1, name: t.name, color: t.color, sponsor: "" })),
		audienceEnabled: true,
		audienceMaxPicks: "3",
		organizerEmail: "",
		organizerPassword: "",
	};
}

/** Clamps the audience max-picks input to the valid 1–10 range (falls back to 3). */
export function normalizeMaxPicks(value: string): number {
	const n = Number(value);
	return Number.isInteger(n) && n >= 1 && n <= 10 ? n : 3;
}

function validateTracks(tracks: readonly TrackDraft[]): string | undefined {
	if (tracks.length < MIN_TRACKS) return "Add at least one track.";
	if (tracks.length > MAX_TRACKS) return "An event can have at most 12 tracks.";
	const seen = new Set<string>();
	for (const t of tracks) {
		const name = t.name.trim();
		if (!name) return "Every track needs a name.";
		if (name.length > 80) return "Track names must be 80 characters or fewer.";
		const lower = name.toLowerCase();
		if (seen.has(lower)) return `Duplicate track name: ${name}`;
		seen.add(lower);
		if (t.sponsor.trim().length > 80) return "Sponsor names must be 80 characters or fewer.";
	}
	return undefined;
}

function validateOrganizer(email: string, password: string): string | undefined {
	if (!email && !password) return undefined;
	if (!email || !password) return "Provide both an email and a password, or leave both blank.";
	if (!EMAIL_RE.test(email) || email.length > 254) return "Enter a valid organizer email address.";
	if (password.length < 10 || password.length > 200)
		return "Organizer password must be 10–200 characters.";
	return undefined;
}

export function validateEventForm(state: FormState): {
	errors: FieldErrors;
	input?: CreateEventInput;
} {
	const errors: FieldErrors = {};
	const title = state.title.trim();
	if (!title) errors.title = "Event title is required.";
	else if (title.length > 200) errors.title = "Title must be 200 characters or fewer.";

	const slug = state.slug.trim();
	if (!slug) errors.slug = "URL slug is required.";
	else if (!eventSlugSchema.safeParse(slug).success) errors.slug = `Invalid slug. ${SLUG_HELP}`;

	if (state.description.length > 5000)
		errors.description = "Description must be 5,000 characters or fewer.";

	const tracksError = validateTracks(state.tracks);
	if (tracksError) errors.tracks = tracksError;

	const maxPicks = Number(state.audienceMaxPicks);
	if (!Number.isInteger(maxPicks) || maxPicks < 1 || maxPicks > 10)
		errors.maxPicks = "Max picks must be a whole number from 1 to 10.";

	const email = state.organizerEmail.trim().toLowerCase();
	const password = state.organizerPassword;
	const organizerError = validateOrganizer(email, password);
	if (organizerError) errors.organizer = organizerError;

	if (Object.keys(errors).length > 0) return { errors };
	const input: CreateEventInput = {
		slug,
		name: title,
		audienceEnabled: state.audienceEnabled,
		audienceMaxPicks: normalizeMaxPicks(state.audienceMaxPicks),
		tracks: state.tracks.map((t) => ({
			name: t.name.trim(),
			color: t.color,
			sponsor: t.sponsor.trim() || undefined,
		})),
	};
	if (state.description.trim()) input.description = state.description.trim();
	if (email && password) {
		input.organizerEmail = email;
		input.organizerPassword = password;
	}
	return { errors, input };
}

/**
 * Live validation for fields the user has already engaged with; everything else
 * is revealed after the first submit attempt.
 */
export function visibleError(
	state: FormState,
	errors: FieldErrors,
	submitted: boolean,
	key: ErrorKey,
): string | undefined {
	if (key === "tracks") return errors.tracks;
	if (submitted) return errors[key];
	if (key === "title") return state.title ? errors.title : undefined;
	if (key === "slug") return state.slug ? errors.slug : undefined;
	if (key === "maxPicks") return state.audienceMaxPicks ? errors.maxPicks : undefined;
	return undefined;
}
