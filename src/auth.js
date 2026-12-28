// 密碼雜湊（scrypt）與登入 session（httpOnly cookie，資料庫只存 token 的 SHA-256）
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { db } from './db.js';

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

export function createSession(kind, subjectId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  db.prepare('INSERT INTO sessions(token_hash,kind,subject_id,expires_at,created_at) VALUES(?,?,?,?,?)').run(sha(token), kind, subjectId, now + TTL[kind], now);
  return token;
}
export function findSession(kind, token) {
  if (!token) return null;
  const r = db.prepare('SELECT subject_id, expires_at FROM sessions WHERE token_hash=? AND kind=?').get(sha(token), kind);
  if (!r || r.expires_at < Date.now()) return null;
  return r.subject_id;
}
export function destroySession(token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(token));
}
export function purgeSessions() {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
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

// 登入嘗試次數限制（記憶體內；多台伺服器時請改用 Redis）
const hits = new Map();
export function tooMany(key, max = 10, windowMs = 15 * 60000) {
  const now = Date.now();
  let e = hits.get(key);
  if (!e || e.reset < now) { e = { c: 0, reset: now + windowMs }; hits.set(key, e); }
  e.c++;
  return e.c > max;
}
setInterval(() => { const n = Date.now(); for (const [k, e] of hits) if (e.reset < n) hits.delete(k); }, 60000).unref();
