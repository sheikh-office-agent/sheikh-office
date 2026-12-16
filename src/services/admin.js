// النواة الإدارية (محطة ١): الطلاب والمجموعات والإشراف.
// كل عملية بتسيب أثر في سجل المراجعة، والقواعد محبوسة هنا مش في الشاشة.
import { writeAudit } from '../domain/audit.js';
import { conflict, forbidden, invalid, notFound } from './errors.js';

const ADMIN = ['general_manager', 'assistant_manager'];

export function isAdmin(user) { return ADMIN.includes(user.role_code); }

/** رقم ملف فريد ما يتعادش استخدامه: STU-0001, STU-0002 ... */
export async function nextFileNo(q) {
  const { rows } = await q.query(
    `SELECT coalesce(max((regexp_replace(file_no, '\\D', '', 'g'))::int), 0) AS n FROM students`,
  );
  const n = Number(rows[0].n) + 1;
  return 'STU-' + String(n).padStart(4, '0');
}

export async function nextGroupCode(q) {
  const { rows } = await q.query(
    `SELECT coalesce(max((regexp_replace(code, '\\D', '', 'g'))::int), 0) AS n FROM groups`,
  );
  return 'GRP-' + String(Number(rows[0].n) + 1).padStart(4, '0');
}

function randomCode(prefix, len = 6) {
  const alphabet = 'ACDEFGHJKLMNPQRTUVWXY23456789';
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return `${prefix}-${out}`;
}

async function uniqueGuardianCode(q) {
  for (let i = 0; i < 8; i++) {
    const code = randomCode('GRD', 4);
    const { rows } = await q.query('SELECT 1 FROM guardian_access_codes WHERE code = $1', [code]);
    if (!rows.length) return code;
  }
  throw conflict('مش قادر أولّد كود متابعة فريد، جرّب تاني.');
}

export async function createStudent(q, { actor, req, fullName, birthDate, guardianName, guardianPhone, department, groupId, enrolledAt }) {
  if (!isAdmin(actor)) throw forbidden('إضافة الطلاب للإدارة.');
  if (!fullName || fullName.trim().length < 3) throw invalid('اسم الطالب قصير.');
  if (!['men', 'women'].includes(department)) throw invalid('لازم تحدد القسم.');
  let group = null;
  if (groupId) {
    group = (await q.query('SELECT * FROM groups WHERE id = $1', [groupId])).rows[0];
    if (!group) throw notFound('المجموعة مش موجودة.');
    if (group.department !== department) throw invalid('قسم الطالب لازم يطابق قسم المجموعة.');
  }
  const fileNo = await nextFileNo(q);
  const student = (await q.query(
    `INSERT INTO students (file_no, full_name, birth_date, guardian_name, guardian_phone, department, enrolled_at)
     VALUES ($1,$2,$3,$4,$5,$6,coalesce($7::date, current_date)) RETURNING *`,
    [fileNo, fullName.trim(), birthDate || null, guardianName || null, guardianPhone || null, department, enrolledAt || null],
  )).rows[0];

  if (group) {
    await q.query(
      `INSERT INTO student_group_memberships (student_id, group_id, membership_type, started_at) VALUES ($1,$2,'primary',current_date)`,
      [student.id, group.id],
    );
  }
  const code = await uniqueGuardianCode(q);
  await q.query('INSERT INTO guardian_access_codes (student_id, code, created_by) VALUES ($1,$2,$3)', [student.id, code, actor.id]);
  await q.query(
    `INSERT INTO student_progress (student_id, juz_completed) VALUES ($1, 0) ON CONFLICT (student_id) DO NOTHING`, [student.id],
  );
  await writeAudit(q, {
    actor, action: 'student.created', entityType: 'student', entityId: student.id,
    newValues: { file_no: fileNo, full_name: student.full_name, department, group: group?.name ?? null, guardian_code_issued: true }, req,
  });
  return { student, guardianCode: code };
}

