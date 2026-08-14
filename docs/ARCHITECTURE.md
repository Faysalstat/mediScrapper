# Architecture

Source of truth for technical design. Kept in sync with
`C:\Users\Faysal\.claude\plans\medicine-data-scraper-purring-snail.md`, which is the
authoritative implementation checklist. This file is the reference material a fresh
session (human or AI agent) should read first.

See also `docs/SPEC.md` for product context, assumptions, and open risks.

## Tech Stack

| Concern | Choice | Why |
|---|---|---|
| Language/runtime | Node.js LTS (v20+), TypeScript ^5.x | |
| Package manager | npm | zero-setup default |
| Dev execution | `tsx` | fast TS execution without a build step during development |
| Production/scheduled execution | compiled `dist/` via `tsc` | Task Scheduler shouldn't pay tsx startup cost or depend on dev tooling |
| Database | MySQL (local instance) | |
| DB access | Drizzle ORM (`drizzle-orm`/`drizzle-kit`) + `mysql2` driver | native `ON DUPLICATE KEY UPDATE` upsert maps directly onto FR6/NFR4's keyed-idempotency requirement; schema-as-TS-code lets scraper and importer share one schema and one upsert path with no codegen step |
| Browser automation | Playwright, `chrome` channel (installed Google Chrome, not bundled Chromium), `launchPersistentContext`, headed (not headless) | NFR1 bot resilience + manual CAPTCHA solving requires a real, visible browser |
| CLI framework | `commander` | FR9 manual triggers; scheduled tasks run through the same commands |
| Logging | `pino` + `pino-pretty` (dev) | structured logs, daily-rotating file in `logs/` |
| Desktop notifications | `node-notifier` | Windows toast alert when a run stalls on CAPTCHA |
| CSV parsing | `csv-parse` (streaming) | Kaggle importer, ~21k rows, streaming avoids loading it all in memory |
| Env/config validation | `zod` parsing `process.env` at startup | fail fast on missing/malformed config instead of failing mid-crawl |
| Testing | `vitest` | TS-native, fast, no separate ts-jest config |
| Scheduling trigger | Windows Task Scheduler, **"Run only when user is logged on"** | no always-on service; must be interactive session so the browser window can render for manual CAPTCHA solving |

## Environment / Config (`.env`)

```
DB_HOST=localhost
DB_PORT=3306
DB_USER=
DB_PASSWORD=
DB_NAME=medex_catalog

BROWSER_PROFILE_DIR=./data/browser-profile
SNAPSHOT_DIR=./data/snapshots

RATE_LIMIT_MIN_INTERVAL_MS=700
RATE_LIMIT_JITTER_MS=500

CAPTCHA_WAIT_TIMEOUT_MS=600000        # 10 minutes
FAILURE_RATE_ALERT_THRESHOLD=0.05     # 5%

REFRESH_INTERVAL_STANDARD_DAYS=30
REFRESH_INTERVAL_POPULAR_DAYS=7
BRAND_DEACTIVATE_AFTER_FAILURES=3
BRAND_DEACTIVATE_AFTER_MISSING_WALKS=2

LOG_LEVEL=info
LOG_DIR=./logs
```

`src/config/index.ts` parses this through a `zod` schema at process start; any missing
required var throws immediately rather than surfacing as a confusing runtime failure
mid-run.

## MedEx site structure (verified against the live site)

- Listing: `https://medex.com.bd/brands?alpha={a-z}&page={n}` — brand name, strength,
  generic/manufacturer as plain text only, no structured links. Good for ID discovery only.
- Detail: `https://medex.com.bd/brands/{numericId}/{slug}` — numeric ID is MedEx's stable
  source ID (slug can change, never key on it). Exposes brand name+form, strength, linked
  generic name(s), linked manufacturer, unit/strip pricing, Therapeutic Class. No reliable
  OTC/Rx badge found.
