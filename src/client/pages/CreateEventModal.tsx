/**
 * CreateEventModal — creates a real event (is_demo = 0 on D1, local in Demo Mode).
 * Validates live against the same bounds as POST /api/events, surfaces 400/409
 * inline, then shows the one-time organizer recovery token.
 */
import { Check, Copy, TriangleAlert, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { EventDetail, ShipJamApi } from "../../core/api";
import { ApiError } from "../../core/api";
import { Button, cx, FOCUS_RING } from "../components/Ui";
import {
	type ErrorKey,
	type FormState,
	initialFormState,
	MAX_TRACKS,
	slugifyTitle,
	type TrackDraft,
	validateEventForm,
	visibleError,
} from "../lib/createEventForm";
import { CreateEventFields } from "./CreateEventFields";

export interface CreateEventModalProps {
	api: ShipJamApi;
	mode: "d1" | "demo";
	onClose: () => void;
	/** Called once creation succeeds so the shell can refresh its event list. */
	onCreated: (detail: EventDetail) => void;
	/** "Open my event" — navigate to the new event. */
	onOpen: (slug: string) => void;
}

function RecoveryTokenBox({ token, onCopy }: { token: string; onCopy: () => Promise<boolean> }) {
	const [copied, setCopied] = useState(false);
	const copy = async () => {
		const ok = await onCopy();
		if (!ok) return;
		setCopied(true);
		window.setTimeout(() => setCopied(false), 2000);
	};
	return (
		<div className="space-y-2 rounded-xl border border-warn/30 bg-warn-soft p-4">
			<div className="flex items-center gap-1.5 text-sm font-semibold text-warn">
				<TriangleAlert size={15} aria-hidden="true" />
				Save this now — it is shown only once
			</div>
			<p className="text-xs leading-relaxed text-ink/85">
				This organizer recovery token cannot be retrieved again. Store it somewhere safe.
			</p>
			<div className="flex items-stretch gap-2">
				<code className="min-w-0 flex-1 select-all break-all rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs text-ink">
					{token}
				</code>
				<Button variant="secondary" size="md" onClick={() => void copy()} className="shrink-0">
					{copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
					{copied ? "Copied" : "Copy"}
				</Button>
			</div>
		</div>
	);
}

export function CreateEventModal({ api, mode, onClose, onCreated, onOpen }: CreateEventModalProps) {
	const titleId = useId();
	const titleInputRef = useRef<HTMLInputElement>(null);
	const nextKey = useRef(initialFormState().tracks.length + 1);

	const [form, setForm] = useState<FormState>(initialFormState);
	const [slugTouched, setSlugTouched] = useState(false);
	const [submitted, setSubmitted] = useState(false);
	const [submitting, setSubmitting] = useState(false);
	const [serverError, setServerError] = useState<string | null>(null);
	const [created, setCreated] = useState<{ detail: EventDetail; token: string } | null>(null);

	const { errors, input } = validateEventForm(form);
	const show = (key: ErrorKey) => visibleError(form, errors, submitted, key);

	useEffect(() => {
		const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const prevOverflow = document.body.style.overflow;
		document.body.style.overflow = "hidden";
		titleInputRef.current?.focus();
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape" && !submitting) onClose();
		};
		document.addEventListener("keydown", onKey);
		return () => {
			document.body.style.overflow = prevOverflow;
			document.removeEventListener("keydown", onKey);
			if (previous && document.contains(previous)) previous.focus({ preventScroll: true });
		};
	}, [onClose, submitting]);

	const patch = (next: Partial<FormState>) => setForm((f) => ({ ...f, ...next }));
	const setTitle = (value: string) =>
		setForm((f) => ({ ...f, title: value, slug: slugTouched ? f.slug : slugifyTitle(value) }));
	const setSlug = (value: string) => {
		setSlugTouched(true);
		patch({ slug: value.toLowerCase() });
	};
	const setTrack = (key: number, p: Partial<TrackDraft>) =>
		setForm((f) => ({ ...f, tracks: f.tracks.map((t) => (t.key === key ? { ...t, ...p } : t)) }));
	const addTrack = () => {
		if (form.tracks.length >= MAX_TRACKS) return;
		const key = nextKey.current++;
		setForm((f) => ({
			...f,
			tracks: [...f.tracks, { key, name: "", color: "#5B5852", sponsor: "" }],
		}));
	};
	const removeTrack = (key: number) =>
		setForm((f) => ({
			...f,
			tracks: f.tracks.length > 1 ? f.tracks.filter((t) => t.key !== key) : f.tracks,
		}));

	const submit = async () => {
		setSubmitted(true);
		setServerError(null);
		if (!input) {
			if (errors.title || errors.slug) titleInputRef.current?.focus();
			return;
		}
		setSubmitting(true);
		try {
			const detail = await api.createEvent(input);
			onCreated(detail);
			setCreated({ detail, token: detail.recoveryToken ?? "" });
		} catch (err) {
			setServerError(
				err instanceof ApiError ? err.message : "Could not create the event. Please try again.",
			);
		} finally {
			setSubmitting(false);
		}
	};

	const copyToken = async (): Promise<boolean> => {
		if (!created?.token) return false;
		try {
			await navigator.clipboard.writeText(created.token);
			setServerError(null);
			return true;
		} catch {
			setServerError("Could not copy automatically — select the token and copy it manually.");
			return false;
		}
	};

	return (
		<div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
			<button
				type="button"
				aria-label="Close create event dialog"
				tabIndex={-1}
				onClick={onClose}
				className="sj-backdrop-in absolute inset-0 cursor-default bg-black/50"
			/>
			<div
				role="dialog"
				aria-modal="true"
				aria-labelledby={titleId}
				className="sj-rise-in relative flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-line bg-bg shadow-2xl sm:rounded-2xl"
			>
				<div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
					<h2 id={titleId} className="font-display text-lg font-bold tracking-tight text-ink">
						{created ? "Event created" : "Create event"}
					</h2>
					<button
						type="button"
						aria-label="Close"
						onClick={onClose}
						className={cx(
							"inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-subtle hover:text-ink",
							FOCUS_RING,
						)}
					>
						<X size={17} aria-hidden="true" />
					</button>
				</div>

				{created ? (
					<div className="space-y-5 overflow-y-auto px-5 py-6 sm:px-6">
						<div className="flex items-start gap-3">
							<span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ok-soft text-ok">
								<Check size={17} aria-hidden="true" />
							</span>
							<div>
								<p className="font-display text-base font-semibold text-ink">{created.detail.name}</p>
								<p className="text-sm text-muted">
									You are signed in as the organizer. Your gallery lives at{" "}
									<span className="font-mono text-xs text-ink">/e/{created.detail.slug}</span>.
								</p>
							</div>
						</div>

						{created.token ? <RecoveryTokenBox token={created.token} onCopy={copyToken} /> : null}

						{serverError ? (
							<p
								role="alert"
								className="rounded-lg border border-alert/35 bg-alert-soft px-3 py-2 text-xs leading-relaxed text-alert"
							>
								{serverError}
							</p>
						) : null}

						<div className="flex justify-end gap-2">
							<Button variant="primary" size="md" onClick={() => onOpen(created.detail.slug)}>
								Open my event
							</Button>
						</div>
					</div>
				) : (
					<form
						noValidate
						onSubmit={(e) => {
							e.preventDefault();
							void submit();
						}}
						className="flex min-h-0 flex-1 flex-col"
					>
						<CreateEventFields
							mode={mode}
							form={form}
							errors={errors}
							show={show}
							serverError={serverError}
							titleInputRef={titleInputRef}
							onTitleChange={setTitle}
							onSlugChange={setSlug}
							onDescriptionChange={(description) => patch({ description })}
							onAudienceEnabledChange={(audienceEnabled) => patch({ audienceEnabled })}
							onMaxPicksChange={(audienceMaxPicks) => patch({ audienceMaxPicks })}
							onOrganizerEmailChange={(organizerEmail) => patch({ organizerEmail })}
							onOrganizerPasswordChange={(organizerPassword) => patch({ organizerPassword })}
							onTrackChange={setTrack}
							onAddTrack={addTrack}
							onRemoveTrack={removeTrack}
						/>
						<div className="flex items-center justify-end gap-2 border-t border-line bg-surface/60 px-5 py-3 sm:px-6">
							<Button variant="ghost" onClick={onClose} disabled={submitting}>
								Cancel
							</Button>
							<Button type="submit" variant="primary" disabled={submitting}>
								{submitting ? "Creating…" : "Create event"}
							</Button>
						</div>
					</form>
				)}
			</div>
		</div>
	);
}
