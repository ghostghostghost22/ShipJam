/**
 * AuditLogPanel — newest-first audit viewer (`api.getAuditLogs(slug, {limit:100})`)
 * with free-text search and an action filter. Each row shows a monospace
 * timestamp, actor + role badge, action pill, target and a safe detail summary.
 */
import { RefreshCw, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { AuditLogEntry, EventBundle, ShipJamApi, UserRole } from "../../../core/api";
import { ApiError } from "../../../core/api";
import { formatAuditDetail } from "../../lib/organizerModel";
import { ROLE_LABEL } from "../../lib/uiTypes";
import { Badge, Button, Input, Select, type Tone } from "../Ui";
import { ErrorRow, LoadingRow, Panel } from "./OrganizerUi";

const ROLE_TONE: Record<UserRole, Tone> = {
	public: "neutral",
	team: "ok",
	judge: "info",
	organizer: "accent",
};

function formatAuditTime(iso: string): string {
	if (!iso) return "—";
	return iso
		.replace("T", " ")
		.replace(/\.\d+Z?$/, "")
		.replace(/Z$/, "");
}

export interface AuditLogPanelProps {
	slug: string;
	api: ShipJamApi;
	bundle: EventBundle;
}

export function AuditLogPanel({ slug, api, bundle }: AuditLogPanelProps) {
	const [entries, setEntries] = useState<AuditLogEntry[] | null>(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [tick, setTick] = useState(0);
	const [query, setQuery] = useState("");
	const [actionFilter, setActionFilter] = useState("all");

	useEffect(() => {
		let cancelled = false;
		setLoading(true);
		api
			.getAuditLogs(slug, { limit: 100 })
			.then((list) => {
				if (cancelled) return;
				setEntries(list);
				setError(null);
			})
			.catch((err) => {
				if (!cancelled) {
					setError(err instanceof ApiError ? err.message : "Could not load the audit log.");
				}
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [slug, api, bundle.serverVersion, tick]);

	const actions = useMemo(() => {
		const unique = new Set((entries ?? []).map((e) => e.action));
		return [...unique].sort((a, b) => a.localeCompare(b));
	}, [entries]);
	const effectiveAction =
		actionFilter !== "all" && actions.includes(actionFilter) ? actionFilter : "all";

	const filtered = useMemo(() => {
		const list = entries ?? [];
		const q = query.trim().toLowerCase();
		return list.filter((entry) => {
			if (effectiveAction !== "all" && entry.action !== effectiveAction) return false;
			if (!q) return true;
			const haystack = [
				entry.action,
				entry.actorId,
				entry.actorRole,
				entry.targetId ?? "",
				entry.createdAt,
				formatAuditDetail(entry),
			]
				.join(" ")
				.toLowerCase();
			return haystack.includes(q);
		});
	}, [entries, effectiveAction, query]);

	return (
		<Panel
			title="Audit log"
			description="Latest 100 entries, newest first. Search actions, actors, targets and details."
			actions={
				<Button variant="ghost" size="sm" disabled={loading} onClick={() => setTick((t) => t + 1)}>
					<RefreshCw size={13} className={loading ? "animate-spin" : undefined} aria-hidden="true" />
					Refresh
				</Button>
			}
		>
			<div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]">
				<div className="relative">
					<Search
						size={14}
						aria-hidden="true"
						className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint"
					/>
					<Input
						type="search"
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder="Search action, actor, target or detail…"
						aria-label="Search audit log"
						className="pl-8"
					/>
				</div>
				<div>
					<label htmlFor="audit-action-filter" className="sr-only">
						Filter by action
					</label>
					<Select
						id="audit-action-filter"
						value={effectiveAction}
						onChange={(e) => setActionFilter(e.target.value)}
					>
						<option value="all">All actions ({entries?.length ?? 0})</option>
						{actions.map((action) => (
							<option key={action} value={action}>
								{action}
							</option>
						))}
					</Select>
				</div>
			</div>

			{loading && !entries ? (
				<LoadingRow label="Loading audit log…" />
			) : error && !entries ? (
				<ErrorRow message={error} onRetry={() => setTick((t) => t + 1)} />
			) : (
				<>
					{error ? (
						<div className="mb-3">
							<ErrorRow message={error} onRetry={() => setTick((t) => t + 1)} />
						</div>
					) : null}
					{entries && entries.length > 0 ? (
						<p className="mb-2 text-[11px] text-muted">
							Showing {filtered.length} of {entries.length} loaded{" "}
							{entries.length === 1 ? "entry" : "entries"} (latest 100 max).
							{loading ? " Refreshing…" : ""}
						</p>
					) : null}

					{!entries || entries.length === 0 ? (
						<p className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">
							No audit entries recorded for this event yet.
						</p>
					) : filtered.length === 0 ? (
						<p className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">
							No audit entries match these filters.{" "}
							<button
								type="button"
								className="font-medium text-accent underline-offset-2 hover:underline"
								onClick={() => {
									setQuery("");
									setActionFilter("all");
								}}
							>
								Clear filters
							</button>
						</p>
					) : (
						<ul className="space-y-1.5">
							{filtered.map((entry) => {
								const detail = formatAuditDetail(entry);
								const showDetail =
									detail !== "—" && !(entry.targetId && detail === `Target: ${entry.targetId}`);
								return (
									<li key={entry.id} className="rounded-lg border border-line bg-surface px-3 py-2.5">
										<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
											<time
												dateTime={entry.createdAt}
												title={entry.createdAt}
												className="font-mono text-[11px] tabular-nums text-faint"
											>
												{formatAuditTime(entry.createdAt)}
											</time>
											<Badge tone="accent" className="font-mono">
												{entry.action}
											</Badge>
											<Badge tone={ROLE_TONE[entry.actorRole] ?? "neutral"}>
												{ROLE_LABEL[entry.actorRole] ?? entry.actorRole}
											</Badge>
											<span className="break-all font-mono text-[11px] text-muted">{entry.actorId}</span>
										</div>
										{entry.targetId ? (
											<p className="mt-1 text-[11px] text-muted">
												Target <span className="break-all font-mono text-ink">{entry.targetId}</span>
											</p>
										) : null}
										{showDetail ? (
											<p className="mt-1 break-words text-xs leading-relaxed text-ink">{detail}</p>
										) : null}
									</li>
								);
							})}
						</ul>
					)}
				</>
			)}
		</Panel>
	);
}
