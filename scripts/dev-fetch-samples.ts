/**
 * One-off dev script: fetches a handful of real MedEx pages to build accurate parser
 * selectors and vitest fixtures against. Not part of the CLI surface — run manually,
 * once, during Phase 5 development. Respects the same rate limiter as the real scraper.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { extractListingBrandLinks } from '../src/parser/listingPageParser.js';

const OUT_DIR = path.resolve('scripts/.samples');
fs.mkdirSync(OUT_DIR, { recursive: true });

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const context = await chromium.launchPersistentContext(path.resolve('data/browser-profile'), {
    headless: false,
    viewport: { width: 1366, height: 900 },
  });
  const page = context.pages()[0] ?? (await context.newPage());

  console.log('Fetching listing page a/1 ...');
  await page.goto('https://medex.com.bd/brands?alpha=a&page=1', { waitUntil: 'domcontentloaded' });
  const listingHtml = await page.content();
  fs.writeFileSync(path.join(OUT_DIR, 'listing-a-1.html'), listingHtml);

  const links = extractListingBrandLinks(listingHtml, 'https://medex.com.bd');
  console.log(`Found ${links.length} brand links on listing page.`);

  const sampleLinks = links.slice(0, 4);
  for (const [i, link] of sampleLinks.entries()) {
    await sleep(1200);
    console.log(`Fetching detail page ${i + 1}/${sampleLinks.length}: ${link.name} (${link.sourceUrl})`);
    await page.goto(link.sourceUrl, { waitUntil: 'domcontentloaded' });
    const html = await page.content();
    fs.writeFileSync(path.join(OUT_DIR, `brand-${link.sourceId}.html`), html);
  }

  await context.close();
  console.log('Done. Samples in scripts/.samples/');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
