import * as cheerio from 'cheerio';

export interface ListingBrandLink {
  sourceId: string;
  name: string;
  sourceUrl: string;
  strengthText: string | null;
  manufacturerName: string | null;
}

const BRAND_PATH_RE = /^\/brands\/(\d+)\//;
const PAGE_PARAM_RE = /[?&]page=(\d+)/;

/**
 * Extracts brand id/name/url from a listing page by scanning `<a href="…/brands/{id}/…">`
 * links (absolute or relative — MedEx renders them absolute) rather than relying on
 * specific card CSS classes for identity, so it stays robust to styling/markup changes: it
 * only depends on MedEx's URL scheme, which is the one thing we already know is stable
 * (it's how detail pages are addressed, verified against the live site). Strength and
 * manufacturer are opportunistically read from `.brand-card__strength`/`.brand-card__company`
 * within the same `<a class="brand-card">` if present — best-effort only (unlike the
 * id/name/url, a missing/renamed class here just means those two fields come back null,
 * to be filled in later by the detail fetch; it never breaks discovery). No generic name
 * is captured here: `.brand-card__generic` is unlinked plain text with no source id, and
 * FR6 forbids linking generics by fuzzy name match — that still requires the detail page.
 */
export function extractListingBrandLinks(html: string, baseUrl: string): ListingBrandLink[] {
  const $ = cheerio.load(html);
  const seen = new Map<string, ListingBrandLink>();

  $('a[href*="/brands/"]').each((_, el) => {
    const href = $(el).attr('href');
    if (!href) return;
    let url: URL;
    try {
      url = new URL(href, baseUrl);
    } catch {
      return;
    }
    const match = BRAND_PATH_RE.exec(url.pathname);
    if (!match) return;
    const [, sourceId] = match;
    const name = $(el).find('.brand-card__name').first().text().trim() || $(el).text().trim();
    if (!name) return;
    if (!seen.has(sourceId!)) {
      const strengthText = $(el).find('.brand-card__strength').first().text().trim() || null;
      const manufacturerName = $(el).find('.brand-card__company').first().text().trim() || null;
      seen.set(sourceId!, { sourceId: sourceId!, name, sourceUrl: url.toString(), strengthText, manufacturerName });
    }
  });

  return [...seen.values()];
}

/**
 * Total page count for a listing letter, detected by scanning every pagination-style
 * link (`...&page=N`) present on the page and taking the max N — robust to pagination
 * widget markup changes since it only depends on the query-param scheme.
 */
export function extractTotalPages(html: string): number {
  const $ = cheerio.load(html);
  let maxPage = 1;

  $('a[href*="page="]').each((_, el) => {
    const href = $(el).attr('href');
    if (!href) return;
    const match = PAGE_PARAM_RE.exec(href);
    if (!match) return;
    const page = Number(match[1]);
    if (Number.isFinite(page) && page > maxPage) maxPage = page;
  });

  return maxPage;
}
