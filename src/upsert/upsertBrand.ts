import { eq, sql } from 'drizzle-orm';
import { brand, brandGenericComponent } from '../db/schema.js';
import { upsertManufacturer } from './upsertManufacturer.js';
import { upsertGeneric } from './upsertGeneric.js';
import { db } from '../db/client.js';
import { logger } from '../logging/logger.js';
import type { NormalizedBrandRecord, UpsertBrandOptions } from './types.js';

export interface RefreshMeta {
  lastSyncedAt?: Date;
  nextRefreshDueAt?: Date;
  consecutiveFailures?: number;
}

/**
 * The single write path for brand/manufacturer/generic-component data (FR6). Keyed
 * strictly on brand.source_id via ON DUPLICATE KEY UPDATE — never fuzzy name matching.
 *
 * Detail fields (strength, dosage form, pack size, manufacturer, prices, OTC flag) use
 * COALESCE(new, existing) on conflict so a listing-walker stub call (which only knows
 * sourceId/name/sourceUrl) never wipes out previously scraped detail data. name/sourceUrl
 * are always overwritten since every caller reliably supplies current values for them.
 */
export interface UpsertBrandResult {
  brandId: number;
  wasCreated: boolean;
}

export async function upsertBrand(
  record: NormalizedBrandRecord,
  options: UpsertBrandOptions,
  refreshMeta?: RefreshMeta,
): Promise<UpsertBrandResult> {
  return db.transaction(async (tx) => {
    const manufacturerId = record.manufacturerName
      ? await upsertManufacturer(tx, record.manufacturerName)
      : null;

    const insertValues = {
      name: record.name.trim(),
      strengthText: record.strengthText ?? null,
      dosageForm: record.dosageForm ?? null,
      packSize: record.packSize ?? null,
      manufacturerId,
      manufacturerName: record.manufacturerName?.trim() || null,
      mrpPrice: record.mrpPrice != null ? String(record.mrpPrice) : null,
      unitPrice: record.unitPrice != null ? String(record.unitPrice) : null,
      otcFlag: record.otcFlag ?? null,
      sourceUrl: record.sourceUrl ?? null,
      dataSource: options.dataSource,
      isActive: true as const,
      missingFromListingAt: null,
      missingWalkCount: 0,
      ...(refreshMeta?.lastSyncedAt ? { lastSyncedAt: refreshMeta.lastSyncedAt } : {}),
      ...(refreshMeta?.nextRefreshDueAt ? { nextRefreshDueAt: refreshMeta.nextRefreshDueAt } : {}),
      ...(refreshMeta?.consecutiveFailures != null
        ? { consecutiveFailures: refreshMeta.consecutiveFailures }
        : {}),
    };

    let brandId: number;
    let wasCreated = false;

    if (record.sourceId) {
      const existingBefore = await tx
        .select({ id: brand.id })
        .from(brand)
        .where(eq(brand.sourceId, record.sourceId))
        .limit(1);
      wasCreated = existingBefore.length === 0;

      const updateSet: Record<string, unknown> = {
        name: insertValues.name,
        sourceUrl: insertValues.sourceUrl,
        dataSource: insertValues.dataSource,
        isActive: true,
        missingFromListingAt: null,
        missingWalkCount: 0,
        manufacturerId: sql`COALESCE(VALUES(manufacturer_id), manufacturer_id)`,
        manufacturerName: sql`COALESCE(VALUES(manufacturer_name), manufacturer_name)`,
        strengthText: sql`COALESCE(VALUES(strength_text), strength_text)`,
        dosageForm: sql`COALESCE(VALUES(dosage_form), dosage_form)`,
        packSize: sql`COALESCE(VALUES(pack_size), pack_size)`,
        mrpPrice: sql`COALESCE(VALUES(mrp_price), mrp_price)`,
        unitPrice: sql`COALESCE(VALUES(unit_price), unit_price)`,
        otcFlag: sql`COALESCE(VALUES(otc_flag), otc_flag)`,
      };
      if (refreshMeta?.lastSyncedAt) updateSet.lastSyncedAt = insertValues.lastSyncedAt;
      if (refreshMeta?.nextRefreshDueAt) updateSet.nextRefreshDueAt = insertValues.nextRefreshDueAt;
      if (refreshMeta?.consecutiveFailures != null) {
        updateSet.consecutiveFailures = insertValues.consecutiveFailures;
      }

      await tx
        .insert(brand)
        .values({ sourceId: record.sourceId, ...insertValues })
        .onDuplicateKeyUpdate({ set: updateSet });

      const [row] = await tx
        .select({ id: brand.id })
        .from(brand)
        .where(eq(brand.sourceId, record.sourceId))
        .limit(1);
      if (!row) {
        throw new Error(`upsertBrand: row disappeared immediately after insert for sourceId=${record.sourceId}`);
      }
      brandId = row.id;
    } else {
      const [result] = await tx.insert(brand).values({
        ...insertValues,
        isProvisional: options.isProvisional ?? true,
      });
      brandId = result.insertId;
      wasCreated = true;
    }

    if (record.components.length > 0) {
      const genericIds: number[] = [];
      for (const component of record.components) {
        const genericId = await upsertGeneric(tx, {
          name: component.genericName,
          sourceId: component.genericSourceId ?? null,
          sourceUrl: component.genericSourceUrl ?? null,
          drugClassName: component.genericDrugClassName ?? null,
          dataSource: options.dataSource,
        });
        genericIds.push(genericId);
      }

      await tx.delete(brandGenericComponent).where(eq(brandGenericComponent.brandId, brandId));

      await tx.insert(brandGenericComponent).values(
        record.components.map((c, i) => ({
          brandId,
          genericId: genericIds[i]!,
          strength: c.strength ?? null,
          sortOrder: c.sortOrder,
        })),
      );
    }

    logger.debug({ brandId, sourceId: record.sourceId, wasCreated, dataSource: options.dataSource }, 'Brand upserted');
    return { brandId, wasCreated };
  });
}
