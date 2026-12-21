/** Shared small UI types and labels for the client design system. */
import type { UserRole } from "../../core/api";

export const ROLE_LABEL: Record<UserRole, string> = {
	public: "Public",
	team: "Team",
	judge: "Judge",
	organizer: "Organizer",
};

export type Tone = "neutral" | "accent" | "ok" | "warn" | "alert" | "info";

export type ToastTone = "ok" | "alert" | "info";

/** Optional inline action rendered inside a toast (e.g. "Undo" after a vote). */
export interface ToastAction {
	label: string;
	onClick: () => void;
}

export interface ToastItem {
	id: string;
	message: string;
	tone?: ToastTone;
	action?: ToastAction;
}

/** Signature of the shared toast dispatcher passed down to pages. */
export type PushToast = (message: string, tone?: ToastTone, action?: ToastAction) => void;
