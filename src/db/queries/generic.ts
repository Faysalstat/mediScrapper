import { eq } from 'drizzle-orm';
import { db } from '../client.js';
import { generic } from '../schema.js';

export async function findGenericBySourceId(sourceId: string) {
  const rows = await db.select().from(generic).where(eq(generic.sourceId, sourceId)).limit(1);
  return rows[0] ?? null;
}

export async function findGenericById(id: number) {
  const rows = await db.select().from(generic).where(eq(generic.id, id)).limit(1);
  return rows[0] ?? null;
}

export interface GenericFetchUpdate {
  drugClassId?: number | null;
  monographUrl?: string | null;
  lastSyncedAt: Date;
  nextRefreshDueAt: Date;
}

export async function applyGenericFetchResult(id: number, update: GenericFetchUpdate): Promise<void> {
  await db
    .update(generic)
    .set({
      ...(update.drugClassId ? { drugClassId: update.drugClassId } : {}),
      ...(update.monographUrl ? { monographUrl: update.monographUrl } : {}),
      lastSyncedAt: update.lastSyncedAt,
      nextRefreshDueAt: update.nextRefreshDueAt,
    })
    .where(eq(generic.id, id));
}
