import type { Settings } from '../lib/types';
import BasalBars from './BasalBars';
import Slider from './Slider';
import { fmtNum } from '../lib/format';

interface Props {
  draft: Settings;
  baseline: Settings;
  onChange: (settings: Settings) => void;
  onReset: () => void;
  addCorrections: boolean;
  onToggleCorrections: (value: boolean) => void;
  hasBolusHistory: boolean;
}

const average = (values: number[]): number =>
  values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;

export default function SettingsPanel({
  draft,
  baseline,
  onChange,
  onReset,
  addCorrections,
  onToggleCorrections,
  hasBolusHistory,
}: Props) {
  const scale = average(baseline.basal) > 0 ? average(draft.basal) / average(baseline.basal) : 1;
  const dirty =
    draft.isf !== baseline.isf ||
    draft.icr !== baseline.icr ||
    draft.target !== baseline.target ||
    draft.diaHours !== baseline.diaHours ||
    draft.basal.some((value, index) => Math.abs(value - baseline.basal[index]) > 0.001);

  return (
    <section className="panel settings-panel">
      <div className="panel-head">
        <div>
          <p className="panel-kicker">Scenario</p>
          <h2>What if these were your settings?</h2>
        </div>
        <button className="ghost-button small" onClick={onReset} disabled={!dirty}>
          Reset
        </button>
      </div>

      <Slider
        label="Insulin sensitivity · ISF"
        value={draft.isf}
        min={15}
        max={120}
        step={0.5}
        unit="mg/dL per U"
        digits={1}
        baseline={baseline.isf}
        onChange={(isf) => onChange({ ...draft, isf })}
        hint="How far one unit should drop you"
      />
      <Slider
        label="Carb ratio · ICR"
        value={draft.icr}
        min={3}
        max={24}
        step={0.1}
        unit="g per U"
        baseline={baseline.icr}
        digits={1}
        onChange={(icr) => onChange({ ...draft, icr })}
        hint="Grams of carbohydrate covered by one unit"
      />
      <Slider
        label="Correction target"
        value={draft.target}
        min={90}
        max={150}
        step={5}
        unit="mg/dL"
        baseline={baseline.target}
        onChange={(target) => onChange({ ...draft, target })}
        hint="Where corrections aim to land"
      />

      <div className="settings-divider" />

      <BasalBars
        values={draft.basal}
        baseline={baseline.basal}
        onChange={(basal) => onChange({ ...draft, basal })}
      />

      <Slider
        label="Basal scale"
        value={Math.round(scale * 100) / 100}
        min={0.6}
        max={1.4}
        step={0.01}
        unit="×"
        baseline={1}
        digits={2}
        onChange={(next) =>
          onChange({
            ...draft,
            basal: baseline.basal.map((value) => Math.round(value * next * 100) / 100),
          })
        }
        hint="Scales the whole 24-hour profile"
      />

      <div className="settings-divider" />

      <Slider
        label="Duration of insulin action"
        value={draft.diaHours}
        min={3}
        max={6}
        step={0.25}
        unit="h"
        baseline={baseline.diaHours}
        digits={2}
        onChange={(diaHours) => onChange({ ...draft, diaHours })}
        hint="Length of the modelled action curve"
      />

      <label className="toggle-row">
        <span>
          <strong>Correction doses</strong>
          <small>
            {hasBolusHistory
              ? 'Scale recorded correction boluses with ISF'
              : 'Estimate corrections from pre-meal glucose'}
          </small>
        </span>
        <span className={addCorrections ? 'switch on' : 'switch'}>
          <input
            type="checkbox"
            checked={addCorrections}
            onChange={(event) => onToggleCorrections(event.target.checked)}
          />
          <span className="switch-knob" />
        </span>
      </label>

      <div className="scenario-summary">
        <span>
          Basal <strong>{fmtNum(draft.basal.reduce((sum, value) => sum + value, 0), 1)} U/day</strong>
        </span>
        <span>
          ISF <strong>{fmtNum(draft.isf, 1)}</strong>
        </span>
        <span>
          ICR <strong>{fmtNum(draft.icr, 1)}</strong>
        </span>
      </div>
    </section>
  );
}
