/**
 * OrganizerTabBar — accessible inner tab bar (role="tablist") for the
 * Organizer Command Center. Arrow keys, Home and End move between tabs; the
 * strip scrolls horizontally on narrow screens without widening the page.
 */
import { cx, FOCUS_RING } from "../Ui";

export type OrganizerTabKey = "overview" | "judges" | "coverage" | "diagnostics" | "exports";

export interface OrganizerTabDef {
	key: OrganizerTabKey;
	label: string;
}

export const ORGANIZER_TABS: readonly OrganizerTabDef[] = [
	{ key: "overview", label: "Phase & Settings" },
	{ key: "judges", label: "Judges & Invites" },
	{ key: "coverage", label: "Coverage" },
	{ key: "diagnostics", label: "Diagnostics" },
	{ key: "exports", label: "Exports & Audit" },
];

export const ORGANIZER_TAB_ID_PREFIX = "organizer-tab";
export const ORGANIZER_PANEL_ID = "organizer-tab-panel";

export function organizerTabId(key: OrganizerTabKey): string {
	return `${ORGANIZER_TAB_ID_PREFIX}-${key}`;
}

export interface OrganizerTabBarProps {
	active: OrganizerTabKey;
	onChange: (key: OrganizerTabKey) => void;
}

export function OrganizerTabBar({ active, onChange }: OrganizerTabBarProps) {
	const move = (from: OrganizerTabKey, delta: number | "first" | "last") => {
		const current = ORGANIZER_TABS.findIndex((t) => t.key === from);
		const last = ORGANIZER_TABS.length - 1;
		let next = current;
		if (delta === "first") next = 0;
		else if (delta === "last") next = last;
		else next = Math.min(last, Math.max(0, current + delta));
		const target = ORGANIZER_TABS[next];
		if (!target) return;
		onChange(target.key);
		if (typeof document !== "undefined") {
			document.getElementById(organizerTabId(target.key))?.focus();
		}
	};

	return (
		<div role="tablist" aria-label="Organizer sections" className="border-b border-line">
			<div className="sj-scroll-x flex items-center gap-1 overflow-x-auto">
				{ORGANIZER_TABS.map((tab) => {
					const selected = tab.key === active;
					return (
						<button
							key={tab.key}
							id={organizerTabId(tab.key)}
							type="button"
							role="tab"
							aria-selected={selected}
							aria-controls={ORGANIZER_PANEL_ID}
							tabIndex={selected ? 0 : -1}
							onClick={() => onChange(tab.key)}
							onKeyDown={(e) => {
								if (e.key === "ArrowRight") {
									e.preventDefault();
									move(tab.key, 1);
								} else if (e.key === "ArrowLeft") {
									e.preventDefault();
									move(tab.key, -1);
								} else if (e.key === "Home") {
									e.preventDefault();
									move(tab.key, "first");
								} else if (e.key === "End") {
									e.preventDefault();
									move(tab.key, "last");
								}
							}}
							className={cx(
								"inline-flex h-10 shrink-0 items-center whitespace-nowrap border-b-2 px-3 text-sm font-medium transition-colors",
								selected
									? "border-[var(--accent)] text-[var(--accent)]"
									: "border-transparent text-muted hover:text-ink",
								FOCUS_RING,
							)}
						>
							{tab.label}
						</button>
					);
				})}
			</div>
		</div>
	);
}
