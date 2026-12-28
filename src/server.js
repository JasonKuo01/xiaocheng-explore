import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, tx, seedIfEmpty, DB_PATH } from './db.js';
import * as auth from './auth.js';
import * as ecpay from './ecpay.js';
import { lvInfo, unitPrice, pointsFor, nextDates, COVER_KEYS, EQUIP } from './shared/rules.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3000;
const BASE = (process.env.PUBLIC_BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const PROD = process.env.NODE_ENV === 'production';
const PROVIDER = process.env.PAYMENT_PROVIDER || 'mock'; // mock | ecpay
const ADMIN_PATH = process.env.ADMIN_PATH || '/admin';
const HOLD_MS = 20 * 60000; // 未付款訂單保留名額 20 分鐘

if (PROD && PROVIDER === 'mock' && process.env.ALLOW_MOCK_PAYMENT !== '1') {
  throw new Error('正式環境不可使用模擬付款：請設定 PAYMENT_PROVIDER=ecpay');
}

/* ---------------- helpers ---------------- */
class HttpError extends Error { constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra; } }
const bad = (m, extra) => new HttpError(400, m, extra);
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const todayTW = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const int = (v) => (Number.isInteger(Number(v)) && String(v).trim() !== '' ? Number(v) : NaN);
const rand = (n, abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789') => Array.from(crypto.randomBytes(n), (b) => abc[b % abc.length]).join('');

function newTradeNo() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', year: '2-digit', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `XC${p.year}${p.month}${p.day}${p.hour === '24' ? '00' : p.hour}${p.minute}${p.second}${rand(4)}`; // 18 碼，綠界上限 20
}
function newCode() {
  for (;;) { const c = 'XC-' + rand(6); if (!db.prepare('SELECT 1 FROM orders WHERE code=?').get(c)) return c; }
}

const ITEM_SQL = 'SELECT i.*, u.name AS owner_name FROM items i JOIN users u ON u.id = i.owner_id';
function toItem(r) {
  if (!r) return null;
  return {
    id: r.id, cat: r.cat, title: r.title, cover: r.cover, loc: r.loc, cap: r.cap, price: r.price, promo: r.promo,
    unit: r.unit, days: JSON.parse(r.days), times: JSON.parse(r.times), equip: JSON.parse(r.equip || '[]'),
    desc: r.descr, status: r.status, reason: r.reason, owner_name: r.owner_name,
    submitted_at: r.submitted_at, reviewed_at: r.reviewed_at,
  };
}
const getItem = (id) => toItem(db.prepare(`${ITEM_SQL} WHERE i.id=?`).get(id));

function availability(it, n = 10) {
  const dates = nextDates(it.days, todayTW(), n);
  const os = db.prepare(`SELECT date, slots, qty FROM orders WHERE item_id=? AND (status='paid' OR (status='pending' AND created_at>?))`)
    .all(it.id, Date.now() - HOLD_MS)
    .filter((o) => dates.includes(o.date))
    .map((o) => ({ ...o, slots: JSON.parse(o.slots) }));
  const slots = {};
  for (const d of dates) {
    slots[d] = {};
    for (const t of it.times) {
      slots[d][t] = it.cat === 'venue'
        ? (os.some((o) => o.date === d && o.slots.includes(t)) ? 0 : 1)
        : Math.max(0, it.cap - os.filter((o) => o.date === d && o.slots[0] === t).reduce((a, o) => a + o.qty, 0));
    }
  }
  return { dates, slots };
}

function orderOut(o) {
  if (!o) return null;
  const it = db.prepare('SELECT id, title, cat, cover, loc, unit FROM items WHERE id=?').get(o.item_id);
  return {
    trade_no: o.trade_no, code: o.code, status: o.status, date: o.date, slots: JSON.parse(o.slots), qty: o.qty,
    unit_original: o.unit_original, unit_promo: o.unit_promo, unit_member: o.unit_member, total: o.total, points: o.points,
    points_before: o.points_before, points_after: o.points_after, created_at: o.created_at, paid_at: o.paid_at, redeemed_at: o.redeemed_at,
    item: it,
  };
}
const userOut = (u) => u && { id: u.id, name: u.name, email: u.email, points: u.points };

