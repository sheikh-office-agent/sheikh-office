import test from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, fixture } from './helpers.mjs';
import { runReport, REPORTS } from '../src/services/reports.js';
import { reportPdf, pad } from '../src/services/pdf.js';
import { createSnapshot, listSnapshots, verifySnapshot, ensureDailySnapshot } from '../src/services/backup.js';
import { login, recentFailures, MAX_FAILED } from '../src/auth/session.js';

let db, f;
test.before(async () => { db = await freshDb(); f = await fixture(db); });

test('التقارير الستة بتشتغل وبترجّع أعمدة وصفوف', async () => {
  assert.equal(REPORTS.length, 6);
  for (const r of REPORTS) {
    const out = await runReport(db, { type: r.code, from: '2020-01-01', to: '2030-12-31' });
    assert.equal(out.code, r.code);
    assert.ok(out.columns.length >= 3, `${r.code}: أعمدة`);
    assert.ok(Array.isArray(out.rows));
    assert.ok(out.period.from && out.period.to);
  }
  const students = await runReport(db, { type: 'students', from: '2020-01-01', to: '2030-12-31' });
  assert.ok(students.rows.some((r) => r.file_no === 'STU-9001'));
});

test('PDF عربي بيتولد من التقرير', async () => {
  const report = await runReport(db, { type: 'students', from: '2020-01-01', to: '2030-12-31' });
  const buf = await reportPdf(report, { office: 'مكتب الشيخ', actorName: 'المدير', generatedAt: '16/12/2026' });
  assert.ok(buf.length > 1000, 'ملف مش فاضي');
  assert.equal(buf.subarray(0, 4).toString(), '%PDF');
  assert.match(pad('طالب STU-9001'), /\u00A0STU-9001\u00A0/);
});

test('النسخة الاحتياطية: إنشاء وفحص استعادة وبصمة', async () => {
  const snap = await createSnapshot(db, { actor: f.manager, kind: 'manual' });
  assert.ok(snap.rows > 0);
  const list = await listSnapshots(db);
  assert.ok(list.some((s) => Number(s.id) === Number(snap.id)));
  const out = await verifySnapshot(db, snap.id);
  assert.equal(out.ok, true);
  assert.match(out.note, /البصمة سليمة/);
});

test('النسخة اليومية بتتعمل مرة واحدة في اليوم', async () => {
  const first = await ensureDailySnapshot(db);
  assert.ok(first && first.id, 'اتعملت أول مرة');
  const second = await ensureDailySnapshot(db);
  assert.equal(second, null, 'مش بتتكرر في نفس اليوم');
});

test('قفل الدخول بعد ٨ محاولات فاشلة', async () => {
  for (let i = 0; i < MAX_FAILED; i += 1) {
    const r = await login(db, { username: 'khaled', password: 'غلط', ip: '127.0.0.1', userAgent: 'test' });
    assert.equal(r.ok, false);
  }
  assert.equal(await recentFailures(db, 'khaled'), MAX_FAILED);
  const locked = await login(db, { username: 'khaled', password: 'Test@1234', ip: '127.0.0.1', userAgent: 'test' });
  assert.equal(locked.ok, false);
  assert.match(locked.message, /محاولات كتير/);
});
