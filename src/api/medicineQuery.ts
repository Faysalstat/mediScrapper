import { and, eq, inArray, like } from 'drizzle-orm';
import { db } from '../db/client.js';
import { brand, manufacturer, generic, drugClass, brandGenericComponent } from '../db/schema.js';

export interface MedicineSearchParams {
  name?: string;
  generic?: string;
  group?: string; // drug class
  manufacturer?: string;
  limit?: number;
}

export interface MedicineResult {
  id: number;
  name: string;
  strength: string | null;
  dosageForm: string | null;
  packSize: string | null;
  manufacturer: string | null;
  unitPrice: number | null;
  mrpPrice: number | null;
  otcFlag: boolean | null;
  sourceUrl: string | null;
  generics: { name: string; strength: string | null; drugClass: string | null }[];
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

/**
 * Single read endpoint's query logic: filters brands by name/manufacturer directly, and by
 * generic/drug-class ("group") via a subquery over the brand<->generic junction, then
 * attaches each result's generic components in a second query. Read-only against the
 * canonical DB — never touches MedEx (NFR7).
 */
export async function searchMedicines(params: MedicineSearchParams): Promise<MedicineResult[]> {
  const limit = Math.min(Math.max(params.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);

  const conditions = [eq(brand.isActive, true)];
  if (params.name) conditions.push(like(brand.name, `%${params.name}%`));
  if (params.manufacturer) conditions.push(like(manufacturer.name, `%${params.manufacturer}%`));

  if (params.generic || params.group) {
    const matchConditions = [];
    if (params.generic) matchConditions.push(like(generic.name, `%${params.generic}%`));
    if (params.group) matchConditions.push(like(drugClass.name, `%${params.group}%`));

    const matches = await db
      .selectDistinct({ brandId: brandGenericComponent.brandId })
      .from(brandGenericComponent)
      .innerJoin(generic, eq(brandGenericComponent.genericId, generic.id))
      .leftJoin(drugClass, eq(generic.drugClassId, drugClass.id))
      .where(and(...matchConditions));

    const matchedIds = matches.map((m) => m.brandId);
    if (matchedIds.length === 0) return [];
    conditions.push(inArray(brand.id, matchedIds));
  }

  const brandRows = await db
    .select({
      id: brand.id,
      name: brand.name,
      strength: brand.strengthText,
      dosageForm: brand.dosageForm,
      packSize: brand.packSize,
      manufacturer: manufacturer.name,
      unitPrice: brand.unitPrice,
      mrpPrice: brand.mrpPrice,
      otcFlag: brand.otcFlag,
      sourceUrl: brand.sourceUrl,
    })
    .from(brand)
    .leftJoin(manufacturer, eq(brand.manufacturerId, manufacturer.id))
    .where(and(...conditions))
    .orderBy(brand.name)
    .limit(limit);

  if (brandRows.length === 0) return [];

  const ids = brandRows.map((b) => b.id);
  const componentRows = await db
    .select({
      brandId: brandGenericComponent.brandId,
      genericName: generic.name,
      strength: brandGenericComponent.strength,
      drugClass: drugClass.name,
    })
    .from(brandGenericComponent)
    .innerJoin(generic, eq(brandGenericComponent.genericId, generic.id))
    .leftJoin(drugClass, eq(generic.drugClassId, drugClass.id))
    .where(inArray(brandGenericComponent.brandId, ids));

  const componentsByBrand = new Map<number, MedicineResult['generics']>();
  for (const c of componentRows) {
    const list = componentsByBrand.get(c.brandId) ?? [];
    list.push({ name: c.genericName, strength: c.strength, drugClass: c.drugClass });
    componentsByBrand.set(c.brandId, list);
  }

  return brandRows.map((b) => ({
    id: b.id,
    name: b.name,
    strength: b.strength,
    dosageForm: b.dosageForm,
    packSize: b.packSize,
    manufacturer: b.manufacturer,
    unitPrice: b.unitPrice != null ? Number(b.unitPrice) : null,
    mrpPrice: b.mrpPrice != null ? Number(b.mrpPrice) : null,
    otcFlag: b.otcFlag,
    sourceUrl: b.sourceUrl,
    generics: componentsByBrand.get(b.id) ?? [],
  }));
}
