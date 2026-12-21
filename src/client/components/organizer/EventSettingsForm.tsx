/**
 * EventSettingsForm — organizer settings wired to
 * `api.updateEventSettings(slug, patch)`: title, description, scoring mode,
 * audience voting toggle + max picks, and Results Public (with an explicit
 * anti-anchoring note). Dirty tracking, inline validation and error handling.
 */
import { Loader2, Save } from "lucide-react";
import { useEffect, useState } from "react";
import type { EventDetail, EventSettingsPatch, ShipJamApi } from "../../../core/api";
import { ApiError } from "../../../core/api";
import type { ScoringMode } from "../../../core/types";
import type { PushToast } from "../../lib/uiTypes";
import { Button, Input, Select, Textarea } from "../Ui";
import { Panel, Toggle } from "./OrganizerUi";

export interface EventSettingsFormProps {
	slug: string;
	api: ShipJamApi;
	event: EventDetail;
	onChanged: () => void;
	pushToast: PushToast;
}

export function EventSettingsForm({
	slug,
	api,
	event,
	onChanged,
	pushToast,
}: EventSettingsFormProps) {
	const [name, setName] = useState(event.name);
	const [description, setDescription] = useState(event.description ?? "");
	const [scoringMode, setScoringMode] = useState<ScoringMode>(event.scoringMode);
	const [audienceEnabled, setAudienceEnabled] = useState(event.audienceEnabled);
	const [maxPicks, setMaxPicks] = useState(String(event.audienceMaxPicks));
	const [resultsPublic, setResultsPublic] = useState(event.resultsPublic);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const resetFromEvent = () => {
		setName(event.name);
		setDescription(event.description ?? "");
		setScoringMode(event.scoringMode);
		setAudienceEnabled(event.audienceEnabled);
		setMaxPicks(String(event.audienceMaxPicks));
		setResultsPublic(event.resultsPublic);
		setError(null);
	};

	const dirty =
		name !== event.name ||
		description !== (event.description ?? "") ||
		scoringMode !== event.scoringMode ||
		audienceEnabled !== event.audienceEnabled ||
		maxPicks !== String(event.audienceMaxPicks) ||
		resultsPublic !== event.resultsPublic;

	// A fresh server version (our save or live sync) replaces the baseline.
	useEffect(() => {
		resetFromEvent();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [event.version]);

	const parsedMaxPicks = Number(maxPicks);
	const trimmedName = name.trim();
	const nameError = !trimmedName
		? "Title is required."
		: trimmedName.length > 200
			? "Title must be 200 characters or fewer."
			: null;
	const descError =
		description.length > 5000 ? "Description must be 5000 characters or fewer." : null;
	const picksError =
		!Number.isInteger(parsedMaxPicks) || parsedMaxPicks < 1 || parsedMaxPicks > 10
			? "Max picks must be a whole number from 1 to 10."
			: null;

	const save = async () => {
		if (saving) return;
		setError(null);
		if (nameError || descError || picksError) {
			setError(nameError ?? descError ?? picksError);
			return;
		}
		setSaving(true);
		try {
			const patch: EventSettingsPatch = {
				name: trimmedName,
				description,
				scoringMode,
				audienceEnabled,
				audienceMaxPicks: parsedMaxPicks,
				resultsPublic,
			};
			await api.updateEventSettings(slug, patch);
			pushToast("Event settings saved.", "ok");
			onChanged();
		} catch (err) {
			setError(err instanceof ApiError ? err.message : "Could not save settings.");
		} finally {
			setSaving(false);
		}
	};

	return (
		<Panel
			title="Event settings"
			description="Changes apply immediately and bump the event version so open pages refresh."
			actions={
				dirty ? (
					<span className="inline-flex items-center gap-1.5 text-xs font-medium text-warn">
						<span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full bg-warn" />
						Unsaved changes
					</span>
				) : null
			}
		>
			<div className="space-y-3.5">
				<div>
					<label htmlFor="org-settings-name" className="mb-1 block text-xs font-medium text-muted">
						Title
					</label>
					<Input
						id="org-settings-name"
						value={name}
						onChange={(e) => setName(e.target.value)}
						invalid={Boolean(nameError)}
						maxLength={240}
					/>
					{nameError ? <p className="mt-1 text-xs text-alert">{nameError}</p> : null}
				</div>

				<div>
					<label htmlFor="org-settings-desc" className="mb-1 block text-xs font-medium text-muted">
						Description
					</label>
					<Textarea
						id="org-settings-desc"
						value={description}
						onChange={(e) => setDescription(e.target.value)}
						invalid={Boolean(descError)}
						rows={3}
					/>
					{descError ? <p className="mt-1 text-xs text-alert">{descError}</p> : null}
				</div>

				<div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
					<div>
						<label htmlFor="org-settings-mode" className="mb-1 block text-xs font-medium text-muted">
							Scoring mode
						</label>
						<Select
							id="org-settings-mode"
							value={scoringMode}
							onChange={(e) => setScoringMode(e.target.value as ScoringMode)}
						>
							<option value="pairwise">Pairwise only</option>
							<option value="hybrid">Hybrid (pairwise + rubric)</option>
						</Select>
						<p className="mt-1 text-[11px] text-muted">
							Hybrid shows optional 1–5 rubric criteria next to each judge&apos;s pair.
						</p>
					</div>
					<div>
						<label htmlFor="org-settings-picks" className="mb-1 block text-xs font-medium text-muted">
							Audience max picks (1–10)
						</label>
						<Input
							id="org-settings-picks"
							type="number"
							inputMode="numeric"
							min={1}
							max={10}
							step={1}
							value={maxPicks}
							onChange={(e) => setMaxPicks(e.target.value)}
							invalid={Boolean(picksError) && dirty}
						/>
						{picksError && dirty ? (
							<p className="mt-1 text-xs text-alert">{picksError}</p>
						) : (
							<p className="mt-1 text-[11px] text-muted">
								How many projects each audience ballot may choose.
							</p>
						)}
					</div>
				</div>

				<div className="divide-y divide-line rounded-lg border border-line bg-subtle/20 px-3">
					<Toggle
						label="Audience voting"
						description="Allow one ballot per device on the Vote page. Ballots stay closed during registration and submissions."
						checked={audienceEnabled}
						onChange={setAudienceEnabled}
					/>
					<Toggle
						label="Results public"
						description="Anti-anchoring: while this is off and the event is not Published, rankings and audience standings stay hidden from the public, teams and judges (organizers always see them). Turning it on reveals results to everyone immediately."
						checked={resultsPublic}
						onChange={setResultsPublic}
					/>
				</div>

				{error ? (
					<p role="alert" className="text-xs font-medium text-alert">
						{error}
					</p>
				) : null}

				<div className="flex flex-wrap items-center gap-2">
					<Button variant="primary" disabled={!dirty || saving} onClick={() => void save()}>
						{saving ? (
							<Loader2 size={14} className="animate-spin" aria-hidden="true" />
						) : (
							<Save size={14} aria-hidden="true" />
						)}
						{saving ? "Saving…" : "Save settings"}
					</Button>
					<Button variant="ghost" disabled={!dirty || saving} onClick={resetFromEvent}>
						Discard changes
					</Button>
				</div>
			</div>
		</Panel>
	);
}
