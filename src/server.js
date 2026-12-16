import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db/index.js';
import { SESSION_COOKIE, GUARDIAN_COOKIE, login, logout, userFromToken, setCookie, clearCookie, parseCookies } from './auth/session.js';
import { scopeFor, canSeeStudent, canSeeGroup, teacherIdForUser } from './domain/scope.js';
import { levelName } from './domain/levels.js';
import { writeAudit } from './domain/audit.js';
import { HttpError } from './services/errors.js';
import { sessionWithStudents, saveAttendance, endSession, assertTeacherOfSession } from './services/attendance.js';
import { saveDraft, approveRecitation, draftsForSession, assertCanRecord, ERROR_TYPES } from './services/recitation.js';
import { shell, esc, errorPage, loginPage, fmtNum } from './web/layout.js';
import { sheikhHome, sessionPage, recitationPage, approvePage, studentFilePage } from './web/pages-sheikh.js';
import { adminHome, auditPage, lateEditsPage, studentsListPage, guardianEntry, portalPage, mePage } from './web/pages-admin.js';
import { adminStudentsPage, newStudentPage, studentEditPage, adminGroupsPage } from './web/pages-admin2.js';
import { pageData, surahIndex, juzPages, pageOfVerse } from './services/mushaf.js';
import { mushafPage } from './web/pages-mushaf.js';
import { progressOverview, cancelProgressEntry } from './services/progress.js';
import { progressPage } from './web/pages-progress.js';
import { REPORTS, runReport, defaultPeriod } from './services/reports.js';
import { reportsPage } from './web/pages-reports.js';
import { reportPdf } from './services/pdf.js';
import { securityPage } from './web/pages-security.js';
import { createSnapshot, listSnapshots, verifySnapshot, ensureDailySnapshot, decodeSnapshot } from './services/backup.js';
import { createStudent, updateStudent, changeStudentStatus, moveStudentGroup, createGroup, assignSupervisor, listGroupsWithTeachers, listTeachers, isAdmin } from './services/admin.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const db = await openDb();
const PAGE_COUNT = 604;

// نسخة يومية: بتحاول مرة عند التشغيل وكل ٦ ساعات؛ على الخطة المجانية الموقع بينام، فبتتعمل أول فتحة في اليوم.
async function dailyBackup() {
  try {
    const snap = await ensureDailySnapshot(db);
    if (snap) console.log(`[backup] نسخة يومية #${snap.id} · ${snap.rows} صف`);
  } catch (err) { console.error('[backup] فشلت النسخة اليومية:', err.message); }
}
dailyBackup();
setInterval(dailyBackup, 6 * 3600 * 1000).unref?.();

app.set('trust proxy', true);
app.use(express.urlencoded({ extended: false, limit: '256kb' }));
app.use(express.static(path.join(here, '..', 'public'), { maxAge: '1h' }));
app.use((req, res, next) => { req.cookies = parseCookies(req.headers.cookie || ''); next(); });

// رؤوس أمان: منع التضمين في إطار، منع تخمين النوع، سياسة محتوى محلية، وHSTS على HTTPS.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; font-src 'self'; form-action 'self'; frame-ancestors 'none'");
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  next();
});

// CSRF: أي POST لازم يكون من نفس الأصل.
app.use((req, res, next) => {
  if (req.method !== 'POST') return next();
  const origin = req.headers.origin;
  if (origin && !origin.includes(req.headers.host)) return next(new HttpError(403, 'طلب من أصل غير معروف.'));
  next();
});

app.use(async (req, _res, next) => {
  try {
    const token = req.cookies[SESSION_COOKIE];
    req.user = token ? await userFromToken(db, token) : null;
    if (req.user) req.scope = await scopeFor(db, req.user);
    next();
  } catch (err) { next(err); }
});

const flash = (req) => ({ ok: req.query.ok ? String(req.query.ok) : null, err: req.query.err ? String(req.query.err) : null });
const need = (req) => { if (!req.user) throw new HttpError(401, 'لازم تدخل الأول.'); return req.user; };
const isAdminUser = (u) => ['general_manager', 'assistant_manager'].includes(u.role_code);
const isTeacher = (u) => ['sheikh', 'sheikha'].includes(u.role_code);
const send = (res, html, status = 200) => res.status(status).type('html').send(html);

app.get('/', (req, res) => {
  if (!req.user) return res.redirect('/login');
  if (isAdminUser(req.user)) return res.redirect('/admin');
  if (isTeacher(req.user)) return res.redirect('/sheikh');
  if (req.user.role_code === 'student') return res.redirect('/student');
  return res.redirect('/me');
});

app.get('/login', (req, res) => send(res, loginPage({ error: req.query.err, next: req.query.next || '/' })));

app.post('/login', async (req, res, next) => {
  try {
    const result = await login(db, { username: req.body.username, password: req.body.password, ip: req.ip, userAgent: req.headers['user-agent'] });
    if (!result.ok) return send(res, loginPage({ error: result.message }), 401);
    setCookie(res, SESSION_COOKIE, result.token, { maxAgeSeconds: 8 * 3600, secure: Boolean(req.secure) });
    res.redirect(req.body.next && req.body.next.startsWith('/') ? req.body.next : '/');
  } catch (err) { next(err); }
});

