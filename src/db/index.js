// طبقة قاعدة البيانات: PGlite محليًا (Postgres مدمج)، أو PostgreSQL حقيقي عبر DATABASE_URL.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SCHEMA_PATH = path.join(here, 'schema.sql');

let db = null;
let driver = null;

export async function openDb() {
  if (db) return db;
  if (process.env.DATABASE_URL) {
    const { default: pg } = await import('pg');
    const url = process.env.DATABASE_URL;
    const needsSsl = /sslmode=require|neon\.tech|supabase\.co|render\.com/.test(url);
    const pool = new pg.Pool({ connectionString: url, ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}) });
    driver = 'postgres';
    db = {
      driver,
      async query(sql, params = []) {
        const res = await pool.query(sql, params);
        return { rows: res.rows };
      },
      async exec(sql) { await pool.query(sql); },
      async transaction(fn) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const tx = {
            async query(sql, params = []) { const r = await client.query(sql, params); return { rows: r.rows }; },
            async exec(sql) { await client.query(sql); },
          };
          const out = await fn(tx);
          await client.query('COMMIT');
          return out;
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      },
      async close() { await pool.end(); },
    };
    return db;
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = process.env.PGLITE_DIR || path.join(process.cwd(), 'data', 'pglite');
  const pg = new PGlite(dir);
  await pg.waitReady;
  driver = 'pglite';
  db = {
    driver,
    async query(sql, params = []) { return pg.query(sql, params); },
    async exec(sql) { await pg.exec(sql); },
    async transaction(fn) {
      return pg.transaction(async (t) => {
        const tx = {
          async query(sql, params = []) { return t.query(sql, params); },
          async exec(sql) { return t.exec(sql); },
        };
        return fn(tx);
      });
    },
    async close() { await pg.close(); },
  };
  return db;
}

export function schemaSql() {
  return readFileSync(SCHEMA_PATH, 'utf8');
}

export async function resetSchema(database) {
  const d = database || (await openDb());
  await d.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await d.exec(schemaSql());
}
