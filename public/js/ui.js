// 前台與後台共用的畫面工具
export const $ = (s) => document.querySelector(s);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const money = (n) => 'NT$' + Math.round(n).toLocaleString('zh-TW');
export const num = (n) => Math.round(n).toLocaleString('zh-TW');
const WD = ['日', '一', '二', '三', '四', '五', '六'];
export const dlabel = (s) => { const [y, m, d] = s.split('-').map(Number); const t = new Date(y, m - 1, d); return `${m}/${d}（${WD[t.getDay()]}）`; };
export const fmtTime = (ms) => (ms ? new Date(ms).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

/** 呼叫後端 API；失敗時丟出帶 message 與 fields 的錯誤 */
export async function api(path, { method = 'GET', body } = {}) {
  let r;
  try {
    r = await fetch('/api' + path, {
      method, credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'xc' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw Object.assign(new Error('網路連線失敗，請確認網路後再試'), { status: 0 });
  }
  let j = null;
  try { j = await r.json(); } catch { /* 非 JSON */ }
  if (!r.ok) throw Object.assign(new Error(j?.error || `發生錯誤（${r.status}）`), { status: r.status, fields: j?.fields || {} });
  return j;
}

export const IC = {
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  ppl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 4.8a3.5 3.5 0 0 1 0 6.4M18.5 14.8c1.6.8 2.6 2.5 3 5.2"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.4 4-6.5 8-6.5s7 2.1 8 6.5"/></svg>',
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  door: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 21h16M6 21V4h12v17"/><circle cx="14.5" cy="12.5" r="1" fill="currentColor"/></svg>',
  ticket: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4z"/><path d="M14 6v12" stroke-dasharray="2 2"/></svg>',
  city: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21h18M5 21V10l5-3v14M10 21V4l9 4v13M13 11h3M13 15h3"/></svg>',
  shield: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg>',
};
export const TIC = [
  '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z" fill="#fff"/></svg>',
  '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20z"/><path d="M9 4v13.5M15 6.5V20"/></svg>',
  '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><path d="m2 20 7-12 4 6 3-4 6 10z"/><path d="M9 8V3l4 1.5L9 6"/></svg>',
];
const COV = {
  pottery: '<rect width="320" height="160" fill="#F2CC8F"/><circle cx="252" cy="48" r="34" fill="#E07A5F" opacity=".35"/><rect y="124" width="320" height="36" fill="#3D405B"/><path d="M118 124c-26-16-28-52-6-66h44c22 14 20 50-6 66z" fill="#E07A5F"/><path d="M112 58h44" stroke="#3D405B" stroke-width="5" stroke-linecap="round"/><path d="M186 124v-34h34v34z" fill="#F4F1DE"/><path d="M220 98c14 0 14 18 0 18" fill="none" stroke="#F4F1DE" stroke-width="6"/><path d="M126 86c10 6 26 6 36 0" stroke="#F4F1DE" stroke-width="4" fill="none" opacity=".7"/>',
  coffee: '<rect width="320" height="160" fill="#3D405B"/><circle cx="60" cy="40" r="60" fill="#E07A5F" opacity=".25"/><rect y="128" width="320" height="32" fill="#2a2c40"/><path d="M128 76h68l-6 52h-56z" fill="#F4F1DE"/><path d="M196 86c20 0 20 26-2 26" fill="none" stroke="#F4F1DE" stroke-width="7"/><path d="M146 66c-8-10 8-16 0-28M166 66c-8-10 8-16 0-28M184 66c-6-8 6-12 0-22" stroke="#F2CC8F" stroke-width="4" fill="none" stroke-linecap="round"/><rect x="132" y="92" width="58" height="10" fill="#E07A5F"/>',
  night: '<rect width="320" height="160" fill="#262840"/><circle cx="256" cy="38" r="18" fill="#F2CC8F"/><g fill="#F4F1DE" opacity=".8"><circle cx="40" cy="26" r="1.6"/><circle cx="90" cy="50" r="1.2"/><circle cx="150" cy="22" r="1.6"/><circle cx="200" cy="60" r="1.2"/><circle cx="296" cy="80" r="1.4"/></g><path d="M0 160V96h40V72h34v24h26V60h40v100zM190 160V84h30V64h44v30h30v66z" fill="#3D405B"/><g fill="#F2CC8F"><rect x="50" y="82" width="8" height="8"/><rect x="112" y="72" width="8" height="8"/><rect x="232" y="76" width="8" height="8"/><rect x="250" y="100" width="8" height="8"/></g><path d="M166 160V70" stroke="#F4F1DE" stroke-width="4"/><circle cx="166" cy="66" r="9" fill="#E07A5F"/><path d="M166 66 120 160h92z" fill="#E07A5F" opacity=".18"/>',
  plant: '<rect width="320" height="160" fill="#F4E3C3"/><rect y="126" width="320" height="34" fill="#E8D3A6"/><ellipse cx="148" cy="70" rx="14" ry="34" transform="rotate(-30 148 70)" fill="#81B29A"/><ellipse cx="176" cy="66" rx="13" ry="36" transform="rotate(25 176 66)" fill="#6b9c84"/><ellipse cx="162" cy="58" rx="11" ry="36" fill="#81B29A"/><path d="M134 92h56l-8 44h-40z" fill="#E07A5F"/><rect x="130" y="88" width="64" height="10" rx="3" fill="#c9603f"/><circle cx="240" cy="110" r="16" fill="#3D405B"/><ellipse cx="240" cy="92" rx="8" ry="16" fill="#81B29A"/>',
  window: '<rect width="320" height="160" fill="#EADFC3"/><rect x="40" y="18" width="120" height="96" rx="4" fill="#F4F1DE" stroke="#3D405B" stroke-width="7"/><path d="M100 18v96M40 66h120" stroke="#3D405B" stroke-width="6"/><circle cx="70" cy="44" r="12" fill="#F2CC8F"/><rect x="186" y="34" width="96" height="60" rx="4" fill="#fff" stroke="#3D405B" stroke-width="5"/><path d="M200 52h50M200 66h66M200 80h34" stroke="#E07A5F" stroke-width="5" stroke-linecap="round"/><rect x="20" y="124" width="280" height="10" fill="#3D405B"/><path d="M40 134v26M280 134v26" stroke="#3D405B" stroke-width="8"/>',
  kitchen: '<rect width="320" height="160" fill="#E07A5F"/><path d="M90 0v34M160 0v40M230 0v34" stroke="#3D405B" stroke-width="3"/><path d="M76 46a14 12 0 0 1 28 0zM146 52a14 12 0 0 1 28 0zM216 46a14 12 0 0 1 28 0z" fill="#F2CC8F"/><rect x="30" y="96" width="260" height="18" rx="3" fill="#3D405B"/><rect x="40" y="114" width="240" height="46" fill="#2f3248"/><path d="M90 160v-20h30v20M200 160v-20h30v20" fill="none" stroke="#F4F1DE" stroke-width="4"/><path d="M120 96V78h12v18M140 96V70h8v26M190 96V84h22v12" fill="#F4F1DE"/>',
  roof: '<rect width="320" height="160" fill="#F2CC8F"/><circle cx="70" cy="66" r="30" fill="#E07A5F"/><rect y="96" width="320" height="64" fill="#3D405B"/><path d="M0 40C80 70 240 70 320 40" stroke="#3D405B" stroke-width="2" fill="none"/><g fill="#F4F1DE"><circle cx="40" cy="51" r="4"/><circle cx="90" cy="60" r="4"/><circle cx="140" cy="63" r="4"/><circle cx="190" cy="63" r="4"/><circle cx="240" cy="59" r="4"/><circle cx="286" cy="50" r="4"/></g><path d="M0 96h320M20 96v-26M60 96v-26M100 96v-26M140 96v-26M180 96v-26M220 96v-26M260 96v-26M300 96v-26M0 70h320" stroke="#3D405B" stroke-width="4"/><rect x="200" y="112" width="70" height="8" fill="#F4F1DE"/><path d="M210 120v24M260 120v24" stroke="#F4F1DE" stroke-width="5"/>',
  dye: '<rect width="320" height="160" fill="#F4F1DE"/><path d="M0 22c80 10 240 10 320 0" stroke="#3D405B" stroke-width="3" fill="none"/><rect x="50" y="28" width="88" height="96" fill="#5b6aa8"/><circle cx="80" cy="64" r="16" fill="#F4F1DE" opacity=".6"/><circle cx="110" cy="96" r="12" fill="#F4F1DE" opacity=".5"/><rect x="172" y="28" width="88" height="96" fill="#E07A5F"/><path d="M172 60h88M172 84h88" stroke="#F2CC8F" stroke-width="8"/><rect x="88" y="20" width="8" height="16" fill="#3D405B"/><rect x="210" y="20" width="8" height="16" fill="#3D405B"/><rect y="138" width="320" height="22" fill="#E8D3A6"/>',
};
export const coverSVG = (k) => `<svg viewBox="0 0 320 160" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${COV[k] || COV.window}</svg>`;
export const cov = (c) => (c && c.startsWith('data:') ? `<img src="${esc(c)}" alt="">` : coverSVG((c || '').replace('svg:', '')));

let tt;
export function toast(m) {
  const t = $('#toast');
  t.textContent = m;
  t.classList.add('show');
  clearTimeout(tt);
  tt = setTimeout(() => t.classList.remove('show'), 2600);
}

/* 底部抽屜 */
let sheetFn = null;
export const sheetOpen = () => sheetFn;
export function openSheet(fn) { sheetFn = fn; renderSheet(); $('#ov').classList.add('show'); document.body.style.overflow = 'hidden'; $('#sheet').scrollTop = 0; }
export function swapSheet(fn) { sheetFn = fn; renderSheet(); $('#sheet').scrollTop = 0; }
export function renderSheet() { if (!sheetFn) return; const sh = $('#sheet'), y = sh.scrollTop; sh.innerHTML = sheetFn(); sh.scrollTop = y; }
export function closeSheet() { $('#ov').classList.remove('show'); sheetFn = null; document.body.style.overflow = ''; }
export const head = (t) => `<div class="shead"><b>${t}</b><button class="x" data-a="close" aria-label="關閉">×</button></div>`;

export function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = document.createElement('div');
  c.className = 'confetti';
  const cols = ['#E07A5F', '#F2CC8F', '#81B29A', '#3D405B', '#F4F1DE'];
  for (let i = 0; i < 60; i++) {
    const e = document.createElement('i');
    e.style.left = Math.random() * 100 + '%';
    e.style.background = cols[i % 5];
    e.style.animationDelay = Math.random() * 0.6 + 's';
    e.style.animationDuration = 1.4 + Math.random() + 's';
    c.appendChild(e);
  }
  document.body.appendChild(c);
  setTimeout(() => c.remove(), 3000);
}

/** 以 data-a 委派點擊事件 */
export function bindActions(A) {
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-a]');
    if (!b || b.disabled) return;
    const f = A[b.dataset.a];
    if (!f) return;
    e.preventDefault();
    f(b.dataset.v, b);
  });
  $('#ov').addEventListener('click', (e) => { if (e.target.id === 'ov') closeSheet(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheetFn) closeSheet(); });
}
