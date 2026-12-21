/**
 * FloorMapPage — `/e/:slug/map`: interactive SVG blueprint of the expo floor.
 * Everyone can filter by track and inspect tables; organizers additionally get
 * a "By Coverage" anti-anchoring colour mode, drag-to-move edit mode with
 * grid snapping and keyboard nudging, and table-code edits saved through
 * `api.updateProjectTablePosition`. Works in Demo mode and against D1.
 */
import { Loader2, MapPin } from "lucide-react";
import { useEffect, useState } from "react";
import type { EventBundle, SessionInfo, ShipJamApi } from "../../core/api";
import { ApiError } from "../../core/api";
import type { ProjectRecord } from "../../core/types";
import { FilterPills, type PillOption } from "../components/FilterPills";
import { FloorMapCanvas, type FloorMapPin } from "../components/floormap/FloorMapCanvas";
import { FloorMapInspector } from "../components/floormap/FloorMapInspector";
import { FloorMapToolbar, FloorMapUnplaced } from "../components/floormap/FloorMapToolbar";
import { Badge } from "../components/Ui";
import {
	COVERAGE_PIN_COLORS,
	clampRoomCoord,
	nextFreePosition,
	type PinColorMode,
	pinColorForProject,
	placedPositions,
	projectPinPosition,
	ROOM_HEIGHT,
	ROOM_WIDTH,
	type RoomPoint,
} from "../lib/floorMapModel";
import { trackIdsOf } from "../lib/galleryModel";
import { computeExposureRows, type ExposureFlag } from "../lib/organizerModel";
import type { PushToast } from "../lib/uiTypes";

export interface FloorMapPageProps {
	slug: string;
	api: ShipJamApi;
	bundle: EventBundle;
	session: SessionInfo | null;
	onRefresh: () => void;
	pushToast: PushToast;
}

type CoverageStatus = "idle" | "loading" | "ready" | "error";

function CoverageLegend({ status }: { status: CoverageStatus }) {
	const swatches: Array<{ label: string; color: string }> = [
		{ label: "No comparisons", color: COVERAGE_PIN_COLORS.zero },
		{ label: "Under half the median", color: COVERAGE_PIN_COLORS.low },
		{ label: "Healthy coverage", color: COVERAGE_PIN_COLORS.ok },
	];
	return (
		<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
			{swatches.map((s) => (
				<span key={s.label} className="inline-flex items-center gap-1.5">
					<span
						aria-hidden="true"
						className="h-2 w-2 rounded-full"
						style={{ backgroundColor: s.color }}
					/>
					{s.label}
				</span>
			))}
			{status === "loading" ? (
				<span className="inline-flex items-center gap-1">
					<Loader2 size={11} aria-hidden="true" className="animate-spin" />
					Loading coverage…
				</span>
			) : null}
			{status === "error" ? (
				<span className="text-warn">Coverage data unavailable — showing track colours.</span>
			) : null}
		</div>
	);
}

