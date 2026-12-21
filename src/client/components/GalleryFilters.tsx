/**
 * Gallery filter controls: search + sort + grid/list toolbar, and the
 * horizontally scrollable track pill rail with the organizer-only
 * "Show withdrawn" toggle.
 */
import { Bookmark, LayoutGrid, List, Search, X } from "lucide-react";
import type { ReactNode } from "react";
import type { TrackInfo } from "../../core/api";
import type { SortKey, TrackFilter, ViewMode } from "../lib/galleryModel";
import { SORT_KINDS, SORT_LABELS } from "../lib/galleryModel";
import { cx, FOCUS_RING, Input, Select } from "./Ui";

export interface GalleryToolbarProps {
	query: string;
	onQueryChange: (value: string) => void;
	sort: SortKey;
	onSortChange: (sort: SortKey) => void;
	view: ViewMode;
	onViewChange: (view: ViewMode) => void;
}

export function GalleryToolbar(props: GalleryToolbarProps) {
	const { query, onQueryChange, sort, onSortChange, view, onViewChange } = props;
	return (
		<div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
			<div className="relative w-full min-w-0 lg:w-auto lg:max-w-md lg:flex-1">
				<Search
					size={15}
					aria-hidden="true"
					className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint"
				/>
				<Input
					type="search"
					value={query}
					onChange={(e) => onQueryChange(e.target.value)}
					placeholder="Search projects, teams, tech, table…"
					aria-label="Search projects"
					className="pl-9 pr-9 [&::-webkit-search-cancel-button]:hidden"
				/>
				{query ? (
					<button
						type="button"
						aria-label="Clear search"
						onClick={() => onQueryChange("")}
						className={cx(
							"absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-faint hover:bg-subtle hover:text-ink",
							FOCUS_RING,
						)}
					>
						<X size={14} aria-hidden="true" />
					</button>
				) : null}
			</div>

			<div className="flex shrink-0 flex-nowrap items-center justify-end gap-2">
				<label className="sr-only" htmlFor="gallery-sort">
					Sort projects
				</label>
				<Select
					id="gallery-sort"
					value={sort}
					onChange={(e) => onSortChange(e.target.value as SortKey)}
					className="w-auto min-w-[164px] flex-1 text-xs sm:flex-none sm:text-sm"
				>
					{SORT_KINDS.map((key) => (
						<option key={key} value={key}>
							Sort: {SORT_LABELS[key]}
						</option>
					))}
				</Select>

				<fieldset className="m-0 flex shrink-0 items-center rounded-lg border border-line bg-surface p-0.5">
					<legend className="sr-only">Project layout</legend>
					{(["grid", "list"] as const).map((mode) => {
						const active = view === mode;
						return (
							<button
								key={mode}
								type="button"
								aria-pressed={active}
								aria-label={mode === "grid" ? "Grid view" : "List view"}
								title={mode === "grid" ? "Grid view" : "List view"}
								onClick={() => onViewChange(mode)}
								className={cx(
									"inline-flex h-7 w-8 items-center justify-center rounded-md transition-colors",
									active ? "bg-subtle text-ink" : "text-faint hover:text-ink",
									FOCUS_RING,
								)}
							>
								{mode === "grid" ? (
									<LayoutGrid size={15} aria-hidden="true" />
								) : (
									<List size={15} aria-hidden="true" />
								)}
							</button>
						);
					})}
				</fieldset>
			</div>
		</div>
	);
}

function FilterPill({
	active,
	onClick,
	children,
}: {
	active: boolean;
	onClick: () => void;
	children: ReactNode;
}) {
	return (
		<button
			type="button"
			aria-pressed={active}
			onClick={onClick}
			className={cx(
				"inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors",
				active
					? "border-accent/40 bg-accent-soft text-accent"
					: "border-line bg-surface text-muted hover:bg-subtle hover:text-ink",
				FOCUS_RING,
			)}
		>
			{children}
		</button>
	);
}

export interface TrackFilterRailProps {
	tracks: readonly TrackInfo[];
	trackFilter: TrackFilter;
	onTrackFilterChange: (next: TrackFilter | ((current: TrackFilter) => TrackFilter)) => void;
	baseCount: number;
	trackCounts: ReadonlyMap<string, number>;
	savedCount: number;
	/** Shown only for organizers when the event has withdrawn projects. */
	withdrawnCount: number;
	showWithdrawn: boolean;
	onShowWithdrawnChange: (value: boolean) => void;
}

export function TrackFilterRail(props: TrackFilterRailProps) {
	const {
		tracks,
		trackFilter,
		onTrackFilterChange,
		baseCount,
		trackCounts,
		savedCount,
		withdrawnCount,
		showWithdrawn,
		onShowWithdrawnChange,
	} = props;
	const toggleTrack = (t: TrackInfo) => {
		const key: TrackFilter = `track:${t.id}`;
		onTrackFilterChange((cur) => (cur === key ? "all" : key));
	};

	return (
		<div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
			<fieldset className="sj-scroll-x -mx-1 m-0 flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto border-0 px-1 pb-1">
				<legend className="sr-only">Filter by track</legend>
				<FilterPill active={trackFilter === "all"} onClick={() => onTrackFilterChange("all")}>
					All
					<span className="font-mono text-[11px]">{baseCount}</span>
				</FilterPill>
				{tracks.map((t) => (
					<FilterPill key={t.id} active={trackFilter === `track:${t.id}`} onClick={() => toggleTrack(t)}>
						<span
							aria-hidden="true"
							className="h-2 w-2 shrink-0 rounded-full"
							style={{ backgroundColor: t.color }}
						/>
						<span className="max-w-[11rem] truncate">{t.name}</span>
						<span className="font-mono text-[11px]">{trackCounts.get(t.id) ?? 0}</span>
					</FilterPill>
				))}
				<FilterPill active={trackFilter === "saved"} onClick={() => onTrackFilterChange("saved")}>
					<Bookmark size={12} aria-hidden="true" />
					Saved
					<span className="font-mono text-[11px]">{savedCount}</span>
				</FilterPill>
			</fieldset>

			{withdrawnCount > 0 ? (
				<label className="inline-flex shrink-0 cursor-pointer items-center gap-2 self-start rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-muted hover:text-ink sm:self-auto">
					<input
						type="checkbox"
						checked={showWithdrawn}
						onChange={(e) => onShowWithdrawnChange(e.target.checked)}
						className={cx("h-3.5 w-3.5 accent-[var(--accent)]", FOCUS_RING)}
					/>
					Show withdrawn
					<span className="font-mono text-[11px] text-faint">{withdrawnCount}</span>
				</label>
			) : null}
		</div>
	);
}
