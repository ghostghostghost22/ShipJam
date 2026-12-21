/**
 * Project card (grid) + compact row (list) used by the Expo Gallery.
 * The title is a real link with a stretched hit area; the bookmark button sits
 * above it (z-10) and stops propagation so bookmarking never opens the drawer.
 */
import { Bookmark, BookmarkCheck } from "lucide-react";
import type { MouseEvent } from "react";
import type { TrackInfo } from "../../core/api";
import { isWithdrawn } from "../../core/matchmaking";
import type { ProjectRecord } from "../../core/types";
import { trackIdsOf } from "../lib/galleryModel";
import { projectPath } from "../lib/router";
import { CoverArt } from "./CoverArt";
import { Badge, cx, FOCUS_RING } from "./Ui";

function trackMap(tracks: readonly TrackInfo[]): Map<string, TrackInfo> {
	return new Map(tracks.map((t) => [t.id, t]));
}

function BookmarkButton({
	bookmarked,
	title,
	onToggle,
	className,
}: {
	bookmarked: boolean;
	title: string;
	onToggle: () => void;
	className?: string;
}) {
	return (
		<button
			type="button"
			aria-pressed={bookmarked}
			aria-label={bookmarked ? `Remove bookmark from ${title}` : `Bookmark ${title}`}
			title={bookmarked ? "Remove bookmark" : "Bookmark"}
			onClick={(e) => {
				e.stopPropagation();
				onToggle();
			}}
			className={cx(
				// No `relative` here: grid cards pass `absolute`, and Tailwind emits
				// `relative` after `absolute` so it would win regardless of class order.
				"z-10 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border shadow-sm backdrop-blur-sm transition-colors",
				bookmarked
					? "border-accent/40 bg-accent-soft text-accent"
					: "border-line-strong/70 bg-surface/95 text-muted hover:bg-surface hover:text-ink",
				FOCUS_RING,
				className,
			)}
		>
			{bookmarked ? (
				<BookmarkCheck size={15} aria-hidden="true" />
			) : (
				<Bookmark size={15} aria-hidden="true" />
			)}
		</button>
	);
}

export interface ProjectCardProps {
	slug: string;
	project: ProjectRecord;
	tracks: readonly TrackInfo[];
	bookmarked: boolean;
	isOwnProject: boolean;
	onOpen: (projectId: string) => void;
	onToggleBookmark: (projectId: string) => void;
}

function useOpenHandler(slug: string, projectId: string, onOpen: (id: string) => void) {
	const href = projectPath(slug, projectId);
	const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
		if (e.defaultPrevented) return;
		// Let modified clicks open a real new tab; plain clicks stay in-app.
		if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
		e.preventDefault();
		onOpen(projectId);
	};
	return { href, onClick };
}

