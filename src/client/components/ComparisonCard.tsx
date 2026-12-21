/**
 * ComparisonCard — one side (A or B) of a pairwise judging matchup.
 * Mobile-first: 2:1 cover on phones, 16:9 from `sm` up, 48px-min primary button.
 */
import { ChevronDown, ChevronUp, ExternalLink, Users } from "lucide-react";
import { useState } from "react";
import type { TrackInfo } from "../../core/api";
import { safeHttpUrlSchema } from "../../core/schemas";
import type { ProjectRecord } from "../../core/types";
import { CoverArt } from "./CoverArt";
import { Badge, Button, cx } from "./Ui";

export type ComparisonSide = "A" | "B";

export function projectTrackIds(project: ProjectRecord): string[] {
	if (project.trackIds && project.trackIds.length > 0) return [...project.trackIds];
	return project.trackId ? [project.trackId] : [];
}

function safeUrl(value: string | undefined): string | null {
	if (!value) return null;
	return safeHttpUrlSchema.safeParse(value).success ? value : null;
}

export interface ComparisonCardProps {
	side: ComparisonSide;
	project: ProjectRecord;
	tracks: readonly TrackInfo[];
	onPrefer: () => void;
	disabled?: boolean;
}

export function ComparisonCard({ side, project, tracks, onPrefer, disabled }: ComparisonCardProps) {
	const [pitchOpen, setPitchOpen] = useState(false);
	const trackMap = new Map(tracks.map((t) => [t.id, t]));
	const projectTracks = projectTrackIds(project)
		.map((id) => trackMap.get(id))
		.filter((t): t is TrackInfo => Boolean(t));
	const tint = projectTracks[0]?.color;
	const demoUrl = safeUrl(project.url);
	const techTags = (project.techTags ?? []).slice(0, 4);
	const description = project.description?.trim();

	return (
		<article className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-sm">
			<div className="relative aspect-[2/1] w-full overflow-hidden bg-subtle sm:aspect-[16/9]">
				<CoverArt
					projectId={project.id}
					title={project.title}
					trackColor={tint}
					imageUrl={project.imageUrl}
					className="absolute inset-0 h-full w-full"
				/>
				<span
					aria-hidden="true"
					className={cx(
						"absolute top-2.5 left-2.5 inline-flex h-8 w-8 items-center justify-center rounded-full font-mono text-sm font-bold shadow-md",
						side === "A" ? "bg-accent text-accent-ink" : "bg-ink text-bg",
					)}
				>
					{side}
				</span>
				<span className="absolute top-2.5 right-2.5 rounded-full border border-line bg-surface/95 px-2.5 py-1 font-mono text-[11px] font-semibold text-ink shadow-sm">
					{project.tableCode ? `Table ${project.tableCode}` : "Table unassigned"}
				</span>
			</div>

			<div className="flex min-w-0 flex-1 flex-col gap-3 p-4 sm:p-5">
				{projectTracks.length > 0 ? (
					<div className="flex flex-wrap items-center gap-1.5">
						{projectTracks.map((t) => (
							<Badge key={t.id} tone="neutral" className="gap-1.5">
								<span
									aria-hidden="true"
									className="inline-block h-2 w-2 shrink-0 rounded-full"
									style={{ backgroundColor: t.color }}
								/>
								<span className="truncate">{t.name}</span>
							</Badge>
						))}
					</div>
				) : null}

				<div className="min-w-0">
					<h2 className="font-display text-lg font-bold leading-snug tracking-tight break-words text-ink sm:text-xl">
						{project.title}
					</h2>
					{project.tagline ? (
						<p className="mt-1 text-sm leading-relaxed text-muted">{project.tagline}</p>
					) : null}
				</div>

				{description ? (
					<div>
						<button
							type="button"
							aria-expanded={pitchOpen}
							onClick={() => setPitchOpen((v) => !v)}
							className="inline-flex min-h-8 items-center gap-1 rounded-md text-xs font-semibold text-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
						>
							{pitchOpen ? "Hide full pitch" : "Show full pitch"}
							{pitchOpen ? (
								<ChevronUp size={14} aria-hidden="true" />
							) : (
								<ChevronDown size={14} aria-hidden="true" />
							)}
						</button>
						{pitchOpen ? (
							<p className="mt-2 max-h-64 overflow-y-auto whitespace-pre-line text-sm leading-relaxed text-ink/90">
								{description}
							</p>
						) : null}
					</div>
				) : null}

				{techTags.length > 0 ? (
					<ul className="flex flex-wrap gap-1.5" aria-label="Tech tags">
						{techTags.map((tag) => (
							<li
								key={tag}
								className="rounded-md border border-line bg-subtle px-1.5 py-0.5 font-mono text-[11px] text-muted"
							>
								{tag}
							</li>
						))}
					</ul>
				) : null}

				<div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-line pt-3 text-xs text-muted">
					<span className="inline-flex min-w-0 items-center gap-1.5">
						<Users size={13} aria-hidden="true" className="shrink-0" />
						<span className="truncate font-medium text-ink">
							{project.teamName?.trim() || "Independent team"}
						</span>
					</span>
					{demoUrl ? (
						<a
							href={demoUrl}
							target="_blank"
							rel="noopener noreferrer nofollow"
							className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md font-semibold text-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
						>
							Live demo
							<ExternalLink size={12} aria-hidden="true" />
						</a>
					) : null}
				</div>

				<Button
					variant="primary"
					onClick={onPrefer}
					disabled={disabled}
					className="min-h-12 w-full py-3 text-base font-semibold"
				>
					Prefer {side}
				</Button>
			</div>
		</article>
	);
}
