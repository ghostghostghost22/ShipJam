/**
 * Deterministic procedural cover art. Zero external stock images:
 * the geometric composition is seeded from `project.id` via the core PRNG
 * and tinted with the project's primary track color.
 */
import { useEffect, useMemo, useState } from "react";
import { createPrng } from "../../core/prng";
import { loadableImageUrl } from "../lib/imageSource";
import { cx } from "./Ui";

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const FALLBACK_TINT = "#9A7B5F";

function hashSeed(input: string): number {
	let h = 0x811c9dc5;
	for (let i = 0; i < input.length; i++) {
		h ^= input.charCodeAt(i);
		h = Math.imul(h, 0x01000193) >>> 0;
	}
	return h >>> 0;
}

type Rng = ReturnType<typeof createPrng>;

interface Shape {
	d: string;
	opacity: number;
	useTint: boolean;
}

/** Builds 6–9 balanced geometric shapes in a 320×180 viewBox. */
function composeShapes(rng: Rng): Shape[] {
	const shapes: Shape[] = [];
	const variant = rng.randInt(3);
	// Soft editorial wash: shapes stay readable but never fight the overlaid
	// table badge or bookmark pill for contrast.
	const opacities = [0.74, 0.62, 0.5, 0.4];

	if (variant === 0) {
		// Architectural blocks + one disc.
		const count = 3 + rng.randInt(2);
		let x = 12 + rng.randInt(30);
		for (let i = 0; i < count; i++) {
			const w = 24 + rng.randInt(58);
			const top = 20 + rng.randInt(50);
			const bottom = 180 - rng.randInt(24);
			const skew = rng.randInt(2) === 0 ? 0 : 8 + rng.randInt(14);
			shapes.push({
				d: `M${x} ${bottom} L${x + skew} ${top} L${x + w + skew} ${top} L${x + w} ${bottom} Z`,
				opacity: opacities[i % opacities.length] as number,
				useTint: true,
			});
			x += w + 14 + rng.randInt(22);
			if (x > 270) break;
		}
		const cx = 90 + rng.randInt(150);
		const cy = 50 + rng.randInt(80);
		const r = 26 + rng.randInt(34);
		shapes.push({ d: circlePath(cx, cy, r), opacity: 0.68, useTint: true });
		shapes.push({ d: circlePath(cx, cy, Math.round(r * 0.52)), opacity: 0.62, useTint: false });
	} else if (variant === 1) {
		// Diagonal shards cutting across the frame.
		const cuts = 3 + rng.randInt(2);
		for (let i = 0; i < cuts; i++) {
			const x0 = 10 + i * 72 + rng.randInt(28);
			const lean = 40 + rng.randInt(64);
			const w = 26 + rng.randInt(40);
			const flip = rng.randInt(2) === 0;
			const top = 4 + rng.randInt(18);
			const bottom = 176 - rng.randInt(16);
			const d = flip
				? `M${x0} ${top} L${x0 + w} ${top} L${x0 + w + lean} ${bottom} L${x0 + lean} ${bottom} Z`
				: `M${x0 + lean} ${top} L${x0 + w + lean} ${top} L${x0 + w} ${bottom} L${x0} ${bottom} Z`;
			shapes.push({ d, opacity: opacities[i % opacities.length] as number, useTint: true });
		}
		const cx = 40 + rng.randInt(240);
		const cy = 30 + rng.randInt(40);
		shapes.push({ d: circlePath(cx, cy, 18 + rng.randInt(20)), opacity: 0.66, useTint: true });
	} else {
		// Concentric arcs + pylon bars.
		const cx = 60 + rng.randInt(200);
		const cy = 150 + rng.randInt(40);
		for (let i = 0; i < 4; i++) {
			const r = 44 + i * 28;
			shapes.push({
				d: `M${cx - r} ${cy} A${r} ${r} 0 0 1 ${cx + r} ${cy}`,
				opacity: (0.78 - i * 0.12) as number,
				useTint: true,
			});
		}
		const bars = 3 + rng.randInt(2);
		for (let i = 0; i < bars; i++) {
			const x = 18 + i * 26 + rng.randInt(8);
			const h = 34 + rng.randInt(84);
			shapes.push({
				d: `M${x} 180 L${x} ${180 - h} L${x + 12} ${180 - h} L${x + 12} 180 Z`,
				opacity: 0.64,
				useTint: true,
			});
		}
	}
	return shapes;
}

