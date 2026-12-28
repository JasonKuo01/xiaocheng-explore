import { CAT, WD } from '/shared/rules.js';
import { $, esc, money, fmtTime, api, IC, cov, toast, openSheet, renderSheet, closeSheet, head, bindActions } from './ui.js';

let admin = null, tab = 'pending', list = null, counts = { pending: 0, reviewed: 0 }, rej = null, busy = false, loginErr = '';
const unitName = (it) => (it.cat === 'venue' ? (it.unit === 'hour' ? '小時' : '時段') : '人');
const stBadge = (it) => (it.status === 'pending' ? '<span class="st pend">待審核</span>' : it.status === 'live' ? '<span class="st live">已通過上架</span>' : '<span class="st rej">已退回</span>');

function vLogin() {
  return `<div class="adminlogin"><div style="display:flex;align-items:center;gap:8px;font-weight:700">${IC.shield} 小城探索・管理後台</div>
   <h2>退休城邦審核員登入</h2><p style="opacity:.85;margin:0 0 18px">此入口僅供平台管理員使用，一般會員請由首頁登入。</p>
   <form class="card" data-form="login" novalidate>
    <label class="lbl" for="ad-email" style="margin-top:0">管理員帳號（Email）</label><input type="email" id="ad-email" name="email" autocomplete="username" required>
    <label class="lbl" for="ad-pw">密碼</label><input type="password" id="ad-pw" name="password" autocomplete="current-password" required>
    ${loginErr ? `<div class="err" role="alert" style="margin-top:12px">${esc(loginErr)}</div>` : ''}
    <button class="btn block dark" type="submit" style="margin-top:18px" ${busy ? 'disabled' : ''}>${busy ? '<span class="spin"></span>' : '登入審核後台'}</button>
   </form></div>`;
}
function card(it) {
  const isV = it.cat === 'venue';
  return `<div class="card"><div class="cover">${cov(it.cover)}<span class="tag">${CAT[it.cat]}</span></div><div class="pbody">
   <h4 class="ptitle">${esc(it.title)}</h4>${stBadge(it)}
   <dl class="kv"><dt>發布會員</dt><dd>${esc(it.owner_name)}</dd><dt>地點</dt><dd>${esc(it.loc)}</dd><dt>${isV ? '容納人數' : '人數上限'}</dt><dd>${it.cap} 人</dd>
    <dt>價格</dt><dd>原價 ${money(it.price)}・平台優惠價 ${money(it.promo)} /${unitName(it)}</dd>
    <dt>開放日</dt><dd>每週${[...it.days].sort().map((d) => WD[d]).join('、')}</dd><dt>時段</dt><dd>${it.times.map(esc).join('、')}</dd>
    ${isV ? `<dt>設備</dt><dd>${it.equip.map(esc).join('、') || '—'}</dd>` : ''}<dt>介紹</dt><dd>${esc(it.desc || '—')}</dd>
    <dt>送審時間</dt><dd>${fmtTime(it.submitted_at)}</dd>${it.reviewed_at ? `<dt>審核時間</dt><dd>${fmtTime(it.reviewed_at)}</dd>` : ''}
    ${it.status === 'rejected' ? `<dt>退回原因</dt><dd>${esc(it.reason)}</dd>` : ''}</dl>
   ${it.status === 'pending' ? `<div class="grid2" style="margin-top:14px"><button class="btn line" data-a="reject" data-v="${it.id}">退回修改</button><button class="btn" data-a="approve" data-v="${it.id}">通過上架</button></div>` : ''}
  </div></div>`;
}
function vDash() {
  return `<h2>審核後台</h2><p class="muted small" style="margin-top:-6px">${esc(admin.name)}，您好。待審核 ${counts.pending} 件，通過後即刻上架到探索首頁。</p>
   <div class="seg"><button class="${tab === 'pending' ? 'on' : ''}" data-a="tab" data-v="pending">待審核（${counts.pending}）</button><button class="${tab === 'reviewed' ? 'on' : ''}" data-a="tab" data-v="reviewed">已處理（${counts.reviewed}）</button></div>
   <div class="list">${list ? list.map(card).join('') || `<div class="empty">${tab === 'pending' ? '目前沒有待審核項目' : '尚無審核紀錄'}</div>` : '<div class="empty"><span class="spin"></span> 載入中…</div>'}</div>`;
}
function render() {
  if (!admin) { $('#app').innerHTML = vLogin(); return; }
  $('#app').innerHTML = `<header class="adm"><h1>${IC.shield} 退休城邦審核</h1><span class="small adm-mail">${esc(admin.email)}</span><button class="btn sm" data-a="logout">登出</button></header><main>${vDash()}</main>`;
}
async function load() {
  list = null; render();
  try { const r = await api('/admin/items?status=' + tab); list = r.items; counts = r.counts; }
  catch (e) { if (e.status === 401) admin = null; list = []; toast(e.message); }
  render();
}
function sReject() {
  const it = list.find((i) => i.id === rej.id);
  const pre = ['封面圖不清楚或與內容不符', '價格資訊有誤，請再確認', '時段或地點資訊不完整', '介紹內容過於簡略'];
  return head('退回並填寫修改原因') + `<div class="sbody"><b>${esc(it.title)}</b><div class="small muted">發布會員：${esc(it.owner_name)}</div>
   <label class="lbl">常用原因</label><div class="chips">${pre.map((p) => `<button data-a="rpre" data-v="${p}">${p}</button>`).join('')}</div>
   <label class="lbl" for="r-text">修改原因（會顯示給發布會員）</label><textarea id="r-text" maxlength="300" placeholder="請具體說明需要修改的地方">${esc(rej.text)}</textarea>${rej.err ? `<div class="err">${esc(rej.err)}</div>` : ''}
  </div><div class="sfoot"><button class="btn block dark" data-a="rgo" ${busy ? 'disabled' : ''}>確認退回</button></div>`;
}

