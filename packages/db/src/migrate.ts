import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDb } from './client';

const db = createDb(process.env.DATABASE_URL, 1);
await migrate(db, { migrationsFolder: new URL('../drizzle', import.meta.url).pathname });
await db.$close();
console.error('migrations applied');
