import { eq } from 'drizzle-orm';
import { manufacturer } from '../db/schema.js';
import { normalizeName } from '../utils/normalize.js';
import type { DbOrTx } from '../db/types.js';

/** Find-or-create by normalized name. Never fuzzy-matched — exact normalized equality only. */
export async function upsertManufacturer(tx: DbOrTx, name: string): Promise<number> {
  const nameNorm = normalizeName(name);

  const existing = await tx.select().from(manufacturer).where(eq(manufacturer.nameNorm, nameNorm)).limit(1);
  if (existing[0]) {
    return existing[0].id;
  }

  const [result] = await tx.insert(manufacturer).values({ name: name.trim() });
  return result.insertId;
}
