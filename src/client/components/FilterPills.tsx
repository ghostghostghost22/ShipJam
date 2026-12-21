/**
 * FilterPills — horizontally scrollable single-select pill rail shared by the
 * Results and Audience Vote pages. Never widens the page on narrow screens.
 */
import { cx, FOCUS_RING } from "./Ui";

export interface PillOption {
	key: string;
	label: string;
}

export interface FilterPillsProps {
	label: string;
	options: readonly PillOption[];
	value: string;
	onChange: (key: string) => void;
}

export function FilterPills({ label, options, value, onChange }: FilterPillsProps) {
	return (
		<fieldset className="m-0 min-w-0 max-w-full border-0 p-0">
			<legend className="sr-only">{label}</legend>
			<div className="sj-scroll-x flex max-w-full items-center gap-1.5 overflow-x-auto pb-0.5">
				{options.map((opt) => {
					const active = opt.key === value;
					return (
						<button
							key={opt.key}
							type="button"
							aria-pressed={active}
							onClick={() => onChange(opt.key)}
							className={cx(
								"inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full border px-3 text-xs font-medium transition-colors",
								active
									? "border-accent/30 bg-accent-soft text-accent"
									: "border-line bg-surface text-muted hover:border-line-strong hover:text-ink",
								FOCUS_RING,
							)}
						>
							{opt.label}
						</button>
					);
				})}
			</div>
		</fieldset>
	);
}
