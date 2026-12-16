import test from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, fixture } from './helpers.mjs';
import { createStudent, updateStudent, changeStudentStatus, moveStudentGroup, assignSupervisor, nextFileNo } from '../src/services/admin.js';

let db, f;
test.before(async () => { db = await freshDb(); f = await fixture(db); });

test('رقم الملف بيكبر ومش بيتعاد', async () => {
  assert.equal(await nextFileNo(db), 'STU-9003');
  const out = await createStudent(db, { actor: f.manager, req: null, fullName: 'طالب جديد', department: 'men', groupId: f.gA.id });
  assert.equal(out.student.file_no, 'STU-9003');
  assert.match(out.guardianCode, /^GRD-[A-Z0-9]{4}$/);
  const next = await nextFileNo(db);
  assert.equal(next, 'STU-9004');
});

test('الطالب الجديد بيدخل مجموعة واحدة أساسية وبيكتب في السجل', async () => {
  const out = await createStudent(db, { actor: f.manager, req: null, fullName: 'سعد ياسر', department: 'men', groupId: f.gA.id });
  const m = (await db.query(`SELECT * FROM student_group_memberships WHERE student_id=$1 AND ended_at IS NULL`, [out.student.id])).rows;
  assert.equal(m.length, 1);
  assert.equal(m[0].membership_type, 'primary');
  const audit = (await db.query(`SELECT * FROM audit_logs WHERE action='student.created' AND entity_id=$1`, [out.student.id])).rows;
  assert.equal(audit.length, 1);
  assert.equal(audit[0].actor_name, 'manager');
});

test('الشيخ ما يقدرش يضيف طالب', async () => {
  await assert.rejects(() => createStudent(db, { actor: f.uA, req: null, fullName: 'ممنوع', department: 'men' }), (e) => e.status === 403);
});

test('النقل بين المجموعات بيقفل العضوية القديمة بتاريخ ومش بيمسحها', async () => {
  const out = await createStudent(db, { actor: f.manager, req: null, fullName: 'منتقل', department: 'men', groupId: f.gA.id });
  await moveStudentGroup(db, { actor: f.manager, req: null, studentId: out.student.id, groupId: f.gB.id, reason: 'نقل تجريبي' });
  const rows = (await db.query(`SELECT group_id, ended_at FROM student_group_memberships WHERE student_id=$1 ORDER BY id`, [out.student.id])).rows;
  assert.equal(rows.length, 2, 'العضوية القديمة محفوظة');
  assert.ok(rows[0].ended_at, 'القديمة اتقفلت');
  assert.equal(rows[1].ended_at, null);
  assert.equal(rows[1].group_id, f.gB.id);
  await assert.rejects(() => moveStudentGroup(db, { actor: f.uA, req: null, studentId: out.student.id, groupId: f.gA.id }), (e) => e.status === 403);
});

test('تغيير الحالة بيقفل العضوية ويسجل السبب', async () => {
  const out = await createStudent(db, { actor: f.manager, req: null, fullName: 'متوقف', department: 'men', groupId: f.gA.id });
  await changeStudentStatus(db, { actor: f.manager, req: null, studentId: out.student.id, status: 'paused', reason: 'سفر' });
  const s = (await db.query('SELECT status FROM students WHERE id=$1', [out.student.id])).rows[0];
  assert.equal(s.status, 'paused');
  const h = (await db.query('SELECT * FROM student_status_history WHERE student_id=$1', [out.student.id])).rows;
  assert.equal(h[0].reason, 'سفر');
});

test('نقل الإشراف: شيخ واحد مسؤول في الوقت والتاريخ بيتحفظ', async () => {
  await assignSupervisor(db, { actor: f.manager, req: null, groupId: f.gA.id, teacherId: f.tB.id, reason: 'اختبار' });
  const rows = (await db.query('SELECT * FROM group_supervisions WHERE group_id=$1 ORDER BY id', [f.gA.id])).rows;
  assert.equal(rows.length, 2);
  assert.ok(rows[0].ended_at);
  assert.equal(rows[1].ended_at, null);
  assert.equal(rows[1].teacher_id, f.tB.id);
  const current = rows.filter((r) => !r.ended_at);
  assert.equal(current.length, 1, 'شيخ واحد بس حاليًا');
});

test('تعديل بيانات الطالب بيتسجل بالقيم القديمة والجديدة', async () => {
  const out = await createStudent(db, { actor: f.manager, req: null, fullName: 'اسم قديم', department: 'men' });
  await updateStudent(db, { actor: f.manager, req: null, studentId: out.student.id, fullName: 'اسم جديد', guardianName: 'ولي الأمر' });
  const a = (await db.query(`SELECT * FROM audit_logs WHERE action='student.updated' AND entity_id=$1`, [out.student.id])).rows[0];
  assert.equal(a.old_values.full_name, 'اسم قديم');
  assert.equal(a.new_values.full_name, 'اسم جديد');
});
