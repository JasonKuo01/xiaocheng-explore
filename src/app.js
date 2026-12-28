// Express 應用程式：本機由 src/server.js 啟動，Vercel 由 api/index.js 載入
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql, migrate, seedIfEmpty } from './db.js';
import * as auth from './auth.js';
import * as ecpay from './ecpay.js';
import { unitPrice, pointsFor, nextDates, COVER_KEYS, EQUIP } from './shared/rules.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3000;
export const BASE = (process.env.PUBLIC_BASE_URL
  || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : `http://localhost:${PORT}`)).replace(/\/$/, '');
const HTTPS = BASE.startsWith('https://');
const PROVIDER = process.env.PAYMENT_PROVIDER || 'mock'; // mock | ecpay
// 正式環境（APP_ENV=production）禁止模擬付款，避免被免費下單
const MOCK_BLOCKED = PROVIDER === 'mock' && process.env.APP_ENV === 'production' && process.env.ALLOW_MOCK_PAYMENT !== '1';
export const ADMIN_PATH = process.env.ADMIN_PATH || '/admin';
const HOLD_MS = 20 * 60000; // 未付款訂單保留名額 20 分鐘
const ADMIN_HTML = fs.readFileSync(new URL('./views/admin.html', import.meta.url), 'utf8');

/* ---------------- helpers ---------------- */
class HttpError extends Error { constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra; } }
const bad = (m, extra) => new HttpError(400, m, extra);
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const todayTW = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const int = (v) => (Number.isInteger(Number(v)) && String(v ?? '').trim() !== '' ? Number(v) : NaN);
const rand = (n, abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789') => Array.from(crypto.randomBytes(n), (b) => abc[b % abc.length]).join('');

function newTradeNo() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', year: '2-digit', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `XC${p.year}${p.month}${p.day}${p.hour === '24' ? '00' : p.hour}${p.minute}${p.second}${rand(4)}`; // 18 碼，綠界上限 20
}

const ITEM_COLS = sql`i.*, u.name AS owner_name`;
function toItem(r) {
  if (!r) return null;
  return {
    id: r.id, cat: r.cat, title: r.title, cover: r.cover, loc: r.loc, cap: r.cap, price: r.price, promo: r.promo,
    unit: r.unit, days: r.days, times: r.times, equip: r.equip || [], desc: r.descr, status: r.status, reason: r.reason,
    owner_name: r.owner_name, submitted_at: r.submitted_at, reviewed_at: r.reviewed_at,
  };
}
async function getItem(id, db = sql) {
  if (!Number.isInteger(id)) return null;
  const [r] = await db`SELECT ${ITEM_COLS} FROM items i JOIN users u ON u.id = i.owner_id WHERE i.id = ${id}`;
  return toItem(r);
}

