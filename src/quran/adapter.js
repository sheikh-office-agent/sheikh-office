// محوّل النص القرآني: نقطة واحدة بتمر منها كل قراءة للنص، عشان مصدر المجمع
// (مجمع الملك فهد) يقدر يستبدل بيانات Quran Foundation من غير ما يتغير أي كود تاني.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SNAPSHOT_PATH = path.join(here, '..', '..', 'data', 'quran-snapshot.json');

export const ATTRIBUTION = 'النص القرآني من Quran Foundation Content API (مصحف المدينة، ٦٠٤ صفحات، ١٥ سطرًا).';

export function readSnapshot(file = SNAPSHOT_PATH) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

// البصمة على النص نفسه بس (السور والآيات)، مش على وقت الجلب، عشان المقارنة الأسبوعية تبقى ذات معنى.
export function checksumOf(snapshot) {
  const body = JSON.stringify({ chapters: snapshot.chapters, verses: snapshot.verses });
  return createHash('sha256').update(body).digest('hex');
}

/** يجيب نفس الشكل من الـAPI الحقيقي. المفتاح اختياري؛ الـAPI العام بيشتغل من غيره. */
export async function fetchFromApi({ base = process.env.QURAN_API_BASE || 'https://api.quran.com/api/v4', apiKey = process.env.QURAN_API_KEY } = {}) {
  const headers = { accept: 'application/json' };
  if (apiKey) headers['x-auth-token'] = apiKey;
  const get = async (p) => {
    const res = await fetch(base + p, { headers });
    if (!res.ok) throw new Error(`Quran API ${p} -> ${res.status}`);
    return res.json();
  };
  const chaptersRes = await get('/chapters?language=ar');
  const mushafsRes = await get('/mushafs');
  const mushaf = (mushafsRes.mushafs || []).find((m) => m.id === Number(process.env.QURAN_MUSHAF_ID || 1))
    || (mushafsRes.mushafs || []).find((m) => m.mushaf_type === 'madani');
  const chapters = chaptersRes.chapters.map((c) => ({
    id: c.id, name_arabic: c.name_arabic, name_simple: c.name_simple,
    verses_count: c.verses_count, revelation_place: c.revelation_place,
  }));
  const verses = [];
  for (const ch of chapters) {
    const data = await get(`/verses/by_chapter/${ch.id}?fields=text_uthmani&per_page=300&page=1`);
    for (const v of data.verses) {
      verses.push({ k: v.verse_key, t: v.text_uthmani, p: v.page_number, j: v.juz_number, h: v.hizb_number, r: v.rub_el_hizb_number });
    }
  }
  return {
    source: {
      name: 'Quran Foundation Content API', endpoint: base, mushaf_id: Number(process.env.QURAN_MUSHAF_ID || 1),
      mushaf: mushaf ? { name: mushaf.name, pages_count: mushaf.pages_count, lines_per_page: mushaf.lines_per_page, type: mushaf.mushaf_type, qirat: mushaf.qirat?.name } : null,
      fetched_at: new Date().toISOString(),
      terms: 'Text displayed unaltered, attributed to Quran Foundation, stored copy refreshed at least weekly.',
    },
    chapters, verses,
  };
}

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

