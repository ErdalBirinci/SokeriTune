import { useEffect, useMemo, useState } from 'react';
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

export default function Simulator() {
  const [dataset, setDataset] = useState<Dataset>(() => makeDemoDataset());
  const [draft, setDraft] = useState<Settings>(() => prepareDataset(dataset).settingsBase);
  const [addCorrections, setAddCorrections] = useState(true);
  const [view, setView] = useState<'profile' | 'day'>('profile');
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const prepared = useMemo(() => prepareDataset(dataset), [dataset]);
  const baseline = prepared.settingsBase;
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
    setDraft(prepared.settingsBase);
    setSelectedDay(null);
    setView('profile');
  }, [prepared]);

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

      <main className="workspace">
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
          <div className="page-head">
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
            </div>
          </div>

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
            <Link to="/">Back to overview</Link>
          </footer>
        </section>
      </main>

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
