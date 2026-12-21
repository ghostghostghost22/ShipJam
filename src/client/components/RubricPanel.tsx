/**
 * RubricPanel — optional 1–5 hybrid rubric scores for one project in the active
 * pair. Only rendered when `event.scoringMode === "hybrid"`. Criteria are fully
 * optional; at least one must be picked before saving via `api.saveRubricScore`.
 */
import { CheckCircle2, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { ShipJamApi } from "../../core/api";
import { ApiError } from "../../core/api";
import {
	buildRubricInput,
	emptyRubricDraft,
	RUBRIC_CRITERIA,
	RUBRIC_MAX,
	RUBRIC_MIN,
	type RubricCriterion,
	type RubricDraft,
} from "../lib/judgeModel";
import type { PushToast } from "../lib/uiTypes";
import { Button, cx, FOCUS_RING } from "./Ui";

const SCALE = Array.from({ length: RUBRIC_MAX - RUBRIC_MIN + 1 }, (_, i) => RUBRIC_MIN + i);

export interface RubricPanelProps {
	slug: string;
	side: "A" | "B";
	projectId: string;
	projectTitle: string;
	api: ShipJamApi;
	onToast: PushToast;
}

export function RubricPanel({
	slug,
	side,
	projectId,
	projectTitle,
	api,
	onToast,
}: RubricPanelProps) {
	const [draft, setDraft] = useState<RubricDraft>(emptyRubricDraft);
	const [saving, setSaving] = useState(false);
	const [saved, setSaved] = useState(false);
	const [error, setError] = useState<string | null>(null);

	// Each pair gets a fresh rubric form.
	useEffect(() => {
		setDraft(emptyRubricDraft());
		setSaved(false);
		setError(null);
		setSaving(false);
	}, [projectId]);

	const input = buildRubricInput(projectId, draft);

	const pick = (key: RubricCriterion["key"], value: number) => {
		setSaved(false);
		setError(null);
		setDraft((prev) => ({ ...prev, [key]: prev[key] === value ? null : value }));
	};

	const save = async () => {
		if (!input || saving) return;
		setSaving(true);
		setError(null);
		try {
			await api.saveRubricScore(slug, input);
			setSaved(true);
			setDraft(emptyRubricDraft());
			onToast(`Rubric saved for ${projectTitle}`, "ok");
		} catch (err) {
			const message = err instanceof ApiError ? err.message : "Could not save the rubric scores.";
			setError(message);
			onToast(message, "alert");
		} finally {
			setSaving(false);
		}
	};

	return (
		<section
			aria-label={`Hybrid rubric for side ${side}: ${projectTitle}`}
			className="rounded-xl border border-line bg-surface p-4"
		>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h3 className="font-display text-sm font-semibold text-ink">
					Rubric · Side {side}
					<span className="ml-1.5 font-sans text-xs font-normal text-muted">(optional)</span>
				</h3>
				{saved ? (
					<span className="inline-flex items-center gap-1 text-xs font-semibold text-ok">
						<CheckCircle2 size={14} aria-hidden="true" />
						Saved
					</span>
				) : null}
			</div>

			<div className="mt-3 space-y-3">
				{RUBRIC_CRITERIA.map((criterion) => (
					<div
						key={criterion.key}
						className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
					>
						<div className="min-w-0">
							<p className="text-xs font-semibold text-ink">{criterion.label}</p>
							<p className="text-[11px] text-muted">{criterion.hint}</p>
						</div>
						<fieldset className="m-0 flex shrink-0 items-center gap-1 border-0 p-0">
							<legend className="sr-only">{`${criterion.label} score (1 to 5)`}</legend>
							{SCALE.map((value) => {
								const active = draft[criterion.key] === value;
								return (
									<button
										key={value}
										type="button"
										aria-pressed={active}
										disabled={saving}
										onClick={() => pick(criterion.key, value)}
										className={cx(
											"inline-flex h-9 w-9 items-center justify-center rounded-lg border font-mono text-xs font-semibold transition-colors sm:h-8 sm:w-8",
											FOCUS_RING,
											active
												? "border-accent bg-accent text-accent-ink"
												: "border-line-strong bg-bg text-muted hover:bg-subtle hover:text-ink",
										)}
									>
										{value}
									</button>
								);
							})}
						</fieldset>
					</div>
				))}
			</div>

			{error ? (
				<p role="alert" className="mt-3 text-xs text-alert">
					{error}
				</p>
			) : null}

			<div className="mt-3 flex justify-end">
				<Button size="sm" variant="secondary" onClick={() => void save()} disabled={!input || saving}>
					{saving ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
					{saving ? "Saving…" : "Save rubric"}
				</Button>
			</div>
		</section>
	);
}
