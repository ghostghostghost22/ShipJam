/**
 * JudgeEditForm — inline editor for one judge's track scope, maxPairs and
 * private COI tags. Wired to `api.updateJudgeConfig(slug, judgeId, patch)`.
 * COI tag rules mirror the Worker schema: lowercase, 64 chars max, pattern
 * `^[a-z0-9][a-z0-9 _.-]*$`, at most 50 tags.
 */
import { Loader2 } from "lucide-react";
import { useState } from "react";
import type { SanitizedJudge, ShipJamApi, TrackInfo } from "../../../core/api";
import { ApiError } from "../../../core/api";
import { parseTagList } from "../../lib/organizerModel";
import { Button, cx, FOCUS_RING, Input } from "../Ui";

const COI_TAG_RE = /^[a-z0-9][a-z0-9 _.-]*$/;

function validateCoiTags(tags: string[]): string | null {
	if (tags.length > 50) return "At most 50 COI tags are allowed.";
	for (const tag of tags) {
		if (tag.length > 64) return "Each COI tag must be 64 characters or fewer.";
		if (!COI_TAG_RE.test(tag)) {
			return "COI tags use lowercase letters, digits, spaces and . _ - only, and must start with a letter or digit.";
		}
	}
	return null;
}

export interface JudgeEditFormProps {
	slug: string;
	api: ShipJamApi;
	judge: SanitizedJudge;
	tracks: readonly TrackInfo[];
	onSaved: (updated: SanitizedJudge) => void;
	onCancel: () => void;
}

export function JudgeEditForm({ slug, api, judge, tracks, onSaved, onCancel }: JudgeEditFormProps) {
	const [trackIds, setTrackIds] = useState<string[]>(() => [...(judge.trackIds ?? [])]);
	const [maxPairs, setMaxPairs] = useState(String(judge.maxPairs ?? 0));
	const [coiText, setCoiText] = useState((judge.coiTags ?? []).join(", "));
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const toggleTrack = (id: string) => {
		setTrackIds((prev) => (prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]));
	};

	const save = async () => {
		if (saving) return;
		setError(null);
		const parsedMaxPairs = Number(maxPairs);
		if (!Number.isInteger(parsedMaxPairs) || parsedMaxPairs < 0 || parsedMaxPairs > 10000) {
			setError("Max pairs must be a whole number from 0 to 10000.");
			return;
		}
		const coiTags = parseTagList(coiText).map((t) => t.toLowerCase());
		const tagError = validateCoiTags(coiTags);
		if (tagError) {
			setError(tagError);
			return;
		}
		setSaving(true);
		try {
			const updated = await api.updateJudgeConfig(slug, judge.id, {
				trackIds,
				maxPairs: parsedMaxPairs,
				coiTags,
			});
			onSaved(updated);
		} catch (err) {
			setError(err instanceof ApiError ? err.message : "Could not update the judge.");
		} finally {
			setSaving(false);
		}
	};

	return (
		<div className="space-y-3 rounded-lg border border-line bg-subtle/30 p-3">
			<div>
				<p className="mb-1.5 text-xs font-medium text-muted">
					Track scope <span className="font-normal text-faint">(none selected = all tracks)</span>
				</p>
				{tracks.length === 0 ? (
					<p className="text-xs text-faint">This event has no tracks.</p>
				) : (
					<div className="flex flex-wrap gap-1.5">
						{tracks.map((track) => {
							const on = trackIds.includes(track.id);
							return (
								<button
									key={track.id}
									type="button"
									aria-pressed={on}
									onClick={() => toggleTrack(track.id)}
									className={cx(
										"inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors",
										on
											? "border-accent/30 bg-accent-soft text-accent"
											: "border-line bg-surface text-muted hover:border-line-strong hover:text-ink",
										FOCUS_RING,
									)}
								>
									<span
										aria-hidden="true"
										className="inline-block h-2 w-2 rounded-full"
										style={{ backgroundColor: track.color ?? "var(--border-strong)" }}
									/>
									{track.name}
								</button>
							);
						})}
					</div>
				)}
			</div>

			<div className="grid grid-cols-1 gap-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
				<div>
					<label
						htmlFor={`judge-maxpairs-${judge.id}`}
						className="mb-1 block text-xs font-medium text-muted"
					>
						Max pairs
					</label>
					<Input
						id={`judge-maxpairs-${judge.id}`}
						type="number"
						inputMode="numeric"
						min={0}
						max={10000}
						step={1}
						value={maxPairs}
						onChange={(e) => setMaxPairs(e.target.value)}
					/>
				</div>
				<div>
					<label htmlFor={`judge-coi-${judge.id}`} className="mb-1 block text-xs font-medium text-muted">
						Private COI tags{" "}
						<span className="font-normal text-faint">(comma separated, never shown publicly)</span>
					</label>
					<Input
						id={`judge-coi-${judge.id}`}
						value={coiText}
						onChange={(e) => setCoiText(e.target.value)}
						placeholder="e.g. northstar labs, robotics club"
					/>
				</div>
			</div>

			{error ? (
				<p role="alert" className="text-xs font-medium text-alert">
					{error}
				</p>
			) : null}

			<div className="flex flex-wrap items-center gap-2">
				<Button variant="primary" size="sm" disabled={saving} onClick={() => void save()}>
					{saving ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
					{saving ? "Saving…" : "Save judge"}
				</Button>
				<Button variant="ghost" size="sm" disabled={saving} onClick={onCancel}>
					Cancel
				</Button>
			</div>
		</div>
	);
}
