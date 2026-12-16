import { shell, esc, banner, empty, fmtDate, fmtShort, fmtTime, fmtNum, roleLabel, OFFICE } from './layout.js';

const LEVEL_AR = { juz_amma: 'جزء عمّ', last_ten: 'العشر الأخير', ruba_yasin: 'ربع يس', half_quran: 'نصف القرآن', twenty_juz: 'عشرين جزء', khatm: 'خاتم' };
const ATT_AR = { present: 'حاضر', absent: 'غائب', late: 'متأخر', approved: 'معتمدة', draft: 'مسودة', completed: 'منتهية', in_progress: 'جارية' };

function changeSummary(v) {
  const o = typeof v === 'string' ? JSON.parse(v) : v;
  const parts = [];
  if (o.username) parts.push('دخول ' + o.username);
  if (o.type) parts.push(o.type === 'review' ? 'مراجعة' : 'حفظ جديد');
  if (o.scope) parts.push(o.scope);
  if (o.score != null) parts.push('درجة ' + o.score);
  if (o.result) parts.push(o.result === 'mastered' ? 'متقن' : 'إعادة');
  if (o.errors != null && o.errors !== '') parts.push(o.errors + ' خطأ');
  if (o.level !== undefined) parts.push('المستوى ' + (LEVEL_AR[o.level] || 'تحت الجزء'));
  if (o.juz !== undefined) parts.push(o.juz + ' جزء');
  if (o.status) parts.push(ATT_AR[o.status] || o.status);
  if (!parts.length) return JSON.stringify(o).slice(0, 80);
  return parts.join(' · ');
}

const ACTION_LABEL = {
  'auth.login': 'دخول',
  'attendance.recorded': 'تسجيل حضور',
  'attendance.updated': 'تعديل حضور',
  'session.completed': 'إنهاء حصة',
  'recitation.draft_created': 'إنشاء مسودة تسميع',
  'recitation.draft_updated': 'تعديل مسودة',
  'recitation.approved': 'اعتماد تسميع',
  'level.changed': 'تغيّر مستوى',
  'late_edit.approved': 'موافقة على تعديل متأخر',
  'late_edit.rejected': 'رفض تعديل متأخر',
  'late_edit.applied': 'تطبيق تعديل متأخر',
};

export function adminHome({ user, groups, stats, pendingLate, recentAudit }) {
  return shell({
    title: 'الإدارة', user, active: '/admin', wide: true,
    body: `<div class="hero"><div class="kicker">لوحة الإدارة</div><h1>المكتب كله في نظرة</h1>
        <div class="sub">${esc(fmtDate(new Date().toISOString()))}</div></div>
      <div class="grid two">
        <div class="card"><div class="k">المجموعات</div><div class="v" style="font-size:26px;font-weight:700">${stats.groups}</div></div>
        <div class="card"><div class="k">الطلاب النشطين</div><div class="v" style="font-size:26px;font-weight:700">${stats.students}</div></div>
        <div class="card"><div class="k">المشايخ</div><div class="v" style="font-size:26px;font-weight:700">${stats.teachers}</div></div>
        <div class="card"><div class="k">تعديلات مستنية موافقة</div><div class="v" style="font-size:26px;font-weight:700">${pendingLate}</div></div>
      </div>
      <div class="grid two">
      <div class="card">
        <div class="head"><h2>إدارة</h2></div>
        <div class="actions" style="flex-wrap:wrap">
          <a class="btn small" href="/admin/students">الطلاب</a>
          <a class="btn small" href="/admin/groups">المجموعات والإشراف</a>
          <a class="btn small" href="/admin/progress">الحفظ والمستويات</a>
          <a class="btn small" href="/admin/reports">التقارير</a>
          <a class="btn small" href="/admin/security">الأمان والنسخ</a>
          <a class="btn small" href="/mushaf">المصحف</a>
          <a class="btn small" href="/admin/audit">سجل المراجعة</a>
        </div>
      </div>
      <div class="card">
        <div class="head"><h2>المجموعات</h2></div>
        <div class="list">${groups.map((g) => `<div class="item">
          <div class="grow"><div class="title">${esc(g.name || g.code)}</div>
            <div class="meta">${esc(g.code)} · ${esc(g.teacher_name)} · ${esc(g.student_count)} طالب · ${esc(g.department === 'women' ? 'قسم النساء' : 'قسم الرجال')}</div></div>
          <span class="chip ${g.status === 'active' ? 'green' : ''}">${esc(g.status === 'active' ? 'شغالة' : g.status)}</span>
        </div>`).join('')}</div>
      </div>
      <div class="card">
        <div class="head"><h2>آخر الحركات</h2><a class="btn small" href="/admin/audit">الكل</a></div>
        <div class="list">${recentAudit.map((a) => `<div class="item">
          <div class="grow"><div class="title">${esc(ACTION_LABEL[a.action] || a.action)}</div>
            <div class="meta">${esc(a.actor_name)} · ${esc(a.entity_type)} · ${esc(fmtTime(a.created_at))}</div></div>
        </div>`).join('')}</div>
      </div>
      </div>`,
  });
}

