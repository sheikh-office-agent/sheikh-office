import { shell, esc, banner, empty, fmtDate, fmtTime, fmtShort, fmtNum, roleLabel } from './layout.js';
import { ERROR_TYPES } from '../services/recitation.js';

const STATUS_LABEL = { scheduled: 'مجدولة', open: 'مفتوحة', in_progress: 'جارية', completed: 'منتهية', cancelled: 'ملغاة' };
const ATT_LABEL = { present: 'حاضر', absent: 'غائب', late: 'متأخر' };

export function sheikhHome({ user, sessions, today, stats }) {
  const todayRows = sessions.filter((s) => s.scheduled_date === today);
  const other = sessions.filter((s) => s.scheduled_date !== today);
  const card = (s) => `<a class="item link" href="/sessions/${s.id}">
      <div class="grow">
        <div class="title">${esc(s.group_name || s.group_code)}</div>
        <div class="meta">${esc(fmtDate(s.scheduled_date))} · ${esc(fmtTime(s.starts_at))} · ${esc(s.student_count)} طالب</div>
      </div>
      <span class="chip ${s.status === 'completed' ? '' : 'gold'}">${esc(STATUS_LABEL[s.status] || s.status)}</span>
    </a>`;
  return shell({
    title: 'الحصص', user, active: '/sheikh',
    body: `<div class="hero"><div class="kicker">${esc(fmtDate(today))}</div>
        <h1>حصص النهارده</h1>
        <div class="sub">${stats.groups} مجموعة · ${stats.students} طالب</div></div>
      <div class="card">
        <div class="head"><h2>النهارده</h2><span class="chip">${todayRows.length}</span></div>
        ${todayRows.length ? `<div class="list">${todayRows.map(card).join('')}</div>` : empty('مفيش حصة مجدولة النهارده.')}
      </div>
      ${other.length ? `<div class="card"><div class="head"><h2>قريب</h2></div><div class="list">${other.map(card).join('')}</div></div>` : ''}`,
  });
}

export function sessionPage({ user, session, students, drafts, flash, error }) {
  const recorded = students.filter((s) => s.attendance_status).length;
  const complete = recorded === students.length && students.length > 0;
  const draftByStudent = Object.fromEntries(drafts.map((d) => [d.student_id, d]));
  return shell({
    title: session.group_name || session.group_code, user, active: '/sheikh',
    body: `<div class="hero"><div class="kicker"><a href="/sheikh">← الحصص</a></div>
        <h1>${esc(session.group_name || session.group_code)}</h1>
        <div class="sub">${esc(fmtDate(session.scheduled_date))} · ${esc(fmtTime(session.starts_at))} · ${esc(session.teacher_name)}</div></div>
      ${banner(flash, 'ok')}${banner(error, 'bad')}
      <div class="card">
        <div class="head"><h2>الحضور</h2><span class="chip ${complete ? 'green' : 'gold'}">${recorded}/${students.length}</span></div>
        <form method="post" action="/sessions/${session.id}/attendance">
          <div class="list">
          ${students.map((s) => `<div class="item" style="flex-direction:column;align-items:stretch">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
              <div class="grow"><div class="title">${esc(s.full_name)}</div><div class="meta">${esc(s.file_no)}</div></div>
              ${draftByStudent[s.id] ? `<span class="chip gold">مسودة تسميع</span>` : ''}
            </div>
            <div class="seg">
              <label><input type="radio" name="att_${s.id}" value="present" ${s.attendance_status === 'present' ? 'checked' : ''}><span class="present">حاضر</span></label>
              <label><input type="radio" name="att_${s.id}" value="late" ${s.attendance_status === 'late' ? 'checked' : ''}><span class="late">متأخر</span></label>
              <label><input type="radio" name="att_${s.id}" value="absent" ${s.attendance_status === 'absent' ? 'checked' : ''}><span class="absent">غائب</span></label>
            </div>
          </div>`).join('')}
          </div>
          <div class="actions"><button class="btn primary" type="submit">حفظ الحضور</button></div>
        </form>
        ${session.status !== 'completed' ? `<form method="post" action="/sessions/${session.id}/end" style="margin-top:8px">
          <button class="btn" ${complete ? '' : 'disabled'} type="submit">إنهاء الحصة</button>
          ${complete ? '' : `<div class="tiny muted" style="margin-top:6px;text-align:center">لازم تسجل حضور كل الطلاب الأول.</div>`}
        </form>` : `<div class="banner ok">الحصة خلصت.</div>`}
      </div>
      <div class="card">
        <div class="head"><h2>التسميع</h2><a class="btn small" href="/sessions/${session.id}/approve">اعتماد</a></div>
        ${students.length ? `<div class="list">${students.map((s) => {
          const d = draftByStudent[s.id];
          return `<a class="item link" href="/sessions/${session.id}/students/${s.id}">
            <div class="grow"><div class="title">${esc(s.full_name)}</div>
              <div class="meta">${d ? `${esc(d.type === 'review' ? 'مراجعة' : 'حفظ جديد')} · ${esc(d.scope_start_verse_key)} → ${esc(d.scope_end_verse_key)} · ${d.error_count} خطأ` : 'مفيش تسميع مسجل'}</div></div>
            <span class="chip">${d ? 'تعديل' : 'تسجيل'}</span></a>`;
        }).join('')}</div>` : empty('مفيش طلاب في المجموعة.')}
      </div>`,
  });
}

