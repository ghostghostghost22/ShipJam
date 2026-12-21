/**
 * OrganizerUi — small shared building blocks for the Organizer Command Center:
 * panel, KPI tile, loading/error rows and an accessible switch.
 */
import { Loader2, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { Button, cx } from "../Ui";

export function Panel({
	title,
	description,
	actions,
	children,
	className,
}: {
	title: string;
	description?: string;
	actions?: ReactNode;
	children: ReactNode;
	className?: string;
}) {
	return (
		<section className={cx("rounded-xl border border-line bg-surface p-3 sm:p-4", className)}>
			<div className="mb-3 flex flex-wrap items-start justify-between gap-2">
				<div className="min-w-0">
					<h2 className="font-display text-base font-semibold text-ink">{title}</h2>
					{description ? <p className="mt-0.5 text-xs text-muted">{description}</p> : null}
				</div>
				{actions ? (
					<div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{actions}</div>
				) : null}
			</div>
			{children}
		</section>
	);
}

export function KpiTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
	return (
		<div className="rounded-lg border border-line bg-surface px-3 py-2">
			<p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">{label}</p>
			<p className="mt-0.5 font-mono text-lg font-semibold leading-tight tabular-nums text-ink">
				{value}
				{hint ? <span className="ml-1 text-xs font-normal text-faint">{hint}</span> : null}
			</p>
		</div>
	);
}

export function LoadingRow({ label }: { label: string }) {
	return (
		<p
			role="status"
			className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong px-4 py-8 text-sm text-muted"
		>
			<Loader2 size={15} className="animate-spin" aria-hidden="true" />
			{label}
		</p>
	);
}

export function ErrorRow({ message, onRetry }: { message: string; onRetry?: () => void }) {
	return (
		<div
			role="alert"
			className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-alert/30 bg-alert-soft px-3.5 py-3 text-sm text-alert"
		>
			<span className="min-w-0 break-words">{message}</span>
			{onRetry ? (
				<Button size="sm" variant="secondary" onClick={onRetry}>
					<RefreshCw size={13} aria-hidden="true" />
					Retry
				</Button>
			) : null}
		</div>
	);
}

export interface ToggleProps {
	checked: boolean;
	onChange: (next: boolean) => void;
	label: string;
	description?: string;
	disabled?: boolean;
}

/** Accessible role="switch" control (button-based, keyboard friendly). */
export function Toggle({ checked, onChange, label, description, disabled }: ToggleProps) {
	return (
		<div className="flex items-start justify-between gap-3 py-1.5">
			<div className="min-w-0">
				<p className="text-sm font-medium text-ink">{label}</p>
				{description ? <p className="mt-0.5 text-xs text-muted">{description}</p> : null}
			</div>
			<button
				type="button"
				role="switch"
				aria-checked={checked}
				aria-label={label}
				disabled={disabled}
				onClick={() => onChange(!checked)}
				className={cx(
					"relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors disabled:pointer-events-none disabled:opacity-50",
					checked ? "border-accent bg-accent" : "border-line-strong bg-subtle",
				)}
			>
				<span
					aria-hidden="true"
					className={cx(
						"inline-block h-3.5 w-3.5 rounded-full shadow-sm transition-transform",
						checked
							? "translate-x-[1.05rem] bg-[var(--accent-ink)]"
							: "translate-x-0.5 bg-[var(--surface)]",
					)}
				/>
			</button>
		</div>
	);
}