app.post('/logout', async (req, res) => {
  await logout(db, req.cookies[SESSION_COOKIE]);
  clearCookie(res, SESSION_COOKIE);
  res.redirect('/login');
});

// ---------------------------------------------------------------- الشيخ

app.get('/sheikh', async (req, res, next) => {
  try {
    const user = need(req);
    if (!isTeacher(user)) throw new HttpError(403, 'الصفحة دي للمشايخ.');
    const groups = req.scope.groupIds || [];
    const sessions = (await db.query(
      `SELECT s.id, s.group_id, s.status, s.starts_at, s.ends_at, to_char(s.scheduled_date,'YYYY-MM-DD') AS scheduled_date,
              g.name AS group_name, g.code AS group_code,
              (SELECT count(*)::int FROM student_group_memberships m WHERE m.group_id = g.id AND m.ended_at IS NULL) AS student_count
         FROM sessions s JOIN groups g ON g.id = s.group_id
        WHERE s.group_id = ANY($1::uuid[]) AND s.scheduled_date BETWEEN current_date - 14 AND current_date + 14
        ORDER BY s.scheduled_date DESC, s.starts_at`,
      [groups],
    )).rows;
    const stats = (await db.query(
      `SELECT (SELECT count(*)::int FROM student_group_memberships m WHERE m.group_id = ANY($1::uuid[]) AND m.ended_at IS NULL) AS students,
              $2::int AS groups`,
      [groups, groups.length],
    )).rows[0];
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
    send(res, sheikhHome({ user, sessions, today, stats }));
  } catch (err) { next(err); }
});

app.get('/students', async (req, res, next) => {
  try {
    const user = need(req);
    const scope = req.scope;
    let rows;
    if (isAdminUser(user)) {
      rows = (await db.query(
        `SELECT st.id, st.full_name, st.file_no, p.juz_completed, p.level_code, g.name AS group_name,
                (SELECT round(100.0 * count(*) FILTER (WHERE a.status IN ('present','late')) / greatest(count(*),1))
                   FROM session_attendance a WHERE a.student_id = st.id) AS attendance_pct
           FROM students st
           LEFT JOIN student_progress p ON p.student_id = st.id
           LEFT JOIN student_group_memberships m ON m.student_id = st.id AND m.ended_at IS NULL
           LEFT JOIN groups g ON g.id = m.group_id
          WHERE st.status = 'active' ORDER BY st.full_name`)).rows;
    } else {
      if (scope.kind !== 'groups') throw new HttpError(403, 'مالكش صلاحية.');
      rows = (await db.query(
        `SELECT st.id, st.full_name, st.file_no, p.juz_completed, p.level_code, g.name AS group_name,
                (SELECT round(100.0 * count(*) FILTER (WHERE a.status IN ('present','late')) / greatest(count(*),1))
                   FROM session_attendance a WHERE a.student_id = st.id) AS attendance_pct
           FROM students st
           JOIN student_group_memberships m ON m.student_id = st.id AND m.ended_at IS NULL AND m.group_id = ANY($1::uuid[])
           LEFT JOIN student_progress p ON p.student_id = st.id
           LEFT JOIN groups g ON g.id = m.group_id
          WHERE st.status = 'active' ORDER BY st.full_name`,
        [scope.groupIds],
      )).rows;
    }
    const withNames = rows.map((r) => ({ ...r, level_name: r.level_code ? levelName(r.level_code) : null }));
    send(res, studentsListPage({ user, students: withNames, flash: flash(req).ok }));
  } catch (err) { next(err); }
});

async function loadStudentFile(req, studentId) {
  const user = need(req);
  if (!(await canSeeStudent(db, req.scope, studentId))) throw new HttpError(403, 'الطالب ده مش في نطاقك.');
  const student = (await db.query('SELECT * FROM students WHERE id = $1', [studentId])).rows[0];
  if (!student) throw new HttpError(404, 'الطالب مش موجود.');
  const progress = (await db.query('SELECT * FROM student_progress WHERE student_id = $1', [studentId])).rows[0] || {};
  const group = (await db.query(
    `SELECT g.* FROM student_group_memberships m JOIN groups g ON g.id = m.group_id
      WHERE m.student_id = $1 AND m.ended_at IS NULL LIMIT 1`, [studentId])).rows[0];
  const recitations = (await db.query(
    `SELECT r.*, (SELECT count(*)::int FROM recitation_errors e WHERE e.recitation_session_id = r.id) AS error_count,
            u.full_name AS teacher_name
       FROM recitation_sessions r JOIN teachers t ON t.id = r.teacher_id JOIN users u ON u.id = t.user_id
      WHERE r.student_id = $1 AND r.status IN ('approved','draft') ORDER BY r.created_at DESC LIMIT 12`, [studentId])).rows;
  const attendance = (await db.query(
    `SELECT count(*) FILTER (WHERE status='present')::int AS present,
            count(*) FILTER (WHERE status='absent')::int AS absent,
            count(*) FILTER (WHERE status='late')::int AS late
       FROM session_attendance WHERE student_id = $1`, [studentId])).rows[0];
  const levelHistory = (await db.query(
    `SELECT h.*, ld.name_ar AS to_name FROM student_level_history h
       LEFT JOIN level_definitions ld ON ld.code = h.to_level
      WHERE h.student_id = $1 ORDER BY h.created_at DESC LIMIT 10`, [studentId])).rows;
  const notes = isAdminUser(user)
    ? (await db.query('SELECT * FROM student_notes WHERE student_id = $1 ORDER BY created_at DESC', [studentId])).rows
    : null;
  return { user, student, progress: { ...progress, level_name: progress.level_code ? levelName(progress.level_code) : null }, group, recitations, attendance, levelHistory, notes };
}

