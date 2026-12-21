/**
 * FloorMapInspector — desktop side panel / mobile bottom card for the selected
 * table pin: cover art, table code, title, tagline, track pills, "Open in Expo"
 * link, and (organizers only) an editable table code + X/Y readout + save.
 */
import { ExternalLink, Loader2, MapPin, Save } from "lucide-react";
import { useState } from "react";
import type { TrackInfo } from "../../../core/api";
import { isWithdrawn } from "../../../core/matchmaking";
import type { ProjectRecord } from "../../../core/types";
import { trackIdsOf } from "../../lib/galleryModel";
import { navigate, projectPath } from "../../lib/router";
import { CoverArt } from "../CoverArt";
import { Badge, Button, cx, FOCUS_RING, Input } from "../Ui";

export interface FloorMapInspectorProps {
	slug: string;
	project: ProjectRecord | null;
	tracks: readonly TrackInfo[];
	/** Displayed pin position (optimistic override applied), or null when unplaced. */
	position: { x: number; y: number } | null;
	/** Organizer: shows the table-code / position panel (read-only until edit layout is on). */
	editable: boolean;
	/** Edit layout toggle is ON — enables the table-code input and save button. */
	editLayout: boolean;
	saving: boolean;
	/** `x`/`y` are null when an unplaced project should be dropped in the next free slot. */
	onSave: (
		projectId: string,
		input: { tableCode: string; x: number | null; y: number | null },
	) => void;
}

function InspectorDetails({
	slug,
	project,
	tracks,
	position,
	editable,
	editLayout,
	saving,
	onSave,
}: Omit<FloorMapInspectorProps, "project"> & { project: ProjectRecord }) {
	const [tableCode, setTableCode] = useState(project.tableCode ?? "");
	const trackById = new Map(tracks.map((t) => [t.id, t]));
	const projectTracks = trackIdsOf(project)
		.map((id) => trackById.get(id))
		.filter((t): t is TrackInfo => Boolean(t));
	const withdrawn = isWithdrawn(project);
	const href = projectPath(slug, project.id);

	const submit = () => {
		onSave(project.id, {
			tableCode: tableCode.trim().slice(0, 16),
			x: position ? position.x : null,
			y: position ? position.y : null,
		});
	};

	return (
		<div className="space-y-3">
			<div className="overflow-hidden rounded-lg border border-line">
				<CoverArt
					projectId={project.id}
					title={project.title}
					trackColor={projectTracks[0]?.color}
					imageUrl={project.imageUrl}
				/>
			</div>

			<div>
				<div className="flex flex-wrap items-center gap-1.5">
					<span className="rounded-md border border-line bg-bg px-1.5 py-0.5 font-mono text-[11px] font-semibold tracking-wide text-ink">
						Table {project.tableCode?.trim() || "unassigned"}
					</span>
					{withdrawn ? <Badge tone="alert">Withdrawn</Badge> : null}
				</div>
				<h2 className="mt-1.5 font-display text-base font-semibold leading-snug tracking-tight text-ink">
					{project.title}
				</h2>
				{project.tagline ? (
					<p className="mt-1 text-xs leading-relaxed text-muted">{project.tagline}</p>
				) : (
					<p className="mt-1 text-xs italic leading-relaxed text-faint">No tagline provided.</p>
				)}
			</div>

			{projectTracks.length > 0 ? (
				<div className="flex flex-wrap gap-1.5">
					{projectTracks.map((t) => (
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
				</div>
			) : null}

			<a
				href={href}
				onClick={(e) => {
					if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
					e.preventDefault();
					navigate(href);
				}}
				className={cx(
					"inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-medium text-ink transition-colors hover:border-line-strong hover:bg-subtle",
					FOCUS_RING,
				)}
			>
				Open in Expo
				<ExternalLink size={14} aria-hidden="true" />
			</a>

			{editable ? (
				<div className="space-y-2.5 rounded-lg border border-line bg-bg p-2.5">
					<div className="flex items-center justify-between gap-2">
						<label
							htmlFor="floor-inspector-table-code"
							className="text-[11px] font-semibold uppercase tracking-[0.08em] text-faint"
						>
							Table code
						</label>
						<span className="font-mono text-[11px] tabular-nums text-muted">
							{position ? `X ${position.x} / Y ${position.y}` : "Not placed on the map yet"}
						</span>
					</div>
					<Input
						id="floor-inspector-table-code"
						value={tableCode}
						maxLength={16}
						placeholder="e.g. A1"
						disabled={!editLayout}
						onChange={(e) => setTableCode(e.target.value)}
						className="h-9 font-mono text-sm disabled:cursor-not-allowed disabled:opacity-60"
					/>
					<Button
						size="sm"
						variant="primary"
						className="w-full"
						disabled={!editLayout || saving}
						onClick={submit}
					>
						{saving ? (
							<Loader2 size={13} aria-hidden="true" className="animate-spin" />
						) : (
							<Save size={13} aria-hidden="true" />
						)}
						{saving ? "Saving…" : position ? "Save position" : "Place on map"}
					</Button>
					<p className="text-[11px] leading-relaxed text-faint">
						{!editLayout
							? "Enable Edit layout to drag or nudge pins."
							: position
								? "Drag the pin or use arrow keys to nudge it 20 units, then save the table code here."
								: "This project has no coordinates yet. Saving places it in the next free slot so you can drag it."}
					</p>
				</div>
			) : null}
		</div>
	);
}

export function FloorMapInspector(props: FloorMapInspectorProps) {
	const { project } = props;
	if (!project) {
		return (
			<aside
				aria-label="Selected table"
				className="rounded-xl border border-dashed border-line-strong bg-surface p-4 text-center"
			>
				<div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-subtle text-muted">
					<MapPin size={18} aria-hidden="true" />
				</div>
				<p className="mt-2 font-display text-sm font-semibold text-ink">No table selected</p>
				<p className="mt-1 text-xs leading-relaxed text-muted">
					Tap a pin on the floor map to preview the project, its table code and track.
				</p>
			</aside>
		);
	}
	return (
		<aside
			aria-label="Selected table"
			className="rounded-xl border border-line bg-surface p-3 sm:p-4"
		>
			<InspectorDetails key={project.id} {...props} project={project} />
		</aside>
	);
}
