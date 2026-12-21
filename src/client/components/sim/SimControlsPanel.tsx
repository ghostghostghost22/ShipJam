/**
 * SimControlsPanel — preset pills, seed stepper and schema-bounded sliders for
 * the Monte Carlo Sim Lab. Controlled: every change is delegated upward.
 */
import { RotateCcw, Shuffle } from "lucide-react";
import type { SimulationConfig, SimulationPresetName } from "../../../core/types";
import {
	formatSliderValue,
	PRESET_META,
	SIM_PRESET_ORDER,
	SIM_SLIDER_FIELDS,
	type SimSliderKey,
} from "../../lib/simLabModel";
import { Button, cx, FOCUS_RING } from "../Ui";

export interface SimControlsPanelProps {
	presetName: SimulationPresetName;
	config: Required<SimulationConfig>;
	onPresetChange: (name: SimulationPresetName) => void;
	onSliderChange: (key: SimSliderKey, value: number) => void;
	onNewSeed: () => void;
	onResetPreset: () => void;
}

export function SimControlsPanel(props: SimControlsPanelProps) {
	const { presetName, config, onPresetChange, onSliderChange, onNewSeed, onResetPreset } = props;
	const meta = PRESET_META[presetName];

	return (
		<section className="rounded-xl border border-line bg-surface p-3 sm:p-4 lg:sticky lg:top-28">
			<h2 className="font-display text-base font-semibold text-ink">Scenario</h2>
			<p className="mt-0.5 text-xs leading-relaxed text-muted">
				Each run simulates judges with limited attention and compares two scoring methods on the same
				vote budget.
			</p>

			<fieldset className="m-0 mt-3 flex min-w-0 flex-wrap gap-1.5 border-0 p-0">
				<legend className="sr-only">Simulation preset</legend>
				{SIM_PRESET_ORDER.map((name) => {
					const active = presetName === name;
					return (
						<button
							key={name}
							type="button"
							aria-pressed={active}
							onClick={() => onPresetChange(name)}
							className={cx(
								"inline-flex h-8 shrink-0 items-center rounded-full border px-3 text-xs font-medium transition-colors",
								active
									? "border-accent/40 bg-accent-soft text-accent"
									: "border-line bg-bg text-muted hover:border-line-strong hover:text-ink",
								FOCUS_RING,
							)}
						>
							{PRESET_META[name].label}
						</button>
					);
				})}
			</fieldset>
			<p className="mt-2 text-xs leading-relaxed text-muted">{meta.description}</p>

			<div className="mt-3 rounded-lg border border-line bg-bg px-2.5 py-2">
				<p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">Seed</p>
				<p className="mt-0.5 w-full whitespace-nowrap font-mono text-sm font-semibold tabular-nums text-ink">
					{config.seed}
				</p>
				<div className="mt-2 grid grid-cols-2 gap-2">
					<Button
						size="sm"
						variant="secondary"
						className="w-full"
						onClick={onNewSeed}
						title="Run with a new seed"
					>
						<Shuffle size={13} aria-hidden="true" />
						New seed
					</Button>
					<Button
						size="sm"
						variant="ghost"
						className="w-full"
						onClick={onResetPreset}
						title="Restore preset defaults"
					>
						<RotateCcw size={13} aria-hidden="true" />
						Reset preset
					</Button>
				</div>
			</div>

			<div className="mt-4 space-y-3.5">
				{SIM_SLIDER_FIELDS.map((field) => {
					const id = `sim-${field.key}`;
					const value = config[field.key];
					return (
						<div key={field.key}>
							<div className="flex items-baseline justify-between gap-2">
								<label htmlFor={id} className="text-xs font-medium text-ink">
									{field.label}
									<span className="ml-1.5 font-mono text-[11px] font-normal text-faint">{field.range}</span>
								</label>
								<span className="font-mono text-xs font-semibold tabular-nums text-ink">
									{formatSliderValue(field.key, value)}
								</span>
							</div>
							<input
								id={id}
								type="range"
								min={field.min}
								max={field.max}
								step={field.step}
								value={value}
								onChange={(e) => onSliderChange(field.key, Number(e.target.value))}
								className={cx("mt-1 h-2 w-full cursor-pointer accent-[var(--accent)]", FOCUS_RING)}
							/>
						</div>
					);
				})}
			</div>

			<p className="mt-4 text-[11px] leading-relaxed text-faint">
				Runs locally in your browser — nothing is uploaded. Defaults mirror the{" "}
				<code className="font-mono">harshJudges</code> preset. Larger projects × judges × pairs × trials
				take longer to compute.
			</p>
		</section>
	);
}
