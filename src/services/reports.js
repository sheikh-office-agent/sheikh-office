// مركز التقارير: ستة تقارير أساسية بفترة وفلاتر، معاينة قبل الطباعة، وتصدير PDF عربي من السيرفر.
import { levelName } from '../domain/levels.js';

export const REPORTS = [
  { code: 'students', name: 'الطلاب', desc: 'كل طالب بمجموعته ومستواه ورصيده وحضوره' },
  { code: 'groups', name: 'المجموعات', desc: 'المجموعات والمشايخ وعدد الطلاب والحصص' },
  { code: 'attendance', name: 'الحضور', desc: 'حضور كل طالب في الفترة' },
  { code: 'recitation', name: 'التسميع', desc: 'جلسات التسميع المعتمدة وعدد الأخطاء' },
  { code: 'hifz', name: 'الحفظ', desc: 'الرصيد وحركات الدفتر في الفترة' },
  { code: 'levels', name: 'المستويات', desc: 'انتقالات المستويات في الفترة' },
];

const num = (v) => Number(v ?? 0);
const day = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d ?? '').slice(0, 10));

export function defaultPeriod() {
  const to = new Date();
  const from = new Date(to.getTime() - 29 * 86400000);
  return { from: day(from), to: day(to) };
}

export async function runReport(q, { type, from, to, groupId }) {
  const period = { from: from || defaultPeriod().from, to: to || defaultPeriod().to };
  const groupFilter = groupId || null;

  if (type === 'students') {
    const rows = (await q.query(
      `SELECT s.file_no, s.full_name, COALESCE(g.name, g.code) AS group_name, s.status,
              COALESCE(p.juz_completed, 0) AS juz, p.level_code, COALESCE(p.frontier_verse, '—') AS frontier,
              (SELECT count(*)::int FROM session_attendance a WHERE a.student_id = s.id AND a.status IN ('present','late')) AS attended,
              (SELECT count(*)::int FROM session_attendance a WHERE a.student_id = s.id) AS total
         FROM students s
         LEFT JOIN student_progress p ON p.student_id = s.id
         LEFT JOIN LATERAL (
           SELECT gr.id, gr.name, gr.code FROM student_group_memberships m JOIN groups gr ON gr.id = m.group_id
            WHERE m.student_id = s.id AND m.ended_at IS NULL ORDER BY m.started_at DESC LIMIT 1) g ON true
        WHERE ($1::uuid IS NULL OR g.id = $1::uuid)
        ORDER BY s.file_no`, [groupFilter])).rows;
    return {
      code: 'students',
      title: 'تقرير الطلاب',
      columns: [
        { key: 'file_no', label: 'رقم الملف', width: 70 },
        { key: 'full_name', label: 'الاسم', width: 170 },
        { key: 'group_name', label: 'المجموعة', width: 130 },
        { key: 'juz', label: 'الأجزاء', width: 55, align: 'left' },
        { key: 'level', label: 'المستوى', width: 100 },
        { key: 'frontier', label: 'واقف عند', width: 70 },
        { key: 'att', label: 'الحضور', width: 55, align: 'left' },
      ],
      rows: rows.map((r) => ({
        file_no: r.file_no, full_name: r.full_name, group_name: r.group_name || '—',
        juz: num(r.juz), level: r.level_code ? levelName(r.level_code) : 'تحت الجزء',
        frontier: r.frontier, att: `${num(r.attended)}/${num(r.total)}`,
      })),
      summary: [
        { label: 'عدد الطلاب', value: rows.length },
        { label: 'إجمالي الأجزاء', value: rows.reduce((n, r) => n + num(r.juz), 0) },
      ],
      period,
    };
  }

  if (type === 'groups') {
    const rows = (await q.query(
      `SELECT g.code, COALESCE(g.name, g.code) AS name, u.full_name AS teacher,
              (SELECT count(*)::int FROM student_group_memberships m WHERE m.group_id = g.id AND m.ended_at IS NULL) AS students,
              (SELECT count(*)::int FROM sessions s WHERE s.group_id = g.id AND s.scheduled_date BETWEEN $1 AND $2) AS sessions
         FROM groups g
         LEFT JOIN group_supervisions gs ON gs.group_id = g.id AND gs.ended_at IS NULL
         LEFT JOIN teachers t ON t.id = gs.teacher_id LEFT JOIN users u ON u.id = t.user_id
        WHERE ($3::uuid IS NULL OR g.id = $3::uuid)
        ORDER BY g.code`, [period.from, period.to, groupFilter])).rows;
    return {
      code: 'groups', title: 'تقرير المجموعات',
      columns: [
        { key: 'code', label: 'الكود', width: 70 },
        { key: 'name', label: 'المجموعة', width: 150 },
        { key: 'teacher', label: 'الشيخ المسؤول', width: 170 },
        { key: 'students', label: 'الطلاب', width: 60, align: 'left' },
        { key: 'sessions', label: 'حصص الفترة', width: 70, align: 'left' },
      ],
      rows: rows.map((r) => ({ ...r, teacher: r.teacher || '—', students: num(r.students), sessions: num(r.sessions) })),
      summary: [{ label: 'عدد المجموعات', value: rows.length }],
      period,
    };
  }

  if (type === 'attendance') {
    const rows = (await q.query(
      `SELECT s.file_no, s.full_name,
              count(*) FILTER (WHERE a.status = 'present')::int AS present,
              count(*) FILTER (WHERE a.status = 'late')::int AS late,
              count(*) FILTER (WHERE a.status = 'absent')::int AS absent
         FROM session_attendance a
         JOIN sessions se ON se.id = a.session_id
         JOIN students s ON s.id = a.student_id
        WHERE se.scheduled_date BETWEEN $1 AND $2
          AND ($3::uuid IS NULL OR se.group_id = $3::uuid)
        GROUP BY s.id, s.file_no, s.full_name ORDER BY s.file_no`, [period.from, period.to, groupFilter])).rows;
    return {
      code: 'attendance', title: 'تقرير الحضور',
      columns: [
        { key: 'file_no', label: 'رقم الملف', width: 70 },
        { key: 'full_name', label: 'الاسم', width: 200 },
        { key: 'present', label: 'حاضر', width: 55, align: 'left' },
        { key: 'late', label: 'متأخر', width: 55, align: 'left' },
        { key: 'absent', label: 'غائب', width: 55, align: 'left' },
        { key: 'pct', label: 'النسبة', width: 60, align: 'left' },
      ],
      rows: rows.map((r) => {
        const total = num(r.present) + num(r.late) + num(r.absent);
        return { ...r, present: num(r.present), late: num(r.late), absent: num(r.absent), pct: `${total ? Math.round(((num(r.present) + num(r.late)) / total) * 100) : 0}%` };
      }),
      summary: [{ label: 'عدد الطلاب', value: rows.length }],
      period,
    };
  }

  if (type === 'recitation') {
    const rows = (await q.query(
      `SELECT s.file_no, s.full_name, r.created_at, r.type, r.scope_start_verse_key, r.scope_end_verse_key,
              r.score, r.result, u.full_name AS teacher,
              (SELECT count(*)::int FROM recitation_errors e WHERE e.recitation_session_id = r.id) AS errors
         FROM recitation_sessions r
         JOIN students s ON s.id = r.student_id
         LEFT JOIN teachers t ON t.id = r.teacher_id LEFT JOIN users u ON u.id = t.user_id
        WHERE r.status = 'approved' AND r.created_at::date BETWEEN $1 AND $2
          AND ($3::uuid IS NULL OR r.group_id = $3::uuid)
        ORDER BY r.created_at DESC`, [period.from, period.to, groupFilter])).rows;
    return {
      code: 'recitation', title: 'تقرير التسميع',
      columns: [
        { key: 'file_no', label: 'رقم الملف', width: 65 },
        { key: 'full_name', label: 'الاسم', width: 150 },
        { key: 'date', label: 'التاريخ', width: 70, align: 'left' },
        { key: 'type', label: 'النوع', width: 70 },
        { key: 'scope', label: 'النطاق', width: 130 },
        { key: 'score', label: 'الدرجة', width: 50, align: 'left' },
        { key: 'result', label: 'النتيجة', width: 60 },
        { key: 'errors', label: 'أخطاء', width: 50, align: 'left' },
      ],
      rows: rows.map((r) => ({
        file_no: r.file_no, full_name: r.full_name, date: day(r.created_at),
        type: r.type === 'review' ? 'مراجعة' : 'حفظ جديد',
        scope: `${r.scope_start_verse_key} → ${r.scope_end_verse_key}`,
        score: r.score ?? '—', result: r.result === 'mastered' ? 'متقن' : r.result === 'repeat' ? 'إعادة' : '—',
        errors: num(r.errors),
      })),
      summary: [
        { label: 'عدد الجلسات', value: rows.length },
        { label: 'متوسط الدرجات', value: rows.length ? Math.round(rows.reduce((n, r) => n + num(r.score), 0) / rows.length) : 0 },
      ],
      period,
    };
  }

  if (type === 'hifz') {
    const rows = (await q.query(
      `SELECT s.file_no, s.full_name, COALESCE(p.juz_completed, 0) AS juz, p.level_code, COALESCE(p.frontier_verse, '—') AS frontier,
              COALESCE((SELECT sum(l.amount_juz) FROM progress_ledger l
                         WHERE l.student_id = s.id AND l.created_at::date BETWEEN $1 AND $2), 0) AS gained,
              (SELECT count(*)::int FROM progress_entries e WHERE e.student_id = s.id AND e.status = 'active') AS entries
         FROM students s LEFT JOIN student_progress p ON p.student_id = s.id
        WHERE s.status <> 'archived'
        ORDER BY COALESCE(p.juz_completed, 0) DESC`, [period.from, period.to])).rows;
    return {
      code: 'hifz', title: 'تقرير الحفظ',
      columns: [
        { key: 'file_no', label: 'رقم الملف', width: 70 },
        { key: 'full_name', label: 'الاسم', width: 170 },
        { key: 'juz', label: 'الأجزاء', width: 55, align: 'left' },
        { key: 'gained', label: 'فرق الفترة', width: 65, align: 'left' },
        { key: 'level', label: 'المستوى', width: 100 },
        { key: 'entries', label: 'اعتمادات', width: 60, align: 'left' },
        { key: 'frontier', label: 'واقف عند', width: 70 },
      ],
      rows: rows.map((r) => ({
        file_no: r.file_no, full_name: r.full_name, juz: num(r.juz), gained: num(r.gained),
        level: r.level_code ? levelName(r.level_code) : 'تحت الجزء', entries: num(r.entries), frontier: r.frontier,
      })),
      summary: [
        { label: 'إجمالي الأجزاء', value: rows.reduce((n, r) => n + num(r.juz), 0) },
        { label: 'فرق الفترة', value: rows.reduce((n, r) => n + num(r.gained), 0) },
      ],
      period,
    };
  }

  if (type === 'levels') {
    const rows = (await q.query(
      `SELECT s.file_no, s.full_name, h.from_level, h.to_level, h.juz_at_transition, h.created_at, h.reason
         FROM student_level_history h JOIN students s ON s.id = h.student_id
        WHERE h.created_at::date BETWEEN $1 AND $2
        ORDER BY h.created_at DESC`, [period.from, period.to])).rows;
    return {
      code: 'levels', title: 'تقرير المستويات',
      columns: [
        { key: 'file_no', label: 'رقم الملف', width: 70 },
        { key: 'full_name', label: 'الاسم', width: 160 },
        { key: 'from', label: 'من', width: 90 },
        { key: 'to', label: 'إلى', width: 90 },
        { key: 'juz', label: 'الأجزاء', width: 55, align: 'left' },
        { key: 'date', label: 'التاريخ', width: 70, align: 'left' },
      ],
      rows: rows.map((r) => ({
        file_no: r.file_no, full_name: r.full_name,
        from: r.from_level ? levelName(r.from_level) : 'تحت الجزء',
        to: r.to_level ? levelName(r.to_level) : 'تحت الجزء',
        juz: num(r.juz_at_transition), date: day(r.created_at),
      })),
      summary: [{ label: 'عدد الانتقالات', value: rows.length }],
      period,
    };
  }

  throw new Error('تقرير غير معروف.');
}
