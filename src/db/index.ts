import fs from 'node:fs';
import path from 'node:path';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { PGlite } from '@electric-sql/pglite';
import { Pool } from 'pg';
import * as schema from './schema.ts';

type AppDb = NodePgDatabase<typeof schema>;

declare global {
  var _postgresPool: Pool | undefined;
  var _pgliteClient: PGlite | undefined;
  var _pgliteReady: Promise<void> | undefined;
}

/** Postgres pool singleton */
const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      ssl: process.env.SQL_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
      max: Number(process.env.SQL_POOL_MAX) || 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const GATED_METHODS = new Set<PropertyKey>(['query', 'exec', 'transaction']);

/** Whether a process id is still running */
const isProcessAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Claims the on-disk data dir for this process, or returns null if another live process owns it */
const claimDataDir = (dataDir: string): string | null => {
  const lockFile = `${dataDir}.lock`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(lockFile, String(process.pid), { flag: 'wx' });
      process.once('exit', () => {
        try {
          if (fs.readFileSync(lockFile, 'utf8') === String(process.pid)) fs.unlinkSync(lockFile);
        } catch {}
      });
      return dataDir;
    } catch {
      const owner = Number(fs.readFileSync(lockFile, 'utf8'));
      if (owner === process.pid) return dataDir;
      if (owner && isProcessAlive(owner)) return null;
      fs.rmSync(lockFile, { force: true });
    }
  }
  return null;
};

/** Picks the PGlite data location: explicit env, the shared on-disk dir, or memory for secondary processes */
const resolveDataDir = (): string => {
  if (process.env.PGLITE_DATA_DIR) return process.env.PGLITE_DATA_DIR;
  const onDisk = claimDataDir(path.join(process.cwd(), '.pglite'));
  return onDisk ?? 'memory://';
};

/** Embedded PGlite database used when no Postgres host is configured */
const createPgliteDb = (): AppDb => {
  const getClient = async (): Promise<PGlite> => {
    if (!global._pgliteClient) {
      global._pgliteClient = new PGlite(resolveDataDir());
    }
    if (!global._pgliteReady) {
      global._pgliteReady = migratePglite(drizzlePglite({ client: global._pgliteClient }), {
        migrationsFolder: path.join(process.cwd(), 'drizzle'),
      });
      global._pgliteReady.catch((err) => console.error('Embedded database init failed:', err));
    }
    await global._pgliteReady;
    return global._pgliteClient;
  };
  const lazyClient = new Proxy({} as PGlite, {
    get(_target, prop) {
      if (!GATED_METHODS.has(prop)) return undefined;
      return async (...args: unknown[]) => {
        const client = await getClient();
        const method = Reflect.get(client, prop) as (...a: unknown[]) => unknown;
        return method.apply(client, args);
      };
    },
  });
  return drizzlePglite({ client: lazyClient, schema }) as unknown as AppDb;
};

export const usingEmbeddedDb = !process.env.SQL_HOST;

export const db: AppDb = usingEmbeddedDb ? createPgliteDb() : drizzlePg(createPool(), { schema });
