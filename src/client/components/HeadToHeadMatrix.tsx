/**
 * HeadToHeadMatrix — pairwise W–L(–T) grid among the top active projects.
 * Caps the default view at the top 8 with a "Show all" toggle; cells are
 * tinted by win rate and carry full tooltips for hover/focus.
 */
import { useMemo, useState } from "react";
import type { ComparisonRecord } from "../../core/types";
import type { RankedRow } from "../lib/resultsModel";
import { buildHeadToHeadMatrix } from "../lib/resultsModel";
import { Button, cx } from "./Ui";

export const MATRIX_DEFAULT_LIMIT = 8;

function shortLabel(title: string, max = 14): string {
	return title.length > max ? `${title.slice(0, max - 1).trimEnd()}…` : title;
}

function cellTint(winRate: number, total: number): string {
	if (total === 0) return "bg-surface text-faint";
	if (winRate > 0.5) return "bg-ok-soft text-ok";
	if (winRate < 0.5) return "bg-alert-soft text-alert";
	return "bg-subtle text-muted";
}

function tallyText(wins: number, losses: number, ties: number): string {
	return ties > 0 ? `${wins}–${losses}–${ties}` : `${wins}–${losses}`;
}

export interface HeadToHeadMatrixProps {
	rows: readonly RankedRow[];
	comparisons: readonly ComparisonRecord[];
}

export function HeadToHeadMatrix({ rows, comparisons }: HeadToHeadMatrixProps) {
	const [showAll, setShowAll] = useState(false);
	const visible = showAll ? rows : rows.slice(0, MATRIX_DEFAULT_LIMIT);
	const ids = useMemo(() => visible.map((r) => r.entry.projectId), [visible]);
	const matrix = useMemo(() => buildHeadToHeadMatrix(ids, comparisons), [ids, comparisons]);

	if (rows.length < 2) return null;

	const titleOf = (row: RankedRow) => row.project?.title ?? row.entry.projectId;

	return (
		<div>
			<div className="sj-scroll-x overflow-x-auto rounded-lg border border-line">
				<table className="w-full border-separate border-spacing-0 text-xs">
					<caption className="sr-only">
						Head-to-head win–loss records between active projects. Each row shows how that project fared
						against the column project.
					</caption>
					<thead>
						<tr>
							<th
								scope="col"
								className="sticky left-0 z-10 min-w-36 border-b border-r border-line bg-surface px-2.5 py-2 text-left font-semibold text-muted"
							>
								Project
							</th>
							{visible.map((col) => (
								<th
									key={col.entry.projectId}
									scope="col"
									title={`#${col.rank} ${titleOf(col)}`}
									className="min-w-14 border-b border-line bg-surface px-1.5 py-2 text-center font-mono text-[11px] font-semibold text-muted"
								>
									<span className="block">#{col.rank}</span>
									<span className="block font-sans text-[10px] font-normal text-faint">
										{shortLabel(titleOf(col), 10)}
									</span>
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{visible.map((row) => {
							const rowId = row.entry.projectId;
							const rowTitle = titleOf(row);
							return (
								<tr key={rowId}>
									<th
										scope="row"
										title={`#${row.rank} ${rowTitle}`}
										className="sticky left-0 z-10 border-b border-r border-line bg-surface px-2.5 py-1.5 text-left font-medium text-ink"
									>
										<span className="mr-1.5 font-mono text-[11px] text-faint">#{row.rank}</span>
										{shortLabel(rowTitle, 18)}
									</th>
									{visible.map((col) => {
										const colId = col.entry.projectId;
										const colTitle = titleOf(col);
										if (colId === rowId) {
											return (
												<td
													key={colId}
													className="border-b border-line bg-subtle/40 px-1.5 py-1.5 text-center text-faint"
													aria-label={`${rowTitle} versus itself`}
												>
													—
												</td>
											);
										}
										const cell = matrix.get(rowId)?.get(colId) ?? {
											wins: 0,
											losses: 0,
											ties: 0,
											total: 0,
											winRate: 0,
										};
										const text = cell.total === 0 ? "·" : tallyText(cell.wins, cell.losses, cell.ties);
										const detail =
											cell.total === 0
												? `${rowTitle} vs ${colTitle}: no matchups yet`
												: `${rowTitle} vs ${colTitle}: ${cell.wins}W–${cell.losses}L–${cell.ties}T (${Math.round(cell.winRate * 100)}% win rate)`;
										return (
											<td
												key={colId}
												title={detail}
												aria-label={detail}
												className={cx(
													"border-b border-line px-1.5 py-1.5 text-center font-mono text-[11px] font-semibold tabular-nums",
													cellTint(cell.winRate, cell.total),
												)}
											>
												{text}
											</td>
										);
									})}
								</tr>
							);
						})}
					</tbody>
				</table>
			</div>

			<div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
				<p>
					Cell = row project&apos;s <span className="font-mono">W–L–T</span> against the column project.
					Superseded, skip and COI records are ignored.
				</p>
				{rows.length > MATRIX_DEFAULT_LIMIT ? (
					<Button size="sm" variant="ghost" onClick={() => setShowAll((v) => !v)}>
						{showAll ? `Show top ${MATRIX_DEFAULT_LIMIT}` : `Show all (${rows.length})`}
					</Button>
				) : null}
			</div>
		</div>
	);
}
