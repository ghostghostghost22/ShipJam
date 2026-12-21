/**
 * FloorMapCanvas — responsive 1000 × 600 blueprint SVG with labelled zones and
 * table pins. Organizers get Pointer Events dragging (screen → SVG via
 * `getScreenCTM().inverse()`) with optimistic local movement and a single
 * `onCommitPosition` call on drop; focused pins can be nudged with arrow keys.
 */
import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";
import type { FloorZone, TrackInfo } from "../../../core/api";
import type { ProjectRecord } from "../../../core/types";
import {
	clampRoomCoord,
	GRID_STEP,
	nudgePosition,
	ROOM_HEIGHT,
	ROOM_WIDTH,
	snapToGrid,
} from "../../lib/floorMapModel";
import { cx } from "../Ui";
import { clientToSvg, pillWidth, zoneStyle } from "./floorMapCanvasModel";

export interface FloorMapPin {
	project: ProjectRecord;
	/** Clamped pin centre in room coordinates. */
	x: number;
	y: number;
	/** Fill for the pin marker: track hex or a coverage CSS variable. */
	color: string;
	/** Pill label shown above the pin (table code or "Unassigned"). */
	label: string;
}

export interface FloorMapCanvasProps {
	zones: readonly FloorZone[];
	tracks: readonly TrackInfo[];
	pins: readonly FloorMapPin[];
	selectedId: string | null;
	onSelect: (projectId: string | null) => void;
	editable: boolean;
	snapEnabled: boolean;
	onCommitPosition: (projectId: string, pos: { x: number; y: number }) => void;
}

interface DragState {
	projectId: string;
	pointerId: number;
	x: number;
	y: number;
	originX: number;
	originY: number;
	moved: boolean;
}

