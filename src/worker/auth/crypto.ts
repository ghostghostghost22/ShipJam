/**
 * Web Crypto helpers for the Worker (CSPRNG tokens, SHA-256 hashing, PBKDF2 passwords).
 * No Node builtins — runs on workerd.
 */

export const PBKDF2_ITERATIONS = 100_000;
const encoder = new TextEncoder();

export function bytesToBase64(bytes: Uint8Array): string {
	let binary = "";
	for (const b of bytes) binary += String.fromCharCode(b);
	return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array | null {
	try {
		const binary = atob(b64);
		const out = new Uint8Array(binary.length);
		for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
		return out;
	} catch {
		return null;
	}
}

export function bytesToBase64Url(bytes: Uint8Array): string {
	return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function randomBytes(length: number): Uint8Array {
	const out = new Uint8Array(length);
	crypto.getRandomValues(out);
	return out;
}

/** Opaque 32-byte CSPRNG token (base64url, 43 chars). */
export function randomToken(bytes = 32): string {
	return bytesToBase64Url(randomBytes(bytes));
}

/** Short random identifier with a readable prefix, e.g. `prj_AbC...`. */
export function randomId(prefix: string, bytes = 9): string {
	return `${prefix}_${bytesToBase64Url(randomBytes(bytes))}`;
}

export async function sha256Hex(input: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", encoder.encode(input));
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= (a[i] as number) ^ (b[i] as number);
	return diff === 0;
}

async function derivePbkdf2(
	password: string,
	salt: Uint8Array,
	iterations: number,
): Promise<Uint8Array> {
	const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, [
		"deriveBits",
	]);
	const bits = await crypto.subtle.deriveBits(
		{ name: "PBKDF2", hash: "SHA-256", salt: salt as unknown as BufferSource, iterations },
		key,
		256,
	);
	return new Uint8Array(bits);
}

/** Format: pbkdf2_sha256$<iterations>$<saltB64>$<hashB64> */
export async function hashPasswordWithSalt(
	password: string,
	salt: Uint8Array,
	iterations = PBKDF2_ITERATIONS,
): Promise<string> {
	if (salt.length !== 16) throw new Error("PBKDF2 salt must be 16 bytes");
	const hash = await derivePbkdf2(password, salt, iterations);
	return `pbkdf2_sha256$${iterations}$${bytesToBase64(salt)}$${bytesToBase64(hash)}`;
}

export async function hashPassword(
	password: string,
	iterations = PBKDF2_ITERATIONS,
): Promise<string> {
	return hashPasswordWithSalt(password, randomBytes(16), iterations);
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
	const parts = stored.split("$");
	if (parts.length !== 4 || parts[0] !== "pbkdf2_sha256") return false;
	const iterations = Number(parts[1]);
	if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 2_000_000) return false;
	const salt = base64ToBytes(parts[2] as string);
	const expected = base64ToBytes(parts[3] as string);
	if (!salt || !expected || salt.length !== 16 || expected.length !== 32) return false;
	const actual = await derivePbkdf2(password, salt, iterations);
	return timingSafeEqualBytes(actual, expected);
}
