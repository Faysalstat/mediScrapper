import fs from 'node:fs';
import type { Command } from 'commander';
import { runSpotCheck } from '../../importer/spotCheck.js';
import { closeBrowserContext } from '../../scraper/browser.js';
import { createCrawlRun, finishCrawlRun } from '../../db/queries/crawlRun.js';
import { config } from '../../config/index.js';

export function registerSpotcheckCommand(program: Command): void {
  const spotcheck = program.command('spotcheck').description('Validate seed data against live MedEx pages');

  spotcheck
    .command('run')
    .description('Sample kaggle_seed brands, diff against live MedEx pages, report field accuracy')
    .option('--sample <n>', 'Number of brands to sample', '200')
    .option('--out <path>', 'Write a CSV report to this path')
    .action(async (opts: { sample: string; out?: string }) => {
      const crawlRunId = await createCrawlRun('spot_check', 'cli:spotcheck');
      try {
        const report = await runSpotCheck(Number(opts.sample), crawlRunId);

        console.log(`\nSpot-check: sampled ${report.sampled}, matched ${report.matched} to a live MedEx brand.`);
        console.log(`Field accuracy across matched brands: ${(report.fieldAccuracy * 100).toFixed(1)}%\n`);

        for (const row of report.rows) {
          if (!row.matchedSourceId) {
            console.log(`  [UNMATCHED] #${row.seedBrandId} ${row.seedName}${row.matchAmbiguous ? ' (ambiguous name match)' : ''}`);
            continue;
          }
          const mismatches = row.comparisons.filter((c) => !c.matched);
          const status = mismatches.length === 0 ? 'OK' : `${mismatches.length} mismatch(es)`;
          console.log(`  #${row.seedBrandId} ${row.seedName} -> source_id=${row.matchedSourceId}: ${status}`);
          for (const m of mismatches) {
            console.log(`      ${m.field}: seed="${m.seedValue}" live="${m.liveValue}"`);
          }
        }

        if (opts.out) {
          const lines = ['seed_brand_id,seed_name,matched_source_id,field,seed_value,live_value,matched'];
          for (const row of report.rows) {
            if (row.comparisons.length === 0) {
              lines.push(`${row.seedBrandId},"${row.seedName}",,,,,unmatched`);
              continue;
            }
            for (const c of row.comparisons) {
              lines.push(
                `${row.seedBrandId},"${row.seedName.replace(/"/g, '""')}",${row.matchedSourceId},${c.field},"${c.seedValue.replace(/"/g, '""')}","${c.liveValue.replace(/"/g, '""')}",${c.matched}`,
              );
            }
          }
          fs.writeFileSync(opts.out, lines.join('\n'));
          console.log(`\nWrote CSV report to ${opts.out}`);
        }
        await finishCrawlRun(crawlRunId, config.FAILURE_RATE_ALERT_THRESHOLD);
      } finally {
        await closeBrowserContext();
      }
    });
}