function mushafBlock({ verses, page, pages, progress }) {
  const rows = verses.map((v) => `<span class="verse" data-verse="${esc(v.verse_key)}">${v.words.map((w) => `<span class="word" data-word="${esc(w.id)}" data-text="${esc(w.text)}">${esc(w.text)}</span>`).join(' ')}<span class="ayah">${esc(v.verse_key.split(':')[1])}</span></span>`).join(' ');
  const surahNames = [...new Set(verses.map((v) => v.surah_name))].join(' · ');
  return `<div class="mushaf">
    <div class="meta">
      <a class="btn small" href="?page=${Math.max(1, page - 1)}">‹</a>
      <div class="grow" style="text-align:center"><div class="small strong">${esc(surahNames)}</div>
        <div class="tiny muted">صفحة ${page} من ${pages} · ${esc(verses[0]?.juz_number ? 'الجزء ' + verses[0].juz_number : '')}</div></div>
      <a class="btn small" href="?page=${Math.min(pages, page + 1)}">›</a>
    </div>
    <div class="tiny muted" style="text-align:center;margin-bottom:6px"><a href="/mushaf?page=${page}">افتح المصحف كامل</a></div>
    <div class="frame"><div class="qtext">${rows}</div></div>
    <div class="attrib">النص القرآني من Quran Foundation Content API · مصحف المدينة ٦٠٤ صفحات · ١٥ سطرًا</div>
    ${progress?.frontier_verse ? `<div class="tiny muted" style="text-align:center;margin-top:4px">الطالب واقف عند ${esc(progress.frontier_verse)}</div>` : ''}
  </div>`;
}

function errorSummary(errors) {
  const byVerse = new Map();
  for (const e of errors || []) {
    const key = `${e.verse_key}`;
    if (!byVerse.has(key)) byVerse.set(key, { verseKey: e.verse_key, surah: e.surah_name, ayah: e.verse_key.split(':')[1], items: [] });
    byVerse.get(key).items.push(e);
  }
  const rows = [...byVerse.values()];
  if (!rows.length) return '';
  return `<div class="card"><div class="head"><h2>ملخص الأخطاء</h2><span class="chip gold">${(errors || []).length} خطأ</span></div>
    <div class="list">${rows.map((r) => `<div class="item" style="flex-direction:column;align-items:stretch">
      <div class="title">${esc(r.surah)} · الآية ${esc(r.ayah)}</div>
      <div class="errchips" style="margin-top:6px">${r.items.map((e) => `<span class="chip">${esc(e.word_text)} · ${esc(ERROR_TYPES.find((t) => t.code === e.error_type)?.name || e.error_type)}</span>`).join('')}</div>
    </div>`).join('')}</div></div>`;
}

