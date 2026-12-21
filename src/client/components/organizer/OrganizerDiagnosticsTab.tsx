/**
 * OrganizerDiagnosticsTab — "Diagnostics": fetches the integrity report plus
 * the comparison history, then lays out the summary strip, judge integrity
 * table, 3-cycle explorer, resolved fast-vote log and a plain-English guide.
 */
import { useEffect, useMemo, useState } from "react";
import type { EventBundle, ShipJamApi } from "../../../core/api";
import { ApiError } from "../../../core/api";
import type { ComparisonRecord, DiagnosticsReport } from "../../../core/types";
import { CycleExplorer } from "./CycleExplorer";
import { DiagnosticsSummaryStrip, JudgeIntegrityTable } from "./DiagnosticsTables";
import { FastVoteTable } from "./FastVoteTable";
import { ErrorRow, LoadingRow, Panel } from "./OrganizerUi";

export interface OrganizerDiagnosticsTabProps {
	slug: string;
	api: ShipJamApi;
	bundle: EventBundle;
}

const GUIDE: Array<{ term: string; text: string }> = [
	{
		term: "Fast votes",
		text:
			"Decisive votes logged in under 10 seconds. They are a prompt to review a pair, not proof of poor judging.",
	},
	{
		term: "Left-pick %",
		text:
			"Share of a judge's decisive picks that chose the project shown on the left (A). The alert fires with at least 6 decisive picks and at least 75% left picks or at most 25% left picks.",
	},
	{
		term: "Consensus",
		text:
			"Share of decisive picks that match the side the current ratings favor. Low values can be legitimate disagreement with the model.",
	},
	{
		term: "Mean log-loss",
		text:
			"How surprising a judge's picks are under the model. Lower is better; about 0.69 matches a coin flip.",
	},
	{
		term: "3-cycles",
		text:
			"Transitivity loops (A beat B, B beat C, C beat A). Global cycles use majority edges across judges; per-judge cycles use one judge's own decisive edges.",
	},
	{
		term: "Exposure",
		text:
			"Active projects with zero effective comparisons, or fewer than half the median, are listed as under-exposed.",
	},
	{
		term: "COI flags",
		text: "Conflict-of-interest recusals. They protect fairness and are expected, not an error.",
	},
];

export function OrganizerDiagnosticsTab({ slug, api, bundle }: OrganizerDiagnosticsTabProps) {
	const [report, setReport] = useState<DiagnosticsReport | null>(null);
	const [comparisons, setComparisons] = useState<ComparisonRecord[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [tick, setTick] = useState(0);

	useEffect(() => {
		let cancelled = false;
		setLoading(true);
		Promise.all([
			api.getDiagnostics(slug),
			api.listComparisons(slug, { limit: 1000, includeSuperseded: true }),
		])
			.then(([nextReport, nextComparisons]) => {
				if (cancelled) return;
				setReport(nextReport);
				setComparisons(nextComparisons);
				setError(null);
			})
			.catch((err) => {
				if (!cancelled) {
					setError(err instanceof ApiError ? err.message : "Could not load diagnostics.");
				}
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [slug, api, bundle.serverVersion, tick]);

	const projectMap = useMemo(
		() => new Map(bundle.projects.map((p) => [p.id, p] as const)),
		[bundle.projects],
	);

	if (!report && loading) return <LoadingRow label="Analyzing judging integrity…" />;
	if (!report && error) return <ErrorRow message={error} onRetry={() => setTick((t) => t + 1)} />;
	if (!report) return null;

	return (
		<div className="space-y-4">
			{error ? <ErrorRow message={error} onRetry={() => setTick((t) => t + 1)} /> : null}

			<Panel
				title="Integrity summary"
				description="Recomputed from active (non-superseded) comparisons, judges and the current ratings."
				actions={loading ? <span className="text-[11px] text-faint">Refreshing…</span> : null}
			>
				<DiagnosticsSummaryStrip report={report} />
			</Panel>

			<Panel
				title="Judge integrity"
				description="Volume, left/right balance, agreement with the model and speed for every judge."
			>
				<JudgeIntegrityTable report={report} judges={bundle.judges} />
			</Panel>

			<CycleExplorer report={report} judges={bundle.judges} projects={projectMap} />

			<Panel
				title="Fast-vote log"
				description={`${report.fastVotes.total} decisive ${report.fastVotes.total === 1 ? "vote" : "votes"} under 10 seconds, resolved to judge and project names from the loaded history.`}
			>
				<FastVoteTable
					report={report}
					comparisons={comparisons}
					judges={bundle.judges}
					projects={projectMap}
				/>
			</Panel>

			<Panel
				title="How to read these diagnostics"
				description="Signals are prompts for a human review — none of them changes a score automatically."
			>
				<dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-xs leading-relaxed sm:grid-cols-2">
					{GUIDE.map((item) => (
						<div key={item.term}>
							<dt className="font-semibold text-ink">{item.term}</dt>
							<dd className="text-muted">{item.text}</dd>
						</div>
					))}
				</dl>
				<p className="mt-3 text-[11px] text-muted">
					Only active comparisons count: undone votes (superseded records) are left out of every metric
					above. A judge&apos;s private COI tags and excluded projects can lower their volume without
					anything being wrong.
				</p>
			</Panel>
		</div>
	);
}
