import { describe, expect, it } from "vitest";
import {
	COVERAGE_PIN_COLORS,
	clampRoomCoord,
	defaultSlotPosition,
	FALLBACK_PIN_COLOR,
	GRID_STEP,
	hasMapPosition,
	nextFreePosition,
	nudgePosition,
	PIN_MAX_X,
	PIN_MAX_Y,
	PIN_MIN_X,
	PIN_MIN_Y,
	pinColorForProject,
	projectPinPosition,
	ROOM_HEIGHT,
	ROOM_WIDTH,
	snapToGrid,
	trackColorForProject,
} from "../../src/client/lib/floorMapModel";
import type { ExposureFlag } from "../../src/client/lib/organizerModel";

const tracks = [
	{ id: "ai", color: "#2B6CB0" },
	{ id: "civic", color: "#0E7490" },
	{ id: "bad", color: "not-a-hex" },
];

describe("clampRoomCoord", () => {
	it("keeps pins inside the room margin and rounds to integers", () => {
		expect(clampRoomCoord(-50, -50)).toEqual({ x: PIN_MIN_X, y: PIN_MIN_Y });
		expect(clampRoomCoord(5000, 5000)).toEqual({ x: PIN_MAX_X, y: PIN_MAX_Y });
		expect(clampRoomCoord(150.4, 349.6)).toEqual({ x: 150, y: 350 });
		expect(PIN_MIN_X).toBe(28);
		expect(PIN_MAX_X).toBe(ROOM_WIDTH - 28);
		expect(PIN_MAX_Y).toBe(ROOM_HEIGHT - 28);
	});

	it("falls back to the room centre for non-finite coordinates", () => {
		expect(clampRoomCoord(Number.NaN, Number.POSITIVE_INFINITY)).toEqual({
			x: ROOM_WIDTH / 2,
			y: ROOM_HEIGHT / 2,
		});
	});
});

describe("snapToGrid", () => {
	it("snaps to the nearest 20-unit intersection when enabled", () => {
		expect(GRID_STEP).toBe(20);
		expect(snapToGrid(91, 149)).toEqual({ x: 100, y: 140 });
		expect(snapToGrid(99, 351)).toEqual({ x: 100, y: 360 });
		expect(snapToGrid(14, 606)).toEqual({ x: PIN_MIN_X, y: PIN_MAX_Y });
		expect(snapToGrid(31, 589)).toEqual({ x: 40, y: PIN_MAX_Y });
	});

	it("clamps and rounds without snapping when disabled", () => {
		expect(snapToGrid(93.6, 147.2, GRID_STEP, false)).toEqual({ x: 94, y: 147 });
		expect(snapToGrid(-10, 9999, GRID_STEP, false)).toEqual({ x: PIN_MIN_X, y: PIN_MAX_Y });
	});

	it("supports a custom step and ignores invalid steps", () => {
		expect(snapToGrid(47, 63, 10)).toEqual({ x: 50, y: 60 });
		expect(snapToGrid(47, 63, 0)).toEqual({ x: 40, y: 60 });
		expect(snapToGrid(47, 63, Number.NaN)).toEqual({ x: 40, y: 60 });
	});
});

describe("nudgePosition", () => {
	it("moves by one grid step per arrow key", () => {
		expect(nudgePosition(100, 100, "ArrowLeft")).toEqual({ x: 80, y: 100 });
		expect(nudgePosition(100, 100, "ArrowRight")).toEqual({ x: 120, y: 100 });
		expect(nudgePosition(100, 100, "ArrowUp")).toEqual({ x: 100, y: 80 });
		expect(nudgePosition(100, 100, "ArrowDown")).toEqual({ x: 100, y: 120 });
	});

	it("clamps at the room edges", () => {
		expect(nudgePosition(PIN_MIN_X, PIN_MIN_Y, "ArrowLeft")).toEqual({ x: PIN_MIN_X, y: PIN_MIN_Y });
		expect(nudgePosition(PIN_MAX_X, PIN_MAX_Y, "ArrowDown")).toEqual({ x: PIN_MAX_X, y: PIN_MAX_Y });
	});
});

