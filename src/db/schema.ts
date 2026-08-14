import { sql } from 'drizzle-orm';
import {
  mysqlTable,
  int,
  tinyint,
  varchar,
  text,
  longtext,
  char,
  boolean,
  decimal,
  datetime,
  timestamp,
  mysqlEnum,
  uniqueIndex,
  index,
  type AnyMySqlColumn,
} from 'drizzle-orm/mysql-core';

// ---------------------------------------------------------------------------
// Core catalog tables
// ---------------------------------------------------------------------------

export const manufacturer = mysqlTable(
  'manufacturer',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    name: varchar('name', { length: 255 }).notNull(),
    nameNorm: varchar('name_norm', { length: 255 })
      .notNull()
      .generatedAlwaysAs(sql`(lower(trim(\`name\`)))`, { mode: 'stored' }),
    priorityTier: mysqlEnum('priority_tier', ['standard', 'high']).notNull().default('standard'),
    createdAt: datetime('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    nameNormUnique: uniqueIndex('uq_manufacturer_name_norm').on(table.nameNorm),
  }),
);

export const drugClass = mysqlTable(
  'drug_class',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    name: varchar('name', { length: 255 }).notNull(),
    nameNorm: varchar('name_norm', { length: 255 })
      .notNull()
      .generatedAlwaysAs(sql`(lower(trim(\`name\`)))`, { mode: 'stored' }),
  },
  (table) => ({
    nameNormUnique: uniqueIndex('uq_drug_class_name_norm').on(table.nameNorm),
  }),
);

export const dataSourceEnum = ['kaggle_seed', 'medex_scrape'] as const;

export const generic = mysqlTable(
  'generic',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    name: varchar('name', { length: 255 }).notNull(),
    nameNorm: varchar('name_norm', { length: 255 })
      .notNull()
      .generatedAlwaysAs(sql`(lower(trim(\`name\`)))`, { mode: 'stored' }),
    drugClassId: int('drug_class_id', { unsigned: true }).references(() => drugClass.id),
    monographUrl: text('monograph_url'),
    sourceId: varchar('source_id', { length: 64 }),
    sourceUrl: text('source_url'),
    dataSource: mysqlEnum('data_source', dataSourceEnum).notNull().default('medex_scrape'),
    lastSyncedAt: datetime('last_synced_at'),
    nextRefreshDueAt: datetime('next_refresh_due_at'),
    createdAt: datetime('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    nameNormUnique: uniqueIndex('uq_generic_name_norm').on(table.nameNorm),
    sourceIdUnique: uniqueIndex('uq_generic_source_id').on(table.sourceId),
  }),
);

export const brand = mysqlTable(
  'brand',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    sourceId: varchar('source_id', { length: 64 }),
    dataSource: mysqlEnum('data_source', dataSourceEnum).notNull().default('medex_scrape'),
    isProvisional: boolean('is_provisional').notNull().default(false),
    name: varchar('name', { length: 255 }).notNull(),
    strengthText: varchar('strength_text', { length: 150 }),
    dosageForm: varchar('dosage_form', { length: 100 }),
    packSize: varchar('pack_size', { length: 150 }),
    manufacturerId: int('manufacturer_id', { unsigned: true }).references(() => manufacturer.id),
    manufacturerName: varchar('manufacturer_name', { length: 255 }),
    mrpPrice: decimal('mrp_price', { precision: 10, scale: 2 }),
    unitPrice: decimal('unit_price', { precision: 10, scale: 2 }),
    otcFlag: boolean('otc_flag'),
    sourceUrl: text('source_url'),
    isActive: boolean('is_active').notNull().default(true),
    supersededByBrandId: int('superseded_by_brand_id', { unsigned: true }).references(
      (): AnyMySqlColumn => brand.id,
    ),
    refreshTier: mysqlEnum('refresh_tier', ['standard', 'popular']).notNull().default('standard'),
    lastSyncedAt: datetime('last_synced_at'),
    nextRefreshDueAt: datetime('next_refresh_due_at'),
    consecutiveFailures: tinyint('consecutive_failures', { unsigned: true }).notNull().default(0),
    missingFromListingAt: datetime('missing_from_listing_at'),
    missingWalkCount: tinyint('missing_walk_count', { unsigned: true }).notNull().default(0),
    firstSeenAt: datetime('first_seen_at').notNull().default(sql`CURRENT_TIMESTAMP`),
    createdAt: datetime('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    sourceIdUnique: uniqueIndex('uq_brand_source_id').on(table.sourceId),
    nextRefreshIdx: index('idx_brand_next_refresh').on(table.nextRefreshDueAt),
    manufacturerIdx: index('idx_brand_manufacturer').on(table.manufacturerId),
  }),
);

export const brandGenericComponent = mysqlTable(
  'brand_generic_component',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    brandId: int('brand_id', { unsigned: true })
      .notNull()
      .references(() => brand.id, { onDelete: 'cascade' }),
    genericId: int('generic_id', { unsigned: true })
      .notNull()
      .references(() => generic.id),
    strength: varchar('strength', { length: 100 }),
    sortOrder: tinyint('sort_order', { unsigned: true }).notNull().default(0),
  },
  (table) => ({
    brandGenericUnique: uniqueIndex('uq_brand_generic').on(table.brandId, table.genericId),
  }),
);

// ---------------------------------------------------------------------------
// Operational / provenance tables
// ---------------------------------------------------------------------------

