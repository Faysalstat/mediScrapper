#!/usr/bin/env node
import { Command } from 'commander';
import { registerCrawlListingCommand } from './commands/crawlListing.js';
import { registerCrawlDetailCommand } from './commands/crawlDetail.js';
import { registerCrawlGenericsCommand } from './commands/crawlGenerics.js';
import { registerResyncCommands } from './commands/resync.js';
import { registerReparseCommand } from './commands/reparse.js';
import { registerStatusCommand } from './commands/status.js';
import { registerImportSeedCommand } from './commands/importSeed.js';
import { registerImportManualCommand } from './commands/importManual.js';
import { registerSpotcheckCommand } from './commands/spotcheckRun.js';
import { registerReconcileCommand } from './commands/reconcileRun.js';

const program = new Command();
program.name('medex-cli').description('MedEx scraper and canonical dataset CLI').version('0.1.0');

registerCrawlListingCommand(program);
registerCrawlDetailCommand(program);
registerCrawlGenericsCommand(program);
registerResyncCommands(program);
registerReparseCommand(program);
registerStatusCommand(program);
registerImportSeedCommand(program);
registerImportManualCommand(program);
registerSpotcheckCommand(program);
registerReconcileCommand(program);

program
  .parseAsync(process.argv)
  .then(() => {
    // The MySQL pool (and, for browser-driving commands, any lingering Playwright
    // handles) keep Node's event loop alive indefinitely otherwise — every command
    // finishing its work must force-exit rather than wait for a natural drain.
    process.exit(process.exitCode ?? 0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
