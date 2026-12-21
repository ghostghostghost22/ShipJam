/**
 * TeamPortalPage — create, edit and withdraw a project while submissions are
 * open. Teams see their own project; organizers can pick any project or create.
 */
import { useEffect, useState } from "react";
import type { EventBundle, SessionInfo, ShipJamApi, UserRole } from "../../core/api";
import { ApiError } from "../../core/api";
import { isWithdrawn } from "../../core/matchmaking";
import { PHASE_META } from "../components/AppChrome";
import { ProjectForm } from "../components/ProjectForm";
import {
	SubmissionLockBanner,
	TeamProjectHeader,
	TeamRoleGate,
} from "../components/TeamPortalParts";
import { Select } from "../components/Ui";
import {
	buildProjectCreateInput,
	buildProjectPatch,
	emptyProjectForm,
	type ProjectFormState,
	projectToForm,
} from "../lib/projectForm";
import type { PushToast } from "../lib/uiTypes";

const NEW_PROJECT = "__new__";

export interface TeamPortalPageProps {
	slug: string;
	api: ShipJamApi;
	bundle: EventBundle;
	session: SessionInfo | null;
	onSwitchRole: (role: UserRole) => void;
	switchingRole: boolean;
	onRefresh: () => void;
	pushToast: PushToast;
	/** True only when the Worker reports an R2 bucket is attached. */
	r2Enabled?: boolean;
}

