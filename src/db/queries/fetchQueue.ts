import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../client.js';
import { brandFetchQueue, genericFetchQueue } from '../schema.js';

type QueueStatus = 'pending' | 'in_progress' | 'success' | 'failed' | 'skipped';

async function hasExistingRows(table: typeof brandFetchQueue | typeof genericFetchQueue, crawlRunId: number) {
  const rows = await db
    .select({ id: table.id })
    .from(table)
    .where(eq(table.crawlRunId, crawlRunId))
    .limit(1);
  return rows.length > 0;
}

export const brandQueue = {
  hasRows: (crawlRunId: number) => hasExistingRows(brandFetchQueue, crawlRunId),

  enqueue: async (crawlRunId: number, brandIds: number[]) => {
    if (brandIds.length === 0) return;
    await db.insert(brandFetchQueue).values(brandIds.map((brandId) => ({ crawlRunId, brandId })));
  },

  /** Resets any rows stuck `in_progress` from a crashed run back to `pending`. */
  resetStuck: async (crawlRunId: number) => {
    await db
      .update(brandFetchQueue)
      .set({ status: 'pending' })
      .where(and(eq(brandFetchQueue.crawlRunId, crawlRunId), eq(brandFetchQueue.status, 'in_progress')));
  },

  nextPending: async (crawlRunId: number) => {
    const rows = await db
      .select()
      .from(brandFetchQueue)
      .where(and(eq(brandFetchQueue.crawlRunId, crawlRunId), inArray(brandFetchQueue.status, ['pending'])))
      .limit(1);
    return rows[0] ?? null;
  },

  setStatus: async (id: number, status: QueueStatus, lastError?: string) => {
    await db
      .update(brandFetchQueue)
      .set({ status, lastError: lastError ?? null, completedAt: status === 'success' || status === 'failed' ? new Date() : null })
      .where(eq(brandFetchQueue.id, id));
  },

  markInProgress: async (id: number) => {
    await db.update(brandFetchQueue).set({ status: 'in_progress' }).where(eq(brandFetchQueue.id, id));
  },
};

/**
 * Unlike brandQueue, genericQueue is a single continuous global backlog rather than
 * scoped to one crawl_run: generics get discovered incrementally by whichever detail
 * crawl run happens to encounter them first, and any later `crawl generics` invocation
 * (its own, separate crawl_run) needs to be able to pick up that work regardless of which
 * run originally enqueued it. `crawl_run_id` on each row is retained purely as
 * provenance (which run discovered/enqueued it) — selection queries ignore it.
 */
export const genericQueue = {
  hasRows: async () => {
    const rows = await db.select({ id: genericFetchQueue.id }).from(genericFetchQueue).limit(1);
    return rows.length > 0;
  },

  enqueue: async (crawlRunId: number, genericIds: number[]) => {
    if (genericIds.length === 0) return;
    await db.insert(genericFetchQueue).values(genericIds.map((genericId) => ({ crawlRunId, genericId })));
  },

  resetStuck: async () => {
    await db.update(genericFetchQueue).set({ status: 'pending' }).where(eq(genericFetchQueue.status, 'in_progress'));
  },

  nextPending: async () => {
    const rows = await db
      .select()
      .from(genericFetchQueue)
      .where(inArray(genericFetchQueue.status, ['pending']))
      .limit(1);
    return rows[0] ?? null;
  },

  setStatus: async (id: number, status: QueueStatus, lastError?: string) => {
    await db
      .update(genericFetchQueue)
      .set({ status, lastError: lastError ?? null, completedAt: status === 'success' || status === 'failed' ? new Date() : null })
      .where(eq(genericFetchQueue.id, id));
  },

  markInProgress: async (id: number) => {
    await db.update(genericFetchQueue).set({ status: 'in_progress' }).where(eq(genericFetchQueue.id, id));
  },

  /** Finds or enqueues a generic discovered mid-detail-fetch that isn't already queued anywhere. */
  ensureQueued: async (crawlRunId: number, genericId: number) => {
    const existing = await db
      .select({ id: genericFetchQueue.id })
      .from(genericFetchQueue)
      .where(eq(genericFetchQueue.genericId, genericId))
      .limit(1);
    if (existing.length === 0) {
      await db.insert(genericFetchQueue).values({ crawlRunId, genericId });
    }
  },
};
