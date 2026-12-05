export interface GlucoseSample {
  /** epoch milliseconds */
  t: number;
  /** mg/dL */
  g: number;
}

export interface CarbEvent {
  t: number;
  grams: number;
}

export interface BolusEvent {
  t: number;
  units: number;
}

export interface Settings {
  /** insulin sensitivity factor, mg/dL per unit */
  isf: number;
  /** insulin-to-carb ratio, grams per unit */
  icr: number;
  /** correction target, mg/dL */
  target: number;
  /** duration of insulin action, hours */
  diaHours: number;
  /** 24 hourly basal rates, units per hour */
  basal: number[];
}

export interface Dataset {
  name: string;
  source: string;
  samples: GlucoseSample[];
  carbs: CarbEvent[];
  boluses: BolusEvent[];
  /** settings the recorded behaviour is presumed to use */
  baseline?: Partial<Settings>;
  notes?: string[];
}

export interface DaySummary {
  dayStart: number;
  observedTir: number;
  projectedTir: number;
  observedMean: number;
  projectedMean: number;
  samples: number;
}
