import test from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, fixture } from './helpers.mjs';
import { levelForJuz, LEVELS } from '../src/domain/levels.js';
import { checkContiguity, recomputeStudentProgress } from '../src/domain/progress.js';
import { scopeFor, canSeeStudent } from '../src/domain/scope.js';
import { saveAttendance } from '../src/services/attendance.js';
import { saveDraft, approveRecitation } from '../src/services/recitation.js';
import { isLate } from '../src/domain/audit.js';

let db, f;
test.before(async () => { db = await freshDb(); f = await fixture(db); });

test('المستويات الستة: ١ و٣ و٨ و١٥ و٢٠ و٣٠ (ربع يس = ٨ أجزاء)', () => {
  assert.deepEqual(LEVELS.map((l) => l.minJuz), [1, 3, 8, 15, 20, 30]);
  assert.equal(levelForJuz(0), null);
  assert.equal(levelForJuz(1).code, 'juz_amma');
  assert.equal(levelForJuz(2.9).code, 'juz_amma');
  assert.equal(levelForJuz(3).code, 'last_ten');
  assert.equal(levelForJuz(8).code, 'ruba_yasin');
  assert.equal(levelForJuz(30).code, 'khatm');
});

test('الحفظ الجديد لازم متصل بآخر المصحف', async () => {
  const first = await f.words('114:1');
  const last = await f.words('114:6', true);
  const middle = await f.words('67:1');
  const ok = await checkContiguity(db, f.sA.id, Number(first.position), Number(last.position));
  assert.equal(ok.ok, true, 'البداية من آخر المصحف مقبولة');
  const bad = await checkContiguity(db, f.sA.id, Number(middle.position), Number(last.position - 5));
  assert.equal(bad.ok, false, 'نطاق مش متصل بالآخر مرفوض');
  assert.match(bad.message, /متصل/);
});

test('الاعتماد بيحدّث الرصيد والمستوى ويكتب في سجل المراجعة في نفس المعاملة', async () => {
  const start = await f.words('78:1');
  const end = await f.words('114:6', true);
  const draft = await saveDraft(db, {
    studentId: f.sA.id, groupId: f.gA.id, sessionId: f.session.id, teacherId: f.tA.id, actor: f.uA,
    type: 'new_memorization', startWordId: start.id, endWordId: end.id, score: 90, result: 'mastered', note: null, errors: [], req: null,
  });
  const out = await approveRecitation(db, { recitationId: draft.id, actor: f.uA, req: null });
  assert.equal(out.progress.juzCompleted, 1, 'الجزء ٣٠ بقى كامل');
  assert.equal(out.progress.levelCode, 'juz_amma');
  const p = (await db.query('SELECT * FROM student_progress WHERE student_id=$1', [f.sA.id])).rows[0];
  assert.equal(Number(p.juz_completed), 1);
  const ledger = (await db.query('SELECT * FROM progress_ledger WHERE student_id=$1', [f.sA.id])).rows;
  assert.equal(ledger.length, 1);
  const audit = (await db.query(`SELECT * FROM audit_logs WHERE entity_type='recitation_session' AND entity_id=$1`, [draft.id])).rows;
  assert.ok(audit.some((a) => a.action === 'recitation.approved'));
});

test('مفيش اعتماد مرتين لنفس الجلسة', async () => {
  const start = await f.words('114:1');
  const end = await f.words('114:6', true);
  const draft = await saveDraft(db, {
    studentId: f.sB.id, groupId: f.gB.id, sessionId: null, teacherId: f.tB.id, actor: f.uB,
    type: 'new_memorization', startWordId: start.id, endWordId: end.id, score: 80, result: 'mastered', note: null, errors: [], req: null,
  });
  await approveRecitation(db, { recitationId: draft.id, actor: f.uB, req: null });
  await assert.rejects(() => approveRecitation(db, { recitationId: draft.id, actor: f.uB, req: null }), /معتمدة/);
});

test('المراجعة بتتسجل ومش بتزود الرصيد', async () => {
  const start = await f.words('2:1');
  const end = await f.words('2:5', true);
  const before = (await db.query('SELECT juz_completed FROM student_progress WHERE student_id=$1', [f.sB.id])).rows[0];
  const draft = await saveDraft(db, {
    studentId: f.sB.id, groupId: f.gB.id, sessionId: null, teacherId: f.tB.id, actor: f.uB,
    type: 'review', startWordId: start.id, endWordId: end.id, score: 70, result: 'repeat', note: null, errors: [], req: null,
  });
  const out = await approveRecitation(db, { recitationId: draft.id, actor: f.uB, req: null });
  assert.equal(out.progress, null, 'المراجعة مش بتعمل حركة حفظ');
  const after = (await db.query('SELECT juz_completed FROM student_progress WHERE student_id=$1', [f.sB.id])).rows[0];
  assert.equal(after.juz_completed, before.juz_completed);
});