describe("pin colours", () => {
	it("uses the first valid track hex and a warm fallback otherwise", () => {
		expect(trackColorForProject({ trackId: "ai" }, tracks)).toBe("#2B6CB0");
		expect(trackColorForProject({ trackId: "bad" }, tracks)).toBe(FALLBACK_PIN_COLOR);
		expect(trackColorForProject({ trackIds: ["missing", "civic"] }, tracks)).toBe("#0E7490");
		expect(trackColorForProject({}, tracks)).toBe(FALLBACK_PIN_COLOR);
	});

	it("switches to semantic coverage tokens only for organizers with flags", () => {
		const flags = new Map<string, ExposureFlag>([
			["p1", "zero"],
			["p2", "low"],
			["p3", "ok"],
		]);
		const base = { trackIds: ["ai"] };
		expect(pinColorForProject({ ...base, id: "p1" }, tracks, "track", flags)).toBe("#2B6CB0");
		expect(pinColorForProject({ ...base, id: "p1" }, tracks, "coverage", flags)).toBe(
			COVERAGE_PIN_COLORS.zero,
		);
		expect(pinColorForProject({ ...base, id: "p2" }, tracks, "coverage", flags)).toBe("var(--warn)");
		expect(pinColorForProject({ ...base, id: "p3" }, tracks, "coverage", flags)).toBe("var(--ok)");
		// No flag yet (or no coverage map) falls back to the track hex.
		expect(pinColorForProject({ ...base, id: "p4" }, tracks, "coverage", flags)).toBe("#2B6CB0");
		expect(pinColorForProject({ ...base, id: "p1" }, tracks, "coverage", undefined)).toBe("#2B6CB0");
	});
});

describe("positions", () => {
	it("treats only finite in-room coordinates as placed", () => {
		expect(hasMapPosition({ mapX: 0, mapY: 0 })).toBe(true);
		expect(hasMapPosition({ mapX: 1000, mapY: 600 })).toBe(true);
		expect(hasMapPosition({ mapX: undefined, mapY: 100 })).toBe(false);
		expect(hasMapPosition({ mapX: Number.NaN, mapY: 100 })).toBe(false);
		expect(hasMapPosition({ mapX: -1, mapY: 100 })).toBe(false);
		expect(hasMapPosition({ mapX: 100, mapY: 601 })).toBe(false);
		expect(hasMapPosition({})).toBe(false);
	});

	it("projectPinPosition returns clamped coordinates or null when unplaced", () => {
		expect(projectPinPosition({ mapX: 190, mapY: 150 })).toEqual({ x: 190, y: 150 });
		expect(projectPinPosition({ mapX: 5, mapY: 599 })).toEqual({ x: PIN_MIN_X, y: PIN_MAX_Y });
		expect(projectPinPosition({ mapX: undefined, mapY: undefined })).toBeNull();
		expect(projectPinPosition({ mapX: 100, mapY: 700 })).toBeNull();
	});

	it("defaultSlotPosition stays in-bounds and deterministic, and nextFreePosition avoids occupied pins", () => {
		const seen = new Set<string>();
		for (let i = 0; i < 40; i++) {
			const slot = defaultSlotPosition(i);
			expect(slot.x).toBeGreaterThanOrEqual(PIN_MIN_X);
			expect(slot.x).toBeLessThanOrEqual(PIN_MAX_X);
			expect(slot.y).toBeGreaterThanOrEqual(PIN_MIN_Y);
			expect(slot.y).toBeLessThanOrEqual(PIN_MAX_Y);
			expect(defaultSlotPosition(i)).toEqual(slot);
			seen.add(`${slot.x},${slot.y}`);
		}
		expect(seen.size).toBe(40);
		expect(defaultSlotPosition(-3)).toEqual(defaultSlotPosition(0));

		const first = defaultSlotPosition(0);
		const second = defaultSlotPosition(1);
		expect(nextFreePosition([])).toEqual(first);
		expect(nextFreePosition([first])).toEqual(second);
		// Everything occupied → still returns a valid in-room slot.
		const all = Array.from({ length: 40 }, (_, i) => defaultSlotPosition(i));
		const fallback = nextFreePosition(all);
		expect(fallback).toEqual(first);
	});
});