async function availability(it, n = 10, db = sql) {
  const dates = nextDates(it.days, todayTW(), n);
  const os = dates.length ? await db`SELECT date, slots, qty FROM orders
    WHERE item_id = ${it.id} AND date IN ${db(dates)} AND (status = 'paid' OR (status = 'pending' AND created_at > ${Date.now() - HOLD_MS}))` : [];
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

async function orderOut(o, db = sql) {
  if (!o) return null;
  const [it] = await db`SELECT id, title, cat, cover, loc, unit FROM items WHERE id = ${o.item_id}`;
  return {
    trade_no: o.trade_no, code: o.code, status: o.status, date: o.date, slots: o.slots, qty: o.qty,
    unit_original: o.unit_original, unit_promo: o.unit_promo, unit_member: o.unit_member, total: o.total, points: o.points,
    points_before: o.points_before, points_after: o.points_after, created_at: o.created_at, paid_at: o.paid_at, redeemed_at: o.redeemed_at,
    item: it,
  };
}
const userOut = (u) => u && { id: u.id, name: u.name, email: u.email, points: u.points };

/** 付款成功：產生核銷碼、加探索值（重複通知不會重複加點） */
async function markPaid(tradeNo, info = {}) {
  return sql.begin(async (tx) => {
    const [o] = await tx`SELECT * FROM orders WHERE trade_no = ${tradeNo} FOR UPDATE`;
    if (!o || o.status === 'paid') return o;
    if (o.created_at < Date.now() - HOLD_MS) console.warn(`[order] ${tradeNo} 超過保留時間才付款，請確認名額`);
    const [u] = await tx`SELECT points FROM users WHERE id = ${o.user_id} FOR UPDATE`;
    const after = u.points + o.points;
    let code;
    for (;;) { code = 'XC-' + rand(6); const [x] = await tx`SELECT 1 FROM orders WHERE code = ${code}`; if (!x) break; }
    const [paid] = await tx`UPDATE orders SET status = 'paid', paid_at = ${Date.now()}, code = ${code}, points_before = ${u.points}, points_after = ${after},
      provider_trade_no = ${info.providerTradeNo || null}, payment_type = ${info.paymentType || null} WHERE id = ${o.id} RETURNING *`;
    await tx`UPDATE users SET points = ${after} WHERE id = ${o.user_id}`;
    const [it] = await tx`SELECT title, cat, unit FROM items WHERE id = ${o.item_id}`;
    const what = it.cat === 'venue' ? `租借 ${o.qty} ${it.unit === 'hour' ? '小時' : '時段'}` : `×${o.qty}`;
    await tx`INSERT INTO points_log(user_id, delta, note, order_id, created_at)
      VALUES(${o.user_id}, ${o.points}, ${`${it.title.split('｜')[0]} ${what}・消費 NT$${o.total.toLocaleString('en-US')}`}, ${o.id}, ${Date.now()})`;
    return paid;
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

/* ---------------- 啟動時初始化（每個執行個體只跑一次） ---------------- */
async function ensureAdminFromEnv() {
  const email = str(process.env.ADMIN_EMAIL).toLowerCase(), pw = process.env.ADMIN_PASSWORD || '';
  if (!email || !pw) return;
  const [x] = await sql`SELECT 1 FROM admins WHERE email = ${email}`;
  if (x) return;
  if (pw.length < 10) { console.warn('[admin] ADMIN_PASSWORD 至少需要 10 個字元，未建立管理員'); return; }
  await sql`INSERT INTO admins(email, name, pw_hash, created_at)
    VALUES(${email}, ${process.env.ADMIN_NAME || '退休城邦審核員'}, ${await auth.hashPassword(pw)}, ${Date.now()}) ON CONFLICT (email) DO NOTHING`;
  console.log(`[admin] 已建立管理員 ${email}`);
}
let ready = null;
export function init() {
  ready ??= (async () => {
    await migrate();
    await seedIfEmpty(auth.hashPassword);
    await ensureAdminFromEnv();
    await auth.purgeExpired();
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

/* ---------------- app ---------------- */
export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', process.env.VERCEL || process.env.TRUST_PROXY === '1' ? 1 : false);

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
  if (HTTPS) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
});

// 靜態檔案（在 Vercel 上由 CDN 直接提供，不會進到這裡）
app.use('/shared', express.static(path.join(root, 'src', 'shared')));
app.get('/vendor/qrcode.js', (req, res) => res.sendFile(path.join(root, 'node_modules', 'qrcode-generator', 'qrcode.js')));
app.use(express.static(path.join(root, 'public'), { index: 'index.html' }));

app.get(ADMIN_PATH, (req, res) => res.type('html').send(ADMIN_HTML));

app.use(h(async (req, res, next) => { await init(); next(); }));
app.use('/api', express.json({ limit: '2mb' }));
// CSRF 防護：所有修改資料的 API 都必須帶自訂標頭（跨站表單無法送出）
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.get('X-Requested-With') !== 'xc') return res.status(403).json({ error: '請求被拒絕' });
  next();
});

function setCookie(res, kind, token) {
  res.cookie(auth.COOKIE[kind], token, { httpOnly: true, sameSite: 'lax', secure: HTTPS, path: '/', maxAge: auth.TTL[kind] });
}
const clearCookie = (res, kind) => res.clearCookie(auth.COOKIE[kind], { path: '/' });

app.use(h(async (req, res, next) => {
  const c = auth.parseCookies(req);
  req.cookies = c;
  req.user = null; req.admin = null;
  if (req.path.startsWith('/api/')) {
    const [uid, aid] = await Promise.all([auth.findSession('user', c[auth.COOKIE.user]), auth.findSession('admin', c[auth.COOKIE.admin])]);
    if (uid) [req.user] = await sql`SELECT * FROM users WHERE id = ${uid}`;
    if (aid) [req.admin] = await sql`SELECT id, email, name FROM admins WHERE id = ${aid}`;
  }
  next();
}));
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
  if (await auth.tooMany('reg:' + req.ip, 20, 3600000)) throw new HttpError(429, '註冊次數過多，請稍後再試');
  const hash = await auth.hashPassword(pw);
  const [u] = await sql`INSERT INTO users(email, name, pw_hash, points, created_at) VALUES(${email}, ${name}, ${hash}, 0, ${Date.now()})
    ON CONFLICT (email) DO NOTHING RETURNING *`;
  if (!u) throw new HttpError(409, '這個 Email 已經註冊過了，請直接登入', { fields: { email: '已註冊' } });
  setCookie(res, 'user', await auth.createSession('user', u.id));
  res.status(201).json({ user: userOut(u) });
}));

