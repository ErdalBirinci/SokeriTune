import { carbKernel, insulinKernel, remainingFraction, STEP_MIN } from './pk';
import type { BolusEvent, CarbEvent, GlucoseSample, Settings } from './types';
import { clamp, localDateKey } from './format';

export const STEP_MS = STEP_MIN * 60_000;
const DAY_MS = 86_400_000;

export interface Segment {
  start: number;
  times: number[];
  glucose: number[];
}

export interface PathPoint {
  t: number;
  g: number;
  iob: number;
  cob: number;
}

export interface PathSegment {
  start: number;
  points: PathPoint[];
}

export interface Doses {
  basal: number[];
  boluses: BolusEvent[];
  carbs: CarbEvent[];
}

export interface Physiology {
  isf: number;
  icr: number;
  basal: number[];
}

export function hourOfDay(t: number): number {
  return new Date(t).getHours();
}

export function basalAt(profile: number[], t: number): number {
  const value = profile[hourOfDay(t)];
  return Number.isFinite(value) ? value : 0;
}

export function totalBasal(profile: number[]): number {
  return profile.reduce((sum, value) => sum + value, 0);
}

/**
 * Resample raw samples onto a uniform 5-minute grid and split the series at
 * sensor gaps longer than 10 minutes and at local midnight. Short holes are
 * carried forward so the model sees an even time base; long holes break the
 * simulation into separate contexts rather than pretending glucose held
 * perfectly flat. Nightly boundaries keep each replay a self-contained
 * 24-hour counterfactual instead of letting small model errors accumulate for
 * weeks.
 */
export function buildSegments(samples: GlucoseSample[]): Segment[] {
  if (samples.length < 2) return [];
  const sorted = [...samples].sort((a, b) => a.t - b.t);
  const first = sorted[0].t;
  const last = sorted[sorted.length - 1].t;
  const gridStart = Math.ceil(first / STEP_MS) * STEP_MS;
  const count = Math.floor((last - gridStart) / STEP_MS) + 1;
  if (!Number.isFinite(count) || count < 2) return [];

  const sums = new Float64Array(count);
  const counts = new Int32Array(count);
  for (const sample of sorted) {
    if (!Number.isFinite(sample.g) || sample.g <= 0) continue;
    const index = Math.floor((sample.t - gridStart) / STEP_MS);
    if (index < 0 || index >= count) continue;
    sums[index] += sample.g;
    counts[index] += 1;
  }

  const segments: Segment[] = [];
  let times: number[] = [];
  let glucose: number[] = [];
  let lastValue = Number.NaN;
  let gap = 0;

  const flush = () => {
    if (times.length >= 24) segments.push({ start: times[0], times, glucose });
    times = [];
    glucose = [];
    lastValue = Number.NaN;
    gap = 0;
  };

  for (let i = 0; i < count; i++) {
    const hasValue = counts[i] > 0;
    if (hasValue) {
      const t = gridStart + i * STEP_MS;
      const g = sums[i] / counts[i];
      if (times.length > 0 && localDateKey(t) !== localDateKey(times[times.length - 1])) {
        flush();
      }
      times.push(t);
      glucose.push(g);
      lastValue = g;
      gap = 0;
      continue;
    }
    if (times.length === 0) continue;
    gap += 1;
    if (gap <= 2 && Number.isFinite(lastValue)) {
      times.push(gridStart + i * STEP_MS);
      glucose.push(lastValue);
    } else {
      flush();
    }
  }
  flush();
  return segments;
}

/**
 * Forward-integrate glucose on the 5-minute grid.
 *
 * Insulin and carbs are convolved with their kernels: one unit eventually
 * moves glucose by `physiology.isf`, one gram eventually moves it by
 * `physiology.isf / physiology.icr`.
 *
 * The simulation is written as a deviation from the reference basal state.
 * Endogenous glucose production exactly balances `physiology.basal`, so that
 * reference delivery is subtracted from the modelled insulin activity. A day
 * with unchanged settings and matching boluses therefore holds flat instead of
 * drifting while a virtual insulin depot fills up, and a basal change produces
 * a slow, physically plausible drift.
 */
