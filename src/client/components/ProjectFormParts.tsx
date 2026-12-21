/**
 * Smaller pieces of ProjectForm: the track checkbox pills and the optional
 * cover-image preview with a generated-art fallback message.
 */
import { ImageIcon, Loader2, Upload } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { TrackInfo } from "../../core/api";
import { Button, cx } from "./Ui";

const PILL_BASE =
	"inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50";

export interface TrackPickerProps {
	tracks: readonly TrackInfo[];
	selected: readonly string[];
	error?: string;
	onToggle: (trackId: string) => void;
}

export function TrackPicker({ tracks, selected, error, onToggle }: TrackPickerProps) {
	return (
		<fieldset className="m-0 min-w-0 space-y-1.5 border-0 p-0">
			<legend className="sr-only">Tracks</legend>
			<p aria-hidden="true" className="text-sm font-medium text-ink">
				Tracks <span className="text-accent">*</span>
			</p>
			<div className="flex flex-wrap gap-2">
				{tracks.map((track) => {
					const checked = selected.includes(track.id);
					return (
						<label
							key={track.id}
							className={cx(
								PILL_BASE,
								"cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--accent)] has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50",
								checked
									? "border-accent bg-accent-soft text-accent"
									: "border-line-strong bg-surface text-muted hover:bg-subtle hover:text-ink",
							)}
						>
							<input
								type="checkbox"
								checked={checked}
								onChange={() => onToggle(track.id)}
								className="sr-only"
							/>
							<span
								aria-hidden="true"
								className="inline-block h-2 w-2 rounded-full"
								style={{ backgroundColor: track.color }}
							/>
							{track.name}
						</label>
					);
				})}
			</div>
			{error ? (
				<p role="alert" className="text-xs font-medium text-alert">
					{error}
				</p>
			) : (
				<p className="text-xs text-muted">Pick at least one track — judges may filter by track.</p>
			)}
		</fieldset>
	);
}

export interface CoverPreviewProps {
	/** Validated http(s) URL, or null to render nothing. */
	url: string | null;
}

/** Key this component by the URL so a new URL resets the broken-image flag. */
export function CoverPreview({ url }: CoverPreviewProps) {
	const [broken, setBroken] = useState(false);
	if (!url) return null;
	return (
		<div className="flex items-center gap-3 rounded-lg border border-line bg-bg p-2.5">
			{broken ? (
				<div className="flex h-16 w-28 shrink-0 items-center justify-center rounded-md border border-dashed border-line-strong text-faint">
					<ImageIcon size={18} aria-hidden="true" />
				</div>
			) : (
				<img
					src={url}
					alt="Cover preview"
					referrerPolicy="no-referrer"
					onError={() => setBroken(true)}
					className="h-16 w-28 shrink-0 rounded-md border border-line object-cover"
				/>
			)}
			<p className="min-w-0 text-xs text-muted">
				{broken
					? "That image could not be loaded — your card will fall back to generated cover art."
					: "Cover preview. If the image fails to load, generated art is shown instead."}
			</p>
		</div>
	);
}

export interface ImageUploadButtonProps {
	disabled?: boolean;
	uploading: boolean;
	onPick: (file: File) => void;
}

/** Hidden file input + button; only rendered when the Worker reports R2 is attached. */
export function ImageUploadButton({ disabled, uploading, onPick }: ImageUploadButtonProps) {
	const inputRef = useRef<HTMLInputElement>(null);
	const inputId = useId();
	const blocked = Boolean(disabled) || uploading;
	return (
		<div className="flex flex-wrap items-center gap-2">
			<input
				ref={inputRef}
				id={inputId}
				type="file"
				accept="image/png,image/jpeg,image/webp"
				aria-label="Choose cover image file"
				className="sr-only"
				tabIndex={-1}
				disabled={blocked}
				onChange={(e) => {
					const file = e.target.files?.[0];
					e.target.value = "";
					if (file) onPick(file);
				}}
			/>
			<Button
				type="button"
				size="sm"
				variant="secondary"
				disabled={blocked}
				onClick={() => inputRef.current?.click()}
			>
				{uploading ? (
					<Loader2 size={13} aria-hidden="true" className="animate-spin" />
				) : (
					<Upload size={13} aria-hidden="true" />
				)}
				{uploading ? "Uploading…" : "Upload image (PNG/JPG/WebP, max 5 MB)"}
			</Button>
		</div>
	);
}
