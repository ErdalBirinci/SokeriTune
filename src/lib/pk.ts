/**
 * Pharmacokinetic kernels.
 *
 * Both insulin action and carbohydrate absorption are modelled as log-normal
 * distributions of time. A log-normal shape has a sharp onset, a single peak
 * and a long tail, which is a good first-order fit for subcutaneous rapid
 * insulin and for mixed-meal absorption. Each kernel is normalised so that the
 * per-step fractions sum to one: one unit of insulin delivers exactly one ISF
 * worth of glucose lowering, one gram of carbohydrate exactly one
 * (ISF / ICR) worth of glucose rise.
 */

export const STEP_MIN = 5;

export interface Kernel {
  stepMin: number;
  /** fraction of the total effect delivered during each step */
  frac: number[];
  /** cumulative fraction at each step boundary, length frac.length + 1 */
  cum: number[];
  spanMin: number;
  modeMin: number;
}

/** Abramowitz & Stegun 7.1.26 error function approximation. */
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-ax * ax);
  return sign * y;
}

function logNormalCdf(t: number, mu: number, sigma: number): number {
  if (t <= 0) return 0;
  return 0.5 * (1 + erf((Math.log(t) - mu) / (sigma * Math.SQRT2)));
}

const cache = new Map<string, Kernel>();

export function makeKernel(modeMin: number, sigma: number, spanMin: number): Kernel {
  const key = `${modeMin}|${sigma}|${spanMin}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const mu = Math.log(modeMin) + sigma * sigma;
  const steps = Math.ceil(spanMin / STEP_MIN);
  const raw: number[] = [];
  let previous = 0;
  for (let i = 0; i < steps; i++) {
    const t = (i + 1) * STEP_MIN;
    const c = logNormalCdf(t, mu, sigma);
    raw.push(Math.max(0, c - previous));
    previous = c;
  }
  const total = raw.reduce((sum, value) => sum + value, 0) || 1;
  const frac = raw.map((value) => value / total);
  const cum = [0];
  for (const value of frac) cum.push(cum[cum.length - 1] + value);

  const kernel: Kernel = {
    stepMin: STEP_MIN,
    frac,
    cum,
    spanMin: steps * STEP_MIN,
    modeMin,
  };
  cache.set(key, kernel);
  return kernel;
}

/** Rapid-acting insulin action: peak ~0.29 × DIA, tail through 1.25 × DIA. */
export function insulinKernel(diaHours: number): Kernel {
  const dia = Math.min(7, Math.max(2.5, diaHours));
  return makeKernel(dia * 60 * 0.29, 0.42, dia * 60 * 1.25);
}

/** Mixed-meal carbohydrate absorption: peak ~52 min, tail ~5.5 h. */
export function carbKernel(): Kernel {
  return makeKernel(52, 0.5, 330);
}

/** Fraction of the total effect still ahead at a given age, 0..1. */
export function remainingFraction(kernel: Kernel, ageMin: number): number {
  if (ageMin <= 0) return 1;
  const position = ageMin / kernel.stepMin;
  const index = Math.floor(position);
  if (index >= kernel.cum.length - 1) return 0;
  const lo = kernel.cum[index];
  const hi = kernel.cum[index + 1];
  const fraction = lo + (hi - lo) * (position - index);
  return Math.max(0, Math.min(1, 1 - fraction));
}

/** Effect rate per minute at a given age, used for the PK curve preview. */
export function activityRate(kernel: Kernel, ageMin: number): number {
  if (ageMin < 0) return 0;
  const index = Math.floor(ageMin / kernel.stepMin);
  if (index >= kernel.frac.length) return 0;
  return kernel.frac[index] / kernel.stepMin;
}
