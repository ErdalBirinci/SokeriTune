import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Logo from '../components/Logo';
import GlucoseChart, { type ChartSeries } from '../components/GlucoseChart';
import SettingsPanel from '../components/SettingsPanel';
import MetricsRow from '../components/MetricsRow';
import DayStrip from '../components/DayStrip';
import AutotunePanel from '../components/AutotunePanel';
import PkCard from '../components/PkCard';
import ImportDialog from '../components/ImportDialog';
import { makeDemoDataset } from '../lib/demo';
import {
  buildDaySummaries,
  createRunner,
  prepareDataset,
  segmentsForDay,
} from '../lib/dataset';
import type { Dataset, Settings } from '../lib/types';
import { medianProfile } from '../lib/engine';
import {
  fmtLongDate,
  fmtNum,
  fmtShortDate,
  startOfLocalDay,
} from '../lib/format';

const DAY_MS = 86_400_000;

function flattenSegments(
  segments: { points: { t: number; g: number }[] }[],
): { t: number; g: number }[] {
  return segments.flatMap((segment) => segment.points.map((point) => ({ t: point.t, g: point.g })));
}

const MODE_LABEL: Record<string, string> = {
  carbs: 'carb entries + recorded boluses',
  boluses: 'carbs inferred from boluses',
  detected: 'meals detected from CGM',
};

const STORAGE_KEY = 'sokeritune.scenario.v1';

const clampNumber = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** Restores the last scenario without trusting whatever is in storage. */
function readStoredScenario(baseline: Settings): { draft: Settings; addCorrections: boolean } | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as { draft?: Partial<Settings>; addCorrections?: unknown };
    const draft = data.draft;
    if (
      !draft ||
      ![draft.isf, draft.icr, draft.target, draft.diaHours].every(
        (value) => typeof value === 'number' && Number.isFinite(value),
      ) ||
      !Array.isArray(draft.basal) ||
      draft.basal.length !== baseline.basal.length ||
      !draft.basal.every((value) => typeof value === 'number' && Number.isFinite(value))
    ) {
      return null;
    }
    return {
      draft: {
        isf: clampNumber(draft.isf as number, 15, 120),
        icr: clampNumber(draft.icr as number, 3, 24),
        target: clampNumber(draft.target as number, 90, 150),
        diaHours: clampNumber(draft.diaHours as number, 3, 6),
        basal: draft.basal.map((value) => clampNumber(value, 0, 15)),
      },
      addCorrections: data.addCorrections !== false,
    };
  } catch {
    return null;
  }
}

