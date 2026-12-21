/**
 * FastVoteTable — resolves diagnostics fast-vote comparison ids to judge and
 * project names using the loaded comparison history, judge list and projects.
 * Shows the first 50 rows; fast votes are decisive votes under 10 seconds.
 */
import type { SanitizedJudge } from "../../../core/api";
import type { ComparisonRecord, DiagnosticsReport, ProjectRecord } from "../../../core/types";
import { formatDurationSec } from "../../lib/organizerModel";
import { Badge, type Tone } from "../Ui";

const MAX_ROWS = 50;

const DECISION_LABEL: Record<ComparisonRecord["decision"], string> = {
	win_a: "A wins",
	win_b: "B wins",
	tie: "Tie",
	skip: "Skip",
	coi: "COI",
};

const DECISION_TONE: Record<ComparisonRecord["decision"], Tone> = {
	win_a: "info",
	win_b: "info",
	tie: "neutral",
	skip: "neutral",
	coi: "warn",
};

function formatLogged(iso: string | undefined): string {
	if (!iso) return "—";
	return iso
		.replace("T", " ")
		.replace(/\.\d+Z?$/, "")
		.replace(/Z$/, "");
}

export interface FastVoteTableProps {
	report: DiagnosticsReport;
	comparisons: readonly ComparisonRecord[];
	judges: readonly SanitizedJudge[];
	projects: ReadonlyMap<string, ProjectRecord>;
}

export function FastVoteTable({ report, comparisons, judges, projects }: FastVoteTableProps) {
	const { total, comparisonIds } = report.fastVotes;
	if (total === 0 && comparisonIds.length === 0) {
		return (
			<p className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">
				No decisive votes under 10 seconds were logged. Fast votes are flagged as a prompt to review,
				not as proof of poor judging.
			</p>
		);
	}

	const comparisonById = new Map(comparisons.map((c) => [c.id, c] as const));
	const judgeName = new Map(judges.map((j) => [j.id, j.name] as const));
	const projectLabel = (id: string): string => {
		const project = projects.get(id);
		if (!project) return id;
		return project.tableCode ? `${project.title} (${project.tableCode})` : project.title;
	};

	const rows = comparisonIds.slice(0, MAX_ROWS).map((id) => ({ id, comp: comparisonById.get(id) }));

	return (
		<div>
			{comparisonIds.length === 0 ? (
				<p className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">
					The analyzer reported {total} fast {total === 1 ? "vote" : "votes"} but returned no comparison
					ids to resolve.
				</p>
			) : (
				<div className="sj-scroll-x overflow-x-auto rounded-lg border border-line">
					<table className="w-full min-w-[44rem] border-collapse text-sm">
						<caption className="sr-only">
							Fast decisive votes under 10 seconds, with judge, matchup, decision, duration and timestamp.
						</caption>
						<thead>
							<tr className="border-b border-line bg-subtle/50 text-left text-[11px] uppercase tracking-[0.08em] text-faint">
								<th scope="col" className="px-3 py-2 font-semibold">
									Judge
								</th>
								<th scope="col" className="px-3 py-2 font-semibold">
									Matchup
								</th>
								<th scope="col" className="px-3 py-2 font-semibold">
									Decision
								</th>
								<th scope="col" className="px-3 py-2 text-right font-semibold">
									Duration
								</th>
								<th scope="col" className="px-3 py-2 font-semibold">
									Logged
								</th>
							</tr>
						</thead>
						<tbody>
							{rows.map(({ id, comp }) => {
								if (!comp) {
									return (
										<tr key={id} className="border-b border-line last:border-b-0">
											<td className="px-3 py-2.5 text-xs text-faint">—</td>
											<td className="px-3 py-2.5 text-xs text-muted" colSpan={4}>
												Comparison <span className="font-mono">{id}</span> is not in the loaded comparison
												history.
											</td>
										</tr>
									);
								}
								return (
									<tr key={id} className="border-b border-line align-top last:border-b-0">
										<td className="whitespace-nowrap px-3 py-2.5">
											<p className="text-sm font-medium text-ink">
												{judgeName.get(comp.judgeId) ?? comp.judgeId}
											</p>
											<p className="font-mono text-[10px] text-faint">{comp.judgeId}</p>
										</td>
										<td className="px-3 py-2.5 text-xs leading-relaxed text-ink">
											<span>{projectLabel(comp.projectAId)}</span>
											<span className="mx-1 text-faint">vs</span>
											<span>{projectLabel(comp.projectBId)}</span>
										</td>
										<td className="whitespace-nowrap px-3 py-2.5">
											<Badge tone={DECISION_TONE[comp.decision]}>{DECISION_LABEL[comp.decision]}</Badge>
										</td>
										<td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs tabular-nums text-ink">
											{formatDurationSec(comp.durationMs)}
										</td>
										<td
											className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-muted"
											title={comp.createdAt ?? undefined}
										>
											{formatLogged(comp.createdAt)}
										</td>
									</tr>
								);
							})}
						</tbody>
					</table>
				</div>
			)}
			<p className="mt-2 text-[11px] text-muted">
				Fast votes are decisive votes faster than 10 seconds (<code>durationMs &lt; 10000</code>).
				{comparisonIds.length > MAX_ROWS
					? ` Showing the first ${MAX_ROWS} of ${comparisonIds.length} flagged comparisons.`
					: ""}
			</p>
		</div>
	);
}
