import type { Command } from 'commander';
import { fetchGenerics } from '../../scraper/genericFetcher.js';
import { createCrawlRun, findResumableCrawlRun, finishCrawlRun } from '../../db/queries/crawlRun.js';
import { CaptchaTimeoutError } from '../../scraper/captchaGate.js';
import { closeBrowserContext } from '../../scraper/browser.js';
import { config } from '../../config/index.js';
import { logger } from '../../logging/logger.js';

export function registerCrawlGenericsCommand(program: Command): void {
  const crawl = program.commands.find((c) => c.name() === 'crawl') ?? program.command('crawl');

  crawl
    .command('generics')
    .description('Fetch generic detail pages queued by detail crawls (drug class, monograph)')
    .option('--fresh', 'Start a new crawl_run instead of resuming an existing running/paused one of this type')
    .action(async (opts: { fresh?: boolean }) => {
      let crawlRunId = opts.fresh ? null : await findResumableCrawlRun('generic_refresh');
      if (!crawlRunId) {
        crawlRunId = await createCrawlRun('generic_refresh', opts.fresh ? 'cli:fresh' : 'cli:manual');
      }

      logger.info({ crawlRunId }, 'Starting generic crawl');

      try {
        await fetchGenerics({ crawlRunId });
        await finishCrawlRun(crawlRunId, config.FAILURE_RATE_ALERT_THRESHOLD);
        console.log(`Generic crawl #${crawlRunId} completed.`);
      } catch (err) {
        if (err instanceof CaptchaTimeoutError) {
          console.log(
            `Generic crawl #${crawlRunId} paused on an unresolved CAPTCHA. Run "medex-cli crawl generics" again once it's solved — it will resume where it left off automatically (pass --fresh to discard progress and start over instead).`,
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
