import { getPage } from './browser.js';
import { rateLimiter } from './rateLimiter.js';
import { checkAndHandleCaptcha, CaptchaTimeoutError } from './captchaGate.js';
import { extractListingBrandLinks, extractTotalPages } from '../parser/listingPageParser.js';
import { upsertBrand } from '../upsert/upsertBrand.js';
import { getOrCreateCursor, updateCursor } from '../db/queries/listingCursor.js';
import { findActiveScrapedBrandsByLetter, registerListingMiss } from '../db/queries/brand.js';
import { incrementCrawlRunCounters } from '../db/queries/crawlRun.js';
import { recordParseFailures } from '../db/queries/parseFailure.js';
import { MEDEX_BASE_URL } from '../config/constants.js';
import { logger } from '../logging/logger.js';

export interface ListingWalkOptions {
  crawlRunId: number;
  letters?: string[];
}

function listingUrl(letter: string, page: number): string {
  return `${MEDEX_BASE_URL}/brands?alpha=${letter}&page=${page}`;
}

async function walkLetter(crawlRunId: number, letter: string): Promise<void> {
  const cursor = await getOrCreateCursor(crawlRunId, letter);
  if (cursor.status === 'done') {
    logger.info({ letter }, 'Listing letter already done, skipping');
    return;
  }

  await updateCursor(crawlRunId, letter, { status: 'in_progress' });

  const page = await getPage();
  const seenSourceIds = new Set<string>();
  let currentPage = cursor.lastPageCompleted + 1;
  let totalPages = cursor.totalPages ?? undefined;

  while (totalPages === undefined || currentPage <= totalPages) {
    try {
      await rateLimiter.throttle();
      const response = await page.goto(listingUrl(letter, currentPage), { waitUntil: 'domcontentloaded' });
      await checkAndHandleCaptcha(page, crawlRunId, response?.status());

      const html = await page.content();
      const links = extractListingBrandLinks(html, MEDEX_BASE_URL);

      if (totalPages === undefined) {
        totalPages = extractTotalPages(html);
        await updateCursor(crawlRunId, letter, { totalPages });
      }

      let createdCount = 0;
      for (const link of links) {
        seenSourceIds.add(link.sourceId);
        const { brandId, wasCreated } = await upsertBrand(
          {
            sourceId: link.sourceId,
            name: link.name,
            sourceUrl: link.sourceUrl,
            strengthText: link.strengthText,
            manufacturerName: link.manufacturerName,
            components: [],
          },
          { dataSource: 'medex_scrape' },
        );
        if (wasCreated) createdCount += 1;

        // Manufacturer is a required field for the catalog (FR-manufacturer-required): the
        // listing card reliably carries it in practice (.brand-card__company), so a miss
        // here is a real markup-drift signal, not an expected gap — surface it the same way
        // detail-page field misses are surfaced, rather than silently accepting a null.
        if (!link.manufacturerName) {
          await recordParseFailures({
            brandId,
            brandSourceId: link.sourceId,
            crawlRunId,
            rawSnapshotId: null,
            failures: [{ field: 'manufacturerName', message: 'Listing card had no .brand-card__company text' }],
          });
        }
      }

      await incrementCrawlRunCounters(crawlRunId, {
        pagesFetched: 1,
        brandsDiscovered: links.length,
        brandsCreated: createdCount,
      });
      await updateCursor(crawlRunId, letter, { lastPageCompleted: currentPage });
      logger.info({ letter, page: currentPage, totalPages, found: links.length }, 'Listing page walked');
    } catch (err) {
      if (err instanceof CaptchaTimeoutError) throw err;
      // A single transient page failure must not take down the whole multi-hour listing
      // crawl. Skip this page (accepted gap — the next daily full re-walk covers it) and
      // still advance the cursor so the run doesn't get stuck retrying it forever.
      logger.error(
        { letter, page: currentPage, err: err instanceof Error ? err.message : String(err) },
        'Unexpected error walking listing page, skipping',
      );
      await updateCursor(crawlRunId, letter, { lastPageCompleted: currentPage });
      if (totalPages === undefined) {
        // Can't determine total pages from a failed first fetch — bail out of this letter
        // entirely rather than looping forever; next full listing crawl retries it fresh.
        logger.error({ letter }, 'Could not determine total pages for letter, aborting this letter');
        return;
      }
    }

    currentPage += 1;
  }

  await updateCursor(crawlRunId, letter, { status: 'done' });

  // Brand lifecycle: anything previously active under this letter that wasn't
  // re-discovered in this walk registers a miss (see registerListingMiss doc comment
  // for the in-memory/cross-process caveat).
  const existingActive = await findActiveScrapedBrandsByLetter(letter);
  for (const existing of existingActive) {
    if (existing.sourceId && !seenSourceIds.has(existing.sourceId)) {
      await registerListingMiss(existing.id);
    }
  }
}

export async function walkListing(options: ListingWalkOptions): Promise<void> {
  const letters = options.letters ?? 'abcdefghijklmnopqrstuvwxyz'.split('');
  for (const letter of letters) {
    await walkLetter(options.crawlRunId, letter);
  }
}
