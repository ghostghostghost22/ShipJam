/**
 * PhasePipeline — interactive 5-step phase pipeline
 * (Registration → Submissions → Judging → Deliberation → Published) with
 * a 2-click confirm transition that explains the consequences first.
 */
import { Check, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { EventBundle, ShipJamApi } from "../../../core/api";
import { ApiError } from "../../../core/api";
import type { EventPhase } from "../../../core/types";
import { PHASE_INFO, PHASE_ORDER, phaseTransitionWarning } from "../../lib/organizerModel";
import type { PushToast } from "../../lib/uiTypes";
import { Badge, Button, cx, FOCUS_RING, type Tone } from "../Ui";
import { Panel } from "./OrganizerUi";

const WARNING_STYLES: Record<Tone, string> = {
	neutral: "border-line bg-subtle text-muted",
	accent: "border-accent/30 bg-accent-soft text-accent",
	ok: "border-ok/30 bg-ok-soft text-ok",
	warn: "border-warn/35 bg-warn-soft text-warn",
	alert: "border-alert/30 bg-alert-soft text-alert",
	info: "border-info/30 bg-info-soft text-info",
};

export interface PhasePipelineProps {
	slug: string;
	api: ShipJamApi;
	bundle: EventBundle;
	onChanged: () => void;
	pushToast: PushToast;
}

export function PhasePipeline({ slug, api, bundle, onChanged, pushToast }: PhasePipelineProps) {
	const current = bundle.event.phase;
	const currentIndex = PHASE_ORDER.indexOf(current);
	const [pending, setPending] = useState<EventPhase | null>(null);
	const [busy, setBusy] = useState<EventPhase | null>(null);
	const [error, setError] = useState<string | null>(null);

	// Any phase change (from us or live sync) clears a stale confirmation.
	useEffect(() => {
		setPending(null);
		setError(null);
	}, [current]);

	const confirm = async (target: EventPhase) => {
		if (busy !== null || target === current) return;
		setBusy(target);
		setError(null);
		try {
			await api.updateEventPhase(slug, target);
			setPending(null);
			pushToast(`Phase moved to ${PHASE_INFO[target].label}.`, "ok");
			onChanged();
		} catch (err) {
			setError(err instanceof ApiError ? err.message : "Could not change the phase.");
		} finally {
			setBusy(null);
		}
	};

	const warning = pending ? phaseTransitionWarning(current, pending) : null;

	return (
		<Panel
			title="Phase pipeline"
			description="Each phase controls what teams, judges and the audience can do. Moving a phase is confirmed in two clicks."
			actions={<Badge tone="accent">Now: {PHASE_INFO[current].label}</Badge>}
		>
			<ol className="grid grid-cols-1 gap-2 sm:grid-cols-5">
				{PHASE_ORDER.map((phase, index) => {
					const isCurrent = phase === current;
					const isPast = index < currentIndex;
					const isPending = pending === phase;
					const info = PHASE_INFO[phase];
					return (
						<li key={phase} className="min-w-0">
							<button
								type="button"
								disabled={busy !== null || isCurrent}
								aria-current={isCurrent ? "step" : undefined}
								aria-pressed={isPending}
								onClick={() => {
									setError(null);
									setPending((prev) => (prev === phase ? prev : phase));
								}}
								className={cx(
									"flex h-full w-full flex-col gap-1 rounded-xl border p-2.5 text-left transition-colors disabled:cursor-default",
									isCurrent
										? "border-[var(--accent)] bg-[var(--accent-soft)]"
										: isPending
											? "border-warn bg-warn-soft"
											: isPast
												? "border-line bg-subtle/50 hover:border-line-strong"
												: "border-line bg-surface hover:border-line-strong hover:bg-subtle/40",
									FOCUS_RING,
								)}
							>
								<span className="flex items-center gap-1.5">
									<span
										className={cx(
											"inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-semibold",
											isCurrent
												? "bg-accent text-accent-ink"
												: isPast
													? "bg-ok-soft text-ok"
													: "bg-subtle text-muted",
										)}
									>
										{isPast ? <Check size={11} strokeWidth={3} aria-hidden="true" /> : index + 1}
									</span>
									<span
										className={cx("truncate text-sm font-semibold", isCurrent ? "text-accent" : "text-ink")}
									>
										{info.label}
									</span>
								</span>
								<span className="text-[11px] leading-snug text-muted">{info.summary}</span>
							</button>
						</li>
					);
				})}
			</ol>

			{pending && warning ? (
				<div
					role="status"
					className={cx("mt-3 rounded-xl border p-3.5 text-sm", WARNING_STYLES[warning.tone])}
				>
					<p className="font-semibold text-ink">
						Move phase from {PHASE_INFO[current].label} to {PHASE_INFO[pending].label}?
					</p>
					<p className="mt-0.5 text-muted">{warning.message}</p>
					<div className="mt-2.5 flex flex-wrap items-center gap-2">
						<Button
							variant={warning.tone === "alert" ? "danger" : "primary"}
							size="sm"
							disabled={busy !== null}
							onClick={() => void confirm(pending)}
						>
							{busy === pending ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
							{busy === pending ? "Updating…" : `Confirm: move to ${PHASE_INFO[pending].label}`}
						</Button>
						<Button variant="ghost" size="sm" disabled={busy !== null} onClick={() => setPending(null)}>
							Cancel
						</Button>
					</div>
				</div>
			) : null}

			{error ? (
				<p role="alert" className="mt-2 text-xs font-medium text-alert">
					{error}
				</p>
			) : null}

			<p className="mt-3 text-[11px] text-muted">
				Toasts and the audit log record every phase change.{" "}
				{current === "published"
					? "Published is the final state most audiences see."
					: "Moving to Published exposes results to everyone."}
			</p>
		</Panel>
	);
}
