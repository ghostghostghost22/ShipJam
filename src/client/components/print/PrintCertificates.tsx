/**
 * PrintCertificates — award certificates for the Print Center. Rankings stay
 * anti-anchoring gated: non-organizers see a lock message (403) until results
 * are public, while organizers can preview anytime. Entries come from
 * `buildCertificateEntries`, so withdrawn projects can never win.
 */
import { Award, Loader2, Lock, Printer } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { EventBundle, ShipJamApi, UserRole } from "../../../core/api";
import { ApiError } from "../../../core/api";
import type { RatingEntry } from "../../../core/types";
import {
	buildCertificateEntries,
	type CertificateEntry,
	certificateAwardLabel,
} from "../../lib/printModel";
import { formatElo } from "../../lib/resultsModel";
import { joinPath, navigate } from "../../lib/router";
import { Button, cx, EmptyState, FOCUS_RING, Select } from "../Ui";

export interface PrintCertificatesProps {
	slug: string;
	api: ShipJamApi;
	bundle: EventBundle;
	/** Active viewer role; a change re-checks certificate access. */
	role: UserRole;
	onSwitchRole: (role: UserRole) => void;
	switchingRole: boolean;
}

type GateStatus = "loading" | "ready" | "locked" | "error";
const TOP_N_OPTIONS = [1, 3, 5] as const;
type TopN = (typeof TOP_N_OPTIONS)[number];

function CertificateSheet({
	entry,
	eventName,
	issuedLabel,
}: {
	entry: CertificateEntry;
	eventName: string;
	issuedLabel: string;
}) {
	const first = entry.rank === 1;
	return (
		<article className="sj-print-card sj-paper relative flex flex-col items-center rounded-xl border-2 px-5 py-8 text-center sm:px-10 sm:py-10">
			<div
				aria-hidden="true"
				className="sj-paper-line pointer-events-none absolute inset-2 rounded-lg border"
			/>
			<div className="relative flex w-full flex-col items-center">
				<div className="flex items-center gap-2">
					<svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true">
						<rect x="1" y="1" width="22" height="22" rx="6" fill="var(--paper-accent)" />
						<path d="M6.2 17 L12 5.6 L17.8 17 Z" fill="var(--paper)" />
						<circle cx="12" cy="13.6" r="1.7" fill="var(--paper-accent)" />
					</svg>
					<span className="font-display text-sm font-bold tracking-tight">ShipJam</span>
				</div>

				<p className="sj-paper-kicker mt-4 text-[10px]">
					{eventName} · {entry.trackLabel}
				</p>
				<p
					className={cx(
						"mt-3 font-display text-4xl font-bold leading-none tracking-tight sm:text-5xl",
						first && "sj-paper-accent",
					)}
				>
					{certificateAwardLabel(entry.rank)}
				</p>
				<p className="sj-paper-kicker mt-4 text-[10px]">Awarded to</p>
				<h3 className="mt-1.5 max-w-xl font-display text-2xl font-bold leading-tight sm:text-3xl">
					{entry.title}
				</h3>
				{entry.teamName ? (
					<p className="sj-paper-muted mt-1.5 text-base font-medium">{entry.teamName}</p>
				) : null}
				<p className="sj-paper-muted mt-2 font-mono text-xs">
					{entry.tableCode ? `Table ${entry.tableCode} · ` : ""}
					{entry.trackLabel}
				</p>

				<div className="sj-paper-line mt-6 h-px w-full max-w-md border-t" />

				<div className="mt-6 flex w-full max-w-lg flex-wrap items-end justify-between gap-5 text-left">
					<div>
						<p className="sj-paper-kicker text-[9px]">Elo score</p>
						<p className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{formatElo(entry.elo)}</p>
					</div>
					<div>
						<p className="sj-paper-kicker text-[9px]">Awarded</p>
						<p className="sj-paper-muted mt-1 text-xs">{issuedLabel}</p>
					</div>
					<div className="w-40">
						<div className="sj-paper-line mb-1 h-7 border-b" />
						<p className="sj-paper-kicker text-[9px]">Organizer signature</p>
					</div>
				</div>
			</div>
		</article>
	);
}