export function recitationPage({ user, session, student, verses, page, pages, progress, draft, errors, tab = 'mushaf', flash, error }) {
  const startWord = draft?.scope_start_word_id || '';
  const endWord = draft?.scope_end_word_id || '';
  const errJson = JSON.stringify((errors || []).map((e) => ({ wordId: e.word_id, type: e.error_type, text: e.word_text })));
  const state = JSON.stringify({ start: startWord, end: endWord, errors: (errors || []).map((e) => ({ wordId: e.word_id, type: e.error_type, text: e.word_text })) });
  const script = `
const KEY='rec:${student.id}:${session.id}';
let state = JSON.parse(sessionStorage.getItem(KEY) || 'null') || ${state};
if(!state.start && '${startWord}') state.start='${startWord}';
if(!state.end && '${endWord}') state.end='${endWord}';
const words=[...document.querySelectorAll('.word')];
function pos(id){return words.findIndex(w=>w.dataset.word===id);}
function paint(){
  words.forEach(w=>w.classList.remove('sel-start','sel-end','in-range'));
  words.forEach(w=>w.classList.remove('err-hifz','err-tajweed','err-tashkeel','err-hesitation','err-verse_order','err-other'));
  if(state.start){const el=words.find(w=>w.dataset.word===state.start); el&&el.classList.add('sel-start');}
  if(state.end){const el=words.find(w=>w.dataset.word===state.end); el&&el.classList.add('sel-end');
    const a=pos(state.start),b=pos(state.end); if(a>-1&&b>-1) for(let i=Math.min(a,b);i<=Math.max(a,b);i++) words[i].classList.add('in-range');}
  state.errors.forEach(e=>{const el=words.find(w=>w.dataset.word===e.wordId); if(el) el.classList.add('err-'+e.type);});
  const rng=document.getElementById('rng');
  if(rng) rng.textContent = state.start&&state.end ? ('من '+vkey(state.start)+' إلى '+vkey(state.end)) : (state.start? 'اختار آخر كلمة في النطاق':'اختار أول كلمة');
  document.getElementById('scope_start').value=state.start||'';
  document.getElementById('scope_end').value=state.end||'';
  document.getElementById('errors_json').value=JSON.stringify(state.errors);
  renderErrors();
}
function vkey(id){return (id||'').split(':').slice(0,2).join(':');}
function renderErrors(){
  const box=document.getElementById('errlist'); if(!box) return;
  box.innerHTML = state.errors.length? state.errors.map((e,i)=>'<div class="errow"><span class="w">'+e.text+'</span><span class="chip">'+label(e.type)+'</span><button type="button" class="x" data-i="'+i+'">✕</button></div>').join('') : '<div class="empty">مفيش أخطاء مسجلة.</div>';
  box.querySelectorAll('.x').forEach(b=>b.onclick=()=>{state.errors.splice(Number(b.dataset.i),1);save();});
}
function label(t){return {hifz:'حفظ',tajweed:'تجويد',tashkeel:'تشكيل أو نطق',hesitation:'تردد',verse_order:'ترتيب آيات',other:'أخرى'}[t]||t;}
function save(){sessionStorage.setItem(KEY,JSON.stringify(state));paint();}
let mode=(state.start&&!state.end)?'end':'start';
words.forEach(w=>w.onclick=()=>{
  if(!state.start||(state.start&&state.end)){state.start=w.dataset.word;state.end='';mode='end';}
  else if(mode==='start'){state.start=w.dataset.word;state.end='';mode='end';}
  else if(mode==='end'){state.end=w.dataset.word;mode='start';}
  save();
});
document.querySelectorAll('[data-tab]').forEach(a=>a.onclick=(e)=>{e.preventDefault();
  document.querySelectorAll('[data-pane]').forEach(p=>p.hidden = p.dataset.pane!==a.dataset.tab);
  document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('active',x===a));});
document.querySelectorAll('.errchips button').forEach(b=>b.onclick=()=>{
  const target=state.end||state.start; if(!target){alert('اختار كلمة من المصحف الأول.');return;}
  const el=words.find(w=>w.dataset.word===target);
  state.errors=state.errors.filter(e=>e.wordId!==target);
  state.errors.push({wordId:target,type:b.dataset.type,text:el?el.dataset.text:''});
  save();
});
document.getElementById('reset').onclick=()=>{state={start:'',end:'',errors:[]};save();};
paint();`;

  return shell({
    title: student.full_name, user, active: '/sheikh', script,
    body: `<div class="hero"><div class="kicker"><a href="/sessions/${session.id}">← ${esc(session.group_name || session.group_code)}</a></div>
        <h1>${esc(student.full_name)}</h1>
        <div class="sub">${esc(student.file_no)} · ${progress?.level_code ? 'المستوى: ' + esc(progress.level_name) : 'تحت الجزء'} · ${fmtNum(progress?.juz_completed)} جزء</div></div>
      ${banner(flash, 'ok')}${banner(error, 'bad')}
      <div class="tabs">
        <a href="#" data-tab="mushaf" class="${tab === 'mushaf' ? 'active' : ''}">المصحف</a>
        <a href="#" data-tab="errors" class="${tab === 'errors' ? 'active' : ''}">الأخطاء</a>
        <a href="#" data-tab="eval" class="${tab === 'eval' ? 'active' : ''}">التقييم والحفظ</a>
      </div>
      <form method="post" action="/sessions/${session.id}/students/${student.id}/recitation">
        <input type="hidden" id="scope_start" name="scope_start" value="">
        <input type="hidden" id="scope_end" name="scope_end" value="">
        <input type="hidden" id="errors_json" name="errors" value="[]">
        <div data-pane="mushaf">${mushafBlock({ verses, page, pages, progress })}</div>
        <div data-pane="errors" hidden>
          <div class="card"><div class="head"><h2>الأخطاء</h2><button type="button" class="btn small ghost" id="reset">تصفير</button></div>
            <p class="tiny muted">اختار كلمة من المصحف، وبعدين نوع الخطأ. أكتر من نوع على الكلمة نفسها مسموح.</p>
            <div class="errchips">${ERROR_TYPES.map((t) => `<button type="button" data-type="${t.code}">${esc(t.name)}</button>`).join('')}</div>
            <div class="sep"></div><div id="errlist" class="list"></div>
          </div>
          ${errorSummary(errors)}
        </div>
        <div data-pane="eval" hidden>
          <div class="card">
            <div class="kv"><span class="k">النطاق</span><span class="v" id="rng">—</span></div>
            <div class="field"><label>نوع التسميع</label>
              <select class="input" name="type">
                <option value="new_memorization" ${draft?.type !== 'review' ? 'selected' : ''}>حفظ جديد (بيزيد الرصيد)</option>
                <option value="review" ${draft?.type === 'review' ? 'selected' : ''}>مراجعة (بتتسجل ومش بتزود الرصيد)</option>
              </select></div>
            <div class="grid two">
              <div class="field"><label>الدرجة (0–100)</label><input class="input num" type="number" name="score" min="0" max="100" value="${draft?.score ?? ''}"></div>
              <div class="field"><label>النتيجة</label><select class="input" name="result">
                <option value="">—</option>
                <option value="mastered" ${draft?.result === 'mastered' ? 'selected' : ''}>متقن</option>
                <option value="repeat" ${draft?.result === 'repeat' ? 'selected' : ''}>إعادة</option>
              </select></div>
            </div>
            <div class="field"><label>ملاحظة الشيخ</label><textarea class="input" name="note" placeholder="اختياري">${esc(draft?.note || '')}</textarea></div>
            <div class="actions">
              <button class="btn" type="submit" name="action" value="save">حفظ مسودة</button>
              <button class="btn primary" type="submit" name="action" value="approve">اعتماد</button>
            </div>
            <p class="tiny muted" style="margin-top:8px">الاعتماد بيثبت الجلسة ويحدّث الرصيد والمستوى في نفس المعاملة. المراجعة مش بتزود الرصيد.</p>
          </div>
        </div>
      </form>`,
  });
}

