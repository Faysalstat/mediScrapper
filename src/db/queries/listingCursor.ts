import { and, eq } from 'drizzle-orm';
import { db } from '../client.js';
import { listingCrawlCursor } from '../schema.js';

export async function getOrCreateCursor(crawlRunId: number, letter: string) {
  const existing = await db
    .select()
    .from(listingCrawlCursor)
    .where(and(eq(listingCrawlCursor.crawlRunId, crawlRunId), eq(listingCrawlCursor.letter, letter)))
    .limit(1);

  if (existing[0]) return existing[0];

  await db.insert(listingCrawlCursor).values({ crawlRunId, letter, status: 'pending' });
  const [row] = await db
    .select()
    .from(listingCrawlCursor)
    .where(and(eq(listingCrawlCursor.crawlRunId, crawlRunId), eq(listingCrawlCursor.letter, letter)))
    .limit(1);
  return row!;
}

export async function updateCursor(
  crawlRunId: number,
  letter: string,
  updates: Partial<{ lastPageCompleted: number; totalPages: number; status: 'pending' | 'in_progress' | 'done' }>,
): Promise<void> {
  await db
    .update(listingCrawlCursor)
    .set(updates)
    .where(and(eq(listingCrawlCursor.crawlRunId, crawlRunId), eq(listingCrawlCursor.letter, letter)));
}
