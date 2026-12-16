// بيانات تجريبية بتخلي الشريحة كاملة قابلة للتجربة: مكتب بمجموعتين ومجموعة نساء،
// شيخين وشيخة، تسعة طلاب، تاريخ حفظ حقيقي من النص المستورد، وحصة النهارده.
import { importSnapshot, readSnapshot } from '../quran/adapter.js';
import { hashPassword } from '../auth/passwords.js';
import { recomputeStudentProgress } from '../domain/progress.js';

function cairoToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
}

export async function seedAll(db) {
  const snapshot = readSnapshot();
  const quran = await importSnapshot(db, snapshot);

  const mkUser = async (username, full_name, role_code, department, password) => {
    const { rows } = await db.query(
      `INSERT INTO users (username, password_hash, full_name, role_code, department) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [username, hashPassword(password), full_name, role_code, department],
    );
    return rows[0];
  };

  const manager = await mkUser('manager', 'أحمد نورالدين السعدني', 'general_manager', null, 'Manager@1234');
  const assistant = await mkUser('assistant', 'محمود عبد العال', 'assistant_manager', null, 'Assistant@1234');
  const khaled = await mkUser('khaled', 'خالد مصطفى', 'sheikh', 'men', 'Sheikh@1234');
  const yousef = await mkUser('yousef', 'يوسف عبد الرحمن', 'sheikh', 'men', 'Sheikh@1234');
  const huda = await mkUser('huda', 'هدى السيد', 'sheikha', 'women', 'Sheikh@1234');
  const omarUser = await mkUser('omar', 'عمر خالد', 'student', 'men', 'Student@1234');

  const mkTeacher = async (user, employee_no) => {
    const { rows } = await db.query(
      `INSERT INTO teachers (employee_no, user_id, department, hired_at) VALUES ($1,$2,$3,$4) RETURNING *`,
      [employee_no, user.id, user.department, '2023-09-01'],
    );
    return rows[0];
  };
  const tKhaled = await mkTeacher(khaled, 'TEA-0001');
  const tYousef = await mkTeacher(yousef, 'TEA-0002');
  const tHuda = await mkTeacher(huda, 'TEA-0003');

  const mkGroup = async (code, name, department, teacher, weekday, start, end) => {
    const { rows } = await db.query(
      `INSERT INTO groups (code, name, department) VALUES ($1,$2,$3) RETURNING *`, [code, name, department],
    );
    const g = rows[0];
    await db.query(`INSERT INTO group_supervisions (group_id, teacher_id, started_at, created_by) VALUES ($1,$2,$3,$4)`,
      [g.id, teacher.id, '2025-09-01', manager.id]);
    await db.query(
      `INSERT INTO group_schedule (group_id, weekday, start_time, end_time, effective_from) VALUES ($1,$2,$3,$4,$5)`,
      [g.id, weekday, start, end, '2025-09-01'],
    );
    return g;
  };
  const g1 = await mkGroup('GRP-0001', 'حلقة النور', 'men', tKhaled, 3, '16:00', '17:30');
  const g2 = await mkGroup('GRP-0002', 'حلقة الفرقان', 'men', tYousef, 3, '18:00', '19:30');
  const g3 = await mkGroup('GRP-0003', 'حلقة الإتقان', 'women', tHuda, 6, '10:00', '11:30');

  const mkStudent = async (file_no, full_name, department, group, guardian, phone, user = null) => {
    const { rows } = await db.query(
      `INSERT INTO students (file_no, full_name, birth_date, guardian_name, guardian_phone, department, enrolled_at, user_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [file_no, full_name, '2010-03-14', guardian, phone, department, '2025-09-01', user?.id ?? null],
    );
    const s = rows[0];
    await db.query(
      `INSERT INTO student_group_memberships (student_id, group_id, membership_type, started_at) VALUES ($1,$2,'primary',$3)`,
      [s.id, group.id, '2025-09-01'],
    );
    return s;
  };

  const omar = await mkStudent('STU-0001', 'عمر خالد', 'men', g1, 'خالد إبراهيم', '+201001112233', omarUser);
  const abdullah = await mkStudent('STU-0002', 'عبد الله سامي', 'men', g1, 'سامي فؤاد', '+201002223344');
  const mostafa = await mkStudent('STU-0003', 'مصطفى إبراهيم', 'men', g1, 'إبراهيم علي', '+201003334455');
  const ziad = await mkStudent('STU-0004', 'زياد حسن', 'men', g1, 'حسن محمود', '+201004445566');
  const anas = await mkStudent('STU-0005', 'أنس محمود', 'men', g1, 'محمود رشاد', '+201005556677');
  const yousefS = await mkStudent('STU-0006', 'يوسف طارق', 'men', g2, 'طارق منير', '+201006667788');
  const karim = await mkStudent('STU-0007', 'كريم عادل', 'men', g2, 'عادل سعيد', '+201007778899');
  const mariam = await mkStudent('STU-0008', 'مريم أحمد', 'women', g3, 'أحمد فتحي', '+201008889900');
  const salma = await mkStudent('STU-0009', 'سلمى ياسر', 'women', g3, 'ياسر كمال', '+201009990011');

  // كود متابعة لولي أمر عمر.
  await db.query(`INSERT INTO guardian_access_codes (student_id, code, created_by) VALUES ($1,$2,$3)`, [omar.id, 'GRD-4821', manager.id]);

  // ملاحظة إدارية داخلية: للمدراء بس.
  await db.query(`INSERT INTO student_notes (student_id, body, created_by) VALUES ($1,$2,$3)`,
    [omar.id, 'الأب طلب تأجيل القسط لآخر الشهر — متابعة مع الإدارة المالية.', manager.id]);

  // تاريخ حفظ مستورد: عمر خلّص الجزءين ٢٩ و٣٠، عبد الله خلّص الجزء ٣٠ بس.
  const approvedHistory = async (student, teacher, group, startKey, endKey, daysAgo, score) => {
    const s = (await db.query('SELECT id, position FROM quran_verses WHERE verse_key = $1', [startKey])).rows[0];
    const e = (await db.query('SELECT id, position FROM quran_verses WHERE verse_key = $1', [endKey])).rows[0];
    const sw = (await db.query('SELECT id, position FROM quran_words WHERE verse_id = $1 ORDER BY word_index LIMIT 1', [s.id])).rows[0];
    const ew = (await db.query('SELECT id, position FROM quran_words WHERE verse_id = $1 ORDER BY word_index DESC LIMIT 1', [e.id])).rows[0];
    const { rows } = await db.query(
      `INSERT INTO recitation_sessions
        (student_id, group_id, teacher_id, type, scope_start_word_id, scope_end_word_id, scope_start_verse_key, scope_end_verse_key,
         score, result, note, status, approved_at, approved_by, created_at)
       VALUES ($1,$2,$3,'new_memorization',$4,$5,$6,$7,$8,'mastered','حفظ سابق مستورد',$9, now() - ($10 || ' days')::interval, $11, now() - ($10 || ' days')::interval)
       RETURNING id`,
      [student.id, group.id, teacher.id, sw.id, ew.id, startKey, endKey, score, 'approved', String(daysAgo), teacher.user_id],
    );
    const rec = rows[0];
    await db.query(
      `INSERT INTO progress_entries (student_id, recitation_session_id, start_word_position, end_word_position, approved_by, created_at)
       VALUES ($1,$2,$3,$4,$5, now() - ($6 || ' days')::interval)`,
      [student.id, rec.id, sw.position, ew.position, teacher.user_id, String(daysAgo)],
    );
    await db.query(
      `INSERT INTO recitation_approval_history (recitation_session_id, approved_by, approval_type, created_at)
       VALUES ($1,$2,'session', now() - ($3 || ' days')::interval)`,
      [rec.id, teacher.user_id, String(daysAgo)],
    );
  };

  await approvedHistory(omar, tKhaled, g1, '78:1', '114:6', 40, 92);
  await approvedHistory(omar, tKhaled, g1, '72:1', '77:50', 25, 88);
  await approvedHistory(omar, tKhaled, g1, '67:1', '71:28', 12, 90);
  // الجزء ٢٨ كله ما عدا سورة التحريم: الحصة الجاية بتكمّل الجزء وتنقل المستوى.
  await approvedHistory(omar, tKhaled, g1, '58:1', '65:12', 5, 90);
  await approvedHistory(abdullah, tKhaled, g1, '78:1', '114:6', 20, 85);
  await approvedHistory(yousefS, tYousef, g2, '78:1', '114:6', 30, 80);

  for (const st of [omar, abdullah, mostafa, ziad, anas, yousefS, karim, mariam, salma]) {
    await recomputeStudentProgress(db, st.id, { actor: manager, reason: 'استيراد الرصيد الابتدائي' });
  }

  // حصة النهارده للمجموعتين.
  const today = cairoToday();
  for (const [group, teacher] of [[g1, tKhaled], [g2, tYousef]]) {
    await db.query(
      `INSERT INTO sessions (group_id, scheduled_date, starts_at, ends_at, primary_teacher_id, status, created_by)
       VALUES ($1,$2,$3,$4,$5,'scheduled',$6)`,
      [group.id, today, `${today} 16:00:00+02`, `${today} 17:30:00+02`, teacher.id, teacher.user_id],
    );
  }

  const counts = (await db.query(`SELECT
      (SELECT count(*) FROM users) AS users,
      (SELECT count(*) FROM students) AS students,
      (SELECT count(*) FROM groups) AS groups,
      (SELECT count(*) FROM quran_verses) AS verses,
      (SELECT count(*) FROM quran_words) AS words,
      (SELECT count(*) FROM recitation_sessions WHERE status='approved') AS approved_recitations`)).rows[0];

  return { quran, counts, today };
}
