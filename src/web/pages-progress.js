import { shell, esc, banner, empty, fmtNum, fmtShort } from './layout.js';
import { levelName } from '../domain/levels.js';

export function progressPage({ user, overview, flash, error }) {
  const { students, entries, ledger, levelHistory, byLevel, totals } = overview;
  return shell({
    title: 'الحفظ والمستويات', user, active: '/admin/progress',
    body: `<div class="hero"><div class="kicker">محطة ٢ · حلقة التسميع</div><h1>الحفظ والمستويات</h1>
        <div class="sub">الرصيد من اعتمادات الحفظ الجديد المتصل من آخر المصحف بس</div></div>
      ${banner(flash, 'ok')}${banner(error, 'bad')}
      <div class="stat">
        <div class="box"><div class="k">الطلاب</div><div class="v num">${totals.students}</div></div>
        <div class="box"><div class="k">إجمالي الأجزاء</div><div class="v num">${fmtNum(totals.juz)}</div></div>
        <div class="box"><div class="k">تحت الجزء</div><div class="v num">${totals.under}</div></div>
      </div>
      <div class="card">
        <div class="head"><h2>المستويات الستة</h2><span class="chip">من آخر المصحف لورا</span></div>
        <div class="list">
          ${byLevel.map((l) => `<div class="item">
            <div class="grow"><div class="title">${esc(l.nameAr)}</div><div class="meta">من ${fmtNum(l.minJuz)} جزء</div></div>
            <span class="chip ${l.count ? 'green' : ''}">${l.count} طالب</span></div>`).join('')}
        </div>
      </div>
      <div class="card">
        <div class="head"><h2>الطلاب</h2><a class="btn small" href="/mushaf">المصحف</a></div>
        ${students.length ? `<table class="tbl">
          <thead><tr><th>الطالب</th><th>المجموعة</th><th>الأجزاء</th><th>المستوى</th><th>واقف عند</th></tr></thead>
          <tbody>${students.map((s) => `<tr>
            <td><a href="/students/${s.id}">${esc(s.full_name)}</a><div class="tiny muted">${esc(s.file_no)}</div></td>
            <td class="tiny">${esc(s.groups || '—')}</td>
            <td class="num">${fmtNum(s.juz_completed)}</td>
            <td>${s.level_code ? esc(levelName(s.level_code)) : '<span class="muted">تحت الجزء</span>'}</td>
            <td class="tiny">${esc(s.frontier_verse || '—')}</td>
          </tr>`).join('')}</tbody></table>` : empty('مفيش طلاب.')}
      </div>
      <div class="card">
        <div class="head"><h2>آخر اعتمادات الحفظ</h2></div>
        ${entries.length ? `<div class="list">${entries.map((e) => `<div class="item" style="flex-direction:column;align-items:stretch">
          <div style="display:flex;gap:8px;align-items:center">
            <div class="grow"><div class="title">${esc(e.student_name)}</div>
              <div class="meta">${esc(e.scope_start_verse_key)} → ${esc(e.scope_end_verse_key)} · ${esc(e.type === 'review' ? 'مراجعة' : 'حفظ جديد')} · درجة ${esc(e.score ?? '—')} · ${esc(e.actor_name)}</div>
              <div class="tiny muted">${esc(fmtShort(e.created_at))}</div></div>
            <span class="chip ${e.status === 'active' ? 'green' : 'bad'}">${e.status === 'active' ? 'ساري' : 'ملغي'}</span>
          </div>
          ${e.status === 'active' && e.type === 'new_memorization' ? `<form method="post" action="/admin/progress/${e.id}/cancel" style="margin-top:6px" onsubmit="return confirm('إلغاء الاعتماد وإعادة حساب الرصيد؟')">
            <button class="btn small ghost" type="submit">إلغاء الاعتماد وإعادة الحساب</button></form>` : ''}
        </div>`).join('')}</div>` : empty('مفيش اعتمادات حفظ لسه.')}
      </div>
      <div class="card">
        <div class="head"><h2>دفتر الحركات</h2><span class="chip">مصدر الرصيد</span></div>
        ${ledger.length ? `<table class="tbl"><thead><tr><th>الطالب</th><th>النوع</th><th>الفرق</th><th>الوقت</th></tr></thead>
          <tbody>${ledger.map((l) => `<tr>
            <td>${esc(l.student_name)}</td>
            <td class="tiny">${esc(l.entry_type === 'correction' ? 'تصحيح' : 'حفظ جديد')}</td>
            <td class="num">${Number(l.amount_juz) > 0 ? '+' : ''}${fmtNum(l.amount_juz)}</td>
            <td class="tiny">${esc(fmtShort(l.created_at))}</td></tr>`).join('')}</tbody></table>` : empty('الدفتر فاضي.')}
      </div>
      ${levelHistory.length ? `<div class="card"><div class="head"><h2>سجل المستويات</h2></div>
        <ul class="timeline">${levelHistory.map((h) => `<li><div class="strong">${esc(h.student_name)} · ${esc(h.to_level ? levelName(h.to_level) : 'تحت الجزء')}</div>
          <div class="tiny muted">${esc(fmtShort(h.created_at))} · ${fmtNum(h.juz_at_transition)} جزء · ${esc(h.reason || '')}</div></li>`).join('')}</ul></div>` : ''}`,
  });
}
