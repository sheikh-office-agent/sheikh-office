import { writeAudit, isLate } from '../domain/audit.js';
import { conflict, forbidden, invalid, notFound } from './errors.js';

export async function sessionWithStudents(q, sessionId) {
  const { rows } = await q.query(
    `SELECT s.*, g.name AS group_name, g.code AS group_code, g.department,
            t.employee_no, u.full_name AS teacher_name
       FROM sessions s JOIN groups g ON g.id = s.group_id
       JOIN teachers t ON t.id = s.primary_teacher_id
       JOIN users u ON u.id = t.user_id
      WHERE s.id = $1`,
    [sessionId],
  );
  const session = rows[0];
  if (!session) throw notFound('الحصة مش موجودة.');
  const students = (await q.query(
    `SELECT st.id, st.file_no, st.full_name, a.status AS attendance_status, a.note, a.recorded_at
       FROM student_group_memberships m
       JOIN students st ON st.id = m.student_id
       LEFT JOIN session_attendance a ON a.session_id = $2 AND a.student_id = st.id
      WHERE m.group_id = $1 AND m.ended_at IS NULL AND st.status = 'active'
      ORDER BY st.full_name`,
    [session.group_id, sessionId],
  )).rows;
  return { session, students };
}

export async function saveAttendance(q, { session, entries, actor, req }) {
  const done = [];
  for (const entry of entries) {
    if (!['present', 'absent', 'late'].includes(entry.status)) throw invalid('حالة حضور غير معروفة.');
    const existing = (await q.query('SELECT * FROM session_attendance WHERE session_id = $1 AND student_id = $2', [session.id, entry.studentId])).rows[0];
    if (existing) {
      if (isLate(existing.recorded_at) && !['general_manager', 'assistant_manager'].includes(actor.role_code)) {
        await q.query(
          `INSERT INTO late_edit_approvals (entity_type, entity_id, requested_by, reason, payload)
           VALUES ('session_attendance', $1, $2, $3, $4)`,
          [String(existing.id), actor.id, 'تعديل حضور بعد ٢٤ ساعة', JSON.stringify({ status: entry.status, note: entry.note ?? null })],
        );
        done.push({ studentId: entry.studentId, pending: true });
        continue;
      }
      await q.query(
        `UPDATE session_attendance SET status = $1, note = $2, recorded_by = $3, recorded_at = now() WHERE id = $4`,
        [entry.status, entry.note ?? null, actor.id, existing.id],
      );
      await writeAudit(q, { actor, action: 'attendance.updated', entityType: 'session_attendance', entityId: existing.id,
        oldValues: { status: existing.status, note: existing.note }, newValues: { status: entry.status, note: entry.note ?? null }, req });
    } else {
      const { rows } = await q.query(
        `INSERT INTO session_attendance (session_id, student_id, status, note, recorded_by)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [session.id, entry.studentId, entry.status, entry.note ?? null, actor.id],
      );
      await writeAudit(q, { actor, action: 'attendance.recorded', entityType: 'session_attendance', entityId: rows[0].id,
        newValues: { session_id: session.id, student_id: entry.studentId, status: entry.status }, req });
    }
    done.push({ studentId: entry.studentId, pending: false });
  }
  if (session.status === 'scheduled') {
    await q.query(`UPDATE sessions SET status = 'in_progress', starts_at = coalesce(starts_at, now()) WHERE id = $1`, [session.id]);
    await q.query(`INSERT INTO session_events (session_id, event_type, new_values, actor_id) VALUES ($1,'opened',$2,$3)`,
      [session.id, JSON.stringify({ from: 'scheduled', to: 'in_progress' }), actor.id]);
  }
  return done;
}

export async function endSession(q, { session, actor, req }) {
  const missing = (await q.query(
    `SELECT count(*)::int AS n FROM student_group_memberships m
      WHERE m.group_id = $1 AND m.ended_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM session_attendance a WHERE a.session_id = $2 AND a.student_id = m.student_id)`,
    [session.group_id, session.id],
  )).rows[0].n;
  if (missing > 0) throw conflict(`فاضل ${missing} طالب من غير حضور. مينفعش تنهي الحصة قبل ما الحضور يكتمل.`);
  await q.query(`UPDATE sessions SET status = 'completed', ends_at = now() WHERE id = $1`, [session.id]);
  await q.query(`INSERT INTO session_events (session_id, event_type, old_values, new_values, actor_id) VALUES ($1,'completed',$2,$3,$4)`,
    [session.id, JSON.stringify({ status: session.status }), JSON.stringify({ status: 'completed' }), actor.id]);
  await writeAudit(q, { actor, action: 'session.completed', entityType: 'session', entityId: session.id, newValues: { status: 'completed' }, req });
}

export async function assertTeacherOfSession(q, session, user) {
  if (['general_manager', 'assistant_manager'].includes(user.role_code)) return;
  const { rows } = await q.query(
    `SELECT 1 FROM teachers t
      WHERE t.user_id = $1 AND (t.id = $2 OR t.id = $3)`,
    [user.id, session.primary_teacher_id, session.substitute_teacher_id],
  );
  if (!rows.length) throw forbidden('الحصة دي مش لمجموعتك.');
}
