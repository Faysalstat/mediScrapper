import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractListingBrandLinks, extractTotalPages } from './listingPageParser.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => fs.readFileSync(path.join(dirname, '__fixtures__', name), 'utf-8');

describe('listingPageParser', () => {
  it('extracts brand links from a listing page', () => {
    const links = extractListingBrandLinks(fixture('listing-page.html'), 'https://medex.com.bd');
    expect(links.length).toBeGreaterThan(0);
    const abion = links.find((l) => l.sourceId === '13582');
    expect(abion).toBeDefined();
    expect(abion?.name).toBe('A-B1');
    expect(abion?.sourceUrl).toContain('/brands/13582/');
    expect(abion?.strengthText).toBe('100 mg');
    expect(abion?.manufacturerName).toBe('ACME Laboratories Ltd.');
  });

  it('detects total pages from pagination links', () => {
    const totalPages = extractTotalPages(fixture('listing-page.html'));
    expect(totalPages).toBe(79);
  });
});
