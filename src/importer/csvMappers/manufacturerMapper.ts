import fs from 'node:fs';
import { parse } from 'csv-parse/sync';

/**
 * Expected shape (placeholder until real Kaggle files are provided — see docs/SPEC.md
 * "Assumptions"): a CSV with an id column and a name column. Column names below are the
 * one place to edit once the real file's headers are known.
 */
const COLUMNS = {
  id: 'id',
  name: 'manufacturer_name',
};

export type ManufacturerLookup = Map<string, string>;

export function loadManufacturerLookup(csvPath: string): ManufacturerLookup {
  const rows: Record<string, string>[] = parse(fs.readFileSync(csvPath, 'utf-8'), {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });

  const lookup: ManufacturerLookup = new Map();
  for (const row of rows) {
    const id = row[COLUMNS.id];
    const name = row[COLUMNS.name];
    if (id && name) lookup.set(id, name);
  }
  return lookup;
}
