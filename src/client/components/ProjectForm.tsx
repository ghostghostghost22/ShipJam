/**
 * ProjectForm — create/edit form for the Team Submission Portal with live
 * validation, image preview, track pills, private COI tags, inline errors,
 * API error banner and a dirty indicator on Save.
 */
import { AlertCircle, Loader2 } from "lucide-react";
import { type FormEvent, useMemo, useState } from "react";
import type { TrackInfo } from "../../core/api";
import { loadableImageUrl } from "../lib/imageSource";
import {
	isProjectFormDirty,
	PROJECT_LIMITS,
	type ProjectField,
	type ProjectFormState,
	type ProjectValidation,
	toggleTrackId,
	validateProjectForm,
} from "../lib/projectForm";
import { Field } from "./FormField";
import { CoverPreview, ImageUploadButton, TrackPicker } from "./ProjectFormParts";
import { Button, Input, Textarea } from "./Ui";

export interface ProjectFormProps {
	mode: "create" | "edit";
	tracks: readonly TrackInfo[];
	initial: ProjectFormState;
	/** Phase-locked or otherwise not editable. */
	disabled?: boolean;
	submitting: boolean;
	apiError: string | null;
	onSave: (state: ProjectFormState) => void | Promise<void>;
	/** Present only when R2 uploads are enabled and the project already exists. */
	uploadImage?: (
		file: File,
	) => Promise<{ ok: true; imageUrl: string } | { ok: false; error: string }>;
}

