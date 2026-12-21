/**
 * Pure Expo Floor Map geometry + pin colour model. Zero DOM imports so the
 * coordinate maths (clamp / snap / nudge), colour fallbacks and default slot
 * placement run cleanly in Node tests.
 *
 * Room space is 1000 × 600 (matches `FloorLayout`), pins stay inside a 28-unit
 * margin so their table-code pill never clips the room border.
 */
import type { TrackInfo } from "../../core/api";
import type { ProjectRecord } from "../../core/types";
import type { ExposureFlag } from "./organizerModel";

export const ROOM_WIDTH = 1000;
export const ROOM_HEIGHT = 600;
export const GRID_STEP = 20;
/** Pin centre margin from every room edge (keeps the label pill inside the room). */
export const PIN_MARGIN = 28;
export const PIN_MIN_X = PIN_MARGIN;
export const PIN_MAX_X = ROOM_WIDTH - PIN_MARGIN;
export const PIN_MIN_Y = PIN_MARGIN;
export const PIN_MAX_Y = ROOM_HEIGHT - PIN_MARGIN;

/** Neutral warm fallback for projects without a valid track hex. */
export const FALLBACK_PIN_COLOR = "#9A7B5F";

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export interface RoomPoint {
	x: number;
	y: number;
}

export type PinColorMode = "track" | "coverage";
export type NudgeKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

/** Semantic tokens for coverage flags (never raw hex — theme aware). */
export const COVERAGE_PIN_COLORS: Record<ExposureFlag, string> = {
	zero: "var(--alert)",
	low: "var(--warn)",
	ok: "var(--ok)",
};

function safeNumber(value: number, fallback: number): number {
	return Number.isFinite(value) ? value : fallback;
}

/** Clamps a coordinate pair into the pinnable room interior and rounds to integers. */
export function clampRoomCoord(x: number, y: number): RoomPoint {
	const sx = safeNumber(x, ROOM_WIDTH / 2);
	const sy = safeNumber(y, ROOM_HEIGHT / 2);
	return {
		x: Math.min(PIN_MAX_X, Math.max(PIN_MIN_X, Math.round(sx))),
		y: Math.min(PIN_MAX_Y, Math.max(PIN_MIN_Y, Math.round(sy))),
	};
}

function normalizeStep(step: number): number {
	return Number.isFinite(step) && step > 0 ? step : GRID_STEP;
}

/**
 * Snaps a point to the nearest grid intersection (when `enabled`) and clamps it
 * into the room. Disabled snapping still clamps + rounds.
 */
export function snapToGrid(
	x: number,
	y: number,
	step: number = GRID_STEP,
	enabled = true,
): RoomPoint {
	const s = normalizeStep(step);
	const sx = safeNumber(x, ROOM_WIDTH / 2);
	const sy = safeNumber(y, ROOM_HEIGHT / 2);
	const gx = enabled ? Math.round(sx / s) * s : sx;
	const gy = enabled ? Math.round(sy / s) * s : sy;
	return clampRoomCoord(gx, gy);
}

/** Moves a pin by one keyboard nudge (`step` units) in the arrow direction. */
export function nudgePosition(
	x: number,
	y: number,
	key: NudgeKey,
	step: number = GRID_STEP,
): RoomPoint {
	const s = normalizeStep(step);
	const base = clampRoomCoord(x, y);
	let nx = base.x;
	let ny = base.y;
	if (key === "ArrowLeft") nx -= s;
	else if (key === "ArrowRight") nx += s;
	else if (key === "ArrowUp") ny -= s;
	else if (key === "ArrowDown") ny += s;
	return clampRoomCoord(nx, ny);
}

function trackIdsFor(project: Pick<ProjectRecord, "trackId" | "trackIds">): string[] {
	const ids =
		project.trackIds && project.trackIds.length > 0
			? project.trackIds
			: project.trackId
				? [project.trackId]
				: [];
	return [...new Set(ids)];
}

