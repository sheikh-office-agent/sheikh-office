// نطاق البيانات: الشيخ مجموعاته، الإدارة كل المجموعات، ولي الأمر ابنه.
// الحاجز هنا على مستوى الاستعلام، مش إخفاء زرار.
export async function scopeFor(q, user) {
  if (!user) return { kind: 'none' };
  if (user.role_code === 'general_manager' || user.role_code === 'assistant_manager') return { kind: 'all' };
  if (user.role_code === 'sheikh' || user.role_code === 'sheikha') {
    const { rows } = await q.query(
      `SELECT g.id FROM groups g
         JOIN group_supervisions gs ON gs.group_id = g.id AND gs.ended_at IS NULL
         JOIN teachers t ON t.id = gs.teacher_id
        WHERE t.user_id = $1`,
      [user.id],
    );
    return { kind: 'groups', groupIds: rows.map((r) => r.id), teacherUserId: user.id };
  }
  if (user.role_code === 'student') {
    const { rows } = await q.query('SELECT id FROM students WHERE user_id = $1', [user.id]);
    return rows[0] ? { kind: 'student', studentId: rows[0].id } : { kind: 'none' };
  }
  return { kind: 'none' };
}

export function isAdmin(scope) {
  return scope.kind === 'all';
}

export async function canSeeGroup(q, scope, groupId) {
  if (scope.kind === 'all') return true;
  if (scope.kind !== 'groups') return false;
  return scope.groupIds.includes(groupId);
}

export async function canSeeStudent(q, scope, studentId) {
  if (scope.kind === 'all') return true;
  if (scope.kind === 'student') return scope.studentId === studentId;
  if (scope.kind === 'groups') {
    const { rows } = await q.query(
      `SELECT 1 FROM student_group_memberships m
        WHERE m.student_id = $1 AND m.ended_at IS NULL AND m.group_id = ANY($2::uuid[]) LIMIT 1`,
      [studentId, scope.groupIds],
    );
    return rows.length > 0;
  }
  return false;
}

export async function teacherIdForUser(q, userId) {
  const { rows } = await q.query('SELECT id FROM teachers WHERE user_id = $1', [userId]);
  return rows[0]?.id ?? null;
}