/** 付款成功：產生核銷碼、加探索值（重複通知不會重複加點） */
function markPaid(tradeNo, info = {}) {
  return tx(() => {
    const o = db.prepare('SELECT * FROM orders WHERE trade_no=?').get(tradeNo);
    if (!o || o.status === 'paid') return o;
    if (o.created_at < Date.now() - HOLD_MS) console.warn(`[order] ${tradeNo} 超過保留時間才付款，請確認名額`);
    const u = db.prepare('SELECT points FROM users WHERE id=?').get(o.user_id);
    const after = u.points + o.points;
    db.prepare(`UPDATE orders SET status='paid', paid_at=?, code=?, points_before=?, points_after=?, provider_trade_no=?, payment_type=? WHERE id=?`)
      .run(Date.now(), newCode(), u.points, after, info.providerTradeNo || null, info.paymentType || null, o.id);
    db.prepare('UPDATE users SET points=? WHERE id=?').run(after, o.user_id);
    const it = db.prepare('SELECT title, cat, unit FROM items WHERE id=?').get(o.item_id);
    const what = it.cat === 'venue' ? `租借 ${o.qty} ${it.unit === 'hour' ? '小時' : '時段'}` : `×${o.qty}`;
    db.prepare('INSERT INTO points_log(user_id, delta, note, order_id, created_at) VALUES(?,?,?,?,?)')
      .run(o.user_id, o.points, `${it.title.split('｜')[0]} ${what}・消費 NT$${o.total.toLocaleString('en-US')}`, o.id, Date.now());
    return db.prepare('SELECT * FROM orders WHERE id=?').get(o.id);
  });
}

function validateListing(b) {
  const e = {};
  const cat = ['course', 'event', 'venue'].includes(b.cat) ? b.cat : null;
  if (!cat) e.cat = '請選擇類別';
  const title = str(b.title), loc = str(b.loc), desc = str(b.desc);
  if (!title || title.length > 40) e.title = '標題需為 1–40 字';
  if (!loc || loc.length > 40) e.loc = '地點需為 1–40 字';
  if (desc.length > 500) e.desc = '介紹最多 500 字';
  const cap = int(b.cap), price = int(b.price), promo = int(b.promo);
  if (!(cap >= 1 && cap <= 500)) e.cap = '人數需為 1–500 人';
  if (!(price >= 1 && price <= 1000000) || !(promo >= 1)) e.price = '請填寫原價與平台優惠價（整數）';
  else if (promo > price) e.price = '平台優惠價不可高於原價';
  const days = Array.isArray(b.days) ? [...new Set(b.days.map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [];
  if (!days.length) e.days = '請至少選擇一天';
  const times = Array.isArray(b.times) ? [...new Set(b.times.map(str))].filter((t) => t && t.length <= 20) : [];
  if (!times.length || times.length > 12) e.times = '請加入 1–12 個時段';
  const cover = typeof b.cover === 'string' ? b.cover : '';
  const okCover = (cover.startsWith('svg:') && COVER_KEYS.includes(cover.slice(4))) ||
    (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(cover) && cover.length < 1_400_000);
  if (!okCover) e.cover = '封面圖格式不支援或檔案過大（上限約 1MB）';
  const unit = cat === 'venue' ? (b.unit === 'hour' ? 'hour' : 'slot') : null;
  const equip = cat === 'venue' && Array.isArray(b.equip) ? b.equip.filter((q) => EQUIP.includes(q)) : [];
  if (Object.keys(e).length) throw bad('還有欄位需要修正', { fields: e });
  return { cat, title, loc, desc, cap, price, promo, days, times, cover, unit, equip };
}

/* ---------------- app ---------------- */
const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': [
      "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src https://fonts.gstatic.com", "img-src 'self' data:", "connect-src 'self'",
      `form-action 'self' ${ecpay.config().action.replace(/\/Cashier.*$/, '')}`, "frame-ancestors 'none'", "base-uri 'self'",
    ].join('; '),
  });
  if (PROD) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
});

app.use('/api', express.json({ limit: '2mb' }));
// CSRF 防護：所有修改資料的 API 都必須帶自訂標頭（跨站表單無法送出）
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.get('X-Requested-With') !== 'xc') return res.status(403).json({ error: '請求被拒絕' });
  next();
});

function setCookie(res, kind, token) {
  res.cookie(auth.COOKIE[kind], token, { httpOnly: true, sameSite: 'lax', secure: PROD, path: '/', maxAge: auth.TTL[kind] });
}
function clearCookie(res, kind) { res.clearCookie(auth.COOKIE[kind], { path: '/' }); }

