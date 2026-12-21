/**
 * CycleExplorer — 3-cycle transitivity explorer. Lets the organizer switch
 * between the global majority-edge graph and each judge's own edges, and
 * resolves project ids in each sample to titles and table codes.
 */
import { ArrowRight, Repeat } from "lucide-react";
import { useState } from "react";
import type { SanitizedJudge } from "../../../core/api";
import type { CycleReport, DiagnosticsReport, ProjectRecord } from "../../../core/types";
import { Badge, Select } from "../Ui";
import { Panel } from "./OrganizerUi";

const GLOBAL = "__global__";

export interface CycleExplorerProps {
	report: DiagnosticsReport;
	judges: readonly SanitizedJudge[];
	projects: ReadonlyMap<string, ProjectRecord>;
}

export function CycleExplorer({ report, judges, projects }: CycleExplorerProps) {
	const [source, setSource] = useState<string>(GLOBAL);
	const judgeNames = new Map(judges.map((j) => [j.id, j.name] as const));

	// Fall back to the global graph if the selected judge vanished after a refresh.
	const effective = source === GLOBAL || report.judgeCycles.byJudge[source] ? source : GLOBAL;
	const selected: CycleReport =
		effective === GLOBAL
			? report.globalCycles
			: (report.judgeCycles.byJudge[effective] ?? { totalCount: 0, samples: [] });

	const projectLabel = (id: string): string => {
		const project = projects.get(id);
		if (!project) return id;
		return project.tableCode ? `${project.title} (${project.tableCode})` : project.title;
	};

	const sourceLabel =
		effective === GLOBAL
			? "Global majority edges"
			: `${judgeNames.get(effective) ?? effective} (this judge only)`;

	return (
		<Panel
			title="3-cycle transitivity explorer"
			description="Rock-paper-scissors loops — A beat B, B beat C, C beat A. Pick the global majority-edge graph or one judge's own edges."
			actions={
				<div className="flex w-full items-center gap-1.5 sm:w-auto">
					<label htmlFor="cycle-source" className="sr-only">
						Cycle source
					</label>
					<Select
						id="cycle-source"
						value={effective}
						onChange={(e) => setSource(e.target.value)}
						className="h-8 w-full min-w-0 text-xs sm:w-auto"
					>
						<option value={GLOBAL}>
							Global majority edges — {report.globalCycles.totalCount} cycles
						</option>
						{Object.entries(report.judgeCycles.byJudge).map(([judgeId, cycle]) => (
							<option key={judgeId} value={judgeId}>
								{judgeNames.get(judgeId) ?? judgeId} — {cycle.totalCount} cycles
							</option>
						))}
					</Select>
				</div>
			}
		>
			<div className="mb-2.5 flex flex-wrap items-center gap-2 text-xs text-muted">
				<Badge tone={selected.totalCount > 0 ? "warn" : "ok"}>
					<Repeat size={11} aria-hidden="true" />
					{selected.totalCount === 0 ? "No cycles" : `${selected.totalCount} total`}
				</Badge>
				<span>
					Showing {selected.samples.length} of {selected.totalCount} total cycles in {sourceLabel}.
				</span>
				{selected.totalCount > selected.samples.length ? (
					<span className="text-faint">
						Only the first {selected.samples.length} samples are returned by the analyzer.
					</span>
				) : null}
			</div>

			{selected.samples.length === 0 ? (
				<p className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">
					No 3-cycles detected in this graph
					{selected.totalCount > 0 ? " in the returned samples." : "."}
				</p>
			) : (
				<ol className="space-y-2">
					{selected.samples.map((sample, index) => (
						<li
							key={`${sample.join(">")}-${index}`}
							className="rounded-lg border border-line bg-surface px-3 py-2.5"
						>
							<div className="flex flex-wrap items-start gap-x-2 gap-y-1">
								<span className="mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-warn-soft px-1 font-mono text-[11px] font-semibold text-warn">
									{index + 1}
								</span>
								<div className="min-w-0 flex-1">
									{sample.length === 0 ? (
										<span className="text-sm text-faint">Empty cycle sample</span>
									) : (
										<p className="flex flex-wrap items-center gap-x-1 gap-y-1 text-sm leading-snug">
											{[...sample, sample[0] as string].map((id, step) => {
												const isClosure = step === sample.length;
												return (
													<span key={`${id}-${step}`} className="inline-flex items-center gap-1">
														<span className={isClosure ? "font-medium text-muted" : "font-medium text-ink"}>
															{projectLabel(id)}
														</span>
														{isClosure ? (
															<Badge tone="warn" className="ml-1">
																back to start
															</Badge>
														) : (
															<ArrowRight size={12} className="shrink-0 text-faint" aria-hidden="true" />
														)}
													</span>
												);
											})}
										</p>
									)}
									<p className="mt-1 font-mono text-[11px] text-faint">{sample.join(" → ")}</p>
								</div>
							</div>
						</li>
					))}
				</ol>
			)}
		</Panel>
	);
}
