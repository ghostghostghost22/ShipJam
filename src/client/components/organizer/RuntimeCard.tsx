/**
 * RuntimeCard — honest Runtime & Optional Integrations card driven strictly by
 * `systemStatus`: which storage mode is active and which optional integrations
 * (Resend email, Discord webhook, R2 uploads) are configured. The card only
 * reports status; it never sends email, posts webhooks or uploads files itself.
 */
import { CircleCheck, CircleDashed } from "lucide-react";
import type { SystemStatus } from "../../../core/api";
import { Badge } from "../Ui";
import { Panel } from "./OrganizerUi";

function IntegrationRow({
	label,
	detail,
	configured,
}: {
	label: string;
	detail: string;
	configured: boolean;
}) {
	return (
		<li className="flex items-start justify-between gap-3 px-3 py-2.5">
			<div className="min-w-0">
				<p className="text-sm font-medium text-ink">{label}</p>
				<p className="mt-0.5 text-xs text-muted">{detail}</p>
			</div>
			<Badge tone={configured ? "ok" : "neutral"} className="mt-0.5 shrink-0">
				{configured ? (
					<CircleCheck size={11} aria-hidden="true" />
				) : (
					<CircleDashed size={11} aria-hidden="true" />
				)}
				{configured ? "Configured" : "Not set (optional)"}
			</Badge>
		</li>
	);
}

export function RuntimeCard({ systemStatus }: { systemStatus: SystemStatus }) {
	const isD1 = systemStatus.mode === "d1";
	const { resend, discord, r2 } = systemStatus.integrations;
	return (
		<Panel
			title="Runtime & optional integrations"
			description="Reported live by /api/system/status — only whether each binding or secret is present."
		>
			<ul className="divide-y divide-line rounded-lg border border-line">
				<li className="flex items-start justify-between gap-3 px-3 py-2.5">
					<div className="min-w-0">
						<p className="text-sm font-medium text-ink">Storage</p>
						<p className="mt-0.5 text-xs text-muted">
							{isD1
								? "Cloudflare D1 is attached; data persists in the database."
								: "No D1 binding attached — demo changes persist in this tab's sessionStorage: they survive reload and clear when the tab closes."}
						</p>
					</div>
					<Badge tone={isD1 ? "ok" : "info"} className="mt-0.5 shrink-0">
						{isD1 ? "D1 Live" : "Browser Demo"}
					</Badge>
				</li>
				<IntegrationRow
					label="Resend Email"
					detail={
						resend
							? "RESEND_API_KEY is set. Invite emails can be sent via Resend (manual copy and QR links still work)."
							: "No RESEND_API_KEY set. Share invite links or QR codes directly — no email setup needed."
					}
					configured={resend}
				/>
				<IntegrationRow
					label="Discord Webhook"
					detail={
						discord
							? "DISCORD_WEBHOOK_URL is set. Phase transitions post non-blocking updates with mentions disabled."
							: "No DISCORD_WEBHOOK_URL set (not needed for core judging)."
					}
					configured={discord}
				/>
				<IntegrationRow
					label="R2 Uploads"
					detail={
						r2
							? "UPLOADS bucket is bound. Teams and organizers can upload PNG, JPEG, or WebP covers (max 5 MB)."
							: "No UPLOADS bucket bound. Projects can still link to external images."
					}
					configured={r2}
				/>
			</ul>
			<p className="mt-2.5 text-[11px] text-muted">
				Optional email, Discord and R2 features activate automatically once their key or binding is
				configured. This card displays status only.
			</p>
		</Panel>
	);
}
