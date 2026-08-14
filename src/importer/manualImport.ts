import fs from 'node:fs';
import path from 'node:path';
import { createCrawlRun } from '../db/queries/crawlRun.js';
import { getBrandBySourceId } from '../db/queries/brand.js';
import { saveSnapshot } from '../db/queries/rawSnapshot.js';
import { processBrandHtml } from '../scraper/detailFetcher.js';
import { processGenericHtml } from '../scraper/genericFetcher.js';
import { logger } from '../logging/logger.js';

const BRAND_URL_RE = /\/brands\/(\d+)\//;
const GENERIC_URL_RE = /\/generics\/(\d+)\//;
const OG_URL_RE = /<meta\s+property="og:url"\s+content="([^"]+)"/i;

export interface DetectedPage {
  type: 'brand' | 'generic';
  sourceId: string;
  sourceUrl: string;
}

/**
 * Every MedEx page carries an `og:url` meta tag with its canonical URL — used here to
 * auto-detect brand vs generic and extract the source ID from a manually-saved HTML file,
 * so the person saving it doesn't need to tell us anything beyond "here's the page."
 */
export function detectPageType(html: string): DetectedPage | null {
  const match = OG_URL_RE.exec(html);
  if (!match?.[1]) return null;
  const url = match[1].replace(/^http:/, 'https:');

  const brandMatch = BRAND_URL_RE.exec(url);
  if (brandMatch?.[1]) return { type: 'brand', sourceId: brandMatch[1], sourceUrl: url };

  const genericMatch = GENERIC_URL_RE.exec(url);
  if (genericMatch?.[1]) return { type: 'generic', sourceId: genericMatch[1], sourceUrl: url };

  return null;
}

export interface ManualImportSummary {
  processed: number;
  brandsImported: number;
  genericsImported: number;
  failed: number;
  skipped: number;
  errors: { file: string; message: string }[];
}

/**
 * Scans a folder for manually-saved MedEx HTML pages (View Page Source / Save As from a
 * real, non-automated browser — the fallback path when Playwright itself gets detected)
 * and runs each through the exact same parse+upsert code the live scraper uses. Processed
 * files move to a `processed/` subfolder so re-running the import is safe (idempotent) and
 * doesn't reprocess old files.
 */
export async function importManualFolder(folderPath: string): Promise<ManualImportSummary> {
  const processedDir = path.join(folderPath, 'processed');
  fs.mkdirSync(processedDir, { recursive: true });

  const files = fs
    .readdirSync(folderPath, { withFileTypes: true })
    .filter((f) => f.isFile() && /\.html?$/i.test(f.name))
    .map((f) => f.name);

  const summary: ManualImportSummary = {
    processed: 0,
    brandsImported: 0,
    genericsImported: 0,
    failed: 0,
    skipped: 0,
    errors: [],
  };

  if (files.length === 0) return summary;

  const crawlRunId = await createCrawlRun('detail_refresh_manual', 'cli:import-manual');

  for (const fileName of files) {
    const filePath = path.join(folderPath, fileName);
    const html = fs.readFileSync(filePath, 'utf-8');
    summary.processed += 1;

    const detected = detectPageType(html);
    if (!detected) {
      summary.skipped += 1;
      summary.errors.push({ file: fileName, message: 'Could not detect page type (no recognizable og:url meta tag)' });
      logger.warn({ fileName }, 'Manual import: could not detect page type');
      continue;
    }

    try {
      if (detected.type === 'brand') {
        let brandRow = await getBrandBySourceId(detected.sourceId);
        const brandId = brandRow?.id;
        const snapshotId = await saveSnapshot({
          brandId: brandId ?? null,
          brandSourceId: detected.sourceId,
          snapshotType: 'brand_detail_page',
          html,
          httpStatus: 200,
          crawlRunId,
        });

        const result = await processBrandHtml(
          html,
          {
            id: brandId ?? 0,
            sourceId: detected.sourceId,
            sourceUrl: detected.sourceUrl,
            refreshTier: brandRow?.refreshTier ?? 'standard',
          },
          crawlRunId,
          snapshotId,
        );

        if (result.outcome === 'success') {
          summary.brandsImported += 1;
        } else {
          summary.failed += 1;
          summary.errors.push({ file: fileName, message: result.outcome });
        }
      } else {
        const snapshotId = await saveSnapshot({
          brandSourceId: detected.sourceId,
          snapshotType: 'generic_detail_page',
          html,
          httpStatus: 200,
          crawlRunId,
        });

        const result = await processGenericHtml(html, detected, crawlRunId, snapshotId);
        if (result.outcome === 'success') {
          summary.genericsImported += 1;
        } else {
          summary.failed += 1;
          summary.errors.push({ file: fileName, message: result.outcome });
        }
      }

      fs.renameSync(filePath, path.join(processedDir, fileName));
    } catch (err) {
      summary.failed += 1;
      const message = err instanceof Error ? err.message : String(err);
      summary.errors.push({ file: fileName, message });
      logger.error({ fileName, err: message }, 'Manual import: unexpected error processing file');
    }
  }

  return summary;
}
