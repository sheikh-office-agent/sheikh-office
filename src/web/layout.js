// هيكل الصفحات: RTL من الجذر، موبايل أولًا، وهوية المكتب (عاجي/أخضر داكن/ذهبي).
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const OFFICE = 'مكتب الشيخ أحمد نورالدين السعدني';

const ROLE_LABEL = {
  general_manager: 'المدير العام',
  assistant_manager: 'مدير مساعد',
  sheikh: 'شيخ',
  sheikha: 'شيخة',
  student: 'طالب',
  guardian: 'ولي أمر',
};

export const roleLabel = (r) => ROLE_LABEL[r] || r;

const dateFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' });
const shortDate = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'short', timeZone: 'Africa/Cairo' });
const timeFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Africa/Cairo' });

function toDate(d) {
  if (!d) return null;
  if (d instanceof Date) return d;
  const s = String(d);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return new Date(s + 'T12:00:00Z');
  const x = new Date(s);
  return Number.isNaN(x.getTime()) ? null : x;
}
export function fmtDate(d) { const x = toDate(d); return x ? dateFmt.format(x) : '—'; }
export function fmtShort(d) { const x = toDate(d); return x ? shortDate.format(x) : '—'; }
export function fmtTime(d) { const x = toDate(d); return x ? timeFmt.format(x) : '—'; }
export function fmtNum(n) { const x = Number(n ?? 0); return Number.isInteger(x) ? String(x) : x.toFixed(2); }


const ICON = {
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M19 18v3H6.5A2.5 2.5 0 0 1 4 18.5"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="9" cy="8" r="3.2"/><path d="M2.8 20c0-3.4 2.8-5.6 6.2-5.6s6.2 2.2 6.2 5.6"/><path d="M16.5 5.6a3 3 0 0 1 0 5.6M18 20c0-2.4-.8-4.2-2-5.2"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c0-3.8 3.4-6.2 7.5-6.2s7.5 2.4 7.5 6.2"/></svg>',
  receipt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  bank: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 9.5 12 4l9 5.5"/><path d="M5.5 9.5V19h13V9.5"/><path d="M9.5 19v-5h5v5"/></svg>',
};

const STAR = `<svg class="mark" viewBox="0 0 48 48" aria-hidden="true"><path d="M24 2l5.6 12.2L42 9.4l-4.8 12.4L49 24l-11.8 2.2L42 38.6l-12.4-4.8L24 46l-5.6-12.2L6 38.6l4.8-12.4L-1 24l11.8-2.2L6 9.4l12.4 4.8z" transform="translate(1,0) scale(.96)" fill="#D5BD8A"/><circle cx="24" cy="24" r="7" fill="#173F32"/></svg>`;

function navFor(user) {
  if (!user) return [];
  if (user.role_code === 'sheikh' || user.role_code === 'sheikha') {
    return [
      { href: '/sheikh', label: 'الحصص', ico: ICON.book },
      { href: '/mushaf', label: 'المصحف', ico: ICON.book },
      { href: '/students', label: 'الطلاب', ico: ICON.users },
      { href: '/me', label: 'حسابي', ico: ICON.user },
    ];
  }
  if (user.role_code === 'general_manager' || user.role_code === 'assistant_manager') {
    return [
      { href: '/admin', label: 'الإدارة', ico: ICON.bank },
      { href: '/admin/progress', label: 'الحفظ', ico: ICON.book },
      { href: '/admin/reports', label: 'التقارير', ico: ICON.receipt },
      { href: '/admin/security', label: 'الأمان', ico: ICON.clock },
      { href: '/admin/audit', label: 'سجل المراجعة', ico: ICON.receipt },
      { href: '/admin/late-edits', label: 'تعديلات متأخرة', ico: ICON.clock },
      { href: '/me', label: 'حسابي', ico: ICON.user },
    ];
  }
  if (user.role_code === 'student') return [{ href: '/student', label: 'سجلي', ico: ICON.book }];
  return [];
}

export function shell({ title, user, active, body, script = '', wide = false, bare = false }) {
  const nav = navFor(user);
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)} · ${esc(OFFICE)}</title>
<link rel="stylesheet" href="/app.css?v=20261217b">
</head>
<body>
${bare ? '' : `<header class="topbar${wide ? ' wide' : ''}"><div class="inner">
  <div class="brand">${STAR}<div class="names">
    <div class="office">${esc(OFFICE)}</div>
    <div class="who">${esc(user?.full_name || '')}${user ? ` · ${esc(roleLabel(user.role_code))}` : ''}</div>
  </div></div>
  <div class="spacer"></div>
  ${user ? `<form method="post" action="/logout"><button class="linkbtn" type="submit">خروج</button></form>` : ''}
</div></header>`}
<main class="wrap${wide ? ' wide' : ''}">${body}</main>
${nav.length ? `<nav class="tabbar"><div class="inner">${nav.map((n) => `<a class="tab${active === n.href ? ' active' : ''}" href="${n.href}"><span class="ico">${n.ico}</span>${esc(n.label)}</a>`).join('')}</div></nav>` : ''}
${script ? `<script>${script}</script>` : ''}
</body></html>`;
}

export function banner(text, kind = 'info') {
  return text ? `<div class="banner ${kind}">${esc(text)}</div>` : '';
}

export function empty(text) {
  return `<div class="empty">${esc(text)}</div>`;
}

export function loginPage({ error, next = '/', demo = true }) {
  return shell({
    title: 'الدخول',
    user: null,
    bare: true,
    body: `<div class="login"><div class="panel">
      <div class="logo">${STAR.replace('class="mark"', 'style="width:64px;height:64px"')}</div>
      <h1 class="title">${esc(OFFICE)}</h1>
      <p class="sub">نظام إدارة الحصص والتسميع والحفظ</p>
      <div class="card">
        ${banner(error, 'bad')}
        <form method="post" action="/login">
          <input type="hidden" name="next" value="${esc(next)}">
          <div class="field"><label for="u">اسم المستخدم</label><input class="input" id="u" name="username" autocomplete="username" required autofocus></div>
          <div class="field"><label for="p">كلمة السر</label><input class="input" id="p" name="password" type="password" autocomplete="current-password" required></div>
          <div class="actions"><button class="btn primary" type="submit">دخول</button></div>
        </form>
        <p class="hint"><a href="/guardian">دخول ولي الأمر بكود المتابعة</a></p>
      </div>
      ${demo ? `<p class="hint">حسابات التجربة في README (مدير، شيخ، طالب).</p>` : ''}
    </div></div>`,
  });
}

export function errorPage({ status, message, user }) {
  return shell({
    title: 'حصلت مشكلة', user,
    body: `<div class="hero"><div class="kicker">خطأ ${status}</div><h1>${esc(message)}</h1></div>
      <div class="card"><a class="btn" href="${user ? '/' : '/login'}">رجوع</a></div>`,
  });
}