export const crawlRunTypeEnum = [
  'listing_discovery',
  'detail_refresh_rolling',
  'detail_refresh_manual',
  'generic_refresh',
  'seed_import',
  'spot_check',
] as const;

export const crawlRunStatusEnum = [
  'running',
  'paused_captcha',
  'completed',
  'completed_with_alert',
  'failed',
  'aborted',
] as const;

export const crawlRun = mysqlTable('crawl_run', {
  id: int('id', { unsigned: true }).autoincrement().primaryKey(),
  runType: mysqlEnum('run_type', crawlRunTypeEnum).notNull(),
  status: mysqlEnum('status', crawlRunStatusEnum).notNull().default('running'),
  triggeredBy: varchar('triggered_by', { length: 100 }),
  startedAt: datetime('started_at').notNull().default(sql`CURRENT_TIMESTAMP`),
  finishedAt: datetime('finished_at'),
  pagesFetched: int('pages_fetched', { unsigned: true }).notNull().default(0),
  brandsDiscovered: int('brands_discovered', { unsigned: true }).notNull().default(0),
  brandsCreated: int('brands_created', { unsigned: true }).notNull().default(0),
  brandsUpdated: int('brands_updated', { unsigned: true }).notNull().default(0),
  brandsFailed: int('brands_failed', { unsigned: true }).notNull().default(0),
  failureRate: decimal('failure_rate', { precision: 5, scale: 2 }),
  notes: text('notes'),
});

export const listingCrawlCursor = mysqlTable(
  'listing_crawl_cursor',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    crawlRunId: int('crawl_run_id', { unsigned: true })
      .notNull()
      .references(() => crawlRun.id),
    letter: char('letter', { length: 1 }).notNull(),
    lastPageCompleted: int('last_page_completed', { unsigned: true }).notNull().default(0),
    totalPages: int('total_pages', { unsigned: true }),
    status: mysqlEnum('status', ['pending', 'in_progress', 'done']).notNull().default('pending'),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    runLetterUnique: uniqueIndex('uq_run_letter').on(table.crawlRunId, table.letter),
  }),
);

const fetchQueueStatusEnum = ['pending', 'in_progress', 'success', 'failed', 'skipped'] as const;

export const brandFetchQueue = mysqlTable(
  'brand_fetch_queue',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    crawlRunId: int('crawl_run_id', { unsigned: true })
      .notNull()
      .references(() => crawlRun.id),
    brandId: int('brand_id', { unsigned: true })
      .notNull()
      .references(() => brand.id),
    status: mysqlEnum('status', fetchQueueStatusEnum).notNull().default('pending'),
    attempts: tinyint('attempts', { unsigned: true }).notNull().default(0),
    lastError: text('last_error'),
    queuedAt: datetime('queued_at').notNull().default(sql`CURRENT_TIMESTAMP`),
    completedAt: datetime('completed_at'),
  },
  (table) => ({
    runBrandUnique: uniqueIndex('uq_run_brand').on(table.crawlRunId, table.brandId),
  }),
);

export const genericFetchQueue = mysqlTable(
  'generic_fetch_queue',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    crawlRunId: int('crawl_run_id', { unsigned: true })
      .notNull()
      .references(() => crawlRun.id),
    genericId: int('generic_id', { unsigned: true })
      .notNull()
      .references(() => generic.id),
    status: mysqlEnum('status', fetchQueueStatusEnum).notNull().default('pending'),
    attempts: tinyint('attempts', { unsigned: true }).notNull().default(0),
    lastError: text('last_error'),
    queuedAt: datetime('queued_at').notNull().default(sql`CURRENT_TIMESTAMP`),
    completedAt: datetime('completed_at'),
  },
  (table) => ({
    runGenericUnique: uniqueIndex('uq_run_generic').on(table.crawlRunId, table.genericId),
  }),
);

export const rawSnapshot = mysqlTable(
  'raw_snapshot',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    brandId: int('brand_id', { unsigned: true }).references(() => brand.id),
    brandSourceId: varchar('brand_source_id', { length: 64 }),
    snapshotType: mysqlEnum('snapshot_type', [
      'listing_page',
      'brand_detail_page',
      'generic_detail_page',
    ]).notNull(),
    storageBackend: mysqlEnum('storage_backend', ['filesystem', 'db']).notNull().default('filesystem'),
    filePath: text('file_path'),
    content: longtext('content'),
    contentHash: char('content_hash', { length: 64 }).notNull(),
    httpStatus: int('http_status'),
    crawlRunId: int('crawl_run_id', { unsigned: true }).references(() => crawlRun.id),
    fetchedAt: datetime('fetched_at').notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    brandSourceIdx: index('idx_snapshot_brand_source').on(table.brandSourceId, table.fetchedAt),
  }),
);

export const parseFailure = mysqlTable('parse_failure', {
  id: int('id', { unsigned: true }).autoincrement().primaryKey(),
  brandId: int('brand_id', { unsigned: true }).references(() => brand.id),
  brandSourceId: varchar('brand_source_id', { length: 64 }),
  crawlRunId: int('crawl_run_id', { unsigned: true }).references(() => crawlRun.id),
  rawSnapshotId: int('raw_snapshot_id', { unsigned: true }).references(() => rawSnapshot.id),
  fieldName: varchar('field_name', { length: 100 }).notNull(),
  errorMessage: text('error_message').notNull(),
  occurredAt: datetime('occurred_at').notNull().default(sql`CURRENT_TIMESTAMP`),
});
