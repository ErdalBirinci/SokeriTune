import { describe, expect, test } from 'bun:test';
import { parseImport, parseTime } from '../src/lib/importers';

const base = Date.parse('2026-11-01T07:00:00Z');
const at = (minutes: number) => new Date(base + minutes * 60_000);

function nightscoutJson(): string {
  return JSON.stringify({
    entries: Array.from({ length: 30 }, (_, i) => ({
      sgv: 110 + (i % 10) * 6,
      date: at(i * 5).getTime(),
      type: 'sgv',
    })),
    treatments: [
      { eventType: 'Meal Bolus', created_at: at(20).toISOString(), carbs: 45, insulin: 4.5 },
      { eventType: 'Correction Bolus', created_at: at(80).toISOString(), insulin: 1.2 },
    ],
    profile: [
      {
        defaultProfile: 'Main',
        store: {
          Main: {
            basal: [
              { time: '00:00', value: 0.8 },
              { time: '06:00', value: 1.0 },
              { time: '22:00', value: 0.85 },
            ],
            sens: [{ time: '00:00', value: 45 }],
            carbratio: [{ time: '00:00', value: 10 }],
          },
        },
      },
    ],
  });
}

function dexcomCsv(): string {
  const rows = [
    'Index,Timestamp (YYYY-MM-DDThh:mm:ss),Event Type,Event Subtype,Glucose Value (mg/dL),Insulin Value (u),Carb Value (grams)',
  ];
  for (let i = 0; i < 30; i++) {
    const stamp = at(i * 5).toISOString().slice(0, 19);
    rows.push(`${i + 1},${stamp},EGV,,${112 + (i % 8) * 7},,`);
    if (i === 4) {
      rows.push(`${i + 1},${stamp},Insulin,Fast-Acting,,5.5,`);
      rows.push(`${i + 1},${stamp},Carbs,,,,60`);
    }
  }
  return rows.join('\n');
}

function libreCsv(): string {
  const rows = [
    'Glucose Data,Generated on,11/5/2026',
    'Device,Serial Number,Device Timestamp,Record Type,Historic Glucose mg/dL,Scan Glucose mg/dL',
  ];
  for (let i = 0; i < 30; i++) {
    const stamp = at(i * 5).toISOString().slice(0, 19).replace('T', ' ');
    rows.push(`FreeStyle Libre,ABC,${stamp},0,${98 + (i % 9) * 5},`);
  }
  return rows.join('\n');
}

function genericMmolCsv(): string {
  return [
    'timestamp,glucose_mmol',
    ...Array.from(
      { length: 30 },
      (_, i) => `${at(i * 5).toISOString()},${(5.4 + i * 0.06).toFixed(2)}`,
    ),
  ].join('\n');
}

describe('import parsers', () => {
  test('Nightscout JSON keeps glucose, treatments and profile settings', () => {
    const result = parseImport([{ name: 'nightscout.json', text: nightscoutJson() }]);
    expect(result.error).toBeUndefined();
    expect(result.warnings).toEqual([]);

    const dataset = result.dataset!;
    expect(dataset.samples.length).toBe(30);
    expect(dataset.samples[0].g).toBe(110);
    expect(dataset.carbs.length).toBe(1);
    expect(dataset.carbs[0].grams).toBe(45);
    expect(dataset.boluses.length).toBe(2);
    expect(dataset.baseline?.isf).toBe(45);
    expect(dataset.baseline?.icr).toBe(10);
    expect(dataset.baseline?.basal?.[0]).toBe(0.8);
    expect(dataset.baseline?.basal?.[6]).toBe(1);
    expect(dataset.baseline?.basal?.[22]).toBe(0.85);
    expect(dataset.baseline?.basal?.length).toBe(24);
  });

  test('Dexcom Clarity CSV reads EGV rows plus insulin and carb events', () => {
    const result = parseImport([{ name: 'dexcom.csv', text: dexcomCsv() }]);
    expect(result.error).toBeUndefined();

    const dataset = result.dataset!;
    expect(dataset.samples.length).toBe(30);
    expect(dataset.boluses.length).toBe(1);
    expect(dataset.boluses[0].units).toBe(5.5);
    expect(dataset.carbs.length).toBe(1);
    expect(dataset.carbs[0].grams).toBe(60);
    expect(dataset.baseline?.isf).toBe(48);
  });

  test('LibreView CSV tolerates the metadata line before the header', () => {
    const result = parseImport([{ name: 'libre.csv', text: libreCsv() }]);
    expect(result.error).toBeUndefined();

    const dataset = result.dataset!;
    expect(dataset.samples.length).toBe(30);
    expect(dataset.samples[0].g).toBe(98);
    expect(dataset.carbs.length).toBe(0);
    expect(dataset.boluses.length).toBe(0);
  });

  test('generic mmol/L CSV is detected and converted to mg/dL', () => {
    const result = parseImport([{ name: 'generic.csv', text: genericMmolCsv() }]);
    expect(result.error).toBeUndefined();
    const dataset = result.dataset!;
    expect(dataset.notes?.some((note) => /mmol/i.test(note))).toBe(true);
    expect(dataset.samples.length).toBe(30);
    expect(dataset.samples[0].g).toBeCloseTo(5.4 * 18.0182, 1);
  });

  test('input without glucose returns an actionable error', () => {
    const result = parseImport([{ name: 'notes.csv', text: 'hello,world\n1,2' }]);
    expect(result.dataset).toBeUndefined();
    expect(result.error).toContain('No glucose readings');
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  test('timestamps accept epoch seconds, epoch milliseconds and ISO strings', () => {
    expect(parseTime('1793509200')).toBe(1_793_509_200_000);
    expect(parseTime('1793509200000')).toBe(1_793_509_200_000);
    expect(parseTime('2026-11-01T07:00:00Z')).toBe(base);
  });
});
