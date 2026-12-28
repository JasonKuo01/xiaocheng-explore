// 資料庫：SQLite 單一檔案（預設 data/xiaocheng.db，可用 DB_PATH 指定）。
// 使用 Node.js 內建的 node:sqlite，不需要另外安裝資料庫伺服器。
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DB_PATH = path.resolve(root, process.env.DB_PATH || 'data/xiaocheng.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  pw_hash TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  pw_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('user','admin')),
  subject_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  cat TEXT NOT NULL CHECK (cat IN ('course','event','venue')),
  title TEXT NOT NULL,
  cover TEXT NOT NULL,
  loc TEXT NOT NULL,
  cap INTEGER NOT NULL,
  price INTEGER NOT NULL,
  promo INTEGER NOT NULL,
  unit TEXT,                       -- 場地：hour / slot
  days TEXT NOT NULL,              -- JSON：每週開放日 [0-6]
  times TEXT NOT NULL,             -- JSON：時段
  equip TEXT NOT NULL DEFAULT '[]',
  descr TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('pending','live','rejected')),
  reason TEXT,
  submitted_at INTEGER NOT NULL,
  reviewed_at INTEGER,
  reviewed_by INTEGER REFERENCES admins(id)
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY,
  trade_no TEXT NOT NULL UNIQUE,   -- 送給綠界的 MerchantTradeNo
  user_id INTEGER NOT NULL REFERENCES users(id),
  item_id INTEGER NOT NULL REFERENCES items(id),
  date TEXT NOT NULL,
  slots TEXT NOT NULL,             -- JSON
  qty INTEGER NOT NULL,
  unit_original INTEGER NOT NULL,
  unit_promo INTEGER NOT NULL,
  unit_member INTEGER NOT NULL,
  total INTEGER NOT NULL,
  points INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','paid','failed')),
  code TEXT UNIQUE,                -- 核銷碼（付款後產生）
  points_before INTEGER,
  points_after INTEGER,
  provider_trade_no TEXT,          -- 綠界 TradeNo
  payment_type TEXT,
  created_at INTEGER NOT NULL,
  paid_at INTEGER,
  redeemed_at INTEGER
);
CREATE INDEX IF NOT EXISTS orders_item ON orders(item_id, date);
CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id, status);
CREATE TABLE IF NOT EXISTS points_log (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  delta INTEGER NOT NULL,
  note TEXT NOT NULL,
  order_id INTEGER REFERENCES orders(id),
  created_at INTEGER NOT NULL
);
`);

/** 交易：全部成功才寫入 */
export function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/**
 * 第一次啟動時放入示範資料（SEED_DEMO=0 可關閉）。
 * 示範會員：demo@xiaocheng.test / demo1234（正式上線前請關閉或刪除）
 */
export async function seedIfEmpty(hashPassword) {
  if (process.env.SEED_DEMO === '0') return;
  if (db.prepare('SELECT COUNT(*) AS n FROM items').get().n > 0) return;
  const now = Date.now();
  const day = 86400000;
  const demoHash = await hashPassword('demo1234');
  tx(() => {
    const addUser = db.prepare('INSERT INTO users(email,name,pw_hash,points,created_at) VALUES(?,?,?,?,?)');
    const u = {};
    // 開課／出租的示範會員（pw_hash 為 '!'，無法登入）
    for (const [k, email, name] of [
      ['tao', 'tao@xiaocheng.test', '陶子老師'], ['cafe', 'cafe@xiaocheng.test', '老街咖啡'],
      ['miko', 'miko@xiaocheng.test', '米可'], ['lin', 'lin@xiaocheng.test', '林小晴'], ['chen', 'chen@xiaocheng.test', '陳大文'],
    ]) u[k] = Number(addUser.run(email, name, '!', 0, now - 60 * day).lastInsertRowid);
    u.demo = Number(addUser.run('demo@xiaocheng.test', '阿禾', demoHash, 920, now - 40 * day).lastInsertRowid);
    db.prepare('INSERT INTO points_log(user_id,delta,note,created_at) VALUES(?,?,?,?)').run(u.demo, 920, '示範帳號初始探索值', now - 40 * day);

    const addItem = db.prepare(`INSERT INTO items(owner_id,cat,title,cover,loc,cap,price,promo,unit,days,times,equip,descr,status,submitted_at,reviewed_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const J = JSON.stringify;
    const items = [
      [u.tao, 'course', '手捏陶杯入門｜做一只自己的早餐杯', 'svg:pottery', '河岸老街 12 號・土窯工作室', 8, 1200, 980, null, [6, 0], ['10:00–12:30', '14:00–16:30'], [], '從揉土、捏塑到修坯，老師一步步帶你完成一只專屬早餐杯。課後由工作室代為上釉燒製，約三週後通知取件。適合完全沒有經驗的新手。', 'live'],
      [u.cafe, 'course', '手沖咖啡風味課：從豆子認識產地', 'svg:coffee', '老街咖啡・二樓吧台', 6, 900, 750, null, [3, 5, 6], ['19:00–21:00'], [], '杯測三款不同產區的咖啡豆，學會調整研磨度、水溫與注水節奏。附一包 100g 自選咖啡豆帶回家。', 'live'],
      [u.miko, 'event', '老街夜拍散步：用手機拍出小城的光', 'svg:night', '集合點：舊火車站前廣場', 15, 600, 480, null, [5, 6], ['18:30–21:00'], [], '跟著攝影師走進巷弄，練習夜景構圖與光影捕捉。全程約 2.5 公里，結束後在茶屋分享作品。', 'live'],
      [u.demo, 'event', '週末植栽換盆小聚', 'svg:plant', '溪畔社區花園', 12, 500, 420, null, [0], ['09:30–11:30'], [], '帶著家裡長太大的植物一起來換盆！現場提供培養土、陶盆與小點心，認識同樣愛種花草的鄰居。', 'live'],
      [u.lin, 'venue', '河岸木窗教室', 'svg:window', '河岸老街 8 號 2F', 20, 380, 320, 'hour', [0, 1, 2, 3, 4, 5, 6], ['09:00', '10:00', '11:00', '13:00', '14:00', '15:00', '16:00', '19:00', '20:00'], ['投影機', '白板', '冷氣', 'Wi-Fi'], '整面木窗採光，適合講座、讀書會與小型工作坊。附 20 張可移動桌椅。', 'live'],
      [u.cafe, 'venue', '巷弄吧台廚房', 'svg:kitchen', '青石巷 3 號 1F', 12, 2400, 1980, 'slot', [0, 2, 3, 4, 5, 6], ['10:00–13:00', '14:00–17:00', '18:00–21:00'], ['吧台', '烤箱', '冰箱', 'Wi-Fi'], '開放式中島吧台與專業烤箱，適合料理課、品酒會、私廚聚餐。提供基本餐具與調味料。', 'live'],
      [u.chen, 'venue', '屋頂綠光露台', 'svg:roof', '中央市場頂樓', 30, 3200, 2700, 'slot', [0, 5, 6], ['15:00–18:00', '18:30–21:30'], ['音響', '戶外燈串', '折疊桌椅', '麥克風'], '俯瞰整座小城的屋頂露台，夕陽時段最受歡迎。適合市集、小型音樂會與生日派對。', 'live'],
      [u.demo, 'course', '植物染手帕工作坊', 'svg:dye', '溪畔社區花園・溫室', 10, 850, 720, null, [6], ['14:00–16:30'], [], '用洋蔥皮與薑黃煮出自然色彩，完成兩條綁染手帕。', 'pending'],
    ];
    for (const r of items) {
      addItem.run(r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8], J(r[9]), J(r[10]), J(r[11]), r[12], r[13], now - 2 * day, r[13] === 'live' ? now - day : null);
    }
  });
}