export function FloorMapPage({
	slug,
	api,
	bundle,
	session,
	onRefresh,
	pushToast,
}: FloorMapPageProps) {
	const { event, projects, judges } = bundle;
	const tracks = event.tracks;
	const zones = event.floorLayout?.zones ?? [];
	const isOrganizer = session?.role === "organizer";

	const [trackFilter, setTrackFilter] = useState<string>("all");
	const [colorMode, setColorMode] = useState<PinColorMode>("track");
	const [editLayout, setEditLayout] = useState(false);
	const [snapEnabled, setSnapEnabled] = useState(true);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [overrides, setOverrides] = useState<Record<string, RoomPoint>>({});
	const [savingId, setSavingId] = useState<string | null>(null);

	// Organizer-only coverage flags (anti-anchoring: exposes under-judged tables).
	const [coverageFlags, setCoverageFlags] = useState<Map<string, ExposureFlag> | null>(null);
	const [coverageStatus, setCoverageStatus] = useState<CoverageStatus>("idle");
	useEffect(() => {
		if (!isOrganizer) {
			setCoverageFlags(null);
			setCoverageStatus("idle");
			return;
		}
		let cancelled = false;
		setCoverageStatus("loading");
		api
			.getRankings(slug)
			.then((res) => {
				if (cancelled) return;
				const summary = computeExposureRows(res.entries, projects);
				setCoverageFlags(
					new Map([...summary.active, ...summary.withdrawn].map((r) => [r.projectId, r.flag])),
				);
				setCoverageStatus("ready");
			})
			.catch(() => {
				if (cancelled) return;
				setCoverageFlags(null);
				setCoverageStatus("error");
			});
		return () => {
			cancelled = true;
		};
	}, [api, slug, isOrganizer, projects]);

	const effectiveMode: PinColorMode = isOrganizer ? colorMode : "track";
	const filteredProjects =
		trackFilter === "all" ? projects : projects.filter((p) => trackIdsOf(p).includes(trackFilter));

	const placed: FloorMapPin[] = [];
	const unplaced: ProjectRecord[] = [];
	for (const p of filteredProjects) {
		const pos = overrides[p.id] ?? projectPinPosition(p);
		if (!pos) {
			unplaced.push(p);
			continue;
		}
		placed.push({
			project: p,
			x: pos.x,
			y: pos.y,
			color: pinColorForProject(p, tracks, effectiveMode, coverageFlags ?? undefined),
			label: p.tableCode?.trim() || "Unassigned",
		});
	}
	placed.sort((a, b) => a.label.localeCompare(b.label) || a.project.id.localeCompare(b.project.id));
	const selectedPin = selectedId ? placed.find((p) => p.project.id === selectedId) : undefined;
	const pins = selectedPin ? [...placed.filter((p) => p !== selectedPin), selectedPin] : placed;

	const selectedProject = selectedId ? (projects.find((p) => p.id === selectedId) ?? null) : null;
	const selectedPosition: RoomPoint | null = selectedProject
		? (overrides[selectedProject.id] ?? projectPinPosition(selectedProject))
		: null;

	const trackOptions: PillOption[] = [
		{ key: "all", label: `All tracks (${projects.length})` },
		...tracks.map((t) => ({
			key: t.id,
			label: `${t.name} (${projects.filter((p) => trackIdsOf(p).includes(t.id)).length})`,
		})),
	];

	const handleCommitPosition = async (
		projectId: string,
		input: { tableCode: string; x: number | null; y: number | null },
	) => {
		const project = projects.find((p) => p.id === projectId);
		if (!project) return;
		const previous = overrides[projectId];
		const current = previous ?? projectPinPosition(project);
		const target: RoomPoint =
			input.x !== null && input.y !== null
				? clampRoomCoord(input.x, input.y)
				: (current ?? nextFreePosition(placedPositions(projects, overrides)));
		setOverrides((prev) => ({ ...prev, [projectId]: target }));
		setSavingId(projectId);
		try {
			const updated = await api.updateProjectTablePosition(slug, projectId, {
				...(input.tableCode ? { tableCode: input.tableCode } : {}),
				mapX: target.x,
				mapY: target.y,
			});
			const serverPos =
				typeof updated.mapX === "number" && typeof updated.mapY === "number"
					? clampRoomCoord(updated.mapX, updated.mapY)
					: target;
			setOverrides((prev) => ({ ...prev, [projectId]: serverPos }));
			const code = updated.tableCode?.trim() || input.tableCode || project.tableCode || "unassigned";
			pushToast(`Saved Table ${code} · X ${serverPos.x} / Y ${serverPos.y}`, "ok");
			onRefresh();
		} catch (err) {
			setOverrides((prev) => {
				const next = { ...prev };
				if (previous) next[projectId] = previous;
				else delete next[projectId];
				return next;
			});
			pushToast(
				err instanceof ApiError ? err.message : "Could not save the table position. Please try again.",
				"alert",
			);
		} finally {
			setSavingId(null);
		}
	};

	return (
		<div className="mx-auto max-w-7xl space-y-4 px-4 py-5 sm:px-6 sm:py-6">
			<header className="min-w-0">
				<div className="flex flex-wrap items-center gap-2">
					<span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-faint">
						<MapPin size={13} aria-hidden="true" />
						Floor Map
					</span>
					<Badge tone="neutral">{event.name}</Badge>
					<span className="font-mono text-[11px] text-faint">
						{ROOM_WIDTH} × {ROOM_HEIGHT} room · {projects.length} tables · {judges.length} judges
					</span>
				</div>
				<h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-ink sm:text-[1.75rem]">
					Expo Floor Map
				</h1>
				<p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted">
					Find any table by code or track.{" "}
					{isOrganizer
						? "Edit layout lets you drag pins (snapped to the 20-unit grid) and save new coordinates or table codes."
						: "Tap a pin to preview the project, its team track and table code before you walk over."}
				</p>
			</header>

			<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
				<div className="min-w-0 space-y-3">
					<FilterPills
						label="Filter map by track"
						options={trackOptions}
						value={trackFilter}
						onChange={setTrackFilter}
					/>

					{isOrganizer ? (
						<FloorMapToolbar
							colorMode={colorMode}
							onColorModeChange={setColorMode}
							editLayout={editLayout}
							onToggleEditLayout={() => setEditLayout((v) => !v)}
							snapEnabled={snapEnabled}
							onSnapChange={setSnapEnabled}
						/>
					) : null}

					{isOrganizer && effectiveMode === "coverage" ? (
						<CoverageLegend status={coverageStatus} />
					) : null}

					<FloorMapCanvas
						zones={zones}
						tracks={tracks}
						pins={pins}
						selectedId={selectedId}
						onSelect={setSelectedId}
						editable={isOrganizer && editLayout}
						snapEnabled={snapEnabled}
						onCommitPosition={(projectId, pos) =>
							void handleCommitPosition(projectId, { tableCode: "", x: pos.x, y: pos.y })
						}
					/>

					<FloorMapUnplaced
						projects={unplaced}
						selectedId={selectedId}
						onSelect={setSelectedId}
						editable={isOrganizer}
					/>
				</div>

				<FloorMapInspector
					slug={slug}
					project={selectedProject}
					tracks={tracks}
					position={selectedPosition}
					editable={isOrganizer}
					editLayout={isOrganizer && editLayout}
					saving={savingId === selectedId}
					onSave={(projectId, input) => void handleCommitPosition(projectId, input)}
				/>
			</div>
		</div>
	);
}
