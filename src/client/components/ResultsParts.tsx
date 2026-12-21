/**
 * ResultsParts — small presentational pieces for the Results page:
 * KPI strip, notice banners and the plain-English footnote.
 */
import { AlertTriangle, EyeOff, Info, Loader2, Lock, Network } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import type { UserRole } from "../../core/api";
import { navigate, votePath } from "../lib/router";
import { PRIMARY_LINK, SECONDARY_LINK } from "./JudgeGates";
import { Button, cx, EmptyState } from "./Ui";

function linkClick(href: string) {
	return (e: MouseEvent) => {
		if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
		e.preventDefault();
		navigate(href);
	};
}

/** Anti-anchoring gate shown when the rankings API answers 403. */
export function ResultsHiddenGate({
	slug,
	isDemo,
	switchingRole,
	onSwitchRole,
}: {
	slug: string;
	isDemo: boolean;
	switchingRole: boolean;
	onSwitchRole: (role: UserRole) => void;
}) {
	const voteHref = votePath(slug);
	const description = isDemo
		? "Rankings stay hidden while judging is live so judges aren't swayed by early standings. Switch to Organizer to preview them instantly."
		: "Rankings stay hidden while judging is live so judges and teams aren't swayed by early standings. They unlock for everyone when the organizer publishes results.";
	return (
		<div className="mx-auto w-full max-w-2xl px-4 py-6 sm:px-6 sm:py-8">
			<EmptyState
				icon={<EyeOff size={20} aria-hidden="true" />}
				title="Results are hidden while judging is live"
				description={description}
				action={
					<div className="flex flex-wrap justify-center gap-2">
						{isDemo ? (
							<Button variant="primary" disabled={switchingRole} onClick={() => onSwitchRole("organizer")}>
								{switchingRole ? (
									<Loader2 size={14} className="animate-spin" aria-hidden="true" />
								) : (
									<Lock size={14} aria-hidden="true" />
								)}
								Switch to Organizer
							</Button>
						) : null}
						<a
							href={voteHref}
							onClick={linkClick(voteHref)}
							className={isDemo ? SECONDARY_LINK : PRIMARY_LINK}
						>
							Cast an Audience ballot
						</a>
					</div>
				}
			/>
		</div>
	);
}

export function ResultsKpis({ ratings }: { ratings: import("../../core/types").RatingsResult }) {
	const locked = ratings.entries.filter((e) => e.separationStatus === "locked").length;
	const tiles: Array<{ label: string; value: string; hint?: string }> = [
		{
			label: "Effective comparisons",
			value: String(ratings.totalEffectiveComparisons),
		},
		{
			label: "Avg exposure",
			value: ratings.meanExposure.toFixed(1),
			hint: "per project",
		},
		{
			label: "Locked ranks",
			value: String(locked),
			hint: `of ${ratings.entries.length}`,
		},
		{
			label: "Components",
			value: String(ratings.components.length),
		},
	];

	return (
		<dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
			{tiles.map((t) => (
				<div key={t.label} className="rounded-lg border border-line bg-surface px-3 py-2">
					<dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">{t.label}</dt>
					<dd className="mt-0.5 font-mono text-lg font-semibold leading-tight tabular-nums text-ink">
						{t.value}
						{t.hint ? <span className="ml-1 text-xs font-normal text-faint">{t.hint}</span> : null}
					</dd>
				</div>
			))}
		</dl>
	);
}

type NoticeTone = "info" | "warn";

const NOTICE_STYLES: Record<NoticeTone, string> = {
	info: "border-info/30 bg-info-soft text-info",
	warn: "border-warn/35 bg-warn-soft text-warn",
};

export function ResultsNotice({
	tone,
	icon,
	title,
	children,
}: {
	tone: NoticeTone;
	icon?: ReactNode;
	title: string;
	children?: ReactNode;
}) {
	return (
		<div
			role="status"
			className={cx("flex items-start gap-2.5 rounded-xl border p-3.5 text-sm", NOTICE_STYLES[tone])}
		>
			<span className="mt-0.5 shrink-0" aria-hidden="true">
				{icon ?? (tone === "info" ? <Info size={16} /> : <AlertTriangle size={16} />)}
			</span>
			<div className="min-w-0">
				<p className="font-semibold text-ink">{title}</p>
				{children ? <div className="mt-0.5 text-muted">{children}</div> : null}
			</div>
		</div>
	);
}

export function ComponentsNotice({ count }: { count: number }) {
	return (
		<ResultsNotice
			tone="warn"
			icon={<Network size={16} />}
			title={`${count} disconnected comparison groups detected — judge cross-group matchups so ranks are comparable.`}
		>
			Projects in separate groups have never been compared (directly or indirectly), so their ratings
			live on independent scales.
		</ResultsNotice>
	);
}

export function ResultsFootnote() {
	return (
		<p className="text-xs leading-relaxed text-muted">
			Ratings come from a Bradley-Terry model: every decisive comparison nudges a project&apos;s
			Elo-style score up or down, so beating strong projects moves you more than beating weak ones. The
			95% interval is the plausible range — when two projects&apos; intervals overlap heavily, their
			order is <span className="font-medium text-ink">Close</span>, not certain.
		</p>
	);
}
