export interface FieldFailure {
  field: string;
  message: string;
}

export interface ParsedGenericLink {
  sourceId: string;
  name: string;
  sourceUrl: string;
}

export interface ParsedBrandDetail {
  name?: string;
  dosageForm?: string;
  strengthText?: string;
  manufacturerName?: string;
  packSize?: string;
  unitPrice?: number;
  mrpPrice?: number;
  drugClass?: string;
  generics: ParsedGenericLink[];
}

export interface ParsedGenericDetail {
  name?: string;
  drugClass?: string;
  monographUrl?: string;
}

export function extractField<T>(name: string, fn: () => T, failures: FieldFailure[]): T | undefined {
  try {
    const value = fn();
    if (value === '' || value == null || (typeof value === 'number' && Number.isNaN(value))) {
      return undefined;
    }
    return value;
  } catch (err) {
    failures.push({ field: name, message: err instanceof Error ? err.message : String(err) });
    return undefined;
  }
}
