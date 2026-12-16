import { writeAudit } from '../domain/audit.js';
import { checkContiguity, recomputeStudentProgress } from '../domain/progress.js';
import { conflict, forbidden, invalid, notFound } from './errors.js';

export const ERROR_TYPES = [
  { code: 'hifz', name: 'حفظ' },
  { code: 'tajweed', name: 'تجويد' },
  { code: 'tashkeel', name: 'تشكيل أو نطق' },
  { code: 'hesitation', name: 'تردد أو تلعثم' },
  { code: 'verse_order', name: 'ترتيب آيات' },
  { code: 'other', name: 'أخرى' },
];

export async function wordRange(q, startWordId, endWordId) {
  const { rows } = await q.query(
    `SELECT w.id, w.position, w.verse_id, v.verse_key
       FROM quran_words w JOIN quran_verses v ON v.id = w.verse_id
      WHERE w.id = ANY($1::text[])`,
    [[startWordId, endWordId]],
  );
  const start = rows.find((r) => r.id === startWordId);
  const end = rows.find((r) => r.id === endWordId);
  if (!start || !end) throw invalid('الكلمة المختارة مش موجودة في النص.');
  const [s, e] = Number(start.position) <= Number(end.position) ? [start, end] : [end, start];
  return { startPos: Number(s.position), endPos: Number(e.position), startVerse: s.verse_key, endVerse: e.verse_key };
}

export async function saveDraft(q, { studentId, groupId, sessionId, teacherId, actor, type, startWordId, endWordId, score, result, note, errors = [], req }) {
  if (!['new_memorization', 'review'].includes(type)) throw invalid('نوع التسميع لازم يكون حفظ جديد أو مراجعة.');
  const range = await wordRange(q, startWordId, endWordId);
  const existing = (await q.query(
    `SELECT * FROM recitation_sessions WHERE student_id = $1 AND session_id = $2 AND status = 'draft' ORDER BY created_at DESC LIMIT 1`,
    [studentId, sessionId],
  )).rows[0];

  let id;
  if (existing) {
    await q.query(
      `UPDATE recitation_sessions SET type=$1, scope_start_word_id=$2, scope_end_word_id=$3, scope_start_verse_key=$4,
         scope_end_verse_key=$5, score=$6, result=$7, note=$8, updated_at=now() WHERE id=$9`,
      [type, startWordId, endWordId, range.startVerse, range.endVerse, score ?? null, result ?? null, note ?? null, existing.id],
    );
    id = existing.id;
    await q.query('DELETE FROM recitation_errors WHERE recitation_session_id = $1', [id]);
  } else {
    const { rows } = await q.query(
      `INSERT INTO recitation_sessions (student_id, group_id, session_id, teacher_id, type, scope_start_word_id, scope_end_word_id,
         scope_start_verse_key, scope_end_verse_key, score, result, note, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'draft') RETURNING id`,
      [studentId, groupId, sessionId, teacherId, type, startWordId, endWordId, range.startVerse, range.endVerse, score ?? null, result ?? null, note ?? null],
    );
    id = rows[0].id;
  }
  for (const err of errors) {
    await q.query(
      `INSERT INTO recitation_errors (recitation_session_id, word_id, error_type, note, created_by) VALUES ($1,$2,$3,$4,$5)`,
      [id, err.wordId, err.type, err.note ?? null, actor.id],
    );
  }
  await writeAudit(q, { actor, action: existing ? 'recitation.draft_updated' : 'recitation.draft_created', entityType: 'recitation_session', entityId: id,
    newValues: { type, scope: `${range.startVerse} → ${range.endVerse}`, errors: errors.length, score, result }, req });
  return { id, range };
}

export async function approveRecitation(q, { recitationId, actor, req }) {
  const rec = (await q.query('SELECT * FROM recitation_sessions WHERE id = $1 FOR UPDATE', [recitationId])).rows[0];
  if (!rec) throw notFound('جلسة التسميع مش موجودة.');
  if (rec.status !== 'draft') throw conflict('الجلسة دي معتمدة خلاص.');
  if (rec.score == null || !rec.result) throw conflict('مينفعش تعتمد جلسة من غير درجة ونتيجة.');

  const s = (await q.query('SELECT position FROM quran_words WHERE id = $1', [rec.scope_start_word_id])).rows[0];
  const e = (await q.query('SELECT position FROM quran_words WHERE id = $1', [rec.scope_end_word_id])).rows[0];
  const startPos = Number(s.position);
  const endPos = Number(e.position);

  if (rec.type === 'new_memorization') {
    const check = await checkContiguity(q, rec.student_id, startPos, endPos);
    if (!check.ok) throw conflict(check.message);
  }

  const before = (await q.query('SELECT juz_completed FROM student_progress WHERE student_id = $1', [rec.student_id])).rows[0];
  const beforeJuz = Number(before?.juz_completed ?? 0);

  await q.query(`UPDATE recitation_sessions SET status = 'approved', approved_at = now(), approved_by = $1 WHERE id = $2`, [actor.id, rec.id]);
  await q.query(`INSERT INTO recitation_approval_history (recitation_session_id, approved_by, approval_type) VALUES ($1,$2,'session')`, [rec.id, actor.id]);

  let progress = null;
  if (rec.type === 'new_memorization') {
    await q.query(
      `INSERT INTO progress_entries (student_id, recitation_session_id, start_word_position, end_word_position, approved_by)
       VALUES ($1,$2,$3,$4,$5)`,
      [rec.student_id, rec.id, startPos, endPos, actor.id],
    );
    progress = await recomputeStudentProgress(q, rec.student_id, { actor, reason: `اعتماد ${rec.scope_start_verse_key} → ${rec.scope_end_verse_key}`, req });
    const delta = progress.juzCompleted - beforeJuz;
    await q.query(
      `INSERT INTO progress_ledger (student_id, entry_type, amount_juz, reference_entry_id, actor_id, note)
       VALUES ($1,'new_memorization',$2,(SELECT id FROM progress_entries WHERE recitation_session_id = $3),$4,$5)`,
      [rec.student_id, delta, rec.id, actor.id, `اعتماد حفظ جديد ${rec.scope_start_verse_key} → ${rec.scope_end_verse_key}`],
    );
  }

  await writeAudit(q, { actor, action: 'recitation.approved', entityType: 'recitation_session', entityId: rec.id,
    oldValues: { status: 'draft' }, newValues: { status: 'approved', type: rec.type, score: rec.score, result: rec.result }, req });

  return { rec, progress };
}

export async function draftsForSession(q, sessionId) {
  return (await q.query(
    `SELECT r.*, st.full_name AS student_name, st.file_no,
            (SELECT count(*)::int FROM recitation_errors e WHERE e.recitation_session_id = r.id) AS error_count
       FROM recitation_sessions r JOIN students st ON st.id = r.student_id
      WHERE r.session_id = $1 AND r.status = 'draft'
      ORDER BY st.full_name`,
    [sessionId],
  )).rows;
}

export async function assertCanRecord(q, { user, studentId }) {
  if (['general_manager', 'assistant_manager'].includes(user.role_code)) return;
  const { rows } = await q.query(
    `SELECT 1 FROM student_group_memberships m
       JOIN group_supervisions gs ON gs.group_id = m.group_id AND gs.ended_at IS NULL
       JOIN teachers t ON t.id = gs.teacher_id
      WHERE m.student_id = $1 AND m.ended_at IS NULL AND t.user_id = $2`,
    [studentId, user.id],
  );
  if (!rows.length) throw forbidden('الطالب ده مش في مجموعاتك.');
}