app.get('/students/:id', async (req, res, next) => {
  try {
    const data = await loadStudentFile(req, req.params.id);
    send(res, studentFilePage({ ...data, flash: flash(req).ok }));
  } catch (err) { next(err); }
});

async function loadSession(req) {
  const user = need(req);
  const { session, students } = await sessionWithStudents(db, req.params.id);
  if (!(await canSeeGroup(db, req.scope, session.group_id))) throw new HttpError(403, 'الحصة دي مش لمجموعتك.');
  await assertTeacherOfSession(db, session, user);
  return { user, session, students };
}

app.get('/sessions/:id', async (req, res, next) => {
  try {
    const { user, session, students } = await loadSession(req);
    const drafts = await draftsForSession(db, session.id);
    const f = flash(req);
    send(res, sessionPage({ user, session, students, drafts, flash: f.ok, error: f.err }));
  } catch (err) { next(err); }
});

app.post('/sessions/:id/attendance', async (req, res, next) => {
  try {
    const { session, students } = await loadSession(req);
    const entries = students
      .map((s) => ({ studentId: s.id, status: req.body[`att_${s.id}`], note: req.body[`note_${s.id}`] || null }))
      .filter((e) => e.status);
    if (!entries.length) throw new HttpError(422, 'مفيش حضور متسجل.');
    const result = await db.transaction((tx) => saveAttendance(tx, { session, entries, actor: req.user, req }));
    const pending = result.filter((r) => r.pending).length;
    res.redirect(`/sessions/${session.id}?ok=${encodeURIComponent(pending ? `الحضور اتسجل، و${pending} تعديل قديم راح للإدارة للموافقة.` : 'الحضور اتسجل.')}`);
  } catch (err) { next(err); }
});

app.post('/sessions/:id/end', async (req, res, next) => {
  try {
    const { session } = await loadSession(req);
    await db.transaction((tx) => endSession(tx, { session, actor: req.user, req }));
    res.redirect(`/sessions/${session.id}?ok=${encodeURIComponent('الحصة خلصت.')}`);
  } catch (err) { next(err); }
});

app.get('/sessions/:id/students/:studentId', async (req, res, next) => {
  try {
    const { user, session } = await loadSession(req);
    await assertCanRecord(db, { user, studentId: req.params.studentId });
    const student = (await db.query('SELECT * FROM students WHERE id = $1', [req.params.studentId])).rows[0];
    if (!student) throw new HttpError(404, 'الطالب مش موجود.');
    const progress = (await db.query('SELECT * FROM student_progress WHERE student_id = $1', [student.id])).rows[0] || {};
    const draft = (await db.query(
      `SELECT * FROM recitation_sessions WHERE student_id = $1 AND session_id = $2 AND status = 'draft' ORDER BY created_at DESC LIMIT 1`,
      [student.id, session.id])).rows[0];
    const errors = draft ? (await db.query(
      `SELECT e.*, w.text AS word_text, v.verse_key, s.name_arabic AS surah_name, w.position
         FROM recitation_errors e
         JOIN quran_words w ON w.id = e.word_id
         JOIN quran_verses v ON v.id = w.verse_id
         JOIN quran_surahs s ON s.id = v.surah_id
        WHERE e.recitation_session_id = $1 ORDER BY w.position`, [draft.id])).rows : [];
    let page = Number(req.query.page);
    if (!page) {
      const frontier = progress.frontier_verse;
      page = frontier
        ? Number((await db.query('SELECT page_number FROM quran_verses WHERE verse_key = $1', [frontier])).rows[0]?.page_number || PAGE_COUNT)
        : PAGE_COUNT;
    }
    const verses = (await db.query(
      `SELECT v.verse_key, v.page_number, v.juz_number, v.hizb_number, v.rub_number, s.name_arabic AS surah_name,
              json_agg(json_build_object('id', w.id, 'text', w.text) ORDER BY w.word_index) AS words
         FROM quran_verses v JOIN quran_surahs s ON s.id = v.surah_id JOIN quran_words w ON w.verse_id = v.id
        WHERE v.page_number = $1 GROUP BY v.id, s.name_arabic ORDER BY v.position`, [page])).rows;
    const f = flash(req);
    send(res, recitationPage({
      user, session, student, verses, page, pages: PAGE_COUNT,
      progress: { ...progress, level_name: progress.level_code ? levelName(progress.level_code) : null },
      draft, errors, tab: req.query.tab || 'mushaf', flash: f.ok, error: f.err,
    }));
  } catch (err) { next(err); }
});

