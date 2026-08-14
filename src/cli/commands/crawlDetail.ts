import type { Command } from 'commander';
import { fetchDetails } from '../../scraper/detailFetcher.js';
import { createCrawlRun, findResumableCrawlRun, finishCrawlRun } from '../../db/queries/crawlRun.js';
import { CaptchaTimeoutError } from '../../scraper/captchaGate.js';
import { closeBrowserContext } from '../../scraper/browser.js';
import { config } from '../../config/index.js';
import { logger } from '../../logging/logger.js';

export function registerCrawlDetailCommand(program: Command): void {
  const crawl = program.commands.find((c) => c.name() === 'crawl') ?? program.command('crawl');

  crawl
    .command('detail')
    .description('Fetch brand detail pages for brands never synced or due for refresh (FR2)')
    .option('--limit <n>', 'Maximum brands to fetch this run (daily budget, NFR8)', '1500')
    .option('--tier <tier>', 'Restrict to a refresh tier: standard|popular')
    .option('--fresh', 'Start a new crawl_run instead of resuming an existing running/paused one of this type')
    .action(async (opts: { limit: string; tier?: 'standard' | 'popular'; fresh?: boolean }) => {
      const limit = Number(opts.limit);

      let crawlRunId = opts.fresh ? null : await findResumableCrawlRun('detail_refresh_rolling');
      if (!crawlRunId) {
        crawlRunId = await createCrawlRun('detail_refresh_rolling', opts.fresh ? 'cli:fresh' : 'cli:manual');
      }

      logger.info({ crawlRunId, limit, tier: opts.tier }, 'Starting detail crawl');

      try {
        await fetchDetails({ crawlRunId, limit, tier: opts.tier });
        await finishCrawlRun(crawlRunId, config.FAILURE_RATE_ALERT_THRESHOLD);
        console.log(`Detail crawl #${crawlRunId} completed.`);
      } catch (err) {
        if (err instanceof CaptchaTimeoutError) {
          console.log(
            `Detail crawl #${crawlRunId} paused on an unresolved CAPTCHA. Run "medex-cli crawl detail" again once it's solved — it will resume where it left off automatically (pass --fresh to discard progress and start over instead).`,
          );
          process.exitCode = 1;
          return;
        }
        throw err;
      } finally {
        await closeBrowserContext();
      }
    });
}
