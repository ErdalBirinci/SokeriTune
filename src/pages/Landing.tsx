import { useMemo, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import Logo from '../components/Logo';
import GlucoseChart from '../components/GlucoseChart';
import { makeDemoDataset } from '../lib/demo';
import { createRunner, prepareDataset } from '../lib/dataset';
import { medianProfile } from '../lib/engine';
import { fmtNum, fmtSigned, startOfLocalDay } from '../lib/format';

const DAY_MS = 86_400_000;

export default function Landing() {
  const demo = useMemo(() => makeDemoDataset(), []);
  const prepared = useMemo(() => prepareDataset(demo), [demo]);
  const baseline = prepared.settingsBase;
  const runner = useMemo(
    () => createRunner(prepared, baseline, { addCorrections: true }),
    [prepared, baseline],
  );
  const scenario = useMemo(
    () =>
      runner.evaluate(
        { ...baseline, isf: 46.1, icr: 8.7 },
        { addCorrections: true },
      ),
    [runner, baseline],
  );
  const anchor = useMemo(() => startOfLocalDay(Date.now()), []);
  const observed = useMemo(() => medianProfile(runner.observed, anchor), [runner, anchor]);
  const projected = useMemo(() => medianProfile(scenario.projected, anchor), [scenario, anchor]);
  const delta = scenario.metrics.tir - runner.metricsObserved.tir;

  const jump = (id: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const scrollToMethod = () => {
    document.getElementById('method')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="landing">
      <header className="site-nav landing-nav">
        <Link to="/" className="nav-brand" aria-label="SokeriTune home">
          <Logo />
        </Link>
        <nav className="nav-links" aria-label="Main">
          <a href="#why" onClick={jump('why')}>
            Why it drifts
          </a>
          <a href="#how" onClick={jump('how')}>
            How it works
          </a>
          <a href="#method" onClick={jump('method')}>
            The model
          </a>
          <a href="#safety" onClick={jump('safety')}>
            Safety
          </a>
        </nav>
        <div className="nav-actions">
          <span className="nav-note">No account · no upload</span>
          <Link to="/app" className="primary-button small">
            Open simulator
          </Link>
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <p className="section-eyebrow">
              <span className="dot" /> Insulin calibration, offline by design
            </p>
            <h1>
              Test tomorrow&apos;s settings on <em>last month&apos;s</em> days.
            </h1>
            <p className="hero-lead">
              SokeriTune replays 14–30 days of CGM history through a pharmacokinetic insulin model.
              Move a basal rate, an ISF or a carb ratio and watch every recorded day reshape in
              milliseconds — before your body has to find out.
            </p>
            <div className="hero-actions">
              <Link to="/app" className="primary-button">
                Open the simulator
                <span aria-hidden="true">→</span>
              </Link>
              <button className="secondary-button" onClick={scrollToMethod}>
                See the model
              </button>
            </div>
            <p className="hero-micro">
              Runs entirely in your browser · Nightscout, Dexcom, LibreView or CSV · Nothing leaves
              this tab
            </p>
            <div className="hero-proof">
              <div>
                <strong>{fmtNum(runner.metricsObserved.tir, 1)}%</strong>
                <span>recorded time in range</span>
              </div>
              <span className="proof-arrow">→</span>
              <div>
                <strong>{fmtNum(scenario.metrics.tir, 1)}%</strong>
                <span>with the autotuned demo</span>
              </div>
              <div className="proof-chip">
                {fmtSigned(delta, 1)} pp
                <small>in the demo cohort</small>
              </div>
            </div>
          </div>

          <div className="hero-art">
            <div className="art-halo" />
            <div className="art-card">
              <div className="art-head">
                <div>
                  <span className="art-kicker">Demo cohort · median day</span>
                  <strong>Recorded vs scenario</strong>
                </div>
                <div className="art-legend">
                  <span>
                    <i className="legend-line observed" /> Recorded
                  </span>
                  <span>
                    <i className="legend-line projected" /> Scenario
                  </span>
                </div>
              </div>
              <GlucoseChart
                series={[
                  {
                    id: 'hero-observed',
                    label: 'Recorded',
                    color: 'var(--chart-observed)',
                    points: observed,
                    width: 1.6,
                    dashed: true,
                  },
                  {
                    id: 'hero-projected',
                    label: 'Scenario',
                    color: 'var(--chart-scenario)',
                    points: projected,
                    width: 2.5,
                    fill: true,
                  },
                ]}
                xStart={anchor}
                xEnd={anchor + DAY_MS}
                height={300}
                formatX={(t) =>
                  new Date(t).toLocaleTimeString('en-US', {
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  })
                }
              />
              <div className="art-foot">
                <span>70–180 mg/dL target band</span>
                <span>21 days · 5-minute model</span>
              </div>
            </div>
          </div>
        </section>

        <section className="source-strip" aria-label="Supported data sources">
          <span>Reads the exports you already have</span>
          <div className="source-list">
            <span>Nightscout JSON</span>
            <span>Dexcom Clarity</span>
            <span>LibreView</span>
            <span>Nightscout CSV</span>
            <span>Generic CSV</span>
          </div>
        </section>

        <section className="section" id="why">
          <div className="section-head">
            <p className="section-eyebrow">The drift problem</p>
            <h2>Ratios go stale. Life does not.</h2>
            <p>
              Basal needs, insulin sensitivity and carb tolerance are moving targets. The settings
              that kept you in range in March are not guaranteed to survive a new season, a new
              routine or a few kilograms.
            </p>
          </div>
          <div className="card-grid three">
            <article className="feature-card">
              <span className="card-index">01</span>
              <h3>Seasons move the baseline</h3>
              <p>
                Activity, sleep and appetite shift with the light. A dawn basal that held through
                winter can overshoot in a more active spring.
              </p>
            </article>
            <article className="feature-card">
              <span className="card-index">02</span>
              <h3>Weight moves sensitivity</h3>
              <p>
                Even modest weight change alters how far a unit goes. Your pump keeps delivering the
                old assumption.
              </p>
            </article>
            <article className="feature-card">
              <span className="card-index">03</span>
              <h3>Real-life trials cost hypos</h3>
              <p>
                Testing a new basal or ISF in the wild means living through the low that proves it
                was too aggressive. Simulation moves that lesson off your body.
              </p>
            </article>
          </div>
        </section>

        <section className="section how" id="how">
          <div className="section-head">
            <p className="section-eyebrow">How it works</p>
            <h2>Three moves, one afternoon.</h2>
          </div>
          <div className="how-grid">
            <div className="how-steps">
              <article className="how-step">
                <span className="step-number">01</span>
                <div>
                  <h3>Bring your history</h3>
                  <p>
                    Drop a Nightscout JSON bundle, a Clarity or LibreView CSV, or a plain timestamp
                    and glucose file. Parsing happens on your device.
                  </p>
                </div>
              </article>
              <article className="how-step">
                <span className="step-number">02</span>
                <div>
                  <h3>Move one knob</h3>
                  <p>
                    ISF, ICR, target, duration of action, or any of the 24 hourly basal rates. The
                    replay recalculates every recorded day instantly.
                  </p>
                </div>
              </article>
              <article className="how-step">
                <span className="step-number">03</span>
                <div>
                  <h3>Compare, then autotune</h3>
                  <p>
                    Read TIR, time below range, GMI and variability against what actually happened.
                    Then let the capped autotune propose a starting point.
                  </p>
                </div>
              </article>
            </div>
            <div className="how-visual">
              <div className="mini-art">
                <div className="mini-art-head">
                  <span>Below 70</span>
                  <strong>1.5%</strong>
                </div>
                <div className="mini-trend">
                  <span style={{ height: '38%' }} />
                  <span style={{ height: '55%' }} />
                  <span style={{ height: '42%' }} />
                  <span style={{ height: '68%' }} />
                  <span style={{ height: '60%' }} />
                  <span style={{ height: '82%' }} />
                  <span style={{ height: '74%' }} />
                  <span style={{ height: '92%' }} />
                </div>
                <div className="mini-art-foot">
                  <span>Time in range</span>
                  <strong>67.3% → 85.9%</strong>
                </div>
              </div>
              <div className="mini-note">
                <span className="dot" /> Day-by-day, not just an average
              </div>
            </div>
          </div>
        </section>

        <section className="section" id="knobs">
          <div className="section-head">
            <p className="section-eyebrow">The controls</p>
            <h2>Three knobs that decide a day.</h2>
          </div>
          <div className="card-grid three knob-grid">
            <article className="knob-card">
              <span className="knob-tag">ISF</span>
              <h3>Insulin sensitivity factor</h3>
              <p>
                Milligrams per decilitre that one unit should lower. It sizes every correction — and
                the safety margin around every high.
              </p>
              <span className="knob-formula">dose = (BG − target) ÷ ISF</span>
            </article>
            <article className="knob-card">
              <span className="knob-tag">ICR</span>
              <h3>Insulin-to-carb ratio</h3>
              <p>
                Grams of carbohydrate covered by one unit. It sets the meal bolus, and with it the
                height and duration of every post-meal excursion.
              </p>
              <span className="knob-formula">bolus = carbs ÷ ICR</span>
            </article>
            <article className="knob-card">
              <span className="knob-tag">BASAL</span>
              <h3>Hourly basal profile</h3>
              <p>
                Twenty-four rates that hold fasting glucose steady. Nudge any hour and the drift for
                that part of the day changes with it.
              </p>
              <span className="knob-formula">drift ≈ ISF × (basal − need)</span>
            </article>
          </div>
        </section>

        <section className="section autotune-section">
          <div className="autotune-showcase">
            <div className="showcase-copy">
              <p className="section-eyebrow">Autotune</p>
              <h2>A starting point, found in your own data.</h2>
              <p>
                Coordinate descent sweeps ISF, ICR and basal, replays every day for each candidate
                and scores time in range with a double penalty for lows. Moves are capped at ±20%
                for ratios and ±15% for basal, so the proposal is a testable step rather than a
                reset.
              </p>
              <div className="showcase-points">
                <span>~70 full-history simulations</span>
                <span>Hypo-weighted objective</span>
                <span>Runs locally in under a second</span>
              </div>
            </div>
            <div className="showcase-result">
              <div className="showcase-head">
                <span>Demo cohort · one autotune pass</span>
                <span className="soft-badge">local</span>
              </div>
              <div className="showcase-row">
                <span>ISF</span>
                <strong>48 → 46.1</strong>
                <em>−4.0%</em>
              </div>
              <div className="showcase-row">
                <span>ICR</span>
                <strong>9.5 → 8.7</strong>
                <em>−8.4%</em>
              </div>
              <div className="showcase-row">
                <span>Basal</span>
                <strong>20.1 → 20.1 U/day</strong>
                <em>0%</em>
              </div>
              <div className="showcase-row highlight">
                <span>Time in range</span>
                <strong>67.3% → 85.9%</strong>
                <em>+18.6 pp</em>
              </div>
              <div className="showcase-row">
                <span>Below 70</span>
                <strong>0.2% → 1.5%</strong>
                <em className="warn">hypo-weighted</em>
              </div>
              <p className="showcase-foot">
                A hypothesis for your clinician, not a prescription. Change one thing at a time.
              </p>
            </div>
          </div>
        </section>

        <section className="section" id="method">
          <div className="section-head">
            <p className="section-eyebrow">The model</p>
            <h2>Small enough to inspect. Honest about its limits.</h2>
            <p>
              No black box. The engine is a 5-minute linear glucose model with two log-normal
              kernels, a residual signal and a safety-capped search.
            </p>
          </div>
          <div className="math-grid">
            <article className="math-card">
              <span className="math-tag">Action</span>
              <p className="math-line">a(t) = LogN(t; μ, σ)</p>
              <p>
                Rapid insulin activity peaks near 78 minutes and fades through roughly 1.25 × DIA.
                IOB is the remaining area under that curve.
              </p>
            </article>
            <article className="math-card">
              <span className="math-tag">Balance</span>
              <p className="math-line">ΔG = −S·I(t) + (S/R)·C(t)</p>
              <p>
                Every unit delivers one ISF of glucose lowering; every gram delivers ISF ÷ ICR of
                glucose rise. Basal is modelled as a deviation from your reference profile.
              </p>
            </article>
            <article className="math-card">
              <span className="math-tag">Counterfactual</span>
              <p className="math-line">Ĝ = G<sub>scenario</sub> + (G<sub>obs</sub> − G<sub>base</sub>)</p>
              <p>
                The residual between recording and baseline replay keeps stress, exercise and
                sensor noise in the picture. Only the insulin decision changes between scenarios.
              </p>
            </article>
          </div>
          <div className="limits">
            <h3>What it cannot know</h3>
            <p>
              Illness, menstrual cycles, exercise intensity, alcohol, gastroparesis, site absorption,
              compression lows and everything else that makes diabetes nonlinear. Day boundaries
              reset the insulin depot, and CGM-only exports require meals to be estimated. The
              simulator is designed to make a hypothesis cheaper to test — not to replace a
              clinician or a sensor.
            </p>
          </div>
        </section>

        <section className="section safety" id="safety">
          <div className="safety-card">
            <div>
              <p className="section-eyebrow">Safety</p>
              <h2>A lab coat, not a licence.</h2>
            </div>
            <div>
              <p>
                SokeriTune is an educational tool, not a certified medical device — no CE mark under Regulation (EU) 2017/745, no UKCA mark, no FDA clearance. It does
                not diagnose or treat, and it does not set a dose: the ISF, ICR and basal changes it proposes
                are dosing-related output, which most markets regulate as a medical device. Every projection
                is a model output built on incomplete data.
              </p>
              <p>
                If you are considering a change, bring the comparison to your diabetes team, change
                one variable at a time, and keep your usual safety checks. Never ignore a low because
                the simulator was optimistic.
              </p>
            </div>
          </div>
        </section>

        <section className="cta-band">
          <div>
            <p className="section-eyebrow">Ready when you are</p>
            <h2>Your last 21 days are already a test range.</h2>
          </div>
          <Link to="/app" className="primary-button inverse">
            Open the simulator <span aria-hidden="true">→</span>
          </Link>
        </section>
      </main>

      <footer className="site-footer">
        <div className="footer-brand">
          <Logo compact />
          <p>
            A browser-native calibration lab for people who like their data where they left it.
          </p>
        </div>
        <div className="footer-links">
          <Link to="/app">Simulator</Link>
          <a href="#method" onClick={jump('method')}>
            Method
          </a>
          <a href="#safety" onClick={jump('safety')}>
            Safety
          </a>
          <a href="https://erdalbirinci.github.io/SokeriLabs/">Sokeri Labs</a>
          <a href="https://erdalbirinci.github.io/SokeriLabs/privacy.html">Privacy</a>
          <span>MIT licensed</span>
        </div>
        <p className="footer-fine">
          Not a certified medical device — no CE mark under Regulation (EU) 2017/745, no UKCA mark, no FDA clearance. No CGM data leaves your browser. Built with React,
          TypeScript and one very deliberate 5-minute grid.
        </p>
      </footer>
    </div>
  );
}
