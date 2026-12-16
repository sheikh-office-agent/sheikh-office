-- نظام إدارة مكتب الشيخ أحمد نورالدين السعدني
-- Schema for the first working slice. Table names and constraints follow TECH-02
-- as recorded in the plan File (https://files.instinct.com/urf504sf5z9h).
-- PostgreSQL 14+. Runs unchanged on PGlite (embedded Postgres) and on a real server.

-- ---------------------------------------------------------------------------
-- 1. الحسابات والأدوار والصلاحيات
-- ---------------------------------------------------------------------------

CREATE TABLE roles (
  code        text PRIMARY KEY,
  name_ar     text NOT NULL
);

CREATE TABLE permissions (
  code        text PRIMARY KEY,
  name_ar     text NOT NULL
);

CREATE TABLE role_permissions (
  role_code       text NOT NULL REFERENCES roles(code) ON DELETE CASCADE,
  permission_code text NOT NULL REFERENCES permissions(code) ON DELETE CASCADE,
  PRIMARY KEY (role_code, permission_code)
);

CREATE TABLE users (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username             text NOT NULL UNIQUE,
  password_hash        text NOT NULL,
  full_name            text NOT NULL,
  role_code            text NOT NULL REFERENCES roles(code),
  department           text CHECK (department IN ('men', 'women')),
  is_active            boolean NOT NULL DEFAULT true,
  must_change_password boolean NOT NULL DEFAULT false,
  last_login_at        timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auth_sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,
  ip           text,
  user_agent   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions (user_id);

CREATE TABLE login_events (
  id                 bigserial PRIMARY KEY,
  username_attempted text NOT NULL,
  user_id            uuid REFERENCES users(id),
  outcome            text NOT NULL CHECK (outcome IN ('success', 'bad_password', 'unknown_user', 'inactive', 'locked')),
  ip                 text,
  user_agent         text,
  created_at         timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 2. المشايخ والمجموعات
-- ---------------------------------------------------------------------------

CREATE TABLE teachers (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_no       text NOT NULL UNIQUE,
  user_id           uuid NOT NULL UNIQUE REFERENCES users(id),
  department        text NOT NULL CHECK (department IN ('men', 'women')),
  employment_status text NOT NULL DEFAULT 'active' CHECK (employment_status IN ('active', 'suspended', 'ended')),
  hired_at          date NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE teacher_employment_history (
  id         bigserial PRIMARY KEY,
  teacher_id uuid NOT NULL REFERENCES teachers(id),
  status     text NOT NULL,
  reason     text,
  changed_by uuid REFERENCES users(id),
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE groups (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code       text NOT NULL UNIQUE,
  name       text,
  department text NOT NULL CHECK (department IN ('men', 'women')),
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE group_supervisions (
  id         bigserial PRIMARY KEY,
  group_id   uuid NOT NULL REFERENCES groups(id),
  teacher_id uuid NOT NULL REFERENCES teachers(id),
  started_at date NOT NULL,
  ended_at   date,
  reason     text,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ended_at IS NULL OR ended_at >= started_at)
);
-- مفيش أكتر من شيخ مسؤول حالي لمجموعة واحدة.
CREATE UNIQUE INDEX group_supervisions_one_current
  ON group_supervisions (group_id) WHERE ended_at IS NULL;

CREATE TABLE group_schedule (
  id             bigserial PRIMARY KEY,
  group_id       uuid NOT NULL REFERENCES groups(id),
  weekday        int NOT NULL CHECK (weekday BETWEEN 0 AND 6), -- 0 = الأحد
  start_time     time NOT NULL,
  end_time       time NOT NULL,
  effective_from date NOT NULL,
  effective_to   date,
  reason         text,
  CHECK (end_time > start_time)
);

-- ---------------------------------------------------------------------------
-- 3. الطلاب
-- ---------------------------------------------------------------------------

CREATE TABLE students (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_no        text NOT NULL UNIQUE,
  full_name      text NOT NULL,
  birth_date     date,
  guardian_name  text,
  guardian_phone text,
  department     text NOT NULL CHECK (department IN ('men', 'women')),
  enrolled_at    date NOT NULL,
  status         text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'withdrawn', 'graduated')),
  user_id        uuid UNIQUE REFERENCES users(id),
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE student_status_history (
  id         bigserial PRIMARY KEY,
  student_id uuid NOT NULL REFERENCES students(id),
  status     text NOT NULL,
  reason     text,
  changed_by uuid REFERENCES users(id),
  changed_at timestamptz NOT NULL DEFAULT now()
);

-- ملاحظات إدارية داخلية: للمدراء بس، ومش بتظهر للشيخ ولا للطالب ولا لولي الأمر.
CREATE TABLE student_notes (
  id         bigserial PRIMARY KEY,
  student_id uuid NOT NULL REFERENCES students(id),
  body       text NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE student_group_memberships (
  id              bigserial PRIMARY KEY,
  student_id      uuid NOT NULL REFERENCES students(id),
  group_id        uuid NOT NULL REFERENCES groups(id),
  membership_type text NOT NULL CHECK (membership_type IN ('primary', 'additional')),
  started_at      date NOT NULL,
  ended_at        date,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (ended_at IS NULL OR ended_at >= started_at)
);
-- عضوية أساسية نشطة واحدة بس في الوقت.
CREATE UNIQUE INDEX student_memberships_one_primary
  ON student_group_memberships (student_id)
  WHERE ended_at IS NULL AND membership_type = 'primary';
CREATE UNIQUE INDEX student_memberships_unique_active
  ON student_group_memberships (student_id, group_id) WHERE ended_at IS NULL;

CREATE TABLE guardian_access_codes (
  id         bigserial PRIMARY KEY,
  student_id uuid NOT NULL REFERENCES students(id),
  code       text NOT NULL UNIQUE,
  is_active  boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX guardian_access_codes_one_active
  ON guardian_access_codes (student_id) WHERE is_active;

-- ---------------------------------------------------------------------------
-- 4. الحصص والحضور
-- ---------------------------------------------------------------------------

CREATE TABLE sessions (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id            uuid NOT NULL REFERENCES groups(id),
  scheduled_date      date NOT NULL,
  starts_at           timestamptz,
  ends_at             timestamptz,
  primary_teacher_id  uuid NOT NULL REFERENCES teachers(id),
  substitute_teacher_id uuid REFERENCES teachers(id),
  status              text NOT NULL DEFAULT 'scheduled'
                      CHECK (status IN ('scheduled', 'open', 'in_progress', 'completed', 'cancelled')),
  created_by          uuid NOT NULL REFERENCES users(id),
  operation_id        uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX sessions_one_per_group_day ON sessions (group_id, scheduled_date);

CREATE TABLE session_attendance (
  id          bigserial PRIMARY KEY,
  session_id  uuid NOT NULL REFERENCES sessions(id),
  student_id  uuid NOT NULL REFERENCES students(id),
  status      text NOT NULL CHECK (status IN ('present', 'absent', 'late')),
  note        text,
  recorded_by uuid NOT NULL REFERENCES users(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  operation_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  UNIQUE (session_id, student_id)
);

CREATE TABLE session_events (
  id          bigserial PRIMARY KEY,
  session_id  uuid NOT NULL REFERENCES sessions(id),
  event_type  text NOT NULL,
  old_values  jsonb,
  new_values  jsonb,
  reason      text,
  actor_id    uuid NOT NULL REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 5. النص القرآني
-- ---------------------------------------------------------------------------

CREATE TABLE quran_surahs (
  id               int PRIMARY KEY,
  name_arabic      text NOT NULL,
  name_simple      text NOT NULL,
  verses_count     int NOT NULL,
  revelation_place text
);

CREATE TABLE quran_verses (
  id           bigserial PRIMARY KEY,
  surah_id     int NOT NULL REFERENCES quran_surahs(id),
  ayah_number  int NOT NULL,
  verse_key    text NOT NULL UNIQUE,
  text_uthmani text NOT NULL,
  position     int NOT NULL UNIQUE,      -- ترتيب الآية في المصحف كله
  page_number  int NOT NULL,             -- ترقيم مصحف المدينة ١–٦٠٤
  line_number  int,                      -- ١–١٥، بيتحط من بيانات التخطيط لما تتوفر
  juz_number   int NOT NULL,
  hizb_number  int NOT NULL,
  rub_number   int NOT NULL,
  UNIQUE (surah_id, ayah_number)
);
CREATE INDEX quran_verses_page_idx ON quran_verses (page_number, position);
CREATE INDEX quran_verses_juz_idx ON quran_verses (juz_number, position);

CREATE TABLE quran_words (
  id          text PRIMARY KEY,          -- '<verse_key>:<index>' ثابت ما بيتغيرش
  verse_id    bigint NOT NULL REFERENCES quran_verses(id) ON DELETE CASCADE,
  word_index  int NOT NULL,
  text        text NOT NULL,
  position    int NOT NULL UNIQUE,       -- ترتيب الكلمة في المصحف كله
  page_number int NOT NULL,
  line_number int
);
CREATE INDEX quran_words_verse_idx ON quran_words (verse_id, word_index);
CREATE INDEX quran_words_page_idx ON quran_words (page_number, position);

CREATE TABLE quran_sources (
  id               bigserial PRIMARY KEY,
  name             text NOT NULL,
  version          text,
  mushaf_id        int NOT NULL,
  endpoint         text,
  checksum         text NOT NULL,
  verse_count      int NOT NULL,
  imported_at      timestamptz NOT NULL DEFAULT now(),
  last_refreshed_at timestamptz,
  applied_at       timestamptz,
  notes            text
);

CREATE TABLE quran_refresh_runs (
  id              bigserial PRIMARY KEY,
  started_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz,
  checksum_before text,
  checksum_after  text,
  changed         boolean,
  applied         boolean NOT NULL DEFAULT false,
  outcome         text,
  detail          text
);

-- ---------------------------------------------------------------------------
-- 6. جلسات التسميع والأخطاء
-- ---------------------------------------------------------------------------

CREATE TABLE recitation_sessions (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id           uuid NOT NULL REFERENCES students(id),
  group_id             uuid NOT NULL REFERENCES groups(id),
  session_id           uuid REFERENCES sessions(id),   -- اختياري: ممكن تتسجل برّه الحصص
  teacher_id           uuid NOT NULL REFERENCES teachers(id),
  type                 text NOT NULL CHECK (type IN ('new_memorization', 'review')),
  scope_start_word_id  text NOT NULL REFERENCES quran_words(id),
  scope_end_word_id    text NOT NULL REFERENCES quran_words(id),
  scope_start_verse_key text NOT NULL,
  scope_end_verse_key   text NOT NULL,
  score                int CHECK (score BETWEEN 0 AND 100),
  result               text CHECK (result IN ('mastered', 'repeat')),
  note                 text,
  status               text NOT NULL DEFAULT 'draft'
                       CHECK (status IN ('draft', 'approved', 'modified', 'cancelled', 'deleted')),
  approved_at          timestamptz,
  approved_by          uuid REFERENCES users(id),
  operation_id         uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX recitation_sessions_student_idx ON recitation_sessions (student_id, created_at DESC);
CREATE INDEX recitation_sessions_session_idx ON recitation_sessions (session_id);

CREATE TABLE recitation_errors (
  id                    bigserial PRIMARY KEY,
  recitation_session_id uuid NOT NULL REFERENCES recitation_sessions(id),
  word_id               text NOT NULL REFERENCES quran_words(id),
  error_type            text NOT NULL CHECK (error_type IN
                          ('hifz', 'tajweed', 'tashkeel', 'hesitation', 'verse_order', 'other')),
  note                  text,
  created_by            uuid NOT NULL REFERENCES users(id),
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX recitation_errors_session_idx ON recitation_errors (recitation_session_id);

CREATE TABLE recitation_approval_history (
  id                    bigserial PRIMARY KEY,
  recitation_session_id uuid NOT NULL REFERENCES recitation_sessions(id),
  approved_by           uuid NOT NULL REFERENCES users(id),
  approval_type         text NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT now()
);
-- مفيش اعتماد لنفس الجلسة مرتين.
CREATE UNIQUE INDEX recitation_approved_once
  ON recitation_approval_history (recitation_session_id) WHERE approval_type = 'session';

-- أخطاء الكلمات بتتقفل بعد اعتماد الجلسة، والمنع في قاعدة البيانات نفسها.
CREATE OR REPLACE FUNCTION lock_errors_after_approval() RETURNS trigger AS $$
DECLARE
  st text;
BEGIN
  SELECT status INTO st FROM recitation_sessions
   WHERE id = COALESCE(NEW.recitation_session_id, OLD.recitation_session_id);
  IF st IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'recitation errors are locked after approval (status=%)', st;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER recitation_errors_locked
  BEFORE INSERT OR UPDATE OR DELETE ON recitation_errors
  FOR EACH ROW EXECUTE FUNCTION lock_errors_after_approval();

-- ---------------------------------------------------------------------------
-- 7. الحفظ والمستويات
-- ---------------------------------------------------------------------------

CREATE TABLE progress_entries (
  id                    bigserial PRIMARY KEY,
  student_id            uuid NOT NULL REFERENCES students(id),
  recitation_session_id uuid NOT NULL UNIQUE REFERENCES recitation_sessions(id),
  start_word_position   int NOT NULL,
  end_word_position     int NOT NULL,
  approved_by           uuid NOT NULL REFERENCES users(id),
  status                text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  created_at            timestamptz NOT NULL DEFAULT now(),
  CHECK (end_word_position >= start_word_position)
);

CREATE TABLE progress_ledger (
  id                bigserial PRIMARY KEY,
  student_id        uuid NOT NULL REFERENCES students(id),
  entry_type        text NOT NULL CHECK (entry_type IN ('new_memorization', 'correction')),
  amount_juz        numeric(6, 2) NOT NULL,
  reference_entry_id bigint REFERENCES progress_entries(id),
  actor_id          uuid NOT NULL REFERENCES users(id),
  note              text,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX progress_ledger_student_idx ON progress_ledger (student_id, created_at);

CREATE TABLE level_definitions (
  code      text PRIMARY KEY,
  name_ar   text NOT NULL,
  min_juz   numeric(5, 2) NOT NULL UNIQUE,
  sort_order int NOT NULL
);

CREATE TABLE student_progress (
  student_id        uuid PRIMARY KEY REFERENCES students(id),
  juz_completed     numeric(5, 2) NOT NULL DEFAULT 0,
  level_code        text REFERENCES level_definitions(code),
  verses_covered    int NOT NULL DEFAULT 0,
  frontier_verse    text,                -- أول آية في المحفوظ المتصل من آخر المصحف
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE student_level_history (
  id              bigserial PRIMARY KEY,
  student_id      uuid NOT NULL REFERENCES students(id),
  from_level      text,
  to_level        text,
  juz_at_transition numeric(5, 2) NOT NULL,
  reason          text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 8. سجل المراجعة والتعديل المتأخر والإعدادات
-- ---------------------------------------------------------------------------

CREATE TABLE audit_logs (
  id          bigserial PRIMARY KEY,
  actor_id    uuid REFERENCES users(id),
  actor_name  text NOT NULL,
  action      text NOT NULL,
  entity_type text NOT NULL,
  entity_id   text NOT NULL,
  old_values  jsonb,
  new_values  jsonb,
  reason      text,
  ip          text,
  user_agent  text,
  operation_id uuid,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_type, entity_id);
CREATE INDEX audit_logs_created_idx ON audit_logs (created_at DESC);

CREATE OR REPLACE FUNCTION audit_logs_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_logs_no_update BEFORE UPDATE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_logs_append_only();
CREATE TRIGGER audit_logs_no_delete BEFORE DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_logs_append_only();

CREATE TABLE late_edit_approvals (
  id           bigserial PRIMARY KEY,
  entity_type  text NOT NULL,
  entity_id    text NOT NULL,
  requested_by uuid NOT NULL REFERENCES users(id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  reason       text NOT NULL,
  payload      jsonb NOT NULL,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'applied')),
  decided_by   uuid REFERENCES users(id),
  decided_at   timestamptz
);
CREATE INDEX late_edit_approvals_status_idx ON late_edit_approvals (status, requested_at DESC);

CREATE TABLE system_settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES users(id)
);

-- ---------------------------------------------------------------------------
-- 9. البيانات المرجعية للمستويات الستة (قرار المكتب · ١٦ ديسمبر ٢٠٢٦)
--    من آخر المصحف لورا. ربع يس = من الجزء ٢٣ للجزء ٣٠ = ٨ أجزاء.
-- ---------------------------------------------------------------------------

INSERT INTO level_definitions (code, name_ar, min_juz, sort_order) VALUES
  ('juz_amma',   'جزء عمّ',      1,  1),
  ('last_ten',   'العشر الأخير', 3,  2),
  ('ruba_yasin', 'ربع يس',       8,  3),
  ('half_quran', 'نصف القرآن',  15,  4),
  ('twenty_juz', 'عشرين جزء',   20,  5),
  ('khatm',      'خاتم',        30,  6);

INSERT INTO roles (code, name_ar) VALUES
  ('general_manager',   'المدير العام'),
  ('assistant_manager', 'مدير مساعد'),
  ('sheikh',            'شيخ'),
  ('sheikha',           'شيخة'),
  ('student',           'طالب'),
  ('guardian',          'ولي أمر');

INSERT INTO permissions (code, name_ar) VALUES
  ('students.view',        'عرض الطلاب'),
  ('students.edit',        'تعديل ملف الطالب'),
  ('sessions.open',        'فتح حصة'),
  ('sessions.attend',      'تسجيل الحضور'),
  ('sessions.end',         'إنهاء حصة'),
  ('recitations.create',   'تسجيل تسميع'),
  ('recitations.approve',  'اعتماد تسميع'),
  ('progress.approve',     'اعتماد مقدار الحفظ'),
  ('admin.groups',         'إدارة المجموعات'),
  ('admin.audit',          'عرض سجل المراجعة'),
  ('admin.late_edit',      'الموافقة على تعديل متأخر'),
  ('admin.all_groups',     'الوصول لكل المجموعات'),
  ('portal.self',          'عرض السجل الشخصي');

INSERT INTO role_permissions (role_code, permission_code) VALUES
  ('general_manager', 'students.view'), ('general_manager', 'students.edit'),
  ('general_manager', 'sessions.open'), ('general_manager', 'sessions.attend'),
  ('general_manager', 'sessions.end'), ('general_manager', 'recitations.create'),
  ('general_manager', 'recitations.approve'), ('general_manager', 'progress.approve'),
  ('general_manager', 'admin.groups'), ('general_manager', 'admin.audit'),
  ('general_manager', 'admin.late_edit'), ('general_manager', 'admin.all_groups'),
  ('assistant_manager', 'students.view'), ('assistant_manager', 'admin.groups'),
  ('assistant_manager', 'admin.audit'), ('assistant_manager', 'admin.late_edit'),
  ('assistant_manager', 'admin.all_groups'),
  ('sheikh', 'students.view'), ('sheikh', 'students.edit'),
  ('sheikh', 'sessions.open'), ('sheikh', 'sessions.attend'), ('sheikh', 'sessions.end'),
  ('sheikh', 'recitations.create'), ('sheikh', 'recitations.approve'),
  ('sheikh', 'progress.approve'),
  ('sheikha', 'students.view'), ('sheikha', 'students.edit'),
  ('sheikha', 'sessions.open'), ('sheikha', 'sessions.attend'), ('sheikha', 'sessions.end'),
  ('sheikha', 'recitations.create'), ('sheikha', 'recitations.approve'),
  ('sheikha', 'progress.approve'),
  ('student', 'portal.self'), ('guardian', 'portal.self');

-- ---------------------------------------------------------------------------
-- 9. النسخ الاحتياطي (محطة ٤)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS backups (
  id           bigserial PRIMARY KEY,
  taken_at     timestamptz NOT NULL DEFAULT now(),
  kind         text NOT NULL DEFAULT 'manual' CHECK (kind IN ('manual', 'daily')),
  taken_by     uuid REFERENCES users(id),
  tables_count int NOT NULL,
  rows_count   bigint NOT NULL,
  checksum     text NOT NULL,
  quran_checksum text,
  payload_gz   text NOT NULL,
  verified_at  timestamptz,
  verify_note  text
);
CREATE INDEX IF NOT EXISTS backups_taken_idx ON backups (taken_at DESC);
