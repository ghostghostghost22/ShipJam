/**
 * OrganizerJudgesTab — "Judges & Invites": invite creation with one-time
 * link + QR result, and the organizer-only judge roster (track scope, pair
 * cap, private COI tags, check-in toggle and inline editing).
 */
import { useEffect, useState } from "react";
import type {
	CreatedInviteResult,
	EventBundle,
	SanitizedJudge,
	ShipJamApi,
} from "../../../core/api";
import { ApiError } from "../../../core/api";
import type { PushToast } from "../../lib/uiTypes";
import { Badge } from "../Ui";
import { InviteForm } from "./InviteForm";
import { InviteResultCard } from "./InviteResultCard";
import { JudgeRoster } from "./JudgeRoster";
import { ErrorRow, LoadingRow, Panel } from "./OrganizerUi";

export interface OrganizerJudgesTabProps {
	slug: string;
	api: ShipJamApi;
	bundle: EventBundle;
	onRefresh: () => void;
	pushToast: PushToast;
}

export function OrganizerJudgesTab({
	slug,
	api,
	bundle,
	onRefresh,
	pushToast,
}: OrganizerJudgesTabProps) {
	const [judges, setJudges] = useState<SanitizedJudge[] | null>(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [tick, setTick] = useState(0);
	const [latestInvite, setLatestInvite] = useState<CreatedInviteResult | null>(null);

	useEffect(() => {
		let cancelled = false;
		setLoading(true);
		setError(null);
		api
			.listJudges(slug)
			.then((list) => {
				if (!cancelled) setJudges(list);
			})
			.catch((err) => {
				if (!cancelled) {
					setError(err instanceof ApiError ? err.message : "Could not load the judge roster.");
				}
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [slug, api, bundle.serverVersion, tick]);

	const checkedIn = (judges ?? []).filter((j) => j.checkedIn).length;
	const reload = () => {
		setTick((t) => t + 1);
		onRefresh();
	};

	return (
		<div className="space-y-4">
			{latestInvite ? (
				<InviteResultCard
					key={latestInvite.invite.id}
					slug={slug}
					result={latestInvite}
					pushToast={pushToast}
					onDismiss={() => setLatestInvite(null)}
				/>
			) : null}

			{/* Two columns only from xl: the roster table needs ~644px, and at lg it
			    only got ~668px total before padding — clipping the Actions column. */}
			<div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] xl:items-start">
				<div className="order-2 min-w-0 xl:order-1">
					<Panel
						title="Judges"
						description="Track scope, pair cap, private conflict-of-interest tags and check-in status."
						actions={
							<Badge tone={checkedIn > 0 ? "ok" : "neutral"}>
								{checkedIn} of {judges?.length ?? bundle.judges.length} checked in
							</Badge>
						}
					>
						{loading && !judges ? (
							<LoadingRow label="Loading judge roster…" />
						) : error && !judges ? (
							<ErrorRow message={error} onRetry={() => setTick((t) => t + 1)} />
						) : (
							<>
								{error ? (
									<div className="mb-3">
										<ErrorRow message={error} onRetry={() => setTick((t) => t + 1)} />
									</div>
								) : null}
								<JudgeRoster
									slug={slug}
									api={api}
									judges={judges ?? []}
									tracks={bundle.event.tracks}
									onChanged={reload}
									pushToast={pushToast}
								/>
							</>
						)}
					</Panel>
				</div>

				<div className="order-1 min-w-0 xl:order-2">
					<InviteForm
						slug={slug}
						api={api}
						bundle={bundle}
						onCreated={(result) => {
							setLatestInvite(result);
							onRefresh();
						}}
					/>
				</div>
			</div>
		</div>
	);
}
