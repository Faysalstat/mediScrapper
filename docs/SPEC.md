# Product Spec

See `docs/ARCHITECTURE.md` for tech stack and schema. This file covers product context,
assumptions made without a firm answer, and open risks — read both before making design
changes.

## Context

Canonical, locally-owned MySQL dataset of Bangladeshi medicines (brands, generics,
manufacturers, drug classes, pricing), scraped from medex.com.bd, to eventually seed a
pharmacy POS catalog. This project's deliverable ends at the dataset — no POS code, no
API server, single operator, runs on the operator's own Windows machine.

### Scope

**In scope**: brand-level data (name, strength, dosage form, pack size, manufacturer,
generic composition, price, OTC flag), generic-level data (name, drug class, monograph
link), manufacturer names, combination-drug handling, incremental discovery of new brands,
periodic re-fetch of existing brands, raw-page provenance storage, crawl logging,
manual on-demand resync. Bootstrapped from an existing Kaggle CSV dataset (~21k+ brands)
so the catalog exists before the scraper is validated.

**Out of scope (v1)**: clinical content beyond drug class (pharmacology, dosage prose,
etc.), herbal/Ayurvedic/Unani/homeopathic catalogs, real-time price sync, any data source
other than MedEx, the POS application itself, multi-user/API access to this tool.

### Core flows

1. **Daily listing discovery** — walk MedEx's alphabetical brand listing pages, upsert a
   stub record for every brand ID found (new or existing).
2. **Rolling detail refresh** — fetch full detail pages for brands never yet fetched or due
   for refresh (monthly for most, weekly for a "popular" subset), parse into structured
   fields, upsert.
3. **Generic detail fetch** — resolve each generic's own MedEx page (linked from brand
   pages) to capture drug class and monograph link.
4. **Manual resync** — operator-triggered immediate re-fetch of one brand or every brand
   under one generic, for support/debugging.
5. **Kaggle bootstrap import** — one-time load of the seed CSVs into the same schema/write
   path the live scraper uses, to unblock downstream work before the scraper is trusted.
6. **Spot-check validation** — sample seed brands, re-fetch them live, diff field-by-field,
   produce a report; a human decides from that report when the scraper is trusted enough to
   become system-of-record.
7. **Seed/scrape reconciliation** — one-time pass, after the scraper is trusted and has
   completed a full crawl, that marks superseded Kaggle-seed rows once an exact-match
   scraped counterpart exists.
8. **CAPTCHA pause/resume** — any run that hits a Cloudflare challenge notifies the
   operator (Windows toast) and waits (bounded) to be solved and resumed, rather than
   crashing or hanging forever.

## Assumptions (no firm answer given — defaults used, flag if any should change)

- `drug_class` modeled as its own normalized table rather than a flat text column on
  `generic`.
- Raw HTML stored as gzip files on the filesystem (hash + metadata only in MySQL).
- Default refresh cadence: 30 days standard / 7 days popular tier — placeholders,
  env-tunable.
- "Popular" tier seeded from a manually curated top-manufacturer list — not yet chosen;
  needs a one-time data entry step before tiering has any effect.
- CAPTCHA bounded-wait timeout defaulted to 10 minutes.
- Brand deactivation thresholds: 3 consecutive fetch failures, or 2 consecutive missed
  listing walks.
- Reconciliation requires an exact match on normalized name + manufacturer + strength;
  ambiguous/zero matches are left for manual review, never auto-resolved.
- Spot-check promotion bar suggested at ≥95% field accuracy — a proposed number, not
  agreed.
- Kaggle CSV column shape is guessed/standard until real files are provided —
  `csvMappers/*.ts` will need rework once real files are in hand.
- `otc_flag` assumed unreliable to extract — confirmed against multiple real detail pages,
  no OTC/Rx badge exists on the page at all.
- Pack/price assumed single value per brand (flat `pack_size`/`unit_price`/`mrp_price`
  columns) — confirmed against several real detail pages, each shows exactly one
  Unit Price / Strip Price / pack-size combination.

## Corrections found once real pages were fetched (Phase 5 implementation)

These replace earlier assumptions/research that turned out not to match the live site:

- **No per-component "Composition" table.** Combination drugs are modeled by MedEx as a
  single compound generic entity with its own MedEx id (e.g. "Vitamin B1, B6 & B12" is one
  generic, not three) and one combined strength string (e.g. `100 mg+200 mg+200 mcg`). The
  parser mirrors whatever generic link(s) actually appear rather than splitting names or
  strengths — no heuristic string-splitting is attempted anywhere.
- **No "MRP" field exists.** Only "Unit Price" and "Strip Price" are shown.
  `brand.unit_price` ← Unit Price; `brand.mrp_price` ← Strip Price (closest real analog —
  the price printed on retail packaging).
- **Generic pages have no canonical monograph field.** `generic.monograph_url` is
  best-effort (checks for an "Innovator's Monograph" attachment link) and will be null for
  most generics — this is expected, not a bug.

## Open Risks

- CAPTCHA frequency at real crawl volume is unknown — could throttle throughput more than
  expected.
- Legal/ToS posture on scraping MedEx has not been reviewed.
- Cloudflare's bot detection can evolve beyond what a persistent headed context defeats
  today.
- Kaggle dataset column consistency/quality unverified until files are inspected.
- Reconciliation's strict exact-match rule could leave a large manual-review backlog if
  MedEx/Kaggle naming conventions diverge more than expected.
- Manufacturer name fragmentation (e.g. "X" vs "X Ltd.") isn't deduped beyond
  case/whitespace — acceptable for v1, may need an alias table later.
- "Respectful use" at 1–2 req/sec run continuously over months still adds up to
  significant cumulative volume against a site with no official API — no external
  confirmation this is acceptable.
- Scheduled runs depend on the operator's machine staying logged in overnight; if it's off
  or logged out, that run doesn't fire.
- No backup/disaster-recovery design for the MySQL database or snapshot files — a disk
  failure loses everything unless backed up separately.
- Single operator, single machine, no redundancy.
</content>
