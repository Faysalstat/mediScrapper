import type { Page } from 'playwright';
import { getPage } from './browser.js';
import { rateLimiter } from './rateLimiter.js';
import { checkAndHandleCaptcha, CaptchaTimeoutError } from './captchaGate.js';
import { parseBrandDetail } from '../parser/brandDetailParser.js';
import { upsertBrand } from '../upsert/upsertBrand.js';
import { findBrandsDueForRefresh, getBrandById, registerFetchFailure } from '../db/queries/brand.js';
import { findGenericBySourceId } from '../db/queries/generic.js';
import { brandQueue, genericQueue } from '../db/queries/fetchQueue.js';
import { saveSnapshot } from '../db/queries/rawSnapshot.js';
import { recordParseFailures } from '../db/queries/parseFailure.js';
import { incrementCrawlRunCounters } from '../db/queries/crawlRun.js';
import { config } from '../config/index.js';
import { logger } from '../logging/logger.js';
import type { NormalizedComponent } from '../upsert/types.js';

export interface DetailFetchOptions {
  crawlRunId: number;
  limit: number;
  tier?: 'standard' | 'popular';
}

export interface BrandTarget {
  id: number;
  sourceId: string;
  sourceUrl: string;
  refreshTier: 'standard' | 'popular';
}

export type FetchOneResult =
  | { outcome: 'success'; brandId: number; wasCreated: boolean }
  | { outcome: 'not_found'; httpStatus: number }
  | { outcome: 'parse_failed' };

function refreshIntervalMs(tier: 'standard' | 'popular'): number {
  const days = tier === 'popular' ? config.REFRESH_INTERVAL_POPULAR_DAYS : config.REFRESH_INTERVAL_STANDARD_DAYS;
  return days * 24 * 60 * 60 * 1000;
}

/**
 * Parses already-fetched brand HTML and upserts it — the shared core reused by the live
 * scraper (after page.content()) and by manual-import (after reading a human-saved HTML
 * file, since normal browsing passes MedEx's checks while Playwright doesn't). One parser,
 * one write path, regardless of how the HTML was obtained.
 */
export async function processBrandHtml(
  html: string,
  target: BrandTarget,
  crawlRunId: number,
  rawSnapshotId: number | null,
): Promise<FetchOneResult> {
  const { record, failures } = parseBrandDetail(html);
  await recordParseFailures({
    brandId: target.id,
    brandSourceId: target.sourceId,
    crawlRunId,
    rawSnapshotId,
    failures,
  });

  if (!record.name) {
    await registerFetchFailure(target.id);
    logger.warn({ brandId: target.id }, 'Whole-page parse failure');
    return { outcome: 'parse_failed' };
  }

  const components: NormalizedComponent[] = record.generics.map((g, i) => ({
    genericName: g.name,
    genericSourceId: g.sourceId,
    genericSourceUrl: g.sourceUrl,
    // Strength can only be attributed to a single generic link — see docs/SPEC.md
    // "Corrections found" section on why MedEx has no per-component composition table.
    strength: record.generics.length === 1 ? (record.strengthText ?? null) : null,
    sortOrder: i,
  }));

  const { brandId, wasCreated } = await upsertBrand(
    {
      sourceId: target.sourceId,
      name: record.name,
      strengthText: record.strengthText ?? null,
      dosageForm: record.dosageForm ?? null,
      packSize: record.packSize ?? null,
      manufacturerName: record.manufacturerName ?? null,
      mrpPrice: record.mrpPrice ?? null,
      unitPrice: record.unitPrice ?? null,
      otcFlag: null,
      sourceUrl: target.sourceUrl,
      components,
    },
    { dataSource: 'medex_scrape' },
    {
      lastSyncedAt: new Date(),
      nextRefreshDueAt: new Date(Date.now() + refreshIntervalMs(target.refreshTier)),
      consecutiveFailures: 0,
    },
  );

  for (const g of record.generics) {
    const genericRow = await findGenericBySourceId(g.sourceId);
    if (genericRow && !genericRow.lastSyncedAt) {
      await genericQueue.ensureQueued(crawlRunId, genericRow.id);
    }
  }

  logger.info({ brandId, sourceId: target.sourceId }, 'Brand detail processed');
  return { outcome: 'success', brandId, wasCreated };
}

