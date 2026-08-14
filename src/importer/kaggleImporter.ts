import path from 'node:path';
import { loadManufacturerLookup } from './csvMappers/manufacturerMapper.js';
import { loadGenericLookup } from './csvMappers/genericMapper.js';
import { streamMedicineRows } from './csvMappers/medicineMapper.js';
import { upsertBrand } from '../upsert/upsertBrand.js';
import { logger } from '../logging/logger.js';

/**
 * Expected filenames within csvDir (placeholder — see docs/SPEC.md "Assumptions", revisit
 * once real Kaggle files are handed over): manufacturer.csv, drug_class.csv, generic.csv,
 * medicine.csv. This is the one place to edit if the real filenames differ.
 */
const FILE_NAMES = {
  manufacturer: 'manufacturer.csv',
  drugClass: 'drug_class.csv',
  generic: 'generic.csv',
  medicine: 'medicine.csv',
};

export interface ImportSeedOptions {
  csvDir: string;
  dryRun?: boolean;
  limit?: number;
}

export interface ImportSeedResult {
  processed: number;
  written: number;
  skippedNoGeneric: number;
}

/**
 * Streams the Kaggle seed CSVs into the same upsertBrand() write path the live scraper
 * uses (dataSource: 'kaggle_seed') — one write path, two producers. Rows have no MedEx
 * source_id, so they insert as new is_provisional rows every run rather than upserting
 * idempotently; re-running an import is therefore only safe with an empty/fresh table, or
 * accepting duplicate provisional rows until reconciliation (Phase 9) cleans them up.
 */
export async function importKaggleSeed(options: ImportSeedOptions): Promise<ImportSeedResult> {
  const manufacturers = loadManufacturerLookup(path.join(options.csvDir, FILE_NAMES.manufacturer));
  const generics = loadGenericLookup(
    path.join(options.csvDir, FILE_NAMES.generic),
    path.join(options.csvDir, FILE_NAMES.drugClass),
  );

  logger.info(
    { manufacturers: manufacturers.size, generics: generics.size },
    'Loaded Kaggle lookup tables',
  );

  let processed = 0;
  let written = 0;
  let skippedNoGeneric = 0;

  for await (const record of streamMedicineRows(path.join(options.csvDir, FILE_NAMES.medicine), manufacturers, generics)) {
    if (options.limit && processed >= options.limit) break;
    processed += 1;

    if (record.components.length === 0) {
      skippedNoGeneric += 1;
    }

    if (!options.dryRun) {
      await upsertBrand(record, { dataSource: 'kaggle_seed', isProvisional: true });
      written += 1;
    }

    if (processed % 1000 === 0) {
      logger.info({ processed }, 'Kaggle import progress');
    }
  }

  return { processed, written, skippedNoGeneric };
}