export function runModel(
  segments: Segment[],
  doses: Doses,
  settings: Settings,
  physiology: Physiology,
): PathSegment[] {
  const insulin = insulinKernel(settings.diaHours);
  const carbs = carbKernel();
  const isf = Math.max(1, physiology.isf);
  const carbPerGram = isf / Math.max(1, physiology.icr);
  const carbLength = carbs.frac.length;

  return segments.map((segment) => {
    const n = segment.times.length;
    const delivered = new Float64Array(n);
    const deliveredCarbs = new Float64Array(n);

    for (let i = 0; i < n; i++) {
      const rate = basalAt(settings.basal, segment.times[i]);
      delivered[i] = (rate * STEP_MIN) / 60;
    }
    for (const bolus of doses.boluses) {
      const index = Math.round((bolus.t - segment.start) / STEP_MS);
      if (index >= 0 && index < n) delivered[index] += bolus.units;
    }
    for (const carb of doses.carbs) {
      const index = Math.round((carb.t - segment.start) / STEP_MS);
      if (index >= 0 && index < n) deliveredCarbs[index] += carb.grams;
    }

    const reference = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const rate = physiology.basal[hourOfDay(segment.times[i])] ?? 0;
      reference[i] = (rate * STEP_MIN) / 60;
    }

    const insulinEffect = new Float64Array(n);
    const referenceEffect = new Float64Array(n);
    const carbEffect = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let refSum = 0;
      const limit = Math.min(insulin.frac.length, i + 1);
      for (let k = 0; k < limit; k++) {
        sum += delivered[i - k] * insulin.frac[k];
        refSum += reference[i - k] * insulin.frac[k];
      }
      insulinEffect[i] = sum;
      referenceEffect[i] = refSum;

      let carbSum = 0;
      const carbLimit = Math.min(carbLength, i + 1);
      for (let k = 0; k < carbLimit; k++) carbSum += deliveredCarbs[i - k] * carbs.frac[k];
      carbEffect[i] = carbSum;
    }

    const points: PathPoint[] = [];
    let g = segment.glucose[0];

    for (let i = 0; i < n; i++) {
      const t = segment.times[i];
      g +=
        -isf * (insulinEffect[i] - referenceEffect[i]) +
        carbPerGram * carbEffect[i];
      g = clamp(g, 25, 550);

      let iob = 0;
      for (const bolus of doses.boluses) {
        const age = (t - bolus.t) / 60_000;
        if (age >= 0 && age < insulin.spanMin) {
          iob += bolus.units * remainingFraction(insulin, age);
        }
      }
      let cob = 0;
      for (const carb of doses.carbs) {
        const age = (t - carb.t) / 60_000;
        if (age >= 0 && age < carbs.spanMin) {
          cob += carb.grams * remainingFraction(carbs, age);
        }
      }
      points.push({ t, g, iob, cob });
    }

    return { start: segment.start, points };
  });
}

export function flattenPaths(segments: PathSegment[]): { t: number; g: number }[] {
  const out: { t: number; g: number }[] = [];
  for (const segment of segments) for (const point of segment.points) out.push(point);
  return out;
}

export function segmentsForDay(segments: PathSegment[], dayStart: number): PathSegment[] {
  const end = dayStart + DAY_MS;
  const out: PathSegment[] = [];
  for (const segment of segments) {
    const points = segment.points.filter((p) => p.t >= dayStart && p.t < end);
    if (points.length >= 12) out.push({ start: points[0].t, points });
  }
  return out;
}

/**
 * Median 24-hour profile across every recorded day. This is the default view
 * because it shows the typical shape without letting one outlier dominate.
 */
export function medianProfile(
  segments: PathSegment[],
  anchor: number,
): { t: number; g: number }[] {
  const slots: number[][] = Array.from({ length: 288 }, () => []);
  for (const segment of segments) {
    for (const point of segment.points) {
      const date = new Date(point.t);
      const midnight = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
      const slot = Math.min(287, Math.floor((point.t - midnight) / STEP_MS));
      if (Number.isFinite(point.g)) slots[slot].push(point.g);
    }
  }
  const out: { t: number; g: number }[] = [];
  slots.forEach((values, slot) => {
    if (values.length < 2) return;
    values.sort((a, b) => a - b);
    const mid = Math.floor(values.length / 2);
    const median =
      values.length % 2 === 1 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
    out.push({ t: anchor + slot * STEP_MS, g: median });
  });
  return out;
}