export function ProjectForm({
	mode,
	tracks,
	initial,
	disabled,
	submitting,
	apiError,
	onSave,
	uploadImage,
}: ProjectFormProps) {
	const [state, setState] = useState<ProjectFormState>(initial);
	const [touched, setTouched] = useState<Partial<Record<ProjectField, boolean>>>({});
	const [submitted, setSubmitted] = useState(false);
	const [uploading, setUploading] = useState(false);
	const [uploadError, setUploadError] = useState<string | null>(null);

	const validation: ProjectValidation = useMemo(
		() => validateProjectForm(state, tracks),
		[state, tracks],
	);
	const errors = validation.errors;
	const dirty = isProjectFormDirty(state, initial);
	const locked = Boolean(disabled) || submitting;
	const trackOrder = tracks.map((t) => t.id);

	const set = <K extends ProjectField>(key: K, value: ProjectFormState[K]) => {
		setState((prev) => ({ ...prev, [key]: value }));
	};
	const touch = (key: ProjectField) => setTouched((prev) => ({ ...prev, [key]: true }));
	const errorFor = (key: ProjectField): string | undefined => {
		const err = errors[key];
		if (!err) return undefined;
		const liveUrl = (key === "url" || key === "imageUrl") && state[key].trim() !== "";
		return submitted || touched[key] || liveUrl ? err : undefined;
	};

	const imagePreviewUrl = loadableImageUrl(state.imageUrl);

	const handleUpload = async (file: File) => {
		if (!uploadImage) return;
		setUploadError(null);
		if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
			setUploadError("Only PNG, JPEG and WebP images are supported.");
			return;
		}
		if (file.size > PROJECT_LIMITS.imageBytes) {
			setUploadError("Image is larger than 5 MB. Choose a smaller file.");
			return;
		}
		setUploading(true);
		try {
			const result = await uploadImage(file);
			if (result.ok) {
				set("imageUrl", result.imageUrl);
				touch("imageUrl");
			} else {
				setUploadError(result.error);
			}
		} finally {
			setUploading(false);
		}
	};

	const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
		e.preventDefault();
		setSubmitted(true);
		if (Object.keys(errors).length > 0) return;
		void onSave(state);
	};

	return (
		<form onSubmit={handleSubmit} noValidate className="space-y-4">
			{apiError ? (
				<div
					role="alert"
					className="flex items-start gap-2 rounded-lg border border-alert/30 bg-alert-soft px-3 py-2.5 text-sm text-alert"
				>
					<AlertCircle size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
					<span className="min-w-0 break-words">{apiError}</span>
				</div>
			) : null}

			<fieldset disabled={locked} className="m-0 min-w-0 space-y-4 border-0 p-0">
				<Field
					id="project-title"
					label="Title"
					required
					error={errorFor("title")}
					counter={`${state.title.length}/${PROJECT_LIMITS.title}`}
				>
					<Input
						id="project-title"
						value={state.title}
						maxLength={PROJECT_LIMITS.title}
						placeholder="Tidal Tutor"
						invalid={Boolean(errorFor("title"))}
						onChange={(e) => set("title", e.target.value)}
						onBlur={() => touch("title")}
					/>
				</Field>

				<Field
					id="project-tagline"
					label="Tagline"
					error={errorFor("tagline")}
					hint="One line shown on your expo card."
					counter={`${state.tagline.length}/${PROJECT_LIMITS.tagline}`}
				>
					<Input
						id="project-tagline"
						value={state.tagline}
						maxLength={PROJECT_LIMITS.tagline}
						placeholder="Spaced-repetition study cards for marine biology"
						invalid={Boolean(errorFor("tagline"))}
						onChange={(e) => set("tagline", e.target.value)}
						onBlur={() => touch("tagline")}
					/>
				</Field>

				<Field
					id="project-description"
					label="Description"
					error={errorFor("description")}
					counter={`${state.description.length}/${PROJECT_LIMITS.description}`}
				>
					<Textarea
						id="project-description"
						value={state.description}
						maxLength={PROJECT_LIMITS.description}
						rows={5}
						placeholder="What does it do, who is it for, and how did you build it?"
						invalid={Boolean(errorFor("description"))}
						onChange={(e) => set("description", e.target.value)}
						onBlur={() => touch("description")}
					/>
				</Field>

				<div className="grid gap-4 sm:grid-cols-2">
					<Field
						id="project-url"
						label="Live Demo URL"
						error={errorFor("url")}
						hint="http:// or https:// only."
					>
						<Input
							id="project-url"
							type="url"
							inputMode="url"
							value={state.url}
							placeholder="https://demo.example"
							invalid={Boolean(errorFor("url"))}
							onChange={(e) => set("url", e.target.value)}
							onBlur={() => touch("url")}
						/>
					</Field>

					<Field
						id="project-image-url"
						label="Image URL"
						error={errorFor("imageUrl")}
						hint="Optional cover image (http/https). Blank uses generated art."
					>
						<Input
							id="project-image-url"
							type="url"
							inputMode="url"
							value={state.imageUrl}
							placeholder="https://…/cover.png"
							invalid={Boolean(errorFor("imageUrl"))}
							onChange={(e) => set("imageUrl", e.target.value)}
							onBlur={() => touch("imageUrl")}
						/>
					</Field>
				</div>

				<CoverPreview key={imagePreviewUrl ?? "no-preview"} url={imagePreviewUrl} />

				{uploadImage ? (
					<div className="space-y-1.5">
						<ImageUploadButton
							disabled={locked}
							uploading={uploading}
							onPick={(file) => void handleUpload(file)}
						/>
						<p className="text-[11px] leading-relaxed text-faint">
							Uploads are stored in this event&apos;s R2 bucket and fill in the Image URL above.
						</p>
						{uploadError ? (
							<p role="alert" className="text-xs text-alert">
								{uploadError}
							</p>
						) : null}
					</div>
				) : null}

				<div className="grid gap-4 sm:grid-cols-2">
					<Field
						id="project-team-name"
						label="Team Name"
						error={errorFor("teamName")}
						counter={`${state.teamName.length}/${PROJECT_LIMITS.teamName}`}
					>
						<Input
							id="project-team-name"
							value={state.teamName}
							maxLength={PROJECT_LIMITS.teamName}
							placeholder="Team Tidal"
							invalid={Boolean(errorFor("teamName"))}
							onChange={(e) => set("teamName", e.target.value)}
							onBlur={() => touch("teamName")}
						/>
					</Field>

					<Field
						id="project-members"
						label="Team Members"
						error={errorFor("teamMembers")}
						hint="Separate names with commas or new lines."
					>
						<Textarea
							id="project-members"
							value={state.teamMembers}
							rows={2}
							placeholder="Ada Lovelace, Grace Hopper"
							invalid={Boolean(errorFor("teamMembers"))}
							onChange={(e) => set("teamMembers", e.target.value)}
							onBlur={() => touch("teamMembers")}
						/>
					</Field>
				</div>

				<TrackPicker
					tracks={tracks}
					selected={state.trackIds}
					error={errorFor("trackIds")}
					onToggle={(trackId) => {
						touch("trackIds");
						set("trackIds", toggleTrackId(state.trackIds, trackId, trackOrder));
					}}
				/>

				<Field
					id="project-tech-tags"
					label="Tech Tags"
					error={errorFor("techTags")}
					hint="Comma-separated, up to 40 characters each."
				>
					<Input
						id="project-tech-tags"
						value={state.techTags}
						placeholder="React, Hono, D1"
						invalid={Boolean(errorFor("techTags"))}
						onChange={(e) => set("techTags", e.target.value)}
						onBlur={() => touch("techTags")}
					/>
				</Field>

				<Field
					id="project-coi-tags"
					label="Private COI Tags"
					error={errorFor("coiTags")}
					hint="Only used to block conflicted judges. Never shown publicly."
				>
					<Input
						id="project-coi-tags"
						value={state.coiTags}
						placeholder="coral lab, industry mentor"
						invalid={Boolean(errorFor("coiTags"))}
						onChange={(e) => set("coiTags", e.target.value)}
						onBlur={() => touch("coiTags")}
					/>
				</Field>

				<div className="flex flex-wrap items-center justify-end gap-3 border-t border-line pt-4">
					{!disabled && dirty ? (
						<span className="inline-flex items-center gap-1.5 text-xs font-medium text-warn">
							<span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full bg-warn" />
							Unsaved changes
						</span>
					) : null}
					<Button
						type="submit"
						variant="primary"
						disabled={submitting || Boolean(disabled)}
						className="min-h-10"
					>
						{submitting ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}
						{submitting ? "Saving…" : mode === "create" ? "Submit project" : "Save changes"}
					</Button>
				</div>
			</fieldset>
		</form>
	);
}
