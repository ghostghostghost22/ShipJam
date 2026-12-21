/**
 * FloorMapToolbar + FloorMapUnplaced — organizer-only toolbar (By Track / By
 * Coverage, Edit layout, Snap to grid) and the "Unplaced tables" tray for
 * projects without coordinates. Presentational: all state lives in the page.
 */
import { Move } from "lucide-react";
import type { ProjectRecord } from "../../../core/types";
import type { PinColorMode } from "../../lib/floorMapModel";
import { Button, cx, FOCUS_RING } from "../Ui";

export interface FloorMapToolbarProps {
	colorMode: PinColorMode;
	onColorModeChange: (mode: PinColorMode) => void;
	editLayout: boolean;
	onToggleEditLayout: () => void;
	snapEnabled: boolean;
	onSnapChange: (enabled: boolean) => void;
}

const COLOR_MODES: readonly PinColorMode[] = ["track", "coverage"];

export function FloorMapToolbar({
	colorMode,
	onColorModeChange,
	editLayout,
	onToggleEditLayout,
	snapEnabled,
	onSnapChange,
}: FloorMapToolbarProps) {
	return (
		<div className="flex flex-wrap items-center gap-2">
			<fieldset className="m-0 flex shrink-0 items-center rounded-lg border border-line bg-surface p-0.5">
				<legend className="sr-only">Pin colour mode</legend>
				{COLOR_MODES.map((mode) => {
					const active = colorMode === mode;
					return (
						<button
							key={mode}
							type="button"
							aria-pressed={active}
							onClick={() => onColorModeChange(mode)}
							className={cx(
								"inline-flex h-7 items-center rounded-md px-2.5 text-xs font-medium transition-colors",
								active ? "bg-subtle text-ink" : "text-muted hover:text-ink",
								FOCUS_RING,
							)}
						>
							{mode === "track" ? "By Track" : "By Coverage"}
						</button>
					);
				})}
			</fieldset>
			<Button
				size="sm"
				variant={editLayout ? "primary" : "secondary"}
				className={
					editLayout
						? "bg-[var(--accent)] text-[var(--accent-ink)] ring-1 ring-[var(--accent)] hover:bg-[var(--accent-hover)]"
						: undefined
				}
				aria-pressed={editLayout}
				onClick={onToggleEditLayout}
			>
				<Move size={13} aria-hidden="true" />
				Edit layout
			</Button>
			<label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted">
				<input
					type="checkbox"
					checked={snapEnabled}
					onChange={(e) => onSnapChange(e.target.checked)}
					className={cx("h-3.5 w-3.5 accent-[var(--accent)]", FOCUS_RING)}
				/>
				Snap to grid
			</label>
			{editLayout ? (
				<span className="text-[11px] text-muted">
					Drag a pin, or focus one and use arrow keys to nudge by 20.
				</span>
			) : null}
		</div>
	);
}

export interface FloorMapUnplacedProps {
	projects: readonly ProjectRecord[];
	selectedId: string | null;
	onSelect: (projectId: string) => void;
	editable: boolean;
}

export function FloorMapUnplaced({
	projects,
	selectedId,
	onSelect,
	editable,
}: FloorMapUnplacedProps) {
	if (projects.length === 0) return null;
	return (
		<div className="rounded-xl border border-dashed border-line-strong bg-surface p-3">
			<p className="text-xs font-semibold text-ink">
				Unplaced tables <span className="font-mono text-faint">{projects.length}</span>
			</p>
			<p className="mt-0.5 text-[11px] leading-relaxed text-muted">
				These projects have no map coordinates yet.
				{editable ? " Select one and choose “Place on map” to drop it into a free slot." : ""}
			</p>
			<div className="mt-2 flex flex-wrap gap-1.5">
				{projects.map((p) => (
					<button
						key={p.id}
						type="button"
						aria-pressed={selectedId === p.id}
						onClick={() => onSelect(p.id)}
						className={cx(
							"inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors",
							selectedId === p.id
								? "border-accent/40 bg-accent-soft text-accent"
								: "border-line bg-bg text-muted hover:text-ink",
							FOCUS_RING,
						)}
					>
						<span className="font-mono font-semibold">{p.tableCode?.trim() || "Unassigned"}</span>
						<span className="truncate">{p.title}</span>
					</button>
				))}
			</div>
		</div>
	);
}