export function PrintCertificates({
	slug,
	api,
	bundle,
	role,
	onSwitchRole,
	switchingRole,
}: PrintCertificatesProps) {
	const { event, projects } = bundle;
	const tracks = event.tracks;
	const [trackKey, setTrackKey] = useState<string>("all");
	const [topN, setTopN] = useState<TopN>(3);
	const [entries, setEntries] = useState<RatingEntry[] | null>(null);
	const [status, setStatus] = useState<GateStatus>("loading");
	const [errorMessage, setErrorMessage] = useState<string | null>(null);
	const [reloadKey, setReloadKey] = useState(0);

	useEffect(() => {
		let cancelled = false;
		setStatus("loading");
		api
			.getRankings(slug, trackKey === "all" ? undefined : { trackId: trackKey })
			.then((res) => {
				if (cancelled) return;
				setEntries(res.entries);
				setErrorMessage(null);
				setStatus("ready");
			})
			.catch((err) => {
				if (cancelled) return;
				setEntries(null);
				if (err instanceof ApiError && err.status === 403) {
					setStatus("locked");
					return;
				}
				setErrorMessage(
					err instanceof ApiError ? err.message : "Could not load rankings for certificates.",
				);
				setStatus("error");
			});
		return () => {
			cancelled = true;
		};
		// `role` re-checks access after an in-place demo role switch (e.g. the
		// "Switch to Organizer" button on the locked gate).
	}, [api, slug, trackKey, reloadKey, role]);

	const trackLabel =
		trackKey === "all" ? "Overall" : (tracks.find((t) => t.id === trackKey)?.name ?? "Track");
	const certs = useMemo(
		() => (entries ? buildCertificateEntries(entries, projects, trackLabel, topN) : []),
		[entries, projects, trackLabel, topN],
	);
	const issuedLabel = new Date().toLocaleDateString("en-US", {
		year: "numeric",
		month: "long",
		day: "numeric",
	});

	return (
		<div className="space-y-4">
			<div className="sj-no-print flex flex-wrap items-center gap-2">
				<label htmlFor="print-certs-track" className="text-xs font-medium text-ink">
					Awards for
				</label>
				<Select
					id="print-certs-track"
					value={trackKey}
					onChange={(e) => setTrackKey(e.target.value)}
					className="h-9 w-auto min-w-[10rem] text-xs sm:text-sm"
				>
					<option value="all">Overall</option>
					{tracks.map((t) => (
						<option key={t.id} value={t.id}>
							{t.name}
						</option>
					))}
				</Select>

				<fieldset className="m-0 flex shrink-0 items-center rounded-lg border border-line bg-surface p-0.5">
					<legend className="sr-only">Number of certificates</legend>
					{TOP_N_OPTIONS.map((n) => {
						const active = topN === n;
						return (
							<button
								key={n}
								type="button"
								aria-pressed={active}
								onClick={() => setTopN(n)}
								className={cx(
									"inline-flex h-7 items-center rounded-md px-2.5 text-xs font-medium transition-colors",
									active ? "bg-subtle text-ink" : "text-muted hover:text-ink",
									FOCUS_RING,
								)}
							>
								Top {n}
							</button>
						);
					})}
				</fieldset>

				{status === "ready" ? (
					<span className="text-xs text-muted">
						<span className="font-mono tabular-nums text-ink">{certs.length}</span> certificate
						{certs.length === 1 ? "" : "s"} · 1 per page
					</span>
				) : null}

				<Button
					size="sm"
					variant="secondary"
					className="ml-auto"
					disabled={status !== "ready" || certs.length === 0}
					onClick={() => window.print()}
				>
					<Printer size={14} aria-hidden="true" />
					Print
				</Button>
			</div>

			{status === "loading" ? (
				<div
					role="status"
					className="flex items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 py-12 text-sm text-muted"
				>
					<Loader2 size={16} aria-hidden="true" className="animate-spin" />
					Loading rankings…
				</div>
			) : status === "locked" ? (
				<div className="rounded-xl border border-line bg-surface px-5 py-10 text-center">
					<div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-subtle text-muted">
						<Lock size={18} aria-hidden="true" />
					</div>
					<p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted">
						Certificates unlock once results are published — organizers can preview anytime.
					</p>
					<div className="mt-4 flex justify-center">
						{event.isDemo ? (
							<Button size="sm" disabled={switchingRole} onClick={() => onSwitchRole("organizer")}>
								{switchingRole ? "Switching…" : "Switch to Organizer"}
							</Button>
						) : (
							<Button size="sm" variant="secondary" onClick={() => navigate(joinPath(slug))}>
								Organizer sign in
							</Button>
						)}
					</div>
				</div>
			) : status === "error" ? (
				<div className="rounded-xl border border-alert/30 bg-alert-soft px-5 py-8 text-center">
					<p className="text-sm text-alert">{errorMessage ?? "Could not load rankings."}</p>
					<Button
						size="sm"
						variant="secondary"
						className="mt-3"
						onClick={() => setReloadKey((k) => k + 1)}
					>
						Try again
					</Button>
				</div>
			) : certs.length === 0 ? (
				<EmptyState
					icon={<Award size={20} aria-hidden="true" />}
					title="No ranked projects yet"
					description="Certificates appear as soon as this track has ranked, active projects. Withdrawn projects never win awards."
				/>
			) : (
				<div className="space-y-4">
					{certs.map((entry) => (
						<section
							key={entry.projectId}
							aria-label={`Certificate: ${certificateAwardLabel(entry.rank)} — ${entry.title}`}
							className="sj-print-page sj-print-sheet sj-paper mx-auto w-full max-w-3xl rounded-xl border p-2 shadow-sm"
						>
							<CertificateSheet entry={entry} eventName={event.name} issuedLabel={issuedLabel} />
						</section>
					))}
				</div>
			)}

			<p className="sj-no-print text-[11px] leading-relaxed text-faint">
				Ranks recompute among active projects only — if a project withdraws, the next eligible project
				moves up. Each certificate prints on its own US Letter / A4 page.
			</p>
		</div>
	);
}
