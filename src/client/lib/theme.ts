/**
 * Theme persistence + application. `shipjam_theme` holds the user's preference:
 * "light" | "dark" | "system" (default). Applied before React renders (main.tsx).
 */
export type ThemeMode = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "shipjam_theme";

function readStored(): string | null {
	try {
		return globalThis.localStorage?.getItem(THEME_STORAGE_KEY) ?? null;
	} catch {
		return null;
	}
}

function writeStored(mode: ThemeMode): void {
	try {
		globalThis.localStorage?.setItem(THEME_STORAGE_KEY, mode);
	} catch {
		/* storage disabled / quota exceeded: theme still applies for this page view */
	}
}

function prefersDark(): boolean {
	try {
		return globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
	} catch {
		return false;
	}
}

export function getInitialTheme(): ThemeMode {
	const stored = readStored();
	if (stored === "light" || stored === "dark" || stored === "system") return stored;
	return "system";
}

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
	if (mode === "light" || mode === "dark") return mode;
	return prefersDark() ? "dark" : "light";
}

export function applyTheme(mode: ThemeMode): ResolvedTheme {
	const resolved = resolveTheme(mode);
	try {
		const root = globalThis.document?.documentElement;
		if (root) {
			root.dataset.theme = resolved;
			root.style.colorScheme = resolved;
		}
	} catch {
		/* non-DOM environment */
	}
	return resolved;
}

/** Flips between explicit light and dark based on what is currently on screen. */
export function toggleTheme(current: ThemeMode): ThemeMode {
	const next: ThemeMode = resolveTheme(current) === "dark" ? "light" : "dark";
	writeStored(next);
	applyTheme(next);
	return next;
}

export function setTheme(mode: ThemeMode): ThemeMode {
	writeStored(mode);
	applyTheme(mode);
	return mode;
}

/** Calls `onChange` when the OS preference flips while in "system" mode. */
export function watchSystemTheme(mode: ThemeMode, onChange: () => void): () => void {
	if (mode !== "system") return () => {};
	try {
		const mq = globalThis.matchMedia?.("(prefers-color-scheme: dark)");
		if (!mq?.addEventListener) return () => {};
		const handler = () => onChange();
		mq.addEventListener("change", handler);
		return () => mq.removeEventListener("change", handler);
	} catch {
		return () => {};
	}
}
