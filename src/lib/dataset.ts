import type {
  BolusEvent,
  CarbEvent,
  Dataset,
  DaySummary,
  Settings,
} from './types';
import {
  buildSegments,
  flattenPaths,
  runModel,
  segmentsForDay,
  type Doses,
  type PathSegment,
  type Segment,
} from './engine';
import { computeMetrics, countDays, type Metrics } from './metrics';
import { clamp, localDateKey, startOfLocalDay } from './format';

export function defaultBasal(): number[] {
  return Array.from({ length: 24 }, (_, hour) => {
    const dawn = 0.2 * Math.exp(-((hour - 6) ** 2) / 10);
    const evening = 0.05 * Math.exp(-((hour - 21) ** 2) / 8);
    return Math.round((0.78 + dawn + evening) * 100) / 100;
  });
}

export function defaultSettings(): Settings {
  return {
    isf: 48,
    icr: 9.5,
    target: 110,
    diaHours: 4.5,
    basal: defaultBasal(),
  };
}

export function normalizeSettings(partial?: Partial<Settings>): Settings {
  const base = defaultSettings();
  const isf = Number(partial?.isf);
  const icr = Number(partial?.icr);
  const target = Number(partial?.target);
  const diaHours = Number(partial?.diaHours);
  const basal =
    Array.isArray(partial?.basal) && partial?.basal.length === 24
      ? partial!.basal.map((value) => clamp(Number(value) || 0, 0, 5))
      : base.basal;
  return {
    isf: Number.isFinite(isf) && isf >= 5 && isf <= 200 ? isf : base.isf,
    icr: Number.isFinite(icr) && icr >= 2 && icr <= 40 ? icr : base.icr,
    target: Number.isFinite(target) && target >= 80 && target <= 180 ? target : base.target,
    diaHours:
      Number.isFinite(diaHours) && diaHours >= 2.5 && diaHours <= 7 ? diaHours : base.diaHours,
    basal: basal.some((value) => value > 0) ? basal : base.basal,
  };
}

export type MealMode = 'carbs' | 'boluses' | 'detected';

export interface PreparedInputs {
  segments: Segment[];
  meals: CarbEvent[];
  mealMode: MealMode;
  importedBoluses: BolusEvent[];
  settingsBase: Settings;
  dayCount: number;
  coverage: number;
  sampleCount: number;
  notes: string[];
}

/**
 * Detect plausible meals from a glucose-only trace. A meal is registered at a
 * local minimum once glucose has climbed at least 32 mg/dL above it. Grams are
 * estimated from the size of the rise using the baseline carb sensitivity.
 * This only exists so CGM-only exports can be replayed at all; the UI labels
 * the result as estimated.
 */
export function detectMeals(segments: Segment[], carbPerGram: number): CarbEvent[] {
  const meals: CarbEvent[] = [];
  const perGram = Math.max(5, carbPerGram);
  for (const segment of segments) {
    let minIndex = 0;
    let lastMealIndex = -999;
    for (let i = 1; i < segment.glucose.length; i++) {
      if (segment.glucose[i] < segment.glucose[minIndex]) minIndex = i;
      const rise = segment.glucose[i] - segment.glucose[minIndex];
      if (rise >= 32 && i - lastMealIndex > 18) {
        const grams = clamp((rise / perGram) * 1.6, 8, 140);
        meals.push({ t: segment.times[minIndex], grams });
        lastMealIndex = i;
        minIndex = i;
      }
    }
  }
  return meals;
}

export function prepareDataset(dataset: Dataset): PreparedInputs {
  const segments = buildSegments(dataset.samples);
  const notes: string[] = [...(dataset.notes ?? [])];
  const settingsBase = normalizeSettings(dataset.baseline);

  const observed = segments.flatMap((segment) =>
    segment.times.map((t, index) => ({ t, g: segment.glucose[index] })),
  );
  const sampleCount = observed.length;
  const dayCount = Math.max(1, countDays(observed.map((point) => point.t)));
  const coverage = clamp((sampleCount / (dayCount * 288)) * 100, 0, 100);

  const carbs = [...dataset.carbs].sort((a, b) => a.t - b.t);
  const boluses = [...dataset.boluses].sort((a, b) => a.t - b.t);

  let meals: CarbEvent[] = [];
  let mealMode: MealMode = 'carbs';

  if (carbs.length > 0) {
    meals = carbs;
  } else if (boluses.length > 0) {
    mealMode = 'boluses';
    meals = boluses
      .filter((bolus) => bolus.units > 0.1)
      .map((bolus) => ({ t: bolus.t, grams: bolus.units * settingsBase.icr }));
    notes.push('No carb entries found: carbohydrates were inferred from bolus insulin.');
  } else {
    mealMode = 'detected';
    meals = detectMeals(segments, settingsBase.isf / settingsBase.icr);
    notes.push('CGM-only data: meals were estimated from glucose excursions.');
  }

  if (segments.length === 0) {
    notes.push('No continuous glucose stretch long enough to simulate was found.');
  }

  return {
    segments,
    meals,
    mealMode,
    importedBoluses: boluses,
    settingsBase,
    dayCount,
    coverage,
    sampleCount,
    notes,
  };
}

