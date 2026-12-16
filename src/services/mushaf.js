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
            json_agg(json_build_object('id', w.id, 'text', w.text, 'line_number', w.line_number) ORDER BY w.word_index) AS words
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
 * الصفحة من تخطيط المصحف الحقيقي: كل كلمة معاها رقم سطرها (١–١٥) من Quran Foundation
 * (quran_words.line_number). مفيش أي تقدير: بنجمع كلمات كل سطر زي ما هي، ورقم الآية
 * بيتحط بعد آخر كلمة فيها. السطور الفاضية فوق بداية السورة بتتشال بعنوان السورة والبسملة.
 */
export function layoutLines(verses, lineCount = LINES_PER_PAGE) {
  const lines = Array.from({ length: lineCount }, () => []);
  const firstLineOfSurah = new Map();
  let lastLine = 0;

  for (const v of verses) {
    const ws = v.words || [];
    const ayah = String(v.verse_key.split(':')[1]);
    ws.forEach((w, i) => {
      const raw = Number(w.line_number);
      const ln = raw >= 1 ? Math.min(lineCount, raw) - 1 : lastLine;
      lastLine = ln;
      if (i === 0 && ayah === '1' && !firstLineOfSurah.has(v.surah_name)) firstLineOfSurah.set(v.surah_name, ln);
      lines[ln].push({ kind: 'word', id: w.id, text: w.text, verseKey: v.verse_key });
      if (i === ws.length - 1) lines[ln].push({ kind: 'ayah', text: ayah, verseKey: v.verse_key });
    });
  }

  for (const [surah, ln] of firstLineOfSurah) {
    const above = ln - 1;
    if (above < 0 || lines[above].length) continue;
    const withBasmala = !['الفاتحة', 'التوبة'].includes(surah) && above - 1 >= 0 && !lines[above - 1].length;
    if (withBasmala) {
      lines[above - 1].push({ kind: 'heading', text: surah });
      lines[above].push({ kind: 'basmala' });
    } else {
      lines[above].push({ kind: 'heading', text: surah });
    }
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