- Generic detail: `https://medex.com.bd/generics/{id}/{slug}` — confirmed to exist (linked
  from every brand page's generic name). Exposes name and Therapeutic Class; no canonical
  "monograph" field in practice (see correction below).
- **Correction vs. earlier assumption**: MedEx does **not** expose a separate per-component
  "Composition" table for combination drugs. A multi-ingredient brand (e.g. "3 Bion",
  strength `100 mg+200 mg+200 mcg`) links to a **single compound generic entity** with its
  own MedEx id (e.g. "Vitamin B1, B6 & B12", generic id 1135) — not N separate generic
  links. The parser mirrors whatever generic link(s) actually appear on the page rather
  than heuristically splitting compound names/strengths.
- **Correction vs. earlier assumption**: no field labeled "MRP" exists anywhere on the
  site. Only "Unit Price" (per single dosage unit) and "Strip Price" (per strip/pack — the
  price actually printed on retail packaging in Bangladesh) are shown. `brand.unit_price`
  is mapped from Unit Price; `brand.mrp_price` is mapped from Strip Price as the closest
  real analog.
- **Correction vs. earlier assumption**: generic detail pages have no canonical single
  "monograph" field. Brand pages sometimes show a dosage-form-specific "Innovator's
  Monograph" attachment link instead. `generic.monograph_url` is populated best-effort and
  will be null for most generics in practice.

## Database Schema

Schema lives as Drizzle table definitions in `src/db/schema.ts` (source of truth);
`drizzle-kit` generates SQL migrations from it into `src/db/migrations/`. DDL below is the
target shape.

```sql
CREATE TABLE manufacturer (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name          VARCHAR(255) NOT NULL,
  name_norm     VARCHAR(255) GENERATED ALWAYS AS (LOWER(TRIM(name))) STORED,
  priority_tier ENUM('standard','high') NOT NULL DEFAULT 'standard',
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_manufacturer_name_norm (name_norm)
);

CREATE TABLE drug_class (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(255) NOT NULL,
  name_norm  VARCHAR(255) GENERATED ALWAYS AS (LOWER(TRIM(name))) STORED,
  UNIQUE KEY uq_drug_class_name_norm (name_norm)
);

CREATE TABLE generic (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name            VARCHAR(255) NOT NULL,
  name_norm       VARCHAR(255) GENERATED ALWAYS AS (LOWER(TRIM(name))) STORED,
  drug_class_id   INT UNSIGNED NULL,
  monograph_url   TEXT NULL,
  source_id       VARCHAR(64) NULL,
  source_url      TEXT NULL,
  data_source     ENUM('kaggle_seed','medex_scrape') NOT NULL DEFAULT 'medex_scrape',
  last_synced_at  DATETIME NULL,
  next_refresh_due_at DATETIME NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_generic_name_norm (name_norm),
  UNIQUE KEY uq_generic_source_id (source_id),
  FOREIGN KEY (drug_class_id) REFERENCES drug_class(id)
);

CREATE TABLE brand (
  id                     INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  source_id              VARCHAR(64) NULL,
  data_source            ENUM('kaggle_seed','medex_scrape') NOT NULL DEFAULT 'medex_scrape',
  is_provisional         BOOLEAN NOT NULL DEFAULT FALSE,
  name                   VARCHAR(255) NOT NULL,
  strength_text          VARCHAR(150) NULL,
  dosage_form            VARCHAR(100) NULL,
  pack_size              VARCHAR(150) NULL,
  manufacturer_id        INT UNSIGNED NULL,
  manufacturer_name      VARCHAR(255) NULL,
  mrp_price              DECIMAL(10,2) NULL,
  unit_price             DECIMAL(10,2) NULL,
  otc_flag               BOOLEAN NULL,
  source_url             TEXT NULL,
  is_active              BOOLEAN NOT NULL DEFAULT TRUE,
  superseded_by_brand_id INT UNSIGNED NULL,
  refresh_tier           ENUM('standard','popular') NOT NULL DEFAULT 'standard',
  last_synced_at         DATETIME NULL,
  next_refresh_due_at    DATETIME NULL,
  consecutive_failures   TINYINT UNSIGNED NOT NULL DEFAULT 0,
  missing_from_listing_at DATETIME NULL,
  missing_walk_count     TINYINT UNSIGNED NOT NULL DEFAULT 0,
  first_seen_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_brand_source_id (source_id),
  KEY idx_brand_next_refresh (next_refresh_due_at),
  KEY idx_brand_manufacturer (manufacturer_id),
  FOREIGN KEY (manufacturer_id) REFERENCES manufacturer(id),
  FOREIGN KEY (superseded_by_brand_id) REFERENCES brand(id)
);

CREATE TABLE brand_generic_component (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  brand_id    INT UNSIGNED NOT NULL,
  generic_id  INT UNSIGNED NOT NULL,
  strength    VARCHAR(100) NULL,
  sort_order  TINYINT UNSIGNED NOT NULL DEFAULT 0,
  UNIQUE KEY uq_brand_generic (brand_id, generic_id),
  FOREIGN KEY (brand_id) REFERENCES brand(id) ON DELETE CASCADE,
  FOREIGN KEY (generic_id) REFERENCES generic(id)
);

CREATE TABLE crawl_run (
  id                 INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  run_type           ENUM('listing_discovery','detail_refresh_rolling','detail_refresh_manual','generic_refresh','seed_import') NOT NULL,
  status             ENUM('running','paused_captcha','completed','completed_with_alert','failed','aborted') NOT NULL DEFAULT 'running',
  triggered_by       VARCHAR(100) NULL,
  started_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at        DATETIME NULL,
  pages_fetched      INT UNSIGNED NOT NULL DEFAULT 0,
  brands_discovered  INT UNSIGNED NOT NULL DEFAULT 0,
  brands_created     INT UNSIGNED NOT NULL DEFAULT 0,
  brands_updated     INT UNSIGNED NOT NULL DEFAULT 0,
  brands_failed      INT UNSIGNED NOT NULL DEFAULT 0,
  failure_rate       DECIMAL(5,2) NULL,
  notes              TEXT NULL
);

CREATE TABLE listing_crawl_cursor (
  id                   INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  crawl_run_id         INT UNSIGNED NOT NULL,
  letter               CHAR(1) NOT NULL,
  last_page_completed  INT UNSIGNED NOT NULL DEFAULT 0,
  total_pages          INT UNSIGNED NULL,
  status               ENUM('pending','in_progress','done') NOT NULL DEFAULT 'pending',
  updated_at           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_run_letter (crawl_run_id, letter),
  FOREIGN KEY (crawl_run_id) REFERENCES crawl_run(id)
);

CREATE TABLE brand_fetch_queue (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  crawl_run_id   INT UNSIGNED NOT NULL,
  brand_id       INT UNSIGNED NOT NULL,
  status         ENUM('pending','in_progress','success','failed','skipped') NOT NULL DEFAULT 'pending',
  attempts       TINYINT UNSIGNED NOT NULL DEFAULT 0,
  last_error     TEXT NULL,
  queued_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at   DATETIME NULL,
  UNIQUE KEY uq_run_brand (crawl_run_id, brand_id),
  FOREIGN KEY (crawl_run_id) REFERENCES crawl_run(id),
  FOREIGN KEY (brand_id) REFERENCES brand(id)
);

CREATE TABLE generic_fetch_queue (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  crawl_run_id   INT UNSIGNED NOT NULL,
  generic_id     INT UNSIGNED NOT NULL,
  status         ENUM('pending','in_progress','success','failed','skipped') NOT NULL DEFAULT 'pending',
  attempts       TINYINT UNSIGNED NOT NULL DEFAULT 0,
  last_error     TEXT NULL,
  queued_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at   DATETIME NULL,
  UNIQUE KEY uq_run_generic (crawl_run_id, generic_id),
  FOREIGN KEY (crawl_run_id) REFERENCES crawl_run(id),
  FOREIGN KEY (generic_id) REFERENCES generic(id)
);

CREATE TABLE raw_snapshot (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  brand_id        INT UNSIGNED NULL,
  brand_source_id VARCHAR(64) NULL,
  snapshot_type   ENUM('listing_page','brand_detail_page','generic_detail_page') NOT NULL,
  storage_backend ENUM('filesystem','db') NOT NULL DEFAULT 'filesystem',
  file_path       TEXT NULL,
  content         LONGTEXT NULL,
  content_hash    CHAR(64) NOT NULL,
  http_status     INT NULL,
  crawl_run_id    INT UNSIGNED NULL,
  fetched_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_snapshot_brand_source (brand_source_id, fetched_at),
  FOREIGN KEY (brand_id) REFERENCES brand(id),
  FOREIGN KEY (crawl_run_id) REFERENCES crawl_run(id)
);

CREATE TABLE parse_failure (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  brand_id        INT UNSIGNED NULL,
  brand_source_id VARCHAR(64) NULL,
  crawl_run_id    INT UNSIGNED NULL,
  raw_snapshot_id INT UNSIGNED NULL,
  field_name      VARCHAR(100) NOT NULL,
  error_message   TEXT NOT NULL,
  occurred_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (crawl_run_id) REFERENCES crawl_run(id),
  FOREIGN KEY (raw_snapshot_id) REFERENCES raw_snapshot(id)
);
```

Notes: `brand.source_id` and `generic.source_id` are nullable-but-unique — MySQL allows
multiple `NULL`s under a unique index, which is what lets Kaggle-seed rows exist before
reconciliation. `name_norm` columns are `LOWER(TRIM(name))` generated columns, used only
for manufacturer/generic dedup — never for brand identity (FR6 forbids fuzzy brand
matching).

## Project Structure

```
medicine-scraper/
  package.json  tsconfig.json  .env.example  .gitignore  drizzle.config.ts  vitest.config.ts
  docs/
    ARCHITECTURE.md  SPEC.md
  src/
    config/
      index.ts            # zod-validated env config
      constants.ts
    db/
      client.ts             # drizzle mysql2 pool singleton
      schema.ts               # table definitions — source of truth
      migrations/
      queries/
        generic.ts  manufacturer.ts  brand.ts  brandGenericComponent.ts
        crawlRun.ts  rawSnapshot.ts  parseFailure.ts  fetchQueue.ts
    upsert/
      types.ts               # NormalizedBrandRecord, NormalizedGenericRecord
      upsertBrand.ts           # single write path for brand/manufacturer/components
      upsertGeneric.ts
      upsertManufacturer.ts
    scraper/
      browser.ts               # persistent context bootstrap (headed)
      rateLimiter.ts             # NFR2 throttle + jitter
      captchaGate.ts               # detect/notify/bounded-wait/resume
      listingWalker.ts               # FR1
      detailFetcher.ts                 # FR2, brand refresh orchestration
      genericFetcher.ts                  # generic page refresh orchestration
      lifecycle.ts                        # brand deactivation rules
    parser/
      selectors.ts               # centralized CSS selectors
      brandDetailParser.ts         # FR3, per-field try/catch
      genericPageParser.ts
      __fixtures__/                 # saved HTML samples for tests
    importer/
      kaggleImporter.ts
      csvMappers/
        medicineMapper.ts  genericMapper.ts  manufacturerMapper.ts  drugClassMapper.ts
      spotCheck.ts
      reconcile.ts               # seed/scrape reconciliation pass
    scheduler/
      setup/
        register-tasks.ps1        # Task Scheduler registration script (not auto-run)
      tasks/
        dailyListingCrawl.ts  rollingDetailRefresh.ts
    cli/
      index.ts
      commands/
        crawlListing.ts  crawlDetail.ts  crawlGenerics.ts
        resyncBrand.ts  resyncGeneric.ts  reparse.ts
        importSeed.ts  spotcheckRun.ts  reconcileRun.ts  status.ts
    logging/
      logger.ts  alerts.ts          # pino + node-notifier AlertSink
    utils/
      jitter.ts  normalize.ts  gzip.ts  hash.ts
  scripts/
    migrate.ts
  data/
    seed/                    # Kaggle CSVs (gitignored)
    browser-profile/           # Playwright persistent context (gitignored)
    snapshots/                   # raw HTML, gzip
  logs/
```

## Key design decisions

- **Idempotency**: `upsertBrand()` is the *only* function permitted to write to
  `brand`/`brand_generic_component`. It keys strictly on `brand.source_id` via
  `ON DUPLICATE KEY UPDATE` — never fuzzy name matching (FR6).
- **`brand.manufacturer_name`**: denormalized copy of `manufacturer.name`, written
  alongside `manufacturer_id` by `upsertBrand()` (same `COALESCE(new, existing)` treatment
  as the other detail fields). Exists so `brand` rows carry a flat, join-free manufacturer
  name for direct consumption; `manufacturer_id` remains the source of truth for dedup.
- **Resumability**: a run's progress lives in `listing_crawl_cursor`/`brand_fetch_queue`/
  `generic_fetch_queue` rows, not in process memory. Starting a run type that already has
  a `status='running'` (or `'paused_captcha'`) `crawl_run` resumes it instead of starting
  fresh.
- **Schema drift tolerance**: every parsed field is wrapped in its own try/catch
  (`extractField`). One broken selector logs to `parse_failure` and leaves that field
  undefined — it never aborts the whole page or run.
- **CAPTCHA handling**: headed persistent browser context, bounded-wait poll (default 10
  min) with a Windows toast notification, then a clean self-pause (not a crash, not an
  infinite hang) if unsolved in time. Task Scheduler entries **must** run in the
  interactive logged-on session — a non-interactive session has no desktop for the browser
  window to render to, making manual solving impossible regardless of the timeout logic.
  - **Known limitation, confirmed in practice**: MedEx's Turnstile challenge never actually
    offers a checkbox inside a Playwright-driven window — it detects the CDP automation
    signal (independent of which Chromium-family browser is behind it — tried both Edge and
    Chrome) and sits on "Verifying..." forever. There is nothing to solve there, manually or
    otherwise. The fix is `npm run solve-captcha` (`scripts/solveCaptcha.ts`), which launches
    a genuinely non-automated instance of the *same browser* `browser.ts` uses (currently
    Chrome, via `channel: 'chrome'` — keep these two in sync when changing one) against the
    same `BROWSER_PROFILE_DIR`. Solving it there writes a `cf_clearance` cookie into the
    shared profile, which the automated session then reuses — matching browser family
    matters here since a User-Agent mismatch between the solving session and the automated
    one is itself a signal Cloudflare can key on. The cookie's effective lifetime has been
    inconsistent in practice (well under the nominal multi-hour Cloudflare default at times),
    so treat re-running this as routine, not exceptional.
- **Brand lifecycle**: `is_active` flips to `false` after `BRAND_DEACTIVATE_AFTER_FAILURES`
  consecutive fetch failures (404/410), or after `BRAND_DEACTIVATE_AFTER_MISSING_WALKS`
  consecutive listing walks that don't re-discover a previously known brand. Never deleted.
- **Seed/scrape convergence**: the Kaggle importer and the live scraper both build the same
  `NormalizedBrandRecord` and call the same `upsertBrand()` — one write path, two
  producers. Reconciliation (superseding seed rows once a scraped counterpart exists)
  requires an **exact** match on normalized name + manufacturer + strength; anything
  ambiguous is left for manual review, never guessed.
</content>
