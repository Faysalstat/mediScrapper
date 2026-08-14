import * as cheerio from 'cheerio';
import { MEDEX_BASE_URL } from '../config/constants.js';
import { SELECTORS, THERAPEUTIC_CLASS_HEADER } from './selectors.js';
import { extractAccordionSection } from './accordionSection.js';
import { extractField, type FieldFailure, type ParsedBrandDetail, type ParsedGenericLink } from './types.js';

const GENERIC_HREF_RE = /\/generics\/(\d+)\//;
const PRICE_RE = (label: string) => new RegExp(`${label}:\\s*[^\\d]*([\\d,]+\\.?\\d*)`, 'i');
const PACK_SIZE_RE = /\(([^:]+):/;

function parsePrice(text: string, label: 'Unit Price' | 'Strip Price'): number | undefined {
  const match = PRICE_RE(label).exec(text);
  if (!match?.[1]) return undefined;
  const value = Number(match[1].replace(/,/g, ''));
  return Number.isFinite(value) ? value : undefined;
}

/**
 * Parses a MedEx brand detail page. Every field is independently try/caught (NFR5) — one
 * broken selector never aborts the rest of the page; failures are returned for logging to
 * parse_failure, not thrown.
 */
export function parseBrandDetail(html: string): { record: ParsedBrandDetail; failures: FieldFailure[] } {
  const $ = cheerio.load(html);
  const failures: FieldFailure[] = [];

  const name = extractField(
    'name',
    () => $(SELECTORS.brandNameHeading).clone().children().remove().end().text().trim(),
    failures,
  );

  const dosageForm = extractField('dosageForm', () => $(SELECTORS.dosageFormSmall).first().text().trim(), failures);

  const strengthText = extractField('strengthText', () => $(SELECTORS.strengthDiv).first().text().trim(), failures);

  const manufacturerName = extractField(
    'manufacturerName',
    () => $(SELECTORS.manufacturerLink).first().text().trim(),
    failures,
  );

  const generics = extractField<ParsedGenericLink[]>(
    'generics',
    () => {
      const links: ParsedGenericLink[] = [];
      $(SELECTORS.genericNameLink).each((_, el) => {
        const href = $(el).attr('href');
        const text = $(el).text().trim();
        const match = href ? GENERIC_HREF_RE.exec(href) : null;
        if (match?.[1] && text && href) {
          links.push({ sourceId: match[1], name: text, sourceUrl: new URL(href, MEDEX_BASE_URL).toString() });
        }
      });
      return links;
    },
    failures,
  );

  // MedEx exposes "Unit Price" (per single dosage unit) and "Strip Price" (per strip/pack —
  // the price actually printed on retail packaging in Bangladesh). No field labeled "MRP"
  // exists on the page, so mrpPrice is mapped from Strip Price as the closest real analog;
  // unitPrice maps directly from Unit Price. See docs/SPEC.md assumptions.
  const packageText = extractField('packageText', () => $(SELECTORS.packageContainer).first().text(), failures);

  const unitPrice = packageText
    ? extractField('unitPrice', () => parsePrice(packageText, 'Unit Price'), failures)
    : undefined;
  const mrpPrice = packageText
    ? extractField('mrpPrice', () => parsePrice(packageText, 'Strip Price'), failures)
    : undefined;

  const packSize = extractField(
    'packSize',
    () => {
      const text = $(SELECTORS.packSizeInfo).first().text().trim();
      const match = PACK_SIZE_RE.exec(text);
      return match?.[1]?.trim();
    },
    failures,
  );

  const drugClass = extractField(
    'drugClass',
    () => extractAccordionSection($, THERAPEUTIC_CLASS_HEADER),
    failures,
  );

  return {
    record: {
      name,
      dosageForm,
      strengthText,
      manufacturerName,
      packSize,
      unitPrice,
      mrpPrice,
      drugClass,
      generics: generics ?? [],
    },
    failures,
  };
}