export function auditPage({ user, rows, filter }) {
  return shell({
    title: 'سجل المراجعة', user, active: '/admin/audit', wide: true,
    body: `<div class="hero"><div class="kicker">سجل المراجعة</div><h1>كل حركة باسم صاحبها</h1>
        <div class="sub">السجل append-only: مفيش تعديل ولا حذف، والقاعدة نفسها بتمنعه.</div></div>
      <div class="card">
        <form method="get" action="/admin/audit" style="display:flex;gap:8px">
          <input class="input" name="q" value="${esc(filter || '')}" placeholder="دوّر باسم أو عملية أو نوع سجل">
          <button class="btn small primary" type="submit">بحث</button>
        </form>
        <div class="sep"></div>
        <div class="list">${rows.map((a) => `<div class="item" style="align-items:flex-start">
          <div class="grow">
            <div class="title">${esc(ACTION_LABEL[a.action] || a.action)}</div>
            <div class="meta">${esc(a.actor_name)} · ${esc(fmtShort(a.created_at))} ${esc(fmtTime(a.created_at))}</div>
            <div class="meta mono">${esc(a.entity_type)} · ${esc(String(a.entity_id).slice(0, 8))}</div>
            ${a.new_values ? `<div class="change">${esc(changeSummary(a.new_values))}</div>` : ''}
          </div></div>`).join('')}</div>
        ${rows.length ? '' : empty('مفيش نتائج.')}
      </div>`,
  });
}

export function lateEditsPage({ user, rows, flash, error }) {
  return shell({
    title: 'تعديلات متأخرة', user, active: '/admin/late-edits', wide: true,
    body: `<div class="hero"><div class="kicker">قاعدة الـ٢٤ ساعة</div><h1>تعديلات مستنية موافقة</h1>
        <div class="sub">أي تعديل على سجل أقدم من ٢٤ ساعة بيقف هنا لحد ما الإدارة تقرر، والقرار بيتكتب في سجل المراجعة.</div></div>
      ${banner(flash, 'ok')}${banner(error, 'bad')}
      <div class="card">
        ${rows.length ? `<div class="list">${rows.map((r) => `<div class="item" style="flex-direction:column;align-items:stretch">
          <div class="grow"><div class="title">${esc(r.entity_type)} · ${esc(r.requester_name)}</div>
            <div class="meta">${esc(fmtDate(r.requested_at))} · ${esc(r.reason)}</div>
            <div class="tiny muted" style="margin-top:4px">${esc(JSON.stringify(r.payload))}</div></div>
          ${r.status === 'pending' ? `<form method="post" action="/admin/late-edits/${r.id}" class="actions">
            <button class="btn primary small" name="decision" value="approve">موافقة وتطبيق</button>
            <button class="btn small" name="decision" value="reject">رفض</button></form>` : `<span class="chip">${esc(r.status)}</span>`}
        </div>`).join('')}</div>` : empty('مفيش طلبات مستنية.')}
      </div>`,
  });
}

export function studentsListPage({ user, students, flash }) {
  return shell({
    title: 'الطلاب', user, active: '/students',
    body: `<div class="hero"><div class="kicker">${esc(user.role_code === 'sheikh' || user.role_code === 'sheikha' ? 'مجموعاتك' : 'كل المجموعات')}</div>
        <h1>الطلاب</h1><div class="sub">${students.length} طالب</div></div>
      ${banner(flash, 'ok')}
      <div class="card">${students.length ? `<div class="list">${students.map((s) => `<a class="item link" href="/students/${s.id}">
        <div class="grow"><div class="title">${esc(s.full_name)}</div>
          <div class="meta">${esc(s.file_no)} · ${esc(s.group_name || 'من غير مجموعة')} · ${s.level_name ? esc(s.level_name) : 'تحت الجزء'} · ${fmtNum(s.juz_completed)} جزء</div></div>
        <span class="chip">${esc(s.attendance_pct ?? 0)}%</span></a>`).join('')}</div>` : empty('مفيش طلاب.')}</div>`,
  });
}

