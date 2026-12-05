import { beforeAll, describe, expect, test } from 'bun:test';
import { autoTune } from '../src/lib/autotune';
import { createRunner, defaultSettings, prepareDataset, type Runner } from '../src/lib/dataset';
import { makeDemoDataset } from '../src/lib/demo';
import { buildSegments } from '../src/lib/engine';

describe('simulation engine', () => {
  let runner: Runner;

  beforeAll(() => {
    const prepared = prepareDataset(makeDemoDataset());
    runner = createRunner(prepared, defaultSettings(), { addCorrections: true });
  });

  test('the demo cohort prepares into a usable dataset', () => {
    expect(runner.prepared.sampleCount).toBeGreaterThan(5000);
    expect(runner.prepared.dayCount).toBe(21);
    expect(runner.prepared.coverage).toBeGreaterThan(95);
    expect(runner.prepared.meals.length).toBeGreaterThan(60);
    expect(runner.observed.length).toBeGreaterThan(20);
  });

  test('unchanged settings replay exactly onto the recording', () => {
    const result = runner.evaluate(runner.baseline, { addCorrections: true });
    const observed = runner.observed.flatMap((segment) => segment.points);
    const projected = result.projected.flatMap((segment) => segment.points);

    expect(projected.length).toBe(observed.length);
    let maxDelta = 0;
    for (let i = 0; i < observed.length; i++) {
      maxDelta = Math.max(maxDelta, Math.abs(projected[i].g - observed[i].g));
    }
    expect(maxDelta).toBeLessThan(1e-6);
    expect(result.metrics.tir).toBeCloseTo(runner.metricsObserved.tir, 8);
    expect(result.metrics.mean).toBeCloseTo(runner.metricsObserved.mean, 8);
  });

  test('changing ISF reshapes the scenario while the recording stays fixed', () => {
    // Physiology is held at the baseline; the knob changes the correction doses
    // derived from the ratio, so the projection must move without touching the
    // observed trace.
    const sharper = runner.evaluate(
      { ...runner.baseline, isf: runner.baseline.isf * 1.2 },
      { addCorrections: true },
    );
    expect(Math.abs(sharper.metrics.mean - runner.metricsObserved.mean)).toBeGreaterThan(0.5);
    expect(Math.abs(sharper.metrics.tir - runner.metricsObserved.tir)).toBeGreaterThan(1);
    expect(runner.metricsObserved.mean).toBeCloseTo(
      runner.observed.flatMap((segment) => segment.points).reduce((sum, p) => sum + p.g, 0) /
        runner.observed.flatMap((segment) => segment.points).length,
      8,
    );
  });

  test('a lower basal rate raises mean glucose', () => {
    const weaker = runner.evaluate(
      {
        ...runner.baseline,
        basal: runner.baseline.basal.map((rate) => rate * 0.9),
      },
      { addCorrections: true },
    );
    expect(weaker.metrics.mean).toBeGreaterThan(runner.metricsObserved.mean);
  });

  test('segments split across sensor gaps and local midnights', () => {
    const start = new Date(2026, 0, 1, 8, 0, 0).getTime();
    const samples = [
      ...Array.from({ length: 30 }, (_, i) => ({ t: start + i * 5 * 60_000, g: 120 })),
      ...Array.from({ length: 30 }, (_, i) => ({
        t: start + (180 + i * 5) * 60_000,
        g: 140,
      })),
    ];
    const segments = buildSegments(samples);
    expect(segments.length).toBe(2);
    // The engine bridges up to two missing 5-minute steps (10 minutes).
    expect(segments[0].times.length).toBe(32);
    expect(segments[1].times.length).toBe(30);
    expect(segments[1].times[0] - segments[0].times[31]).toBeGreaterThan(10 * 60_000);
  });

  test('autotune stays inside its caps and improves the demo cohort', () => {
    const tune = autoTune(runner, { addCorrections: true });
    const base = runner.baseline;

    expect(tune.isf / base.isf).toBeGreaterThan(0.8 - 0.005);
    expect(tune.isf / base.isf).toBeLessThan(1.2 + 0.005);
    expect(tune.icr / base.icr).toBeGreaterThan(0.8 - 0.005);
    expect(tune.icr / base.icr).toBeLessThan(1.2 + 0.005);
    for (let hour = 0; hour < 24; hour++) {
      const ratio = tune.settings.basal[hour] / base.basal[hour];
      expect(ratio).toBeGreaterThan(0.85 - 0.01);
      expect(ratio).toBeLessThan(1.15 + 0.01);
    }

    expect(tune.evaluations).toBeGreaterThan(10);
    expect(tune.metrics.tir).toBeGreaterThan(runner.metricsObserved.tir + 5);
    expect(tune.metrics.tbr54).toBeLessThan(5);
  });
});
