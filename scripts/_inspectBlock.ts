import fs from 'node:fs';
import { getPage, closeBrowserContext } from '../src/scraper/browser.js';

async function main() {
  const page = await getPage();
  const response = await page.goto('https://medex.com.bd/brands?alpha=l&page=5', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  console.log('STATUS:', response?.status());
  console.log('URL:', page.url());
  console.log('TITLE:', await page.title());
  const html = await page.content();
  fs.writeFileSync('scripts/_block_page.html', html);
  await page.screenshot({ path: 'scripts/_block_page.png', fullPage: false });
  console.log('Saved', html.length, 'bytes');

  // Also try a brand detail page directly, since the user specifically mentioned the item/browse page.
  const response2 = await page.goto('https://medex.com.bd/brands/13582/a-b1-100-mg-tablet', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  console.log('DETAIL STATUS:', response2?.status());
  console.log('DETAIL URL:', page.url());
  console.log('DETAIL TITLE:', await page.title());
  const html2 = await page.content();
  fs.writeFileSync('scripts/_detail_page.html', html2);
  await page.screenshot({ path: 'scripts/_detail_page.png', fullPage: false });

  await closeBrowserContext();
}

main().catch((e) => {
  console.error('ERROR:', e);
  process.exitCode = 1;
});
