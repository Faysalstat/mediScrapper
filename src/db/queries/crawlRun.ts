import { eq } from 'drizzle-orm';
import { db } from '../client.js';
import { crawlRun } from '../schema.js';
import type { crawlRunTypeEnum, crawlRunStatusEnum } from '../schema.js';

export type CrawlRunType = (typeof crawlRunTypeEnum)[number];
export type CrawlRunStatus = (typeof crawlRunStatusEnum)[number];

export async function createCrawlRun(runType: CrawlRunType, triggeredBy: string): Promise<number> {
  const [result] = await db.insert(crawlRun).values({ runType, triggeredBy, status: 'running' });
  return result.insertId;
}

/** Resumable runs: an existing running/paused_captcha run of the same type is reused instead of starting fresh. */
export async function findResumableCrawlRun(runType: CrawlRunType): Promise<number | null> {
  const rows = await db
    .select({ id: crawlRun.id, status: crawlRun.status })
    .from(crawlRun)
    .where(eq(crawlRun.runType, runType));

  const match = rows
    .filter((r) => r.status === 'running' || r.status === 'paused_captcha')
    .sort((a, b) => b.id - a.id)[0];

  return match?.id ?? null;
}

export async function setCrawlRunStatus(crawlRunId: number, status: CrawlRunStatus): Promise<void> {
  await db.update(crawlRun).set({ status }).where(eq(crawlRun.id, crawlRunId));
}

export async function incrementCrawlRunCounters(
  crawlRunId: number,
  delta: Partial<{
    pagesFetched: number;
    brandsDiscovered: number;
    brandsCreated: number;
    brandsUpdated: number;
    brandsFailed: number;
  }>,
): Promise<void> {
  const [row] = await db.select().from(crawlRun).where(eq(crawlRun.id, crawlRunId)).limit(1);
  if (!row) return;
  await db
    .update(crawlRun)
    .set({
      pagesFetched: row.pagesFetched + (delta.pagesFetched ?? 0),
      brandsDiscovered: row.brandsDiscovered + (delta.brandsDiscovered ?? 0),
      brandsCreated: row.brandsCreated + (delta.brandsCreated ?? 0),
      brandsUpdated: row.brandsUpdated + (delta.brandsUpdated ?? 0),
      brandsFailed: row.brandsFailed + (delta.brandsFailed ?? 0),
    })
    .where(eq(crawlRun.id, crawlRunId));
}

export async function finishCrawlRun(crawlRunId: number, failureRateThreshold: number): Promise<void> {
  const [row] = await db.select().from(crawlRun).where(eq(crawlRun.id, crawlRunId)).limit(1);
  if (!row) return;

  const totalProcessed = row.brandsCreated + row.brandsUpdated + row.brandsFailed;
  const failureRate = totalProcessed > 0 ? row.brandsFailed / totalProcessed : 0;
  const status = failureRate > failureRateThreshold ? 'completed_with_alert' : 'completed';

  await db
    .update(crawlRun)
    .set({ status, failureRate: failureRate.toFixed(2), finishedAt: new Date() })
    .where(eq(crawlRun.id, crawlRunId));
}
