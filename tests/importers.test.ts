import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'bun:test';
import { parseImport, parseTime } from '../src/lib/importers';

const fixture = (name: string): string =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

const base = Date.parse('2026-11-01T07:00:00Z');

describe('import parsers', () => {
  test('Nightscout JSON keeps glucose, treatments and profile settings', () => {
    const result = parseImport([
      { name: 'nightscout.json', text: fixture('nightscout.json') },
    ]);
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
    const result = parseImport([{ name: 'dexcom.csv', text: fixture('dexcom.csv') }]);
    expect(result.error).toBeUndefined();

    const dataset = result.dataset!;
    expect(dataset.samples.length).toBe(30);
    expect(dataset.samples[0].g).toBe(112);
    expect(dataset.boluses.length).toBe(1);
    expect(dataset.boluses[0].units).toBe(5.5);
    expect(dataset.carbs.length).toBe(1);
    expect(dataset.carbs[0].grams).toBe(60);
    expect(dataset.baseline?.isf).toBe(48);
  });

  test('LibreView CSV tolerates the metadata line before the header', () => {
    const result = parseImport([{ name: 'libreview.csv', text: fixture('libreview.csv') }]);
    expect(result.error).toBeUndefined();

    const dataset = result.dataset!;
    expect(dataset.samples.length).toBe(30);
    expect(dataset.samples[0].g).toBe(98);
    expect(dataset.carbs.length).toBe(0);
    expect(dataset.boluses.length).toBe(0);
  });

  test('generic mmol/L CSV is detected and converted to mg/dL', () => {
    const text = [
      'timestamp,glucose_mmol',
      ...Array.from(
        { length: 30 },
        (_, i) =>
          `${new Date(base + i * 5 * 60_000).toISOString()},${(5.4 + i * 0.06).toFixed(2)}`,
      ),
    ].join('\n');

    const result = parseImport([{ name: 'generic.csv', text }]);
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
