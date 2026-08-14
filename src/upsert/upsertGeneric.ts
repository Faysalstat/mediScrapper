import { eq } from 'drizzle-orm';
import { generic, drugClass } from '../db/schema.js';
import { normalizeName } from '../utils/normalize.js';
import type { DbOrTx } from '../db/types.js';
import type { DataSource } from './types.js';

export async function upsertDrugClass(tx: DbOrTx, name: string): Promise<number> {
  const nameNorm = normalizeName(name);
  const existing = await tx.select().from(drugClass).where(eq(drugClass.nameNorm, nameNorm)).limit(1);
  if (existing[0]) return existing[0].id;
  const [result] = await tx.insert(drugClass).values({ name: name.trim() });
  return result.insertId;
}

export interface UpsertGenericInput {
  name: string;
  sourceId?: string | null;
  sourceUrl?: string | null;
  drugClassName?: string | null;
  monographUrl?: string | null;
  dataSource: DataSource;
}

/**
 * Find-or-create by normalized name (ordinary case/whitespace normalization — not the
 * fuzzy brand matching FR6 forbids, which only applies to brand identity).
 * When a medex_scrape call supplies drugClassName/monographUrl, they overwrite any
 * existing null/stale values on the row.
 */
export async function upsertGeneric(tx: DbOrTx, input: UpsertGenericInput): Promise<number> {
  const nameNorm = normalizeName(input.name);
  const drugClassId = input.drugClassName ? await upsertDrugClass(tx, input.drugClassName) : null;

  const existing = await tx.select().from(generic).where(eq(generic.nameNorm, nameNorm)).limit(1);

  if (existing[0]) {
    const updates: Partial<typeof generic.$inferInsert> = {};
    if (input.sourceId) updates.sourceId = input.sourceId;
    if (input.sourceUrl) updates.sourceUrl = input.sourceUrl;
    if (drugClassId) updates.drugClassId = drugClassId;
    if (input.monographUrl) updates.monographUrl = input.monographUrl;
    if (Object.keys(updates).length > 0) {
      await tx.update(generic).set(updates).where(eq(generic.id, existing[0].id));
    }
    return existing[0].id;
  }

  const [result] = await tx.insert(generic).values({
    name: input.name.trim(),
    sourceId: input.sourceId ?? null,
    sourceUrl: input.sourceUrl ?? null,
    drugClassId,
    monographUrl: input.monographUrl ?? null,
    dataSource: input.dataSource,
  });
  return result.insertId;
}
