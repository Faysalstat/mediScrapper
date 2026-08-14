import path from 'node:path';
import fs from 'node:fs';
import type { BrowserContext, Page } from 'playwright';
import { chromium } from 'playwright-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import { config } from '../config/index.js';
import { logger } from '../logging/logger.js';

// Explicit, user-authorized decision (see docs/SPEC.md "Open Risks"): MedEx's Cloudflare
// Turnstile was found to detect Playwright's automation signal (CDP connection) even on a
// brand-new browser profile with a human solving the challenge manually, unrelated to rate
// or IP history. The stealth plugin patches the specific automation fingerprints (navigator
// .webdriver, chrome runtime object, plugins/languages arrays, WebGL vendor strings, etc.)
// that Cloudflare's Turnstile risk-scores. This is a deliberate step past "respectful
// automation" into active bot-detection evasion — not a default posture, a conscious choice.
chromium.use(StealthPlugin());

let contextPromise: Promise<BrowserContext> | null = null;

/**
 * One shared, persistent, headed browser context per process run so Cloudflare's
 * cf_clearance cookie (and any other session state) survives across navigations (NFR1),
 * and so a CAPTCHA challenge is visible to a human in the interactive session for manual
 * solving.
 */
export function getBrowserContext(): Promise<BrowserContext> {
  if (!contextPromise) {
    const profileDir = path.resolve(config.BROWSER_PROFILE_DIR);
    fs.mkdirSync(profileDir, { recursive: true });
    logger.info({ profileDir }, 'Launching persistent Chrome context (stealth-patched)');
    contextPromise = chromium.launchPersistentContext(profileDir, {
      channel: 'chrome',
      headless: false,
      viewport: { width: 1366, height: 900 },
      locale: 'en-US',
    }) as unknown as Promise<BrowserContext>;
  }
  return contextPromise;
}

let sharedPage: Page | null = null;

export async function getPage(): Promise<Page> {
  const context = await getBrowserContext();
  if (!sharedPage || sharedPage.isClosed()) {
    sharedPage = context.pages()[0] ?? (await context.newPage());
  }
  return sharedPage;
}

export async function closeBrowserContext(): Promise<void> {
  if (contextPromise) {
    const context = await contextPromise;
    await context.close();
    contextPromise = null;
    sharedPage = null;
  }
}
