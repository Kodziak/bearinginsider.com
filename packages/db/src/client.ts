import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export function createDb(
  url = process.env.DATABASE_URL,
  max = 10,
  options: postgres.Options<Record<string, postgres.PostgresType>> = {},
) {
  if (!url) throw new Error('DATABASE_URL is not set');
  const client = postgres(url, { max, ...options });
  return Object.assign(drizzle({ client, schema, casing: 'snake_case' }), {
    $close: () => client.end(),
  });
}

export type Database = ReturnType<typeof createDb>;
