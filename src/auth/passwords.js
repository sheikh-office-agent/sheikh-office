// تجزئة كلمات السر. TECH-03 بيطلب Argon2id؛ الشريحة دي بتستخدم scrypt من node:crypto
// عشان المستودع يشتغل من غير أي مكتبة أصلية. التبديل لـargon2 قبل الإنتاج (موثّق في docs/DEPARTURES.md).
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const N = 16384, r = 8, p = 1, KEYLEN = 64;

export function hashPassword(plain) {
  const salt = randomBytes(16);
  const key = scryptSync(plain, salt, KEYLEN, { N, r, p });
  return `scrypt$${N}$${r}$${p}$${salt.toString('hex')}$${key.toString('hex')}`;
}

export function verifyPassword(plain, stored) {
  try {
    const [scheme, n, rr, pp, saltHex, keyHex] = String(stored).split('$');
    if (scheme !== 'scrypt') return false;
    const key = scryptSync(plain, Buffer.from(saltHex, 'hex'), keyHex.length / 2, { N: Number(n), r: Number(rr), p: Number(pp) });
    return timingSafeEqual(key, Buffer.from(keyHex, 'hex'));
  } catch {
    return false;
  }
}

export function passwordProblems(plain) {
  const out = [];
  if (!plain || plain.length < 8) out.push('كلمة السر ٨ حروف على الأقل');
  if (!/[a-z]/.test(plain)) out.push('لازم حرف صغير');
  if (!/[A-Z]/.test(plain)) out.push('لازم حرف كبير');
  if (!/[0-9]/.test(plain)) out.push('لازم رقم');
  return out;
}
