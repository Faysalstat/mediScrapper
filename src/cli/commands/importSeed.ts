import type { Command } from 'commander';
import { importKaggleSeed } from '../../importer/kaggleImporter.js';
import { createCrawlRun, finishCrawlRun } from '../../db/queries/crawlRun.js';
import { config } from '../../config/index.js';

export function registerImportSeedCommand(program: Command): void {
  const importCmd = program.command('import').description('Bootstrap import commands');

  importCmd
    .command('seed <csvDir>')
    .description('Import the Kaggle seed CSVs (manufacturer/drug_class/generic/medicine) into the catalog')
    .option('--dry-run', 'Parse and report counts without writing to the database')
    .option('--limit <n>', 'Only process the first N medicine rows (for testing)')
    .action(async (csvDir: string, opts: { dryRun?: boolean; limit?: string }) => {
      const crawlRunId = opts.dryRun ? null : await createCrawlRun('seed_import', 'cli:import-seed');

      const result = await importKaggleSeed({
        csvDir,
        dryRun: opts.dryRun,
        limit: opts.limit ? Number(opts.limit) : undefined,
      });

      if (crawlRunId) {
        await finishCrawlRun(crawlRunId, config.FAILURE_RATE_ALERT_THRESHOLD);
      }

      console.log(
        `${opts.dryRun ? '[dry run] ' : ''}Processed ${result.processed} rows, ${opts.dryRun ? 'would write' : 'wrote'} ${result.written}, ${result.skippedNoGeneric} had no matching generic.`,
      );
    });
}
