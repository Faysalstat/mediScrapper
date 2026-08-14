import fs from 'node:fs';
import { parse } from 'csv-parse/sync';

/** Expected shape (placeholder — see docs/SPEC.md "Assumptions"): id + drug class name columns. */
const COLUMNS = {
  id: 'id',
  name: 'drug_class_name',
};

export type DrugClassLookup = Map<string, string>;

export function loadDrugClassLookup(csvPath: string): DrugClassLookup {
  const rows: Record<string, string>[] = parse(fs.readFileSync(csvPath, 'utf-8'), {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });

  const lookup: DrugClassLookup = new Map();
  for (const row of rows) {
    const id = row[COLUMNS.id];
    const name = row[COLUMNS.name];
    if (id && name) lookup.set(id, name);
  }
  return lookup;
}
