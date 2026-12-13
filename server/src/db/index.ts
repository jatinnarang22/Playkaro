import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { DB_FILE, MIGRATIONS_DIR } from '../config.js';
import * as schema from './schema.js';

fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });

const sqlite = new Database(DB_FILE);
sqlite.pragma('journal_mode = WAL'); // readers don't block the writer
sqlite.pragma('foreign_keys = ON');

export const db = drizzle({ client: sqlite, schema });

/** Apply any migrations in server/drizzle that this database hasn't seen yet. */
export function runMigrations(): void {
  migrate(db, { migrationsFolder: MIGRATIONS_DIR });
}

export function closeDb(): void {
  sqlite.close();
}

export { schema };
