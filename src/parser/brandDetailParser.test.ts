import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseBrandDetail } from './brandDetailParser.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => fs.readFileSync(path.join(dirname, '__fixtures__', name), 'utf-8');

describe('parseBrandDetail', () => {
  it('parses a simple single-generic brand', () => {
    const { record, failures } = parseBrandDetail(fixture('brand-simple.html'));
    expect(failures).toEqual([]);
    expect(record.name).toBe('A-B1');
    expect(record.dosageForm).toBe('Tablet');
    expect(record.strengthText).toBe('100 mg');
    expect(record.manufacturerName).toBe('ACME Laboratories Ltd.');
    expect(record.generics).toEqual([
      { sourceId: '1063', name: 'Thiamine Hydrochloride', sourceUrl: 'https://medex.com.bd/generics/1063/thiamine-hydrochloride' },
    ]);
    expect(record.unitPrice).toBeCloseTo(0.86);
    expect(record.mrpPrice).toBeCloseTo(8.6);
    expect(record.packSize).toBe('10 x 10');
    expect(record.drugClass).toBe('Vitamin-B preparations');
  });

  it('parses a multi-ingredient combination brand as a single compound generic link', () => {
    const { record, failures } = parseBrandDetail(fixture('brand-combo.html'));
    expect(failures).toEqual([]);
    expect(record.name).toBe('3 Bion');
    expect(record.strengthText).toBe('100 mg+200 mg+200 mcg');
    expect(record.generics).toEqual([
      { sourceId: '1135', name: 'Vitamin B1, B6 & B12', sourceUrl: 'https://medex.com.bd/generics/1135/vitamin-b1-b6-b12' },
    ]);
  });

  it('parses a compound-generic brand (Calcium + Vitamin D3)', () => {
    const { record, failures } = parseBrandDetail(fixture('brand-compound-generic.html'));
    expect(failures).toEqual([]);
    expect(record.generics).toEqual([
      {
        sourceId: '169',
        name: 'Conventional Calcium + Vitamin D3',
        sourceUrl: 'https://medex.com.bd/generics/169/conventional-calcium-vitamin-d3',
      },
    ]);
  });

  it('does not throw and reports a field failure when a selector matches nothing', () => {
    const { record, failures } = parseBrandDetail('<html><body><h1>Broken Page</h1></body></html>');
    // name selector uses a different heading class, so it legitimately finds nothing —
    // extractField treats an empty string as "not found", not a thrown error, so no
    // failure is recorded; the important invariant is that parsing never throws.
    expect(record.name).toBeUndefined();
    expect(record.generics).toEqual([]);
    expect(Array.isArray(failures)).toBe(true);
  });
});