/**
 * Model the correction boluses a careful user would take for sustained highs
 * in the observed trace. The same high events are used for every scenario;
 * only the dose changes with ISF. Corrections are skipped around meals (the
 * meal bolus already covers that excursion) and capped at three per day.
 */
function glucoseAt(
  observed: { t: number; g: number }[],
  time: number,
): number | null {
  if (observed.length === 0) return null;
  let lo = 0;
  let hi = observed.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (observed[mid].t < time) lo = mid + 1;
    else hi = mid;
  }
  const before = observed[Math.max(0, lo - 1)];
  const after = observed[lo];
  const nearest =
    Math.abs(before.t - time) <= Math.abs(after.t - time) ? before : after;
  return Math.abs(nearest.t - time) <= 15 * 60_000 ? nearest.g : null;
}

/**
 * Correction insulin a careful user would add when starting a meal high. The
 * dose follows (glucose − target) / ISF, so the ISF slider changes real insulin
 * decisions rather than only the display scale.
 */
export function mealCorrections(
  meals: CarbEvent[],
  observed: { t: number; g: number }[],
  settings: Settings,
): BolusEvent[] {
  const out: BolusEvent[] = [];
  for (const meal of meals) {
    const glucose = glucoseAt(observed, meal.t);
    if (glucose == null || glucose <= settings.target + 10) continue;
    const units = clamp(((glucose - settings.target) / Math.max(10, settings.isf)) * 0.8, 0.1, 2.5);
    out.push({ t: meal.t, units: Math.round(units * 10) / 10 });
  }
  return out;
}

export interface EvaluateOptions {
  addCorrections: boolean;
}

export interface ProjectedResult {
  projected: PathSegment[];
  metrics: Metrics;
  boluses: BolusEvent[];
}

export interface Runner {
  prepared: PreparedInputs;
  baseline: Settings;
  physiology: { isf: number; icr: number; basal: number[] };
  observed: PathSegment[];
  replay: PathSegment[];
  metricsObserved: Metrics;
  metricsReplay: Metrics;
  baselineBoluses: BolusEvent[];
  evaluate: (settings: Settings, options: EvaluateOptions) => ProjectedResult;
}

/**
 * Build a re-usable counterfactual runner.
 *
 * 1. The historical trace is replayed with the baseline settings and doses.
 * 2. Whatever the model could not explain (stress, exercise, sensor drift,
 *    hormones) is stored as a residual signal.
 * 3. A candidate scenario is simulated with the same carbs, the same recorded
 *    boluses scaled to the new ratio, and correction doses scaled to the new
 *    ISF; the same residual is then added back.
 *
 * Because the residual is computed from the baseline replay, the projection at
 * unchanged settings lands exactly on the observed trace. Only the insulin
 * decision changes between scenarios; the rest of the day is held constant.
 */
