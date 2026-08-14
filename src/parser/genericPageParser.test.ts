import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGenericDetail } from './genericPageParser.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => fs.readFileSync(path.join(dirname, '__fixtures__', name), 'utf-8');

describe('parseGenericDetail', () => {
  it('parses a generic detail page', () => {
    const { record, failures } = parseGenericDetail(fixture('generic-detail.html'));
    expect(failures).toEqual([]);
    expect(record.name).toBe('Conventional Calcium + Vitamin D3');
    expect(record.drugClass).toBe('Specific mineral & vitamin combined preparations');
    // monographUrl is best-effort and legitimately absent on most generic pages — see
    // parser doc comment; this fixture has none, which is the common case, not a bug.
    expect(record.monographUrl).toBeUndefined();
  });
});
