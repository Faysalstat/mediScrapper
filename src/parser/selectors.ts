/**
 * Centralized selectors for MedEx brand/generic detail pages, built from real fetched
 * samples (see scripts/dev-fetch-samples.ts). Ground-truth correction vs. earlier
 * assumptions: MedEx does NOT expose a separate per-component "Composition" table for
 * combination drugs — a multi-ingredient brand links to a single compound generic entity
 * (e.g. "Vitamin B1, B6 & B12", one MedEx generic id) with one combined strength string
 * (e.g. "100 mg+200 mg+200 mcg"). The parser mirrors whatever generic link(s) actually
 * appear rather than heuristically splitting names/strengths — see brandDetailParser.ts.
 */
export const SELECTORS = {
  brandHeaderContainer: '.brand-header',
  brandNameHeading: 'h1.page-heading-1-l.brand',
  dosageFormSmall: 'h1.page-heading-1-l.brand small[title="Dosage Form"]',
  genericNameLink: '.brand-header div[title="Generic Name"] a',
  strengthDiv: '.brand-header div[title="Strength"]',
  manufacturerLink: '.brand-header div[title="Manufactured by"] a.calm-link',
  packageContainer: '.package-container',
  packSizeInfo: '.package-container .pack-size-info',
  accordionHeader: 'h3.ac-header',
  accordionBody: '.ac-body',
} as const;

export const THERAPEUTIC_CLASS_HEADER = 'Therapeutic Class';

export const GENERIC_HEADING = 'h1.page-heading-1-l';
