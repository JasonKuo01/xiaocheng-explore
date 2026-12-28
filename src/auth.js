// 密碼雜湊（scrypt）與登入 session（httpOnly cookie，資料庫只存 token 的 SHA-256）
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { sql } from './db.js';

const scrypt = promisify(crypto.scrypt);
const OPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = await scrypt(pw, salt, 64, OPT);
  return `scrypt$${salt.toString('hex')}$${h.toString('hex')}`;
}

const DUMMY = 'scrypt$' + '0'.repeat(32) + '$' + '0'.repeat(128);
/** 帳號不存在時也做一次雜湊，避免從回應時間猜出哪些 Email 有註冊 */
export async function verifyPassword(pw, stored) {
  const parts = String(stored || '').split('$');
  const valid = parts.length === 3 && parts[0] === 'scrypt' && parts[1].length === 32 && parts[2].length === 128;
  const [, s, h] = valid ? parts : DUMMY.split('$');
  const hb = Buffer.from(h, 'hex');
  const c = await scrypt(String(pw), Buffer.from(s, 'hex'), hb.length, OPT);
  return crypto.timingSafeEqual(hb, c) && valid;
}

const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

export const COOKIE = { user: 'xc_sid', admin: 'xc_admin' };
export const TTL = { user: 30 * 86400000, admin: 8 * 3600000 };

export async function createSession(kind, subjectId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  await sql`INSERT INTO sessions(token_hash, kind, subject_id, expires_at, created_at) VALUES(${sha(token)}, ${kind}, ${subjectId}, ${now + TTL[kind]}, ${now})`;
  return token;
}
export async function findSession(kind, token) {
  if (!token) return null;
  const [r] = await sql`SELECT subject_id, expires_at FROM sessions WHERE token_hash = ${sha(token)} AND kind = ${kind}`;
  if (!r || r.expires_at < Date.now()) return null;
  return r.subject_id;
}
export async function destroySession(token) {
  if (token) await sql`DELETE FROM sessions WHERE token_hash = ${sha(token)}`;
}
export async function purgeExpired() {
  const now = Date.now();
  await sql`DELETE FROM sessions WHERE expires_at < ${now}`;
  await sql`DELETE FROM login_attempts WHERE at < ${now - 3600000}`;
}

export function parseCookies(req) {
  const out = {};
  for (const p of (req.headers.cookie || '').split(';')) {
    const i = p.indexOf('=');
    if (i < 1) continue;
    try { out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); } catch { /* 忽略格式錯誤的 cookie */ }
  }
  return out;
}

// 登入／註冊嘗試次數限制（存在資料庫，Vercel 多個執行個體之間也有效）
export async function tooMany(key, max = 10, windowMs = 15 * 60000) {
  const now = Date.now();
  await sql`INSERT INTO login_attempts(key, at) VALUES(${key}, ${now})`;
  const [{ n }] = await sql`SELECT COUNT(*)::int AS n FROM login_attempts WHERE key = ${key} AND at > ${now - windowMs}`;
  return n > max;
}
