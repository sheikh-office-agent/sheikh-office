import { rmSync } from 'node:fs';
import path from 'node:path';
import { openDb, resetSchema } from '../src/db/index.js';

const dir = process.env.PGLITE_DIR || path.join(process.cwd(), 'data', 'pglite');
if (!process.env.DATABASE_URL) {
  for (const f of ['', '-wal', '-shm']) {
    try { rmSync(dir + f, { recursive: true, force: true }); } catch {}
  }
}
const db = await openDb();
await resetSchema(db);
console.log('schema created');
await db.close();
