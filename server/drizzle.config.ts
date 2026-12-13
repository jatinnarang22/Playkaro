import { defineConfig } from 'drizzle-kit';

// `npm run db:generate` turns changes in src/db/schema.ts into a new SQL migration in ./drizzle.
// The server applies pending migrations on start, so nobody has to run them by hand.
// `npm run db:studio` opens a browser view of the tables.
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './drizzle',
  // Used by `npm run db:studio` to browse the data.
  dbCredentials: { url: '../data/playkaro.db' },
});