/** First valid primary-track hex for a project, or the warm neutral fallback. */
export function trackColorForProject(
	project: Pick<ProjectRecord, "trackId" | "trackIds">,
	tracks: readonly Pick<TrackInfo, "id" | "color">[],
): string {
	const byId = new Map(tracks.map((t) => [t.id, t]));
	for (const id of trackIdsFor(project)) {
		const color = byId.get(id)?.color;
		if (color && HEX_COLOR_RE.test(color)) return color;
	}
	return FALLBACK_PIN_COLOR;
}

/**
 * Pin colour by mode. `track` uses the project's primary track hex; `coverage`
 * maps an organizer-only exposure flag to `--alert` / `--warn` / `--ok`, then
 * falls back to the track colour when the project has no flag yet.
 */
export function pinColorForProject(
	project: Pick<ProjectRecord, "id" | "trackId" | "trackIds">,
	tracks: readonly Pick<TrackInfo, "id" | "color">[],
	colorMode: PinColorMode,
	exposureFlags?: ReadonlyMap<string, ExposureFlag>,
): string {
	if (colorMode === "coverage") {
		const flag = exposureFlags?.get(project.id);
		if (flag) return COVERAGE_PIN_COLORS[flag];
	}
	return trackColorForProject(project, tracks);
}

/** True when a project carries finite coordinates inside the room (0..1000 × 0..600). */
export function hasMapPosition(project: Pick<ProjectRecord, "mapX" | "mapY">): boolean {
	const { mapX, mapY } = project;
	return (
		typeof mapX === "number" &&
		typeof mapY === "number" &&
		Number.isFinite(mapX) &&
		Number.isFinite(mapY) &&
		mapX >= 0 &&
		mapX <= ROOM_WIDTH &&
		mapY >= 0 &&
		mapY <= ROOM_HEIGHT
	);
}

/** Clamped pin centre for a project, or `null` when it has no usable coordinates. */
export function projectPinPosition(
	project: Pick<ProjectRecord, "mapX" | "mapY">,
): RoomPoint | null {
	if (!hasMapPosition(project)) return null;
	return clampRoomCoord(project.mapX as number, project.mapY as number);
}

const SLOT_COLS = 8;
const SLOT_ROWS = 5;
const SLOT_X0 = 80;
const SLOT_DX = 120;
const SLOT_Y0 = 80;
const SLOT_DY = 110;

/**
 * Deterministic fallback slot for an unplaced table (row-major 8 × 5 grid
 * inside the room). The organizer can drag it anywhere afterwards.
 */
export function defaultSlotPosition(index: number): RoomPoint {
	const i = Number.isFinite(index) && index > 0 ? Math.floor(index) : 0;
	const col = i % SLOT_COLS;
	const row = Math.floor(i / SLOT_COLS) % SLOT_ROWS;
	return clampRoomCoord(SLOT_X0 + col * SLOT_DX, SLOT_Y0 + row * SLOT_DY);
}

/** Pin positions currently on the map (explicit overrides win over stored coordinates). */
export function placedPositions(
	projects: readonly Pick<ProjectRecord, "id" | "mapX" | "mapY">[],
	overrides: Readonly<Record<string, RoomPoint>>,
): RoomPoint[] {
	const out: RoomPoint[] = [];
	for (const p of projects) {
		const pos = overrides[p.id] ?? projectPinPosition(p);
		if (pos) out.push(pos);
	}
	return out;
}

/**
 * First default-grid slot that keeps `minGap` units of breathing room from
 * every already-placed pin. Falls back to slot 0 when the grid is crowded.
 */
export function nextFreePosition(occupied: readonly RoomPoint[], minGap = 56): RoomPoint {
	for (let i = 0; i < SLOT_COLS * SLOT_ROWS; i++) {
		const slot = defaultSlotPosition(i);
		if (occupied.every((o) => Math.hypot(o.x - slot.x, o.y - slot.y) >= minGap)) return slot;
	}
	return defaultSlotPosition(0);
}
