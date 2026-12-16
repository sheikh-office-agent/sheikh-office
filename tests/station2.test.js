import test from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, fixture } from './helpers.mjs';
import { pageData, surahIndex, juzPages, layoutLines, pageOfVerse, pageOfWord, PAGE_COUNT, LINES_PER_PAGE } from '../src/services/mushaf.js';
import { saveDraft, approveRecitation } from '../src/services/recitation.js';
import { cancelProgressEntry, progressOverview } from '../src/services/progress.js';

let db, f;
test.before(async () => { db = await freshDb(); f = await fixture(db); });

test('المصحف ٦٠٤ صفحة وكل صفحة بتتوزع على ١٥ سطر', async () => {
  assert.equal(PAGE_COUNT, 604);
  assert.equal(LINES_PER_PAGE, 15);
  const big = await pageData(db, 2);
  const lines = layoutLines(big.verses);
  assert.equal(lines.length, 15, '١٥ سطر بالظبط');
  const words = lines.flat();
  const expected = big.verses.reduce((n, v) => n + v.words.length, 0);
  assert.equal(words.length, expected, 'كل كلمات الصفحة ظاهرة مرة واحدة');
  const positions = words.map((w) => w.id);
  assert.equal(new Set(positions).size, positions.length, 'مفيش كلمة متكررة');
  assert.ok(lines.filter((l) => l.length).length >= 10, 'الصفحة مليانة سطور');
});

test('الصفحة الأخيرة والحدود: ٦٠٤ و١ والترقيم برّه النطاق', async () => {
  const last = await pageData(db, 604);
  assert.equal(last.page, 604);
  assert.ok(last.verses.length >= 1);
  const over = await pageData(db, 900);
  assert.equal(over.page, 604, 'بيرجع لآخر صفحة');
  const zero = await pageData(db, 0);
  assert.equal(zero.page, 1);
  const lines = layoutLines(last.verses);
  assert.equal(lines.length, 15);
  assert.equal(lines.flat().length, last.verses.reduce((n, v) => n + v.words.length, 0));
});

test('فهرس السور والجزء والصفحة من الآية والكلمة', async () => {
  const surahs = await surahIndex(db);
  assert.equal(surahs.length, 114);
  assert.equal(surahs[0].name_arabic, 'الفاتحة');
  assert.equal(surahs[0].first_page, 1);
  assert.equal(surahs[113].name_arabic, 'الناس');
  assert.equal(surahs[113].first_page, 604);
  const juz = await juzPages(db);
  assert.equal(juz.length, 30);
  assert.equal(juz[0].firstPage, 1);
  assert.equal(await pageOfVerse(db, '2:255'), 42);
  const w = await f.words('114:6', true);
  assert.equal(await pageOfWord(db, w.id), 604);
});

test('إلغاء اعتماد حفظ بيرجّع الرصيد والمستوى ويكتب التصحيح في الدفتر', async () => {
  const start = await f.words('67:1');
  const end = await f.words('114:6', true);
  const saved = await saveDraft(db, {
    studentId: f.sA.id, groupId: f.gA.id, sessionId: f.session.id, teacherId: f.tA.id, actor: f.uA,
    type: 'new_memorization', startWordId: start.id, endWordId: end.id, score: 90, result: 'mastered', errors: [],
  });
  const approved = await approveRecitation(db, { recitationId: saved.id, actor: f.uA, req: null });
  assert.equal(approved.progress.juzCompleted, 2, 'جزء ٢٩ و٣٠');
  assert.equal(approved.progress.levelCode, 'juz_amma');

  const entry = (await db.query(`SELECT id FROM progress_entries WHERE recitation_session_id=$1`, [saved.id])).rows[0];
  await assert.rejects(
    () => cancelProgressEntry(db, { entryId: entry.id, actor: f.uA, req: null }),
    (e) => e.status === 403,
    'الشيخ ما يلغيش اعتماد',
  );

  const out = await cancelProgressEntry(db, { entryId: entry.id, actor: f.manager, req: null });
  assert.equal(out.progress.juzCompleted, 0, 'الرصيد رجع صفر');
  assert.equal(out.progress.levelCode, null, 'المستوى رجع تحت الجزء');
  const st = (await db.query('SELECT status FROM progress_entries WHERE id=$1', [entry.id])).rows[0];
  assert.equal(st.status, 'cancelled');
  const ledger = (await db.query(`SELECT * FROM progress_ledger WHERE reference_entry_id=$1 ORDER BY id`, [entry.id])).rows;
  assert.equal(ledger.length, 2, 'حركة الحفظ وحركة التصحيح');
  assert.equal(ledger[1].entry_type, 'correction');
  assert.equal(Number(ledger[1].amount_juz), -2);
  await assert.rejects(
    () => cancelProgressEntry(db, { entryId: entry.id, actor: f.manager, req: null }),
    (e) => e.status === 409,
    'مفيش إلغاء مرتين',
  );
});

test('لوحة الحفظ بتجمع الطلاب والمستويات والدفتر', async () => {
  const ov = await progressOverview(db);
  assert.ok(ov.students.length >= 2);
  assert.equal(ov.byLevel.length, 6);
  assert.equal(ov.totals.students, ov.students.length);
  assert.ok(Array.isArray(ov.ledger));
  assert.ok(ov.entries.length >= 1);
});
