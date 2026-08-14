import type { Command } from 'commander';
import { eq } from 'drizzle-orm';
import { getPage } from '../../scraper/browser.js';
import { closeBrowserContext } from '../../scraper/browser.js';
import { fetchOneBrandDetail } from '../../scraper/detailFetcher.js';
import { fetchGenerics } from '../../scraper/genericFetcher.js';
import { CaptchaTimeoutError } from '../../scraper/captchaGate.js';
import { getBrandBySourceId, findBrandsByGenericId, getBrandById } from '../../db/queries/brand.js';
import { db } from '../../db/client.js';
import { generic } from '../../db/schema.js';
import { normalizeName } from '../../utils/normalize.js';
import { createCrawlRun, finishCrawlRun } from '../../db/queries/crawlRun.js';
import { genericQueue } from '../../db/queries/fetchQueue.js';
import { config } from '../../config/index.js';

export function registerResyncCommands(program: Command): void {
  const resync = program.command('resync').description('On-demand re-sync for support/debugging (FR9)');

  resync
    .command('brand <sourceId>')
    .description('Immediately re-fetch, re-parse, and re-upsert a single brand by its MedEx source ID')
    .action(async (sourceId: string) => {
      const brandRow = await getBrandBySourceId(sourceId);
      if (!brandRow?.sourceUrl) {
        console.error(`No known brand with source_id=${sourceId} (or it has no stored source_url). Run a listing crawl first.`);
        process.exitCode = 1;
        return;
      }

      const crawlRunId = await createCrawlRun('detail_refresh_manual', 'cli:resync-brand');
      try {
        const page = await getPage();
        const result = await fetchOneBrandDetail(page, crawlRunId, {
          id: brandRow.id,
          sourceId: brandRow.sourceId!,
          sourceUrl: brandRow.sourceUrl,
          refreshTier: brandRow.refreshTier,
        });
        await finishCrawlRun(crawlRunId, config.FAILURE_RATE_ALERT_THRESHOLD);
        console.log(`Resync of brand ${sourceId}: ${result.outcome}`);
      } catch (err) {
        if (err instanceof CaptchaTimeoutError) {
          console.log('Resync paused on an unresolved CAPTCHA. Re-run once solved.');
          process.exitCode = 1;
          return;
        }
        throw err;
      } finally {
        await closeBrowserContext();
      }
    });

  resync
    .command('generic <genericIdOrName>')
    .description('Re-fetch the generic page and every brand linked to it')
    .action(async (genericIdOrName: string) => {
      const genericRow = /^\d+$/.test(genericIdOrName)
        ? (await db.select().from(generic).where(eq(generic.id, Number(genericIdOrName))).limit(1))[0]
        : (await db.select().from(generic).where(eq(generic.nameNorm, normalizeName(genericIdOrName))).limit(1))[0];

      if (!genericRow) {
        console.error(`No generic found matching "${genericIdOrName}".`);
        process.exitCode = 1;
        return;
      }

      const crawlRunId = await createCrawlRun('generic_refresh', 'cli:resync-generic');
      try {
        await genericQueue.enqueue(crawlRunId, [genericRow.id]);
        await fetchGenerics({ crawlRunId });

        const brandIds = await findBrandsByGenericId(genericRow.id);
        const page = await getPage();
        let ok = 0;
        let failed = 0;
        for (const brandId of brandIds) {
          const brandRow = await getBrandById(brandId);
          if (!brandRow?.sourceUrl || !brandRow.sourceId) continue;
          const result = await fetchOneBrandDetail(page, crawlRunId, {
            id: brandRow.id,
            sourceId: brandRow.sourceId,
            sourceUrl: brandRow.sourceUrl,
            refreshTier: brandRow.refreshTier,
          });
          if (result.outcome === 'success') ok += 1;
          else failed += 1;
        }

        await finishCrawlRun(crawlRunId, config.FAILURE_RATE_ALERT_THRESHOLD);
        console.log(`Resync of generic "${genericRow.name}": generic page refreshed, ${ok} brand(s) succeeded, ${failed} failed.`);
      } catch (err) {
        if (err instanceof CaptchaTimeoutError) {
          console.log('Resync paused on an unresolved CAPTCHA. Re-run once solved.');
          process.exitCode = 1;
          return;
        }
        throw err;
      } finally {
        await closeBrowserContext();
      }
    });
}