test('أخطاء الكلمات بتتقفل بعد الاعتماد في قاعدة البيانات نفسها', async () => {
  const start = await f.words('114:1');
  const end = await f.words('114:6', true);
  const w = await f.words('114:2');
  const draft = await saveDraft(db, {
    studentId: f.sA.id, groupId: f.gA.id, sessionId: null, teacherId: f.tA.id, actor: f.uA,
    type: 'review', startWordId: start.id, endWordId: end.id, score: 75, result: 'repeat',
    note: null, errors: [{ wordId: w.id, type: 'hifz' }], req: null,
  });
  await approveRecitation(db, { recitationId: draft.id, actor: f.uA, req: null });
  await assert.rejects(() => db.query(`INSERT INTO recitation_errors (recitation_session_id, word_id, error_type, created_by) VALUES ($1,$2,'hifz',$3)`, [draft.id, w.id, f.uA.id]), /locked/);
});

test('سجل المراجعة append-only', async () => {
  await assert.rejects(() => db.query(`UPDATE audit_logs SET actor_name='x'`), /append-only/);
  await assert.rejects(() => db.query('DELETE FROM audit_logs'), /append-only/);
});

test('عزل البيانات: الشيخ بيشوف مجموعته بس، والإدارة الكل', async () => {
  const scopeA = await scopeFor(db, f.uA);
  assert.equal(await canSeeStudent(db, scopeA, f.sA.id), true);
  assert.equal(await canSeeStudent(db, scopeA, f.sB.id), false, 'طالب شيخ تاني مش ظاهر');
  const scopeM = await scopeFor(db, f.manager);
  assert.equal(scopeM.kind, 'all');
  assert.equal(await canSeeStudent(db, scopeM, f.sB.id), true);
});

test('قاعدة الـ٢٤ ساعة: تعديل حضور قديم بيروح للإدارة مش بيتطبق', async () => {
  const { session } = await (async () => (await db.query('SELECT * FROM sessions LIMIT 1')))().then((r) => ({ session: r.rows[0] }));
  const old = new Date(Date.now() - 30 * 3600 * 1000);
  await db.query(`INSERT INTO session_attendance (session_id, student_id, status, recorded_by, recorded_at) VALUES ($1,$2,'present',$3,$4)`,
    [session.id, f.sA.id, f.uA.id, old]);
  const { sessionWithStudents } = await import('../src/services/attendance.js');
  const loaded = await sessionWithStudents(db, session.id);
  await saveAttendance(db, { session: loaded.session, entries: [{ studentId: f.sA.id, status: 'absent' }], actor: f.uA, req: null });
  const still = (await db.query('SELECT status FROM session_attendance WHERE session_id=$1 AND student_id=$2', [session.id, f.sA.id])).rows[0];
  assert.equal(still.status, 'present', 'الحضور القديم ما اتغيرش من غير موافقة');
  const pending = (await db.query(`SELECT * FROM late_edit_approvals WHERE status='pending'`)).rows;
  assert.equal(pending.length, 1);
  assert.equal(isLate(old), true);
  assert.equal(isLate(new Date()), false);
});

test('التغطية المتداخلة ما بتحسبش الموضع مرتين', async () => {
  const s = f.sA.id;
  const before = Number((await db.query('SELECT juz_completed FROM student_progress WHERE student_id=$1', [s])).rows[0].juz_completed);
  const a = await f.words('2:1'); const b = await f.words('2:20', true);
  const d1 = await saveDraft(db, { studentId: s, groupId: f.gA.id, sessionId: null, teacherId: f.tA.id, actor: f.uA, type: 'review', startWordId: a.id, endWordId: b.id, score: 60, result: 'repeat', note: null, errors: [], req: null });
  await approveRecitation(db, { recitationId: d1.id, actor: f.uA, req: null });
  const after = Number((await db.query('SELECT juz_completed FROM student_progress WHERE student_id=$1', [s])).rows[0].juz_completed);
  assert.equal(after, before);
});
