import { and, eq, isNull, lte, or, sql } from 'drizzle-orm';
import { db } from '../client.js';
import { brand, brandGenericComponent } from '../schema.js';
import { config } from '../../config/index.js';

export async function getBrandById(id: number) {
  const rows = await db.select().from(brand).where(eq(brand.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function getBrandBySourceId(sourceId: string) {
  const rows = await db.select().from(brand).where(eq(brand.sourceId, sourceId)).limit(1);
  return rows[0] ?? null;
}

export async function findBrandsByGenericId(genericId: number) {
  const rows = await db
    .select({ brandId: brandGenericComponent.brandId })
    .from(brandGenericComponent)
    .where(eq(brandGenericComponent.genericId, genericId));
  return rows.map((r) => r.brandId);
}

export async function findActiveScrapedBrandsByLetter(letter: string) {
  return db
    .select({ id: brand.id, sourceId: brand.sourceId, missingWalkCount: brand.missingWalkCount })
    .from(brand)
    .where(
      and(
        eq(brand.dataSource, 'medex_scrape'),
        eq(brand.isActive, true),
        sql`LOWER(LEFT(${brand.name}, 1)) = ${letter}`,
      ),
    );
}

/**
 * A brand not re-discovered in a listing walk. Note: `seenSourceIds` is only tracked
 * in-memory for the current process invocation of the walk — if a letter's walk is
 * resumed across multiple process runs (crash recovery), brands only seen on
 * already-completed pages from an earlier process invocation won't count as "seen" here.
 * Acceptable for v1: the 2-consecutive-miss threshold before deactivation absorbs a stray
 * false miss, and full-letter walks normally complete within one invocation.
 */
export async function registerListingMiss(brandId: number): Promise<void> {
  const [row] = await db.select().from(brand).where(eq(brand.id, brandId)).limit(1);
  if (!row) return;

  const newCount = row.missingWalkCount + 1;
  const shouldDeactivate = newCount >= config.BRAND_DEACTIVATE_AFTER_MISSING_WALKS;

  await db
    .update(brand)
    .set({
      missingWalkCount: newCount,
      missingFromListingAt: new Date(),
      ...(shouldDeactivate ? { isActive: false } : {}),
    })
    .where(eq(brand.id, brandId));
}

export async function registerFetchFailure(brandId: number): Promise<void> {
  const [row] = await db.select().from(brand).where(eq(brand.id, brandId)).limit(1);
  if (!row) return;

  const newCount = row.consecutiveFailures + 1;
  const shouldDeactivate = newCount >= config.BRAND_DEACTIVATE_AFTER_FAILURES;

  await db
    .update(brand)
    .set({
      consecutiveFailures: newCount,
      ...(shouldDeactivate ? { isActive: false } : {}),
    })
    .where(eq(brand.id, brandId));
}

export interface BrandDueForRefresh {
  id: number;
  sourceId: string;
  sourceUrl: string | null;
  refreshTier: 'standard' | 'popular';
}

export async function findBrandsDueForRefresh(
  limit: number,
  tier?: 'standard' | 'popular',
): Promise<BrandDueForRefresh[]> {
  const conditions = [
    eq(brand.isActive, true),
    sql`${brand.sourceId} IS NOT NULL`,
    or(isNull(brand.nextRefreshDueAt), lte(brand.nextRefreshDueAt, new Date())),
  ];
  if (tier) conditions.push(eq(brand.refreshTier, tier));

  const rows = await db
    .select({ id: brand.id, sourceId: brand.sourceId, sourceUrl: brand.sourceUrl, refreshTier: brand.refreshTier })
    .from(brand)
    .where(and(...conditions))
    .orderBy(sql`(${brand.refreshTier} = 'popular') DESC`, sql`${brand.nextRefreshDueAt} IS NULL DESC`, brand.nextRefreshDueAt)
    .limit(limit);

  return rows.filter((r): r is BrandDueForRefresh => r.sourceId != null);
}