app.post('/sessions/:id/students/:studentId/recitation', async (req, res, next) => {
  try {
    const { user, session } = await loadSession(req);
    await assertCanRecord(db, { user, studentId: req.params.studentId });
    const teacherId = await teacherIdForUser(db, user.id) || session.primary_teacher_id;
    const errors = req.body.errors ? JSON.parse(req.body.errors) : [];
    const payload = {
      studentId: req.params.studentId, groupId: session.group_id, sessionId: session.id, teacherId,
      actor: user, type: req.body.type, startWordId: req.body.scope_start, endWordId: req.body.scope_end,
      score: req.body.score === '' ? null : Number(req.body.score), result: req.body.result || null,
      note: req.body.note || null, errors, req,
    };
    if (!payload.startWordId || !payload.endWordId) throw new HttpError(422, 'اختار نطاق التسميع من المصحف الأول (أول كلمة وآخر كلمة).');
    const out = await db.transaction(async (tx) => {
      const saved = await saveDraft(tx, payload);
      if (req.body.action === 'approve') {
        const approved = await approveRecitation(tx, { recitationId: saved.id, actor: user, req });
        return { saved, approved };
      }
      return { saved };
    });
    const msg = out.approved
      ? `اتعتمد. الرصيد بقى ${fmtNum(out.approved.progress.juzCompleted)} جزء، والمستوى ${out.approved.progress.levelName || 'تحت الجزء'}.`
      : 'المسودة اتحفظت.';
    res.redirect(`/sessions/${session.id}/students/${req.params.studentId}?ok=${encodeURIComponent(msg)}`);
  } catch (err) { next(err); }
});

app.get('/sessions/:id/approve', async (req, res, next) => {
  try {
    const { user, session } = await loadSession(req);
    const drafts = await draftsForSession(db, session.id);
    const f = flash(req);
    send(res, approvePage({ user, session, drafts, flash: f.ok, error: f.err }));
  } catch (err) { next(err); }
});

app.post('/sessions/:id/approve', async (req, res, next) => {
  try {
    const { user, session } = await loadSession(req);
    let ids = req.body.ids || [];
    if (!Array.isArray(ids)) ids = [ids];
    let ok = 0;
    const failed = [];
    for (const id of ids) {
      try {
        await db.transaction((tx) => approveRecitation(tx, { recitationId: id, actor: user, req }));
        ok += 1;
      } catch (err) {
        failed.push(err.message);
      }
    }
    const msg = `${ok} جلسة اتعمدت.${failed.length ? ' فشل: ' + failed.join(' | ') : ''}`;
    res.redirect(`/sessions/${session.id}/approve?${failed.length ? 'err' : 'ok'}=${encodeURIComponent(msg)}`);
  } catch (err) { next(err); }
});

// ---------------------------------------------------------------- المصحف

app.get('/mushaf', async (req, res, next) => {
  try {
    const user = need(req);
    const surahs = await surahIndex(db);
    const juz = await juzPages(db);
    let page = Number(req.query.page);
    if (!page && req.query.surah) {
      const s = surahs.find((x) => String(x.id) === String(req.query.surah));
      page = s ? s.first_page : null;
    }
    const data = await pageData(db, page || 1);
    const f = flash(req);
    send(res, mushafPage({
      user, verses: data.verses, page: data.page, surahs, juz,
      backHref: isTeacher(user) ? '/sheikh' : isAdminUser(user) ? '/admin' : null,
      backLabel: isTeacher(user) ? 'الحصص' : 'الإدارة',
      flash: f.ok, error: f.err,
    }));
  } catch (err) { next(err); }
});

app.get('/admin/progress', async (req, res, next) => {
  try {
    const user = need(req);
    if (!isAdminUser(user)) throw new HttpError(403, 'الصفحة دي للإدارة.');
    const overview = await progressOverview(db);
    const f = flash(req);
    send(res, progressPage({ user, overview, flash: f.ok, error: f.err }));
  } catch (err) { next(err); }
});

app.post('/admin/progress/:id/cancel', async (req, res, next) => {
  try {
    const user = need(req);
    if (!isAdminUser(user)) throw new HttpError(403, 'إلغاء اعتماد حفظ للإدارة بس.');
    const out = await db.transaction((tx) => cancelProgressEntry(tx, { entryId: Number(req.params.id), actor: user, req }));
    const msg = `الاعتماد اتلغى. الرصيد بقى ${fmtNum(out.progress.juzCompleted)} جزء، والمستوى ${out.progress.levelName || 'تحت الجزء'}.`;
    res.redirect(`/admin/progress?ok=${encodeURIComponent(msg)}`);
  } catch (err) { next(err); }
});