app.post('/api/auth/login', h(async (req, res) => {
  const email = str(req.body.email).toLowerCase(), pw = String(req.body.password || '');
  if (await auth.tooMany('login:' + req.ip + ':' + email)) throw new HttpError(429, '嘗試次數過多，請 15 分鐘後再試');
  const [u] = await sql`SELECT * FROM users WHERE email = ${email}`;
  const ok = await auth.verifyPassword(pw, u?.pw_hash);
  if (!u || !ok) throw new HttpError(401, 'Email 或密碼錯誤');
  setCookie(res, 'user', await auth.createSession('user', u.id));
  res.json({ user: userOut(u) });
}));

app.post('/api/auth/logout', h(async (req, res) => {
  await auth.destroySession(req.cookies[auth.COOKIE.user]);
  clearCookie(res, 'user');
  res.json({ ok: true });
}));

app.get('/api/me', (req, res) => res.json({ user: userOut(req.user), payment: PROVIDER }));

/* ---- 商品 ---- */
app.get('/api/items', h(async (req, res) => {
  const rows = await sql`SELECT ${ITEM_COLS} FROM items i JOIN users u ON u.id = i.owner_id
    WHERE i.status = 'live' ORDER BY (i.cat = 'venue'), i.reviewed_at DESC NULLS LAST, i.id`;
  res.json({ items: rows.map(toItem) });
}));
app.get('/api/items/:id', h(async (req, res) => {
  const it = await getItem(int(req.params.id));
  if (!it || it.status !== 'live') return res.status(404).json({ error: '找不到這個項目' });
  res.json({ item: it, availability: await availability(it) });
}));

