import { getPage } from './browser.js';
import { rateLimiter } from './rateLimiter.js';
import { checkAndHandleCaptcha, CaptchaTimeoutError } from './captchaGate.js';
import { parseGenericDetail } from '../parser/genericPageParser.js';
import { upsertDrugClass, upsertGeneric } from '../upsert/upsertGeneric.js';
import { applyGenericFetchResult, findGenericById } from '../db/queries/generic.js';
import { genericQueue } from '../db/queries/fetchQueue.js';
import { saveSnapshot } from '../db/queries/rawSnapshot.js';
import { recordParseFailures } from '../db/queries/parseFailure.js';
import { incrementCrawlRunCounters } from '../db/queries/crawlRun.js';
import { db } from '../db/client.js';
import { config } from '../config/index.js';
import { logger } from '../logging/logger.js';

export interface GenericFetchOptions {
  crawlRunId: number;
}

export interface GenericTarget {
  sourceId: string;
  sourceUrl: string;
}

export type ProcessGenericResult = { outcome: 'success'; genericId: number } | { outcome: 'parse_failed' };

/**
 * Parses already-fetched generic HTML and upserts it — shared by the queue-driven
 * fetchGenerics (after page.content()) and manual-import (after reading a human-saved
 * HTML file). Unlike the queue path, this can find-or-create the generic by name since a
 * manually-imported generic page might not exist in the DB yet at all.
 */
export async function processGenericHtml(
  html: string,
  target: GenericTarget,
  crawlRunId: number,
  rawSnapshotId: number | null,
): Promise<ProcessGenericResult> {
  const { record, failures } = parseGenericDetail(html);
  await recordParseFailures({ crawlRunId, rawSnapshotId, failures });

  if (!record.name) {
    logger.warn({ sourceId: target.sourceId }, 'Whole-page parse failure on generic import');
    return { outcome: 'parse_failed' };
  }

  const genericId = await upsertGeneric(db, {
    name: record.name,
    sourceId: target.sourceId,
    sourceUrl: target.sourceUrl,
    drugClassName: record.drugClass ?? null,
    monographUrl: record.monographUrl ?? null,
    dataSource: 'medex_scrape',
  });

  await applyGenericFetchResult(genericId, {
    lastSyncedAt: new Date(),
    nextRefreshDueAt: new Date(Date.now() + config.REFRESH_INTERVAL_STANDARD_DAYS * 24 * 60 * 60 * 1000),
  });

  logger.info({ genericId, sourceId: target.sourceId }, 'Generic detail processed');
  return { outcome: 'success', genericId };
}

/**
 * Mirrors detailFetcher for generic_fetch_queue — much smaller surface (low thousands of
 * unique generics vs 21k+ brands), fetched once per generic then refreshed on the
 * standard-tier cadence. Populated by detailFetcher whenever it encounters a generic link
 * not yet synced.
 */
export async function fetchGenerics(options: GenericFetchOptions): Promise<void> {
  await genericQueue.resetStuck();

  const page = await getPage();

  for (;;) {
    const queueItem = await genericQueue.nextPending();
    if (!queueItem) break;

    await genericQueue.markInProgress(queueItem.id);

    const genericRow = await findGenericById(queueItem.genericId);
    if (!genericRow?.sourceId || !genericRow.sourceUrl) {
      await genericQueue.setStatus(queueItem.id, 'skipped', 'Missing sourceId/sourceUrl');
      continue;
    }

    try {
      await rateLimiter.throttle();
      const response = await page.goto(genericRow.sourceUrl, { waitUntil: 'domcontentloaded' });
      await checkAndHandleCaptcha(page, options.crawlRunId, response?.status());

      const httpStatus = response?.status() ?? null;
      if (httpStatus === 404 || httpStatus === 410) {
        await genericQueue.setStatus(queueItem.id, 'failed', `HTTP ${httpStatus}`);
        await incrementCrawlRunCounters(options.crawlRunId, { brandsFailed: 1 });
        continue;
      }

      const html = await page.content();
      const snapshotId = await saveSnapshot({
        brandSourceId: genericRow.sourceId,
        snapshotType: 'generic_detail_page',
        html,
        httpStatus,
        crawlRunId: options.crawlRunId,
      });

      const { record, failures } = parseGenericDetail(html);
      await recordParseFailures({
        crawlRunId: options.crawlRunId,
        rawSnapshotId: snapshotId,
        failures,
      });

      const drugClassId = record.drugClass ? await upsertDrugClass(db, record.drugClass) : null;
      const nextRefreshDueAt = new Date(Date.now() + config.REFRESH_INTERVAL_STANDARD_DAYS * 24 * 60 * 60 * 1000);

      await applyGenericFetchResult(genericRow.id, {
        drugClassId,
        monographUrl: record.monographUrl ?? null,
        lastSyncedAt: new Date(),
        nextRefreshDueAt,
      });

      await genericQueue.setStatus(queueItem.id, 'success');
      await incrementCrawlRunCounters(options.crawlRunId, { brandsUpdated: 1 });
      logger.info({ genericId: genericRow.id, sourceId: genericRow.sourceId }, 'Generic detail fetched');
    } catch (err) {
      if (err instanceof CaptchaTimeoutError) throw err;
      logger.error({ genericId: genericRow.id, err: err instanceof Error ? err.message : String(err) }, 'Unexpected error fetching generic detail, skipping');
      await genericQueue.setStatus(queueItem.id, 'failed', err instanceof Error ? err.message : String(err));
      await incrementCrawlRunCounters(options.crawlRunId, { brandsFailed: 1 });
    }
  }
}