export function approvePage({ user, session, drafts, flash, error }) {
  return shell({
    title: 'الاعتماد', user, active: '/sheikh',
    body: `<div class="hero"><div class="kicker"><a href="/sessions/${session.id}">← الحصة</a></div><h1>اعتماد التسميع</h1>
        <div class="sub">${esc(session.group_name || session.group_code)} · ${esc(fmtDate(session.scheduled_date))}</div></div>
      ${banner(flash, 'ok')}${banner(error, 'bad')}
      <div class="card">
        ${drafts.length ? `<form method="post" action="/sessions/${session.id}/approve">
          <div class="list">${drafts.map((d) => `<label class="item" style="align-items:flex-start">
            <input type="checkbox" name="ids" value="${d.id}" checked style="margin-top:6px">
            <div class="grow"><div class="title">${esc(d.student_name)}</div>
              <div class="meta">${esc(d.type === 'review' ? 'مراجعة' : 'حفظ جديد')} · ${esc(d.scope_start_verse_key)} → ${esc(d.scope_end_verse_key)} · ${esc(d.error_count)} خطأ · درجة ${esc(d.score ?? '—')}</div>
              ${d.result ? `<span class="chip ${d.result === 'mastered' ? 'green' : 'warn'}">${d.result === 'mastered' ? 'متقن' : 'إعادة'}</span>` : '<span class="chip bad">من غير نتيجة</span>'}
            </div></label>`).join('')}</div>
          <div class="actions"><button class="btn primary" type="submit">اعتماد المحدد</button></div>
          <p class="tiny muted" style="margin-top:8px">سيبت أي طالب من غير تحديد؟ جلسته تفضل مسودة. الاعتماد مش بيتكرر لو ضغطت مرتين.</p>
        </form>` : empty('مفيش جلسات تسميع مسودة في الحصة دي.')}
      </div>`,
  });
}

