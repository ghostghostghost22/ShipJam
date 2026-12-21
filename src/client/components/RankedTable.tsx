/**
 * RankedTable — accessible leaderboard table with an active award section and
 * a muted "Withdrawn (excluded from awards)" section underneath. Withdrawn
 * projects never appear in the award ranks.
 */

import type { PartitionedRankings, RankedRow } from "../lib/resultsModel";
import { formatElo, formatProbPct } from "../lib/resultsModel";
import { navigate, projectPath } from "../lib/router";
import { Badge, cx, FOCUS_RING, type Tone } from "./Ui";

const STATUS_LABEL: Record<string, { label: string; tone: Tone }> = {
	locked: { label: "Locked", tone: "ok" },
	close: { label: "Close", tone: "warn" },
	unranked: { label: "Unranked", tone: "neutral" },
};

function ProjectLink({ slug, row }: { slug: string; row: RankedRow }) {
	const href = projectPath(slug, row.entry.projectId);
	const title = row.project?.title ?? row.entry.projectId;
	return (
		<a
			href={href}
			onClick={(e) => {
				if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
				e.preventDefault();
				navigate(href);
			}}
			className={cx("font-medium text-ink hover:text-accent", FOCUS_RING)}
		>
			{title}
		</a>
	);
}

export interface RankedTableProps {
	slug: string;
	rankings: PartitionedRankings;
}

export function RankedTable({ slug, rankings }: RankedTableProps) {
	const { active, withdrawn } = rankings;
	return (
		<div className="space-y-5">
			<div>
				<h3 className="mb-2 font-display text-sm font-semibold text-ink">Award ranking</h3>
				{active.length === 0 ? (
					<p className="rounded-lg border border-dashed border-line-strong bg-surface px-4 py-6 text-center text-sm text-muted">
						No ranked projects yet.
					</p>
				) : (
					<div className="sj-scroll-x overflow-x-auto rounded-lg border border-line">
						<table className="w-full min-w-[40rem] border-collapse text-sm">
							<caption className="sr-only">
								Active projects ranked by Bradley-Terry Elo rating with 95% confidence intervals.
							</caption>
							<thead>
								<tr className="border-b border-line bg-subtle/50 text-left text-[11px] uppercase tracking-[0.08em] text-faint">
									<th scope="col" className="w-14 px-3 py-2 font-semibold">
										Rank
									</th>
									<th scope="col" className="px-3 py-2 font-semibold">
										Project
									</th>
									<th scope="col" className="px-3 py-2 text-right font-semibold">
										Elo (95% CI)
									</th>
									<th scope="col" className="px-3 py-2 text-right font-semibold">
										W–L–T
									</th>
									<th scope="col" className="px-3 py-2 text-right font-semibold">
										P(beats next)
									</th>
									<th scope="col" className="px-3 py-2 font-semibold">
										Status
									</th>
								</tr>
							</thead>
							<tbody>
								{active.map((row) => {
									const e = row.entry;
									const meta = STATUS_LABEL[e.separationStatus] ?? {
										label: e.separationStatus,
										tone: "neutral" as Tone,
									};
									const half = Math.round((e.ciHighElo - e.ciLowElo) / 2);
									return (
										<tr key={e.projectId} className="border-b border-line last:border-b-0">
											<td className="px-3 py-2 font-mono text-xs font-semibold text-muted">#{row.rank}</td>
											<td className="px-3 py-2">
												<ProjectLink slug={slug} row={row} />
												<p className="font-mono text-[11px] text-faint">
													{row.project?.tableCode ? `Table ${row.project.tableCode}` : "Table unassigned"}
												</p>
											</td>
											<td className="whitespace-nowrap px-3 py-2 text-right font-mono text-xs tabular-nums text-ink">
												{formatElo(e.ratingElo)}{" "}
												<span className="text-muted">
													({formatElo(e.ciLowElo)}–{formatElo(e.ciHighElo)})
												</span>
												<span className="block text-[10px] text-faint">±{half}</span>
											</td>
											<td className="whitespace-nowrap px-3 py-2 text-right font-mono text-xs tabular-nums text-muted">
												{e.wins}–{e.losses}–{e.ties}
											</td>
											<td className="px-3 py-2 text-right font-mono text-xs tabular-nums text-muted">
												{formatProbPct(e.probBeatsNext)}
											</td>
											<td className="px-3 py-2">
												<Badge tone={meta.tone}>{meta.label}</Badge>
											</td>
										</tr>
									);
								})}
							</tbody>
						</table>
					</div>
				)}
			</div>

			{withdrawn.length > 0 ? (
				<section
					aria-label="Withdrawn projects"
					className="rounded-lg border border-line bg-subtle/30 p-3"
				>
					<h3 className="font-display text-sm font-semibold text-muted">
						Withdrawn (excluded from awards)
					</h3>
					<p className="mt-0.5 text-xs text-muted">
						These projects withdrew from the event. Their results are shown for transparency but they are
						not eligible for ranks or prizes.
					</p>
					<ul className="mt-2.5 space-y-1.5">
						{withdrawn.map((row) => (
							<li
								key={row.entry.projectId}
								className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border border-line bg-surface px-3 py-2 text-xs"
							>
								<span className="min-w-0">
									<span className="mr-2 font-mono text-[11px] text-faint">#{row.rank}</span>
									<ProjectLink slug={slug} row={row} />
									<span className="ml-2 font-mono text-[11px] text-faint">
										{row.project?.tableCode ? `Table ${row.project.tableCode}` : "Table unassigned"}
									</span>
								</span>
								<span className="flex items-center gap-2 font-mono tabular-nums text-muted">
									{formatElo(row.entry.ratingElo)}
									<Badge tone="neutral">Withdrawn</Badge>
								</span>
							</li>
						))}
					</ul>
				</section>
			) : null}
		</div>
	);
}
