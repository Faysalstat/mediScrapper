import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { brand } from '../db/schema.js';
import { normalizeName } from '../utils/normalize.js';
import { getPage } from '../scraper/browser.js';
import { rateLimiter } from '../scraper/rateLimiter.js';
import { checkAndHandleCaptcha } from '../scraper/captchaGate.js';
import { parseBrandDetail } from '../parser/brandDetailParser.js';
import { logger } from '../logging/logger.js';

interface FieldComparison {
  field: string;
  seedValue: string;
  liveValue: string;
  matched: boolean;
}

export interface SpotCheckRow {
  seedBrandId: number;
  seedName: string;
  matchedSourceId: string | null;
  matchAmbiguous: boolean;
  comparisons: FieldComparison[];
}

export interface SpotCheckReport {
  rows: SpotCheckRow[];
  sampled: number;
  matched: number;
  fieldAccuracy: number;
}

function eqLoose(a: string | null | undefined, b: string | null | undefined): boolean {
  const normA = (a ?? '').trim().toLowerCase();
  const normB = (b ?? '').trim().toLowerCase();
  return normA === normB && normA !== '';
}

/**
 * Samples kaggle_seed brands, matches each to an already-discovered medex_scrape brand by
 * normalized (name [+ manufacturer]) — a controlled, logged, human-reviewed match, not the
 * automated FR6 upsert path — fetches the live page (read-only, no upsert), and diffs
 * field-by-field. Used to decide when the scraper is trustworthy enough to become
 * system-of-record, per the bootstrap requirement.
 */
export async function runSpotCheck(sampleSize: number, crawlRunId: number): Promise<SpotCheckReport> {
  const seedRows = await db
    .select()
    .from(brand)
    .where(and(eq(brand.dataSource, 'kaggle_seed'), eq(brand.isActive, true)))
    .orderBy(sql`RAND()`)
    .limit(sampleSize);

  const page = await getPage();
  const rows: SpotCheckRow[] = [];

  for (const seed of seedRows) {
    const candidates = await db
      .select()
      .from(brand)
      .where(
        and(
          eq(brand.dataSource, 'medex_scrape'),
          sql`LOWER(TRIM(${brand.name})) = ${normalizeName(seed.name)}`,
        ),
      );

    let candidate = candidates[0] ?? null;
    const ambiguous = candidates.length > 1;
    if (ambiguous && seed.manufacturerId) {
      // Narrow by manufacturer if the plain name match is ambiguous.
      const narrowed = candidates.filter((c) => c.manufacturerId === seed.manufacturerId);
      if (narrowed.length === 1) candidate = narrowed[0]!;
    }

    if (!candidate?.sourceUrl) {
      rows.push({ seedBrandId: seed.id, seedName: seed.name, matchedSourceId: null, matchAmbiguous: ambiguous, comparisons: [] });
      continue;
    }

    await rateLimiter.throttle();
    const response = await page.goto(candidate.sourceUrl, { waitUntil: 'domcontentloaded' });
    await checkAndHandleCaptcha(page, crawlRunId, response?.status());

    const html = await page.content();
    const { record } = parseBrandDetail(html);

    const comparisons: FieldComparison[] = [
      { field: 'name', seedValue: seed.name, liveValue: record.name ?? '', matched: eqLoose(seed.name, record.name) },
      {
        field: 'strengthText',
        seedValue: seed.strengthText ?? '',
        liveValue: record.strengthText ?? '',
        matched: eqLoose(seed.strengthText, record.strengthText),
      },
      {
        field: 'dosageForm',
        seedValue: seed.dosageForm ?? '',
        liveValue: record.dosageForm ?? '',
        matched: eqLoose(seed.dosageForm, record.dosageForm),
      },
      {
        field: 'unitPrice',
        seedValue: String(seed.unitPrice ?? ''),
        liveValue: String(record.unitPrice ?? ''),
        matched: eqLoose(String(seed.unitPrice ?? ''), String(record.unitPrice ?? '')),
      },
    ];

    rows.push({
      seedBrandId: seed.id,
      seedName: seed.name,
      matchedSourceId: candidate.sourceId,
      matchAmbiguous: ambiguous && candidates.length > 1,
      comparisons,
    });

    logger.info({ seedBrandId: seed.id, sourceId: candidate.sourceId }, 'Spot-check compared brand');
  }

  const matched = rows.filter((r) => r.matchedSourceId).length;
  const allComparisons = rows.flatMap((r) => r.comparisons);
  const fieldAccuracy = allComparisons.length > 0 ? allComparisons.filter((c) => c.matched).length / allComparisons.length : 0;

  return { rows, sampled: seedRows.length, matched, fieldAccuracy };
}