// ---------------------------------------------------------------- الأمان والنسخ

app.get('/admin/security', async (req, res, next) => {
  try {
    const user = need(req);
    if (!isAdminUser(user)) throw new HttpError(403, 'الصفحة دي للإدارة.');
    const failed = (await db.query(
      `SELECT count(*)::int AS n FROM login_events WHERE outcome IN ('bad_password','unknown_user') AND created_at > now() - interval '24 hours'`)).rows[0].n;
    const locked = (await db.query(
      `SELECT count(DISTINCT username_attempted)::int AS n FROM login_events
        WHERE outcome = 'locked' AND created_at > now() - interval '1 hour'`)).rows[0].n;
    const snapshots = await listSnapshots(db);
    const info = {
      https: Boolean(req.secure),
      protocol: req.secure ? 'HTTPS' : 'HTTP',
      cookieFlags: 'HttpOnly · SameSite=Lax' + (req.secure ? ' · Secure' : ''),
      idleMinutes: 30,
      failedLogins: failed,
      lockedUsers: locked,
    };
    const f = flash(req);
    send(res, securityPage({ user, info, snapshots, lastVerify: null, flash: f.ok, error: f.err }));
  } catch (err) { next(err); }
});

app.post('/admin/security/backup', async (req, res, next) => {
  try {
    const user = need(req);
    if (!isAdminUser(user)) throw new HttpError(403, 'النسخ للإدارة.');
    const snap = await createSnapshot(db, { actor: user, kind: 'manual' });
    await writeAudit(db, { actor: user, action: 'backup.created', entityType: 'backup', entityId: String(snap.id),
      newValues: { rows: snap.rows, tables: snap.tables, checksum: snap.checksum.slice(0, 16) }, req });
    res.redirect(`/admin/security?ok=${encodeURIComponent(`النسخة اتخدت: ${snap.rows} صف من ${snap.tables} جدول.`)}`);
  } catch (err) { next(err); }
});

app.post('/admin/security/backup/:id/verify', async (req, res, next) => {
  try {
    const user = need(req);
    if (!isAdminUser(user)) throw new HttpError(403, 'اختبار الاستعادة للإدارة.');
    const out = await verifySnapshot(db, Number(req.params.id));
    await writeAudit(db, { actor: user, action: 'backup.verified', entityType: 'backup', entityId: req.params.id,
      newValues: { ok: out.ok, note: out.note }, req });
    res.redirect(`/admin/security?${out.ok ? 'ok' : 'err'}=${encodeURIComponent(`اختبار الاستعادة: ${out.note}`)}`);
  } catch (err) { next(err); }
});

app.get('/admin/security/backup/:id/download', async (req, res, next) => {
  try {
    const user = need(req);
    if (!isAdminUser(user)) throw new HttpError(403, 'النسخ للإدارة.');
    const row = (await db.query('SELECT * FROM backups WHERE id = $1', [Number(req.params.id)])).rows[0];
    if (!row) throw new HttpError(404, 'النسخة مش موجودة.');
    const payload = decodeSnapshot(row);
    const body = JSON.stringify({ id: row.id, taken_at: row.taken_at, checksum: row.checksum, quran_checksum: row.quran_checksum, data: payload });
    await writeAudit(db, { actor: user, action: 'backup.downloaded', entityType: 'backup', entityId: String(row.id), req });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="backup-${row.id}.json"`);
    res.end(body);
  } catch (err) { next(err); }
});

// ---------------------------------------------------------------- التقارير

async function loadReportFilters(req) {
  const period = defaultPeriod();
  return {
    type: String(req.query.type || 'students'),
    from: String(req.query.from || period.from),
    to: String(req.query.to || period.to),
    group: req.query.group ? String(req.query.group) : '',
  };
}

app.get('/admin/reports', async (req, res, next) => {
  try {
    const user = need(req);
    if (!isAdminUser(user)) throw new HttpError(403, 'التقارير للإدارة.');
    const filters = await loadReportFilters(req);
    const groups = (await db.query('SELECT id, name, code FROM groups ORDER BY code')).rows;
    let report = null;
    if (req.query.type || req.query.from || req.query.to) {
      report = await runReport(db, { type: filters.type, from: filters.from, to: filters.to, groupId: filters.group || null });
    }
    const f = flash(req);
    send(res, reportsPage({ user, groups, filters, report, flash: f.ok, error: f.err }));
  } catch (err) { next(err); }
});

app.get('/admin/reports/pdf', async (req, res, next) => {
  try {
    const user = need(req);
    if (!isAdminUser(user)) throw new HttpError(403, 'التقارير للإدارة.');
    const filters = await loadReportFilters(req);
    const report = await runReport(db, { type: filters.type, from: filters.from, to: filters.to, groupId: filters.group || null });
    const buf = await reportPdf(report, {
      office: 'مكتب الشيخ أحمد نورالدين السعدني',
      actorName: user.full_name,
      generatedAt: new Intl.DateTimeFormat('ar-EG-u-nu-latn', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Cairo' }).format(new Date()),
    });
    const name = `report-${report.code}-${report.period.from}_${report.period.to}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.setHeader('Content-Length', buf.length);
    res.end(buf);
  } catch (err) { next(err); }
});

