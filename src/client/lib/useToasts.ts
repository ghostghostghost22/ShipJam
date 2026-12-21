/** Toast queue hook: keeps at most three visible toasts, auto-dismissing each. */
import { useCallback, useRef, useState } from "react";
import type { ToastAction, ToastItem, ToastTone } from "./uiTypes";

const TOAST_TTL_MS = 3600;
const ACTION_TOAST_TTL_MS = 6500;
const MAX_VISIBLE = 3;

export interface ToastController {
	toasts: ToastItem[];
	pushToast: (message: string, tone?: ToastTone, action?: ToastAction) => void;
	dismissToast: (id: string) => void;
}

export function useToasts(): ToastController {
	const [toasts, setToasts] = useState<ToastItem[]>([]);
	const seq = useRef(0);

	const dismissToast = useCallback((id: string) => {
		setToasts((list) => list.filter((t) => t.id !== id));
	}, []);

	const pushToast = useCallback(
		(message: string, tone: ToastTone = "info", action?: ToastAction) => {
			const id = `toast-${++seq.current}`;
			setToasts((list) => [...list.slice(-(MAX_VISIBLE - 1)), { id, message, tone, action }]);
			window.setTimeout(() => dismissToast(id), action ? ACTION_TOAST_TTL_MS : TOAST_TTL_MS);
		},
		[dismissToast],
	);

	return { toasts, pushToast, dismissToast };
}
