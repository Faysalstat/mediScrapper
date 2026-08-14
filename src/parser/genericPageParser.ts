import * as cheerio from 'cheerio';
import { GENERIC_HEADING, THERAPEUTIC_CLASS_HEADER } from './selectors.js';
import { extractAccordionSection } from './accordionSection.js';
import { extractField, type FieldFailure, type ParsedGenericDetail } from './types.js';

/**
 * Parses a MedEx generic detail page. Note: unlike brand pages (which sometimes show an
 * "Innovator's Monograph" attachment link, dosage-form-specific), the generic page itself
 * exposes no canonical single "monograph" field in practice — monographUrl is best-effort
 * and will be null for most generics. See docs/SPEC.md assumptions for this correction
 * vs. the original FR3 expectation.
 */
export function parseGenericDetail(html: string): { record: ParsedGenericDetail; failures: FieldFailure[] } {
  const $ = cheerio.load(html);
  const failures: FieldFailure[] = [];

  const name = extractField('name', () => $(GENERIC_HEADING).first().text().trim(), failures);

  const drugClass = extractField(
    'drugClass',
    () => extractAccordionSection($, THERAPEUTIC_CLASS_HEADER),
    failures,
  );

  const monographUrl = extractField(
    'monographUrl',
    () => {
      const link = $('a[href*="/attachments/"]').filter((_, el) => /monograph/i.test($(el).attr('title') ?? '')).first();
      return link.attr('href') || undefined;
    },
    failures,
  );

  return { record: { name, drugClass, monographUrl }, failures };
}
