import { isNotNull } from 'drizzle-orm';
import { db } from '../client.js';
import { parseFailure } from '../schema.js';
import type { FieldFailure } from '../../parser/types.js';

export interface RecordParseFailuresInput {
  brandId?: number | null;
  brandSourceId?: string | null;
  crawlRunId?: number | null;
  rawSnapshotId?: number | null;
  failures: FieldFailure[];
}

export async function findDistinctBrandSourceIdsWithFailures(): Promise<string[]> {
  const rows = await db
    .selectDistinct({ brandSourceId: parseFailure.brandSourceId })
    .from(parseFailure)
    .where(isNotNull(parseFailure.brandSourceId));
  return rows.map((r) => r.brandSourceId).filter((id): id is string => id != null);
}

export async function recordParseFailures(input: RecordParseFailuresInput): Promise<void> {
  if (input.failures.length === 0) return;
  await db.insert(parseFailure).values(
    input.failures.map((f) => ({
      brandId: input.brandId ?? null,
      brandSourceId: input.brandSourceId ?? null,
      crawlRunId: input.crawlRunId ?? null,
      rawSnapshotId: input.rawSnapshotId ?? null,
      fieldName: f.field,
      errorMessage: f.message,
    })),
  );
}
