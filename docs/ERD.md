# Entity-Relationship Diagram

Visual companion to `docs/ARCHITECTURE.md` (full DDL/column definitions live there — this
file is the diagram + a short relationship legend, not a duplicate of the schema).

```mermaid
erDiagram
    MANUFACTURER ||--o{ BRAND : "makes"
    DRUG_CLASS ||--o{ GENERIC : "classifies"
    GENERIC ||--o{ BRAND_GENERIC_COMPONENT : "used in"
    BRAND ||--o{ BRAND_GENERIC_COMPONENT : "composed of"
    BRAND ||--o| BRAND : "superseded_by (self)"

    CRAWL_RUN ||--o{ LISTING_CRAWL_CURSOR : "tracks pagination"
    CRAWL_RUN ||--o{ BRAND_FETCH_QUEUE : "queues"
    CRAWL_RUN ||--o{ GENERIC_FETCH_QUEUE : "queues"
    CRAWL_RUN ||--o{ RAW_SNAPSHOT : "produces"
    CRAWL_RUN ||--o{ PARSE_FAILURE : "logs"

    BRAND ||--o{ BRAND_FETCH_QUEUE : "queued as"
    GENERIC ||--o{ GENERIC_FETCH_QUEUE : "queued as"
    BRAND ||--o{ RAW_SNAPSHOT : "snapshotted"
    BRAND ||--o{ PARSE_FAILURE : "failed on"
    RAW_SNAPSHOT ||--o{ PARSE_FAILURE : "caused"

    MANUFACTURER {
        int id PK
        string name
        string name_norm UK "generated: lower(trim(name))"
        enum priority_tier "standard | high"
        datetime created_at
        datetime updated_at
    }

    DRUG_CLASS {
        int id PK
        string name
        string name_norm UK "generated: lower(trim(name))"
    }

    GENERIC {
        int id PK
        string name
        string name_norm UK "generated: lower(trim(name))"
        int drug_class_id FK
        string monograph_url "best-effort, often null"
        string source_id UK "MedEx id, nullable"
        string source_url
        enum data_source "kaggle_seed | medex_scrape"
        datetime last_synced_at
        datetime next_refresh_due_at
        datetime created_at
        datetime updated_at
    }

    BRAND {
        int id PK
        string source_id UK "MedEx id, nullable-but-unique"
        enum data_source "kaggle_seed | medex_scrape"
        boolean is_provisional "true for unreconciled seed rows"
        string name
        string strength_text
        string dosage_form
        string pack_size
        int manufacturer_id FK
        decimal mrp_price "mapped from MedEx Strip Price"
        decimal unit_price "mapped from MedEx Unit Price"
        boolean otc_flag "unreliable to extract, usually null"
        string source_url
        boolean is_active "false once delisted, never deleted"
        int superseded_by_brand_id FK "self-ref, set by reconciliation"
        enum refresh_tier "standard | popular"
        datetime last_synced_at
        datetime next_refresh_due_at
        tinyint consecutive_failures
        datetime missing_from_listing_at
        tinyint missing_walk_count
        datetime first_seen_at
        datetime created_at
        datetime updated_at
    }

    BRAND_GENERIC_COMPONENT {
        int id PK
        int brand_id FK
        int generic_id FK
        string strength "per-component, null if ambiguous"
        tinyint sort_order
    }

    CRAWL_RUN {
        int id PK
        enum run_type "listing_discovery | detail_refresh_rolling | detail_refresh_manual | generic_refresh | seed_import | spot_check"
        enum status "running | paused_captcha | completed | completed_with_alert | failed | aborted"
        string triggered_by
        datetime started_at
        datetime finished_at
        int pages_fetched
        int brands_discovered
        int brands_created
        int brands_updated
        int brands_failed
        decimal failure_rate
        text notes
    }

    LISTING_CRAWL_CURSOR {
        int id PK
        int crawl_run_id FK
        char letter "a-z"
        int last_page_completed
        int total_pages
        enum status "pending | in_progress | done"
        datetime updated_at
    }

    BRAND_FETCH_QUEUE {
        int id PK
        int crawl_run_id FK
        int brand_id FK
        enum status "pending | in_progress | success | failed | skipped"
        tinyint attempts
        text last_error
        datetime queued_at
        datetime completed_at
    }

    GENERIC_FETCH_QUEUE {
        int id PK
        int crawl_run_id FK "provenance only, not scoping - see note"
        int generic_id FK
        enum status "pending | in_progress | success | failed | skipped"
        tinyint attempts
        text last_error
        datetime queued_at
        datetime completed_at
    }

    RAW_SNAPSHOT {
        int id PK
        int brand_id FK
        string brand_source_id
        enum snapshot_type "listing_page | brand_detail_page | generic_detail_page"
        enum storage_backend "filesystem | db"
        text file_path "gzip path under data/snapshots/"
        longtext content "only used if storage_backend=db"
        char content_hash "sha256"
        int http_status
        int crawl_run_id FK
        datetime fetched_at
    }

    PARSE_FAILURE {
        int id PK
        int brand_id FK
        string brand_source_id
        int crawl_run_id FK
        int raw_snapshot_id FK
        string field_name
        text error_message
        datetime occurred_at
    }
```

## Relationship notes

- **`brand.source_id` / `generic.source_id`** are nullable-but-unique (MySQL allows
  multiple `NULL`s under a unique index) — this is what lets Kaggle-seed rows exist before
  they're matched to a scraped counterpart. Brand identity is *never* matched on name.
- **`brand.superseded_by_brand_id`** is a self-referencing FK, set only by the one-time
  seed/scrape reconciliation pass (`reconcile run`) — an exact-match join, never fuzzy.
- **`brand_generic_component`** is the FR7 many-to-many junction, but in practice MedEx
  usually models a multi-ingredient combination as a single compound `generic` (e.g.
  "Vitamin B1, B6 & B12"), so most brands have exactly one row here rather than N.
- **`generic_fetch_queue.crawl_run_id`** is provenance-only (which run discovered the
  generic), *not* a selection scope — unlike `brand_fetch_queue`, any `crawl generics` run
  processes the whole global backlog regardless of which run enqueued each row. This was a
  bug during implementation (generics queued by a detail crawl were invisible to `crawl
  generics`, scoped to a different run id) — fixed before the full crawl ran.
- **`raw_snapshot`** and **`parse_failure`** both optionally link back to `crawl_run` and
  to a specific `brand` — this is what makes NFR5 (schema-drift tolerance) and NFR6
  (provenance) auditable: every failure and every fetched page traces back to exactly when
  and why it happened.
