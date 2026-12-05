import { describe, expect, test } from 'bun:test';
import {
  activityRate,
  carbKernel,
  insulinKernel,
  makeKernel,
  remainingFraction,
} from '../src/lib/pk';

describe('pharmacokinetic kernels', () => {
  test('insulin action is normalised and peaks in a physiological window', () => {
    const kernel = insulinKernel(4.5);
    const total = kernel.frac.reduce((sum, value) => sum + value, 0);
    expect(total).toBeCloseTo(1, 10);
    expect(kernel.cum[kernel.cum.length - 1]).toBeCloseTo(1, 10);

    let peakIndex = 0;
    for (let i = 1; i < kernel.frac.length; i++) {
      if (kernel.frac[i] > kernel.frac[peakIndex]) peakIndex = i;
    }
    const peakMinutes = (peakIndex + 0.5) * kernel.stepMin;
    expect(peakMinutes).toBeGreaterThan(45);
    expect(peakMinutes).toBeLessThan(110);
  });

  test('remaining insulin falls monotonically across the action window', () => {
    const kernel = insulinKernel(4.5);
    expect(remainingFraction(kernel, 0)).toBe(1);

    const fractions = [30, 60, 120, 240].map((age) => remainingFraction(kernel, age));
    for (let i = 1; i < fractions.length; i++) {
      expect(fractions[i]).toBeLessThan(fractions[i - 1]);
    }
    expect(remainingFraction(kernel, 4.5 * 60 * 1.25)).toBeLessThan(0.05);
    expect(remainingFraction(kernel, 600)).toBe(0);
  });

  test('carb absorption peaks near one hour', () => {
    const kernel = carbKernel();
    const total = kernel.frac.reduce((sum, value) => sum + value, 0);
    expect(total).toBeCloseTo(1, 10);

    let peakIndex = 0;
    for (let i = 1; i < kernel.frac.length; i++) {
      if (kernel.frac[i] > kernel.frac[peakIndex]) peakIndex = i;
    }
    const peakMinutes = (peakIndex + 0.5) * kernel.stepMin;
    expect(peakMinutes).toBeGreaterThan(30);
    expect(peakMinutes).toBeLessThan(80);
    expect(activityRate(kernel, 52)).toBeGreaterThan(0);
    expect(activityRate(kernel, 10_000)).toBe(0);
  });

  test('duration of insulin action is clamped and kernels are cached', () => {
    expect(insulinKernel(1)).toBe(insulinKernel(2.5));
    expect(insulinKernel(4.5)).toBe(insulinKernel(4.5));
    expect(makeKernel(52, 0.5, 330)).toBe(carbKernel());
  });
});
