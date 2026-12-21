/**
 * QrCodeSvg — crisp inline SVG QR code generated locally with `uqr` (zero
 * network / CDN calls, strict-CSP friendly, no Node polyfills).
 *
 * Dark-mode scanning rule: the plate is ALWAYS solid `#FFFFFF` and the modules
 * are ALWAYS `#111210`, regardless of `[data-theme="dark"]`. Inverted or
 * low-contrast QR codes fail on many phone cameras, so never theme these.
 */
import { useMemo } from "react";
import { encode } from "uqr";
import { cx } from "./Ui";

/** Fixed physical colors — intentionally NOT theme tokens. */
export const QR_PLATE_COLOR = "#FFFFFF";
export const QR_MODULE_COLOR = "#111210";
/** Quiet zone around the matrix, in modules (4 is the QR spec minimum). */
export const QR_QUIET_ZONE = 4;

export interface QrCodeSvgProps {
	/** Text to encode (typically the full invite URL). */
	value: string;
	/** Descriptive accessible label for the image role. */
	label?: string;
	ecc?: "L" | "M" | "Q" | "H";
	className?: string;
}

export function QrCodeSvg({ value, label, ecc = "M", className }: QrCodeSvgProps) {
	const qr = useMemo(() => {
		if (!value) return null;
		try {
			const result = encode(value, { ecc, border: 0 });
			return { data: result.data, size: result.size };
		} catch {
			return null;
		}
	}, [value, ecc]);

	if (!qr || qr.size <= 0) return null;

	const dim = qr.size + QR_QUIET_ZONE * 2;
	let path = "";
	for (let y = 0; y < qr.size; y++) {
		const row = qr.data[y];
		if (!row) continue;
		for (let x = 0; x < qr.size; x++) {
			if (row[x]) {
				path += `M${x + QR_QUIET_ZONE} ${y + QR_QUIET_ZONE}h1v1h-1z`;
			}
		}
	}

	const description = label ?? "QR code";
	return (
		<svg
			role="img"
			aria-label={description}
			viewBox={`0 0 ${dim} ${dim}`}
			shapeRendering="crispEdges"
			focusable="false"
			className={cx("block h-auto w-full rounded-lg", className)}
		>
			<title>{description}</title>
			{/* White quiet-zone plate — always light, even in dark mode. */}
			<rect x={0} y={0} width={dim} height={dim} rx={1.5} fill={QR_PLATE_COLOR} />
			<path d={path} fill={QR_MODULE_COLOR} />
		</svg>
	);
}