export async function updateStudent(q, { actor, req, studentId, fullName, birthDate, guardianName, guardianPhone }) {
  const student = (await q.query('SELECT * FROM students WHERE id = $1', [studentId])).rows[0];
  if (!student) throw notFound('الطالب مش موجود.');
  if (!isAdmin(actor)) {
    const mine = (await q.query(
      `SELECT 1 FROM student_group_memberships m
         JOIN group_supervisions gs ON gs.group_id = m.group_id AND gs.ended_at IS NULL
         JOIN teachers t ON t.id = gs.teacher_id
        WHERE m.student_id = $1 AND m.ended_at IS NULL AND t.user_id = $2`,
      [studentId, actor.id],
    )).rows.length;
    if (!mine) throw forbidden('الطالب ده مش في مجموعاتك.');
  }
  const next = {
    full_name: (fullName || student.full_name).trim(),
    birth_date: birthDate || student.birth_date,
    guardian_name: guardianName ?? student.guardian_name,
    guardian_phone: guardianPhone ?? student.guardian_phone,
  };
  if (next.full_name.length < 3) throw invalid('اسم الطالب قصير.');
  await q.query('UPDATE students SET full_name=$1, birth_date=$2, guardian_name=$3, guardian_phone=$4 WHERE id=$5',
    [next.full_name, next.birth_date, next.guardian_name, next.guardian_phone, studentId]);
  await writeAudit(q, {
    actor, action: 'student.updated', entityType: 'student', entityId: studentId,
    oldValues: { full_name: student.full_name, guardian_name: student.guardian_name, guardian_phone: student.guardian_phone },
    newValues: next, req,
  });
  return next;
}

export async function changeStudentStatus(q, { actor, req, studentId, status, reason }) {
  if (!isAdmin(actor)) throw forbidden('تغيير حالة الطالب للإدارة.');
  if (!['active', 'paused', 'withdrawn', 'graduated'].includes(status)) throw invalid('حالة غير معروفة.');
  const student = (await q.query('SELECT * FROM students WHERE id = $1', [studentId])).rows[0];
  if (!student) throw notFound('الطالب مش موجود.');
  if (student.status === status) return student;
  await q.query('UPDATE students SET status = $1 WHERE id = $2', [status, studentId]);
  await q.query('INSERT INTO student_status_history (student_id, status, reason, changed_by) VALUES ($1,$2,$3,$4)',
    [studentId, status, reason || null, actor.id]);
  if (status !== 'active') {
    await q.query('UPDATE student_group_memberships SET ended_at = current_date WHERE student_id = $1 AND ended_at IS NULL', [studentId]);
  }
  await writeAudit(q, {
    actor, action: 'student.status_changed', entityType: 'student', entityId: studentId,
    oldValues: { status: student.status }, newValues: { status }, reason, req,
  });
  return { ...student, status };
}

/** النقل بين المجموعات: الإدارة بس، والعضوية القديمة بتتقفل بتاريخ مش بتتمسح. */
export async function moveStudentGroup(q, { actor, req, studentId, groupId, reason }) {
  if (!isAdmin(actor)) throw forbidden('نقل الطالب بين المجموعات للإدارة.');
  const student = (await q.query('SELECT * FROM students WHERE id = $1', [studentId])).rows[0];
  if (!student) throw notFound('الطالب مش موجود.');
  const group = (await q.query('SELECT * FROM groups WHERE id = $1', [groupId])).rows[0];
  if (!group) throw notFound('المجموعة مش موجودة.');
  if (group.department !== student.department) throw invalid('قسم المجموعة لازم يطابق قسم الطالب.');
  const current = (await q.query(
    `SELECT * FROM student_group_memberships WHERE student_id = $1 AND ended_at IS NULL AND membership_type = 'primary'`,
    [studentId],
  )).rows[0];
  if (current?.group_id === groupId) throw conflict('الطالب في المجموعة دي بالفعل.');
  if (current) {
    await q.query('UPDATE student_group_memberships SET ended_at = current_date WHERE id = $1', [current.id]);
  }
  await q.query(
    `INSERT INTO student_group_memberships (student_id, group_id, membership_type, started_at) VALUES ($1,$2,'primary',current_date)`,
    [studentId, groupId],
  );
  await writeAudit(q, {
    actor, action: 'student.moved', entityType: 'student', entityId: studentId,
    oldValues: { group_id: current?.group_id ?? null }, newValues: { group_id: groupId, group: group.name }, reason, req,
  });
  return { group };
}

