import { useEffect, useState } from 'react';
import { autoTune, type TuneResult } from '../lib/autotune';
import type { EvaluateOptions, Runner } from '../lib/dataset';
import type { Settings } from '../lib/types';
import type { Metrics } from '../lib/metrics';
import { fmtNum, fmtSigned } from '../lib/format';

interface Props {
  runner: Runner;
  options: EvaluateOptions;
  current: Settings;
  currentMetrics: Metrics;
  onApply: (settings: Settings) => void;
}

const totalBasal = (values: number[]): number =>
  values.reduce((sum, value) => sum + value, 0);

export default function AutotunePanel({ runner, options, current, currentMetrics, onApply }: Props) {
  const [result, setResult] = useState<TuneResult | null>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    setResult(null);
    setRunning(false);
  }, [runner, options.addCorrections]);

  const run = () => {
    setRunning(true);
    window.setTimeout(() => {
      try {
        setResult(autoTune(runner, options));
      } finally {
        setRunning(false);
      }
    }, 60);
  };

  const before = currentMetrics;
  const currentBasal = totalBasal(current.basal);

  return (
    <section className="panel autotune-panel">
      <div className="panel-head">
        <div>
          <p className="panel-kicker">Autotune</p>
          <h2>A settings estimate from your own days</h2>
        </div>
        <span className="soft-badge">local · ~70 simulations</span>
      </div>

      <p className="autotune-copy">
        A coordinate descent over ISF, ICR and basal. The objective rewards time in range and
        punishes lows twice, so it will trade a little glucose for safety. Changes are capped at
        ±20% for ratios and ±15% for basal — small enough to test in real life.
      </p>

      <div className="autotune-actions">
        <button className="primary-button" onClick={run} disabled={running}>
          {running ? 'Searching…' : result ? 'Run again' : 'Run autotune'}
        </button>
        <span className="autotune-meta">
          {runner.prepared.dayCount} days · {fmtNum(runner.prepared.coverage, 0)}% sensor coverage ·{' '}
          {runner.prepared.meals.length} meals
        </span>
      </div>

      {result && (
        <div className="autotune-result">
          <div className="tune-grid">
            <article className="tune-card">
              <span className="tune-label">ISF</span>
              <div className="tune-values">
                <span>{fmtNum(current.isf, 1)}</span>
                <span className="tune-arrow">→</span>
                <strong>{fmtNum(result.isf, 1)}</strong>
              </div>
              <span className="tune-delta">
                {fmtSigned(result.isf - current.isf, 1)} mg/dL per U
              </span>
            </article>
            <article className="tune-card">
              <span className="tune-label">ICR</span>
              <div className="tune-values">
                <span>{fmtNum(current.icr, 2)}</span>
                <span className="tune-arrow">→</span>
                <strong>{fmtNum(result.icr, 2)}</strong>
              </div>
              <span className="tune-delta">
                {fmtSigned(result.icr - current.icr, 2)} g per U
              </span>
            </article>
            <article className="tune-card">
              <span className="tune-label">Basal</span>
              <div className="tune-values">
                <span>{fmtNum(currentBasal, 1)}</span>
                <span className="tune-arrow">→</span>
                <strong>{fmtNum(currentBasal * result.basalScale, 1)}</strong>
              </div>
              <span className="tune-delta">
                {fmtSigned((result.basalScale - 1) * 100, 1)}% · U/day
              </span>
            </article>
          </div>

          <div className="tune-summary">
            <div>
              <span>Time in range</span>
              <strong>
                {fmtNum(before.tir, 1)}% → {fmtNum(result.metrics.tir, 1)}%
              </strong>
            </div>
            <div>
              <span>Below 70</span>
              <strong>
                {fmtNum(before.tbr70, 1)}% → {fmtNum(result.metrics.tbr70, 1)}%
              </strong>
            </div>
            <div>
              <span>Above 180</span>
              <strong>
                {fmtNum(before.tar180, 1)}% → {fmtNum(result.metrics.tar180, 1)}%
              </strong>
            </div>
            <button className="secondary-button" onClick={() => onApply(result.settings)}>
              Apply recommendation
            </button>
          </div>

          <p className="autotune-foot">
            Evaluated {result.evaluations} scenarios. A recommendation is a hypothesis for a
            conversation with your clinician, not a prescription.
          </p>
        </div>
      )}
    </section>
  );
}
