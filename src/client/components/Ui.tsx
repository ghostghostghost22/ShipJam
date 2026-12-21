/**
 * ShipJam UI primitives — semantic CSS variables only, crisp focus rings,
 * light/dark aware via `data-theme`. No component hardcodes raw colors.
 */
import type {
	ButtonHTMLAttributes,
	InputHTMLAttributes,
	ReactNode,
	Ref,
	SelectHTMLAttributes,
	TextareaHTMLAttributes,
} from "react";
import type { ToastItem, Tone } from "../lib/uiTypes";

export type { Tone };

/** Crisp focus ring used by every interactive element. */
export const FOCUS_RING =
	"focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]";

export function cx(...parts: Array<string | false | null | undefined>): string {
	return parts.filter(Boolean).join(" ");
}

// ─── Button ──────────────────────────────────────────────────────────────

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
	primary: "border border-transparent bg-accent text-accent-ink hover:bg-accent-hover shadow-sm",
	secondary: "border border-line-strong bg-surface text-ink hover:bg-subtle",
	ghost: "border border-transparent bg-transparent text-muted hover:bg-subtle hover:text-ink",
	danger: "border border-alert/40 bg-alert-soft text-alert hover:bg-alert hover:text-white",
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
	sm: "h-8 gap-1.5 rounded-lg px-2.5 text-xs",
	md: "h-9 gap-2 rounded-lg px-3.5 text-sm",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
	variant?: ButtonVariant;
	size?: ButtonSize;
}

export function Button({
	variant = "secondary",
	size = "md",
	type = "button",
	className,
	...rest
}: ButtonProps) {
	return (
		<button
			type={type}
			className={cx(
				"inline-flex select-none items-center justify-center whitespace-nowrap font-medium transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50",
				BUTTON_VARIANTS[variant],
				BUTTON_SIZES[size],
				FOCUS_RING,
				className,
			)}
			{...rest}
		/>
	);
}

// ─── Badge ───────────────────────────────────────────────────────────────

const BADGE_TONES: Record<Tone, string> = {
	neutral: "border-line bg-subtle text-muted",
	accent: "border-accent/25 bg-accent-soft text-accent",
	ok: "border-ok/25 bg-ok-soft text-ok",
	warn: "border-warn/25 bg-warn-soft text-warn",
	alert: "border-alert/25 bg-alert-soft text-alert",
	info: "border-info/25 bg-info-soft text-info",
};

export interface BadgeProps {
	tone?: Tone;
	children: ReactNode;
	className?: string;
	title?: string;
}

export function Badge({ tone = "neutral", children, className, title }: BadgeProps) {
	return (
		<span
			title={title}
			className={cx(
				"inline-flex max-w-full items-center gap-1 truncate rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4",
				BADGE_TONES[tone],
				className,
			)}
		>
			{children}
		</span>
	);
}

// ─── Card ────────────────────────────────────────────────────────────────

export interface CardProps {
	children: ReactNode;
	className?: string;
}

export function Card({ children, className }: CardProps) {
	return <div className={cx("rounded-xl border border-line bg-surface", className)}>{children}</div>;
}

// ─── Form fields ─────────────────────────────────────────────────────────

const FIELD_BASE =
	"w-full rounded-lg border bg-surface text-sm text-ink placeholder:text-faint transition-colors focus:border-accent disabled:cursor-not-allowed disabled:opacity-50";

function fieldBorder(invalid?: boolean): string {
	return invalid ? "border-alert" : "border-line-strong";
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
	invalid?: boolean;
	/** React 19 passes refs as plain props; forwarded to the underlying input. */
	ref?: Ref<HTMLInputElement>;
}

export function Input({ invalid, className, ref, ...rest }: InputProps) {
	return (
		<input
			ref={ref}
			aria-invalid={invalid || undefined}
			className={cx("h-9 px-3", FIELD_BASE, fieldBorder(invalid), FOCUS_RING, className)}
			{...rest}
		/>
	);
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
	invalid?: boolean;
}

export function Textarea({ invalid, className, rows = 3, ...rest }: TextareaProps) {
	return (
		<textarea
			rows={rows}
			aria-invalid={invalid || undefined}
			className={cx(
				"min-h-20 resize-y px-3 py-2 leading-relaxed",
				FIELD_BASE,
				fieldBorder(invalid),
				FOCUS_RING,
				className,
			)}
			{...rest}
		/>
	);
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
	invalid?: boolean;
}