// ---------------------------------------------------------------- الإدارة

app.get('/admin', async (req, res, next) => {
  try {
    const user = need(req);
    if (!isAdminUser(user)) throw new HttpError(403, 'الصفحة دي للإدارة.');
    const groups = (await db.query(
      `SELECT g.*, u.full_name AS teacher_name,
              (SELECT count(*)::int FROM student_group_memberships m WHERE m.group_id = g.id AND m.ended_at IS NULL) AS student_count
         FROM groups g
         LEFT JOIN group_supervisions gs ON gs.group_id = g.id AND gs.ended_at IS NULL
         LEFT JOIN teachers t ON t.id = gs.teacher_id
         LEFT JOIN users u ON u.id = t.user_id ORDER BY g.code`)).rows;
    const stats = (await db.query(
      `SELECT (SELECT count(*)::int FROM groups) AS groups,
              (SELECT count(*)::int FROM students WHERE status='active') AS students,
              (SELECT count(*)::int FROM teachers WHERE employment_status='active') AS teachers`)).rows[0];
    const pendingLate = (await db.query(`SELECT count(*)::int AS n FROM late_edit_approvals WHERE status='pending'`)).rows[0].n;
    const recentAudit = (await db.query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 12')).rows;
    send(res, adminHome({ user, groups, stats, pendingLate, recentAudit }));
  } catch (err) { next(err); }
});

app.get('/admin/audit', async (req, res, next) => {
  try {
    const user = need(req);
    if (!isAdminUser(user)) throw new HttpError(403, 'السجل ده للإدارة.');
    const q = String(req.query.q || '').trim();
    const rows = (await db.query(
      `SELECT * FROM audit_logs
        WHERE ($1 = '' OR actor_name ILIKE '%'||$1||'%' OR action ILIKE '%'||$1||'%' OR entity_type ILIKE '%'||$1||'%')
        ORDER BY created_at DESC LIMIT 200`, [q])).rows;
    send(res, auditPage({ user, rows, filter: q }));
  } catch (err) { next(err); }
});

app.get('/admin/late-edits', async (req, res, next) => {
  try {
    const user = need(req);
    if (!isAdminUser(user)) throw new HttpError(403, 'الصفحة دي للإدارة.');
    const rows = (await db.query(
      `SELECT l.*, u.full_name AS requester_name FROM late_edit_approvals l
         JOIN users u ON u.id = l.requested_by ORDER BY (l.status='pending') DESC, l.requested_at DESC LIMIT 100`)).rows;
    const f = flash(req);
    send(res, lateEditsPage({ user, rows, flash: f.ok, error: f.err }));
  } catch (err) { next(err); }
});

app.post('/admin/late-edits/:id', async (req, res, next) => {
  try {
    const user = need(req);
    if (!isAdminUser(user)) throw new HttpError(403, 'الصفحة دي للإدارة.');
    const decision = req.body.decision;
    const request = (await db.query('SELECT * FROM late_edit_approvals WHERE id = $1', [req.params.id])).rows[0];
    if (!request || request.status !== 'pending') throw new HttpError(404, 'الطلب مش موجود أو اتحسم.');
    await db.transaction(async (tx) => {
      if (decision === 'approve') {
        if (request.entity_type === 'session_attendance') {
          await tx.query('UPDATE session_attendance SET status = $1, note = $2, recorded_by = $3, recorded_at = now() WHERE id = $4',
            [request.payload.status, request.payload.note ?? null, user.id, Number(request.entity_id)]);
        }
        await tx.query(`UPDATE late_edit_approvals SET status='applied', decided_by=$1, decided_at=now() WHERE id=$2`, [user.id, request.id]);
        await writeAudit(tx, { actor: user, action: 'late_edit.applied', entityType: request.entity_type, entityId: request.entity_id,
          newValues: request.payload, reason: request.reason, req });
      } else {
        await tx.query(`UPDATE late_edit_approvals SET status='rejected', decided_by=$1, decided_at=now() WHERE id=$2`, [user.id, request.id]);
        await writeAudit(tx, { actor: user, action: 'late_edit.rejected', entityType: request.entity_type, entityId: request.entity_id,
          reason: request.reason, req });
      }
    });
    res.redirect(`/admin/late-edits?ok=${encodeURIComponent(decision === 'approve' ? 'اتوافق واتطبق.' : 'الطلب اترفض.')}`);
  } catch (err) { next(err); }
});


// ---------------------------------------------------------------- محطة ١: النواة الإدارية

app.get('/admin/students', async (req, res, next) => {
  try {
    const user = need(req);
    if (!isAdminUser(user)) throw new HttpError(403, 'إدارة الطلاب للإدارة.');
    const q = String(req.query.q || '').trim();
    const group = String(req.query.group || '').trim();
    const students = (await db.query(
      `SELECT st.*, p.juz_completed, p.level_code, g.name AS group_name
         FROM students st
         LEFT JOIN student_progress p ON p.student_id = st.id
         LEFT JOIN student_group_memberships m ON m.student_id = st.id AND m.ended_at IS NULL
         LEFT JOIN groups g ON g.id = m.group_id
        WHERE ($1 = '' OR st.full_name ILIKE '%'||$1||'%' OR st.file_no ILIKE '%'||$1||'%')
          AND ($2 = '' OR m.group_id::text = $2)
        ORDER BY st.file_no`,
      [q, group],
    )).rows.map((r) => ({ ...r, level_name: r.level_code ? levelName(r.level_code) : null }));
    const groups = await listGroupsWithTeachers(db);
    const f = flash(req);
    send(res, adminStudentsPage({ user, students, groups, q, flash: f.ok, error: f.err }));
  } catch (err) { next(err); }
});

app.get('/admin/students/new', async (req, res, next) => {
  try {
    const user = need(req);
    if (!isAdminUser(user)) throw new HttpError(403, 'إضافة الطلاب للإدارة.');
    send(res, newStudentPage({ user, groups: await listGroupsWithTeachers(db), error: req.query.err }));
  } catch (err) { next(err); }
});

app.post('/admin/students', async (req, res, next) => {
  try {
    const user = need(req);
    const out = await db.transaction((tx) => createStudent(tx, {
      actor: user, req,
      fullName: req.body.full_name, birthDate: req.body.birth_date || null,
      guardianName: req.body.guardian_name || null, guardianPhone: req.body.guardian_phone || null,
      department: req.body.department, groupId: req.body.group_id || null,
    }));
    res.redirect(`/students/${out.student.id}/edit?ok=${encodeURIComponent(`الطالب اتضاف برقم ${out.student.file_no}، وكود ولي الأمر ${out.guardianCode}.`)}`);
  } catch (err) { next(err); }
});

app.get('/students/:id/edit', async (req, res, next) => {
  try {
    const user = need(req);
    if (!isAdminUser(user)) throw new HttpError(403, 'تعديل ملف الطالب من لوحة الإدارة.');
    const student = (await db.query('SELECT * FROM students WHERE id = $1', [req.params.id])).rows[0];
    if (!student) throw new HttpError(404, 'الطالب مش موجود.');
    const guardian = (await db.query('SELECT code FROM guardian_access_codes WHERE student_id = $1 AND is_active', [student.id])).rows[0];
    const attendance = (await db.query(
      `SELECT count(*) FILTER (WHERE status='present')::int AS present,
              count(*) FILTER (WHERE status='absent')::int AS absent,
              count(*) FILTER (WHERE status='late')::int AS late
         FROM session_attendance WHERE student_id = $1`, [student.id])).rows[0];
    const statusHistory = (await db.query(
      'SELECT * FROM student_status_history WHERE student_id = $1 ORDER BY changed_at DESC LIMIT 6', [student.id])).rows;
    const f = flash(req);
    send(res, studentEditPage({ user, student, groups: await listGroupsWithTeachers(db), guardianCode: guardian?.code,
      attendance, statusHistory, flash: f.ok, error: f.err }));
  } catch (err) { next(err); }
});

app.post('/students/:id/edit', async (req, res, next) => {
  try {
    const user = need(req);
    await db.transaction((tx) => updateStudent(tx, {
      actor: user, req, studentId: req.params.id,
      fullName: req.body.full_name, birthDate: req.body.birth_date || null,
      guardianName: req.body.guardian_name, guardianPhone: req.body.guardian_phone,
    }));
    res.redirect(`/students/${req.params.id}/edit?ok=${encodeURIComponent('البيانات اتحدثت.')}`);
  } catch (err) { next(err); }
});

app.post('/students/:id/move', async (req, res, next) => {
  try {
    const user = need(req);
    const out = await db.transaction((tx) => moveStudentGroup(tx, {
      actor: user, req, studentId: req.params.id, groupId: req.body.group_id, reason: req.body.reason,
    }));
    res.redirect(`/students/${req.params.id}/edit?ok=${encodeURIComponent(`اتنقل إلى ${out.group.name || out.group.code}.`)}`);
  } catch (err) { next(err); }
});

app.post('/students/:id/status', async (req, res, next) => {
  try {
    const user = need(req);
    await db.transaction((tx) => changeStudentStatus(tx, {
      actor: user, req, studentId: req.params.id, status: req.body.status, reason: req.body.reason,
    }));
    res.redirect(`/students/${req.params.id}/edit?ok=${encodeURIComponent('الحالة اتغيرت.')}`);
  } catch (err) { next(err); }
});

app.get('/admin/groups', async (req, res, next) => {
  try {
    const user = need(req);
    if (!isAdminUser(user)) throw new HttpError(403, 'المجموعات للإدارة.');
    const f = flash(req);
    send(res, adminGroupsPage({ user, groups: await listGroupsWithTeachers(db), teachers: await listTeachers(db), flash: f.ok, error: f.err }));
  } catch (err) { next(err); }
});

app.post('/admin/groups', async (req, res, next) => {
  try {
    const user = need(req);
    const group = await db.transaction((tx) => createGroup(tx, {
      actor: user, req, name: req.body.name, department: req.body.department,
      teacherId: req.body.teacher_id || null, weekday: req.body.weekday,
      startTime: req.body.start_time, endTime: req.body.end_time,
    }));
    res.redirect(`/admin/groups?ok=${encodeURIComponent(`المجموعة ${group.code} اتعملت.`)}`);
  } catch (err) { next(err); }
});

app.post('/admin/groups/:id/supervisor', async (req, res, next) => {
  try {
    const user = need(req);
    const out = await db.transaction((tx) => assignSupervisor(tx, {
      actor: user, req, groupId: req.params.id, teacherId: req.body.teacher_id, reason: req.body.reason,
    }));
    res.redirect(`/admin/groups?ok=${encodeURIComponent(`الإشراف بقى لـ${out.teacher.full_name}.`)}`);
  } catch (err) { next(err); }
});

// ---------------------------------------------------------------- البوابات

app.get('/guardian', (req, res) => send(res, guardianEntry({ error: req.query.err })));

app.post('/guardian', async (req, res, next) => {
  try {
    const code = String(req.body.code || '').trim().toUpperCase();
    const row = (await db.query('SELECT * FROM guardian_access_codes WHERE upper(code) = $1 AND is_active', [code])).rows[0];
    if (!row) return send(res, guardianEntry({ error: 'الكود غلط أو متوقف. كلّم المكتب.' }), 401);
    setCookie(res, GUARDIAN_COOKIE, code, { maxAgeSeconds: 3600, secure: Boolean(req.secure) });
    res.redirect('/guardian/child');
  } catch (err) { next(err); }
});

app.post('/guardian/logout', (req, res) => { clearCookie(res, GUARDIAN_COOKIE); res.redirect('/guardian'); });

app.get('/guardian/child', async (req, res, next) => {
  try {
    const code = String(req.cookies[GUARDIAN_COOKIE] || '').toUpperCase();
    const row = (await db.query('SELECT * FROM guardian_access_codes WHERE upper(code) = $1 AND is_active', [code])).rows[0];
    if (!row) return res.redirect('/guardian');
    const data = await portalData(row.student_id);
    send(res, portalPage({ user: null, title: 'بوابة ولي الأمر', subtitle: 'سجل ابنك التعليمي', guardian: true, ...data }));
  } catch (err) { next(err); }
});

app.get('/student', async (req, res, next) => {
  try {
    const user = need(req);
    if (user.role_code !== 'student') throw new HttpError(403, 'الصفحة دي للطلاب.');
    const data = await portalData(req.scope.studentId);
    send(res, portalPage({ user, title: 'سجلي', subtitle: 'بوابة الطالب', ...data }));
  } catch (err) { next(err); }
});

async function portalData(studentId) {
  const student = (await db.query('SELECT * FROM students WHERE id = $1', [studentId])).rows[0];
  const progress = (await db.query('SELECT * FROM student_progress WHERE student_id = $1', [studentId])).rows[0] || {};
  const recitations = (await db.query(
    `SELECT * FROM recitation_sessions WHERE student_id = $1 AND status = 'approved' ORDER BY created_at DESC LIMIT 10`, [studentId])).rows;
  const attendance = (await db.query(
    `SELECT count(*) FILTER (WHERE status='present')::int AS present,
            count(*) FILTER (WHERE status='absent')::int AS absent,
            count(*) FILTER (WHERE status='late')::int AS late
       FROM session_attendance WHERE student_id = $1`, [studentId])).rows[0];
  const levelHistory = (await db.query(
    `SELECT h.*, ld.name_ar AS to_name FROM student_level_history h LEFT JOIN level_definitions ld ON ld.code = h.to_level
      WHERE h.student_id = $1 ORDER BY h.created_at DESC LIMIT 5`, [studentId])).rows;
  return { student, progress: { ...progress, level_name: progress.level_code ? levelName(progress.level_code) : null }, recitations, attendance, levelHistory };
}

app.get('/me', async (req, res, next) => {
  try {
    const user = need(req);
    const teacher = isTeacher(user) ? (await db.query('SELECT * FROM teachers WHERE user_id = $1', [user.id])).rows[0] : null;
    send(res, mePage({ user, teacher }));
  } catch (err) { next(err); }
});

app.use((req, res) => send(res, errorPage({ status: 404, message: 'الصفحة مش موجودة.', user: req.user }), 404));

app.use((err, req, res, _next) => {
  const status = err instanceof HttpError ? err.status : 500;
  if (status >= 500) console.error(err);
  send(res, errorPage({ status, message: err.message || 'حصلت مشكلة غير متوقعة.', user: req.user }), status);
});

export default app;

const isServerless = Boolean(process.env.VERCEL) || process.env.SERVERLESS === '1';
if (!isServerless) {
  const port = Number(process.env.PORT || 3000);
  app.listen(port, () => console.log(`مكتب الشيخ — شغال على http://localhost:${port}`));
}
