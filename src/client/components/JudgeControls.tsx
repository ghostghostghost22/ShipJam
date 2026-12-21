/**
 * JudgeControls — secondary actions under a pair: Tie, Skip (S), two-click
 * Flag COI confirmation, Undo (Z), collapsible private note (≤280 chars) and a
 * desktop-only keyboard shortcut legend.
 */
import { Flag, Handshake, Loader2, SkipForward, StickyNote, Undo2 } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import type { Decision } from "../../core/types";
import { NOTE_MAX } from "../lib/judgeNotes";
import { Button, cx, FOCUS_RING, Textarea } from "./Ui";

function Kbd({ children }: { children: ReactNode }) {
	return (
		<kbd className="rounded border border-line bg-bg px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted">
			{children}
		</kbd>
	);
}

export interface JudgeControlsProps {
	titleA: string;
	titleB: string;
	onDecision: (decision: Decision) => void;
	onUndo: () => void;
	canUndo: boolean;
	busy?: boolean;
	note: string;
	onNoteChange: (value: string) => void;
}

export function JudgeControls({
	titleA,
	titleB,
	onDecision,
	onUndo,
	canUndo,
	busy,
	note,
	onNoteChange,
}: JudgeControlsProps) {
	const [coiArmed, setCoiArmed] = useState(false);
	const [noteOpen, setNoteOpen] = useState(false);

	// Disarm the two-click COI confirmation whenever a new pair appears.
	useEffect(() => {
		setCoiArmed(false);
	}, [titleA, titleB]);

	return (
		<section
			aria-label="Judging controls"
			className="rounded-xl border border-line bg-surface p-3 sm:p-4"
		>
			<div className="flex flex-wrap items-center gap-2">
				<Button
					variant="secondary"
					disabled={busy}
					onClick={() => onDecision("tie")}
					className="min-h-11 flex-1 basis-28 sm:flex-none"
				>
					<Handshake size={15} aria-hidden="true" />
					Tie
				</Button>
				<Button
					variant="secondary"
					disabled={busy}
					onClick={() => onDecision("skip")}
					className="min-h-11 flex-1 basis-32 sm:flex-none"
				>
					<SkipForward size={15} aria-hidden="true" />
					Skip table
					<Kbd>S</Kbd>
				</Button>
				<Button
					variant="secondary"
					disabled={busy}
					aria-expanded={coiArmed}
					onClick={() => setCoiArmed((v) => !v)}
					className={cx(
						"min-h-11 flex-1 basis-28 sm:flex-none",
						coiArmed && "border-warn/50 bg-warn-soft text-warn",
					)}
				>
					<Flag size={15} aria-hidden="true" />
					Flag COI
				</Button>
				<Button
					variant="ghost"
					disabled={busy || !canUndo}
					onClick={onUndo}
					className="min-h-11 ml-auto"
				>
					<Undo2 size={15} aria-hidden="true" />
					Undo
					<Kbd>Z</Kbd>
				</Button>
			</div>

			{coiArmed ? (
				<div
					role="alertdialog"
					aria-label="Confirm conflict of interest"
					className="sj-rise-in mt-3 flex flex-col gap-2 rounded-lg border border-warn/35 bg-warn-soft p-3 text-sm text-warn sm:flex-row sm:items-center sm:justify-between"
				>
					<p className="min-w-0 font-medium break-words">
						Mark COI with {titleA} vs {titleB}? Neither project will be scored by you for this pair.
					</p>
					<div className="flex shrink-0 items-center gap-2">
						<Button
							size="sm"
							variant="danger"
							disabled={busy}
							onClick={() => {
								setCoiArmed(false);
								onDecision("coi");
							}}
						>
							{busy ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
							Yes, mark COI
						</Button>
						<Button size="sm" variant="secondary" disabled={busy} onClick={() => setCoiArmed(false)}>
							Cancel
						</Button>
					</div>
				</div>
			) : null}

			<div className="mt-3 border-t border-line pt-3">
				<button
					type="button"
					aria-expanded={noteOpen}
					onClick={() => setNoteOpen((v) => !v)}
					className={cx(
						"inline-flex min-h-9 items-center gap-1.5 rounded-md text-xs font-semibold text-muted hover:text-ink",
						FOCUS_RING,
					)}
				>
					<StickyNote size={14} aria-hidden="true" />
					{noteOpen ? "Hide note" : note.trim() ? "Edit private note" : "Add private note"}
				</button>
				{noteOpen ? (
					<div className="mt-2">
						<Textarea
							value={note}
							rows={2}
							maxLength={NOTE_MAX}
							placeholder="Jot down a thought about this pair. Saved on this device only — never shown publicly."
							aria-label="Private note for this pair"
							onChange={(e) => onNoteChange(e.target.value.slice(0, NOTE_MAX))}
						/>
						<p className="mt-1 text-right font-mono text-[11px] text-faint">
							{note.length}/{NOTE_MAX}
						</p>
					</div>
				) : null}
			</div>

			<div className="mt-3 hidden flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-3 text-[11px] text-muted md:flex">
				<span className="sr-only">Keyboard shortcuts:</span>
				<span className="inline-flex items-center gap-1.5">
					<Kbd>A</Kbd>
					<Kbd>←</Kbd> Prefer A
				</span>
				<span className="inline-flex items-center gap-1.5">
					<Kbd>B</Kbd>
					<Kbd>→</Kbd> Prefer B
				</span>
				<span className="inline-flex items-center gap-1.5">
					<Kbd>S</Kbd> Skip table
				</span>
				<span className="inline-flex items-center gap-1.5">
					<Kbd>Z</Kbd> Undo last vote
				</span>
				<span className="ml-auto hidden text-faint lg:inline">
					Shortcuts pause while typing in a field
				</span>
			</div>
		</section>
	);
}