/** يستورد نسخة كاملة: السور، الآيات، الكلمات، ويسجل المصدر والبصمة. */
export async function importSnapshot(db, snapshot, { apply = true } = {}) {
  const checksum = checksumOf(snapshot);
  await db.exec('DELETE FROM quran_words; DELETE FROM quran_verses; DELETE FROM quran_surahs;');
  for (const ch of snapshot.chapters) {
    await db.query(
      'INSERT INTO quran_surahs (id, name_arabic, name_simple, verses_count, revelation_place) VALUES ($1,$2,$3,$4,$5)',
      [ch.id, ch.name_arabic, ch.name_simple, ch.verses_count, ch.revelation_place],
    );
  }
  let versePos = 0;
  let wordPos = 0;
  const verses = snapshot.verses;
  for (const batch of chunk(verses, 400)) {
    const values = [];
    const params = [];
    let i = 1;
    for (const v of batch) {
      versePos += 1;
      values.push(`($${i++},$${i++},$${i++},$${i++},$${i++},$${i++},$${i++},$${i++},$${i++})`);
      params.push(Number(v.k.split(':')[0]), Number(v.k.split(':')[1]), v.k, v.t, versePos, v.p, v.j, v.h, v.r);
    }
    await db.query(
      `INSERT INTO quran_verses (surah_id, ayah_number, verse_key, text_uthmani, position, page_number, juz_number, hizb_number, rub_number)
       VALUES ${values.join(',')}`,
      params,
    );
  }
  // الكلمات: معرّف ثابت <surah:ayah>:<index>، وترتيبها في المصحف كله.
  const verseRows = (await db.query('SELECT id, verse_key, text_uthmani, page_number FROM quran_verses ORDER BY position')).rows;
  let words = [];
  for (const v of verseRows) {
    const parts = v.text_uthmani.trim().split(/\s+/);
    parts.forEach((w, idx) => {
      wordPos += 1;
      words.push({ id: `${v.verse_key}:${idx + 1}`, verse_id: v.id, word_index: idx + 1, text: w, position: wordPos, page_number: v.page_number });
    });
  }
  for (const batch of chunk(words, 800)) {
    const values = [];
    const params = [];
    let i = 1;
    for (const w of batch) {
      values.push(`($${i++},$${i++},$${i++},$${i++},$${i++},$${i++})`);
      params.push(w.id, w.verse_id, w.word_index, w.text, w.position, w.page_number);
    }
    await db.query(
      `INSERT INTO quran_words (id, verse_id, word_index, text, position, page_number) VALUES ${values.join(',')}`,
      params,
    );
  }
  const src = snapshot.source || {};
  await db.query(
    `INSERT INTO quran_sources (name, version, mushaf_id, endpoint, checksum, verse_count, imported_at, last_refreshed_at, applied_at, notes)
     VALUES ($1,$2,$3,$4,$5,$6,now(),now(),$7,$8)`,
    [src.name || 'Quran Foundation Content API', src.mushaf?.name || 'Uthmani Hafs', src.mushaf_id || 1,
      src.endpoint || null, checksum, verses.length, apply ? new Date() : null, JSON.stringify(src.mushaf || {})],
  );
  return { checksum, verses: verses.length, words: words.length, chapters: snapshot.chapters.length };
}

/** المهمة الأسبوعية: بتجيب النسخة، تقارن البصمة، وبتسجل الفرق. التطبيق بيحتاج اعتماد. */
export async function refreshWeekly(db, fetcher = fetchFromApi) {
  const current = (await db.query('SELECT checksum, id FROM quran_sources ORDER BY id DESC LIMIT 1')).rows[0];
  const run = (await db.query('INSERT INTO quran_refresh_runs (checksum_before) VALUES ($1) RETURNING id', [current?.checksum ?? null])).rows[0];
  try {
    const snapshot = await fetcher();
    const checksum = checksumOf(snapshot);
    const changed = checksum !== current?.checksum;
    await db.query(
      `UPDATE quran_refresh_runs SET finished_at = now(), checksum_after = $1, changed = $2, applied = false,
         outcome = $3, detail = $4 WHERE id = $5`,
      [checksum, changed, changed ? 'pending_review' : 'unchanged',
        changed ? 'نسخة جديدة من المصدر، محتاجة مراجعة واعتماد قبل التطبيق' : 'نفس البصمة', run.id],
    );
    await db.query('UPDATE quran_sources SET last_refreshed_at = now() WHERE id = (SELECT max(id) FROM quran_sources)');
    return { changed, checksum, runId: run.id, snapshot: changed ? snapshot : null };
  } catch (err) {
    await db.query('UPDATE quran_refresh_runs SET finished_at = now(), outcome = $1, detail = $2 WHERE id = $3',
      ['error', String(err.message || err), run.id]);
    throw err;
  }
}
