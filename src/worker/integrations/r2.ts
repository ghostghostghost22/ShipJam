/**
 * Optional R2 image upload helpers. Magic-byte detection only: a spoofed
 * Content-Type (SVG, HTML, GIF, executables) is rejected regardless of what
 * the client claims. Storage is inactive unless the `UPLOADS` bucket is bound.
 */

export type ImageMime = "image/png" | "image/jpeg" | "image/webp";
export type ImageExt = "png" | "jpg" | "webp";

export interface DetectedImage {
	mime: ImageMime;
	ext: ImageExt;
}

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const UPLOAD_CSP = "sandbox; default-src 'none'";
export const UPLOAD_CACHE_CONTROL = "public, max-age=31536000, immutable";

const MIME_BY_EXT: Record<ImageExt, ImageMime> = {
	png: "image/png",
	jpg: "image/jpeg",
	webp: "image/webp",
};

/** PNG 89 50 4E 47 0D 0A 1A 0A, JPEG FF D8 FF, WebP RIFF….WEBP. */
export function detectImageMime(bytes: Uint8Array): DetectedImage | null {
	if (
		bytes.length >= 8 &&
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47 &&
		bytes[4] === 0x0d &&
		bytes[5] === 0x0a &&
		bytes[6] === 0x1a &&
		bytes[7] === 0x0a
	) {
		return { mime: "image/png", ext: "png" };
	}
	if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
		return { mime: "image/jpeg", ext: "jpg" };
	}
	if (
		bytes.length >= 12 &&
		bytes[0] === 0x52 &&
		bytes[1] === 0x49 &&
		bytes[2] === 0x46 &&
		bytes[3] === 0x46 &&
		bytes[8] === 0x57 &&
		bytes[9] === 0x45 &&
		bytes[10] === 0x42 &&
		bytes[11] === 0x50
	) {
		return { mime: "image/webp", ext: "webp" };
	}
	return null;
}

export const UPLOAD_KEY_RE =
	/^events\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.(png|jpg|webp)$/;

export function isValidUploadKey(key: string): boolean {
	return UPLOAD_KEY_RE.test(key);
}

/** Verified MIME derived from the validated key extension (never the stored header). */
export function mimeForKey(key: string): ImageMime | null {
	if (!isValidUploadKey(key)) return null;
	const ext = key.slice(key.lastIndexOf(".") + 1) as ImageExt;
	return MIME_BY_EXT[ext] ?? null;
}

/** Browser-facing URL for a stored upload key. */
export function uploadUrlForKey(key: string): string {
	return `/api/uploads/${key}`;
}