export function ProjectCard(props: ProjectCardProps) {
	const { slug, project, tracks, bookmarked, isOwnProject, onOpen, onToggleBookmark } = props;
	const { href, onClick } = useOpenHandler(slug, project.id, onOpen);
	const map = trackMap(tracks);
	const ids = trackIdsOf(project);
	const projectTracks = ids.map((id) => map.get(id)).filter((t): t is TrackInfo => Boolean(t));
	const shown = projectTracks.slice(0, 2);
	const extraTracks = projectTracks.length - shown.length;
	const withdrawn = isWithdrawn(project);
	const techTags = project.techTags ?? [];
	const shownTags = techTags.slice(0, 3);
	const extraTags = techTags.length - shownTags.length;

	return (
		<article
			className={cx(
				"group relative flex h-full flex-col overflow-hidden rounded-xl border border-line bg-surface transition-[border-color,box-shadow,transform] duration-150 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-md focus-within:border-line-strong motion-reduce:hover:translate-y-0",
				withdrawn && "opacity-75",
			)}
		>
			<div className="relative">
				<CoverArt
					projectId={project.id}
					title={project.title}
					trackColor={projectTracks[0]?.color}
					imageUrl={project.imageUrl}
				/>
				{project.tableCode ? (
					<span className="absolute left-2.5 top-2.5 rounded-md border border-line bg-surface/95 px-1.5 py-0.5 font-mono text-[11px] font-semibold tracking-wide text-ink shadow-sm">
						Table {project.tableCode}
					</span>
				) : null}
				{withdrawn ? (
					<Badge tone="alert" className="absolute bottom-2.5 left-2.5 shadow-sm">
						Withdrawn
					</Badge>
				) : null}
				<BookmarkButton
					bookmarked={bookmarked}
					title={project.title}
					onToggle={() => onToggleBookmark(project.id)}
					className="absolute right-2.5 top-2.5"
				/>
			</div>

			<div className="flex flex-1 flex-col gap-2 p-4">
				<div className="flex min-h-5 flex-wrap items-center gap-1.5">
					{shown.map((t) => (
						<span
							key={t.id}
							className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-bg px-2 py-0.5 text-[11px] font-medium text-muted"
						>
							<span
								aria-hidden="true"
								className="h-1.5 w-1.5 shrink-0 rounded-full"
								style={{ backgroundColor: t.color }}
							/>
							<span className="truncate">{t.name}</span>
						</span>
					))}
					{extraTracks > 0 ? (
						<span className="rounded-full border border-line bg-bg px-2 py-0.5 text-[11px] font-medium text-faint">
							+{extraTracks}
						</span>
					) : null}
					{isOwnProject ? <Badge tone="info">Your project</Badge> : null}
				</div>

				<h3 className="font-display text-[17px] font-semibold leading-snug tracking-tight text-ink">
					<a
						href={href}
						onClick={onClick}
						className={cx(
							"rounded-sm after:absolute after:inset-0 after:z-0 after:content-['']",
							FOCUS_RING,
						)}
					>
						{project.title}
					</a>
				</h3>

				{project.tagline ? (
					<p className="line-clamp-2 text-sm leading-relaxed text-muted">{project.tagline}</p>
				) : (
					<p className="line-clamp-2 text-sm italic leading-relaxed text-faint">No tagline provided.</p>
				)}

				{shownTags.length > 0 ? (
					<div className="mt-auto flex flex-wrap gap-1.5 pt-3">
						{shownTags.map((tag) => (
							<span
								key={tag}
								className="rounded-md bg-subtle px-1.5 py-0.5 font-mono text-[11px] text-muted"
							>
								{tag}
							</span>
						))}
						{extraTags > 0 ? (
							<span className="px-1 py-0.5 font-mono text-[11px] text-faint">+{extraTags}</span>
						) : null}
					</div>
				) : null}
			</div>
		</article>
	);
}

export interface ProjectListRowProps extends ProjectCardProps {}

export function ProjectListRow(props: ProjectCardProps) {
	const { slug, project, tracks, bookmarked, isOwnProject, onOpen, onToggleBookmark } = props;
	const { href, onClick } = useOpenHandler(slug, project.id, onOpen);
	const map = trackMap(tracks);
	const ids = trackIdsOf(project);
	const projectTracks = ids.map((id) => map.get(id)).filter((t): t is TrackInfo => Boolean(t));
	const withdrawn = isWithdrawn(project);

	return (
		<article
			className={cx(
				"group relative flex items-center gap-3 rounded-xl border border-line bg-surface p-2.5 pr-3 transition-[border-color,box-shadow] duration-150 hover:border-line-strong hover:shadow-sm focus-within:border-line-strong",
				withdrawn && "opacity-75",
			)}
		>
			<div className="w-24 shrink-0 overflow-hidden rounded-lg sm:w-32">
				<CoverArt
					projectId={project.id}
					title={project.title}
					trackColor={projectTracks[0]?.color}
					imageUrl={project.imageUrl}
				/>
			</div>
			<div className="min-w-0 flex-1">
				<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
					{project.tableCode ? (
						<span className="font-mono text-[11px] font-semibold tracking-wide text-faint">
							Table {project.tableCode}
						</span>
					) : null}
					{projectTracks.map((t) => (
						<span
							key={t.id}
							className="inline-flex items-center gap-1 text-[11px] font-medium text-muted"
							title={t.name}
						>
							<span
								aria-hidden="true"
								className="h-1.5 w-1.5 rounded-full"
								style={{ backgroundColor: t.color }}
							/>
							<span className="max-w-[7rem] truncate">{t.name}</span>
						</span>
					))}
					{withdrawn ? <Badge tone="alert">Withdrawn</Badge> : null}
					{isOwnProject ? <Badge tone="info">Your project</Badge> : null}
				</div>
				<h3 className="mt-0.5 truncate font-display text-[15px] font-semibold tracking-tight text-ink">
					<a
						href={href}
						onClick={onClick}
						className={cx(
							"rounded-sm after:absolute after:inset-0 after:z-0 after:content-['']",
							FOCUS_RING,
						)}
					>
						{project.title}
					</a>
				</h3>
				{project.tagline ? (
					<p className="truncate text-xs leading-relaxed text-muted">{project.tagline}</p>
				) : null}
			</div>
			<BookmarkButton
				bookmarked={bookmarked}
				title={project.title}
				onToggle={() => onToggleBookmark(project.id)}
			/>
		</article>
	);
}
