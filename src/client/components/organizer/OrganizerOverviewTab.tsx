/**
 * OrganizerOverviewTab — "Phase & Settings": phase pipeline, event settings
 * form and the Runtime & Integrations card.
 */
import { SlidersHorizontal } from "lucide-react";
import type { EventBundle, ShipJamApi, SystemStatus } from "../../../core/api";
import type { PushToast } from "../../lib/uiTypes";
import { EventSettingsForm } from "./EventSettingsForm";
import { PhasePipeline } from "./PhasePipeline";
import { RuntimeCard } from "./RuntimeCard";

export interface OrganizerOverviewTabProps {
	slug: string;
	api: ShipJamApi;
	bundle: EventBundle;
	systemStatus: SystemStatus;
	onChanged: () => void;
	pushToast: PushToast;
}

export function OrganizerOverviewTab({
	slug,
	api,
	bundle,
	systemStatus,
	onChanged,
	pushToast,
}: OrganizerOverviewTabProps) {
	return (
		<div className="space-y-4">
			<PhasePipeline
				slug={slug}
				api={api}
				bundle={bundle}
				onChanged={onChanged}
				pushToast={pushToast}
			/>
			<div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start">
				<div className="min-w-0">
					<div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.1em] text-faint">
						<SlidersHorizontal size={12} aria-hidden="true" />
						Settings
					</div>
					<EventSettingsForm
						key={`settings-${slug}`}
						slug={slug}
						api={api}
						event={bundle.event}
						onChanged={onChanged}
						pushToast={pushToast}
					/>
				</div>
				<RuntimeCard systemStatus={systemStatus} />
			</div>
		</div>
	);
}
