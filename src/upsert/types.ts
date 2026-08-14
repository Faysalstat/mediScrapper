export type DataSource = 'kaggle_seed' | 'medex_scrape';

export interface NormalizedComponent {
  genericName: string;
  genericSourceId?: string | null;
  genericSourceUrl?: string | null;
  genericDrugClassName?: string | null;
  strength?: string | null;
  sortOrder: number;
}

/** Shared shape built by both the live scraper (brandDetailParser) and the Kaggle importer. */
export interface NormalizedBrandRecord {
  sourceId?: string | null;
  name: string;
  strengthText?: string | null;
  dosageForm?: string | null;
  packSize?: string | null;
  manufacturerName?: string | null;
  mrpPrice?: number | null;
  unitPrice?: number | null;
  otcFlag?: boolean | null;
  sourceUrl?: string | null;
  components: NormalizedComponent[];
}

export interface UpsertBrandOptions {
  dataSource: DataSource;
  /** When true, the row is created as a not-yet-reconciled seed row (no source_id required). */
  isProvisional?: boolean;
}

export interface NormalizedGenericRecord {
  sourceId?: string | null;
  name: string;
  drugClassName?: string | null;
  monographUrl?: string | null;
}
