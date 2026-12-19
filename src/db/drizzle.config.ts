import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config({ path: '.env.local' });
dotenv.config();

const sqlHost = process.env.SQL_MIGRATION_HOST || process.env.SQL_HOST;
const sqlDbName = process.env.SQL_DB_NAME;
const user = process.env.SQL_ADMIN_USER;
const password = process.env.SQL_ADMIN_PASSWORD;

const hasPostgres = Boolean(sqlHost && sqlDbName && user && password);

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  ...(hasPostgres
    ? {
        dbCredentials: {
          host: sqlHost!,
          user: user!,
          password: password!,
          database: sqlDbName!,
          ssl: process.env.SQL_SSL === 'true' ? 'require' : false,
        },
      }
    : {}),
  verbose: true,
});
