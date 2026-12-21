/**
 * useTheme — resolves light/dark/system theme state, applies it to <html> and
 * follows OS changes while "system" is selected.
 */
import { useEffect, useState } from "react";
import {
	applyTheme,
	getInitialTheme,
	type ResolvedTheme,
	resolveTheme,
	type ThemeMode,
	toggleTheme,
	watchSystemTheme,
} from "./theme";

export interface ThemeControls {
	themeMode: ThemeMode;
	resolvedTheme: ResolvedTheme;
	toggle: () => void;
}

export function useTheme(): ThemeControls {
	const [themeMode, setThemeMode] = useState<ThemeMode>(() => getInitialTheme());
	const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() =>
		applyTheme(getInitialTheme()),
	);

	useEffect(() => {
		setResolvedTheme(applyTheme(themeMode));
		return watchSystemTheme(themeMode, () => setResolvedTheme(applyTheme(themeMode)));
	}, [themeMode]);

	const toggle = () => {
		const next = toggleTheme(themeMode);
		setThemeMode(next);
		setResolvedTheme(resolveTheme(next));
	};

	return { themeMode, resolvedTheme, toggle };
}
