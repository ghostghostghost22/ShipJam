/**
 * JudgeTelemetryBar — track filter, fatigue-cap progress pill/bar and a
 * remaining-pairs badge shown above the active comparison.
 */
import { Gauge } from "lucide-react";
import type { TrackInfo } from "../../core/api";
import type { JudgeProgress } from "../lib/judgeModel";
import { Badge, Select } from "./Ui";

export interface JudgeTelemetryBarProps {
	tracks: readonly TrackInfo[];
	trackId: string;
	onTrackChange: (trackId: string) => void;
	progress: JudgeProgress;
	judgeName: string | null;
	remainingLabel: string | null;
	remainingTone?: "ok" | "warn" | "info" | "neutral";
}

export function JudgeTelemetryBar({
	tracks,
	trackId,
	onTrackChange,
	progress,
	judgeName,
	remainingLabel,
	remainingTone = "info",
}: JudgeTelemetryBarProps) {
	const hasCap = progress.cap !== null && progress.cap > 0;
	const progressLabel =
		progress.cap !== null
			? `${progress.count} / ${progress.cap} decisive votes`
			: `${progress.count} decisive ${progress.count === 1 ? "vote" : "votes"}`;

	return (
		<section
			aria-label="Judging telemetry"
			className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-3 sm:p-4 lg:flex-row lg:items-center lg:gap-5"
		>
			<div className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-muted sm:flex-row sm:items-center sm:gap-2">
				<label
					htmlFor="judge-track-select"
					className="shrink-0 font-semibold uppercase tracking-[0.08em]"
				>
					Track
				</label>
				<Select
					id="judge-track-select"
					value={trackId}
					onChange={(e) => onTrackChange(e.target.value)}
					className="h-9 min-w-0 flex-1 text-sm sm:max-w-xs"
				>
					<option value="">All tracks</option>
					{tracks.map((t) => (
						<option key={t.id} value={t.id}>
							{t.name}
						</option>
					))}
				</Select>
			</div>

			<div className="min-w-0 flex-1 lg:max-w-xs">
				<div className="flex items-center justify-between gap-2 text-xs">
					<span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-ink">
						<Gauge size={14} aria-hidden="true" className="shrink-0 text-muted" />
						<span className="truncate">{progressLabel}</span>
					</span>
					{hasCap ? (
						<span className="shrink-0 font-mono text-[11px] text-muted">{progress.percent}%</span>
					) : null}
				</div>
				{hasCap ? (
					<div
						role="progressbar"
						aria-label="Progress toward fatigue cap"
						aria-valuemin={0}
						aria-valuemax={100}
						aria-valuenow={progress.percent}
						className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-subtle"
					>
						<div
							className="h-full rounded-full bg-accent transition-[width] duration-300"
							style={{ width: `${progress.percent}%` }}
						/>
					</div>
				) : (
					<p className="mt-0.5 truncate text-[11px] text-faint">
						{judgeName ? `Judging as ${judgeName} · no cap set` : "No fatigue cap set"}
					</p>
				)}
			</div>

			{remainingLabel ? (
				<Badge tone={remainingTone} className="w-fit shrink-0 font-mono text-[11px]">
					{remainingLabel}
				</Badge>
			) : null}
		</section>
	);
}