/* ---- 訂單與付款 ---- */
app.post('/api/orders', requireUser, h(async (req, res) => {
  if (MOCK_BLOCKED) throw new HttpError(503, '目前尚未開放付款（正式環境需設定 PAYMENT_PROVIDER=ecpay）');
  const { itemId, date, slots, qty } = req.body || {};
  const o = await sql.begin(async (tx) => {
    // 鎖住這個商品，避免兩人同時搶到最後一個名額
    const [lock] = await tx`SELECT id FROM items WHERE id = ${int(itemId) || 0} AND status = 'live' FOR UPDATE`;
    if (!lock) throw bad('找不到這個項目或已下架');
    const it = await getItem(lock.id, tx);
    const av = await availability(it, 14, tx);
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
    const [u] = await tx`SELECT points FROM users WHERE id = ${req.user.id}`;
    const um = unitPrice(it.promo, u.points), total = um * q;
    const [row] = await tx`INSERT INTO orders(trade_no, user_id, item_id, date, slots, qty, unit_original, unit_promo, unit_member, total, points, status, created_at)
      VALUES(${newTradeNo()}, ${req.user.id}, ${it.id}, ${date}, ${tx.json(ss)}, ${q}, ${it.price}, ${it.promo}, ${um}, ${total}, ${pointsFor(total)}, 'pending', ${Date.now()})
      RETURNING *`;
    return { row, it };
  });
  const order = await orderOut(o.row);
  if (PROVIDER === 'ecpay') {
    const form = ecpay.buildCheckout({
      tradeNo: o.row.trade_no, total: o.row.total, baseUrl: BASE,
      itemName: `${o.it.title} x ${o.row.qty}`, tradeDesc: '小城探索 課程與場地預訂',
    });
    return res.status(201).json({ mode: 'ecpay', order, ...form });
  }
  res.status(201).json({ mode: 'mock', order });
}));

// 開發／預覽用：不經綠界直接標記付款成功（PAYMENT_PROVIDER=mock 時才開放）
app.post('/api/orders/:tradeNo/mock-pay', requireUser, h(async (req, res) => {
  if (PROVIDER !== 'mock' || MOCK_BLOCKED) return res.status(404).json({ error: 'Not found' });
  const [o] = await sql`SELECT trade_no FROM orders WHERE trade_no = ${req.params.tradeNo} AND user_id = ${req.user.id}`;
  if (!o) return res.status(404).json({ error: '找不到訂單' });
  res.json({ order: await orderOut(await markPaid(o.trade_no, { paymentType: 'Mock' })) });
}));

app.get('/api/orders/:tradeNo', requireUser, h(async (req, res) => {
  const [o] = await sql`SELECT * FROM orders WHERE trade_no = ${req.params.tradeNo} AND user_id = ${req.user.id}`;
  if (!o) return res.status(404).json({ error: '找不到訂單' });
  res.json({ order: await orderOut(o) });
}));

// 綠界：伺服器端付款結果通知（ReturnURL），必須回 1|OK
app.post('/ecpay/return', express.urlencoded({ extended: false }), h(async (req, res) => {
  const b = req.body || {};
  if (!ecpay.verify(b)) { console.warn('[ecpay] CheckMacValue 驗證失敗', b.MerchantTradeNo); return res.status(400).send('0|CheckMacValue Error'); }
  if (b.MerchantID !== ecpay.config().merchantId) return res.status(400).send('0|MerchantID Error');
  const [o] = await sql`SELECT * FROM orders WHERE trade_no = ${String(b.MerchantTradeNo)}`;
  if (!o) return res.status(404).send('0|Order Not Found');
  if (Number(b.TradeAmt) !== o.total) { console.error('[ecpay] 金額不符', b.MerchantTradeNo, b.TradeAmt, o.total); return res.status(400).send('0|Amount Error'); }
  // 綠界後台的「模擬付款」只在測試環境認列
  if (b.SimulatePaid === '1' && ecpay.config().env === 'production') return res.send('1|OK');
  if (b.RtnCode === '1') await markPaid(o.trade_no, { providerTradeNo: b.TradeNo, paymentType: b.PaymentType });
  else if (o.status === 'pending') await sql`UPDATE orders SET status = 'failed' WHERE id = ${o.id} AND status = 'pending'`;
  res.send('1|OK');
}));

// 綠界：付款完成後瀏覽器導回（OrderResultURL）
app.post('/ecpay/result', express.urlencoded({ extended: false }), h(async (req, res) => {
  const b = req.body || {};
  const tradeNo = String(b.MerchantTradeNo || '');
  if (ecpay.verify(b) && b.RtnCode === '1' && !(b.SimulatePaid === '1' && ecpay.config().env === 'production')) {
    const [o] = await sql`SELECT total FROM orders WHERE trade_no = ${tradeNo}`;
    if (o && Number(b.TradeAmt) === o.total) await markPaid(tradeNo, { providerTradeNo: b.TradeNo, paymentType: b.PaymentType });
  }
  res.redirect(303, `/?paid=${encodeURIComponent(tradeNo)}`);
}));

