/**
 * SimRankComparison — representative final-snapshot table: ground-truth top 10
 * (with show-all toggle) beside Bradley-Terry ranks and raw 1–5 star ranks,
 * each with a delta badge against the true rank. Exact top-3 hits use `--ok`;
 * `|delta| >= 3` is flagged with `--alert`.
 */
import { useState } from "react";
import type { SimAdvantageSummary } from "../../lib/simLabModel";
import { Button, cx } from "../Ui";

const TOP_ROWS = 10;

function projectLabel(projectId: string): string {
	return projectId.replace(/^p/, "Project ");
}

function DeltaBadge({ delta }: { delta: number }) {
	const abs = Math.abs(delta);
	const label = delta === 0 ? "exact" : `${delta > 0 ? "+" : "-"}${abs}`;
	const title =
		delta === 0
			? "Same rank as ground truth"
			: delta < 0
				? `Ranks ${abs} place${abs === 1 ? "" : "s"} higher than ground truth`
				: `Ranks ${abs} place${abs === 1 ? "" : "s"} lower than ground truth`;
	return (
		<span
			title={title}
			className={cx(
				"inline-flex min-w-[2.9rem] justify-center rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums",
				delta === 0
					? "border-ok/30 bg-ok-soft text-ok"
					: abs >= 3
						? "border-alert/30 bg-alert-soft text-alert"
						: "border-warn/30 bg-warn-soft text-warn",
			)}
		>
			{label}
		</span>
	);
}

function HitBadge({
	label,
	hits,
	other,
	total,
}: {
	label: string;
	hits: number;
	other: number;
	total: number;
}) {
	const ahead = hits >= other;
	return (
		<span
			className={cx(
				"inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
				ahead ? "border-ok/30 bg-ok-soft text-ok" : "border-alert/30 bg-alert-soft text-alert",
			)}
		>
			{label}
			<span className="font-mono font-semibold tabular-nums">
				{hits} / {total}
			</span>
		</span>
	);
}

export interface SimRankComparisonProps {
	summary: SimAdvantageSummary;
}

export function SimRankComparison({ summary }: SimRankComparisonProps) {
	const [showAll, setShowAll] = useState(false);
	const rows = summary.snapshotByTrueRank;
	const visible = showAll ? rows : rows.slice(0, TOP_ROWS);
	const total = summary.top3Size;

	return (
		<section className="min-w-0 rounded-xl border border-line bg-surface p-3 sm:p-4">
			<div className="flex flex-wrap items-start justify-between gap-2">
				<div className="min-w-0">
					<h2 className="font-display text-base font-semibold text-ink">
						Rank reconstruction: truth vs methods
					</h2>
					<p className="mt-0.5 text-xs leading-relaxed text-muted">
						Representative snapshot from the last trial. Delta badges compare each method&apos;s rank with
						ground truth (negative = ranked higher).
					</p>
				</div>
				{rows.length > TOP_ROWS ? (
					<Button size="sm" variant="secondary" onClick={() => setShowAll((v) => !v)}>
						{showAll ? `Show top ${TOP_ROWS}` : `Show all (${rows.length})`}
					</Button>
				) : null}
			</div>

			<div className="mt-3 flex flex-wrap items-center gap-2">
				<HitBadge
					label="Bradley-Terry top-3 hits"
					hits={summary.btTop3Hits}
					other={summary.starTop3Hits}
					total={total}
				/>
				<HitBadge
					label="Raw stars top-3 hits"
					hits={summary.starTop3Hits}
					other={summary.btTop3Hits}
					total={total}
				/>
			</div>

			{rows.length === 0 ? (
				<p className="mt-3 rounded-lg border border-dashed border-line px-3 py-6 text-center text-xs text-muted">
					No snapshot rows to compare.
				</p>
			) : (
				<div className="sj-scroll-x mt-3 overflow-x-auto rounded-lg border border-line">
					<table className="w-full min-w-[360px] border-collapse text-left text-xs">
						<thead className="bg-bg">
							<tr className="border-b border-line">
								<th scope="col" className="px-2.5 py-2 font-semibold text-ink">
									Ground truth
								</th>
								<th scope="col" className="px-2.5 py-2 font-semibold text-ink">
									Bradley-Terry
								</th>
								<th scope="col" className="px-2.5 py-2 font-semibold text-ink">
									Raw 1–5 stars
								</th>
							</tr>
						</thead>
						<tbody>
							{visible.map((row) => (
								<tr
									key={row.projectId}
									className={cx(
										"border-b border-line last:border-b-0",
										row.isTrueTop3 ? "bg-ok-soft/50" : "bg-surface",
									)}
								>
									<td className="px-2.5 py-1.5">
										<span className="inline-flex items-center gap-2">
											<span
												className={cx(
													"font-mono text-[11px] tabular-nums",
													row.isTrueTop3 ? "font-semibold text-ok" : "text-faint",
												)}
											>
												#{row.trueRank}
											</span>
											<span className="font-medium text-ink">{projectLabel(row.projectId)}</span>
										</span>
									</td>
									<td className="px-2.5 py-1.5">
										<span className="inline-flex items-center gap-1.5">
											<span className="font-mono tabular-nums text-ink">#{row.btRank}</span>
											<DeltaBadge delta={row.btRank - row.trueRank} />
										</span>
									</td>
									<td className="px-2.5 py-1.5">
										<span className="inline-flex items-center gap-1.5">
											<span className="font-mono tabular-nums text-ink">#{row.starRank}</span>
											<DeltaBadge delta={row.starRank - row.trueRank} />
										</span>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
			<p className="mt-2 text-[11px] leading-relaxed text-faint">
				Highlighted rows are the true top {total}. <span className="text-ok">Green</span> = exact rank
				or leading top-3 hits; <span className="text-alert">red</span> = off by 3+ places or fewer top-3
				hits.
			</p>
		</section>
	);
}
