/** Mirrors the DB's generated `name_norm` columns (LOWER(TRIM(name))) so JS-side lookups agree with MySQL. */
export function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}
