/**
 * InviteResultCard — one-time display of a freshly created invite: share URL,
 * local QR code, copy buttons and the "shown once" warning. This UI never
 * emails; sharing the link or QR needs no integration setup (the API accepts
 * an optional `sendToEmail` when Resend is configured).
 */
import { Check, Copy, QrCode, X } from "lucide-react";
import { useState } from "react";
import type { CreatedInviteResult } from "../../../core/api";
import { copyTextToClipboard } from "../../lib/download";
import { formatInviteShareUrl } from "../../lib/organizerModel";
import type { PushToast } from "../../lib/uiTypes";
import { ROLE_LABEL } from "../../lib/uiTypes";
import { QrCodeSvg } from "../QrCodeSvg";
import { Badge, Button, Input } from "../Ui";
import { Panel } from "./OrganizerUi";

export interface InviteResultCardProps {
	slug: string;
	result: CreatedInviteResult;
	pushToast: PushToast;
	onDismiss?: () => void;
}

function formatExpiry(iso: string | undefined): string {
	if (!iso) return "No expiry";
	const date = new Date(iso);
	return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

export function InviteResultCard({ slug, result, pushToast, onDismiss }: InviteResultCardProps) {
	const [copied, setCopied] = useState<"link" | "token" | null>(null);
	const origin = typeof window !== "undefined" ? window.location.origin : "";
	const shareUrl = formatInviteShareUrl(result.url, origin);
	const roleLabel = ROLE_LABEL[result.invite.role];

	const copy = async (kind: "link" | "token") => {
		const text = kind === "link" ? shareUrl : result.token;
		const ok = await copyTextToClipboard(text);
		if (ok) {
			setCopied(kind);
			pushToast(kind === "link" ? "Invite link copied." : "Invite token copied.", "ok");
			window.setTimeout(() => setCopied((prev) => (prev === kind ? null : prev)), 2000);
		} else {
			pushToast("Couldn't copy automatically — select the text and copy it manually.", "alert");
		}
	};

	return (
		<div data-invite-result={result.invite.id}>
			<Panel
				title="Invite created"
				description={`${roleLabel} invite${result.invite.label ? ` · ${result.invite.label}` : ""}`}
				actions={
					<>
						<Badge tone="warn">Shown once</Badge>
						{onDismiss ? (
							<Button variant="ghost" size="sm" onClick={onDismiss}>
								<X size={13} aria-hidden="true" />
								Dismiss
							</Button>
						) : null}
					</>
				}
			>
				<p
					role="status"
					className="rounded-lg border border-warn/35 bg-warn-soft px-3 py-2 text-xs leading-relaxed text-warn"
				>
					<span className="font-semibold">Save or share this now</span> — only its SHA-256 hash is stored
					on the server. If you close or dismiss this card you will need to create a new invite.
				</p>

				<div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-start">
					<div className="flex shrink-0 justify-center rounded-xl border border-line bg-subtle/40 p-2.5 sm:order-2">
						<div className="w-36 sm:w-40">
							<QrCodeSvg value={shareUrl} label={`QR code to join ${slug} as ${roleLabel}`} />
						</div>
					</div>

					<div className="min-w-0 flex-1 space-y-3">
						<div>
							<label
								htmlFor={`invite-share-url-${result.invite.id}`}
								className="mb-1 block text-xs font-medium text-muted"
							>
								Share link (join page)
							</label>
							<Input
								id={`invite-share-url-${result.invite.id}`}
								readOnly
								value={shareUrl}
								onFocus={(e) => e.currentTarget.select()}
								className="font-mono text-xs"
							/>
							<p className="mt-1 text-[11px] text-muted">
								Opening the link only prefills the token — nothing is redeemed until the recipient clicks{" "}
								<span className="font-medium text-ink">Accept invite</span>.
							</p>
						</div>

						<div>
							<p className="mb-1 text-xs font-medium text-muted">Invite token</p>
							<code className="block break-all rounded-lg border border-line bg-subtle/40 px-2.5 py-1.5 font-mono text-[11px] text-ink">
								{result.token}
							</code>
						</div>

						<dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
							<div>
								<dt className="text-faint">Role</dt>
								<dd className="font-medium text-ink">{roleLabel}</dd>
							</div>
							<div>
								<dt className="text-faint">Expires</dt>
								<dd className="text-ink">{formatExpiry(result.invite.expiresAt)}</dd>
							</div>
						</dl>

						<div className="flex flex-wrap items-center gap-2">
							<Button variant="primary" size="sm" onClick={() => void copy("link")}>
								{copied === "link" ? (
									<Check size={13} aria-hidden="true" />
								) : (
									<Copy size={13} aria-hidden="true" />
								)}
								{copied === "link" ? "Link copied" : "Copy link"}
							</Button>
							<Button variant="secondary" size="sm" onClick={() => void copy("token")}>
								{copied === "token" ? (
									<Check size={13} aria-hidden="true" />
								) : (
									<Copy size={13} aria-hidden="true" />
								)}
								{copied === "token" ? "Token copied" : "Copy token"}
							</Button>
						</div>
						<p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted">
							<QrCode size={13} aria-hidden="true" className="mt-0.5 shrink-0" />
							Share the link or QR code directly — no email setup is needed.
						</p>
					</div>
				</div>
			</Panel>
		</div>
	);
}
