import test from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, fixture } from './helpers.mjs';
import { pageData, surahIndex, juzPages, layoutLines, pageOfVerse, pageOfWord, PAGE_COUNT, LINES_PER_PAGE } from '../src/services/mushaf.js';
import { saveDraft, approveRecitation } from '../src/services/recitation.js';
import { cancelProgressEntry, progressOverview } from '../src/services/progress.js';

let db, f;
test.before(async () => { db = await freshDb(); f = await fixture(db); });

// تخطيط مصحف حقيقي مصغّر: الصفحة الأولى (الفاتحة) وآخر صفحة (الإخلاص/الفلق/الناس)
const LAYOUT_604 = {
  '112:1': [3, 3, 3, 3], '112:2': [3, 3], '112:3': [3, 3, 4, 4], '112:4': [4, 4, 4, 4, 4],
  '113:1': [7, 7, 7, 7], '113:2': [7, 7, 7, 7], '113:3': [7, 7, 8, 8, 8], '113:4': [8, 8, 9, 9, 9], '113:5': [9, 9, 9, 9, 9],
  '114:1': [12, 12, 12, 12], '114:2': [12, 12], '114:3': [12, 13], '114:4': [13, 13, 13, 13], '114:5': [13, 13, 14, 14, 14], '114:6': [15, 15, 15],
};

async function applyLayout(db, map) {
  for (const [verseKey, lines] of Object.entries(map)) {
    const rows = (await db.query(
      `SELECT w.id FROM quran_words w JOIN quran_verses v ON v.id = w.verse_id WHERE v.verse_key = $1 ORDER BY w.word_index`,
      [verseKey])).rows;
    assert.equal(rows.length, lines.length, `عدد كلمات ${verseKey}`);
    for (let i = 0; i < rows.length; i += 1) {
      await db.query('UPDATE quran_words SET line_number = $1 WHERE id = $2', [lines[i], rows[i].id]);
    }
  }
}

test('الصفحة بتتبني من أرقام السطور الحقيقية: ١٥ سطر بالظبط', async () => {
  await applyLayout(db, LAYOUT_604);
  const page = await pageData(db, 604);
  const lines = layoutLines(page.verses);
  assert.equal(lines.length, 15);
  const textLines = lines.map((l) => l.filter((t) => t.kind === 'word' || t.kind === 'ayah'));
  assert.deepEqual(lines[0].map((t) => t.kind), ['heading'], 'عنوان الإخلاص في سطر لوحده');
  assert.deepEqual(lines[1].map((t) => t.kind), ['basmala'], 'البسملة في سطر لوحده');
  assert.ok(textLines[2].length > 0, 'سطر ٣ فيه نص');
  assert.equal(textLines[4].length + textLines[5].length, 0, 'السطور اللي قبل الفلق فاضية زي تخطيط المصحف');
  assert.deepEqual(lines[4].map((t) => t.kind), ['heading'], 'عنوان الفلق في سطر ٥');
  assert.deepEqual(lines[5].map((t) => t.kind), ['basmala']);
  assert.deepEqual(lines[9].map((t) => t.kind), ['heading'], 'عنوان الناس في سطر ١٠');
  assert.deepEqual(lines[10].map((t) => t.kind), ['basmala']);
  const words = lines.flatMap((l) => l).filter((t) => t.kind === 'word');
  assert.equal(words.length, page.verses.reduce((n, v) => n + v.words.length, 0), 'كل الكلمات ظاهرة');
});

test('رقم الآية بعد آخر كلمة فيها، وعنوان السورة والبسملة في السطور الفاضية', async () => {
  const page = await pageData(db, 604);
  const tokens = layoutLines(page.verses).flatMap((l) => l);
  tokens.forEach((t, i) => {
    if (t.kind !== 'ayah') return;
    const prev = tokens[i - 1];
    assert.equal(prev.kind, 'word', 'رقم الآية لازم ييجي بعد كلمة');
    assert.equal(prev.verseKey, t.verseKey, 'رقم الآية بعد آخر كلمة في نفس الآية');
  });
  assert.deepEqual(tokens.filter((t) => t.kind === 'heading').map((t) => t.text), ['الإخلاص', 'الفلق', 'الناس']);
  assert.equal(tokens.filter((t) => t.kind === 'basmala').length, 3);
});

test('الصفحة الأخيرة والحدود: ٦٠٤ و١ والترقيم برّه النطاق', async () => {
  const last = await pageData(db, 604);
  assert.equal(last.page, 604);
  assert.ok(last.verses.length >= 1);
  const over = await pageData(db, 900);
  assert.equal(over.page, 604, 'بيرجع لآخر صفحة');
  const zero = await pageData(db, 0);
  assert.equal(zero.page, 1);
  assert.equal(layoutLines(last.verses).length, 15);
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
