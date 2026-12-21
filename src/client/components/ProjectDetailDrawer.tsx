/**
 * ProjectDetailDrawer — accessible right-side slide-over (full-height sheet on mobile).
 * Esc / backdrop / X close, body scroll lock, focus trap + focus restore to trigger.
 */
import { Bookmark, BookmarkCheck, ExternalLink, Link2, Lock, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef } from "react";
import type { TrackInfo } from "../../core/api";
import { isWithdrawn } from "../../core/matchmaking";
import { safeHttpUrlSchema } from "../../core/schemas";
import type { ProjectRecord } from "../../core/types";
import { trackIdsOf } from "../lib/galleryModel";
import { projectPath } from "../lib/router";
import { CoverArt } from "./CoverArt";
import { Badge, Button, cx, FOCUS_RING } from "./Ui";

const FOCUSABLE_SELECTOR =
	'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function httpUrl(value: string | undefined): string | null {
	if (!value) return null;
	return safeHttpUrlSchema.safeParse(value).success ? value : null;
}

function SectionLabel({ children }: { children: string }) {
	return (
		<h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">
			{children}
		</h3>
	);
}

export interface ProjectDetailDrawerProps {
	slug: string;
	project: ProjectRecord;
	tracks: readonly TrackInfo[];
	isBookmarked: boolean;
	onToggleBookmark: (projectId: string) => void;
	onClose: () => void;
	onToast: (message: string, tone?: "ok" | "alert" | "info") => void;
}