export default function Simulator() {
  const [dataset, setDataset] = useState<Dataset>(() => makeDemoDataset());
  const prepared = useMemo(() => prepareDataset(dataset), [dataset]);
  const baseline = prepared.settingsBase;
  const stored = useMemo(() => readStoredScenario(baseline), [baseline]);
  const [draft, setDraft] = useState<Settings>(() => stored?.draft ?? baseline);
  const [addCorrections, setAddCorrections] = useState(() => stored?.addCorrections ?? true);
  const [view, setView] = useState<'profile' | 'day'>('profile');
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const firstDataset = useRef(true);
  const anchor = useMemo(() => startOfLocalDay(Date.now()), []);
  const runner = useMemo(
    () => createRunner(prepared, baseline, { addCorrections }),
    [prepared, baseline, addCorrections],
  );
  const result = useMemo(
    () => runner.evaluate(draft, { addCorrections }),
    [runner, draft, addCorrections],
  );
  const days = useMemo(
    () => buildDaySummaries(runner.observed, result.projected),
    [runner, result],
  );

  useEffect(() => {
    // The saved scenario applies to the first data set. A newly imported set
    // starts from its own baseline so an old scenario cannot leak into it.
    if (firstDataset.current) {
      firstDataset.current = false;
      return;
    }
    setDraft(prepared.settingsBase);
    setSelectedDay(null);
    setView('profile');
  }, [prepared]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ draft, addCorrections }));
    } catch {
      // Storage can be full or blocked; the simulator still works in memory.
    }
  }, [draft, addCorrections]);

  const activeDay = selectedDay ?? days[days.length - 1]?.dayStart ?? anchor;

  const observedProfile = useMemo(
    () => medianProfile(runner.observed, anchor),
    [runner, anchor],
  );
  const projectedProfile = useMemo(
    () => medianProfile(result.projected, anchor),
    [result, anchor],
  );
  const observedDay = useMemo(
    () => flattenSegments(segmentsForDay(runner.observed, activeDay)),
    [runner, activeDay],
  );
  const projectedDay = useMemo(
    () => flattenSegments(segmentsForDay(result.projected, activeDay)),
    [result, activeDay],
  );

  const totalBasal = draft.basal.reduce((sum, value) => sum + value, 0);

  const summaryText = useMemo(
    () =>
      [
        'SokeriTune scenario summary',
        `Dataset: ${dataset.name}`,
        `Basal: ${fmtNum(totalBasal, 2)} U/day · ISF ${fmtNum(draft.isf, 1)} mg/dL per U · ICR ${fmtNum(draft.icr, 1)} g per U`,
        `Target ${fmtNum(draft.target, 0)} mg/dL · DIA ${fmtNum(draft.diaHours, 2)} h · correction doses ${addCorrections ? 'on' : 'off'}`,
        `Time in range: ${fmtNum(result.metrics.tir, 1)}% (recorded ${fmtNum(runner.metricsObserved.tir, 1)}%)`,
        `Below 70: ${fmtNum(result.metrics.tbr70, 1)}% · Above 180: ${fmtNum(result.metrics.tar180, 1)}% · GMI ${fmtNum(result.metrics.gmi, 1)}% · CV ${fmtNum(result.metrics.cv, 0)}%`,
        'Educational estimate only. Confirm any change with your diabetes team.',
      ].join('\n'),
    [addCorrections, dataset.name, draft, result.metrics, runner.metricsObserved, totalBasal],
  );

  const copySummary = async () => {
    try {
      await navigator.clipboard.writeText(summaryText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  };

  const isProfile = view === 'profile';
  const series: ChartSeries[] = isProfile
    ? [
        {
          id: 'observed',
          label: 'Recorded',
          color: 'var(--chart-observed)',
          points: observedProfile,
          width: 1.6,
          dashed: true,
        },
        {
          id: 'projected',
          label: 'Scenario',
          color: 'var(--chart-scenario)',
          points: projectedProfile,
          width: 2.6,
          fill: true,
        },
      ]
    : [
        {
          id: 'observed',
          label: 'Recorded',
          color: 'var(--chart-observed)',
          points: observedDay,
          width: 1.6,
          dashed: true,
        },
        {
          id: 'projected',
          label: 'Scenario',
          color: 'var(--chart-scenario)',
          points: projectedDay,
          width: 2.6,
          fill: true,
        },
      ];

  const xStart = isProfile ? anchor : activeDay;
  const xEnd = xStart + DAY_MS;

  return (
    <div className="app-page">
      <a className="skip-link" href="#main">
        Skip to the simulator
      </a>
      <header className="site-nav app-nav">
        <Link to="/" className="nav-brand" aria-label="SokeriTune home">
          <Logo compact />
        </Link>
        <nav className="nav-links" aria-label="Main">
          <Link to="/">Overview</Link>
          <span className="nav-current">Simulator</span>
        </nav>
        <div className="nav-actions">
          <span className="dataset-chip">{dataset.name}</span>
          <button className="primary-button small" onClick={() => setImportOpen(true)}>
            Import data
          </button>
        </div>
      </header>

      <main className="workspace" id="main" tabIndex={-1}>
        <div className="page-top page-head">
          <div>
            <p className="section-eyebrow">
              <span className="dot" /> Counterfactual replay
            </p>
            <h1>Scenario studio</h1>
            <p className="page-lead">
              Every recorded day, re-simulated with your draft settings. The grey line is what
              happened; the green line is what the same meals and insulin would have produced.
            </p>
          </div>
          <div className="page-head-note">
            <span className="soft-badge live">
              <span className="pulse" /> live model
            </span>
            <span>{prepared.sampleCount.toLocaleString('en-US')} readings · 5-min grid</span>
            <div className="page-actions">
              <button className="ghost-button small" type="button" onClick={() => void copySummary()}>
                {copied ? 'Summary copied' : 'Copy summary'}
              </button>
              <button className="ghost-button small" type="button" onClick={() => window.print()}>
                Print
              </button>
            </div>
            <span className="sr-only" aria-live="polite">
              {copied ? 'Scenario summary copied to the clipboard.' : ''}
            </span>
          </div>
        </div>

        <div className="mobile-summary" aria-label="Current scenario totals">
          <span>
            <small>Time in range</small>
            <strong>{fmtNum(result.metrics.tir, 1)}%</strong>
          </span>
          <span>
            <small>Below 70</small>
            <strong>{fmtNum(result.metrics.tbr70, 1)}%</strong>
          </span>
          <span>
            <small>Basal</small>
            <strong>{fmtNum(totalBasal, 1)} U</strong>
          </span>
        </div>

        <aside className="workspace-side">
          <section className="panel dataset-card">
            <div className="panel-head">
              <div>
                <p className="panel-kicker">Cohort</p>
                <h2>{dataset.name}</h2>
              </div>
              <span className="soft-badge">
                {dataset.source.toLowerCase().includes('synthetic') ? 'demo' : 'local'}
              </span>
            </div>
            <p className="dataset-source">{dataset.source}</p>
            <div className="dataset-grid">
              <div>
                <span>Days</span>
                <strong>{prepared.dayCount}</strong>
              </div>
              <div>
                <span>Coverage</span>
                <strong>{fmtNum(prepared.coverage, 1)}%</strong>
              </div>
              <div>
                <span>Meals</span>
                <strong>{prepared.meals.length}</strong>
              </div>
              <div>
                <span>Boluses</span>
                <strong>{prepared.importedBoluses.length}</strong>
              </div>
            </div>
            <p className="dataset-mode">Doses: {MODE_LABEL[prepared.mealMode]}</p>
            {dataset.notes && dataset.notes.length > 0 && (
              <p className="dataset-note">{dataset.notes[0]}</p>
            )}
            <button className="ghost-button small" onClick={() => setImportOpen(true)}>
              Replace dataset
            </button>
          </section>

          <SettingsPanel
            draft={draft}
            baseline={baseline}
            onChange={setDraft}
            onReset={() => setDraft(baseline)}
            addCorrections={addCorrections}
            onToggleCorrections={setAddCorrections}
            hasBolusHistory={prepared.importedBoluses.length > 0}
          />

          <PkCard diaHours={draft.diaHours} />
        </aside>

        <section className="workspace-main">
          <MetricsRow observed={runner.metricsObserved} projected={result.metrics} />

          <section className="panel chart-panel">
            <div className="panel-head chart-head">
              <div>
                <p className="panel-kicker">Glucose</p>
                <h2>{isProfile ? 'The median recorded day' : fmtLongDate(activeDay)}</h2>
              </div>
              <div className="chart-legend" aria-hidden="true">
                <span>
                  <i className="legend-line observed" /> Recorded
                </span>
                <span>
                  <i className="legend-line projected" /> Scenario
                </span>
              </div>
            </div>

            <div className="chart-toolbar">
              <div className="segmented" role="tablist" aria-label="Chart view">
                <button
                  role="tab"
                  aria-selected={isProfile}
                  className={isProfile ? 'active' : ''}
                  onClick={() => setView('profile')}
                >
                  24h profile
                </button>
                <button
                  role="tab"
                  aria-selected={!isProfile}
                  className={!isProfile ? 'active' : ''}
                  onClick={() => setView('day')}
                >
                  Day by day
                </button>
              </div>
              <div className="chart-meta">
                <span>{isProfile ? 'Median of all recorded days' : fmtShortDate(activeDay)}</span>
                <span className="chart-pill">{fmtNum(result.metrics.tir, 1)}% in range</span>
              </div>
            </div>

            <GlucoseChart
              series={series}
              xStart={xStart}
              xEnd={xEnd}
              height={370}
              formatX={(t) =>
                new Date(t).toLocaleTimeString('en-US', {
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: false,
                })
              }
            />

            <DayStrip
              days={days}
              selectedDay={isProfile ? null : activeDay}
              onSelect={(day) => {
                setSelectedDay(day);
                setView('day');
              }}
            />
          </section>

          <AutotunePanel
            runner={runner}
            options={{ addCorrections }}
            current={draft}
            currentMetrics={result.metrics}
            onApply={(settings) => setDraft(settings)}
          />

          <section className="panel method-panel">
            <div className="panel-head">
              <div>
                <p className="panel-kicker">Method</p>
                <h2>What the model does — and what it cannot know</h2>
              </div>
            </div>
            <div className="method-grid">
              <article>
                <h3>PK/PD replay</h3>
                <p>
                  Rapid insulin acts through a log-normal kernel peaked near {''}
                  <strong>78 minutes</strong>; carbs absorb through a slower kernel peaked near 52
                  minutes. One unit eventually moves glucose by your ISF; one gram by ISF ÷ ICR.
                </p>
              </article>
              <article>
                <h3>Anchored counterfactual</h3>
                <p>
                  Each day is replayed with the historical doses, then the unexplained residual
                  (stress, exercise, sleep, sensor drift) is added back. Inertia in the real world
                  stays in the picture; only the insulin decision changes.
                </p>
              </article>
              <article>
                <h3>Hard limits</h3>
                <p>
                  A linear glucose model cannot feel illness, hormones, exercise or a compression
                  low. Day boundaries reset the insulin depot. Treat every number as a hypothesis,
                  never as a prescription.
                </p>
              </article>
            </div>
            <p className="disclaimer">
              <strong>Not a certified medical device.</strong> SokeriTune is an educational simulator — no CE mark under Regulation (EU) 2017/745, no UKCA mark, no FDA clearance.
              Do not change insulin doses without your diabetes team.
            </p>
          </section>

          <footer className="app-footer">
            <span>© {new Date().getFullYear()} SokeriTune</span>
            <span>Client-side · MIT licensed</span>
            <a href="https://erdalbirinci.github.io/SokeriLabs/privacy.html">Privacy</a>
            <a href="https://erdalbirinci.github.io/SokeriLabs/">Sokeri Labs</a>
            <Link to="/">Back to overview</Link>
          </footer>
        </section>
      </main>

      <section className="print-summary" aria-label="Printable scenario summary">
        <p className="print-kicker">SokeriTune · scenario summary</p>
        <h2>{dataset.name}</h2>
        <p className="print-date">
          {new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}
        </p>
        <dl>
          <div>
            <dt>Basal</dt>
            <dd>{fmtNum(totalBasal, 2)} U/day</dd>
          </div>
          <div>
            <dt>ISF</dt>
            <dd>{fmtNum(draft.isf, 1)} mg/dL per U</dd>
          </div>
          <div>
            <dt>ICR</dt>
            <dd>{fmtNum(draft.icr, 1)} g per U</dd>
          </div>
          <div>
            <dt>Target</dt>
            <dd>{fmtNum(draft.target, 0)} mg/dL</dd>
          </div>
          <div>
            <dt>Duration of insulin action</dt>
            <dd>{fmtNum(draft.diaHours, 2)} h</dd>
          </div>
          <div>
            <dt>Correction doses</dt>
            <dd>{addCorrections ? 'On' : 'Off'}</dd>
          </div>
          <div>
            <dt>Time in range</dt>
            <dd>{fmtNum(result.metrics.tir, 1)}% (recorded {fmtNum(runner.metricsObserved.tir, 1)}%)</dd>
          </div>
          <div>
            <dt>Below 70 / above 180</dt>
            <dd>
              {fmtNum(result.metrics.tbr70, 1)}% / {fmtNum(result.metrics.tar180, 1)}%
            </dd>
          </div>
          <div>
            <dt>GMI / variability</dt>
            <dd>
              {fmtNum(result.metrics.gmi, 1)}% / {fmtNum(result.metrics.cv, 0)}%
            </dd>
          </div>
        </dl>
        <p className="print-note">
          Educational estimate only. This is not a medical device, and no setting should change
          without your diabetes team.
        </p>
      </section>

      <ImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onApply={(next) => {
          setDataset(next);
          setImportOpen(false);
        }}
        onDemo={() => {
          setDataset(makeDemoDataset());
          setImportOpen(false);
        }}
      />
    </div>
  );
}
