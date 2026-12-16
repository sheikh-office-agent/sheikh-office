// المصحف: ٦٠٤ صفحة، ١٥ سطر في الصفحة، والنص العثماني من Quran Foundation Content API.
// الـAPI ما بيوفّرش رقم السطر لكل كلمة، فالسطور بتتحسب هنا بتوزيع عدد الحروف على ١٥ سطر.
// التوزيع ثابت لنفس الصفحة في كل مرة، ومكتوب في الـREADME كخروج عن نص الخطة.

export const PAGE_COUNT = 604;
export const LINES_PER_PAGE = 15;

export async function pageData(q, page) {
  const n = Math.min(PAGE_COUNT, Math.max(1, Number(page) || 1));
  const { rows } = await q.query(
    `SELECT v.verse_key, v.page_number, v.juz_number, v.hizb_number, v.rub_number, v.position,
            s.id AS surah_id, s.name_arabic AS surah_name,
            json_agg(json_build_object('id', w.id, 'text', w.text) ORDER BY w.word_index) AS words
       FROM quran_verses v
       JOIN quran_surahs s ON s.id = v.surah_id
       JOIN quran_words w ON w.verse_id = v.id
      WHERE v.page_number = $1
      GROUP BY v.id, s.id, s.name_arabic
      ORDER BY v.position`,
    [n],
  );
  return { page: n, verses: rows };
}

export async function surahIndex(q) {
  const { rows } = await q.query(
    `SELECT s.id, s.name_arabic, s.name_simple, s.verses_count,
            min(v.page_number) AS first_page
       FROM quran_surahs s JOIN quran_verses v ON v.surah_id = s.id
      GROUP BY s.id ORDER BY s.id`,
  );
  return rows.map((r) => ({ ...r, first_page: Number(r.first_page) }));
}

export async function juzPages(q) {
  const { rows } = await q.query(
    `SELECT juz_number, min(page_number) AS first_page, max(page_number) AS last_page
       FROM quran_verses GROUP BY juz_number ORDER BY juz_number`,
  );
  return rows.map((r) => ({ juz: Number(r.juz_number), firstPage: Number(r.first_page), lastPage: Number(r.last_page) }));
}

export async function pageOfVerse(q, verseKey) {
  const { rows } = await q.query('SELECT page_number FROM quran_verses WHERE verse_key = $1', [verseKey]);
  return rows[0] ? Number(rows[0].page_number) : null;
}

/** أول صفحة فيها كلمة معيّنة — بتستخدم في الرجوع لنطاق التسميع. */
export async function pageOfWord(q, wordId) {
  const { rows } = await q.query('SELECT page_number FROM quran_words WHERE id = $1', [wordId]);
  return rows[0] ? Number(rows[0].page_number) : null;
}

/**
 * توزيع كلمات الصفحة على ١٥ سطر: كل سطر بياخد حصة من عدد الحروف،
 * وآخر كلمة في كل آية بتشيل علامة رقم الآية.
 */
export function layoutLines(verses) {
  const words = [];
  for (const v of verses) {
    const ws = v.words || [];
    const firstOfSurah = Number(v.verse_key.split(':')[1]) === 1;
    ws.forEach((w, i) => words.push({
      id: w.id,
      text: w.text,
      verseKey: v.verse_key,
      ayah: v.verse_key.split(':')[1],
      surahName: v.surah_name,
      surahStart: firstOfSurah && i === 0,
      ayahEnd: i === ws.length - 1,
    }));
  }
  const lines = Array.from({ length: LINES_PER_PAGE }, () => []);
  if (!words.length) return lines;
  const weight = (w) => w.text.length + 2;
  const total = words.reduce((n, w) => n + weight(w), 0);
  const per = total / LINES_PER_PAGE;
  let line = 0;
  let acc = 0;
  for (const w of words) {
    lines[line].push(w);
    acc += weight(w);
    if (line < LINES_PER_PAGE - 1 && acc >= per * (line + 1)) line += 1;
  }
  return lines;
}

/** ملخص الصفحة: السور والجزء — بيتعرض في شريط التنقل. */
export function pageSummary(verses) {
  if (!verses.length) return { surahs: [], juz: null, hizb: null };
  return {
    surahs: [...new Set(verses.map((v) => v.surah_name))],
    juz: Number(verses[0].juz_number),
    hizb: Number(verses[0].hizb_number),
  };
}
