import { shell, esc, banner, empty, fmtNum, fmtShort } from './layout.js';

const STATUS_AR = { active: 'منتظم', paused: 'متوقف', withdrawn: 'منقطع', graduated: 'متخرج' };

export function adminStudentsPage({ user, students, groups, q, flash, error }) {
  return shell({
    title: 'إدارة الطلاب', user, active: '/admin', wide: true,
    body: `<div class="hero"><div class="kicker">محطة ١ · النواة الإدارية</div><h1>الطلاب</h1>
        <div class="sub">${students.length} طالب · ملف مركزي برقم ثابت، ونقل بين المجموعات بتاريخ</div></div>
      ${banner(flash, 'ok')}${banner(error, 'bad')}
      <div class="card">
        <form method="get" action="/admin/students" style="display:flex;gap:8px;flex-wrap:wrap">
          <input class="input" name="q" value="${esc(q || '')}" placeholder="اسم أو رقم ملف" style="flex:1;min-width:160px">
          <select class="input" name="group" style="flex:1;min-width:140px">
            <option value="">كل المجموعات</option>
            ${groups.map((g) => `<option value="${g.id}">${esc(g.name || g.code)}</option>`).join('')}
          </select>
          <button class="btn small primary" type="submit">بحث</button>
        </form>
        <div class="actions"><a class="btn primary" href="/admin/students/new">طالب جديد</a></div>
      </div>
      <div class="card">
        ${students.length ? `<div class="list">${students.map((s) => `<a class="item link" href="/students/${s.id}/edit">
          <div class="grow"><div class="title">${esc(s.full_name)}</div>
            <div class="meta">${esc(s.file_no)} · ${esc(s.group_name || 'من غير مجموعة')} · ${s.level_name ? esc(s.level_name) : 'تحت الجزء'} · ${fmtNum(s.juz_completed)} جزء</div></div>
          <span class="chip ${s.status === 'active' ? 'green' : 'warn'}">${esc(STATUS_AR[s.status] || s.status)}</span></a>`).join('')}</div>` : empty('مفيش طلاب مطابقين.')}
      </div>`,
  });
}

export function newStudentPage({ user, groups, error, form = {} }) {
  return shell({
    title: 'طالب جديد', user, active: '/admin', wide: true,
    body: `<div class="hero"><div class="kicker"><a href="/admin/students">← الطلاب</a></div><h1>طالب جديد</h1>
        <div class="sub">رقم الملف وكود ولي الأمر بيتولدوا تلقائيًا</div></div>
      ${banner(error, 'bad')}
      <div class="card">
        <form method="post" action="/admin/students">
          <div class="field"><label>الاسم الرباعي</label><input class="input" name="full_name" required value="${esc(form.full_name || '')}"></div>
          <div class="grid two">
            <div class="field"><label>تاريخ الميلاد</label><input class="input" type="date" name="birth_date" value="${esc(form.birth_date || '')}"></div>
            <div class="field"><label>القسم</label><select class="input" name="department">
              <option value="men">رجال</option><option value="women">نساء</option></select></div>
          </div>
          <div class="grid two">
            <div class="field"><label>اسم ولي الأمر</label><input class="input" name="guardian_name" value="${esc(form.guardian_name || '')}"></div>
            <div class="field"><label>هاتف ولي الأمر</label><input class="input" name="guardian_phone" inputmode="tel" value="${esc(form.guardian_phone || '')}"></div>
          </div>
          <div class="field"><label>المجموعة</label><select class="input" name="group_id">
            <option value="">بدون مجموعة</option>
            ${groups.map((g) => `<option value="${g.id}">${esc(g.name || g.code)} · ${esc(g.department === 'women' ? 'نساء' : 'رجال')}</option>`).join('')}
          </select></div>
          <div class="actions"><button class="btn primary" type="submit">حفظ الطالب</button></div>
        </form>
      </div>`,
  });
}

