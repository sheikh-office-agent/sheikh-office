import { shell, esc, banner, empty, fmtDate, fmtShort } from './layout.js';

const ROLE_MATRIX = [
  { role: 'المدير العام', scope: 'كل المجموعات', can: 'الطلاب والمشايخ والمجموعات، الاعتماد، التقارير، سجل المراجعة، النسخ' },
  { role: 'مدير مساعد', scope: 'كل المجموعات', can: 'الطلاب والمجموعات والتقارير وسجل المراجعة والتعديلات المتأخرة' },
  { role: 'شيخ / شيخة', scope: 'مجموعاته بس', can: 'حضور حصصه، تسجيل التسميع، اعتماد الحفظ، المصحف' },
  { role: 'طالب', scope: 'سجله بس', can: 'قراءة فقط: المستوى والرصيد وجلساته' },
  { role: 'ولي أمر', scope: 'ابنه بكود المتابعة', can: 'قراءة فقط من غير تفاصيل داخلية' },
];

export function securityPage({ user, info, snapshots, lastVerify, flash, error }) {
  return shell({
    title: 'الأمان والنسخ', user, active: '/admin/security', wide: true,
    body: `<div class="hero"><div class="kicker">محطة ٤ · الأمان والنسخ</div><h1>الأمان والنسخ الاحتياطي</h1>
        <div class="sub">اتصال مشفّر، صلاحيات على السيرفر، سجل مراجعة، ونسخة يومية باختبار استعادة</div></div>
      ${banner(flash, 'ok')}${banner(error, 'bad')}
      <div class="card">
        <div class="head"><h2>حالة الاتصال والجلسة</h2><span class="chip ${info.https ? 'green' : 'warn'}">${info.https ? 'HTTPS شغال' : 'من غير HTTPS'}</span></div>
        <div class="kv"><span class="k">البروتوكول</span><span class="v">${esc(info.protocol)}</span></div>
        <div class="kv"><span class="k">كوكي الجلسة</span><span class="v">${esc(info.cookieFlags)}</span></div>
        <div class="kv"><span class="k">مهلة الخمول</span><span class="v">${esc(info.idleMinutes)} دقيقة</span></div>
        <div class="kv"><span class="k">محاولات دخول فاشلة (٢٤ ساعة)</span><span class="v num">${esc(info.failedLogins)}</span></div>
        <div class="kv"><span class="k">حسابات مقفولة مؤقتًا</span><span class="v num">${esc(info.lockedUsers)}</span></div>
      </div>
      <div class="card">
        <div class="head"><h2>الصلاحيات</h2><span class="chip">الحاجز على السيرفر مش على الشاشة</span></div>
        <table class="tbl"><thead><tr><th>الدور</th><th>نطاق البيانات</th><th>يقدر يعمل إيه</th></tr></thead>
          <tbody>${ROLE_MATRIX.map((r) => `<tr><td>${esc(r.role)}</td><td class="tiny">${esc(r.scope)}</td><td class="tiny">${esc(r.can)}</td></tr>`).join('')}</tbody></table>
      </div>
      <div class="card">
        <div class="head"><h2>النسخ الاحتياطي</h2>
          <form method="post" action="/admin/security/backup"><button class="btn small primary" type="submit">خد نسخة دلوقتي</button></form></div>
        <p class="tiny muted">نسخة يومية تلقائية أول مرة الموقع يفتح في اليوم. جداول القرآن مش بتتنسخ لأنها بتتبني من ملف المصدر ببصمة معروفة.</p>
        ${snapshots.length ? `<div class="list">${snapshots.map((s) => `<div class="item" style="flex-direction:column;align-items:stretch">
          <div style="display:flex;gap:8px;align-items:center">
            <div class="grow"><div class="title">${esc(fmtShort(s.taken_at))} · ${esc(s.kind === 'daily' ? 'تلقائية' : 'يدوية')}</div>
              <div class="meta">${esc(s.tables_count)} جدول · ${esc(s.rows_count)} صف · ${esc(s.checksum.slice(0, 12))}… · ${esc(s.taken_by_name || 'النظام')}</div>
              ${s.verified_at ? `<div class="tiny muted">اتفحصت ${esc(fmtShort(s.verified_at))} · ${esc(s.verify_note || '')}</div>` : ''}</div>
            <div class="actions" style="flex:0 0 auto">
              <form method="post" action="/admin/security/backup/${s.id}/verify"><button class="btn small" type="submit">اختبار استعادة</button></form>
              <a class="btn small" href="/admin/security/backup/${s.id}/download">تنزيل</a>
            </div>
          </div>
        </div>`).join('')}</div>` : empty('مفيش نسخ لسه. اضغط "خد نسخة دلوقتي".')}
      </div>
      ${lastVerify ? `<div class="card"><div class="head"><h2>آخر اختبار استعادة</h2><span class="chip ${lastVerify.ok ? 'green' : 'bad'}">${lastVerify.ok ? 'سليم' : 'فيه مشكلة'}</span></div>
        <div class="kv"><span class="k">النتيجة</span><span class="v">${esc(lastVerify.note)}</span></div>
        ${lastVerify.drift?.length ? `<div class="tiny muted">جداول اتغير عددها بعد النسخة: ${esc(lastVerify.drift.map((d) => `${d.table} (${d.snapshot}→${d.now})`).join(' · '))}</div>` : ''}
      </div>` : ''}`,
  });
}