/* ---- 會員：票券、探索值、上架 ---- */
app.get('/api/me/tickets', requireUser, h(async (req, res) => {
  const rows = await sql`SELECT * FROM orders WHERE user_id = ${req.user.id} AND status = 'paid' ORDER BY paid_at DESC`;
  res.json({ tickets: await Promise.all(rows.map((o) => orderOut(o))) });
}));
app.get('/api/me/points', requireUser, h(async (req, res) => {
  res.json({ log: await sql`SELECT delta, note, created_at FROM points_log WHERE user_id = ${req.user.id} ORDER BY created_at DESC, id DESC LIMIT 200` });
}));
app.get('/api/me/listings', requireUser, h(async (req, res) => {
  const items = (await sql`SELECT ${ITEM_COLS} FROM items i JOIN users u ON u.id = i.owner_id
    WHERE i.owner_id = ${req.user.id} ORDER BY i.submitted_at DESC`).map(toItem);
  const ids = items.map((i) => i.id);
  const roster = ids.length ? await sql`SELECT o.item_id, o.trade_no, o.code, o.date, o.slots, o.qty, o.redeemed_at, u.name AS buyer
    FROM orders o JOIN users u ON u.id = o.user_id WHERE o.item_id IN ${sql(ids)} AND o.status = 'paid' ORDER BY o.date, o.id` : [];
  res.json({ items: items.map((it) => ({ ...it, roster: roster.filter((r) => r.item_id === it.id).map(({ item_id, ...r }) => r) })) }); // eslint-disable-line camelcase, no-unused-vars
}));
app.post('/api/listings', requireUser, h(async (req, res) => {
  const d = validateListing(req.body || {});
  const [r] = await sql`INSERT INTO items(owner_id, cat, title, cover, loc, cap, price, promo, unit, days, times, equip, descr, status, submitted_at)
    VALUES(${req.user.id}, ${d.cat}, ${d.title}, ${d.cover}, ${d.loc}, ${d.cap}, ${d.price}, ${d.promo}, ${d.unit},
      ${sql.json(d.days)}, ${sql.json(d.times)}, ${sql.json(d.equip)}, ${d.desc}, 'pending', ${Date.now()}) RETURNING id`;
  res.status(201).json({ item: await getItem(r.id) });
}));
app.put('/api/listings/:id', requireUser, h(async (req, res) => {
  const [cur] = await sql`SELECT * FROM items WHERE id = ${int(req.params.id) || 0} AND owner_id = ${req.user.id}`;
  if (!cur) return res.status(404).json({ error: '找不到這個上架項目' });
  if (cur.status === 'live') return res.status(409).json({ error: '已上架的項目無法直接修改' });
  // 場地維持場地；課程／活動可以互換，但不能改成場地
  const cat = cur.cat === 'venue' ? 'venue' : (req.body.cat === 'venue' ? cur.cat : req.body.cat);
  const d = validateListing({ ...req.body, cat });
  await sql`UPDATE items SET cat = ${d.cat}, title = ${d.title}, cover = ${d.cover}, loc = ${d.loc}, cap = ${d.cap}, price = ${d.price}, promo = ${d.promo},
    unit = ${d.unit}, days = ${sql.json(d.days)}, times = ${sql.json(d.times)}, equip = ${sql.json(d.equip)}, descr = ${d.desc},
    status = 'pending', reason = NULL, submitted_at = ${Date.now()}, reviewed_at = NULL, reviewed_by = NULL WHERE id = ${cur.id}`;
  res.json({ item: await getItem(cur.id) });
}));
// 開課者／場地主核銷報名者的票券
app.post('/api/orders/:tradeNo/redeem', requireUser, h(async (req, res) => {
  const [o] = await sql`SELECT o.id FROM orders o JOIN items i ON i.id = o.item_id
    WHERE o.trade_no = ${req.params.tradeNo} AND o.status = 'paid' AND i.owner_id = ${req.user.id}`;
  if (!o) return res.status(404).json({ error: '找不到可核銷的票券' });
  await sql`UPDATE orders SET redeemed_at = ${Date.now()} WHERE id = ${o.id} AND redeemed_at IS NULL`;
  res.json({ ok: true });
}));