export function studentFilePage({ user, student, progress, recitations, attendance, levelHistory, notes, group, flash }) {
  const total = Number(attendance.present || 0) + Number(attendance.absent || 0) + Number(attendance.late || 0);
  const pct = total ? Math.round(((Number(attendance.present) + Number(attendance.late)) / total) * 100) : 0;
  return shell({
    title: student.full_name, user,
    body: `<div class="hero"><div class="kicker">${esc(student.file_no)}</div><h1>${esc(student.full_name)}</h1>
        <div class="sub">${group ? esc(group.name || group.code) : 'من غير مجموعة'} · ${esc(student.department === 'women' ? 'قسم النساء' : 'قسم الرجال')}</div></div>
      ${banner(flash, 'ok')}
      <div class="card">
        <div class="head"><h2>الحفظ والمستوى</h2><span class="chip gold">${progress?.level_code ? esc(progress.level_name) : 'تحت الجزء'}</span></div>
        <div class="stat">
          <div class="box"><div class="k">الأجزاء</div><div class="v num">${fmtNum(progress?.juz_completed)}</div></div>
          <div class="box"><div class="k">آيات محفوظة</div><div class="v num">${esc(progress?.verses_covered ?? 0)}</div></div>
          <div class="box"><div class="k">واقف عند</div><div class="v">${esc(progress?.frontier_verse || '—')}</div></div>
        </div>
        <div class="progress" style="margin-top:12px"><i style="width:${Math.min(100, (Number(progress?.juz_completed || 0) / 30) * 100)}%"></i></div>
        <div class="tiny muted" style="margin-top:6px">الرصيد بيتحسب من اعتمادات الحفظ الجديد المتصل من آخر المصحف بس.</div>
      </div>
      <div class="card">
        <div class="head"><h2>الحضور</h2><span class="chip">${pct}%</span></div>
        <div class="stat">
          <div class="box"><div class="k">حاضر</div><div class="v num">${esc(attendance.present || 0)}</div></div>
          <div class="box"><div class="k">متأخر</div><div class="v num">${esc(attendance.late || 0)}</div></div>
          <div class="box"><div class="k">غائب</div><div class="v num">${esc(attendance.absent || 0)}</div></div>
        </div>
      </div>
      <div class="card">
        <div class="head"><h2>آخر التسميع</h2></div>
        ${recitations.length ? `<div class="list">${recitations.map((r) => `<div class="item">
          <div class="grow"><div class="title">${esc(r.scope_start_verse_key)} → ${esc(r.scope_end_verse_key)}</div>
            <div class="meta">${esc(fmtShort(r.created_at))} · ${esc(r.type === 'review' ? 'مراجعة' : 'حفظ جديد')} · ${esc(r.error_count)} خطأ · ${esc(r.teacher_name)}</div></div>
          <span class="chip ${r.status === 'approved' ? 'green' : 'gold'}">${r.status === 'approved' ? 'معتمدة' : 'مسودة'}</span>
        </div>`).join('')}</div>` : empty('مفيش تسميع مسجل.')}
      </div>
      ${levelHistory.length ? `<div class="card"><div class="head"><h2>سجل المستويات</h2></div>
        <ul class="timeline">${levelHistory.map((h) => `<li><div class="strong">${esc(h.to_name || 'تحت الجزء')}</div>
          <div class="tiny muted">${esc(fmtShort(h.created_at))} · ${fmtNum(h.juz_at_transition)} جزء · ${esc(h.reason || '')}</div></li>`).join('')}</ul></div>` : ''}
      ${notes?.length ? `<div class="card"><div class="head"><h2>ملاحظات إدارية</h2><span class="chip bad">للإدارة بس</span></div>
        ${notes.map((n) => `<div class="kv"><span class="k">${esc(fmtShort(n.created_at))}</span><span class="v" style="text-align:left">${esc(n.body)}</span></div>`).join('')}</div>` : ''}`,
  });
}
