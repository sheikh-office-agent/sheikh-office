import { openDb } from '../src/db/index.js';
import { seedAll } from '../src/db/seed.js';

const db = await openDb();
const stats = await seedAll(db);
console.log(JSON.stringify(stats, null, 2));
await db.close();
