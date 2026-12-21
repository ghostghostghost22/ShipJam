import type { ComparisonRecord, JudgeRecord, ProjectRecord, RatingEntry } from "./types";

const FORMULA_RE = /^[\s]*[=+\-@\t\r]/;

export function neutralizeCsvCell(value: string | number): string {
	if (typeof value === "number") {
		// Finite numbers stay plain numeric (including negative numbers — they are data, not formulas).
		if (!Number.isFinite(value)) return String(value);
		return String(value);
	}
	let out = value;
	if (FORMULA_RE.test(out)) out = `'${out}`;
	// RFC-4180: quote if contains comma, quote, CR, or LF; double internal quotes.
	if (/[",\r\n]/.test(out)) out = `"${out.replace(/"/g, '""')}"`;
	return out;
}

export function escapeMarkdownCell(value: string | number): string {
	return String(value)
		.replace(/\\/g, "\\\\")
		.replace(/\|/g, "\\|")
		.replace(/[\r\n]+/g, " ")
		.trim();
}

function csvRow(cells: Array<string | number>): string {
	return cells.map(neutralizeCsvCell).join(",");
}

export function buildRankingsCsv(
	entries: readonly RatingEntry[],
	projectMap: ReadonlyMap<string, ProjectRecord>,
): string {
	const header = csvRow([
		"rank",
		"project",
		"track",
		"elo",
		"theta",
		"std_error",
		"comparisons",
		"wins",
		"losses",
		"ties",
		"separation",
	]);
	const rows = [...entries]
		.sort((a, b) => a.rank - b.rank)
		.map((e) => {
			const p = projectMap.get(e.projectId);
			return csvRow([
				e.rank,
				p?.title ?? e.projectId,
				p?.trackId ?? "",
				Number(e.ratingElo.toFixed(2)),
				Number(e.theta.toFixed(6)),
				Number(e.stdError.toFixed(6)),
				e.comparisons,
				e.wins,
				e.losses,
				e.ties,
				e.separationStatus,
			]);
		});
	return [header, ...rows].join("\r\n") + "\r\n";
}

export function buildComparisonsCsv(
	comparisons: readonly ComparisonRecord[],
	projectMap: ReadonlyMap<string, ProjectRecord>,
	judgeMap: ReadonlyMap<string, JudgeRecord>,
): string {
	const header = csvRow([
		"id",
		"judge",
		"project_a",
		"project_b",
		"decision",
		"duration_ms",
		"created_at",
	]);
	const rows = comparisons.map((c) =>
		csvRow([
			c.id,
			judgeMap.get(c.judgeId)?.name ?? c.judgeId,
			projectMap.get(c.projectAId)?.title ?? c.projectAId,
			projectMap.get(c.projectBId)?.title ?? c.projectBId,
			c.decision,
			c.durationMs ?? "",
			c.createdAt ?? "",
		]),
	);
	return [header, ...rows].join("\r\n") + "\r\n";
}

export function buildWinnersMarkdown(
	eventTitle: string,
	trackLabel: string,
	entries: readonly RatingEntry[],
	projectMap: ReadonlyMap<string, ProjectRecord>,
): string {
	const lines = [
		`# ${escapeMarkdownCell(eventTitle)} — Winners`,
		"",
		`Track: ${escapeMarkdownCell(trackLabel)}`,
		"",
		"| Rank | Project | Elo | Comparisons |",
		"| --- | --- | --- | --- |",
	];
	for (const e of [...entries].sort((a, b) => a.rank - b.rank)) {
		const p = projectMap.get(e.projectId);
		lines.push(
			`| ${e.rank} | ${escapeMarkdownCell(p?.title ?? e.projectId)} | ${Math.round(e.ratingElo)} | ${e.comparisons} |`,
		);
	}
	return lines.join("\n") + "\n";
}

export type { RatingEntry };