export function FloorMapCanvas(props: FloorMapCanvasProps) {
	const { zones, tracks, pins, selectedId, onSelect, editable, snapEnabled, onCommitPosition } =
		props;
	const svgRef = useRef<SVGSVGElement | null>(null);
	const [drag, setDrag] = useState<DragState | null>(null);

	const displayed = (pin: FloorMapPin) => {
		if (drag && drag.projectId === pin.project.id) return { x: drag.x, y: drag.y };
		return { x: pin.x, y: pin.y };
	};

	const handlePinPointerDown = (e: PointerEvent<SVGGElement>, pin: FloorMapPin) => {
		if (e.button !== 0 && e.pointerType === "mouse") return;
		e.stopPropagation();
		onSelect(pin.project.id);
		if (!editable) return;
		const pos = displayed(pin);
		try {
			e.currentTarget.setPointerCapture(e.pointerId);
		} catch {
			// Capture can fail if the pointer was already released; dragging still works inside the SVG.
		}
		setDrag({
			projectId: pin.project.id,
			pointerId: e.pointerId,
			x: pos.x,
			y: pos.y,
			originX: pin.x,
			originY: pin.y,
			moved: false,
		});
	};

	const handlePinPointerMove = (e: PointerEvent<SVGGElement>, pin: FloorMapPin) => {
		if (!drag || drag.projectId !== pin.project.id || drag.pointerId !== e.pointerId) return;
		const raw = clientToSvg(svgRef.current, e.clientX, e.clientY);
		if (!raw) return;
		const next = snapToGrid(raw.x, raw.y, GRID_STEP, snapEnabled);
		if (next.x === drag.x && next.y === drag.y) return;
		setDrag({ ...drag, x: next.x, y: next.y, moved: true });
	};

	const endDrag = (e: PointerEvent<SVGGElement>, pin: FloorMapPin, commit: boolean) => {
		if (!drag || drag.projectId !== pin.project.id || drag.pointerId !== e.pointerId) return;
		try {
			e.currentTarget.releasePointerCapture(e.pointerId);
		} catch {
			// Already released.
		}
		let final = { x: drag.x, y: drag.y };
		if (commit) {
			const raw = clientToSvg(svgRef.current, e.clientX, e.clientY);
			if (raw) final = snapToGrid(raw.x, raw.y, GRID_STEP, snapEnabled);
		}
		setDrag(null);
		if (!commit) return;
		if (final.x !== drag.originX || final.y !== drag.originY) {
			onCommitPosition(pin.project.id, clampRoomCoord(final.x, final.y));
		}
	};

	const handlePinKeyDown = (e: KeyboardEvent<SVGGElement>, pin: FloorMapPin) => {
		if (e.key === "Enter" || e.key === " ") {
			e.preventDefault();
			onSelect(pin.project.id);
			return;
		}
		if (!editable) return;
		if (
			e.key !== "ArrowLeft" &&
			e.key !== "ArrowRight" &&
			e.key !== "ArrowUp" &&
			e.key !== "ArrowDown"
		) {
			return;
		}
		e.preventDefault();
		const base = displayed(pin);
		const next = nudgePosition(base.x, base.y, e.key, GRID_STEP);
		if (next.x !== base.x || next.y !== base.y) onCommitPosition(pin.project.id, next);
	};

	return (
		<figure className="sj-scroll-x m-0 w-full overflow-x-auto rounded-xl border border-line bg-bg p-1.5 sm:p-2">
			<figcaption className="sr-only">Expo floor map with table pins</figcaption>
			<svg
				ref={svgRef}
				viewBox={`0 0 ${ROOM_WIDTH} ${ROOM_HEIGHT}`}
				className="block h-auto w-full min-w-[620px] touch-manipulation select-none sm:min-w-0"
				onPointerDown={(e) => {
					if (e.target === e.currentTarget) onSelect(null);
				}}
			>
				<title>Expo floor map with table pins</title>
				<defs>
					<pattern
						id="floor-map-grid"
						width={GRID_STEP}
						height={GRID_STEP}
						patternUnits="userSpaceOnUse"
					>
						<path
							d={`M ${GRID_STEP} 0 L 0 0 0 ${GRID_STEP}`}
							fill="none"
							stroke="var(--border)"
							strokeWidth="0.6"
						/>
					</pattern>
				</defs>

				{/* Room floor + 20-unit blueprint grid */}
				<rect
					x="1.5"
					y="1.5"
					width={ROOM_WIDTH - 3}
					height={ROOM_HEIGHT - 3}
					rx="18"
					fill="var(--surface)"
					stroke="var(--border-strong)"
					strokeWidth="2"
				/>
				<rect
					x="2.5"
					y="2.5"
					width={ROOM_WIDTH - 5}
					height={ROOM_HEIGHT - 5}
					rx="17"
					fill="url(#floor-map-grid)"
				/>

				{/* Labelled zones (stage, check-in, food, track aisles) */}
				{zones.map((zone) => {
					const style = zoneStyle(zone, tracks);
					// Aisles hold pins near their top edge, so their label sits at the
					// bottom-left inside the zone; shared spaces (stage, check-in, food)
					// keep their label centred inside the box.
					const isAisle = zone.kind === "track";
					const labelX = isAisle ? zone.x + 12 : zone.x + zone.width / 2;
					const labelY = isAisle ? zone.y + zone.height - 14 : zone.y + zone.height / 2 + 4;
					return (
						<g key={zone.id} pointerEvents="none">
							<rect
								x={zone.x}
								y={zone.y}
								width={zone.width}
								height={zone.height}
								rx="12"
								fill={style.fill}
								fillOpacity={style.fillOpacity}
								stroke={style.stroke}
								strokeOpacity={style.strokeOpacity}
								strokeWidth="1.5"
							/>
							<text
								x={labelX}
								y={labelY}
								textAnchor={isAisle ? "start" : "middle"}
								fontSize="12"
								fontWeight="600"
								fill="var(--text-muted)"
							>
								{zone.label}
							</text>
						</g>
					);
				})}

				{/* Table pins */}
				{pins.map((pin) => {
					const pos = displayed(pin);
					const selected = selectedId === pin.project.id;
					const dragging = drag?.projectId === pin.project.id && drag.moved;
					const w = pillWidth(pin.label);
					return (
						// biome-ignore lint/a11y/useSemanticElements: SVG pins cannot be native <button> elements; role="button" + tabIndex gives keyboard access on the canvas.
						<g
							key={pin.project.id}
							role="button"
							tabIndex={0}
							aria-label={`Table ${pin.label}: ${pin.project.title}${selected ? " (selected)" : ""}${editable ? ". Drag or use arrow keys to move." : ""}`}
							aria-pressed={selected}
							transform={`translate(${pos.x} ${pos.y})`}
							onClick={(e) => {
								e.stopPropagation();
								onSelect(pin.project.id);
							}}
							onPointerDown={(e) => handlePinPointerDown(e, pin)}
							onPointerMove={(e) => handlePinPointerMove(e, pin)}
							onPointerUp={(e) => endDrag(e, pin, true)}
							onPointerCancel={(e) => endDrag(e, pin, false)}
							onFocus={() => onSelect(pin.project.id)}
							onKeyDown={(e) => handlePinKeyDown(e, pin)}
							style={{
								cursor: editable ? (dragging ? "grabbing" : "grab") : "pointer",
								touchAction: editable ? "none" : undefined,
								outline: "none",
							}}
						>
							{selected ? (
								<circle
									r="19"
									fill="none"
									stroke="var(--accent)"
									strokeWidth="2.5"
									strokeDasharray={dragging ? "4 3" : undefined}
								/>
							) : null}
							<circle r="14" fill={pin.color} stroke="var(--surface)" strokeWidth="3" />
							<circle r="4" fill="var(--surface)" fillOpacity="0.9" />
							<g transform="translate(0 -6)">
								<rect
									x={-w / 2}
									y={-37}
									width={w}
									height="19"
									rx="6"
									fill="var(--surface)"
									stroke={selected ? "var(--accent)" : "var(--border-strong)"}
									strokeWidth="1.2"
								/>
								<text
									x="0"
									y="-23.5"
									textAnchor="middle"
									fontSize="11.5"
									fontWeight="700"
									fill="var(--text)"
									className={cx("font-mono")}
								>
									{pin.label}
								</text>
							</g>
						</g>
					);
				})}
			</svg>
		</figure>
	);
}
