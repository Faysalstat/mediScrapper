import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { brand } from '../db/schema.js';
import { normalizeName } from '../utils/normalize.js';
import { logger } from '../logging/logger.js';

export interface ReconcileResult {
  scanned: number;
  superseded: number;
  leftUnmatched: number;
}

/**
 * One-time bootstrap pass, run after the scraper is validated (spot-check) and has
 * completed a full crawl: matches remaining kaggle_seed brands to their medex_scrape
 * counterparts by an EXACT normalized (name, manufacturer, strength) triple — never a
 * fuzzy match. Zero or multiple candidates are left untouched (still is_provisional) for
 * manual review via `medex-cli status --unmatched-seed`, never auto-resolved.
 */
export async function reconcileSeedBrands(): Promise<ReconcileResult> {
  const seedRows = await db
    .select()
    .from(brand)
    .where(and(eq(brand.dataSource, 'kaggle_seed'), eq(brand.isProvisional, true), eq(brand.isActive, true)));

  let superseded = 0;
  let leftUnmatched = 0;

  for (const seed of seedRows) {
    const conditions = [eq(brand.dataSource, 'medex_scrape'), sql`LOWER(TRIM(${brand.name})) = ${normalizeName(seed.name)}`];

    if (seed.strengthText) {
      conditions.push(sql`LOWER(TRIM(${brand.strengthText})) = ${normalizeName(seed.strengthText)}`);
    } else {
      conditions.push(sql`${brand.strengthText} IS NULL`);
    }

    if (seed.manufacturerId) {
      conditions.push(eq(brand.manufacturerId, seed.manufacturerId));
    }

    const candidates = await db
      .select({ id: brand.id })
      .from(brand)
      .where(and(...conditions));

    if (candidates.length === 1) {
      await db
        .update(brand)
        .set({ isActive: false, supersededByBrandId: candidates[0]!.id })
        .where(eq(brand.id, seed.id));
      superseded += 1;
      logger.info({ seedId: seed.id, matchedId: candidates[0]!.id }, 'Reconciled seed brand to scraped counterpart');
    } else {
      leftUnmatched += 1;
    }
  }

  return { scanned: seedRows.length, superseded, leftUnmatched };
}
