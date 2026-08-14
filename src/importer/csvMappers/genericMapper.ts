import fs from 'node:fs';
import { parse } from 'csv-parse/sync';
import { loadDrugClassLookup } from './drugClassMapper.js';

/**
 * Expected shape (placeholder — see docs/SPEC.md "Assumptions"): id, generic name, and an
 * optional drug_class_id foreign key into drug_class.csv.
 */
const COLUMNS = {
  id: 'id',
  name: 'generic_name',
  drugClassId: 'drug_class_id',
};

export interface GenericLookupEntry {
  name: string;
  drugClassName?: string;
}

export type GenericLookup = Map<string, GenericLookupEntry>;

export function loadGenericLookup(genericCsvPath: string, drugClassCsvPath?: string): GenericLookup {
  const drugClasses = drugClassCsvPath ? loadDrugClassLookup(drugClassCsvPath) : new Map<string, string>();

  const rows: Record<string, string>[] = parse(fs.readFileSync(genericCsvPath, 'utf-8'), {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });

  const lookup: GenericLookup = new Map();
  for (const row of rows) {
    const id = row[COLUMNS.id];
    const name = row[COLUMNS.name];
    if (!id || !name) continue;
    const drugClassId = row[COLUMNS.drugClassId];
    lookup.set(id, { name, drugClassName: drugClassId ? drugClasses.get(drugClassId) : undefined });
  }
  return lookup;
}