export function guardianEntry({ error }) {
  return shell({
    title: 'بوابة ولي الأمر', user: null, bare: true,
    body: `<div class="login"><div class="panel">
      <h1 class="title">بوابة ولي الأمر</h1>
      <p class="sub">${esc(OFFICE)}</p>
      <div class="card">
        ${banner(error, 'bad')}
        <form method="post" action="/guardian">
          <div class="field"><label for="c">كود المتابعة</label><input class="input" id="c" name="code" placeholder="GRD-0000" required autofocus></div>
          <div class="actions"><button class="btn primary" type="submit">دخول</button></div>
        </form>
        <p class="hint">الكود بيديك تعليمي ابنك بس، من غير أي تفاصيل داخلية.</p>
      </div>
      <p class="hint"><a href="/login">دخول الموظفين</a></p>
    </div></div>`,
  });
}

export function portalPage({ user, title, subtitle, student, progress, recitations, attendance, levelHistory, guardian = false }) {
  const total = Number(attendance.present || 0) + Number(attendance.absent || 0) + Number(attendance.late || 0);
  const pct = total ? Math.round(((Number(attendance.present) + Number(attendance.late)) / total) * 100) : 0;
  return shell({
    title, user,
    body: `<div class="hero"><div class="kicker">${esc(subtitle)}</div><h1>${esc(student.full_name)}</h1>
        <div class="sub">${esc(student.file_no)}</div></div>
      <div class="card">
        <div class="head"><h2>المستوى</h2><span class="chip gold">${progress?.level_code ? esc(progress.level_name) : 'تحت الجزء'}</span></div>
        <div class="stat">
          <div class="box"><div class="k">الأجزاء</div><div class="v num">${fmtNum(progress?.juz_completed)}</div></div>
          <div class="box"><div class="k">الحضور</div><div class="v num">${pct}%</div></div>
        </div>
        <div class="progress" style="margin-top:12px"><i style="width:${Math.min(100, (Number(progress?.juz_completed || 0) / 30) * 100)}%"></i></div>
      </div>
      <div class="card">
        <div class="head"><h2>جلسات التسميع المعتمدة</h2></div>
        ${recitations.length ? `<div class="list">${recitations.map((r) => `<div class="item">
          <div class="grow"><div class="title">${esc(r.scope_start_verse_key)} → ${esc(r.scope_end_verse_key)}</div>
            <div class="meta">${esc(fmtShort(r.created_at))} · ${esc(r.type === 'review' ? 'مراجعة' : 'حفظ جديد')} · ${esc(r.result === 'mastered' ? 'متقن' : r.result === 'repeat' ? 'إعادة' : '—')}</div></div>
          <span class="chip">${esc(r.score ?? '—')}</span></div>`).join('')}</div>` : empty('مفيش جلسات معتمدة لحد دلوقتي.')}
      </div>
      ${levelHistory.length ? `<div class="card"><div class="head"><h2>سجل المستويات</h2></div>
        <ul class="timeline">${levelHistory.map((h) => `<li><div class="strong">${esc(h.to_name || 'تحت الجزء')}</div>
          <div class="tiny muted">${esc(fmtShort(h.created_at))}</div></li>`).join('')}</ul></div>` : ''}
      <div class="card"><div class="kv"><span class="k">إجمالي الحضور</span><span class="v">${esc(attendance.present || 0)}</span></div>
        <div class="kv"><span class="k">التأخير</span><span class="v">${esc(attendance.late || 0)}</span></div>
        <div class="kv"><span class="k">الغياب</span><span class="v">${esc(attendance.absent || 0)}</span></div></div>
      ${guardian ? `<form method="post" action="/guardian/logout"><button class="btn" type="submit">خروج</button></form>` : ''}`,
  });
}

export function mePage({ user, teacher }) {
  return shell({
    title: 'حسابي', user, active: '/me',
    body: `<div class="hero"><div class="kicker">${esc(roleLabel(user.role_code))}</div><h1>${esc(user.full_name)}</h1>
      <div class="sub">${esc(user.username)}</div></div>
      <div class="card">
        <div class="kv"><span class="k">الدور</span><span class="v">${esc(roleLabel(user.role_code))}</span></div>
        ${teacher ? `<div class="kv"><span class="k">الرقم الوظيفي</span><span class="v">${esc(teacher.employee_no)}</span></div>` : ''}
        <div class="kv"><span class="k">آخر دخول</span><span class="v">${esc(user.last_login_at ? fmtDate(user.last_login_at) : '—')}</span></div>
        <div class="kv"><span class="k">الجلسة</span><span class="v">بتنتهي بعد ٣٠ دقيقة خمول</span></div>
      </div>
      <form method="post" action="/logout"><button class="btn" type="submit">خروج</button></form>`,
  });
}
