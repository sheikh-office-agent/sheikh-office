// لوحة الحفظ: الرصيد والمستويات وسجل الحركات وإلغاء اعتماد مع إعادة حساب.
import { recomputeStudentProgress } from '../domain/progress.js';
import { LEVELS, levelName } from '../domain/levels.js';
import { writeAudit } from '../domain/audit.js';
import { conflict, notFound, forbidden } from './errors.js';

const ADMIN = ['general_manager', 'assistant_manager'];

export async function progressOverview(q) {
  const students = (await q.query(
    `SELECT s.id, s.file_no, s.full_name, s.status,
            COALESCE(p.juz_completed, 0) AS juz_completed,
            p.level_code, p.frontier_verse, COALESCE(p.verses_covered, 0) AS verses_covered,
            (SELECT string_agg(DISTINCT COALESCE(g.name, g.code), ' · ')
               FROM student_group_memberships m JOIN groups g ON g.id = m.group_id
              WHERE m.student_id = s.id AND m.ended_at IS NULL) AS groups,
            (SELECT count(*)::int FROM progress_entries e WHERE e.student_id = s.id AND e.status = 'active') AS entries
       FROM students s LEFT JOIN student_progress p ON p.student_id = s.id
      WHERE s.status <> 'archived'
      ORDER BY COALESCE(p.juz_completed, 0) DESC, s.full_name`,
  )).rows;

  const entries = (await q.query(
    `SELECT e.id, e.start_word_position, e.end_word_position, e.status, e.created_at,
            st.full_name AS student_name, st.file_no, u.full_name AS actor_name,
            r.scope_start_verse_key, r.scope_end_verse_key, r.type, r.score, r.result
       FROM progress_entries e
       JOIN students st ON st.id = e.student_id
       JOIN users u ON u.id = e.approved_by
       JOIN recitation_sessions r ON r.id = e.recitation_session_id
      ORDER BY e.created_at DESC, e.id DESC LIMIT 20`,
  )).rows;

  const ledger = (await q.query(
    `SELECT l.id, l.entry_type, l.amount_juz, l.created_at, l.note, st.full_name AS student_name, u.full_name AS actor_name
       FROM progress_ledger l JOIN students st ON st.id = l.student_id JOIN users u ON u.id = l.actor_id
      ORDER BY l.created_at DESC, l.id DESC LIMIT 20`,
  )).rows;

  const levelHistory = (await q.query(
    `SELECT h.id, h.from_level, h.to_level, h.juz_at_transition, h.reason, h.created_at, st.full_name AS student_name
       FROM student_level_history h JOIN students st ON st.id = h.student_id
      ORDER BY h.created_at DESC, h.id DESC LIMIT 20`,
  )).rows;

  const byLevel = LEVELS.map((l) => ({
    ...l,
    count: students.filter((s) => s.level_code === l.code).length,
  }));
  const totals = {
    students: students.length,
    under: students.filter((s) => !s.level_code).length,
    juz: students.reduce((n, s) => n + Number(s.juz_completed || 0), 0),
  };
  return { students, entries, ledger, levelHistory, byLevel, totals };
}

/** إلغاء اعتماد حفظ: بيقفل الحركة ويعيد حساب الرصيد والمستوى ويكتب الفرق في الدفتر. */
export async function cancelProgressEntry(q, { entryId, actor, req }) {
  if (!ADMIN.includes(actor.role_code)) throw forbidden('إلغاء اعتماد حفظ للإدارة بس.');
  const entry = (await q.query('SELECT * FROM progress_entries WHERE id = $1 FOR UPDATE', [entryId])).rows[0];
  if (!entry) throw notFound('الاعتماد مش موجود.');
  if (entry.status !== 'active') throw conflict('الاعتماد ده ملغي خلاص.');

  const before = (await q.query('SELECT juz_completed FROM student_progress WHERE student_id = $1', [entry.student_id])).rows[0];
  const beforeJuz = Number(before?.juz_completed ?? 0);

  await q.query(`UPDATE progress_entries SET status = 'cancelled' WHERE id = $1`, [entry.id]);
  const progress = await recomputeStudentProgress(q, entry.student_id, { actor, reason: 'إلغاء اعتماد حفظ', req });
  const delta = progress.juzCompleted - beforeJuz;
  await q.query(
    `INSERT INTO progress_ledger (student_id, entry_type, amount_juz, reference_entry_id, actor_id, note)
     VALUES ($1,'correction',$2,$3,$4,$5)`,
    [entry.student_id, delta, entry.id, actor.id, 'إلغاء اعتماد حفظ وإعادة حساب'],
  );
  await writeAudit(q, {
    actor, action: 'progress.cancelled', entityType: 'progress_entry', entityId: entry.id,
    oldValues: { status: 'active', juz: beforeJuz },
    newValues: { status: 'cancelled', juz: progress.juzCompleted, level: progress.levelCode },
    reason: 'إلغاء اعتماد حفظ', req,
  });
  return { progress, delta };
}

export { levelName };
