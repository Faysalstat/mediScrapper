import type { Command } from 'commander';
import { walkListing } from '../../scraper/listingWalker.js';
import { createCrawlRun, findResumableCrawlRun, finishCrawlRun } from '../../db/queries/crawlRun.js';
import { CaptchaTimeoutError } from '../../scraper/captchaGate.js';
import { closeBrowserContext } from '../../scraper/browser.js';
import { config } from '../../config/index.js';
import { logger } from '../../logging/logger.js';

function parseLetters(spec?: string): string[] | undefined {
  if (!spec) return undefined;
  const parts = spec.split(',').map((s) => s.trim().toLowerCase());
  const letters = new Set<string>();
  for (const part of parts) {
    const rangeMatch = /^([a-z])-([a-z])$/.exec(part);
    if (rangeMatch) {
      const [, start, end] = rangeMatch;
      for (let c = start!.charCodeAt(0); c <= end!.charCodeAt(0); c++) {
        letters.add(String.fromCharCode(c));
      }
    } else if (/^[a-z]$/.test(part)) {
      letters.add(part);
    }
  }
  return [...letters].sort();
}

export function registerCrawlListingCommand(program: Command): void {
  const crawl = program.commands.find((c) => c.name() === 'crawl') ?? program.command('crawl');

  crawl
    .command('listing')
    .description('Walk MedEx alphabetical brand listing pages to discover brand IDs (FR1)')
    .option('--fresh', 'Start a new crawl_run instead of resuming an existing running/paused one of this type')
    .option('--letters <spec>', 'Letters to crawl, e.g. "a-m" or "a,c,f" (default: all a-z)')
    .action(async (opts: { fresh?: boolean; letters?: string }) => {
      const letters = parseLetters(opts.letters);

      let crawlRunId = opts.fresh ? null : await findResumableCrawlRun('listing_discovery');
      if (!crawlRunId) {
        crawlRunId = await createCrawlRun('listing_discovery', opts.fresh ? 'cli:fresh' : 'cli:manual');
      }

      logger.info({ crawlRunId, letters: letters ?? 'all' }, 'Starting listing crawl');

      try {
        await walkListing({ crawlRunId, letters });
        await finishCrawlRun(crawlRunId, config.FAILURE_RATE_ALERT_THRESHOLD);
        console.log(`Listing crawl #${crawlRunId} completed.`);
      } catch (err) {
        if (err instanceof CaptchaTimeoutError) {
          console.log(
            `Listing crawl #${crawlRunId} paused on an unresolved CAPTCHA. Run "medex-cli crawl listing" again once it's solved — it will resume where it left off automatically (pass --fresh to discard progress and start over instead).`,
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
