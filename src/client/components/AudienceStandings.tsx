/**
 * AudienceStandings — masked vs live Audience Choice standings. When the API
 * masks standings (non-organizers before results are public/published) it
 * shows a calm "hidden" card with ballot turnout instead of vote counts.
 */
import { EyeOff, Megaphone } from "lucide-react";
import type { ReactNode } from "react";
import type { AudienceSummary } from "../../core/api";
import type { ProjectRecord } from "../../core/types";
import { navigate, projectPath } from "../lib/router";
import { computeBallotPct } from "../lib/voteModel";
import { cx, FOCUS_RING } from "./Ui";

export interface AudienceStandingsProps {
	slug: string;
	summary: AudienceSummary | null;
	projects: readonly ProjectRecord[];
	loading: boolean;
	error: string | null;
}

export function AudienceStandings({
	slug,
	summary,
	projects,
	loading,
	error,
}: AudienceStandingsProps) {
	const projectById = new Map(projects.map((p) => [p.id, p]));

	let body: ReactNode;
	if (!summary && loading) {
		body = (
			<p role="status" className="text-sm text-muted">
				Loading standings…
			</p>
		);
	} else if (!summary) {
		body = (
			<p role="alert" className="text-sm text-alert">
				{error ?? "Could not load audience standings."}
			</p>
		);
	} else if (summary.masked) {
		body = (
			<div className="flex items-start gap-3 rounded-lg border border-line bg-subtle/40 p-4">
				<span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface text-muted">
					<EyeOff size={16} aria-hidden="true" />
				</span>
				<div className="min-w-0">
					<p className="text-sm font-semibold text-ink">Standings are hidden for now</p>
					<p className="mt-0.5 text-sm text-muted">Standings stay hidden until results are published.</p>
					<p className="mt-1.5 text-xs text-muted">
						<span className="font-mono tabular-nums text-ink">{summary.totalBallots}</span> ballots cast
						by <span className="font-mono tabular-nums text-ink">{summary.distinctVoters}</span>{" "}
						{summary.distinctVoters === 1 ? "voter" : "voters"} so far.
					</p>
				</div>
			</div>
		);
	} else if (summary.topProjects.length === 0) {
		body = (
			<p className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">
				No ballots have been cast yet — be the first to vote.
			</p>
		);
	} else {
		const totalPicks = summary.topProjects.reduce((sum, row) => sum + row.votes, 0);
		const maxVotes = Math.max(1, ...summary.topProjects.map((row) => row.votes));
		body = (
			<ol className="space-y-2.5">
				{summary.topProjects.map((row, index) => {
					const project = projectById.get(row.projectId) ?? null;
					const title = project?.title ?? row.projectId;
					const href = projectPath(slug, row.projectId);
					const pct = computeBallotPct(row.votes, totalPicks);
					const width = Math.max(4, Math.round((row.votes / maxVotes) * 100));
					return (
						<li key={row.projectId} className="min-w-0">
							<div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
								<span className="flex min-w-0 items-baseline gap-1.5">
									<span className="font-mono text-[11px] text-faint">#{index + 1}</span>
									<a
										href={href}
										onClick={(e) => {
											if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
											e.preventDefault();
											navigate(href);
										}}
										className={cx("truncate font-medium text-ink hover:text-accent", FOCUS_RING)}
									>
										{title}
									</a>
									{project?.tableCode ? (
										<span className="hidden shrink-0 font-mono text-[11px] text-faint sm:inline">
											Table {project.tableCode}
										</span>
									) : null}
								</span>
								<span className="shrink-0 whitespace-nowrap font-mono text-xs tabular-nums text-muted">
									<span className="font-semibold text-ink">{row.votes}</span>{" "}
									{row.votes === 1 ? "vote" : "votes"} · {pct}%
								</span>
							</div>
							<div className="h-2.5 w-full overflow-hidden rounded-full bg-subtle">
								<div
									className="h-full rounded-full bg-accent transition-[width] duration-300"
									style={{ width: `${width}%` }}
								/>
							</div>
						</li>
					);
				})}
			</ol>
		);
	}

	return (
		<section
			aria-label="Audience Choice standings"
			className="rounded-xl border border-line bg-surface p-3 sm:p-4"
		>
			<div className="mb-3 flex flex-wrap items-center justify-between gap-2">
				<h2 className="inline-flex items-center gap-2 font-display text-base font-semibold text-ink">
					<Megaphone size={16} aria-hidden="true" className="text-accent" />
					Audience Choice standings
				</h2>
				{summary && !summary.masked ? (
					<span className="font-mono text-[11px] tabular-nums text-muted">
						{summary.totalBallots} {summary.totalBallots === 1 ? "ballot" : "ballots"} ·{" "}
						{summary.distinctVoters} {summary.distinctVoters === 1 ? "voter" : "voters"}
					</span>
				) : null}
			</div>
			{body}
		</section>
	);
}
