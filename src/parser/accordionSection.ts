import type { CheerioAPI } from 'cheerio';
import { SELECTORS } from './selectors.js';

/**
 * MedEx renders content sections (Indications, Pharmacology, Therapeutic Class, ...) as
 * repeating `<h3 class="ac-header">{title}</h3><div class="ac-body">{content}</div>`
 * accordion pairs. This walks h3 headers by text match and returns the following .ac-body.
 */
export function extractAccordionSection($: CheerioAPI, headerText: string): string | undefined {
  let result: string | undefined;
  $(SELECTORS.accordionHeader).each((_, el) => {
    if (result) return;
    const text = $(el).text().trim();
    if (text.toLowerCase() === headerText.toLowerCase()) {
      // DOM shape: <div><div id="..."><h3 class="ac-header">Title</h3></div><div class="ac-body">...</div></div>
      // — the h3's header wrapper div and the .ac-body are siblings under a shared grandparent.
      const body = $(el).parent().parent().children(SELECTORS.accordionBody).first();
      const content = body.text().trim();
      if (content) result = content;
    }
  });
  return result;
}