export function ProjectDetailDrawer(props: ProjectDetailDrawerProps) {
	const { slug, project, tracks, isBookmarked, onToggleBookmark, onClose, onToast } = props;
	const titleId = useId();
	const panelRef = useRef<HTMLDivElement>(null);
	const closeRef = useRef<HTMLButtonElement>(null);

	// Body scroll lock + initial focus + restore focus to the trigger on close.
	useEffect(() => {
		const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const prevOverflow = document.body.style.overflow;
		document.body.style.overflow = "hidden";
		(closeRef.current ?? panelRef.current)?.focus({ preventScroll: true });
		return () => {
			document.body.style.overflow = prevOverflow;
			if (previous && document.contains(previous)) previous.focus({ preventScroll: true });
		};
	}, []);

	const handleKeyDown = useCallback(
		(event: KeyboardEvent) => {
			if (event.key === "Escape") {
				event.preventDefault();
				onClose();
				return;
			}
			if (event.key !== "Tab") return;
			const root = panelRef.current;
			if (!root) return;
			const focusables = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
			if (focusables.length === 0) {
				event.preventDefault();
				root.focus();
				return;
			}
			const first = focusables[0] as HTMLElement;
			const last = focusables[focusables.length - 1] as HTMLElement;
			const active = document.activeElement;
			if (event.shiftKey && (active === first || active === root)) {
				event.preventDefault();
				last.focus();
			} else if (!event.shiftKey && active === last) {
				event.preventDefault();
				first.focus();
			}
		},
		[onClose],
	);

	useEffect(() => {
		document.addEventListener("keydown", handleKeyDown);
		return () => document.removeEventListener("keydown", handleKeyDown);
	}, [handleKeyDown]);

	const ids = trackIdsOf(project);
	const projectTracks = tracks.filter((t) => ids.includes(t.id));
	const primaryTrack = projectTracks[0] ?? tracks.find((t) => t.id === project.trackId);
	const withdrawn = isWithdrawn(project);
	const demoUrl = httpUrl(project.url);
	const imageUrl = project.imageUrl;
	const members = project.teamMembers ?? [];
	const techTags = project.techTags ?? [];
	const hasCoiField = project.coiTags !== undefined;

	const copyLink = async () => {
		const path = projectPath(slug, project.id);
		const url = `${window.location.origin}${path}`;
		try {
			await navigator.clipboard.writeText(url);
			onToast("Link copied to clipboard", "ok");
		} catch {
			onToast("Could not copy the link in this browser", "alert");
		}
	};

	return (
		<div className="fixed inset-0 z-50 flex justify-end">
			<button
				type="button"
				aria-label="Close project details"
				tabIndex={-1}
				onClick={onClose}
				className="sj-backdrop-in absolute inset-0 cursor-default bg-black/50"
			/>
			<div
				ref={panelRef}
				role="dialog"
				aria-modal="true"
				aria-labelledby={titleId}
				tabIndex={-1}
				className="sj-drawer-in relative flex h-full w-full max-w-xl flex-col border-l border-line bg-bg shadow-2xl outline-none"
			>
				<div className="flex-1 overflow-y-auto overscroll-contain">
					{/* Cover header */}
					<div className="relative">
						<CoverArt
							projectId={project.id}
							title={project.title}
							trackColor={primaryTrack?.color}
							imageUrl={imageUrl}
						/>
						<button
							ref={closeRef}
							type="button"
							aria-label="Close project details"
							onClick={onClose}
							className={cx(
								"absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface/95 text-ink shadow-sm transition-colors hover:bg-subtle",
								FOCUS_RING,
							)}
						>
							<X size={17} aria-hidden="true" />
						</button>
						{project.tableCode ? (
							<span className="absolute bottom-3 left-3 rounded-md border border-line bg-surface/95 px-2 py-1 font-mono text-xs font-semibold tracking-wide text-ink shadow-sm">
								Table {project.tableCode}
							</span>
						) : null}
						<button
							type="button"
							aria-pressed={isBookmarked}
							aria-label={isBookmarked ? "Remove bookmark" : "Bookmark project"}
							onClick={() => onToggleBookmark(project.id)}
							className={cx(
								"absolute bottom-3 right-3 inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium shadow-sm transition-colors",
								isBookmarked
									? "border-accent/30 bg-accent-soft text-accent"
									: "border-line bg-surface/95 text-muted hover:bg-subtle hover:text-ink",
								FOCUS_RING,
							)}
						>
							{isBookmarked ? (
								<BookmarkCheck size={15} aria-hidden="true" />
							) : (
								<Bookmark size={15} aria-hidden="true" />
							)}
							<span>{isBookmarked ? "Saved" : "Save"}</span>
						</button>
					</div>

					{/* Body */}
					<div className="space-y-6 px-5 py-6 sm:px-7">
						<div className="space-y-3">
							<div className="flex flex-wrap items-center gap-1.5">
								<Badge tone={withdrawn ? "alert" : "ok"}>{withdrawn ? "Withdrawn" : "Active"}</Badge>
								{projectTracks.map((t) => (
									<span
										key={t.id}
										className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs"
									>
										<span
											aria-hidden="true"
											className="h-2 w-2 shrink-0 rounded-full"
											style={{ backgroundColor: t.color }}
										/>
										<span className="truncate font-medium text-ink">{t.name}</span>
										{t.sponsor ? <span className="truncate text-faint">· {t.sponsor}</span> : null}
									</span>
								))}
							</div>

							<h2
								id={titleId}
								className="font-display text-2xl font-bold leading-tight tracking-tight text-ink sm:text-[28px]"
							>
								{project.title}
							</h2>
							{project.tagline ? (
								<p className="text-[15px] leading-relaxed text-muted">{project.tagline}</p>
							) : null}

							<div className="flex flex-wrap items-center gap-2 pt-1">
								{demoUrl ? (
									<a
										href={demoUrl}
										target="_blank"
										rel="noopener noreferrer"
										className={cx(
											"inline-flex h-9 items-center gap-1.5 rounded-lg border border-transparent bg-accent px-3.5 text-sm font-medium text-accent-ink shadow-sm transition-colors hover:bg-accent-hover",
											FOCUS_RING,
										)}
									>
										Live Demo
										<ExternalLink size={14} aria-hidden="true" />
									</a>
								) : null}
								<Button size="md" variant="ghost" onClick={copyLink}>
									<Link2 size={14} aria-hidden="true" />
									Copy link
								</Button>
							</div>
						</div>

						<section>
							<SectionLabel>About this project</SectionLabel>
							{project.description ? (
								<p className="whitespace-pre-line text-sm leading-relaxed text-ink/90">
									{project.description}
								</p>
							) : (
								<p className="text-sm text-faint">No description has been added yet.</p>
							)}
						</section>

						{project.teamName || members.length > 0 ? (
							<section>
								<SectionLabel>Team</SectionLabel>
								{project.teamName ? (
									<p className="text-sm font-semibold text-ink">{project.teamName}</p>
								) : null}
								{members.length > 0 ? (
									<div className="mt-2 flex flex-wrap gap-1.5">
										{members.map((member) => (
											<span
												key={member}
												className="rounded-md border border-line bg-surface px-2 py-1 text-xs text-muted"
											>
												{member}
											</span>
										))}
									</div>
								) : null}
							</section>
						) : null}

						{techTags.length > 0 ? (
							<section>
								<SectionLabel>Tech stack</SectionLabel>
								<div className="flex flex-wrap gap-1.5">
									{techTags.map((tag) => (
										<span
											key={tag}
											className="rounded-md bg-subtle px-2 py-1 font-mono text-[11px] text-muted"
										>
											{tag}
										</span>
									))}
								</div>
							</section>
						) : null}

						{hasCoiField ? (
							<section className="rounded-xl border border-line bg-surface p-4">
								<div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">
									<Lock size={12} aria-hidden="true" />
									COI tags (private)
								</div>
								{(project.coiTags ?? []).length > 0 ? (
									<div className="flex flex-wrap gap-1.5">
										{(project.coiTags ?? []).map((tag) => (
											<span
												key={tag}
												className="rounded-md border border-warn/25 bg-warn-soft px-2 py-1 text-xs font-medium text-warn"
											>
												{tag}
											</span>
										))}
									</div>
								) : (
									<p className="text-xs text-muted">No conflict-of-interest tags on this project.</p>
								)}
								<p className="mt-2 text-[11px] leading-relaxed text-faint">
									Visible only to organizers and the owning team. Judges never see these tags.
								</p>
							</section>
						) : null}
					</div>
				</div>
			</div>
		</div>
	);
}