app.use((req, res, next) => {
  const c = auth.parseCookies(req);
  req.cookies = c;
  const uid = auth.findSession('user', c[auth.COOKIE.user]);
  req.user = uid ? db.prepare('SELECT * FROM users WHERE id=?').get(uid) : null;
  const aid = auth.findSession('admin', c[auth.COOKIE.admin]);
  req.admin = aid ? db.prepare('SELECT id, email, name FROM admins WHERE id=?').get(aid) : null;
  next();
});
const requireUser = (req, res, next) => (req.user ? next() : res.status(401).json({ error: '請先登入會員' }));
const requireAdmin = (req, res, next) => (req.admin ? next() : res.status(401).json({ error: '請先登入管理後台' }));

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/* ---- 會員註冊／登入 ---- */
app.post('/api/auth/register', h(async (req, res) => {
  const email = str(req.body.email).toLowerCase(), name = str(req.body.name), pw = String(req.body.password || '');
  const fields = {};
  if (!EMAIL_RE.test(email) || email.length > 120) fields.email = '請輸入有效的 Email';
  if (!name || name.length > 20) fields.name = '暱稱需為 1–20 字';
  if (pw.length < 8 || pw.length > 72) fields.password = '密碼需為 8–72 個字元';
  if (Object.keys(fields).length) throw bad('註冊資料有誤', { fields });
  if (auth.tooMany('reg:' + req.ip, 20, 3600000)) throw new HttpError(429, '註冊次數過多，請稍後再試');
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) throw new HttpError(409, '這個 Email 已經註冊過了，請直接登入', { fields: { email: '已註冊' } });
  const hash = await auth.hashPassword(pw);
  const id = Number(db.prepare('INSERT INTO users(email, name, pw_hash, points, created_at) VALUES(?,?,?,0,?)').run(email, name, hash, Date.now()).lastInsertRowid);
  setCookie(res, 'user', auth.createSession('user', id));
  res.status(201).json({ user: userOut(db.prepare('SELECT * FROM users WHERE id=?').get(id)) });
}));

app.post('/api/auth/login', h(async (req, res) => {
  const email = str(req.body.email).toLowerCase(), pw = String(req.body.password || '');
  if (auth.tooMany('login:' + req.ip + ':' + email)) throw new HttpError(429, '嘗試次數過多，請 15 分鐘後再試');
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  const ok = await auth.verifyPassword(pw, u?.pw_hash);
  if (!u || !ok) throw new HttpError(401, 'Email 或密碼錯誤');
  setCookie(res, 'user', auth.createSession('user', u.id));
  res.json({ user: userOut(u) });
}));

