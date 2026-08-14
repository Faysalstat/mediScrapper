import type { Command } from 'commander';
import { importManualFolder } from '../../importer/manualImport.js';

export function registerImportManualCommand(program: Command): void {
  const importCmd = program.commands.find((c) => c.name() === 'import') ?? program.command('import');

  importCmd
    .command('manual <folderPath>')
    .description(
      'Import manually-saved MedEx HTML pages (View Page Source / Save As from a real browser) — the fallback ingestion path when Playwright itself gets blocked. Auto-detects brand vs generic pages.',
    )
    .action(async (folderPath: string) => {
      const summary = await importManualFolder(folderPath);

      console.log(`Processed ${summary.processed} file(s):`);
      console.log(`  Brands imported: ${summary.brandsImported}`);
      console.log(`  Generics imported: ${summary.genericsImported}`);
      console.log(`  Failed: ${summary.failed}`);
      console.log(`  Skipped (unrecognized): ${summary.skipped}`);
      if (summary.errors.length > 0) {
        console.log('\nIssues:');
        for (const e of summary.errors) console.log(`  ${e.file}: ${e.message}`);
      }
      if (summary.processed > 0) {
        console.log(`\nProcessed files moved to ${folderPath}/processed/`);
      }
    });
}
