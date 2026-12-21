/**
 * ExpoGalleryPage — compact editorial hero, real KPI tiles from the bundle,
 * live search / track / saved filters, sort + grid/list toggle, project cards.
 */
import { FolderKanban, Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { EventBundle, SessionInfo } from "../../core/api";
import { isWithdrawn } from "../../core/matchmaking";
import { GalleryToolbar, TrackFilterRail } from "../components/GalleryFilters";
import { ProjectCard, ProjectListRow } from "../components/ProjectCard";
import { Badge, Button, EmptyState } from "../components/Ui";
import type { SortKey, TrackFilter, ViewMode } from "../lib/galleryModel";
import {
	countByTrack,
	matchesQuery,
	searchTerms,
	selectVisibleProjects,
} from "../lib/galleryModel";

function KpiTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
	return (
		<div className="flex h-full min-w-0 flex-col justify-between gap-1 rounded-lg border border-line bg-bg px-3 py-2">
			<p className="truncate text-[10px] font-semibold uppercase leading-4 tracking-[0.1em] text-faint">
				{label}
			</p>
			<p className="font-mono text-lg font-semibold leading-tight tabular-nums text-ink">
				{value}
				{hint ? <span className="ml-1 text-xs font-normal text-faint">{hint}</span> : null}
			</p>
		</div>
	);
}

export interface ExpoGalleryPageProps {
	slug: string;
	bundle: EventBundle;
	session: SessionInfo | null;
	bookmarks: ReadonlySet<string>;
	onToggleBookmark: (projectId: string) => void;
	onOpenProject: (projectId: string) => void;
}

export function ExpoGalleryPage(props: ExpoGalleryPageProps) {
	const { slug, bundle, session, bookmarks, onToggleBookmark, onOpenProject } = props;
	const { event, projects, judges, stats } = bundle;

	const [query, setQuery] = useState("");
	const [trackFilter, setTrackFilter] = useState<TrackFilter>("all");
	const [sort, setSort] = useState<SortKey>("table");
	const [view, setView] = useState<ViewMode>("grid");
	const [showWithdrawn, setShowWithdrawn] = useState(false);

	const isOrganizer = session?.role === "organizer";
	const includeWithdrawn = isOrganizer && showWithdrawn;

	const withdrawnCount = useMemo(() => projects.filter(isWithdrawn).length, [projects]);
	const checkedInCount = useMemo(() => judges.filter((j) => j.checkedIn).length, [judges]);

	// Search + withdrawn visibility first; track pills count against this base set.
	const base = useMemo(() => {
		const terms = searchTerms(query);
		return projects.filter((p) => (includeWithdrawn || !isWithdrawn(p)) && matchesQuery(p, terms));
	}, [projects, query, includeWithdrawn]);
	const trackCounts = useMemo(() => countByTrack(base), [base]);
	const savedCount = useMemo(
		() => base.filter((p) => bookmarks.has(p.id)).length,
		[base, bookmarks],
	);

	const visible = useMemo(
		() =>
			selectVisibleProjects(projects, {
				query,
				includeWithdrawn,
				trackFilter,
				bookmarks,
				sort,
			}),
		[projects, query, includeWithdrawn, trackFilter, bookmarks, sort],
	);

	const filtersActive =
		query.trim() !== "" || trackFilter !== "all" || (isOrganizer && showWithdrawn);
	const clearFilters = () => {
		setQuery("");
		setTrackFilter("all");
		setShowWithdrawn(false);
	};

	return (
		<div>
			{/* ── Hero strip ───────────────────────────────────────────────── */}
			<section className="border-b border-line bg-surface">
				<div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-4 sm:px-6 sm:py-5 lg:flex-row lg:items-end lg:justify-between">
					<div className="min-w-0 max-w-2xl">
						<div className="mb-1.5 flex flex-wrap items-center gap-2">
							<span className="font-mono text-[11px] uppercase tracking-[0.12em] text-faint">
								/{event.slug}
							</span>
							{event.isDemo ? <Badge tone="accent">Demo Event</Badge> : null}
						</div>
						<h1
							className="font-display font-bold leading-[1.08] tracking-tight text-ink"
							style={{ fontSize: "clamp(1.6rem, 3vw, 2.25rem)" }}
						>
							{event.name}
						</h1>
						{event.description ? (
							<p className="mt-1.5 line-clamp-2 max-w-2xl text-sm leading-relaxed text-muted">
								{event.description}
							</p>
						) : null}
					</div>
					<div className="grid shrink-0 grid-cols-2 items-stretch gap-2 sm:grid-cols-4 sm:gap-2.5 lg:w-[30rem]">
						<KpiTile label="Projects" value={String(stats.projectCount)} />
						<KpiTile label="Tracks" value={String(stats.trackCount)} />
						<KpiTile label="Checked In" value={String(checkedInCount)} hint={`/ ${stats.judgeCount}`} />
						<KpiTile label="Comparisons" value={String(stats.comparisonCount)} />
					</div>
				</div>
			</section>

			<div className="mx-auto max-w-7xl space-y-4 px-4 py-5 sm:px-6">
				<GalleryToolbar
					query={query}
					onQueryChange={setQuery}
					sort={sort}
					onSortChange={setSort}
					view={view}
					onViewChange={setView}
				/>

				<TrackFilterRail
					tracks={event.tracks}
					trackFilter={trackFilter}
					onTrackFilterChange={setTrackFilter}
					baseCount={base.length}
					trackCounts={trackCounts}
					savedCount={savedCount}
					withdrawnCount={isOrganizer ? withdrawnCount : 0}
					showWithdrawn={showWithdrawn}
					onShowWithdrawnChange={setShowWithdrawn}
				/>

				<p className="text-xs text-muted" aria-live="polite">
					Showing <span className="font-mono tabular-nums text-ink">{visible.length}</span> of{" "}
					<span className="font-mono tabular-nums text-ink">{projects.length}</span> projects
				</p>

				{/* ── Results ───────────────────────────────────────────────── */}
				{projects.length === 0 ? (
					<EmptyState
						icon={<FolderKanban size={20} aria-hidden="true" />}
						title="No projects yet"
						description="Teams haven't submitted anything to this event so far. Projects will show up here as soon as they do."
					/>
				) : visible.length === 0 ? (
					<EmptyState
						icon={<Search size={20} aria-hidden="true" />}
						title="No projects match your filters"
						description="Try a different search term or track, or clear the filters to see everything."
						action={
							filtersActive ? (
								<Button variant="secondary" size="sm" onClick={clearFilters}>
									Clear filters
								</Button>
							) : undefined
						}
					/>
				) : (
					<div
						className={
							view === "grid"
								? "grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3"
								: "flex flex-col gap-2.5"
						}
					>
						{visible.map((p) => {
							const cardProps = {
								slug,
								project: p,
								tracks: event.tracks,
								bookmarked: bookmarks.has(p.id),
								isOwnProject: session?.teamProjectId === p.id,
								onOpen: onOpenProject,
								onToggleBookmark,
							};
							return view === "grid" ? (
								<ProjectCard key={p.id} {...cardProps} />
							) : (
								<ProjectListRow key={p.id} {...cardProps} />
							);
						})}
					</div>
				)}
			</div>
		</div>
	);
}