app.post('/api/auth/logout', (req, res) => {
  auth.destroySession(req.cookies[auth.COOKIE.user]);
  clearCookie(res, 'user');
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => res.json({ user: userOut(req.user), payment: PROVIDER }));

/* ---- 商品 ---- */
app.get('/api/items', (req, res) => {
  res.json({ items: db.prepare(`${ITEM_SQL} WHERE i.status='live' ORDER BY i.cat='venue', i.reviewed_at DESC`).all().map(toItem) });
});
app.get('/api/items/:id', (req, res) => {
  const it = getItem(int(req.params.id));
  if (!it || it.status !== 'live') return res.status(404).json({ error: '找不到這個項目' });
  res.json({ item: it, availability: availability(it) });
});

/* ---- 訂單與付款 ---- */
app.post('/api/orders', requireUser, h(async (req, res) => {
  const { itemId, date, slots, qty } = req.body || {};
  const o = tx(() => {
    const it = getItem(int(itemId));
    if (!it || it.status !== 'live') throw bad('找不到這個項目或已下架');
    const av = availability(it, 14);
    if (!av.dates.includes(date)) throw bad('這個日期無法預訂');
    let ss, q;
    if (it.cat === 'venue') {
      if (!Array.isArray(slots) || !slots.length) throw bad('請選擇租借時段');
      ss = it.times.filter((t) => slots.includes(t));
      if (ss.length !== new Set(slots).size) throw bad('時段資料有誤');
      if (ss.some((t) => !av.slots[date][t])) throw bad('部分時段剛被租走，請重新選擇');
      q = ss.length;
    } else {
      const t = Array.isArray(slots) ? slots[0] : null;
      if (!it.times.includes(t)) throw bad('請選擇場次');
      q = int(qty);
      if (!(q >= 1)) throw bad('人數有誤');
      if (q > av.slots[date][t]) throw bad(`這個場次只剩 ${av.slots[date][t]} 個名額`);
      ss = [t];
    }
    const um = unitPrice(it.promo, req.user.points), total = um * q;
    const tradeNo = newTradeNo();
    db.prepare(`INSERT INTO orders(trade_no, user_id, item_id, date, slots, qty, unit_original, unit_promo, unit_member, total, points, status, created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,'pending',?)`).run(tradeNo, req.user.id, it.id, date, JSON.stringify(ss), q, it.price, it.promo, um, total, pointsFor(total), Date.now());
    return { tradeNo, it, total, q };
  });
  const order = orderOut(db.prepare('SELECT * FROM orders WHERE trade_no=?').get(o.tradeNo));
  if (PROVIDER === 'ecpay') {
    const form = ecpay.buildCheckout({
      tradeNo: o.tradeNo, total: o.total, baseUrl: BASE,
      itemName: `${o.it.title} x ${o.q}`, tradeDesc: '小城探索 課程與場地預訂',
    });
    return res.status(201).json({ mode: 'ecpay', order, ...form });
  }
  res.status(201).json({ mode: 'mock', order });
}));

// 開發用：不經綠界直接標記付款成功（PAYMENT_PROVIDER=mock 時才開放）
app.post('/api/orders/:tradeNo/mock-pay', requireUser, (req, res) => {
  if (PROVIDER !== 'mock') return res.status(404).json({ error: 'Not found' });
  const o = db.prepare('SELECT * FROM orders WHERE trade_no=? AND user_id=?').get(req.params.tradeNo, req.user.id);
  if (!o) return res.status(404).json({ error: '找不到訂單' });
  res.json({ order: orderOut(markPaid(o.trade_no, { paymentType: 'Mock' })) });
});

app.get('/api/orders/:tradeNo', requireUser, (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE trade_no=? AND user_id=?').get(req.params.tradeNo, req.user.id);
  if (!o) return res.status(404).json({ error: '找不到訂單' });
  res.json({ order: orderOut(o) });
});

// 綠界：伺服器端付款結果通知（ReturnURL），必須回 1|OK
app.post('/ecpay/return', express.urlencoded({ extended: false }), (req, res) => {
  const b = req.body || {};
  if (!ecpay.verify(b)) { console.warn('[ecpay] CheckMacValue 驗證失敗', b.MerchantTradeNo); return res.status(400).send('0|CheckMacValue Error'); }
  if (b.MerchantID !== ecpay.config().merchantId) return res.status(400).send('0|MerchantID Error');
  const o = db.prepare('SELECT * FROM orders WHERE trade_no=?').get(b.MerchantTradeNo);
  if (!o) return res.status(404).send('0|Order Not Found');
  if (Number(b.TradeAmt) !== o.total) { console.error('[ecpay] 金額不符', b.MerchantTradeNo, b.TradeAmt, o.total); return res.status(400).send('0|Amount Error'); }
  // 綠界後台的「模擬付款」只在測試環境認列
  if (b.SimulatePaid === '1' && ecpay.config().env === 'production') return res.send('1|OK');
  if (b.RtnCode === '1') markPaid(o.trade_no, { providerTradeNo: b.TradeNo, paymentType: b.PaymentType });
  else if (o.status === 'pending') db.prepare(`UPDATE orders SET status='failed' WHERE id=?`).run(o.id);
  res.send('1|OK');
});

// 綠界：付款完成後瀏覽器導回（OrderResultURL）
app.post('/ecpay/result', express.urlencoded({ extended: false }), (req, res) => {
  const b = req.body || {};
  const tradeNo = String(b.MerchantTradeNo || '');
  if (ecpay.verify(b) && b.RtnCode === '1') {
    const o = db.prepare('SELECT total FROM orders WHERE trade_no=?').get(tradeNo);
    if (o && Number(b.TradeAmt) === o.total && !(b.SimulatePaid === '1' && ecpay.config().env === 'production')) {
      markPaid(tradeNo, { providerTradeNo: b.TradeNo, paymentType: b.PaymentType });
    }
  }
  res.redirect(303, `/?paid=${encodeURIComponent(tradeNo)}`);
});

/* ---- 會員：票券、探索值、上架 ---- */
app.get('/api/me/tickets', requireUser, (req, res) => {
  res.json({ tickets: db.prepare(`SELECT * FROM orders WHERE user_id=? AND status='paid' ORDER BY paid_at DESC`).all(req.user.id).map(orderOut) });
});
app.get('/api/me/points', requireUser, (req, res) => {
  res.json({ log: db.prepare('SELECT delta, note, created_at FROM points_log WHERE user_id=? ORDER BY created_at DESC, id DESC LIMIT 200').all(req.user.id) });
});
app.get('/api/me/listings', requireUser, (req, res) => {
  const items = db.prepare(`${ITEM_SQL} WHERE i.owner_id=? ORDER BY i.submitted_at DESC`).all(req.user.id).map(toItem);
  const roster = db.prepare(`SELECT o.trade_no, o.code, o.date, o.slots, o.qty, o.redeemed_at, u.name AS buyer
    FROM orders o JOIN users u ON u.id=o.user_id WHERE o.item_id=? AND o.status='paid' ORDER BY o.date, o.id`);
  res.json({ items: items.map((it) => ({ ...it, roster: roster.all(it.id).map((r) => ({ ...r, slots: JSON.parse(r.slots) })) })) });
});
app.post('/api/listings', requireUser, (req, res) => {
  const d = validateListing(req.body || {});
  const r = db.prepare(`INSERT INTO items(owner_id, cat, title, cover, loc, cap, price, promo, unit, days, times, equip, descr, status, submitted_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?)`).run(req.user.id, d.cat, d.title, d.cover, d.loc, d.cap, d.price, d.promo, d.unit,
    JSON.stringify(d.days), JSON.stringify(d.times), JSON.stringify(d.equip), d.desc, Date.now());
  res.status(201).json({ item: getItem(Number(r.lastInsertRowid)) });
});
app.put('/api/listings/:id', requireUser, (req, res) => {
  const cur = db.prepare('SELECT * FROM items WHERE id=? AND owner_id=?').get(int(req.params.id), req.user.id);
  if (!cur) return res.status(404).json({ error: '找不到這個上架項目' });
  if (cur.status === 'live') return res.status(409).json({ error: '已上架的項目無法直接修改' });
  const d = validateListing({ ...req.body, cat: cur.cat === 'venue' ? 'venue' : (req.body.cat === 'venue' ? cur.cat : req.body.cat) });
  db.prepare(`UPDATE items SET cat=?, title=?, cover=?, loc=?, cap=?, price=?, promo=?, unit=?, days=?, times=?, equip=?, descr=?,
    status='pending', reason=NULL, submitted_at=?, reviewed_at=NULL, reviewed_by=NULL WHERE id=?`).run(d.cat, d.title, d.cover, d.loc, d.cap, d.price, d.promo, d.unit,
    JSON.stringify(d.days), JSON.stringify(d.times), JSON.stringify(d.equip), d.desc, Date.now(), cur.id);
  res.json({ item: getItem(cur.id) });
});
// 開課者／場地主核銷報名者的票券
app.post('/api/orders/:tradeNo/redeem', requireUser, (req, res) => {
  const o = db.prepare(`SELECT o.id, o.redeemed_at FROM orders o JOIN items i ON i.id=o.item_id
    WHERE o.trade_no=? AND o.status='paid' AND i.owner_id=?`).get(req.params.tradeNo, req.user.id);
  if (!o) return res.status(404).json({ error: '找不到可核銷的票券' });
  if (!o.redeemed_at) db.prepare('UPDATE orders SET redeemed_at=? WHERE id=?').run(Date.now(), o.id);
  res.json({ ok: true });
});

/* ---- 管理後台 ---- */
app.post('/api/admin/login', h(async (req, res) => {
  const email = str(req.body.email).toLowerCase(), pw = String(req.body.password || '');
  if (auth.tooMany('admin:' + req.ip, 8)) throw new HttpError(429, '嘗試次數過多，請 15 分鐘後再試');
  const a = db.prepare('SELECT * FROM admins WHERE email=?').get(email);
  const ok = await auth.verifyPassword(pw, a?.pw_hash);
  if (!a || !ok) throw new HttpError(401, '帳號或密碼錯誤');
  setCookie(res, 'admin', auth.createSession('admin', a.id));
  res.json({ admin: { id: a.id, email: a.email, name: a.name } });
}));
app.post('/api/admin/logout', (req, res) => {
  auth.destroySession(req.cookies[auth.COOKIE.admin]);
  clearCookie(res, 'admin');
  res.json({ ok: true });
});
app.get('/api/admin/me', (req, res) => res.json({ admin: req.admin }));
app.get('/api/admin/items', requireAdmin, (req, res) => {
  const pending = req.query.status !== 'reviewed';
  const rows = db.prepare(pending
    ? `${ITEM_SQL} WHERE i.status='pending' ORDER BY i.submitted_at`
    : `${ITEM_SQL} WHERE i.reviewed_at IS NOT NULL ORDER BY i.reviewed_at DESC LIMIT 100`).all();
  const counts = db.prepare(`SELECT SUM(status='pending') AS pending, SUM(reviewed_at IS NOT NULL) AS reviewed FROM items`).get();
  res.json({ items: rows.map(toItem), counts: { pending: counts.pending || 0, reviewed: counts.reviewed || 0 } });
});
app.post('/api/admin/items/:id/approve', requireAdmin, (req, res) => {
  const r = db.prepare(`UPDATE items SET status='live', reason=NULL, reviewed_at=?, reviewed_by=? WHERE id=? AND status='pending'`).run(Date.now(), req.admin.id, int(req.params.id));
  if (!r.changes) return res.status(409).json({ error: '這個項目已經不在待審核狀態' });
  res.json({ item: getItem(int(req.params.id)) });
});
app.post('/api/admin/items/:id/reject', requireAdmin, (req, res) => {
  const reason = str(req.body.reason);
  if (!reason || reason.length > 300) throw bad('請填寫 1–300 字的退回原因');
  const r = db.prepare(`UPDATE items SET status='rejected', reason=?, reviewed_at=?, reviewed_by=? WHERE id=? AND status='pending'`).run(reason, Date.now(), req.admin.id, int(req.params.id));
  if (!r.changes) return res.status(409).json({ error: '這個項目已經不在待審核狀態' });
  res.json({ item: getItem(int(req.params.id)) });
});

/* ---- 靜態檔案 ---- */
app.get(ADMIN_PATH, (req, res) => res.sendFile(path.join(root, 'public', 'admin.html')));
app.get('/admin.html', (req, res) => res.status(404).end());
app.use('/shared', express.static(path.join(root, 'src', 'shared')));
app.get('/vendor/qrcode.js', (req, res) => res.sendFile(path.join(root, 'node_modules', 'qrcode-generator', 'qrcode.js')));
app.use(express.static(path.join(root, 'public'), { index: 'index.html' }));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err.type === 'entity.too.large') return res.status(413).json({ error: '上傳的資料太大' });
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...err.extra });
  console.error(err);
  res.status(500).json({ error: '伺服器發生錯誤，請稍後再試' });
});

