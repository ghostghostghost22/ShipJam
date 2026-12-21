/**
 * PrintCenterPage — `/e/:slug/print`: preview and print QR table tents or
 * award certificates. Screen previews use the white "paper world" (`sj-paper`)
 * so dark mode already shows what will hit the printer; `.sj-no-print` chrome
 * is hidden by `print.css` under `@media print`.
 */
import { Award, Info, Printer, QrCode } from "lucide-react";
import { useState } from "react";
import type { EventBundle, SessionInfo, ShipJamApi, UserRole } from "../../core/api";
import { PrintCertificates } from "../components/print/PrintCertificates";
import { PrintTableTents } from "../components/print/PrintTableTents";
import { Badge, Button, cx, FOCUS_RING } from "../components/Ui";

export interface PrintCenterPageProps {
	slug: string;
	api: ShipJamApi;
	bundle: EventBundle;
	session: SessionInfo | null;
	onSwitchRole: (role: UserRole) => void;
	switchingRole: boolean;
}

type PrintTab = "tents" | "certs";

const TABS: Array<{ key: PrintTab; label: string; icon: typeof QrCode }> = [
	{ key: "tents", label: "QR Table Tents", icon: QrCode },
	{ key: "certs", label: "Award Certificates", icon: Award },
];

export function PrintCenterPage(props: PrintCenterPageProps) {
	const { slug, api, bundle, session, onSwitchRole, switchingRole } = props;
	const [tab, setTab] = useState<PrintTab>("tents");
	const isOrganizer = session?.role === "organizer";

	return (
		<div className="sj-print-root mx-auto max-w-6xl space-y-4 px-4 py-5 sm:px-6 sm:py-6">
			<header className="min-w-0">
				<div className="flex flex-wrap items-center gap-2">
					<span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-faint">
						<Printer size={13} aria-hidden="true" />
						Print Center
					</span>
					<Badge tone="neutral">{bundle.event.name}</Badge>
					{isOrganizer ? <Badge tone="accent">Organizer preview</Badge> : null}
				</div>
				<h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-ink sm:text-[1.75rem]">
					Print Center
				</h1>
				<p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted">
					Print-ready table tents with QR codes and award certificates. Everything is generated locally
					in your browser — nothing is uploaded or sent anywhere.
				</p>
			</header>

			<div className="sj-no-print flex flex-wrap items-center gap-3 rounded-xl border border-info/25 bg-info-soft px-3.5 py-3">
				<Info size={16} aria-hidden="true" className="shrink-0 text-info" />
				<p className="min-w-0 flex-1 basis-56 text-xs leading-relaxed text-ink sm:text-sm">
					Optimized for US Letter / A4 — Dark Mode automatically prints cleanly on white paper.
				</p>
				<Button size="sm" variant="primary" className="shrink-0" onClick={() => window.print()}>
					<Printer size={14} aria-hidden="true" />
					Print
				</Button>
			</div>

			<div className="sj-no-print flex flex-wrap items-center justify-between gap-2 border-b border-line">
				<div role="tablist" aria-label="Print Center sections" className="flex items-center gap-1">
					{TABS.map((t) => {
						const active = tab === t.key;
						const Icon = t.icon;
						return (
							<button
								key={t.key}
								type="button"
								role="tab"
								id={`print-tab-${t.key}`}
								aria-selected={active}
								aria-controls={`print-panel-${t.key}`}
								onClick={() => setTab(t.key)}
								className={cx(
									"-mb-px inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 text-sm font-medium transition-colors sm:px-3",
									active
										? "border-[var(--accent)] text-ink"
										: "border-transparent text-muted hover:text-ink",
									FOCUS_RING,
								)}
							>
								<Icon size={15} aria-hidden="true" />
								{t.label}
							</button>
						);
					})}
				</div>
				<p className="hidden pb-2 text-[11px] text-faint sm:block">
					Printing uses your browser&apos;s print dialog — choose US Letter or A4.
				</p>
			</div>

			<section
				id={`print-panel-${tab}`}
				role="tabpanel"
				aria-labelledby={`print-tab-${tab}`}
				className="min-w-0"
			>
				{tab === "tents" ? (
					<PrintTableTents
						slug={slug}
						eventName={bundle.event.name}
						tracks={bundle.event.tracks}
						projects={bundle.projects}
					/>
				) : (
					<PrintCertificates
						slug={slug}
						api={api}
						bundle={bundle}
						role={session?.role ?? "public"}
						onSwitchRole={onSwitchRole}
						switchingRole={switchingRole}
					/>
				)}
			</section>
		</div>
	);
}
