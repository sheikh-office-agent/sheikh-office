// سجل المراجعة: كل عملية مهمة بتتكتب باسم منفذها. الجدول append-only على مستوى قاعدة البيانات.
export async function writeAudit(q, { actor, action, entityType, entityId, oldValues = null, newValues = null, reason = null, req = null, operationId = null }) {
  await q.query(
    `INSERT INTO audit_logs (actor_id, actor_name, action, entity_type, entity_id, old_values, new_values, reason, ip, user_agent, operation_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      actor?.id ?? null,
      actor?.full_name ?? 'النظام',
      action, entityType, String(entityId),
      oldValues ? JSON.stringify(oldValues) : null,
      newValues ? JSON.stringify(newValues) : null,
      reason,
      req?.ip ?? null,
      req?.headers?.['user-agent'] ?? null,
      operationId,
    ],
  );
}

export const LATE_EDIT_HOURS = 24;

export function isLate(recordTime) {
  if (!recordTime) return false;
  const t = new Date(recordTime).getTime();
  return Date.now() - t > LATE_EDIT_HOURS * 3600 * 1000;
}
