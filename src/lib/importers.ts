import type { BolusEvent, CarbEvent, Dataset, GlucoseSample, Settings } from './types';
import { defaultSettings } from './dataset';

export interface ImportResult {
  dataset?: Dataset;
  warnings: string[];
  error?: string;
}

interface Extract {
  samples: GlucoseSample[];
  carbs: CarbEvent[];
  boluses: BolusEvent[];
  baseline?: Partial<Settings>;
  label: string;
}

const GLUCOSE_MIN = 20;
const GLUCOSE_MAX = 800;

function parseNumber(value: string | undefined | null): number | null {
  if (value == null) return null;
  const cleaned = String(value)
    .replace(/[^0-9.,-]/g, '')
    .replace(/,/g, '.');
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseTime(raw: string, date?: string, clock?: string): number | null {
  let value = (raw || '').trim();
  if (date && clock) value = `${date.trim()} ${clock.trim()}`;
  if (!value) return null;
  if (/^\d{10}$/.test(value)) return Number(value) * 1000;
  if (/^\d{13}$/.test(value)) return Number(value);
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(value)) value = value.replace(' ', 'T');

  const direct = Date.parse(value);
  if (!Number.isNaN(direct)) return direct;

  const match = value.match(
    /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i,
  );
  if (match) {
    const month = Number(match[1]) - 1;
    const day = Number(match[2]);
    const year = Number(match[3]);
    let hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = Number(match[6] ?? 0);
    const meridiem = match[7]?.toUpperCase();
    if (meridiem === 'PM' && hour < 12) hour += 12;
    if (meridiem === 'AM' && hour === 12) hour = 0;
    return new Date(year, month, day, hour, minute, second).getTime();
  }
  return null;
}

function splitLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (char === delimiter && !quoted) {
      cells.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  cells.push(current);
  return cells;
}

function detectDelimiter(line: string): string {
  const counts: Record<string, number> = {
    ',': (line.match(/,/g) ?? []).length,
    ';': (line.match(/;/g) ?? []).length,
    '\t': (line.match(/\t/g) ?? []).length,
  };
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

interface Table {
  header: string[];
  rows: string[][];
}

function parseTable(text: string): Table | null {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) return null;
  const headerIndex = lines.findIndex((line) => {
    const lower = line.toLowerCase();
    return (
      /timestamp|datetime|date|time/.test(lower) &&
      /glucose|sgv|event|record|insulin|carb|value/.test(lower)
    );
  });
  if (headerIndex < 0) return null;
  const delimiter = detectDelimiter(lines[headerIndex]);
  const header = splitLine(lines[headerIndex], delimiter).map((h) => h.trim());
  const rows = lines
    .slice(headerIndex + 1)
    .map((line) => splitLine(line, delimiter))
    .filter((cells) => cells.some((cell) => cell.trim().length > 0));
  return { header, rows };
}

function findColumn(header: string[], test: (value: string) => boolean): number {
  return header.findIndex((value) => test(value.toLowerCase().replace(/\s+/g, ' ').trim()));
}

function normalizeRow(row: string[]): string[] {
  return row.map((cell) => String(cell ?? '').trim());
}

