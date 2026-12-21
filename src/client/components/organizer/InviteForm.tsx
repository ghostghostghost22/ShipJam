/**
 * InviteForm — creates a judge, team or organizer invite through
 * `api.createInvite(slug, input)`: role, optional label, max uses (1–1000),
 * expiry preset (24h / 72h / 7 days) and an optional judge or project binding.
 * The returned token is shown exactly once by the parent's InviteResultCard.
 */
import { Loader2, Plus } from "lucide-react";
import { useState } from "react";
import type { CreatedInviteResult, EventBundle, InviteInput, ShipJamApi } from "../../../core/api";
import { ApiError } from "../../../core/api";
import { expiryPresetToIso, type InviteExpiryPreset } from "../../lib/organizerModel";
import { Button, Input, Select } from "../Ui";
import { Panel } from "./OrganizerUi";

type InviteRole = InviteInput["role"];

const ROLE_OPTIONS: Array<{ value: InviteRole; label: string; hint: string }> = [
	{ value: "judge", label: "Judge", hint: "Signs in a judge who votes on pairs." },
	{ value: "team", label: "Team", hint: "Signs in a team to submit and edit its project." },
	{
		value: "organizer",
		label: "Organizer",
		hint: "Grants full control, including settings and exports.",
	},
];

const EXPIRY_OPTIONS: Array<{ value: InviteExpiryPreset; label: string }> = [
	{ value: "24h", label: "24 hours" },
	{ value: "72h", label: "72 hours (3 days)" },
	{ value: "7d", label: "7 days" },
];

export interface InviteFormProps {
	slug: string;
	api: ShipJamApi;
	bundle: EventBundle;
	onCreated: (result: CreatedInviteResult) => void;
}

export function InviteForm({ slug, api, bundle, onCreated }: InviteFormProps) {
	const [role, setRole] = useState<InviteRole>("judge");
	const [label, setLabel] = useState("");
	const [maxUses, setMaxUses] = useState("1");
	const [expiry, setExpiry] = useState<InviteExpiryPreset>("7d");
	const [bindingId, setBindingId] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const roleHint = ROLE_OPTIONS.find((o) => o.value === role)?.hint ?? "";
	const projects = [...bundle.projects].sort((a, b) => a.title.localeCompare(b.title));
	const judges = [...bundle.judges].sort((a, b) => a.name.localeCompare(b.name));

	const changeRole = (next: InviteRole) => {
		setRole(next);
		setBindingId("");
		setError(null);
	};

	const submit = async () => {
		if (busy) return;
		setError(null);
		const trimmedLabel = label.trim();
		if (trimmedLabel.length > 120) {
			setError("Label must be 120 characters or fewer.");
			return;
		}
		const uses = Number(maxUses);
		if (!Number.isInteger(uses) || uses < 1 || uses > 1000) {
			setError("Max uses must be a whole number from 1 to 1000.");
			return;
		}
		const input: InviteInput = {
			role,
			maxUses: uses,
			// Recomputed at submit time so the expiry is always in the future.
			expiresAt: expiryPresetToIso(expiry, Date.now()),
		};
		if (trimmedLabel) input.label = trimmedLabel;
		if (role === "judge" && bindingId) input.judgeId = bindingId;
		if (role === "team" && bindingId) input.projectId = bindingId;

		setBusy(true);
		try {
			const result = await api.createInvite(slug, input);
			setLabel("");
			setBindingId("");
			onCreated(result);
		} catch (err) {
			setError(err instanceof ApiError ? err.message : "Could not create the invite.");
		} finally {
			setBusy(false);
		}
	};

	return (
		<Panel
			title="Create invite"
			description="The link and QR code are shown once after creation — copy them before leaving the page."
		>
			<form
				className="space-y-3"
				onSubmit={(e) => {
					e.preventDefault();
					void submit();
				}}
			>
				<div>
					<label htmlFor="invite-role" className="mb-1 block text-xs font-medium text-muted">
						Role
					</label>
					<Select
						id="invite-role"
						value={role}
						onChange={(e) => changeRole(e.target.value as InviteRole)}
					>
						{ROLE_OPTIONS.map((option) => (
							<option key={option.value} value={option.value}>
								{option.label}
							</option>
						))}
					</Select>
					<p className="mt-1 text-[11px] text-muted">{roleHint}</p>
				</div>

				<div>
					<label htmlFor="invite-label" className="mb-1 block text-xs font-medium text-muted">
						Label <span className="font-normal text-faint">(optional, e.g. a name or desk)</span>
					</label>
					<Input
						id="invite-label"
						value={label}
						onChange={(e) => setLabel(e.target.value)}
						placeholder="e.g. Judge — Ada"
						maxLength={140}
					/>
				</div>

				<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<div>
						<label htmlFor="invite-max-uses" className="mb-1 block text-xs font-medium text-muted">
							Max uses (1–1000)
						</label>
						<Input
							id="invite-max-uses"
							type="number"
							inputMode="numeric"
							min={1}
							max={1000}
							step={1}
							value={maxUses}
							onChange={(e) => setMaxUses(e.target.value)}
						/>
					</div>
					<div>
						<label htmlFor="invite-expiry" className="mb-1 block text-xs font-medium text-muted">
							Expires in
						</label>
						<Select
							id="invite-expiry"
							value={expiry}
							onChange={(e) => setExpiry(e.target.value as InviteExpiryPreset)}
						>
							{EXPIRY_OPTIONS.map((option) => (
								<option key={option.value} value={option.value}>
									{option.label}
								</option>
							))}
						</Select>
					</div>
				</div>

				{role === "judge" ? (
					<div>
						<label htmlFor="invite-judge" className="mb-1 block text-xs font-medium text-muted">
							Bind to judge <span className="font-normal text-faint">(optional)</span>
						</label>
						<Select id="invite-judge" value={bindingId} onChange={(e) => setBindingId(e.target.value)}>
							<option value="">Open judge invite (no judge preselected)</option>
							{judges.map((judge) => (
								<option key={judge.id} value={judge.id}>
									{judge.name}
								</option>
							))}
						</Select>
					</div>
				) : null}

				{role === "team" ? (
					<div>
						<label htmlFor="invite-project" className="mb-1 block text-xs font-medium text-muted">
							Bind to project <span className="font-normal text-faint">(optional)</span>
						</label>
						<Select id="invite-project" value={bindingId} onChange={(e) => setBindingId(e.target.value)}>
							<option value="">Open team invite (no project preselected)</option>
							{projects.map((project) => (
								<option key={project.id} value={project.id}>
									{project.title}
									{project.status === "withdrawn" ? " (withdrawn)" : ""}
								</option>
							))}
						</Select>
					</div>
				) : null}

				{error ? (
					<p role="alert" className="text-xs font-medium text-alert">
						{error}
					</p>
				) : null}

				<div className="flex flex-wrap items-center gap-2">
					<Button type="submit" variant="primary" size="sm" disabled={busy}>
						{busy ? (
							<Loader2 size={13} className="animate-spin" aria-hidden="true" />
						) : (
							<Plus size={14} aria-hidden="true" />
						)}
						{busy ? "Creating…" : "Create invite"}
					</Button>
					<span className="text-[11px] text-muted">
						No email is sent — share the link or QR yourself.
					</span>
				</div>
			</form>
		</Panel>
	);
}