/* ---- 管理後台 ---- */
app.post('/api/admin/login', h(async (req, res) => {
  const email = str(req.body.email).toLowerCase(), pw = String(req.body.password || '');
  if (await auth.tooMany('admin:' + req.ip, 8)) throw new HttpError(429, '嘗試次數過多，請 15 分鐘後再試');
  const [a] = await sql`SELECT * FROM admins WHERE email = ${email}`;
  const ok = await auth.verifyPassword(pw, a?.pw_hash);
  if (!a || !ok) throw new HttpError(401, '帳號或密碼錯誤');
  setCookie(res, 'admin', await auth.createSession('admin', a.id));
  res.json({ admin: { id: a.id, email: a.email, name: a.name } });
}));
app.post('/api/admin/logout', h(async (req, res) => {
  await auth.destroySession(req.cookies[auth.COOKIE.admin]);
  clearCookie(res, 'admin');
  res.json({ ok: true });
}));
app.get('/api/admin/me', (req, res) => res.json({ admin: req.admin }));
app.get('/api/admin/items', requireAdmin, h(async (req, res) => {
  const rows = req.query.status === 'reviewed'
    ? await sql`SELECT ${ITEM_COLS} FROM items i JOIN users u ON u.id = i.owner_id WHERE i.reviewed_at IS NOT NULL ORDER BY i.reviewed_at DESC LIMIT 100`
    : await sql`SELECT ${ITEM_COLS} FROM items i JOIN users u ON u.id = i.owner_id WHERE i.status = 'pending' ORDER BY i.submitted_at`;
  const [c] = await sql`SELECT COUNT(*) FILTER (WHERE status = 'pending')::int AS pending, COUNT(*) FILTER (WHERE reviewed_at IS NOT NULL)::int AS reviewed FROM items`;
  res.json({ items: rows.map(toItem), counts: c });
}));
app.post('/api/admin/items/:id/approve', requireAdmin, h(async (req, res) => {
  const id = int(req.params.id) || 0;
  const r = await sql`UPDATE items SET status = 'live', reason = NULL, reviewed_at = ${Date.now()}, reviewed_by = ${req.admin.id} WHERE id = ${id} AND status = 'pending'`;
  if (!r.count) return res.status(409).json({ error: '這個項目已經不在待審核狀態' });
  res.json({ item: await getItem(id) });
}));
app.post('/api/admin/items/:id/reject', requireAdmin, h(async (req, res) => {
  const id = int(req.params.id) || 0, reason = str(req.body.reason);
  if (!reason || reason.length > 300) throw bad('請填寫 1–300 字的退回原因');
  const r = await sql`UPDATE items SET status = 'rejected', reason = ${reason}, reviewed_at = ${Date.now()}, reviewed_by = ${req.admin.id} WHERE id = ${id} AND status = 'pending'`;
  if (!r.count) return res.status(409).json({ error: '這個項目已經不在待審核狀態' });
  res.json({ item: await getItem(id) });
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err.type === 'entity.too.large') return res.status(413).json({ error: '上傳的資料太大' });
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...err.extra });
  console.error(err);
  res.status(500).json({ error: '伺服器發生錯誤，請稍後再試' });
});

export const paymentLabel = () => (PROVIDER === 'ecpay' ? `綠界 ECPay（${ecpay.config().env}）` : '模擬付款（開發模式）');
