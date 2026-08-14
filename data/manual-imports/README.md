# Manual import folder

Fallback data-collection path for when the automated scraper is blocked (MedEx's
Cloudflare protection can detect Playwright's automation signal even when a page loads
fine in a normal browser — see `docs/SPEC.md` "Open Risks"). A real, non-automated browser
passes MedEx's checks normally, so this lets a human browse pages and hand the HTML to the
same parser/upsert code the live scraper uses — same data quality, no automation involved.

## How to use it

1. In your **regular browser** (not the scraper's automated one), open a MedEx brand or
   generic page, e.g. `https://medex.com.bd/brands/13582/a-b1-100-mg-tablet`.
2. Save the page's HTML into this folder:
   - Easiest: right-click the page → **Save As** → choose **Webpage, HTML only** → save
     into this `data/manual-imports/` folder (any filename ending in `.html`).
   - Alternative: View Page Source (Ctrl+U), Select All, Copy, paste into a new `.html`
     file in this folder.
3. Repeat for as many pages as you want to add (brand pages and generic pages can be
   mixed freely — the import auto-detects which is which from the page's own metadata).
4. Run:
   ```
   npm run cli -- import manual data/manual-imports
   ```
5. Processed files move to `data/manual-imports/processed/` automatically, so re-running
   the command is always safe — it only picks up new files.

## What happens to the data

Every imported page goes through the exact same parser and the exact same idempotent
upsert (keyed on MedEx's own brand/generic ID) as the automated scraper — there is no
separate, lower-quality code path for manually-collected data.
