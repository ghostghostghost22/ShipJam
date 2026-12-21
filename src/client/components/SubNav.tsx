/**
 * SubNav — underline tab bar for event views
 * (Expo | Map | Judge | Team | Vote | Results | Sim Lab | Print | Organizer |
 * Join / Sign in) plus an optional live-sync indicator slot on the right.
 * Horizontally scrollable on narrow screens; the page itself never overflows.
 */
import { type ReactNode, useCallback, useLayoutEffect, useRef } from "react";
import {
	type EventSection,
	galleryPath,
	joinPath,
	judgePath,
	labPath,
	mapPath,
	navigate,
	organizerPath,
	printPath,
	resultsPath,
	teamPath,
	votePath,
} from "../lib/router";
import { cx, FOCUS_RING } from "./Ui";

export interface SubNavProps {
	slug: string;
	section: EventSection | null;
	/** Join / Sign in appears for guests and for public viewers of real events. */
	showJoin: boolean;
	/** Optional live-sync freshness pill rendered on the right. */
	live?: ReactNode;
}

interface Tab {
	key: EventSection;
	label: string;
	href: string;
}

export function SubNav({ slug, section, showJoin, live }: SubNavProps) {
	const tabs: Tab[] = [
		{ key: "expo", label: "Expo", href: galleryPath(slug) },
		{ key: "map", label: "Map", href: mapPath(slug) },
		{ key: "judge", label: "Judge", href: judgePath(slug) },
		{ key: "team", label: "Team", href: teamPath(slug) },
		{ key: "vote", label: "Vote", href: votePath(slug) },
		{ key: "results", label: "Results", href: resultsPath(slug) },
		{ key: "lab", label: "Sim Lab", href: labPath(slug) },
		{ key: "print", label: "Print", href: printPath(slug) },
		{ key: "organizer", label: "Organizer", href: organizerPath(slug) },
	];
	if (showJoin) tabs.push({ key: "join", label: "Join / Sign in", href: joinPath(slug) });

	const scrollerRef = useRef<HTMLDivElement>(null);
	const activeRef = useRef<HTMLAnchorElement>(null);

	// Keep the current section visible inside the horizontally scrollable strip
	// (on narrow screens Vote/Results/Organizer/Join start off-screen otherwise).
	const revealActive = useCallback(() => {
		const scroller = scrollerRef.current;
		const active = activeRef.current;
		if (!scroller || !active) return;
		const view = scroller.getBoundingClientRect();
		const tab = active.getBoundingClientRect();
		// Leave the strip alone while the active tab is already fully visible.
		if (tab.left >= view.left - 1 && tab.right <= view.right + 1) return;
		const offset = tab.left - view.left - (scroller.clientWidth - tab.width) / 2;
		if (offset !== 0) scroller.scrollLeft += offset;
	}, []);

	useLayoutEffect(() => {
		revealActive();
		window.addEventListener("resize", revealActive);
		// Tab widths can change once the self-hosted font swaps in.
		let cancelled = false;
		void document.fonts?.ready.then(() => {
			if (!cancelled) revealActive();
		});
		return () => {
			cancelled = true;
			window.removeEventListener("resize", revealActive);
		};
	}, [revealActive, section, showJoin]);

	return (
		<nav aria-label="Event sections" className="border-b border-line bg-bg">
			<div className="mx-auto flex max-w-7xl items-center gap-1 px-4 sm:px-6">
				<div
					ref={scrollerRef}
					className="sj-scroll-x flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
				>
					{tabs.map((tab) => {
						const active = section === tab.key;
						return (
							<a
								key={tab.key}
								ref={active ? activeRef : undefined}
								href={tab.href}
								aria-current={active ? "page" : undefined}
								onClick={(e) => {
									if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
									e.preventDefault();
									navigate(tab.href);
								}}
								className={cx(
									"inline-flex h-10 shrink-0 items-center whitespace-nowrap border-b-2 px-3 text-sm font-medium transition-colors",
									active
										? "border-[var(--accent)] text-[var(--text)]"
										: "border-transparent text-muted hover:text-ink",
									FOCUS_RING,
								)}
							>
								{tab.label}
							</a>
						);
					})}
				</div>
				{live ? <div className="shrink-0 pl-2">{live}</div> : null}
			</div>
		</nav>
	);
}

/** Whether the Join / Sign in tab should be offered for the current viewer. */
export function shouldShowJoinTab(args: {
	authenticated: boolean;
	role: string;
	isDemoEvent: boolean;
}): boolean {
	if (!args.authenticated) return true;
	return !args.isDemoEvent && args.role === "public";
}
