/**
 * PrintTableTents — QR table tents for the Print Center. Track filter + Print
 * button, natural table-code ordering, withdrawn projects excluded, two tents
 * per sheet with a dashed fold guide. QR plates stay white in every theme.
 */
import { Printer, QrCode } from "lucide-react";
import { useMemo, useState } from "react";
import type { TrackInfo } from "../../../core/api";
import type { ProjectRecord } from "../../../core/types";
import { trackIdsOf } from "../../lib/galleryModel";
import { absoluteProjectUrl, displayUrl, filterPrintableProjects } from "../../lib/printModel";
import { QrCodeSvg } from "../QrCodeSvg";
import { Button, EmptyState, Select } from "../Ui";

export interface PrintTableTentsProps {
	slug: string;
	eventName: string;
	tracks: readonly TrackInfo[];
	projects: readonly ProjectRecord[];
}

interface TentItem {
	project: ProjectRecord;
	url: string;
	tableTracks: TrackInfo[];
}

function TentCard({ item, eventName }: { item: TentItem; eventName: string }) {
	const { project, url, tableTracks } = item;
	const tableCode = project.tableCode?.trim() || "unassigned";
	return (
		<article className="sj-print-card sj-paper flex flex-col items-center rounded-lg border px-4 py-5 text-center">
			<p className="sj-paper-kicker text-[10px]">{eventName}</p>
			<p className="mt-1 font-mono text-4xl font-bold leading-none tracking-tight">
				<span className="mr-1.5 align-baseline text-lg font-semibold">Table</span>
				{tableCode}
			</p>
			<h3 className="mt-2.5 font-display text-lg font-bold leading-snug">{project.title}</h3>
			{project.teamName ? <p className="sj-paper-muted mt-0.5 text-sm">{project.teamName}</p> : null}
			{tableTracks.length > 0 ? (
				<div className="mt-2 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-[11px]">
					{tableTracks.map((t) => (
						<span key={t.id} className="sj-paper-muted inline-flex items-center gap-1">
							<span
								aria-hidden="true"
								className="h-2 w-2 shrink-0 rounded-full"
								style={{ backgroundColor: t.color }}
							/>
							{t.name}
						</span>
					))}
				</div>
			) : null}

			<div className="sj-paper-fold mt-4 w-full border-t border-dashed pt-1.5">
				<span className="sj-paper-faint text-[9px] font-medium uppercase tracking-[0.22em]">
					fold here
				</span>
			</div>

			<div className="sj-paper-qr mt-3 w-[132px] rounded-lg p-1.5">
				<QrCodeSvg value={url} label={`Scan to view and vote for ${project.title}`} />
			</div>
			<p className="mt-2 text-sm font-semibold">Scan to view &amp; vote</p>
			<p className="sj-paper-muted mt-0.5 max-w-full truncate font-mono text-[10px]">
				{displayUrl(url)}
			</p>
		</article>
	);
}

export function PrintTableTents({ slug, eventName, tracks, projects }: PrintTableTentsProps) {
	const [trackFilter, setTrackFilter] = useState<string>("all");
	const origin = typeof window === "undefined" ? "" : window.location.origin;

	const items = useMemo<TentItem[]>(() => {
		const trackById = new Map(tracks.map((t) => [t.id, t]));
		const wanted = trackFilter === "all" ? null : trackFilter;
		return filterPrintableProjects(projects, wanted).map((project) => ({
			project,
			url: absoluteProjectUrl(origin, slug, project.id),
			tableTracks: trackIdsOf(project)
				.map((id) => trackById.get(id))
				.filter((t): t is TrackInfo => Boolean(t)),
		}));
	}, [projects, tracks, trackFilter, origin, slug]);

	// Two tents per printed sheet; each sheet breaks onto its own page.
	const pages = useMemo(() => {
		const out: TentItem[][] = [];
		for (let i = 0; i < items.length; i += 2) out.push(items.slice(i, i + 2));
		return out;
	}, [items]);

	const filteredTrack = trackFilter === "all" ? null : tracks.find((t) => t.id === trackFilter);

	return (
		<div className="space-y-4">
			<div className="sj-no-print flex flex-wrap items-center gap-2">
				<label htmlFor="print-tents-track" className="text-xs font-medium text-ink">
					Track
				</label>
				<Select
					id="print-tents-track"
					value={trackFilter}
					onChange={(e) => setTrackFilter(e.target.value)}
					className="h-9 w-auto min-w-[11rem] text-xs sm:text-sm"
				>
					<option value="all">All tracks</option>
					{tracks.map((t) => (
						<option key={t.id} value={t.id}>
							{t.name}
						</option>
					))}
				</Select>
				<span className="text-xs text-muted">
					<span className="font-mono tabular-nums text-ink">{items.length}</span> table tent
					{items.length === 1 ? "" : "s"}
					{filteredTrack ? ` in ${filteredTrack.name}` : ""} · 2 per page
				</span>
				<Button
					size="sm"
					variant="secondary"
					className="ml-auto"
					disabled={items.length === 0}
					onClick={() => window.print()}
				>
					<Printer size={14} aria-hidden="true" />
					Print
				</Button>
			</div>

			{items.length === 0 ? (
				<EmptyState
					icon={<QrCode size={20} aria-hidden="true" />}
					title="No tables to print"
					description="No active projects match this track yet. Withdrawn projects are left out of table tents."
				/>
			) : (
				<div className="space-y-4">
					{pages.map((page, pageIndex) => (
						<section
							key={`tent-page-${page[0]?.project.id ?? pageIndex}`}
							aria-label={`Tent sheet ${pageIndex + 1} of ${pages.length}`}
							className="sj-print-page sj-print-sheet sj-paper mx-auto w-full max-w-4xl rounded-xl border p-3 shadow-sm sm:p-5"
						>
							<div className="sj-print-tents grid grid-cols-1 gap-3 md:grid-cols-2">
								{page.map((item) => (
									<TentCard key={item.project.id} item={item} eventName={eventName} />
								))}
							</div>
						</section>
					))}
				</div>
			)}
			<p className="sj-no-print text-[11px] leading-relaxed text-faint">
				Each QR code encodes the absolute link to the project page, generated locally in your browser.
				Print at 100% scale on US Letter or A4, then fold each sheet along the dashed guide to stand it
				on the table.
			</p>
		</div>
	);
}