function circlePath(cx: number, cy: number, r: number): string {
	return `M${cx - r} ${cy} a${r} ${r} 0 1 0 ${r * 2} 0 a${r} ${r} 0 1 0 ${-r * 2} 0 Z`;
}

function gridPaths(rng: Rng): string {
	const step = 20;
	let d = "";
	for (let x = step; x < 320; x += step) d += `M${x} 0V180`;
	for (let y = step; y < 180; y += step) d += `M0 ${y}H320`;
	// A single highlighted guide line picked deterministically.
	const gx = step * (1 + rng.randInt(14));
	d += `M${gx} 0V180`;
	return d;
}

function dotMatrix(rng: Rng): Array<{ x: number; y: number }> {
	const cols = 4;
	const rows = 3;
	const ox = 232 + rng.randInt(26);
	const oy = 14 + rng.randInt(20);
	const dots: Array<{ x: number; y: number }> = [];
	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			if (rng.next() < 0.18) continue;
			dots.push({ x: ox + c * 12, y: oy + r * 12 });
		}
	}
	return dots;
}

export interface CoverArtProps {
	projectId: string;
	title: string;
	/** Primary track color (hex). Falls back to a warm neutral. */
	trackColor?: string;
	imageUrl?: string;
	className?: string;
}

export function CoverArt({ projectId, title, trackColor, imageUrl, className }: CoverArtProps) {
	// Accepts http(s) and `/api/uploads/events/...` paths; rejects `javascript:` /
	// `data:` and skips never-resolvable placeholder hosts (keeps procedural art).
	const safeUrl = loadableImageUrl(imageUrl);
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		setFailed(false);
	}, [safeUrl]);

	const art = useMemo(() => {
		const rng = createPrng(hashSeed(`shipjam-cover:${projectId}`));
		const tint = trackColor && HEX_COLOR_RE.test(trackColor) ? trackColor : FALLBACK_TINT;
		return {
			tint,
			shapes: composeShapes(rng),
			grid: gridPaths(rng),
			dots: dotMatrix(rng),
			accentBar: 24 + rng.randInt(70),
		};
	}, [projectId, trackColor]);

	const rootClass = cx("relative aspect-[16/9] w-full overflow-hidden bg-subtle", className);

	if (safeUrl && !failed) {
		return (
			<div className={rootClass}>
				<img
					src={safeUrl}
					alt=""
					loading="lazy"
					referrerPolicy="no-referrer"
					className="h-full w-full object-cover"
					onError={() => setFailed(true)}
				/>
			</div>
		);
	}

	return (
		<div className={rootClass}>
			<svg
				viewBox="0 0 320 180"
				preserveAspectRatio="xMidYMid slice"
				className="block h-full w-full"
				role="img"
				aria-label={`Procedural cover art for ${title}`}
			>
				<rect x="0" y="0" width="320" height="180" fill="var(--surface-subtle)" />
				<path d={art.grid} stroke="var(--border)" strokeWidth="1" fill="none" opacity="0.75" />
				<rect x="0" y="0" width={art.accentBar} height="180" fill={art.tint} fillOpacity="0.1" />
				{art.shapes.map((s, i) => (
					<path key={i} d={s.d} fill={s.useTint ? art.tint : "var(--surface)"} fillOpacity={s.opacity} />
				))}
				{art.dots.map((dot, i) => (
					<circle key={i} cx={dot.x} cy={dot.y} r="1.7" fill="var(--text-faint)" opacity="0.55" />
				))}
				<rect
					x="0.5"
					y="0.5"
					width="319"
					height="180"
					fill="none"
					stroke="var(--border)"
					strokeWidth="1"
					opacity="0.6"
				/>
			</svg>
		</div>
	);
}
