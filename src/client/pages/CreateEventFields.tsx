/**
 * CreateEventFields — the scrollable body of the Create Event form (banner,
 * identity fields, tracks builder, audience voting, optional organizer login).
 */
import { TriangleAlert } from "lucide-react";
import type { RefObject } from "react";
import { cx, FOCUS_RING, Input, Textarea } from "../components/Ui";
import type { ErrorKey, FieldErrors, FormState, TrackDraft } from "../lib/createEventForm";
import { normalizeMaxPicks, SLUG_HELP } from "../lib/createEventForm";
import { CreateEventTracks } from "./CreateEventTracks";

export function FieldError({ message }: { message?: string }) {
	if (!message) return null;
	return <p className="mt-1 text-xs text-alert">{message}</p>;
}

export interface CreateEventFieldsProps {
	mode: "d1" | "demo";
	form: FormState;
	errors: FieldErrors;
	show: (key: ErrorKey) => string | undefined;
	serverError: string | null;
	titleInputRef: RefObject<HTMLInputElement | null>;
	onTitleChange: (value: string) => void;
	onSlugChange: (value: string) => void;
	onDescriptionChange: (value: string) => void;
	onAudienceEnabledChange: (value: boolean) => void;
	onMaxPicksChange: (value: string) => void;
	onOrganizerEmailChange: (value: string) => void;
	onOrganizerPasswordChange: (value: string) => void;
	onTrackChange: (key: number, patch: Partial<TrackDraft>) => void;
	onAddTrack: () => void;
	onRemoveTrack: (key: number) => void;
}

export function CreateEventFields(props: CreateEventFieldsProps) {
	const { mode, form, errors, show, serverError, titleInputRef } = props;
	return (
		<div className="space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
			{serverError ? (
				<div
					role="alert"
					className="flex items-start gap-2 rounded-lg border border-alert/30 bg-alert-soft px-3 py-2 text-sm text-alert"
				>
					<TriangleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
					<span className="min-w-0 break-words">{serverError}</span>
				</div>
			) : null}

			<div>
				<label htmlFor="ce-title" className="mb-1 block text-xs font-medium text-muted">
					Event title
				</label>
				<Input
					id="ce-title"
					ref={titleInputRef}
					value={form.title}
					onChange={(e) => props.onTitleChange(e.target.value)}
					placeholder="e.g. Harbor Build Weekend 2027"
					maxLength={200}
					invalid={Boolean(show("title"))}
				/>
				<FieldError message={show("title")} />
			</div>

			<div>
				<label htmlFor="ce-slug" className="mb-1 block text-xs font-medium text-muted">
					URL slug
				</label>
				<Input
					id="ce-slug"
					value={form.slug}
					onChange={(e) => props.onSlugChange(e.target.value)}
					placeholder="harbor-build-weekend-2027"
					className="font-mono text-xs sm:text-sm"
					invalid={Boolean(show("slug"))}
				/>
				<p className="mt-1 text-xs text-faint">
					{show("slug") ? <span className="text-alert">{show("slug")} </span> : SLUG_HELP}
				</p>
			</div>

			<div>
				<label htmlFor="ce-desc" className="mb-1 block text-xs font-medium text-muted">
					Description <span className="text-faint">(optional)</span>
				</label>
				<Textarea
					id="ce-desc"
					rows={2}
					value={form.description}
					onChange={(e) => props.onDescriptionChange(e.target.value)}
					placeholder="One or two lines shown on the expo gallery hero."
					maxLength={5000}
					invalid={Boolean(show("description"))}
				/>
				<FieldError message={show("description")} />
			</div>

			<CreateEventTracks
				tracks={form.tracks}
				error={errors.tracks}
				onChange={props.onTrackChange}
				onAdd={props.onAddTrack}
				onRemove={props.onRemoveTrack}
			/>

			<div className="rounded-xl border border-line bg-surface p-3.5">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<label
						htmlFor="ce-audience"
						className="flex cursor-pointer items-center gap-2.5 text-sm text-ink"
					>
						<input
							id="ce-audience"
							type="checkbox"
							checked={form.audienceEnabled}
							onChange={(e) => props.onAudienceEnabledChange(e.target.checked)}
							className={cx("h-4 w-4 accent-[var(--accent)]", FOCUS_RING)}
						/>
						Audience voting
					</label>
					<div className="flex items-center gap-2">
						<label htmlFor="ce-maxpicks" className="text-xs text-muted">
							Max picks
						</label>
						<Input
							id="ce-maxpicks"
							type="number"
							inputMode="numeric"
							min={1}
							max={10}
							step={1}
							value={form.audienceMaxPicks}
							onChange={(e) => props.onMaxPicksChange(e.target.value)}
							disabled={!form.audienceEnabled}
							invalid={Boolean(show("maxPicks"))}
							className="w-20 text-center font-mono"
						/>
					</div>
				</div>
				<FieldError message={show("maxPicks")} />
				<p className="mt-1.5 text-xs text-faint">
					Voters can pick up to {normalizeMaxPicks(form.audienceMaxPicks)} projects once each.
				</p>
			</div>

			<div className="rounded-xl border border-line bg-surface p-3.5">
				<p className="text-sm font-medium text-ink">
					Organizer re-login <span className="font-normal text-faint">(optional)</span>
				</p>
				<p className="mt-0.5 text-xs leading-relaxed text-muted">
					{mode === "d1"
						? "Add an email and password to sign back in later on this D1-backed event. Leave both blank to stay in the current browser session only."
						: "In Demo Mode you stay signed in as organizer in this browser session. Adding credentials now saves them for when this event runs on D1."}
				</p>
				<div className="mt-3 grid gap-3 sm:grid-cols-2">
					<div>
						<label htmlFor="ce-email" className="mb-1 block text-xs font-medium text-muted">
							Email
						</label>
						<Input
							id="ce-email"
							type="email"
							autoComplete="email"
							value={form.organizerEmail}
							onChange={(e) => props.onOrganizerEmailChange(e.target.value)}
							placeholder="you@example.org"
							invalid={Boolean(show("organizer"))}
						/>
					</div>
					<div>
						<label htmlFor="ce-password" className="mb-1 block text-xs font-medium text-muted">
							Password
						</label>
						<Input
							id="ce-password"
							type="password"
							autoComplete="new-password"
							value={form.organizerPassword}
							onChange={(e) => props.onOrganizerPasswordChange(e.target.value)}
							placeholder="At least 10 characters"
							invalid={Boolean(show("organizer"))}
						/>
					</div>
				</div>
				<FieldError message={show("organizer")} />
			</div>
		</div>
	);
}
