// 伺服器與瀏覽器共用的規則：等級、折扣、日期。改這裡兩邊會同步。
export const TIERS = [
  { n: '冒險者', min: 0, d: 0.95, dz: '95 折', lv: 'Lv.1–10', r: '0–999 點' },
  { n: '探索者', min: 1000, d: 0.9, dz: '9 折', lv: 'Lv.11–20', r: '1,000–2,999 點' },
  { n: '探險家', min: 3000, d: 0.85, dz: '85 折', lv: 'Lv.21–30', r: '3,000 點以上' },
];
export const CAT = { course: '實體課程', event: '主題活動', venue: '空間場地' };
export const WD = ['日', '一', '二', '三', '四', '五', '六'];
export const COVER_KEYS = ['pottery', 'coffee', 'night', 'plant', 'window', 'kitchen', 'roof', 'dye'];
export const EQUIP = ['投影機', '白板', '吧台', '音響', '麥克風', 'Wi-Fi', '冷氣', '烤箱', '冰箱', '折疊桌椅', '戶外燈串', '鋼琴'];

// 每級門檻：冒險者每 100 點、探索者每 200 點、探險家每 400 點（Lv.30 = 6,600 點）
export const lvStart = (l) => (l <= 10 ? (l - 1) * 100 : l <= 20 ? 1000 + (l - 11) * 200 : 3000 + (l - 21) * 400);

export function lvInfo(p) {
  const lv = p < 1000 ? 1 + Math.floor(p / 100) : p < 3000 ? 11 + Math.floor((p - 1000) / 200) : Math.min(30, 21 + Math.floor((p - 3000) / 400));
  const t = lv <= 10 ? 0 : lv <= 20 ? 1 : 2;
  const s = lvStart(lv);
  const nx = lv < 30 ? lvStart(lv + 1) : null;
  return {
    lv, t, tier: TIERS[t],
    toNext: nx == null ? 0 : nx - p,
    pct: nx == null ? 100 : Math.round(((p - s) / (nx - s)) * 100),
    toTier: t < 2 ? TIERS[t + 1].min - p : 0,
    nextTier: TIERS[t + 1] || null,
  };
}

/** 會員實付單價 = 平台優惠價 × 等級折扣（四捨五入到元） */
export const unitPrice = (promo, points) => Math.round(promo * lvInfo(points).tier.d);
/** 消費 NT$10 = 1 點 */
export const pointsFor = (total) => Math.floor(total / 10);

// 'YYYY-MM-DD' 純日期運算（以 UTC 計算避免時區偏移）
export function addDaysStr(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
export function weekday(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
/** 從明天起，找出符合每週開放日的前 n 個日期 */
export function nextDates(days, today, n = 14) {
  const out = [];
  for (let i = 1; out.length < n && i <= 60; i++) {
    const s = addDaysStr(today, i);
    if (days.includes(weekday(s))) out.push(s);
  }
  return out;
}
