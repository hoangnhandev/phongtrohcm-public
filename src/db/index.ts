import { drizzle } from 'drizzle-orm/d1';
import * as schema from './schema';

export type Database = ReturnType<typeof createDb>;

/** Create a Drizzle D1 client bound to the full schema. */
export function createDb(d1: D1Database) {
  return drizzle(d1, { schema });
}

export * from './schema';
