// النسخ الاحتياطي: نسخة JSON مضغوطة لكل الجداول غير القرآنية، ببصمة (checksum) واختبار استعادة.
// جداول القرآن مش بتتنسخ هنا لأنها بتتبني من ملف المصدر ببصمة معروفة (quran_sources.checksum).
import { gzipSync, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';

const SKIP = new Set(['backups', 'quran_surahs', 'quran_verses', 'quran_words', 'quran_refresh_runs']);

export async function tableList(q) {
  const { rows } = await q.query(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`,
  );
  return rows.map((r) => r.table_name).filter((t) => !SKIP.has(t));
}

function digest(payload) {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export async function createSnapshot(q, { actor = null, kind = 'manual' } = {}) {
  const tables = await tableList(q);
  const payload = {};
  let rowsCount = 0;
  for (const t of tables) {
    const { rows } = await q.query(`SELECT * FROM ${t}`);
    payload[t] = rows;
    rowsCount += rows.length;
  }
  const quran = (await q.query('SELECT checksum FROM quran_sources ORDER BY imported_at DESC LIMIT 1')).rows[0];
  const checksum = digest(payload);
  const gz = gzipSync(Buffer.from(JSON.stringify(payload)), { level: 6 }).toString('base64');
  const { rows } = await q.query(
    `INSERT INTO backups (kind, taken_by, tables_count, rows_count, checksum, quran_checksum, payload_gz)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, taken_at, checksum`,
    [kind, actor?.id ?? null, tables.length, rowsCount, checksum, quran?.checksum ?? null, gz],
  );
  return { id: rows[0].id, takenAt: rows[0].taken_at, tables: tables.length, rows: rowsCount, checksum, quranChecksum: quran?.checksum ?? null };
}

export async function listSnapshots(q, limit = 20) {
  return (await q.query(
    `SELECT b.id, b.taken_at, b.kind, b.tables_count, b.rows_count, b.checksum, b.verified_at, b.verify_note,
            u.full_name AS taken_by_name
       FROM backups b LEFT JOIN users u ON u.id = b.taken_by
      ORDER BY b.taken_at DESC LIMIT $1`, [limit])).rows;
}

export function decodeSnapshot(row) {
  return JSON.parse(gunzipSync(Buffer.from(row.payload_gz, 'base64')).toString('utf8'));
}

/** اختبار استعادة: بيفك النسخة ويتأكد إن محتواها سليم ويقارن أعداد الصفوف بالحالي. */
export async function verifySnapshot(q, id) {
  const row = (await q.query('SELECT * FROM backups WHERE id = $1', [id])).rows[0];
  if (!row) throw new Error('النسخة مش موجودة.');
  let payload;
  try {
    payload = decodeSnapshot(row);
  } catch {
    await q.query(`UPDATE backups SET verified_at = now(), verify_note = $1 WHERE id = $2`, ['النسخة مش قابلة للفك', id]);
    return { ok: false, note: 'النسخة مش قابلة للفك' };
  }
  const checksum = digest(payload);
  const tables = Object.keys(payload);
  const current = {};
  for (const t of tables) {
    try {
      current[t] = (await q.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n;
    } catch {
      current[t] = -1;
    }
  }
  const drift = tables
    .map((t) => ({ table: t, snapshot: payload[t].length, now: current[t] }))
    .filter((d) => d.now !== d.snapshot);
  const ok = checksum === row.checksum;
  const note = ok
    ? `البصمة سليمة · ${tables.length} جدول · ${row.rows_count} صف${drift.length ? ` · ${drift.length} جدول اتغير عدده من وقت النسخة` : ''}`
    : 'البصمة مختلفة عن المسجّل';
  await q.query('UPDATE backups SET verified_at = now(), verify_note = $1 WHERE id = $2', [note, id]);
  return { ok, note, checksum, tables: tables.length, drift: drift.slice(0, 8) };
}

/** نسخة يومية: بتتعمل أول مرة في اليوم لو مفيش نسخة يومية النهارده. */
export async function ensureDailySnapshot(q) {
  const today = (await q.query(`SELECT count(*)::int AS n FROM backups WHERE kind = 'daily' AND taken_at::date = current_date`)).rows[0].n;
  if (today > 0) return null;
  return createSnapshot(q, { actor: null, kind: 'daily' });
}
