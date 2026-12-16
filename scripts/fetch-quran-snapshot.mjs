// Fetches the Uthmani text with Madinah pagination from the Quran Foundation
// public content API (api.quran.com, v4) and writes a snapshot the app can seed from.
// Terms: text is stored unaltered, attributed to Quran Foundation, and the weekly
// refresh job compares the fingerprint and records every update before applying it.
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const BASE = 'https://api.quran.com/api/v4';
const OUT = new URL('../data/quran-snapshot.json', import.meta.url).pathname;

async function get(path) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(BASE + path, { headers: { accept: 'application/json' } });
    if (res.ok) return res.json();
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      continue;
    }
    throw new Error(`${path} -> ${res.status} ${await res.text()}`);
  }
  throw new Error(`${path} failed after retries`);
}

const chaptersRes = await get('/chapters?language=ar');
const mushafsRes = await get('/mushafs');
const mushaf = mushafsRes.mushafs.find((m) => m.id === 1) || mushafsRes.mushafs.find((m) => m.mushaf_type === 'madani');

const chapters = chaptersRes.chapters.map((c) => ({
  id: c.id,
  name_arabic: c.name_arabic,
  name_simple: c.name_simple,
  verses_count: c.verses_count,
  revelation_place: c.revelation_place,
}));

const verses = [];
for (const ch of chapters) {
  const data = await get(`/verses/by_chapter/${ch.id}?fields=text_uthmani&per_page=300&page=1`);
  for (const v of data.verses) {
    verses.push({
      k: v.verse_key,
      t: v.text_uthmani,
      p: v.page_number,
      j: v.juz_number,
      h: v.hizb_number,
      r: v.rub_el_hizb_number,
    });
  }
  process.stderr.write(`\r${ch.id}/114`);
}
process.stderr.write('\n');

const payload = {
  source: {
    name: 'Quran Foundation Content API',
    endpoint: BASE,
    mushaf_id: 1,
    mushaf: mushaf ? { name: mushaf.name, pages_count: mushaf.pages_count, lines_per_page: mushaf.lines_per_page, type: mushaf.mushaf_type, qirat: mushaf.qirat?.name } : null,
    fetched_at: new Date().toISOString(),
    terms: 'Text displayed unaltered, attributed to Quran Foundation, stored copy refreshed at least weekly.',
  },
  chapters,
  verses,
};
const body = JSON.stringify(payload);
const checksum = createHash('sha256').update(body).digest('hex');
writeFileSync(OUT, JSON.stringify({ ...payload, checksum }, null, 0));
console.log(JSON.stringify({ verses: verses.length, chapters: chapters.length, checksum, bytes: body.length }));