export function Select({ invalid, className, children, ...rest }: SelectProps) {
	return (
		<select
			aria-invalid={invalid || undefined}
			className={cx(
				"h-9 cursor-pointer px-2.5 pr-7",
				FIELD_BASE,
				fieldBorder(invalid),
				FOCUS_RING,
				className,
			)}
			{...rest}
		>
			{children}
		</select>
	);
}

// ─── Status / feedback ───────────────────────────────────────────────────

export interface EmptyStateProps {
	icon?: ReactNode;
	title: string;
	description?: string;
	action?: ReactNode;
	className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
	return (
		<div
			className={cx(
				"flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-line-strong bg-surface px-6 py-14 text-center",
				className,
			)}
		>
			{icon ? (
				<div className="flex h-11 w-11 items-center justify-center rounded-full bg-subtle text-muted">
					{icon}
				</div>
			) : null}
			<div className="space-y-1">
				<p className="font-display text-base font-semibold text-ink">{title}</p>
				{description ? <p className="mx-auto max-w-sm text-sm text-muted">{description}</p> : null}
			</div>
			{action ? <div className="pt-1">{action}</div> : null}
		</div>
	);
}

export function SkeletonCard({ className }: { className?: string }) {
	return (
		<div
			aria-hidden="true"
			className={cx("sj-shimmer overflow-hidden rounded-xl border border-line bg-surface", className)}
		>
			<div className="aspect-[16/9] w-full bg-subtle" />
			<div className="space-y-3 p-4">
				<div className="flex gap-1.5">
					<div className="h-5 w-20 rounded-full bg-subtle" />
					<div className="h-5 w-16 rounded-full bg-subtle" />
				</div>
				<div className="h-5 w-3/4 rounded bg-subtle" />
				<div className="h-3.5 w-full rounded bg-subtle" />
				<div className="h-3.5 w-2/3 rounded bg-subtle" />
				<div className="flex gap-1.5 pt-1">
					<div className="h-5 w-14 rounded-md bg-subtle" />
					<div className="h-5 w-16 rounded-md bg-subtle" />
					<div className="h-5 w-12 rounded-md bg-subtle" />
				</div>
			</div>
		</div>
	);
}

export type { ToastItem } from "../lib/uiTypes";

const TOAST_TONES: Record<NonNullable<ToastItem["tone"]>, string> = {
	ok: "border-ok/30 bg-ok-soft text-ok",
	alert: "border-alert/30 bg-alert-soft text-alert",
	info: "border-line-strong bg-surface text-ink",
};

export interface ToastRegionProps {
	toasts: readonly ToastItem[];
	onDismiss: (id: string) => void;
}

export function ToastRegion({ toasts, onDismiss }: ToastRegionProps) {
	if (toasts.length === 0) return null;
	return (
		<div
			role="status"
			aria-live="polite"
			className="sj-no-print pointer-events-none fixed inset-x-4 bottom-4 z-[70] flex flex-col items-end gap-2 sm:inset-x-auto sm:right-6 sm:bottom-6"
		>
			{toasts.map((t) => (
				<div
					key={t.id}
					className={cx(
						"sj-rise-in pointer-events-auto flex max-w-sm items-center gap-2 rounded-lg border px-3 py-2 text-sm shadow-lg",
						TOAST_TONES[t.tone ?? "info"],
					)}
				>
					<span className="min-w-0 break-words">{t.message}</span>
					{t.action ? (
						<button
							type="button"
							onClick={() => {
								onDismiss(t.id);
								t.action?.onClick();
							}}
							className={cx(
								"shrink-0 rounded-md border border-current/30 px-2 py-0.5 text-xs font-semibold underline-offset-2 hover:underline",
								FOCUS_RING,
							)}
						>
							{t.action.label}
						</button>
					) : null}
					<button
						type="button"
						aria-label="Dismiss notification"
						onClick={() => onDismiss(t.id)}
						className={cx("rounded p-0.5 opacity-70 hover:opacity-100", FOCUS_RING)}
					>
						<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
							<path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
						</svg>
					</button>
				</div>
			))}
		</div>
	);
}