export function TeamPortalPage(props: TeamPortalPageProps) {
	const {
		slug,
		api,
		bundle,
		session,
		onSwitchRole,
		switchingRole,
		onRefresh,
		pushToast,
		r2Enabled = false,
	} = props;
	const event = bundle.event;
	const role: UserRole = session?.role ?? "public";
	const canManage = role === "team" || role === "organizer";
	const openPhase = event.phase === "registration" || event.phase === "submissions";

	const [pickedId, setPickedId] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const [apiError, setApiError] = useState<string | null>(null);
	const [confirmWithdraw, setConfirmWithdraw] = useState(false);
	const [withdrawing, setWithdrawing] = useState(false);

	const organizerId = pickedId ?? bundle.projects[0]?.id ?? NEW_PROJECT;
	const project =
		role === "team"
			? (bundle.projects.find((p) => p.id === session?.teamProjectId) ?? null)
			: role === "organizer" && organizerId !== NEW_PROJECT
				? (bundle.projects.find((p) => p.id === organizerId) ?? null)
				: null;
	const creating = project === null;
	const projectId = project?.id ?? null;

	// Switching target project clears stale API errors and withdraw confirmation.
	useEffect(() => {
		setApiError(null);
		setConfirmWithdraw(false);
	}, [projectId, creating]);

	const handleSave = async (formState: ProjectFormState) => {
		if (saving) return;
		setSaving(true);
		setApiError(null);
		try {
			if (project) {
				await api.updateProject(slug, project.id, buildProjectPatch(formState));
				pushToast(`Saved changes to ${formState.title.trim()}`, "ok");
			} else {
				const created = await api.createProject(slug, buildProjectCreateInput(formState));
				pushToast(`Submitted ${created.title} — it's on the expo floor`, "ok");
				if (role === "organizer") setPickedId(created.id);
			}
			onRefresh();
		} catch (err) {
			const msg =
				err instanceof ApiError ? err.message : "Could not save your project. Please try again.";
			setApiError(msg);
			pushToast(msg, "alert");
		} finally {
			setSaving(false);
		}
	};

	const handleWithdraw = async () => {
		if (!project || withdrawing) return;
		setWithdrawing(true);
		try {
			await api.withdrawProject(slug, project.id);
			setConfirmWithdraw(false);
			pushToast(`${project.title} was withdrawn`, "info");
			onRefresh();
		} catch (err) {
			pushToast(
				err instanceof ApiError ? err.message : "Could not withdraw the project. Please try again.",
				"alert",
			);
		} finally {
			setWithdrawing(false);
		}
	};

	const handleUploadImage = async (
		file: File,
	): Promise<{ ok: true; imageUrl: string } | { ok: false; error: string }> => {
		if (!project) return { ok: false, error: "Save the project before uploading an image." };
		try {
			const updated = await api.uploadProjectImage(slug, project.id, file);
			if (!updated.imageUrl) return { ok: false, error: "The upload did not return an image URL." };
			pushToast("Cover image uploaded", "ok");
			onRefresh();
			return { ok: true, imageUrl: updated.imageUrl };
		} catch (err) {
			return {
				ok: false,
				error: err instanceof ApiError ? err.message : "Could not upload the image. Please try again.",
			};
		}
	};

	const createDisabled = !openPhase;
	const editDisabled = !openPhase && role !== "organizer";
	const canWithdraw =
		Boolean(project && !isWithdrawn(project)) && (role === "organizer" || openPhase);
	const phaseMeta = PHASE_META[event.phase];

	return (
		<div className="mx-auto max-w-3xl px-4 py-5 sm:px-6">
			<header className="mb-4 min-w-0">
				<p className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">
					Team submission portal
				</p>
				<h1 className="font-display text-2xl font-bold tracking-tight break-words text-ink">
					{event.name}
				</h1>
			</header>

			{session === null ? (
				<p role="status" className="text-sm text-muted">
					Checking your session…
				</p>
			) : !canManage ? (
				<TeamRoleGate
					slug={slug}
					role={role}
					isDemoEvent={event.isDemo}
					switchingRole={switchingRole}
					onSwitchRole={onSwitchRole}
				/>
			) : (
				<div className="space-y-4">
					{!openPhase ? <SubmissionLockBanner phase={event.phase} role={role} /> : null}

					{role === "organizer" ? (
						<div className="flex flex-col gap-1.5 text-sm font-medium text-ink">
							<label htmlFor="team-project-picker">Managing project</label>
							<Select
								id="team-project-picker"
								value={organizerId}
								onChange={(e) => setPickedId(e.target.value)}
								className="max-w-md"
							>
								<option value={NEW_PROJECT}>＋ New project…</option>
								{bundle.projects.map((p) => (
									<option key={p.id} value={p.id}>
										{p.title}
										{isWithdrawn(p) ? " (withdrawn)" : ""}
									</option>
								))}
							</Select>
						</div>
					) : null}

					{project ? (
						<TeamProjectHeader
							slug={slug}
							project={project}
							tracks={event.tracks}
							canWithdraw={canWithdraw}
							withdrawing={withdrawing}
							confirming={confirmWithdraw}
							onAskWithdraw={() => setConfirmWithdraw(true)}
							onCancelWithdraw={() => setConfirmWithdraw(false)}
							onConfirmWithdraw={() => void handleWithdraw()}
						/>
					) : null}

					<section className="rounded-xl border border-line bg-surface p-4 sm:p-5">
						<div className="mb-4">
							<h2 className="font-display text-lg font-bold tracking-tight text-ink">
								{creating ? "Submit your project" : "Edit project"}
							</h2>
							{creating && !openPhase ? (
								<p className="mt-1 text-sm text-muted">
									New submissions are closed while the event is in {phaseMeta.label} ({event.phase}).
								</p>
							) : creating && event.isDemo && event.phase === "judging" ? (
								<p className="mt-1 text-sm text-muted">
									This demo event is already in Judging — organizers can switch the phase back to Submissions
									to try creating a project.
								</p>
							) : null}
						</div>
						<ProjectForm
							key={`${creating ? "create" : "edit"}-${project?.id ?? "new"}`}
							mode={creating ? "create" : "edit"}
							tracks={event.tracks}
							initial={creating ? emptyProjectForm(event.tracks[0]?.id) : projectToForm(project)}
							disabled={creating ? createDisabled : editDisabled}
							submitting={saving}
							apiError={apiError}
							onSave={handleSave}
							uploadImage={r2Enabled && project && !editDisabled ? handleUploadImage : undefined}
						/>
					</section>
				</div>
			)}
		</div>
	);
}
