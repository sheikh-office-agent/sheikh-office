// المستويات الستة — قرار المكتب ١٦ ديسمبر ٢٠٢٦، مقاسة من آخر المصحف لورا.
// ربع يس = من الجزء ٢٣ للجزء ٣٠ = ٨ أجزاء.
export const LEVELS = [
  { code: 'juz_amma',   nameAr: 'جزء عمّ',      minJuz: 1 },
  { code: 'last_ten',   nameAr: 'العشر الأخير', minJuz: 3 },
  { code: 'ruba_yasin', nameAr: 'ربع يس',       minJuz: 8 },
  { code: 'half_quran', nameAr: 'نصف القرآن',   minJuz: 15 },
  { code: 'twenty_juz', nameAr: 'عشرين جزء',    minJuz: 20 },
  { code: 'khatm',      nameAr: 'خاتم',         minJuz: 30 },
];

export function levelForJuz(juz) {
  const n = Number(juz) || 0;
  let found = null;
  for (const l of LEVELS) if (n >= l.minJuz) found = l;
  return found;
}

export function nextLevel(juz) {
  const n = Number(juz) || 0;
  return LEVELS.find((l) => l.minJuz > n) || null;
}

export function levelName(code) {
  return LEVELS.find((l) => l.code === code)?.nameAr || 'تحت الجزء';
}

/** بيرجّع نطاق كل جزء بمواضع الكلمات: أول وآخر موضع. */
export async function juzRanges(q) {
  const { rows } = await q.query(
    `SELECT v.juz_number, min(w.position) AS first_pos, max(w.position) AS last_pos
       FROM quran_words w JOIN quran_verses v ON v.id = w.verse_id
      GROUP BY v.juz_number ORDER BY v.juz_number`,
  );
  return rows.map((r) => ({ juz: Number(r.juz_number), firstPos: Number(r.first_pos), lastPos: Number(r.last_pos) }));
}
