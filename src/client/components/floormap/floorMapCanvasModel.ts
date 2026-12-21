/**
 * Pure-ish drawing helpers for the Floor Map SVG canvas: zone colour mapping
 * (semantic tokens, or the track hex at low opacity) and client → SVG point
 * conversion via `getScreenCTM().inverse()`. Kept out of the React component
 * so the canvas file stays small.
 */
import type { FloorZone, TrackInfo } from "../../../core/api";

export interface ZoneStyle {
	fill: string;
	fillOpacity: number;
	stroke: string;
	strokeOpacity: number;
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

const ZONE_STYLES: Record<string, ZoneStyle> = {
	stage: { fill: "var(--accent-soft)", fillOpacity: 1, stroke: "var(--accent)", strokeOpacity: 0.5 },
	"check-in": {
		fill: "var(--info-soft)",
		fillOpacity: 1,
		stroke: "var(--info)",
		strokeOpacity: 0.5,
	},
	food: { fill: "var(--warn-soft)", fillOpacity: 1, stroke: "var(--warn)", strokeOpacity: 0.5 },
	other: {
		fill: "var(--surface-subtle)",
		fillOpacity: 1,
		stroke: "var(--border-strong)",
		strokeOpacity: 0.8,
	},
};

const OTHER_ZONE: ZoneStyle = ZONE_STYLES.other as ZoneStyle;

/** Resolves a zone's fill/stroke: semantic tokens for shared spaces, track hex for aisles. */
export function zoneStyle(zone: FloorZone, tracks: readonly TrackInfo[]): ZoneStyle {
	const preset = ZONE_STYLES[zone.kind];
	if (preset) return preset;
	const track = zone.trackId ? tracks.find((t) => t.id === zone.trackId) : undefined;
	if (track && HEX_RE.test(track.color)) {
		return { fill: track.color, fillOpacity: 0.12, stroke: track.color, strokeOpacity: 0.6 };
	}
	return OTHER_ZONE;
}

/** Converts viewport (client) coordinates into the SVG's own viewBox units. */
export function clientToSvg(
	svg: SVGSVGElement | null,
	clientX: number,
	clientY: number,
): { x: number; y: number } | null {
	if (!svg) return null;
	const ctm = svg.getScreenCTM();
	if (!ctm) return null;
	const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
	if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return null;
	return { x: pt.x, y: pt.y };
}

/** Approximate pill width for a table-code label at 11.5px bold monospace. */
export function pillWidth(label: string): number {
	return Math.max(30, Math.round(label.length * 7.6 + 14));
}
