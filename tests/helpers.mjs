import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDb, resetSchema } from '../src/db/index.js';
import { importSnapshot, readSnapshot } from '../src/quran/adapter.js';
import { hashPassword } from '../src/auth/passwords.js';

export async function freshDb() {
  process.env.PGLITE_DIR = mkdtempSync(path.join(tmpdir(), 'sheikh-test-'));
  const db = await openDb();
  await resetSchema(db);
  await importSnapshot(db, readSnapshot());
  return db;
}

export async function fixture(db) {
  const user = async (username, role, dept = null) => (await db.query(
    'INSERT INTO users (username, password_hash, full_name, role_code, department) VALUES ($1,$2,$3,$4,$5) RETURNING *',
    [username, hashPassword('Test@1234'), username, role, dept])).rows[0];
  const manager = await user('manager', 'general_manager');
  const uA = await user('sheikh_a', 'sheikh', 'men');
  const uB = await user('sheikh_b', 'sheikh', 'men');
  const tA = (await db.query(`INSERT INTO teachers (employee_no, user_id, department, hired_at) VALUES ('TEA-9001',$1,'men','2025-01-01') RETURNING *`, [uA.id])).rows[0];
  const tB = (await db.query(`INSERT INTO teachers (employee_no, user_id, department, hired_at) VALUES ('TEA-9002',$1,'men','2025-01-01') RETURNING *`, [uB.id])).rows[0];
  const group = async (code, teacher) => {
    const g = (await db.query('INSERT INTO groups (code, name, department) VALUES ($1,$2,\'men\') RETURNING *', [code, code])).rows[0];
    await db.query('INSERT INTO group_supervisions (group_id, teacher_id, started_at, created_by) VALUES ($1,$2,\'2025-01-01\',$3)', [g.id, teacher.id, manager.id]);
    return g;
  };
  const gA = await group('GRP-A', tA);
  const gB = await group('GRP-B', tB);
  const student = async (fileNo, group) => {
    const s = (await db.query(
      `INSERT INTO students (file_no, full_name, department, enrolled_at) VALUES ($1,$1,'men','2025-01-01') RETURNING *`, [fileNo])).rows[0];
    await db.query(`INSERT INTO student_memberships_placeholder`).catch(() => {});
    await db.query(`INSERT INTO student_group_memberships (student_id, group_id, membership_type, started_at) VALUES ($1,$2,'primary','2025-01-01')`, [s.id, group.id]);
    return s;
  };
  const sA = await student('STU-9001', gA);
  const sB = await student('STU-9002', gB);
  const words = async (verseKey, last = false) => (await db.query(
    `SELECT w.id, w.position FROM quran_words w JOIN quran_verses v ON v.id=w.verse_id WHERE v.verse_key=$1 ORDER BY w.word_index ${last ? 'DESC' : 'ASC'} LIMIT 1`,
    [verseKey])).rows[0];
  const session = (await db.query(
    `INSERT INTO sessions (group_id, scheduled_date, primary_teacher_id, status, created_by) VALUES ($1, current_date, $2, 'scheduled', $3) RETURNING *`,
    [gA.id, tA.id, uA.id])).rows[0];
  return { manager, uA, uB, tA, tB, gA, gB, sA, sB, session, words };
}
