import type { MySql2Database } from 'drizzle-orm/mysql2';
import type * as schema from './schema.js';

export type Db = MySql2Database<typeof schema>;

/** Accepts either the pooled db handle or a transaction handle inside db.transaction(). */
export type DbOrTx = Db | Parameters<Parameters<Db['transaction']>[0]>[0];