/**
 * Fetches, parses, and upserts a single brand's detail page. Shared by the queue-driven
 * rolling refresh (fetchDetails) and the CLI's synchronous `resync brand` command — one
 * code path for both, per FR9's "same write path as scheduled runs" requirement.
 */
export async function fetchOneBrandDetail(page: Page, crawlRunId: number, target: BrandTarget): Promise<FetchOneResult> {
  await rateLimiter.throttle();
  const response = await page.goto(target.sourceUrl, { waitUntil: 'domcontentloaded' });
  await checkAndHandleCaptcha(page, crawlRunId, response?.status());

  const httpStatus = response?.status() ?? null;
  if (httpStatus === 404 || httpStatus === 410) {
    await registerFetchFailure(target.id);
    logger.warn({ brandId: target.id, httpStatus }, 'Brand detail fetch got a not-found status');
    return { outcome: 'not_found', httpStatus };
  }

  const html = await page.content();
  const snapshotId = await saveSnapshot({
    brandId: target.id,
    brandSourceId: target.sourceId,
    snapshotType: 'brand_detail_page',
    html,
    httpStatus,
    crawlRunId,
  });

  return processBrandHtml(html, target, crawlRunId, snapshotId);
}

/**
 * FR2: fetches brands never yet synced or due for refresh. Resumable via brand_fetch_queue
 * — a crash/CAPTCHA-timeout mid-run leaves queue rows in place; the next --resume call
 * finds the same crawl_run and continues from `pending`/stuck-`in_progress` rows instead
 * of re-querying "due for refresh" (which could return a different set after time passes).
 */
export async function fetchDetails(options: DetailFetchOptions): Promise<void> {
  const alreadyQueued = await brandQueue.hasRows(options.crawlRunId);
  if (alreadyQueued) {
    await brandQueue.resetStuck(options.crawlRunId);
  } else {
    const due = await findBrandsDueForRefresh(options.limit, options.tier);
    await brandQueue.enqueue(
      options.crawlRunId,
      due.map((b) => b.id),
    );
    logger.info({ crawlRunId: options.crawlRunId, count: due.length }, 'Enqueued brands for detail refresh');
  }

  const page = await getPage();

  for (;;) {
    const queueItem = await brandQueue.nextPending(options.crawlRunId);
    if (!queueItem) break;

    await brandQueue.markInProgress(queueItem.id);

    const brandRow = await getBrandById(queueItem.brandId);
    if (!brandRow?.sourceUrl || !brandRow.sourceId) {
      await brandQueue.setStatus(queueItem.id, 'skipped', 'Missing sourceUrl/sourceId');
      continue;
    }

    try {
      const result = await fetchOneBrandDetail(page, options.crawlRunId, {
        id: brandRow.id,
        sourceId: brandRow.sourceId,
        sourceUrl: brandRow.sourceUrl,
        refreshTier: brandRow.refreshTier,
      });

      if (result.outcome === 'not_found') {
        await brandQueue.setStatus(queueItem.id, 'failed', `HTTP ${result.httpStatus}`);
        await incrementCrawlRunCounters(options.crawlRunId, { brandsFailed: 1 });
      } else if (result.outcome === 'parse_failed') {
        await brandQueue.setStatus(queueItem.id, 'failed', 'Could not parse brand name from page');
        await incrementCrawlRunCounters(options.crawlRunId, { brandsFailed: 1 });
      } else {
        await brandQueue.setStatus(queueItem.id, 'success');
        await incrementCrawlRunCounters(
          options.crawlRunId,
          result.wasCreated ? { brandsCreated: 1 } : { brandsUpdated: 1 },
        );
      }
    } catch (err) {
      if (err instanceof CaptchaTimeoutError) throw err;
      // A single transient failure (network blip, navigation timeout, etc.) must not take
      // down a multi-hour unattended run — log it, mark this one brand failed, keep going.
      logger.error({ brandId: brandRow.id, err: err instanceof Error ? err.message : String(err) }, 'Unexpected error fetching brand detail, skipping');
      await brandQueue.setStatus(queueItem.id, 'failed', err instanceof Error ? err.message : String(err));
      await incrementCrawlRunCounters(options.crawlRunId, { brandsFailed: 1 });
    }
  }
}