export async function createGroup(q, { actor, req, name, department, teacherId, weekday, startTime, endTime }) {
  if (!isAdmin(actor)) throw forbidden('إنشاء المجموعات للإدارة.');
  if (!['men', 'women'].includes(department)) throw invalid('لازم تحدد القسم.');
  const code = await nextGroupCode(q);
  const group = (await q.query(
    `INSERT INTO groups (code, name, department) VALUES ($1,$2,$3) RETURNING *`, [code, name?.trim() || null, department],
  )).rows[0];
  if (teacherId) await assignSupervisor(q, { actor, req, groupId: group.id, teacherId, reason: 'تعيين مع الإنشاء' });
  if (weekday !== '' && weekday != null && startTime && endTime) {
    await q.query(
      `INSERT INTO group_schedule (group_id, weekday, start_time, end_time, effective_from) VALUES ($1,$2,$3,$4,current_date)`,
      [group.id, Number(weekday), startTime, endTime],
    );
  }
  await writeAudit(q, { actor, action: 'group.created', entityType: 'group', entityId: group.id, newValues: { code, name, department }, req });
  return group;
}

/** نقل الإشراف: الشيخ المسؤول واحد في الوقت، والتاريخ بيتحفظ. */
export async function assignSupervisor(q, { actor, req, groupId, teacherId, reason }) {
  if (!isAdmin(actor)) throw forbidden('تعيين المشايخ للإدارة.');
  const group = (await q.query('SELECT * FROM groups WHERE id = $1', [groupId])).rows[0];
  if (!group) throw notFound('المجموعة مش موجودة.');
  const teacher = (await q.query('SELECT * FROM teachers WHERE id = $1', [teacherId])).rows[0];
  if (!teacher) throw notFound('الشيخ مش موجود.');
  if (teacher.department !== group.department) throw invalid('قسم الشيخ لازم يطابق قسم المجموعة.');
  const current = (await q.query('SELECT * FROM group_supervisions WHERE group_id = $1 AND ended_at IS NULL', [groupId])).rows[0];
  if (current?.teacher_id === teacherId) throw conflict('الشيخ ده مسؤول عن المجموعة بالفعل.');
  if (current) {
    await q.query('UPDATE group_supervisions SET ended_at = current_date, reason = $1 WHERE id = $2',
      [reason || 'نقل إشراف', current.id]);
  }
  await q.query(
    'INSERT INTO group_supervisions (group_id, teacher_id, started_at, reason, created_by) VALUES ($1,$2,current_date,$3,$4)',
    [groupId, teacherId, reason || null, actor.id],
  );
  await writeAudit(q, {
    actor, action: 'group.supervisor_changed', entityType: 'group', entityId: groupId,
    oldValues: { teacher_id: current?.teacher_id ?? null }, newValues: { teacher_id: teacherId }, reason, req,
  });
  return { teacher };
}

export async function listGroupsWithTeachers(q) {
  return (await q.query(
    `SELECT g.*, u.full_name AS teacher_name, t.id AS teacher_id, t.employee_no,
            (SELECT count(*)::int FROM student_group_memberships m WHERE m.group_id = g.id AND m.ended_at IS NULL) AS student_count,
            (SELECT string_agg(s.weekday || ':' || to_char(s.start_time,'HH24:MI') || '-' || to_char(s.end_time,'HH24:MI'), ', ')
               FROM group_schedule s WHERE s.group_id = g.id AND s.effective_to IS NULL) AS schedule
       FROM groups g
       LEFT JOIN group_supervisions gs ON gs.group_id = g.id AND gs.ended_at IS NULL
       LEFT JOIN teachers t ON t.id = gs.teacher_id
       LEFT JOIN users u ON u.id = t.user_id
      ORDER BY g.code`,
  )).rows;
}

export async function listTeachers(q) {
  return (await q.query(
    `SELECT t.*, u.full_name FROM teachers t JOIN users u ON u.id = t.user_id
      WHERE t.employment_status = 'active' ORDER BY u.full_name`,
  )).rows;
}
