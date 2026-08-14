import type { Command } from 'commander';
import { reconcileSeedBrands } from '../../importer/reconcile.js';

export function registerReconcileCommand(program: Command): void {
  const reconcile = program.command('reconcile').description('Seed/scrape reconciliation (run once, after scraper is validated)');

  reconcile
    .command('run')
    .description('Match remaining kaggle_seed brands to scraped counterparts by exact (name, manufacturer, strength)')
    .action(async () => {
      const result = await reconcileSeedBrands();
      console.log(
        `Reconciliation: scanned ${result.scanned} seed brand(s), superseded ${result.superseded}, left ${result.leftUnmatched} for manual review (see "medex-cli status --unmatched-seed").`,
      );
    });
}
