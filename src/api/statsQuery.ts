import { desc, isNotNull, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { brand, manufacturer, generic, drugClass, parseFailure, crawlRun } from '../db/schema.js';

export interface DuplicateGroup {
  name: string;
  manufacturer: string | null;
  strengthText: string | null;
  dosageForm: string | null;
  count: number;
}

export interface DashboardStats {
  totalBrands: number;
  activeBrands: number;
  inactiveBrands: number;
  brandsWithDetail: number;
  brandsStubOnly: number;
  totalManufacturers: number;
  totalGenerics: number;
  totalDrugClasses: number;
  parseFailures: number;
  duplicateSourceIdGroups: number; // sanity check on the unique constraint — should always be 0
  duplicateContentGroups: DuplicateGroup[]; // same name+manufacturer+strength+form under different source_ids
  recentRuns: {
    id: number;
    runType: string;
    status: string;
    pagesFetched: number;
    brandsDiscovered: number;
    brandsCreated: number;
    brandsUpdated: number;
    brandsFailed: number;
    startedAt: string;
    finishedAt: string | null;
  }[];
}

async function count(query: Promise<{ c: number }[]>): Promise<number> {
  const rows = await query;
  return Number(rows[0]?.c ?? 0);
}

export async function getDashboardStats(): Promise<DashboardStats> {
  const [
    totalBrands,
    activeBrands,
    brandsWithDetail,
    totalManufacturers,
    totalGenerics,
    totalDrugClasses,
    parseFailures,
    dupSourceIdResult,
    duplicateContentGroups,
    recentRunsRaw,
  ] = await Promise.all([
    count(db.select({ c: sql<number>`count(*)` }).from(brand)),
    count(db.select({ c: sql<number>`count(*)` }).from(brand).where(sql`${brand.isActive} = true`)),
    count(db.select({ c: sql<number>`count(*)` }).from(brand).where(isNotNull(brand.lastSyncedAt))),
    count(db.select({ c: sql<number>`count(*)` }).from(manufacturer)),
    count(db.select({ c: sql<number>`count(*)` }).from(generic)),
    count(db.select({ c: sql<number>`count(*)` }).from(drugClass)),
    count(db.select({ c: sql<number>`count(*)` }).from(parseFailure)),
    db.execute<{ c: number }>(
      sql`SELECT COUNT(*) as c FROM (SELECT source_id FROM brand WHERE source_id IS NOT NULL GROUP BY source_id HAVING COUNT(*) > 1) dup`,
    ),
    // Only compares brands that have actually been detail-fetched — comparing stub rows
    // (strength/form still null pre-fetch) would flag every same-named-but-different
    // product as a false "duplicate" just because their unfetched fields all read null.
    db
      .select({
        name: brand.name,
        manufacturer: manufacturer.name,
        strengthText: brand.strengthText,
        dosageForm: brand.dosageForm,
        count: sql<number>`count(*)`,
      })
      .from(brand)
      .leftJoin(manufacturer, sql`${brand.manufacturerId} = ${manufacturer.id}`)
      .where(sql`${brand.isActive} = true AND ${brand.lastSyncedAt} IS NOT NULL`)
      .groupBy(brand.name, manufacturer.name, brand.strengthText, brand.dosageForm)
      .having(sql`count(*) > 1`)
      .limit(50),
    db.select().from(crawlRun).orderBy(desc(crawlRun.id)).limit(10),
  ]);

  const dupSourceIdRows = dupSourceIdResult[0] as unknown as { c: number }[];
  const duplicateSourceIdGroups = Number(dupSourceIdRows?.[0]?.c ?? 0);

  return {
    totalBrands,
    activeBrands,
    inactiveBrands: totalBrands - activeBrands,
    brandsWithDetail,
    brandsStubOnly: totalBrands - brandsWithDetail,
    totalManufacturers,
    totalGenerics,
    totalDrugClasses,
    parseFailures,
    duplicateSourceIdGroups,
    duplicateContentGroups: duplicateContentGroups.map((d) => ({ ...d, count: Number(d.count) })),
    recentRuns: recentRunsRaw.map((r) => ({
      id: r.id,
      runType: r.runType,
      status: r.status,
      pagesFetched: r.pagesFetched,
      brandsDiscovered: r.brandsDiscovered,
      brandsCreated: r.brandsCreated,
      brandsUpdated: r.brandsUpdated,
      brandsFailed: r.brandsFailed,
      startedAt: r.startedAt.toISOString(),
      finishedAt: r.finishedAt ? r.finishedAt.toISOString() : null,
    })),
  };
}
