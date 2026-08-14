import path from 'node:path';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../client.js';
import { rawSnapshot } from '../schema.js';
import { config } from '../../config/index.js';
import { gzipToFile, readGzipFile } from '../../utils/gzip.js';
import { sha256 } from '../../utils/hash.js';

export interface SaveSnapshotInput {
  brandId?: number | null;
  brandSourceId?: string | null;
  snapshotType: 'listing_page' | 'brand_detail_page' | 'generic_detail_page';
  html: string;
  httpStatus?: number | null;
  crawlRunId?: number | null;
}

/** Persists raw HTML to disk (gzip) with metadata + hash in MySQL, decoupled from normalized data (FR4). */
export async function saveSnapshot(input: SaveSnapshotInput): Promise<number> {
  const idPart = input.brandSourceId ?? 'unknown';
  const fileName = `${new Date().toISOString().replace(/[:.]/g, '-')}.html.gz`;
  const filePath = path.join(config.SNAPSHOT_DIR, idPart, fileName);

  gzipToFile(input.html, filePath);

  const [result] = await db.insert(rawSnapshot).values({
    brandId: input.brandId ?? null,
    brandSourceId: input.brandSourceId ?? null,
    snapshotType: input.snapshotType,
    storageBackend: 'filesystem',
    filePath,
    contentHash: sha256(input.html),
    httpStatus: input.httpStatus ?? null,
    crawlRunId: input.crawlRunId ?? null,
  });

  return result.insertId;
}

export async function findLatestSnapshot(brandSourceId: string, snapshotType: 'brand_detail_page' | 'generic_detail_page' = 'brand_detail_page') {
  const rows = await db
    .select()
    .from(rawSnapshot)
    .where(and(eq(rawSnapshot.brandSourceId, brandSourceId), eq(rawSnapshot.snapshotType, snapshotType)))
    .orderBy(desc(rawSnapshot.fetchedAt))
    .limit(1);
  return rows[0] ?? null;
}

export function loadSnapshotHtml(snapshot: { storageBackend: 'filesystem' | 'db'; filePath: string | null; content: string | null }): string {
  if (snapshot.storageBackend === 'filesystem') {
    if (!snapshot.filePath) throw new Error('Snapshot has storageBackend=filesystem but no filePath');
    return readGzipFile(snapshot.filePath);
  }
  if (!snapshot.content) throw new Error('Snapshot has storageBackend=db but no content');
  return snapshot.content;
}