export function createRunner(
  prepared: PreparedInputs,
  baseline: Settings,
  options: EvaluateOptions,
): Runner {
  const physiology = {
    isf: baseline.isf,
    icr: baseline.icr,
    basal: baseline.basal,
  };

  const observed: PathSegment[] = prepared.segments.map((segment) => ({
    start: segment.start,
    points: segment.times.map((t, index) => ({
      t,
      g: segment.glucose[index],
      iob: 0,
      cob: 0,
    })),
  }));
  const observedFlat = flattenPaths(observed);
  const metricsObserved = computeMetrics(observedFlat, prepared.dayCount);
  const mealTimes = prepared.meals.map((meal) => meal.t);

  const derivedMealBoluses: BolusEvent[] = prepared.meals.map((meal) => ({
    t: meal.t,
    units: meal.grams / Math.max(2, baseline.icr),
  }));
  const baseBoluses = [
    ...(prepared.importedBoluses.length > 0 ? prepared.importedBoluses : derivedMealBoluses),
    ...(prepared.importedBoluses.length === 0 && options.addCorrections
      ? mealCorrections(prepared.meals, observedFlat, baseline)
      : []),
  ].sort((a, b) => a.t - b.t);

  const baseDoses: Doses = {
    basal: baseline.basal,
    boluses: baseBoluses,
    carbs: prepared.meals,
  };
  const replay = runModel(prepared.segments, baseDoses, baseline, physiology);
  const metricsReplay = computeMetrics(flattenPaths(replay), prepared.dayCount);

  const residual = replay.map((segment, segmentIndex) =>
    segment.points.map((point, pointIndex) => {
      const observedPoint = observed[segmentIndex]?.points[pointIndex];
      return observedPoint ? observedPoint.g - point.g : 0;
    }),
  );

  const evaluate = (settings: Settings, opts: EvaluateOptions): ProjectedResult => {
    const scaledHistory = prepared.importedBoluses.map((bolus) => {
      const nearMeal = mealTimes.some((meal) => Math.abs(bolus.t - meal) <= 30 * 60_000);
      const factor = nearMeal
        ? baseline.icr / Math.max(2, settings.icr)
        : baseline.isf / Math.max(10, settings.isf);
      return { t: bolus.t, units: bolus.units * factor };
    });
    const mealBoluses: BolusEvent[] = prepared.meals.map((meal) => ({
      t: meal.t,
      units: meal.grams / Math.max(2, settings.icr),
    }));
    const primary =
      prepared.importedBoluses.length > 0
        ? scaledHistory
        : prepared.meals.length > 0
          ? mealBoluses
          : [];
    const corrections =
      prepared.importedBoluses.length === 0 && opts.addCorrections
        ? mealCorrections(prepared.meals, observedFlat, settings)
        : [];
    const boluses = [...primary, ...corrections].sort((a, b) => a.t - b.t);

    const paths = runModel(
      prepared.segments,
      { basal: settings.basal, boluses, carbs: prepared.meals },
      settings,
      physiology,
    );
    const projected = paths.map((segment, segmentIndex) => ({
      start: segment.start,
      points: segment.points.map((point, pointIndex) => ({
        ...point,
        g: clamp(point.g + (residual[segmentIndex]?.[pointIndex] ?? 0), 25, 550),
      })),
    }));
    return {
      projected,
      metrics: computeMetrics(flattenPaths(projected), prepared.dayCount),
      boluses,
    };
  };

  return {
    prepared,
    baseline,
    physiology,
    observed,
    replay,
    metricsObserved,
    metricsReplay,
    baselineBoluses: baseBoluses,
    evaluate,
  };
}

export function buildDaySummaries(
  observed: PathSegment[],
  projected: PathSegment[],
): DaySummary[] {
  const buckets = new Map<string, { dayStart: number; obs: number[]; proj: number[] }>();

  const add = (segments: PathSegment[], key: 'obs' | 'proj') => {
    for (const segment of segments) {
      for (const point of segment.points) {
        const dayStart = startOfLocalDay(point.t);
        const dateKey = localDateKey(point.t);
        let bucket = buckets.get(dateKey);
        if (!bucket) {
          bucket = { dayStart, obs: [], proj: [] };
          buckets.set(dateKey, bucket);
        }
        bucket[key].push(point.g);
      }
    }
  };
  add(observed, 'obs');
  add(projected, 'proj');

  const summaries: DaySummary[] = [];
  for (const bucket of buckets.values()) {
    if (bucket.obs.length < 48) continue;
    const tir = (values: number[]) =>
      values.length === 0
        ? 0
        : (values.filter((g) => g >= 70 && g <= 180).length / values.length) * 100;
    const mean = (values: number[]) =>
      values.length === 0 ? 0 : values.reduce((sum, g) => sum + g, 0) / values.length;
    summaries.push({
      dayStart: bucket.dayStart,
      observedTir: tir(bucket.obs),
      projectedTir: tir(bucket.proj),
      observedMean: mean(bucket.obs),
      projectedMean: mean(bucket.proj),
      samples: bucket.obs.length,
    });
  }
  return summaries.sort((a, b) => a.dayStart - b.dayStart);
}

export function dayWindow(dayStart: number): { start: number; end: number } {
  return { start: dayStart, end: dayStart + 86_400_000 };
}

export { segmentsForDay };