bindActions({
  close: closeSheet,
  tab: (v) => { tab = v; load(); },
  logout: async () => { try { await api('/admin/logout', { method: 'POST' }); } catch { /* 忽略 */ } admin = null; render(); },
  approve: async (v) => {
    try { const r = await api(`/admin/items/${v}/approve`, { method: 'POST' }); toast(`已通過，「${r.item.title}」已上架`); load(); }
    catch (e) { toast(e.message); load(); }
  },
  reject: (v) => { rej = { id: Number(v), text: '', err: '' }; openSheet(sReject); },
  rpre: (v) => { rej.text = rej.text ? rej.text + '；' + v : v; renderSheet(); },
  rgo: async () => {
    if (!rej.text.trim()) { rej.err = '請填寫退回原因，讓會員知道如何修改'; renderSheet(); return; }
    busy = true; renderSheet();
    try { await api(`/admin/items/${rej.id}/reject`, { method: 'POST', body: { reason: rej.text } }); busy = false; closeSheet(); toast('已退回，會員會在「我的上架管理」看到原因'); load(); }
    catch (e) { busy = false; rej.err = e.message; renderSheet(); }
  },
});
document.addEventListener('input', (e) => { if (e.target.id === 'r-text' && rej) rej.text = e.target.value; });
document.addEventListener('submit', async (e) => {
  if (e.target.dataset.form !== 'login') return;
  e.preventDefault();
  if (busy) return;
  const fd = new FormData(e.target);
  busy = true; loginErr = ''; render();
  try { admin = (await api('/admin/login', { method: 'POST', body: { email: fd.get('email'), password: fd.get('password') } })).admin; busy = false; load(); }
  catch (err) { busy = false; loginErr = err.message; render(); }
});

(async () => {
  try { admin = (await api('/admin/me')).admin; } catch { admin = null; }
  if (admin) load(); else render();
})();
