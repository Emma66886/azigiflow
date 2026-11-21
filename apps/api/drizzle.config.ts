import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/infrastructure/database/schema/index.ts',
  out: './database/migrations',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'postgres://aggiflow:aggiflow@localhost:5432/aggiflow',
  },
  strict: true,
});
