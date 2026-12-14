# SokeriTune

**A browser-native calibration lab for basal rates, ISF and ICR.**

SokeriTune replays 14–30 days of CGM history through a pharmacokinetic insulin model, so you can move a slider and see how your recorded days would have reshaped — before your body has to find out.

[**Open the simulator →**](https://erdalbirinci.github.io/SokeriTune/) · No account · No uploads · No backend

![SokeriTune landing page](docs/screenshots/01-landing.webp)

<p align="center">
  <img alt="React" src="https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white" />
  <img alt="Vite" src="https://img.shields.io/badge/Vite-8-646cff?logo=vite&logoColor=white" />
  <img alt="License MIT" src="https://img.shields.io/badge/license-MIT-0e6b57" />
  <img alt="No backend" src="https://img.shields.io/badge/backend-none-0e6b57" />
  <img alt="Data stays local" src="https://img.shields.io/badge/data-stays%20local-0e6b57" />
</p>

> **Not a medical device.** SokeriTune is an educational simulator. It does not diagnose, treat or recommend insulin doses for real use. Talk to your diabetes team before changing anything.

---

## Contents

- [Why this exists](#why-this-exists)
- [What it does](#what-it-does)
- [Screens](#screens)
- [How the simulation works](#how-the-simulation-works)
- [Autotune](#autotune)
- [Supported data](#supported-data)
- [Using the simulator](#using-the-simulator)
- [Run it locally](#run-it-locally)
- [Project structure](#project-structure)
- [Deployment](#deployment)
- [Privacy](#privacy)
- [Sources](#sources)
- [Limitations](#limitations)
- [Safety](#safety)
- [License](#license)

---

## Why this exists

Insulin needs drift. A season changes your activity, a few kilograms change your sensitivity, a new routine changes your dawn. The basal rate, insulin sensitivity factor (ISF) and insulin-to-carb ratio (ICR) that worked in March are not guaranteed to survive June.

Testing new ratios in real life is expensive: the proof that a basal rate was too high is a hypoglycaemia at 03:00. SokeriTune moves that test into the browser. It takes the days you have already lived and asks a counterfactual question:

> *If these settings had been true, what would those same meals, boluses and days have looked like?*

The result is a comparison you can inspect day by day, not a black-box score.

---

## What it does

- **Imports the history you already have.** Nightscout JSON, Nightscout CSV, Dexcom Clarity CSV, LibreView CSV or a generic timestamp/glucose CSV. Everything is parsed locally.
- **Replays every day on a 5-minute grid.** Rapid insulin and carbohydrate absorption are modelled with log-normal action kernels; insulin on board and carbs on board are tracked alongside glucose.
- **Lets you move real knobs.** ISF, ICR, correction target, duration of insulin action, a draggable 24-hour basal profile and an overall basal scale.
- **Shows observed versus scenario.** A dashed recorded trace, a solid modelled trace, the 70–180 target band, hover readouts, a median 24-hour profile and a day-by-day selector.
- **Compares clinical metrics.** Time in range, time below 70, time above 180, GMI, coefficient of variation, mean glucose and hypoglycaemia episodes, with deltas against what actually happened.
- **Runs a capped autotune.** Coordinate descent over ISF, ICR and basal, scored with a hypo-averse objective. Recommendations move at most ±20% for ratios and ±15% for basal.
- **Keeps the unexplained.** The residual between the recording and the baseline replay — stress, exercise, sleep, sensor drift — is added back to every scenario, so only the insulin decision changes.

---

## Screens

### Landing

| The problem | The method |
| --- | --- |
| ![Why ratios drift](docs/screenshots/02-landing-features.webp) | ![The model and safety](docs/screenshots/08-method.webp) |

The landing page is a light, ivory-and-green editorial layout: a serif display face, a live demo chart built by the real engine, and an honest section on what the model cannot know.

![Autotune showcase](docs/screenshots/07-showcase.webp)

### Simulator

![Baseline simulator](docs/screenshots/03-simulator.webp)

The baseline state: the recorded median day, the five headline metrics, the settings rail and the day strip. At unchanged settings the counterfactual lands on the recording — the residual guarantees it.

![Scenario comparison](docs/screenshots/04-scenario.webp)

After applying an autotune proposal, the same day is replayed with ISF 46.1 and ICR 8.7. Time in range moves from 67.3% to 85.9%, time above 180 falls by 19.8 points, and time below 70 rises by 1.2 points — a trade the objective deliberately weighs.

### Autotune

![Autotune results](docs/screenshots/05-autotune.webp)

The result panel shows the proposed ISF, ICR and basal total, the projected TIR/TBR/TAR, and the number of scenarios evaluated. It sits above a method card that explains the model in plain language.

### Import

![Import dialog](docs/screenshots/06-import.webp)

Drop files, or browse. The dialog reports how many readings, carb entries and boluses were found, plus any warnings, before anything is applied.

---

## How the simulation works

The engine is deliberately small enough to read. It integrates glucose forward in 5-minute steps with three inputs: insulin, carbohydrates and a residual signal.

### 1. Insulin action

Each unit of rapid-acting insulin is spread over time with a log-normal kernel:

```text
a(t) = LogN(t; μ, σ)
μ = ln(mode) + σ²
mode ≈ 0.29 × DIA
σ = 0.42
```

For a 4.5-hour duration of insulin action the peak lands near 78 minutes and the tail is truncated at 1.25 × DIA. The kernel is normalised so that one unit eventually delivers exactly one ISF of glucose lowering. Insulin on board is the remaining area under the curve.

### 2. Carbohydrate absorption

Carbs use a slower log-normal kernel peaked near 52 minutes with a 330-minute tail. One gram eventually delivers `ISF ÷ ICR` of glucose rise.

### 3. Glucose balance

```text
ΔG = −S·I(t) + (S/R)·C(t)
```

`S` is ISF, `R` is ICR. Basal insulin is modelled as a deviation from the reference profile: endogenous glucose production exactly balances the baseline schedule, so an unchanged day holds flat instead of drifting while a virtual insulin depot fills. Move the basal rate and a slow, physically plausible drift appears.

### 4. The counterfactual residual

```text
Ĝ(t) = G_scenario(t) + [ G_observed(t) − G_baseline(t) ]
```

The baseline replay uses the historical doses and the baseline settings. Whatever the model cannot explain is stored as a per-day residual and added to the candidate scenario. This is the honest part: the simulator does not pretend to know your stress, exercise, hormones or sensor error. It holds them constant and changes only the insulin decision.

Because the residual is derived from the baseline replay, the projection at unchanged settings lands exactly on the recording. Moving a slider introduces only the difference caused by that setting.

### 5. Days and gaps

Sensor gaps longer than 10 minutes split the trace, and every local midnight starts a fresh 24-hour replay. That prevents tiny model mismatches from accumulating over weeks and matches the way the comparison is presented: one day at a time.

### 6. Metrics

| Metric | Definition |
| --- | --- |
| Time in range | percentage of samples 70–180 mg/dL, inclusive |
| Time below 70 | percentage below 70, plus episodes lasting ≥ 15 minutes |
| Time above 180 | percentage above 180; above 250 reported separately |
| GMI | `3.31 + 0.02392 × mean glucose (mg/dL)` |
| CV | standard deviation ÷ mean × 100 |

---

## Autotune

The tuner is a two-pass coordinate descent over three knobs:

- ISF: ±20%, in 4% steps
- ICR: ±20%, in 4% steps
- Basal: ±15%, in ~2.1% steps

Each candidate is simulated against every recorded day. The objective is:

```text
score = TIR
      − 2.5 × TBR<70
      − 2.0 × TBR<54
      − 0.35 × TAR>250
      − 0.10 × TAR>180
      − 2.5 × max(0, TBR<70 − recorded TBR<70)
```

Time below range is punished at least twice, so the search prefers to leave a little glucose on the table rather than buy a better average with a low. The result is a starting hypothesis, not a prescription. The default demo cohort is under-bolused on purpose, which gives the search something to find: it proposes ISF 46.1 from 48 and ICR 8.7 from 9.5, moving TIR from 67.3% to 85.9% while accepting a 1.2-point increase in time below 70.

---

## Supported data

| Source | Formats | What is used |
| --- | --- | --- |
| Nightscout | JSON (`entries`, `treatments`, `profile`) and CSV | CGM, carbs, boluses, basal schedule, ISF/ICR from the active profile |
| Dexcom Clarity | CSV | EGV rows, fast-acting insulin, carbs |
| LibreView | CSV | historic and scan glucose, record type |
| Generic | CSV or TSV | timestamp + glucose, optional insulin and carb columns |

The importer detects delimiters, header rows (LibreView exports begin with a metadata line), units and event types. Glucose in mmol/L is converted automatically. If carb entries are missing, carbohydrates are inferred from bolus insulin; if all dosing is missing, meals are estimated from glucose excursions so CGM-only exports can still be replayed.

### Exporting your data

- **Nightscout:** `https://your-site/api/v1/entries.json?count=20000`, plus `treatments.json` and `profile.json`, or the built-in CSV export.
- **Dexcom Clarity:** Clarity → Reports → Export → CSV.
- **LibreView:** LibreView → Reports → Glucose report → Download CSV.
- **Anything else:** any CSV with a timestamp column and a glucose column works. Add `insulin` and `carbs` columns to enrich the replay.

Nothing is uploaded. Parsing uses the `File` API in the same tab.

---

## Using the simulator

1. Open the [live simulator](https://erdalbirinci.github.io/SokeriTune/) or run it locally.
2. Start with the built-in **Demo cohort** to see the mechanics, or choose **Import data** to load your own export.
3. Watch the recorded trace. The dashed line is what happened; the solid line is the scenario.
4. Move **ISF**, **ICR**, **correction target**, **duration of insulin action** or drag the **24-hour basal bars**. The chart and metrics recalculate immediately.
5. Switch between **24h profile** and **Day by day**. The day strip shows each day's observed and projected time in range.
6. Run **Autotune** for a capped starting point, read the projected metrics, then apply it to the sliders.
7. Take the comparison to your clinician. Change one real-world variable at a time, and verify with your CGM.

---

## Run it locally

Requirements: [Bun](https://bun.sh) (or Node 20+ with npm) and Git.

```bash
git clone https://github.com/ErdalBirinci/SokeriTune.git
cd SokeriTune
bun install
bun run dev
```

Vite prints a local URL. The app is served under the `/SokeriTune/` base path used by GitHub Pages, e.g. `http://127.0.0.1:5173/SokeriTune/`.

### Scripts

| Command | What it does |
| --- | --- |
| `bun run dev` | Start the Vite dev server with hot reload |
| `bun run build` | Type-check with `tsc -b`, then build to `dist/` |
| `bun run preview` | Serve the production build locally |
| `bun run typecheck` | Type-check without emitting |
| `bun run test` | Run the engine, metrics and importer tests |

### Stack

React 19, TypeScript, Vite and hand-built SVG charts. There is no charting dependency, no state library, no backend and no database. The engine is plain TypeScript in `src/lib`.

---

## Project structure

```text
src/
  lib/
    pk.ts          log-normal insulin and carb kernels, IOB fractions
    engine.ts      5-minute simulation, day segmentation, median profiles
    dataset.ts     preparation, dose reconstruction, residual counterfactual
    autotune.ts    capped coordinate descent with a hypo-weighted objective
    metrics.ts     TIR, TBR, TAR, GMI, CV, hypo episodes
    importers.ts   Nightscout / Dexcom / LibreView / generic CSV
    demo.ts        deterministic 21-day demo cohort
    format.ts      dates, numbers, local-midnight helpers
    types.ts       shared domain types
  components/
    GlucoseChart.tsx    interactive SVG chart with bands and tooltips
    SettingsPanel.tsx   scenario controls
    BasalBars.tsx       draggable 24-hour basal editor
    MetricsRow.tsx      headline comparison tiles
    DayStrip.tsx        per-day comparison strip
    AutotunePanel.tsx   tuning UI and results
    ImportDialog.tsx    drag-and-drop import
    PkCard.tsx          insulin action and IOB preview
    Slider.tsx          accessible range control
    Logo.tsx
  pages/
    Landing.tsx         editorial landing page
    Simulator.tsx       scenario studio
  App.tsx               hash routing
  index.css             design tokens and layout
docs/screenshots/       README images
tests/                  engine, residual and importer tests, with fixtures
.github/workflows/      test, build, deploy and smoke jobs
```

---

## Deployment

The site is a static build hosted on GitHub Pages. Pushing to `main` triggers `.github/workflows/deploy.yml`, which installs with Bun, runs the test suite, builds with Vite, uploads `dist/` and deploys through the Pages action. A final smoke job fetches the live URL, waits for the freshly built bundle hash to appear, checks the HTML title, downloads the main JS bundle and verifies it is served with the simulator code.

```yaml
permissions:
  contents: read
  pages: write
  id-token: write
```

The Vite `base` is `/SokeriTune/`, matching the repository name. If you fork the project under a different name, update `base` in `vite.config.ts` and enable **Settings → Pages → Source: GitHub Actions**.

Hash routing keeps deep links working without server-side rewrites: `/#/app` opens the simulator, `/` opens the landing page.

---

## Privacy

- CGM files are read with the browser `File` API and parsed in memory. Nothing is sent to a server.
- There is no account, no analytics, no telemetry and no service worker cache of your health data.
- There is no third-party request at all. Fraunces and Inter are self-hosted variable fonts in `src/fonts/`, covered by the SIL Open Font License notices in `public/fonts/`, so the page loads nothing from another origin.
- Closing the tab discards the imported dataset. The app does not write it to `localStorage`.

---

## Sources

The settings a reader tries — ISF, ICR, correction target and basal profile — are the reader's own,
and no guideline fixes them. What the model does come from:

- Walsh J, Roberts R. *Pumping Insulin*, 5th edition — rapid insulin action curves, peak and
  duration of insulin action. 2018. <https://www.diabetesnet.com/pumping-insulin-5th-edition>
- 6. Glycemic Goals, Hypoglycemia, and Hyperglycemic Crises: Standards of Care in Diabetes—2026 —
  the 70–180 mg/dL target band. *Diabetes Care* 49 (Suppl 1). 2026.
  <https://doi.org/10.2337/dc26-S006>

Last checked against those documents on 14 December 2026. An educational estimate, never a
prescription.

## Limitations

SokeriTune is a linear model with a long memory of what it cannot see. Read these before trusting a curve:

- **It is not a medical device.** It does not replace a clinician, a pump, a CGM or your judgement.
- **The model is linear.** Illness, menstrual cycles, exercise intensity, alcohol, gastroparesis, site absorption and compression lows are not modelled. The residual carries them, but it cannot predict them.
- **Day boundaries reset the insulin depot.** Each day starts from the recorded glucose, which keeps the comparison stable but drops insulin delivered late the night before.
- **Reconstructed dosing is intentional.** When carb entries exist, meal boluses are rebuilt from carbs and the active ICR, and correction boluses are scaled by ISF. This isolates the effect of settings from day-to-day dosing discipline.
- **CGM-only exports require estimated meals.** The app derives carbohydrate events from glucose excursions. Those estimates are labelled and should be treated as approximate.
- **Autotune is a search, not evidence.** It finds the settings that would have looked best in this model. Real life includes variables the model never saw.
- **Sensor noise is preserved.** Because the recorded residual is added back, day-to-day noise remains in the scenario. That is deliberate: the comparison is against the real recording, not a smoothed ideal.

---

## Safety

SokeriTune is for education and exploration. Do not change insulin doses based on a simulation alone. If you are considering a change:

1. Bring the comparison to your diabetes team.
2. Change one variable at a time.
3. Keep your usual safety checks and fast carbs nearby.
4. Verify with real glucose data before drawing conclusions.
5. Never ignore a low because the simulator was optimistic.

---

## License

MIT © 2026 Erdal Birinci. See [LICENSE](LICENSE).

Built with React, TypeScript, Vite and one very deliberate 5-minute grid.

## Regulatory status

Not a certified medical device: no CE mark under Regulation (EU) 2017/745, no UKCA mark, no FDA clearance, and no clinical evaluation has been
published. It proposes changes to ISF, ICR and basal from a pharmacokinetic model. Software that supports a dosing decision is regulated as a medical device in the EU
(MDR Annex VIII rule 11), the UK and the US, and this project has not been certified as one. The full
position is at <https://erdalbirinci.github.io/SokeriLabs/disclaimer.html>.

Commercial distribution, or supply as part of someone’s care, would make this a medical device in the EU under MDR Annex VIII rule 11 — and in the UK and the US — and would require a conformity assessment and clinical evaluation. It is published as source code for personal, non-commercial use on that basis.
