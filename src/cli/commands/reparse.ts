import type { Command } from 'commander';
import { parseBrandDetail } from '../../parser/brandDetailParser.js';
import { upsertBrand } from '../../upsert/upsertBrand.js';
import { getBrandBySourceId } from '../../db/queries/brand.js';
import { findLatestSnapshot, loadSnapshotHtml } from '../../db/queries/rawSnapshot.js';
import { recordParseFailures, findDistinctBrandSourceIdsWithFailures } from '../../db/queries/parseFailure.js';

async function reparseOne(sourceId: string): Promise<'success' | 'no_snapshot' | 'parse_failed'> {
  const snapshot = await findLatestSnapshot(sourceId, 'brand_detail_page');
  if (!snapshot) return 'no_snapshot';

  const html = loadSnapshotHtml(snapshot);
  const { record, failures } = parseBrandDetail(html);

  const brandRow = await getBrandBySourceId(sourceId);
  await recordParseFailures({
    brandId: brandRow?.id ?? null,
    brandSourceId: sourceId,
    rawSnapshotId: snapshot.id,
    failures,
  });

  if (!record.name || !brandRow?.sourceUrl) return 'parse_failed';

  const components = record.generics.map((g, i) => ({
    genericName: g.name,
    genericSourceId: g.sourceId,
    genericSourceUrl: g.sourceUrl,
    strength: record.generics.length === 1 ? (record.strengthText ?? null) : null,
    sortOrder: i,
  }));

  await upsertBrand(
    {
      sourceId,
      name: record.name,
      strengthText: record.strengthText ?? null,
      dosageForm: record.dosageForm ?? null,
      packSize: record.packSize ?? null,
      manufacturerName: record.manufacturerName ?? null,
      mrpPrice: record.mrpPrice ?? null,
      unitPrice: record.unitPrice ?? null,
      otcFlag: null,
      sourceUrl: brandRow.sourceUrl,
      components,
    },
    { dataSource: 'medex_scrape' },
  );

  return 'success';
}

export function registerReparseCommand(program: Command): void {
  program
    .command('reparse [sourceId]')
    .description('Re-run the parser against a stored raw_snapshot and re-upsert — no network call')
    .option('--all-failed', 'Reparse every brand with a recorded parse_failure instead of a single source ID')
    .action(async (sourceId: string | undefined, opts: { allFailed?: boolean }) => {
      const targets = opts.allFailed ? await findDistinctBrandSourceIdsWithFailures() : sourceId ? [sourceId] : [];

      if (targets.length === 0) {
        console.error('Provide a sourceId or pass --all-failed.');
        process.exitCode = 1;
        return;
      }

      let success = 0;
      let noSnapshot = 0;
      let failed = 0;
      for (const id of targets) {
        const result = await reparseOne(id);
        if (result === 'success') success += 1;
        else if (result === 'no_snapshot') noSnapshot += 1;
        else failed += 1;
      }

      console.log(`Reparsed ${targets.length} brand(s): ${success} succeeded, ${failed} still failed, ${noSnapshot} had no stored snapshot.`);
    });
}
