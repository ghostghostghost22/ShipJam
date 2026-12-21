/**
 * JudgeRoster — responsive judge list (table on desktop, cards on mobile):
 * display name, private email, track scope, maxPairs, private COI tags,
 * Checked in toggle (`api.toggleJudgeCheckIn`) and inline Edit
 * (`api.updateJudgeConfig`).
 */
import { CheckCircle2, Circle, Pencil, X } from "lucide-react";
import { useState } from "react";
import type { SanitizedJudge, ShipJamApi, TrackInfo } from "../../../core/api";
import { ApiError } from "../../../core/api";
import type { PushToast } from "../../lib/uiTypes";
import { Badge, Button, cx, FOCUS_RING } from "../Ui";
import { JudgeEditForm } from "./JudgeEditForm";

export interface JudgeRosterProps {
	slug: string;
	api: ShipJamApi;
	judges: readonly SanitizedJudge[];
	tracks: readonly TrackInfo[];
	onChanged: () => void;
	pushToast: PushToast;
}

export function CheckedInButton({
	judge,
	busy,
	onToggle,
}: {
	judge: SanitizedJudge;
	busy: boolean;
	onToggle: () => void;
}) {
	const checked = Boolean(judge.checkedIn);
	return (
		<button
			type="button"
			disabled={busy}
			aria-pressed={checked}
			onClick={onToggle}
			className={cx(
				"inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-60",
				checked
					? "border-ok/30 bg-ok-soft text-ok hover:border-ok/60"
					: "border-line-strong bg-surface text-muted hover:text-ink",
				FOCUS_RING,
			)}
		>
			{checked ? (
				<CheckCircle2 size={13} aria-hidden="true" />
			) : (
				<Circle size={13} aria-hidden="true" />
			)}
			{checked ? "Checked in" : "Checked out"}
		</button>
	);
}

function ScopeBadges({
	ids,
	tracks,
}: {
	ids: readonly string[] | undefined;
	tracks: readonly TrackInfo[];
}) {
	if (!ids || ids.length === 0) {
		return <span className="text-xs text-faint">All tracks</span>;
	}
	return (
		<span className="flex flex-wrap gap-1">
			{ids.map((id) => {
				const match = tracks.find((t) => t.id === id);
				return (
					<Badge key={id} tone="accent">
						<span
							aria-hidden="true"
							className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
							style={{ backgroundColor: match?.color ?? "var(--accent)" }}
						/>
						{match ? match.name : id}
					</Badge>
				);
			})}
		</span>
	);
}

function CoiBadges({ tags }: { tags: readonly string[] | undefined }) {
	if (!tags || tags.length === 0) return <span className="text-xs text-faint">None</span>;
	return (
		<span className="flex flex-wrap gap-1">
			{tags.map((tag) => (
				<Badge key={tag} tone="warn">
					{tag}
				</Badge>
			))}
		</span>
	);
}

