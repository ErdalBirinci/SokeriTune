import { beforeAll, describe, expect, test } from 'bun:test';
import { createRunner, defaultSettings, prepareDataset, type Runner } from '../src/lib/dataset';
import { makeDemoDataset } from '../src/lib/demo';
import type { Dataset } from '../src/lib/types';

function shiftGlucose(dataset: Dataset, delta: number): Dataset {
  return {
    ...dataset,
    samples: dataset.samples.map((sample) => ({ ...sample, g: sample.g + delta })),
  };
}

function values(segments: { points: { g: number }[] }[]): number[] {
  return segments.flatMap((segment) => segment.points.map((point) => point.g));
}

describe('counterfactual residual', () => {
  let runner: Runner;
  let shifted: Runner;

  beforeAll(() => {
    const demo = makeDemoDataset();
    runner = createRunner(prepareDataset(demo), defaultSettings(), { addCorrections: true });
    shifted = createRunner(prepareDataset(shiftGlucose(demo, 25)), defaultSettings(), {
      addCorrections: true,
    });
  });

  test('the recording and the baseline replay differ, so the residual is real', () => {
    const observed = values(runner.observed);
    const replay = values(runner.replay);
    expect(replay.length).toBe(observed.length);

    let total = 0;
    for (let i = 0; i < observed.length; i++) total += Math.abs(observed[i] - replay[i]);
    expect(total / observed.length).toBeGreaterThan(1);
  });

  test('unchanged settings reproduce the recording point by point', () => {
    const result = runner.evaluate(runner.baseline, { addCorrections: true });
    const observed = values(runner.observed);
    const projected = values(result.projected);

    expect(projected.length).toBe(observed.length);
    let maxDelta = 0;
    for (let i = 0; i < observed.length; i++) {
      maxDelta = Math.max(maxDelta, Math.abs(projected[i] - observed[i]));
    }
    expect(maxDelta).toBeLessThan(1e-6);
  });

  test('a constant shift in the recording survives a different scenario', () => {
    const settings = { ...runner.baseline, isf: runner.baseline.isf * 0.85 };
    const before = runner.evaluate(settings, { addCorrections: true });
    const after = shifted.evaluate(settings, { addCorrections: true });
    const a = values(before.projected);
    const b = values(after.projected);

    expect(b.length).toBe(a.length);
    let maxDelta = 0;
    for (let i = 0; i < a.length; i++) {
      maxDelta = Math.max(maxDelta, Math.abs(b[i] - a[i] - 25));
    }
    expect(maxDelta).toBeLessThan(1e-6);
  });
});