/* ------------------------------------------------------------------ */
/* Nightscout JSON                                                     */
/* ------------------------------------------------------------------ */

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function basalFromSchedule(entries: unknown): number[] | undefined {
  if (!Array.isArray(entries)) return undefined;
  const points = entries
    .map((entry) => {
      if (!isRecord(entry)) return null;
      const time = String(entry.time ?? '00:00');
      const [hours, minutes] = time.split(':').map(Number);
      const value = Number(entry.value);
      if (!Number.isFinite(value) || value < 0) return null;
      return { start: (hours || 0) * 60 + (minutes || 0), value };
    })
    .filter((point): point is { start: number; value: number } => point !== null)
    .sort((a, b) => a.start - b.start);
  if (points.length === 0) return undefined;
  const profile = new Array(24).fill(points[points.length - 1].value);
  for (let hour = 0; hour < 24; hour++) {
    let value = points[points.length - 1].value;
    for (const point of points) {
      if (point.start <= hour * 60) value = point.value;
      else break;
    }
    profile[hour] = Math.round(value * 100) / 100;
  }
  return profile;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function profileToSettings(profile: unknown): Partial<Settings> | undefined {
  const docs = Array.isArray(profile) ? profile : [profile];
  for (const doc of docs) {
    if (!isRecord(doc)) continue;
    const store = isRecord(doc.store) ? doc.store : undefined;
    if (!store) continue;
    const preferred = String(doc.defaultProfile ?? '');
    const active = isRecord(store[preferred])
      ? (store[preferred] as JsonRecord)
      : isRecord(Object.values(store)[0])
        ? (Object.values(store)[0] as JsonRecord)
        : undefined;
    if (!active) continue;
    const sens = Array.isArray(active.sens)
      ? active.sens.map((entry) => Number(isRecord(entry) ? entry.value : NaN))
      : [];
    const ratios = Array.isArray(active.carbratio)
      ? active.carbratio.map((entry) => Number(isRecord(entry) ? entry.value : NaN))
      : [];
    const basal = basalFromSchedule(active.basal);
    const settings: Partial<Settings> = {};
    const isf = median(sens.filter((value) => Number.isFinite(value) && value > 0));
    const icr = median(ratios.filter((value) => Number.isFinite(value) && value > 0));
    if (isf > 0) settings.isf = Math.round(isf * 10) / 10;
    if (icr > 0) settings.icr = Math.round(icr * 10) / 10;
    if (basal) settings.basal = basal;
    return settings;
  }
  return undefined;
}

function extractNightscout(json: unknown, label: string): Extract | null {
  const out: Extract = { samples: [], carbs: [], boluses: [], label };

  const addEntries = (items: unknown[]) => {
    for (const item of items) {
      if (!isRecord(item)) continue;
      const value = Number(item.sgv ?? item.glucose ?? item.mbg);
      if (!Number.isFinite(value) || value <= 0) continue;
      const type = String(item.type ?? 'sgv').toLowerCase();
      if (type === 'cal') continue;
      const time =
        parseTime(String(item.dateString ?? '')) ??
        (Number.isFinite(Number(item.date)) ? Number(item.date) : null) ??
        parseTime(String(item.created_at ?? item.timestamp ?? ''));
      if (time == null) continue;
      out.samples.push({ t: time, g: value });
    }
  };

  const addTreatments = (items: unknown[]) => {
    for (const item of items) {
      if (!isRecord(item)) continue;
      const eventType = String(item.eventType ?? '').toLowerCase();
      if (eventType.includes('temp basal') || eventType.includes('profile switch')) continue;
      const time =
        parseTime(String(item.created_at ?? item.timestamp ?? '')) ??
        (Number.isFinite(Number(item.date)) ? Number(item.date) : null);
      if (time == null) continue;
      const carbs = Number(item.carbs);
      const insulin = Number(item.insulin);
      if (Number.isFinite(carbs) && carbs > 0 && carbs < 500) {
        out.carbs.push({ t: time, grams: carbs });
      }
      if (Number.isFinite(insulin) && insulin > 0 && insulin < 40) {
        out.boluses.push({ t: time, units: Math.round(insulin * 100) / 100 });
      }
    }
  };

  if (Array.isArray(json)) {
    const records = json.filter(isRecord);
    if (records.some((item) => 'sgv' in item || 'glucose' in item)) addEntries(records);
    if (records.some((item) => 'eventType' in item)) addTreatments(records);
    if (out.samples.length === 0 && out.carbs.length === 0 && out.boluses.length === 0) {
      const settings = profileToSettings(json);
      if (settings) out.baseline = settings;
    }
  } else if (isRecord(json)) {
    if (Array.isArray(json.entries)) addEntries(json.entries);
    if (Array.isArray(json.treatments)) addTreatments(json.treatments);
    if ('sgv' in json || 'glucose' in json) addEntries([json]);
    if ('eventType' in json) addTreatments([json]);
    const settings = profileToSettings(json.profile ?? json);
    if (settings) out.baseline = settings;
  }

  if (out.samples.length === 0 && out.carbs.length === 0 && out.boluses.length === 0 && !out.baseline) {
    return null;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* CSV                                                                 */
/* ------------------------------------------------------------------ */

function extractTable(table: Table, label: string): Extract {
  const out: Extract = { samples: [], carbs: [], boluses: [], label };
  const header = table.header;
  const lower = header.map((value) => value.toLowerCase());

  const glucoseColumn = findColumn(
    header,
    (value) =>
      (value.includes('glucose') || value.includes('sgv') || value === 'value' || value.includes('bg')) &&
      !value.includes('rate') &&
      !value.includes('insulin'),
  );
  const historicColumn = findColumn(header, (value) => value.includes('historic glucose'));
  const scanColumn = findColumn(header, (value) => value.includes('scan glucose'));
  const insulinColumn = findColumn(header, (value) => value.includes('insulin') && !value.includes('rate'));
  const carbColumn = findColumn(header, (value) => value.includes('carb'));
  const eventColumn = findColumn(
    header,
    (value) => value === 'event type' || value === 'type' || value === 'record type',
  );
  const timestampColumn = findColumn(
    header,
    (value) => value.includes('timestamp') || value.includes('datetime') || value === 'date',
  );
  const clockColumn = findColumn(header, (value) => value === 'time');
  const dateOnlyColumn = findColumn(header, (value) => value === 'date');

  const isDexcom = lower.some((value) => value === 'event type');
  const isLibre = lower.some((value) => value === 'record type');

  for (const rawRow of table.rows) {
    const row = normalizeRow(rawRow);
    const time = parseTime(
      timestampColumn >= 0 ? row[timestampColumn] : '',
      dateOnlyColumn >= 0 ? row[dateOnlyColumn] : undefined,
      clockColumn >= 0 ? row[clockColumn] : undefined,
    );
    if (time == null) continue;
    const event = eventColumn >= 0 ? row[eventColumn].toLowerCase() : '';

    if (isDexcom) {
      if (event.includes('egv')) {
        const g = parseNumber(row[glucoseColumn]);
        if (g != null) out.samples.push({ t: time, g });
      } else if (event.includes('insulin')) {
        if (event.includes('fast') || !event.includes('long')) {
          const dose = parseNumber(row[insulinColumn]);
          if (dose != null && dose > 0 && dose < 40) out.boluses.push({ t: time, units: dose });
        }
      } else if (event.includes('carb')) {
        const grams = parseNumber(row[carbColumn]);
        if (grams != null && grams > 0 && grams < 500) out.carbs.push({ t: time, grams });
      }
      continue;
    }

    if (isLibre) {
      let g: number | null = null;
      if (historicColumn >= 0) g = parseNumber(row[historicColumn]);
      if ((g == null || g <= 0) && scanColumn >= 0) g = parseNumber(row[scanColumn]);
      if (g != null && g > 0) out.samples.push({ t: time, g });
      continue;
    }

    // Generic / Nightscout CSV. Route by event type when a type column exists.
    if (event.includes('carb')) {
      const grams = parseNumber(row[carbColumn >= 0 ? carbColumn : glucoseColumn]);
      if (grams != null && grams > 0 && grams < 500) out.carbs.push({ t: time, grams });
      continue;
    }
    if (event.includes('insulin') || event.includes('bolus')) {
      const dose = parseNumber(row[insulinColumn >= 0 ? insulinColumn : glucoseColumn]);
      if (dose != null && dose > 0 && dose < 40) out.boluses.push({ t: time, units: dose });
      continue;
    }

    let glucose: number | null = null;
    if (historicColumn >= 0) glucose = parseNumber(row[historicColumn]);
    if (glucose == null || glucose <= 0) {
      if (glucoseColumn >= 0) glucose = parseNumber(row[glucoseColumn]);
      else if (scanColumn >= 0) glucose = parseNumber(row[scanColumn]);
    }
    if (glucose != null && glucose > 0) out.samples.push({ t: time, g: glucose });

    if (insulinColumn >= 0) {
      const dose = parseNumber(row[insulinColumn]);
      if (dose != null && dose > 0 && dose < 40) out.boluses.push({ t: time, units: dose });
    }
    if (carbColumn >= 0) {
      const grams = parseNumber(row[carbColumn]);
      if (grams != null && grams > 0 && grams < 500) out.carbs.push({ t: time, grams });
    }
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* Public entry point                                                  */
/* ------------------------------------------------------------------ */

export function parseImport(files: { name: string; text: string }[]): ImportResult {
  const warnings: string[] = [];
  const labels: string[] = [];
  const samples: GlucoseSample[] = [];
  const carbs: CarbEvent[] = [];
  const boluses: BolusEvent[] = [];
  const notes: string[] = [];
  let baseline: Partial<Settings> = {};
  const formats = new Set<string>();

  for (const file of files) {
    const text = file.text.replace(/^\uFEFF/, '').trim();
    if (!text) continue;
    try {
      let extracted: Extract | null = null;
      if (text.startsWith('{') || text.startsWith('[')) {
        extracted = extractNightscout(JSON.parse(text), file.name);
        if (!extracted) {
          warnings.push(`${file.name}: JSON did not contain CGM entries, treatments or a profile.`);
          continue;
        }
        formats.add('Nightscout JSON');
      } else {
        const table = parseTable(text);
        if (!table) {
          warnings.push(`${file.name}: could not find a CSV header row with a timestamp and glucose.`);
          continue;
        }
        extracted = extractTable(table, file.name);
        formats.add(
          table.header.some((value) => value.toLowerCase() === 'event type')
            ? 'Dexcom Clarity CSV'
            : table.header.some((value) => value.toLowerCase() === 'record type')
              ? 'LibreView CSV'
              : 'CSV',
        );
      }

      if (extracted.baseline) baseline = { ...baseline, ...extracted.baseline };
      samples.push(...extracted.samples);
      carbs.push(...extracted.carbs);
      boluses.push(...extracted.boluses);
      labels.push(extracted.label);
      if (extracted.samples.length === 0) {
        warnings.push(`${file.name}: no glucose readings detected.`);
      }
    } catch (error) {
      warnings.push(`${file.name}: ${error instanceof Error ? error.message : 'could not be parsed'}.`);
    }
  }

  if (samples.length === 0) {
    return {
      warnings,
      error: 'No glucose readings were found. Export CGM entries as JSON or CSV and try again.',
    };
  }

  samples.sort((a, b) => a.t - b.t);
  let medianGlucose = median(samples.map((sample) => sample.g));
  if (medianGlucose > 0 && medianGlucose < 45) {
    for (const sample of samples) sample.g = sample.g * 18.0182;
    medianGlucose = median(samples.map((sample) => sample.g));
    notes.push('Glucose appeared to be in mmol/L and was converted to mg/dL.');
  }

  const cleanSamples: GlucoseSample[] = [];
  let lastTime = -Infinity;
  for (const sample of samples) {
    if (!Number.isFinite(sample.g)) continue;
    if (sample.g < GLUCOSE_MIN || sample.g > GLUCOSE_MAX) continue;
    if (sample.t - lastTime < 30_000) continue;
    cleanSamples.push({ t: sample.t, g: Math.round(sample.g * 10) / 10 });
    lastTime = sample.t;
  }

  if (cleanSamples.length < 24) {
    return { warnings, error: 'Fewer than two hours of usable glucose data were found.' };
  }

  const cleanCarbs = carbs
    .filter((carb) => carb.grams > 0 && carb.grams < 500)
    .sort((a, b) => a.t - b.t);
  const cleanBoluses = boluses
    .filter((bolus) => bolus.units > 0 && bolus.units < 40)
    .sort((a, b) => a.t - b.t);

  const spanDays = Math.max(
    1,
    Math.round(
      (cleanSamples[cleanSamples.length - 1].t - cleanSamples[0].t) / 86_400_000,
    ),
  );

  const dataset: Dataset = {
    name: labels[0]?.replace(/\.(csv|json)$/i, '') || 'Imported data',
    source: [...formats].join(' + ') || 'CSV',
    samples: cleanSamples,
    carbs: cleanCarbs,
    boluses: cleanBoluses,
    baseline: Object.keys(baseline).length > 0 ? baseline : defaultSettings(),
    notes: [
      ...notes,
      `${cleanSamples.length.toLocaleString('en-US')} readings across roughly ${spanDays} days.`,
      `${cleanCarbs.length} carb entries, ${cleanBoluses.length} bolus records.`,
    ],
  };

  return { dataset, warnings };
}

export async function readFiles(files: File[]): Promise<ImportResult> {
  const payload: { name: string; text: string }[] = [];
  for (const file of files) {
    if (file.size > 40 * 1024 * 1024) {
      return { warnings: [], error: `${file.name} is larger than 40 MB.` };
    }
    payload.push({ name: file.name, text: await file.text() });
  }
  return parseImport(payload);
}
