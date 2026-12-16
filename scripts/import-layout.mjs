// استيراد تخطيط المصحف الحقيقي: رقم السطر (١–١٥) ورقم الصفحة لكل كلمة من Quran Foundation Content API.
// بيشغّل مرة واحدة بعد تحميل النص: node scripts/import-layout.mjs
import { openDb } from '../src/db/index.js';

const BASE = 'https://api.quran.com/api/v4';
const PER_PAGE = 50;

async function getJson(url) {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const res = await fetch(url);
    if (res.ok) return res.json();
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 800 * attempt));
      continue;
    }
    throw new Error(`${url} -> ${res.status}`);
  }
  throw new Error(`${url} -> فشل بعد ٤ محاولات`);
}

async function chapterVerses(surah) {
  const out = [];
  let page = 1;
  let totalPages = 1;
  do {
    const data = await getJson(`${BASE}/verses/by_chapter/${surah}?words=true&word_fields=line_number,page_number,text_uthmani&per_page=${PER_PAGE}&page=${page}`);
    out.push(...(data.verses || []));
    totalPages = data.pagination?.total_pages || 1;
    page += 1;
  } while (page <= totalPages);
  return out;
}

/** تنضيف النص للمقارنة: نشيل التشكيل وعلامات الوقف والمدّات ونوحّد الألف. */
export function norm(text) {
  return String(text ?? '')
    .replace(/[\u064B-\u0652\u0670\u06D6-\u06ED\u0640\u0610-\u061A\u08D3-\u08FF]/g, '')
    .replace(/\u0671/g, '\u0627')
    .replace(/\u0649/g, '\u064A')
    .replace(/\s+/g, '')
    .trim();
}

/** مطابقة كلماتنا بكلمات الـAPI: LCS على النص المنضّف، والمختلف بياخد سطر اللي قبله. */
export function alignWords(ours, api) {
  const n = ours.length;
  const m = api.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = norm(ours[i].text) === norm(api[j].text_uthmani ?? api[j].text) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const match = new Array(n).fill(-1);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (norm(ours[i].text) === norm(api[j].text_uthmani ?? api[j].text)) { match[i] = j; i += 1; j += 1; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i += 1;
    else j += 1;
  }
  return match;
}

export async function importLayout(db, { log = () => {}, from = 1, to = 114 } = {}) {
  const stats = { verses: 0, words: 0, updated: 0, missingLine: 0, countMismatch: 0, mismatchVerses: [], missingPages: new Set() };

  // كل كلماتنا مرة واحدة، مجمّعة بالآية — بدل استعلام لكل آية.
  const ours = new Map();
  const { rows: allWords } = await db.query(
    `SELECT w.id, w.text, v.verse_key FROM quran_words w JOIN quran_verses v ON v.id = w.verse_id ORDER BY w.position`,
  );
  for (const row of allWords) {
    if (!ours.has(row.verse_key)) ours.set(row.verse_key, []);
    ours.get(row.verse_key).push(row);
  }

  const chapters = [];
  for (let i = from; i <= to; i += 6) {
    const batch = [];
    for (let surah = i; surah < Math.min(i + 6, to + 1); surah += 1) batch.push(chapterVerses(surah));
    chapters.push(...(await Promise.all(batch)));
  }

  const ids = [];
  const lines = [];
  const pages = [];
  for (const verses of chapters) {
    for (const v of verses) {
      stats.verses += 1;
      const apiWords = (v.words || []).filter((w) => w.char_type_name !== 'end');
      const rowWords = ours.get(v.verse_key) || [];
      if (rowWords.length !== apiWords.length) {
        stats.countMismatch += 1;
        stats.mismatchVerses.push(`${v.verse_key} (عندنا ${rowWords.length} / الـAPI ${apiWords.length})`);
      }
      const match = alignWords(rowWords, apiWords);
      const firstMatch = match.findIndex((m) => m >= 0);
      let lastApi = firstMatch >= 0 ? apiWords[match[firstMatch]] : null;
      rowWords.forEach((row, i) => {
        const api = match[i] >= 0 ? apiWords[match[i]] : lastApi;
        if (!api || api.line_number == null) {
          stats.missingLine += 1;
          if (api?.page_number) stats.missingPages.add(api.page_number);
          return;
        }
        lastApi = api;
        ids.push(row.id);
        lines.push(Number(api.line_number));
        pages.push(Number(api.page_number));
      });
    }
  }

  for (let k = 0; k < ids.length; k += 4000) {
    const { rows: done } = await db.query(
      `UPDATE quran_words w SET line_number = v.line, page_number = v.page
         FROM (SELECT unnest($1::text[]) AS id, unnest($2::int[]) AS line, unnest($3::int[]) AS page) v
        WHERE w.id = v.id
        RETURNING w.id`,
      [ids.slice(k, k + 4000), lines.slice(k, k + 4000), pages.slice(k, k + 4000)],
    );
    stats.updated += done.length;
  }
  stats.words = ids.length;
  log(`اتحدّث ${stats.updated} كلمة من ${stats.verses} آية`);
  return stats;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = await openDb();
  const stats = await importLayout(db, { log: (m) => process.stdout.write(`${m}\n`) });
  console.log(JSON.stringify({
    verses: stats.verses,
    updated: stats.updated,
    missingLine: stats.missingLine,
    missingPages: [...stats.missingPages],
    countMismatch: stats.countMismatch,
    mismatchVerses: stats.mismatchVerses.slice(0, 20),
  }, null, 2));
  await db.close?.();
}