export function JudgeRoster({ slug, api, judges, tracks, onChanged, pushToast }: JudgeRosterProps) {
	const [editingId, setEditingId] = useState<string | null>(null);
	const [busyId, setBusyId] = useState<string | null>(null);

	const toggleCheckIn = async (judge: SanitizedJudge) => {
		if (busyId) return;
		setBusyId(judge.id);
		try {
			const next = !judge.checkedIn;
			await api.toggleJudgeCheckIn(slug, judge.id, next);
			pushToast(`${judge.name} is now ${next ? "checked in" : "checked out"}.`, next ? "ok" : "info");
			onChanged();
		} catch (err) {
			pushToast(err instanceof ApiError ? err.message : "Could not update check-in.", "alert");
		} finally {
			setBusyId(null);
		}
	};

	const editorFor = (judge: SanitizedJudge) => (
		<JudgeEditForm
			slug={slug}
			api={api}
			judge={judge}
			tracks={tracks}
			onCancel={() => setEditingId(null)}
			onSaved={() => {
				setEditingId(null);
				pushToast(`Saved settings for ${judge.name}.`, "ok");
				onChanged();
			}}
		/>
	);

	if (judges.length === 0) {
		return (
			<p className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">
				No judges have been added to this event yet.
			</p>
		);
	}

	return (
		<div>
			{/* Desktop table */}
			<div className="sj-scroll-x hidden overflow-x-auto rounded-lg border border-line md:block">
				<table className="w-full border-collapse text-sm">
					<caption className="sr-only">
						Judges with track scope, pair cap, private conflict-of-interest tags and check-in status.
					</caption>
					<thead>
						<tr className="border-b border-line bg-subtle/50 text-left text-[11px] uppercase tracking-[0.08em] text-faint">
							<th scope="col" className="px-3 py-2 font-semibold">
								Judge
							</th>
							<th scope="col" className="px-3 py-2 font-semibold">
								Track scope
							</th>
							<th scope="col" className="px-3 py-2 text-right font-semibold">
								Max pairs
							</th>
							<th scope="col" className="px-3 py-2 font-semibold">
								Private COI tags
							</th>
							<th scope="col" className="px-3 py-2 font-semibold">
								Actions
							</th>
						</tr>
					</thead>
					<tbody>
						{judges.map((judge) => (
							<tr key={judge.id} className="border-b border-line align-top last:border-b-0">
								<td className="px-3 py-2.5">
									<p className="font-medium text-ink">{judge.name}</p>
									<p className="font-mono text-[11px] text-faint">{judge.email ?? "No email"}</p>
								</td>
								<td className="max-w-52 px-3 py-2.5">
									<ScopeBadges ids={judge.trackIds} tracks={tracks} />
								</td>
								<td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs tabular-nums text-muted">
									{judge.maxPairs ?? 0}
								</td>
								<td className="max-w-48 px-3 py-2.5">
									<CoiBadges tags={judge.coiTags} />
								</td>
								<td className="px-3 py-2.5">
									<div className="flex flex-wrap items-center gap-1.5">
										<CheckedInButton
											judge={judge}
											busy={busyId === judge.id}
											onToggle={() => void toggleCheckIn(judge)}
										/>
										<Button
											variant="ghost"
											size="sm"
											aria-expanded={editingId === judge.id}
											onClick={() => setEditingId((prev) => (prev === judge.id ? null : judge.id))}
										>
											{editingId === judge.id ? (
												<X size={13} aria-hidden="true" />
											) : (
												<Pencil size={13} aria-hidden="true" />
											)}
											{editingId === judge.id ? "Close" : "Edit"}
										</Button>
									</div>
								</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>

			{/* Mobile cards */}
			<ul className="space-y-2.5 md:hidden">
				{judges.map((judge) => (
					<li key={judge.id} className="rounded-xl border border-line bg-surface p-3">
						<div className="flex items-start justify-between gap-2">
							<div className="min-w-0">
								<p className="font-medium text-ink">{judge.name}</p>
								<p className="break-all font-mono text-[11px] text-faint">{judge.email ?? "No email"}</p>
							</div>
							<span className="shrink-0 font-mono text-[11px] text-muted">max {judge.maxPairs ?? 0}</span>
						</div>
						<dl className="mt-2 space-y-1.5 text-xs">
							<div className="flex items-start gap-2">
								<dt className="w-20 shrink-0 text-faint">Tracks</dt>
								<dd className="min-w-0">
									<ScopeBadges ids={judge.trackIds} tracks={tracks} />
								</dd>
							</div>
							<div className="flex items-start gap-2">
								<dt className="w-20 shrink-0 text-faint">COI tags</dt>
								<dd className="min-w-0">
									<CoiBadges tags={judge.coiTags} />
								</dd>
							</div>
						</dl>
						<div className="mt-2.5 flex flex-wrap items-center gap-1.5">
							<CheckedInButton
								judge={judge}
								busy={busyId === judge.id}
								onToggle={() => void toggleCheckIn(judge)}
							/>
							<Button
								variant="ghost"
								size="sm"
								aria-expanded={editingId === judge.id}
								onClick={() => setEditingId((prev) => (prev === judge.id ? null : judge.id))}
							>
								{editingId === judge.id ? (
									<X size={13} aria-hidden="true" />
								) : (
									<Pencil size={13} aria-hidden="true" />
								)}
								{editingId === judge.id ? "Close" : "Edit"}
							</Button>
						</div>
					</li>
				))}
			</ul>

			{/* Inline editors render below the list so both layouts share one form. */}
			{editingId ? (
				<div className="mt-3">
					{(() => {
						const judge = judges.find((j) => j.id === editingId);
						if (!judge) return null;
						return (
							<div>
								<p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.1em] text-faint">
									Editing {judge.name}
								</p>
								{editorFor(judge)}
							</div>
						);
					})()}
				</div>
			) : null}
		</div>
	);
}
