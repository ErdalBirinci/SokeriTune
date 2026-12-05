import { localDateKey } from './format';

export interface Metrics {
  mean: number;
  sd: number;
  cv: number;
  gmi: number;
  tir: number;
  tbr70: number;
  tbr54: number;
  tar180: number;
  tar250: number;
  hypoEvents: number;
  severeEvents: number;
  samples: number;
  days: number;
}

export const EMPTY_METRICS: Metrics = {
  mean: 0,
  sd: 0,
  cv: 0,
  gmi: 0,
  tir: 0,
  tbr70: 0,
  tbr54: 0,
  tar180: 0,
  tar250: 0,
  hypoEvents: 0,
  severeEvents: 0,
  samples: 0,
  days: 0,
};

export function countDays(timestamps: number[]): number {
  const keys = new Set<string>();
  for (const t of timestamps) keys.add(localDateKey(t));
  return keys.size;
}

export function computeMetrics(
  points: { t: number; g: number }[],
  days: number = countDays(points.map((p) => p.t)),
): Metrics {
  if (points.length === 0) return EMPTY_METRICS;

  let sum = 0;
  let below = 0;
  let severe = 0;
  let above = 0;
  let veryHigh = 0;

  for (const point of points) {
    const g = point.g;
    sum += g;
    if (g < 70) below++;
    if (g < 54) severe++;
    if (g > 180) above++;
    if (g > 250) veryHigh++;
  }

  const mean = sum / points.length;
  let variance = 0;
  for (const point of points) variance += (point.g - mean) ** 2;
  const sd = Math.sqrt(variance / points.length);

  let hypoEvents = 0;
  let severeEvents = 0;
  let runBelow = 0;
  let runSevere = 0;
  for (let i = 0; i < points.length; i++) {
    const g = points[i].g;
    if (g < 70) {
      runBelow++;
      if (runBelow === 3) hypoEvents++;
    } else {
      runBelow = 0;
    }
    if (g < 54) {
      runSevere++;
      if (runSevere === 2) severeEvents++;
    } else {
      runSevere = 0;
    }
  }

  const total = points.length;
  return {
    mean,
    sd,
    cv: mean > 0 ? (sd / mean) * 100 : 0,
    gmi: 3.31 + 0.02392 * mean,
    tir: ((total - below - above) / total) * 100,
    tbr70: (below / total) * 100,
    tbr54: (severe / total) * 100,
    tar180: (above / total) * 100,
    tar250: (veryHigh / total) * 100,
    hypoEvents,
    severeEvents,
    samples: total,
    days,
  };
}
