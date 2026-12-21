/**
 * Tracks builder fieldset for the Create Event form (1–12 editable tracks with
 * a hex swatch, name and optional sponsor).
 */
import { Plus, Trash2 } from "lucide-react";
import { Button, cx, FOCUS_RING, Input } from "../components/Ui";
import type { TrackDraft } from "../lib/createEventForm";
import { MAX_TRACKS, MIN_TRACKS } from "../lib/createEventForm";

export interface CreateEventTracksProps {
	tracks: readonly TrackDraft[];
	error?: string;
	onChange: (key: number, patch: Partial<TrackDraft>) => void;
	onAdd: () => void;
	onRemove: (key: number) => void;
}

export function CreateEventTracks({
	tracks,
	error,
	onChange,
	onAdd,
	onRemove,
}: CreateEventTracksProps) {
	return (
		<fieldset>
			<legend className="mb-1.5 text-xs font-medium text-muted">Tracks</legend>
			<div className="space-y-2">
				{tracks.map((t, i) => (
					<div key={t.key} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
						<input
							type="color"
							aria-label={`Track ${i + 1} color`}
							value={t.color}
							onChange={(e) => onChange(t.key, { color: e.target.value })}
							className={cx(
								"order-1 h-9 w-10 shrink-0 cursor-pointer rounded-lg border border-line-strong bg-surface p-1 sm:order-none",
								FOCUS_RING,
							)}
						/>
						<Input
							aria-label={`Track ${i + 1} name`}
							value={t.name}
							onChange={(e) => onChange(t.key, { name: e.target.value })}
							placeholder="Track name"
							maxLength={80}
							className="order-2 min-w-0 flex-1 basis-40 sm:order-none"
						/>
						{/* On narrow screens the sponsor takes its own full-width line and the
						    remove button stays beside the name instead of being orphaned below. */}
						<Input
							aria-label={`Track ${i + 1} sponsor`}
							value={t.sponsor}
							onChange={(e) => onChange(t.key, { sponsor: e.target.value })}
							placeholder="Sponsor (optional)"
							maxLength={80}
							className="order-4 min-w-0 basis-full sm:order-none sm:flex-1 sm:basis-32 sm:max-w-[11rem]"
						/>
						<button
							type="button"
							aria-label={`Remove track ${i + 1}`}
							title="Remove track"
							disabled={tracks.length <= MIN_TRACKS}
							onClick={() => onRemove(t.key)}
							className={cx(
								"order-3 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-faint hover:bg-alert-soft hover:text-alert disabled:pointer-events-none disabled:opacity-40 sm:order-none",
								FOCUS_RING,
							)}
						>
							<Trash2 size={15} aria-hidden="true" />
						</button>
					</div>
				))}
			</div>
			<div className="mt-2 flex flex-wrap items-center justify-between gap-2">
				{error ? <p className="text-xs text-alert">{error}</p> : null}
				<Button
					size="sm"
					variant="secondary"
					disabled={tracks.length >= MAX_TRACKS}
					onClick={onAdd}
					className="ml-auto"
				>
					<Plus size={13} aria-hidden="true" />
					Add track
				</Button>
			</div>
			<p className="mt-1 text-xs text-faint">1–12 tracks. Sponsor labels appear on track pills.</p>
		</fieldset>
	);
}
