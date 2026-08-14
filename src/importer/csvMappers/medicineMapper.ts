import fs from 'node:fs';
import { parse } from 'csv-parse';
import type { ManufacturerLookup } from './manufacturerMapper.js';
import type { GenericLookup } from './genericMapper.js';
import type { NormalizedBrandRecord } from '../../upsert/types.js';

/**
 * Expected shape (placeholder — see docs/SPEC.md "Assumptions", revisit once real Kaggle
 * files are provided): one row per brand, with foreign keys into generic.csv and
 * manufacturer.csv. Kaggle brand datasets typically link one brand to one generic per
 * row — unlike MedEx's occasional compound-generic modeling, so components here are
 * always a single-element array.
 */
const COLUMNS = {
  brandName: 'brand_name',
  genericId: 'generic_id',
  manufacturerId: 'manufacturer_id',
  strength: 'strength',
  dosageForm: 'dosage_form',
  packSize: 'pack_size',
  price: 'price',
};

export async function* streamMedicineRows(
  csvPath: string,
  manufacturers: ManufacturerLookup,
  generics: GenericLookup,
): AsyncGenerator<NormalizedBrandRecord> {
  const parser = fs.createReadStream(csvPath).pipe(parse({ columns: true, skip_empty_lines: true, trim: true }));

  for await (const row of parser as AsyncIterable<Record<string, string>>) {
    const name = row[COLUMNS.brandName];
    if (!name) continue;

    const genericId = row[COLUMNS.genericId];
    const genericEntry = genericId ? generics.get(genericId) : undefined;
    const manufacturerId = row[COLUMNS.manufacturerId];
    const manufacturerName = manufacturerId ? manufacturers.get(manufacturerId) : undefined;

    const priceRaw = row[COLUMNS.price];
    const price = priceRaw ? Number(priceRaw.replace(/[^\d.]/g, '')) : undefined;

    yield {
      name,
      strengthText: row[COLUMNS.strength] || null,
      dosageForm: row[COLUMNS.dosageForm] || null,
      packSize: row[COLUMNS.packSize] || null,
      manufacturerName: manufacturerName ?? null,
      unitPrice: Number.isFinite(price) ? price : null,
      mrpPrice: null,
      otcFlag: null,
      sourceUrl: null,
      components: genericEntry
        ? [
            {
              genericName: genericEntry.name,
              genericDrugClassName: genericEntry.drugClassName ?? null,
              strength: row[COLUMNS.strength] || null,
              sortOrder: 0,
            },
          ]
        : [],
    };
  }
}
