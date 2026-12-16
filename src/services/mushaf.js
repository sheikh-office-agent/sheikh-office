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
 * توزيع الصفحة على ١٥ سطر بترتيب المصحف:
 * - عنوان السورة سطر لوحده، والبسملة سطر لوحده (ما عدا الفاتحة والتوبة).
 * - كل آية: كلماتها بالترتيب، ورقم الآية بعد آخر كلمة فيها — ما بيتفصلش عنها أبدًا.
 * - الآية الطويلة ممكن تتقسم على أكتر من سطر، ورقمها بيفضل مع آخر كلمة.
 * - ميزان السطر بيتحسب من الفاضل على السطور الفاضلة، فالصفحة بتتوزع بالتساوي.
 */
export function layoutLines(verses, lineCount = LINES_PER_PAGE) {
  const tokens = [];
  for (const v of verses) {
    const ws = v.words || [];
    const ayah = String(v.verse_key.split(':')[1]);
    const surah = v.surah_name;
    if (Number(ayah) === 1) {
      const withBasmala = !['الفاتحة', 'التوبة'].includes(surah);
      tokens.push({
        kind: 'heading', text: surah, basmala: withBasmala,
        weight: 46 + (withBasmala ? 34 : 0),
      });
    }
    ws.forEach((w) => tokens.push({ kind: 'word', id: w.id, text: w.text, verseKey: v.verse_key, weight: w.text.length + 2 }));
    tokens.push({ kind: 'ayah', text: ayah, verseKey: v.verse_key, weight: 5 });
  }
  if (!tokens.length) return Array.from({ length: lineCount }, () => ({ tokens: [], weight: 0, target: 0 }));

  const headingTokens = tokens.filter((t) => t.kind === 'heading');
  const headingWeight = headingTokens.reduce((n, t) => n + t.weight, 0);
  const textLines = Math.max(1, lineCount - headingTokens.length);
  const textWeight = tokens.reduce((n, t) => n + t.weight, 0) - headingWeight;
  const target = textWeight / textLines;

  const lines = [];
  let cur = [];
  let curWeight = 0;
  const pushLine = () => {
    lines.push({ tokens: cur, weight: curWeight, target });
    cur = [];
    curWeight = 0;
  };

  for (const t of tokens) {
    if (t.kind === 'heading') {
      if (cur.length) pushLine();
      lines.push({ tokens: [t], weight: t.weight, target: t.weight, heading: true });
      continue;
    }
    if (cur.length && curWeight + t.weight > target * 1.02 && lines.length < lineCount - 1) pushLine();
    // رقم الآية ما يبدأش سطر لوحده: بينزل معاه آخر كلمة من السطر اللي قبله
    if (t.kind === 'ayah' && !cur.length && lines.length) {
      const prev = lines[lines.length - 1];
      const lastTok = prev.tokens[prev.tokens.length - 1];
      if (lastTok && lastTok.kind === 'word') {
        prev.tokens.pop();
        prev.weight -= lastTok.weight;
        cur.push(lastTok);
        curWeight += lastTok.weight;
      }
    }
    cur.push(t);
    curWeight += t.weight;
  }
  if (cur.length) pushLine();

  while (lines.length < lineCount) lines.push({ tokens: [], weight: 0, target: 0 });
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
