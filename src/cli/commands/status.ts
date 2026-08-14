import type { Command } from 'commander';
import { and, desc, eq, isNull, lte, or, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { brand, crawlRun } from '../../db/schema.js';

export function registerStatusCommand(program: Command): void {
  program
    .command('status')
    .description('Recent crawl runs, backlog size, and failure rates')
    .option('--last <n>', 'Number of recent crawl runs to show', '10')
    .option('--unmatched-seed', 'List provisional Kaggle-seed brands not yet reconciled against a scraped counterpart')
    .action(async (opts: { last: string; unmatchedSeed?: boolean }) => {
      const runs = await db.select().from(crawlRun).orderBy(desc(crawlRun.id)).limit(Number(opts.last));

      console.log(`\nLast ${runs.length} crawl run(s):`);
      for (const run of runs) {
        console.log(
          `  #${run.id} [${run.runType}] ${run.status} — pages=${run.pagesFetched} discovered=${run.brandsDiscovered} created=${run.brandsCreated} updated=${run.brandsUpdated} failed=${run.brandsFailed} failureRate=${run.failureRate ?? 'n/a'} started=${run.startedAt.toISOString()}`,
        );
      }

      const backlogRows = await db
        .select({ backlog: sql<number>`count(*)` })
        .from(brand)
        .where(
          and(
            eq(brand.isActive, true),
            sql`${brand.sourceId} IS NOT NULL`,
            or(isNull(brand.nextRefreshDueAt), lte(brand.nextRefreshDueAt, new Date())),
          ),
        );
      console.log(`\nBrands due for detail refresh right now: ${backlogRows[0]?.backlog ?? 0}`);

      if (opts.unmatchedSeed) {
        const unmatched = await db
          .select({ id: brand.id, name: brand.name, strengthText: brand.strengthText })
          .from(brand)
          .where(and(eq(brand.dataSource, 'kaggle_seed'), eq(brand.isProvisional, true), eq(brand.isActive, true)));
        console.log(`\nUnmatched Kaggle-seed brands (${unmatched.length}):`);
        for (const row of unmatched.slice(0, 50)) {
          console.log(`  #${row.id} ${row.name} (${row.strengthText ?? 'no strength'})`);
        }
        if (unmatched.length > 50) console.log(`  ...and ${unmatched.length - 50} more`);
      }
    });
}
