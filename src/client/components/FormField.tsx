/** Label + hint/error/counter wrapper shared by the project form fields. */
import type { ReactNode } from "react";

export interface FieldProps {
	id: string;
	label: string;
	required?: boolean;
	hint?: string;
	error?: string;
	counter?: string;
	children: ReactNode;
}

export function Field({ id, label, required, hint, error, counter, children }: FieldProps) {
	return (
		<div className="space-y-1.5">
			<div className="flex items-baseline justify-between gap-2">
				<label htmlFor={id} className="text-sm font-medium text-ink">
					{label}
					{required ? (
						<span className="ml-0.5 text-accent" aria-hidden="true">
							*
						</span>
					) : null}
				</label>
				{counter ? <span className="font-mono text-[11px] text-faint">{counter}</span> : null}
			</div>
			{children}
			{error ? (
				<p id={`${id}-error`} role="alert" className="text-xs font-medium text-alert">
					{error}
				</p>
			) : hint ? (
				<p id={`${id}-hint`} className="text-xs text-muted">
					{hint}
				</p>
			) : null}
		</div>
	);
}
