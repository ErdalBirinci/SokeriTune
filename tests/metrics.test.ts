import { describe, expect, test } from 'bun:test';
import { computeMetrics } from '../src/lib/metrics';

const point = (index: number, g: number) => ({ t: index * 5 * 60_000, g });

describe('glucose metrics', () => {
  test('flat in-range readings score 100% TIR with a known GMI', () => {
    const points = Array.from({ length: 12 }, (_, i) => point(i, 100));
    const metrics = computeMetrics(points, 1);

    expect(metrics.tir).toBe(100);
    expect(metrics.tbr70).toBe(0);
    expect(metrics.tar180).toBe(0);
    expect(metrics.cv).toBeCloseTo(0, 10);
    expect(metrics.gmi).toBeCloseTo(3.31 + 0.02392 * 100, 8);
    expect(metrics.mean).toBe(100);
    expect(metrics.samples).toBe(12);
  });

  test('ranges, means and hypo runs are counted from the samples', () => {
    const values = [60, 60, 60, 65, 200, 100, 100, 100];
    const metrics = computeMetrics(values.map((g, i) => point(i, g)), 1);

    expect(metrics.tbr70).toBeCloseTo((4 / 8) * 100, 8);
    expect(metrics.tar180).toBeCloseTo((1 / 8) * 100, 8);
    expect(metrics.tir).toBeCloseTo((3 / 8) * 100, 8);
    expect(metrics.hypoEvents).toBe(1);
    expect(metrics.severeEvents).toBe(0);
    expect(metrics.mean).toBeCloseTo(93.125, 8);
  });

  test('severe lows need two consecutive samples under 54', () => {
    const metrics = computeMetrics([52, 52, 100].map((g, i) => point(i, g)), 1);
    expect(metrics.tbr54).toBeCloseTo((2 / 3) * 100, 8);
    expect(metrics.severeEvents).toBe(1);
    expect(metrics.tbr70).toBeCloseTo((2 / 3) * 100, 8);
  });

  test('an empty trace returns the empty metrics object', () => {
    const metrics = computeMetrics([], 0);
    expect(metrics.samples).toBe(0);
    expect(metrics.tir).toBe(0);
    expect(metrics.gmi).toBe(0);
  });
});
