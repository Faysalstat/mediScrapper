import type { Page } from 'playwright';
import { config } from '../config/index.js';
import {
  CAPTCHA_POLL_INTERVAL_MS,
  CAPTCHA_SELECTOR_MARKERS,
  CAPTCHA_TITLE_MARKERS,
  CAPTCHA_URL_MARKERS,
} from '../config/constants.js';
import { defaultAlertSink } from '../logging/alerts.js';
import { logger } from '../logging/logger.js';
import { sleep } from '../utils/jitter.js';
import { setCrawlRunStatus } from '../db/queries/crawlRun.js';

export class CaptchaTimeoutError extends Error {
  constructor() {
    super('CAPTCHA challenge not resolved within the wait timeout');
    this.name = 'CaptchaTimeoutError';
  }
}

async function isCaptchaPresent(page: Page, httpStatus?: number | null): Promise<boolean> {
  if (httpStatus && [403, 503].includes(httpStatus)) return true;

  // MedEx serves its own branded challenge page at HTTP 200 (not a Cloudflare-native
  // interstitial), so URL/title/markup all need checking independent of status code.
  const url = page.url().toLowerCase();
  if (CAPTCHA_URL_MARKERS.some((marker) => url.includes(marker))) return true;

  const title = (await page.title().catch(() => '')).toLowerCase();
  if (CAPTCHA_TITLE_MARKERS.some((marker) => title.includes(marker))) return true;

  for (const selector of CAPTCHA_SELECTOR_MARKERS) {
    const found = await page
      .locator(selector)
      .count()
      .then((n) => n > 0)
      .catch(() => false);
    if (found) return true;
  }

  return false;
}

/**
 * Call after every page.goto(). If a Cloudflare challenge is detected: alert (console +
 * Windows toast), mark the run paused_captcha, and poll until it clears or the bounded
 * timeout is hit. On timeout, throws CaptchaTimeoutError — callers must catch this, leave
 * the run in `paused_captcha` (do not mark it failed), and exit cleanly so `--resume`
 * continues later. Never polls forever.
 */
export async function checkAndHandleCaptcha(
  page: Page,
  crawlRunId: number,
  httpStatus?: number | null,
): Promise<void> {
  if (!(await isCaptchaPresent(page, httpStatus))) return;

  logger.warn({ crawlRunId, url: page.url() }, 'CAPTCHA challenge detected');
  await setCrawlRunStatus(crawlRunId, 'paused_captcha');
  defaultAlertSink.fire({
    title: 'MedEx scraper: CAPTCHA needs solving',
    message: `Crawl run #${crawlRunId} hit a Cloudflare challenge at ${page.url()}. This automated window can NEVER show a solvable challenge (Turnstile detects the CDP connection and just spins on "Verifying..."). In a separate terminal, run "npm run solve-captcha", solve it there, close that window, then just re-run the same crawl command — it resumes this run automatically from where it left off (no flag needed). This window will self-pause after ${Math.round(config.CAPTCHA_WAIT_TIMEOUT_MS / 60000)} min if left unsolved — that's expected, just Ctrl+C it once you've solved via the other window instead of waiting out the full timeout.`,
  });

  const deadline = Date.now() + config.CAPTCHA_WAIT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await sleep(CAPTCHA_POLL_INTERVAL_MS);
    if (!(await isCaptchaPresent(page))) {
      logger.info({ crawlRunId }, 'CAPTCHA resolved, resuming');
      await setCrawlRunStatus(crawlRunId, 'running');
      return;
    }
  }

  logger.error({ crawlRunId }, 'CAPTCHA wait timeout exceeded, pausing run for later --resume');
  throw new CaptchaTimeoutError();
}