/* ---- 啟動 ---- */
async function ensureAdminFromEnv() {
  const email = str(process.env.ADMIN_EMAIL).toLowerCase(), pw = process.env.ADMIN_PASSWORD || '';
  if (!email || !pw) return;
  if (db.prepare('SELECT 1 FROM admins WHERE email=?').get(email)) return;
  if (pw.length < 10) { console.warn('[admin] ADMIN_PASSWORD 至少需要 10 個字元，未建立管理員'); return; }
  db.prepare('INSERT INTO admins(email, name, pw_hash, created_at) VALUES(?,?,?,?)').run(email, process.env.ADMIN_NAME || '退休城邦審核員', await auth.hashPassword(pw), Date.now());
  console.log(`[admin] 已建立管理員 ${email}`);
}

export async function start(port = PORT) {
  await seedIfEmpty(auth.hashPassword);
  await ensureAdminFromEnv();
  auth.purgeSessions();
  setInterval(auth.purgeSessions, 3600000).unref();
  return new Promise((resolve) => {
    const server = app.listen(port, () => {
      console.log(`小城探索 已啟動：${BASE}`);
      console.log(`管理後台：${BASE}${ADMIN_PATH}`);
      console.log(`資料庫：${DB_PATH}`);
      console.log(`金流：${PROVIDER === 'ecpay' ? `綠界 ECPay（${ecpay.config().env}）` : '模擬付款（開發模式）'}`);
      resolve(server);
    });
  });
}
export { app };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) start();
