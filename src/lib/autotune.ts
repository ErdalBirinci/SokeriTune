import type { Settings } from './types';
import type { Metrics } from './metrics';
import type { EvaluateOptions, Runner } from './dataset';
import { clamp } from './format';

export interface TuneResult {
  isf: number;
  icr: number;
  basalScale: number;
  settings: Settings;
  metrics: Metrics;
  score: number;
  evaluations: number;
}

interface Candidate {
  isf: number;
  icr: number;
  basalScale: number;
}

const ISF_SWING = 0.2;
const ICR_SWING = 0.2;
const BASAL_SWING = 0.15;

/**
 * Coordinate descent over three dosing knobs.
 *
 * The objective is deliberately hypo-averse: time below range is weighted more
 * heavily than time above range, and any increase over the observed
 * hypoglycaemia is penalised again. Step sizes are capped so the recommendation
 * is always a modest, testable change rather than a wholesale reset.
 */
export function autoTune(runner: Runner, options: EvaluateOptions): TuneResult {
  const base = runner.baseline;
  const observed = runner.metricsObserved;

  const scoreOf = (metrics: Metrics): number =>
    metrics.tir -
    2.5 * metrics.tbr70 -
    2.0 * metrics.tbr54 -
    0.35 * metrics.tar250 -
    0.1 * metrics.tar180 -
    2.5 * Math.max(0, metrics.tbr70 - observed.tbr70);

  const buildSettings = (candidate: Candidate): Settings => ({
    ...base,
    isf: Math.round(candidate.isf * 10) / 10,
    icr: Math.round(candidate.icr * 10) / 10,
    basal: base.basal.map((rate) => Math.round(rate * candidate.basalScale * 100) / 100),
  });

  let best: Candidate = { isf: base.isf, icr: base.icr, basalScale: 1 };
  let bestResult = runner.evaluate(buildSettings(best), options);
  let bestScore = scoreOf(bestResult.metrics);
  let evaluations = 1;

  const tryCandidate = (candidate: Candidate) => {
    const settings = buildSettings(candidate);
    const result = runner.evaluate(settings, options);
    evaluations++;
    const score = scoreOf(result.metrics);
    if (score > bestScore + 1e-6) {
      best = candidate;
      bestScore = score;
      bestResult = result;
    }
  };

  for (let pass = 0; pass < 2; pass++) {
    const isfStart = best.isf;
    for (let step = -5; step <= 5; step++) {
      if (step === 0) continue;
      const factor = 1 + (ISF_SWING / 5) * step;
      tryCandidate({
        ...best,
        isf: clamp(isfStart * factor, base.isf * (1 - ISF_SWING), base.isf * (1 + ISF_SWING)),
      });
    }

    const icrStart = best.icr;
    for (let step = -5; step <= 5; step++) {
      if (step === 0) continue;
      const factor = 1 + (ICR_SWING / 5) * step;
      tryCandidate({
        ...best,
        icr: clamp(icrStart * factor, base.icr * (1 - ICR_SWING), base.icr * (1 + ICR_SWING)),
      });
    }

    for (let step = -7; step <= 7; step++) {
      if (step === 0) continue;
      tryCandidate({
        ...best,
        basalScale: clamp(
          1 + (BASAL_SWING / 7) * step,
          1 - BASAL_SWING,
          1 + BASAL_SWING,
        ),
      });
    }
  }

  return {
    isf: Math.round(best.isf * 10) / 10,
    icr: Math.round(best.icr * 10) / 10,
    basalScale: Math.round(best.basalScale * 100) / 100,
    settings: buildSettings(best),
    metrics: bestResult.metrics,
    score: bestScore,
    evaluations,
  };
}
