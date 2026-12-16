// محرك الحفظ: الرصيد بيتحسب من اعتمادات الحفظ الجديد بس، متصل من آخر المصحف لورا.
// الرصيد الظاهر ملخص بيتعاد بناؤه من الحركات، مش المصدر.
import { levelForJuz, juzRanges } from './levels.js';
import { writeAudit } from './audit.js';

export function mergeIntervals(intervals) {
  const sorted = intervals.map(([s, e]) => [Number(s), Number(e)]).sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [s, e] of sorted) {
    const last = out[out.length - 1];
    if (last && s <= last[1] + 1) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

/** المحفوظ المتصل: الفترة اللي فيها آخر كلمة في المصحف، ومنها بيتحدد الطرف. */
export function contiguousSuffix(intervals, lastPos) {
  const merged = mergeIntervals(intervals);
  const hit = merged.find(([s, e]) => s <= lastPos && lastPos <= e);
  return hit ? { start: hit[0], end: hit[1], merged } : { start: null, end: null, merged };
}

export async function lastWordPosition(q) {
  const { rows } = await q.query('SELECT max(position) AS p FROM quran_words');
  return Number(rows[0].p);
}

/** بيمنع أي حفظ جديد مش متصل بآخر المصحف. المراجعة مش داخلة هنا. */
export async function checkContiguity(q, studentId, startPos, endPos) {
  const lastPos = await lastWordPosition(q);
  const { rows } = await q.query(
    `SELECT start_word_position, end_word_position FROM progress_entries
      WHERE student_id = $1 AND status = 'active' ORDER BY start_word_position`,
    [studentId],
  );
  const { start: frontier } = contiguousSuffix(rows.map((r) => [r.start_word_position, r.end_word_position]), lastPos);
  if (endPos > lastPos) return { ok: false, message: 'نهاية النطاق بعد آخر المصحف.' };
  if (startPos > endPos) return { ok: false, message: 'بداية النطاق بعد نهايته.' };
  if (frontier == null) {
    if (endPos !== lastPos) {
      return { ok: false, message: 'أول حفظ جديد لازم يبدأ من آخر المصحف (سورة الناس) ويمشي لورا. النطاق ده مش متصل بآخر المصحف، فبيتسجل مراجعة.' };
    }
    return { ok: true, frontier: null };
  }
  if (endPos < frontier - 1) {
    return { ok: false, message: `النطاق مش متصل بالمحفوظ. الطالب واقف عند ${await verseKeyAt(q, frontier)}، والحفظ الجديد لازم يكمّل من هناك لورا. النطاق ده مراجعة.` };
  }
  if (startPos >= frontier) {
    return { ok: false, message: 'النطاق جوّه المحفوظ خلاص؛ الموضع ما بيتحسبش مرتين. ده مراجعة.' };
  }
  return { ok: true, frontier };
}

export async function verseKeyAt(q, wordPos) {
  const { rows } = await q.query(
    'SELECT v.verse_key FROM quran_words w JOIN quran_verses v ON v.id = w.verse_id WHERE w.position >= $1 ORDER BY w.position LIMIT 1',
    [wordPos],
  );
  return rows[0]?.verse_key || '—';
}

/** بيحسب الرصيد والمستوى من الحركات المعتمدة ويحدّث الملخص. */
export async function recomputeStudentProgress(q, studentId, { actor, reason = 'إعادة حساب بعد اعتماد', req = null } = {}) {
  const lastPos = await lastWordPosition(q);
  const { rows } = await q.query(
    `SELECT start_word_position AS s, end_word_position AS e FROM progress_entries
      WHERE student_id = $1 AND status = 'active'`,
    [studentId],
  );
  const { start: frontier } = contiguousSuffix(rows.map((r) => [r.s, r.e]), lastPos);
  const ranges = await juzRanges(q);

  let juzCompleted = 0;
  let versesCovered = 0;
  if (frontier != null) {
    for (const r of ranges) if (r.firstPos >= frontier) juzCompleted += 1;
    const v = await q.query(
      `SELECT count(*)::int AS n FROM quran_verses v
        WHERE v.position >= (SELECT v2.position FROM quran_words w JOIN quran_verses v2 ON v2.id = w.verse_id
                              WHERE w.position >= $1 ORDER BY w.position LIMIT 1)`,
      [frontier],
    );
    versesCovered = Number(v.rows[0].n);
  }
  const level = levelForJuz(juzCompleted);
  const prev = (await q.query('SELECT * FROM student_progress WHERE student_id = $1', [studentId])).rows[0];
  const frontierVerse = frontier != null ? await verseKeyAt(q, frontier) : null;

  await q.query(
    `INSERT INTO student_progress (student_id, juz_completed, level_code, verses_covered, frontier_verse, updated_at)
     VALUES ($1,$2,$3,$4,$5,now())
     ON CONFLICT (student_id) DO UPDATE SET juz_completed = $2, level_code = $3, verses_covered = $4, frontier_verse = $5, updated_at = now()`,
    [studentId, juzCompleted, level?.code ?? null, versesCovered, frontierVerse],
  );

  if ((prev?.level_code ?? null) !== (level?.code ?? null)) {
    await q.query(
      `INSERT INTO student_level_history (student_id, from_level, to_level, juz_at_transition, reason)
       VALUES ($1,$2,$3,$4,$5)`,
      [studentId, prev?.level_code ?? null, level?.code ?? null, juzCompleted, reason],
    );
    await writeAudit(q, {
      actor, action: 'level.changed', entityType: 'student', entityId: studentId,
      oldValues: { level: prev?.level_code ?? null, juz: prev?.juz_completed ?? 0 },
      newValues: { level: level?.code ?? null, juz: juzCompleted }, reason, req,
    });
  }
  return {
    juzCompleted,
    levelCode: level?.code ?? null,
    levelName: level?.nameAr ?? null,
    versesCovered,
    frontierVerse,
    previousJuz: Number(prev?.juz_completed ?? 0),
  };
}