export function studentEditPage({ user, student, groups, guardianCode, attendance, statusHistory, flash, error }) {
  const total = Number(attendance.present || 0) + Number(attendance.absent || 0) + Number(attendance.late || 0);
  return shell({
    title: student.full_name, user, active: '/admin', wide: true,
    body: `<div class="hero"><div class="kicker"><a href="/admin/students">← الطلاب</a></div><h1>${esc(student.full_name)}</h1>
        <div class="sub">${esc(student.file_no)} · ${esc(STATUS_AR[student.status] || student.status)} · ${total} حصة مسجلة</div></div>
      ${banner(flash, 'ok')}${banner(error, 'bad')}
      <div class="grid two">
        <div class="card">
          <div class="head"><h2>البيانات</h2></div>
          <form method="post" action="/students/${student.id}/edit">
            <div class="field"><label>الاسم</label><input class="input" name="full_name" value="${esc(student.full_name)}" required></div>
            <div class="field"><label>تاريخ الميلاد</label><input class="input" type="date" name="birth_date" value="${esc(student.birth_date ? String(student.birth_date).slice(0, 10) : '')}"></div>
            <div class="field"><label>ولي الأمر</label><input class="input" name="guardian_name" value="${esc(student.guardian_name || '')}"></div>
            <div class="field"><label>الهاتف</label><input class="input" name="guardian_phone" value="${esc(student.guardian_phone || '')}"></div>
            <div class="actions"><button class="btn primary" type="submit">حفظ التعديل</button></div>
          </form>
          <div class="sep"></div>
          <div class="kv"><span class="k">كود ولي الأمر</span><span class="v">${esc(guardianCode || '—')}</span></div>
          <div class="kv"><span class="k">الحضور</span><span class="v">${esc(attendance.present || 0)} حاضر · ${esc(attendance.late || 0)} متأخر · ${esc(attendance.absent || 0)} غائب</span></div>
        </div>
        <div class="card">
          <div class="head"><h2>المجموعة والحالة</h2></div>
          <form method="post" action="/students/${student.id}/move">
            <div class="field"><label>نقل إلى مجموعة</label><select class="input" name="group_id">
              ${groups.map((g) => `<option value="${g.id}">${esc(g.name || g.code)} · ${esc(g.department === 'women' ? 'نساء' : 'رجال')}</option>`).join('')}
            </select></div>
            <div class="field"><label>سبب النقل</label><input class="input" name="reason" placeholder="اختياري"></div>
            <div class="actions"><button class="btn" type="submit">نقل</button></div>
          </form>
          <div class="sep"></div>
          <form method="post" action="/students/${student.id}/status">
            <div class="field"><label>حالة الطالب</label><select class="input" name="status">
              ${['active', 'paused', 'withdrawn', 'graduated'].map((s) => `<option value="${s}" ${student.status === s ? 'selected' : ''}>${STATUS_AR[s]}</option>`).join('')}
            </select></div>
            <div class="field"><label>السبب</label><input class="input" name="reason"></div>
            <div class="actions"><button class="btn" type="submit">تغيير الحالة</button></div>
          </form>
          ${statusHistory.length ? `<div class="sep"></div><ul class="timeline">${statusHistory.map((h) => `<li><div class="strong">${esc(STATUS_AR[h.status] || h.status)}</div>
            <div class="tiny muted">${esc(fmtShort(h.changed_at))}${h.reason ? ' · ' + esc(h.reason) : ''}</div></li>`).join('')}</ul>` : ''}
        </div>
      </div>`,
  });
}

export function adminGroupsPage({ user, groups, teachers, flash, error }) {
  return shell({
    title: 'المجموعات', user, active: '/admin', wide: true,
    body: `<div class="hero"><div class="kicker">محطة ١ · النواة الإدارية</div><h1>المجموعات والإشراف</h1>
        <div class="sub">شيخ مسؤول واحد في الوقت، وكل نقل إشراف بيتحفظ بتاريخه</div></div>
      ${banner(flash, 'ok')}${banner(error, 'bad')}
      <div class="card">
        <div class="head"><h2>المجموعات</h2></div>
        <div class="list">${groups.map((g) => `<div class="item" style="flex-direction:column;align-items:stretch">
          <div class="grow"><div class="title">${esc(g.name || g.code)}</div>
            <div class="meta">${esc(g.code)} · ${esc(g.department === 'women' ? 'قسم النساء' : 'قسم الرجال')} · ${esc(g.student_count)} طالب · ${esc(g.teacher_name || 'من غير شيخ')}${g.schedule ? ' · ' + esc(g.schedule) : ''}</div></div>
          <form method="post" action="/admin/groups/${g.id}/supervisor" style="display:flex;gap:8px;margin-top:8px">
            <select class="input" name="teacher_id" style="flex:1">
              ${teachers.filter((t) => t.department === g.department).map((t) => `<option value="${t.id}">${esc(t.full_name)} (${esc(t.employee_no)})</option>`).join('')}
            </select>
            <button class="btn small" type="submit">تعيين شيخ</button>
          </form>
        </div>`).join('')}</div>
      </div>
      <div class="card">
        <div class="head"><h2>مجموعة جديدة</h2></div>
        <form method="post" action="/admin/groups">
          <div class="grid two">
            <div class="field"><label>اسم المجموعة</label><input class="input" name="name" placeholder="حلقة ..."></div>
            <div class="field"><label>القسم</label><select class="input" name="department"><option value="men">رجال</option><option value="women">نساء</option></select></div>
          </div>
          <div class="grid two">
            <div class="field"><label>اليوم</label><select class="input" name="weekday">
              ${['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'].map((d, i) => `<option value="${i}">${d}</option>`).join('')}
            </select></div>
            <div class="field"><label>من - إلى</label><div style="display:flex;gap:6px">
              <input class="input" type="time" name="start_time" value="16:00"><input class="input" type="time" name="end_time" value="17:30"></div></div>
          </div>
          <div class="field"><label>الشيخ المسؤول</label><select class="input" name="teacher_id">
            <option value="">بدون</option>
            ${teachers.map((t) => `<option value="${t.id}">${esc(t.full_name)} · ${esc(t.department === 'women' ? 'نساء' : 'رجال')}</option>`).join('')}
          </select></div>
          <div class="actions"><button class="btn primary" type="submit">إنشاء المجموعة</button></div>
        </form>
      </div>`,
  });
}
