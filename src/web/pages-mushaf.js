import { shell, esc } from './layout.js';
import { PAGE_COUNT, LINES_PER_PAGE, layoutLines, pageSummary } from '../services/mushaf.js';

function tokenHtml(t) {
  if (t.kind === 'heading') return `<span class="surahband">سورة ${esc(t.text)}</span>`;
  if (t.kind === 'basmala') return '<span class="basmala">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</span>';
  if (t.kind === 'ayah') return `<span class="ayah" data-verse="${esc(t.verseKey)}">${esc(t.text)}</span>`;
  return `<span class="word" data-word="${esc(t.id)}" data-verse="${esc(t.verseKey)}">${esc(t.text)}</span>`;
}

export function mushafPage({ user, verses, page, surahs, juz, backHref, backLabel, flash, error }) {
  const lines = layoutLines(verses);
  const summary = pageSummary(verses);
  const rows = lines.map((tokens, i) => {
    const heading = tokens.length > 0 && tokens.every((t) => t.kind === 'heading' || t.kind === 'basmala');
    const cls = ['mline', heading ? 'head' : ''].filter(Boolean).join(' ');
    return `<div class="${cls}" data-line="${i + 1}">${tokens.map(tokenHtml).join(' ')}</div>`;
  }).join('');
  // الصفحة بتترسم بعرض طبيعي ثابت وبعدين بتتصغّر كلها لتدخل في عرض الشاشة، فمفيش سحب أفقي.
  const fitScript = `
(function(){
  var frame=document.querySelector('.mushaf .frame.lines');
  if(!frame) return;
  var inner=frame.querySelector('.page-inner');
  if(!inner) return;
  function fit(){
    inner.style.transform='none';
    var natural=inner.offsetWidth, height=inner.offsetHeight, avail=frame.clientWidth;
    if(!natural||!avail) return;
    var k=Math.min(1, (avail-2)/natural);
    inner.style.transform='scale('+k+')';
    frame.style.height=Math.round(height*k+16)+'px';
  }
  fit();
  window.addEventListener('resize', fit);
  if(document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
})();`;
  return shell({
    title: `المصحف · صفحة ${page}`,
    user, active: '/mushaf', script: fitScript,
    body: `<div class="hero"><div class="kicker">${backHref ? `<a href="${esc(backHref)}">← ${esc(backLabel || 'رجوع')}</a>` : `مصحف المدينة · ${LINES_PER_PAGE} سطر`}</div>
        <h1>المصحف</h1>
        <div class="sub">${esc(summary.surahs.join(' · '))}${summary.juz ? ` · الجزء ${summary.juz}` : ''}</div></div>
      ${flash ? `<div class="banner ok">${esc(flash)}</div>` : ''}${error ? `<div class="banner bad">${esc(error)}</div>` : ''}
      <div class="mushaf">
        <div class="meta">
          <a class="btn small" href="/mushaf?page=${Math.max(1, page - 1)}" aria-label="السابق">‹</a>
          <div class="grow" style="text-align:center">
            <div class="small strong">صفحة ${page} من ${PAGE_COUNT}</div>
            <div class="tiny muted">${esc(summary.surahs.join(' · ') || '—')}</div>
          </div>
          <a class="btn small" href="/mushaf?page=${Math.min(PAGE_COUNT, page + 1)}" aria-label="التالي">›</a>
        </div>
        <div class="frame lines"><div class="page-inner">${rows}</div></div>
        <div class="attrib">النص القرآني من Quran Foundation Content API · مصحف المدينة ٦٠٤ صفحة · ١٥ سطرًا</div>
      </div>
      <div class="card">
        <div class="head"><h2>انتقال</h2></div>
        <form method="get" action="/mushaf" class="grid two">
          <div class="field"><label for="surah">السورة</label>
            <select class="input" id="surah" name="surah" onchange="this.form.submit()">
              <option value="">— اختار سورة —</option>
              ${surahs.map((s) => `<option value="${s.id}" ${summary.surahs.includes(s.name_arabic) ? 'selected' : ''}>${s.id}. ${esc(s.name_arabic)} · صفحة ${s.first_page}</option>`).join('')}
            </select></div>
          <div class="field"><label for="page">الصفحة (١–${PAGE_COUNT})</label>
            <div style="display:flex;gap:6px"><input class="input num" id="page" name="page" type="number" min="1" max="${PAGE_COUNT}" value="${page}">
            <button class="btn small" type="submit">اذهب</button></div></div>
        </form>
        <div class="sep"></div>
        <div class="juzchips">${juz.map((j) => `<a class="chip ${j.juz === summary.juz ? 'gold' : ''}" href="/mushaf?page=${j.firstPage}">جزء ${j.juz}</a>`).join('')}</div>
      </div>`,
  });
}
