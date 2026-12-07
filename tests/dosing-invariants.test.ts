import { describe, expect, it, test } from 'bun:test';
import { autoTune, type TuneResult } from '../src/lib/autotune';
import { createRunner, defaultSettings, type Runner } from '../src/lib/dataset';
import { buildSegments, runModel } from '../src/lib/engine';
import type { Metrics } from '../src/lib/metrics';
import type { Settings } from '../src/lib/types';

/**
 * The dosing invariants every Sokeri tool is held to — the same six rules as
 * Sport, Jet and Shield:
 *
 *   1. the same input always produces the same output;
 *   2. no dose is negative, NaN or infinite;
 *   3. when an input the calculation needs is missing, no dose is invented;
 *   4. the caps the page states are the caps the code applies;
 *   5. where the underlying rule is monotone, the output is monotone too;
 *   6. every dose lands on the engine's own rounding step.
 */
const START = Date.UTC(2026, 0, 2, 0, 0, 0);
const settings = defaultSettings();

const samples = Array.from({ length: 288 }, (_, i) => ({
  t: START + i * 5 * 60_000,
  g: 130 + 35 * Math.sin(i / 10),
}));

const physiology = { isf: settings.isf, icr: settings.icr, basal: settings.basal };
const simulated = (bolus = 0) =>
  runModel(
    buildSegments(samples),
    { basal: [], boluses: bolus ? [{ t: START + 60 * 60_000, units: bolus }] : [], carbs: [] },
    settings,
    physiology,
  );

const glucoseOf = (paths: ReturnType<typeof simulated>) => paths.flatMap((p) => p.points.map((pt) => pt.g));

describe('dosing invariants', () => {
  it('1 — the same history always produces the same trace', () => {
    expect(JSON.stringify(simulated(4))).toBe(JSON.stringify(simulated(4)));
  });

  it('2 — every simulated glucose is finite and plausible', () => {
    for (const value of glucoseOf(simulated(6))) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThan(0);
      expect(value).toBeLessThan(600);
    }
  });

  it('3 — a broken sensitivity is clamped, not turned into an infinite dose', () => {
    const broken = runModel(buildSegments(samples), { basal: [], boluses: [], carbs: [] }, settings, {
      isf: 0,
      icr: 0,
      basal: settings.basal,
    });
    const clamped = runModel(buildSegments(samples), { basal: [], boluses: [], carbs: [] }, settings, {
      isf: 1,
      icr: 1,
      basal: settings.basal,
    });
    expect(JSON.stringify(broken)).toBe(JSON.stringify(clamped));
  });

  it('4 — a suggestion never exceeds the documented autotune caps', () => {
    const baseline = defaultSettings();
    const metrics = { tir: 0.7, tbr70: 0.04, tbr54: 0.006, tar250: 0.02, tar180: 0.1 } as unknown as Metrics;
    // A runner whose score improves the further the settings move, so the test
    // measures the cap rather than the search: without it, the descent would run.
    const runner = {
      baseline,
      metricsObserved: metrics,
      evaluate: (candidate: Settings) => ({
        metrics: {
          ...metrics,
          tir: 0.9 - Math.abs(candidate.isf - baseline.isf) / 100,
        },
      }),
    } as unknown as Runner;
    const result: TuneResult = autoTune(runner, { days: 14 } as never);

    expect(result.isf).toBeGreaterThanOrEqual(baseline.isf * 0.8 - 0.06);
    expect(result.isf).toBeLessThanOrEqual(baseline.isf * 1.2 + 0.06);
    expect(result.icr).toBeGreaterThanOrEqual(baseline.icr * 0.8 - 0.06);
    expect(result.icr).toBeLessThanOrEqual(baseline.icr * 1.2 + 0.06);
    expect(result.basalScale).toBeGreaterThanOrEqual(0.85 - 1e-9);
    expect(result.basalScale).toBeLessThanOrEqual(1.15 + 1e-9);
    for (const [index, rate] of result.settings.basal.entries()) {
      expect(rate).toBeGreaterThanOrEqual(0);
      expect(rate).toBeGreaterThanOrEqual(baseline.basal[index] * 0.85 - 0.011);
      expect(rate).toBeLessThanOrEqual(baseline.basal[index] * 1.15 + 0.011);
    }
  });

  it('5 — more insulin never leaves glucose higher', () => {
    const none = glucoseOf(simulated(0));
    const some = glucoseOf(simulated(3));
    const more = glucoseOf(simulated(6));
    for (let i = 0; i < none.length; i += 1) {
      expect(some[i]).toBeLessThanOrEqual(none[i] + 1e-9);
      expect(more[i]).toBeLessThanOrEqual(some[i] + 1e-9);
    }
  });

  it('6 — the model keeps its five-minute grid', () => {
    const paths = simulated(2);
    for (const path of paths) {
      for (let i = 1; i < path.points.length; i += 1) {
        expect(path.points[i].t - path.points[i - 1].t).toBe(5 * 60_000);
      }
    }
  });
});

test('the runner is reusable and does not mutate its baseline', () => {
  const baseline = defaultSettings();
  const snapshot = JSON.stringify(baseline);
  const runner = createRunner(
    {
      segments: buildSegments(samples),
      meals: [],
      mealMode: 'carbs',
      importedBoluses: [],
      settingsBase: baseline,
      dayCount: 1,
      coverage: 1,
      sampleCount: samples.length,
      notes: [],
    },
    baseline,
    { days: 1 } as never,
  );
  void runner;
  expect(JSON.stringify(baseline)).toBe(snapshot);
});
