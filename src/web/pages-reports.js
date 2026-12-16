import { shell, esc, banner, empty, fmtNum } from './layout.js';
import { REPORTS } from '../services/reports.js';

function qs(params) {
  return Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
}

export function reportsPage({ user, groups, filters, report, flash, error }) {
  const active = REPORTS.find((r) => r.code === filters.type) || REPORTS[0];
  return shell({
    title: 'التقارير', user, active: '/admin/reports', wide: true,
    body: `<div class="hero"><div class="kicker">محطة ٣ · البوابة والتقارير</div><h1>مركز التقارير</h1>
        <div class="sub">اختار التقرير والفترة، شوف المعاينة، وبعدين نزّل PDF</div></div>
      ${banner(flash, 'ok')}${banner(error, 'bad')}
      <div class="card">
        <form method="get" action="/admin/reports">
          <div class="grid two">
            <div class="field"><label for="type">التقرير</label>
              <select class="input" id="type" name="type">
                ${REPORTS.map((r) => `<option value="${r.code}" ${r.code === active.code ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}
              </select>
              <div class="tiny muted" style="margin-top:4px">${esc(active.desc)}</div></div>
            <div class="field"><label for="group">المجموعة</label>
              <select class="input" id="group" name="group">
                <option value="">كل المجموعات</option>
                ${groups.map((g) => `<option value="${g.id}" ${String(filters.group) === String(g.id) ? 'selected' : ''}>${esc(g.name || g.code)}</option>`).join('')}
              </select></div>
          </div>
          <div class="grid two">
            <div class="field"><label for="from">من تاريخ</label><input class="input" id="from" name="from" type="date" value="${esc(filters.from)}"></div>
            <div class="field"><label for="to">إلى تاريخ</label><input class="input" id="to" name="to" type="date" value="${esc(filters.to)}"></div>
          </div>
          <div class="actions">
            <button class="btn primary" type="submit">معاينة</button>
            <a class="btn" href="/admin/reports/pdf?${qs({ type: active.code, from: filters.from, to: filters.to, group: filters.group })}">تنزيل PDF</a>
          </div>
        </form>
      </div>
      ${report ? `<div class="card">
        <div class="head"><h2>${esc(report.title)}</h2><span class="chip">${report.rows.length} صف</span></div>
        <div class="tiny muted" style="margin-bottom:8px">الفترة: ${esc(report.period.from)} → ${esc(report.period.to)}</div>
        ${report.rows.length ? `<div style="overflow-x:auto"><table class="tbl">
          <thead><tr>${report.columns.map((c) => `<th>${esc(c.label)}</th>`).join('')}</tr></thead>
          <tbody>${report.rows.map((r) => `<tr>${report.columns.map((c) => `<td${c.align === 'left' ? ' class="num"' : ''}>${esc(r[c.key] ?? '—')}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div>` : empty('مفيش بيانات في الفترة دي.')}
        <div class="stat" style="margin-top:12px">${(report.summary || []).map((s) => `<div class="box"><div class="k">${esc(s.label)}</div><div class="v num">${fmtNum(s.value)}</div></div>`).join('')}</div>
      </div>` : ''}`,
  });
}
