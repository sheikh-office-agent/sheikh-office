import { randomBytes, createHash } from 'node:crypto';
import { hashPassword, verifyPassword } from './passwords.js';
import { writeAudit } from '../domain/audit.js';

export const SESSION_COOKIE = 'so_session';
export const GUARDIAN_COOKIE = 'so_guardian';
export const IDLE_MINUTES = 30;

const sha = (t) => createHash('sha256').update(t).digest('hex');

export const MAX_FAILED = 8;
export const LOCK_WINDOW_MINUTES = 15;

/** قفل مؤقت بعد ٨ محاولات فاشلة في ١٥ دقيقة لنفس اسم المستخدم. */
export async function recentFailures(db, username) {
  const { rows } = await db.query(
    `SELECT count(*)::int AS n FROM login_events
      WHERE lower(username_attempted) = lower($1)
        AND outcome IN ('bad_password','unknown_user','locked')
        AND created_at > now() - ($2 || ' minutes')::interval`,
    [username || '', String(LOCK_WINDOW_MINUTES)],
  );
  return Number(rows[0]?.n ?? 0);
}

export async function login(db, { username, password, ip, userAgent }) {
  const failures = await recentFailures(db, username);
  if (failures >= MAX_FAILED) {
    await db.query('INSERT INTO login_events (username_attempted, outcome, ip, user_agent) VALUES ($1,$2,$3,$4)', [username || '', 'locked', ip, userAgent]);
    return { ok: false, message: `محاولات كتير فاشلة. استنى ${LOCK_WINDOW_MINUTES} دقيقة وجرب تاني.` };
  }
  const { rows } = await db.query('SELECT * FROM users WHERE lower(username) = lower($1)', [username || '']);
  const user = rows[0];
  if (!user) {
    await db.query('INSERT INTO login_events (username_attempted, outcome, ip, user_agent) VALUES ($1,$2,$3,$4)', [username || '', 'unknown_user', ip, userAgent]);
    return { ok: false, message: 'اسم المستخدم أو كلمة السر غلط.' };
  }
  if (!user.is_active) {
    await db.query('INSERT INTO login_events (username_attempted, user_id, outcome, ip, user_agent) VALUES ($1,$2,$3,$4,$5)', [username, user.id, 'inactive', ip, userAgent]);
    return { ok: false, message: 'الحساب موقوف. كلّم الإدارة.' };
  }
  if (!verifyPassword(password || '', user.password_hash)) {
    await db.query('INSERT INTO login_events (username_attempted, user_id, outcome, ip, user_agent) VALUES ($1,$2,$3,$4,$5)', [username, user.id, 'bad_password', ip, userAgent]);
    return { ok: false, message: 'اسم المستخدم أو كلمة السر غلط.' };
  }
  const token = randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + IDLE_MINUTES * 60000);
  await db.query(
    `INSERT INTO auth_sessions (user_id, token_hash, ip, user_agent, expires_at) VALUES ($1,$2,$3,$4,$5)`,
    [user.id, sha(token), ip, userAgent, expires],
  );
  await db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
  await db.query('INSERT INTO login_events (username_attempted, user_id, outcome, ip, user_agent) VALUES ($1,$2,$3,$4,$5)', [username, user.id, 'success', ip, userAgent]);
  await writeAudit(db, { actor: user, action: 'auth.login', entityType: 'user', entityId: user.id, newValues: { username: user.username }, req: { ip, headers: { 'user-agent': userAgent } } });
  return { ok: true, token, user };
}

export async function userFromToken(db, token) {
  if (!token) return null;
  const { rows } = await db.query(
    `SELECT s.id AS session_id, s.expires_at, u.*
       FROM auth_sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.revoked_at IS NULL`,
    [sha(token)],
  );
  const row = rows[0];
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) return null;
  // تمديد الجلسة مع كل استخدام (٣٠ دقيقة خمول).
  await db.query('UPDATE auth_sessions SET last_seen_at = now(), expires_at = now() + interval \'30 minutes\' WHERE id = $1', [row.session_id]);
  return row;
}

export async function logout(db, token) {
  if (!token) return;
  await db.query('UPDATE auth_sessions SET revoked_at = now() WHERE token_hash = $1', [sha(token)]);
}

export function setCookie(res, name, value, { maxAgeSeconds, secure = false } = {}) {
  const parts = [`${name}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (secure) parts.push('Secure');
  if (maxAgeSeconds) parts.push(`Max-Age=${maxAgeSeconds}`);
  res.append('Set-Cookie', parts.join('; '));
}

export function clearCookie(res, name) {
  res.append('Set-Cookie', `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > -1) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export { hashPassword };
