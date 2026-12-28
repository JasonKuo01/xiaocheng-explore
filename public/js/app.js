import { TIERS, CAT, WD, EQUIP, lvInfo, unitPrice, pointsFor } from '/shared/rules.js';
import { $, esc, money, num, dlabel, fmtTime, api, IC, TIC, coverSVG, cov, toast, openSheet, swapSheet, renderSheet, closeSheet, sheetOpen, head, confetti, bindActions } from './ui.js';

/* ---------- 狀態 ---------- */
let me = null, payMode = 'mock', items = null;
let tab = ['home', 'venues', 'tickets', 'center'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home';
let homeCat = 'all', tkTab = 'course';
let tickets = null, plog = null, listings = null;
let sel = null, draft = null, auth = null, busy = false, lastOrder = null, loadingMine = false, loadingList = false;

const myLv = () => lvInfo(me ? me.points : 0);
const unitName = (it) => (it.cat === 'venue' ? (it.unit === 'hour' ? '小時' : '時段') : '人');
const slotText = (s) => (s.length > 2 ? `${s[0]} 起共 ${s.length} 小時` : s.join('、'));

async function refreshMe() { const r = await api('/me'); me = r.user; payMode = r.payment; }
async function loadItems() { items = (await api('/items')).items; }
function invalidateMine() { tickets = plog = listings = null; }

/* ---------- 共用區塊 ---------- */
function lvCard() {
  const L = myLv();
  const hint = L.lv >= 30 ? '已達最高等級 Lv.30，享有全站最優惠價格'
    : `距 Lv.${L.lv + 1} 還差 <b>${num(L.toNext)}</b> 點` + (L.nextTier ? `・距「${L.nextTier.n}」（${L.nextTier.dz}）還差 <b>${num(L.toTier)}</b> 點` : '');
  return `<section class="lvcard" aria-label="會員等級">
   <svg class="bgm" viewBox="0 0 24 24" fill="none" stroke="#F4F1DE" stroke-width="1.2"><circle cx="12" cy="12" r="10"/><path d="m16 8-2.5 5.5L8 16l2.5-5.5z"/></svg>
   <div class="lvtop"><div class="badge">${TIC[L.t]}</div>
    <div style="flex:1"><div class="small" style="opacity:.8">${esc(me.name)} 的探索等級</div>
     <div class="lvname">${L.tier.n} Lv.${L.lv}</div>
     <div style="margin-top:4px"><span class="pill">等級折上折 ${L.tier.dz}</span> <span class="pill ghost">${num(me.points)} 點</span></div></div></div>
   <div class="bar" role="progressbar" aria-valuenow="${L.pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${L.pct}%"></i></div>
   <div class="lvhint">${hint}</div></section>`;
}
function guestCard(msg) {
  return `<section class="authcard"><h2>${msg || '加入小城，越玩越省'}</h2>
   <p>消費 NT$10 累積 1 點探索值。冒險者 95 折、探索者 9 折、探險家 85 折，所有會員都能開課與出租場地。</p>
   <div class="grid2"><button class="btn" data-a="auth" data-v="register">免費註冊</button><button class="btn line" data-a="auth" data-v="login">會員登入</button></div></section>`;
}
function priceBlock(it, unit) {
  const L = myLv(), m = unitPrice(it.promo, me ? me.points : 0), u = unit ? `<small> /${unit}</small>` : '';
  return `<div class="prices"><div><div class="p-o">原價 ${money(it.price)}</div><div class="p-p">平台優惠價 ${money(it.promo)}</div></div>
   <div><div class="ptier">${me ? `${L.tier.n}專屬 ${L.tier.dz}` : '會員價 95 折起'}</div><div class="p-m">${money(m)}${u}</div></div></div>`;
}
function prodCard(it) {
  const isV = it.cat === 'venue';
  return `<button class="prod" data-a="detail" data-v="${it.id}">
   <div class="cover">${cov(it.cover)}<span class="tag">${CAT[it.cat]}</span></div>
   <div class="pbody"><h4 class="ptitle">${esc(it.title)}</h4>
    <div class="meta"><span>${IC.pin}${esc(it.loc)}</span><span>${IC.ppl}${isV ? '可容納' : '上限'} ${it.cap} 人</span>${isV ? '' : `<span>${IC.user}${esc(it.owner_name)}</span>`}</div>
    ${isV ? `<div class="tags">${it.equip.map((e) => `<span>${esc(e)}</span>`).join('')}</div>` : ''}
    ${priceBlock(it, isV ? unitName(it) : '')}</div></button>`;
}
const loading = '<div class="empty"><span class="spin"></span> 載入中…</div>';
const errBox = (m) => `<div class="empty">${esc(m)}<br><br><button class="btn line sm" data-a="retry">重新整理</button></div>`;

/* ---------- 頁面 ---------- */
function vHome() {
  const cats = [['all', '全部'], ['course', '實體課程'], ['event', '主題活動'], ['venue', '空間場地']];
  const list = items ? items.filter((i) => homeCat === 'all' || i.cat === homeCat) : null;
  return (me ? lvCard() : guestCard()) + `<div class="seg" role="tablist">${cats.map(([k, n]) => `<button class="${homeCat === k ? 'on' : ''}" data-a="cat" data-v="${k}" role="tab" aria-selected="${homeCat === k}">${n}</button>`).join('')}</div>
   <div class="list">${list ? list.map(prodCard).join('') || '<div class="empty">這個分類目前還沒有上架項目</div>' : loading}</div>`;
}
function vVenues() {
  const L = myLv(), list = items ? items.filter((i) => i.cat === 'venue') : null;
  return `<h2>場地空間</h2><p class="muted small" style="margin-top:-6px">教室、廚房、露台，按小時或時段租借。${me ? `你目前享「${L.tier.n}」${L.tier.dz}租金。` : '登入會員享等級折上折。'}</p>
   <div class="list">${list ? list.map(prodCard).join('') || '<div class="empty">目前沒有可租借的場地</div>' : loading}</div>`;
}
function tkCard(b) {
  const it = b.item, used = !!b.redeemed_at;
  return `<button class="tk" data-a="ticket" data-v="${esc(b.trade_no)}"><div class="l">
   <div class="small muted">${CAT[it.cat]}${it.cat === 'venue' ? '租借憑證' : '報名憑證'}</div>
   <div class="ptitle" style="margin:2px 0 6px">${esc(it.title)}</div>
   <div class="meta"><span>${dlabel(b.date)}</span><span>${esc(slotText(b.slots))}</span><span>${b.qty} ${unitName(it)}</span></div></div>
   <div class="r"><span class="st ${used ? 'used' : 'ok'}">${used ? '已核銷' : '待使用'}</span><span class="code">${esc(b.code)}</span><span class="small muted">點我看 QR</span></div></button>`;
}
function vTickets() {
  if (!me) return `<h2>我的票券</h2>${guestCard('登入後查看你的票券')}`;
  if (!tickets) { loadMine(); return `<h2>我的票券</h2>${loading}`; }
  const tabs = [['course', '課程活動'], ['venue', '場地租借'], ['log', '探索值紀錄']];
  let body;
  if (tkTab === 'log') {
    body = `<div class="card" style="padding:4px 14px"><div class="log">${plog.map((l) => `<div><span><span>${esc(l.note)}</span><br><span class="small muted">${fmtTime(l.created_at)}</span></span><b>+${num(l.delta)}</b></div>`).join('') || '<div class="muted">還沒有探索值紀錄</div>'}</div></div>
     <p class="small muted">消費每 NT$10 累積 1 點探索值，目前共 ${num(me.points)} 點。</p>`;
  } else {
    const l = tickets.filter((b) => (tkTab === 'venue') === (b.item.cat === 'venue'));
    body = `<div class="list">${l.map(tkCard).join('') || '<div class="empty">還沒有票券，去探索首頁逛逛吧</div>'}</div>`;
  }
  return `<h2>我的票券</h2><div class="seg">${tabs.map(([k, n]) => `<button class="${tkTab === k ? 'on' : ''}" data-a="tk" data-v="${k}">${n}</button>`).join('')}</div>${body}`;
}
async function loadMine() {
  if (loadingMine) return;
  loadingMine = true;
  try {
    const [t, p] = await Promise.all([api('/me/tickets'), api('/me/points')]);
    tickets = t.tickets; plog = p.log;
  } catch (e) { tickets = []; plog = []; toast(e.message); }
  loadingMine = false;
  render();
}
async function loadListings() {
  if (loadingList) return;
  loadingList = true;
  try { listings = (await api('/me/listings')).items; } catch (e) { listings = []; toast(e.message); }
  loadingList = false;
  render();
}
const stBadge = (it) => (it.status === 'pending' ? '<span class="st pend">審核中（待退休城邦審核）</span>' : it.status === 'live' ? '<span class="st live">已上架</span>' : '<span class="st rej">退回修改</span>');
function mineCard(it) {
  const isV = it.cat === 'venue';
  return `<div class="card mine"><div class="hd"><div class="thumb">${cov(it.cover)}</div><div style="flex:1">
   <div class="ptitle" style="font-size:15px">${esc(it.title)}</div>
   <div class="small muted">${CAT[it.cat]}・原價 ${money(it.price)}・優惠 ${money(it.promo)}${isV ? ' /' + unitName(it) : ''}</div>
   <div style="margin-top:4px">${stBadge(it)}</div></div></div>
   ${it.status === 'rejected' ? `<div class="reason"><b>退回原因：</b>${esc(it.reason)}</div><button class="btn sm" data-a="edit" data-v="${it.id}">修改並重新送出</button>` : ''}
   ${it.status === 'pending' ? `<div class="small muted">送出時間 ${fmtTime(it.submitted_at)}・審核通過後會自動出現在探索首頁</div>` : ''}
   ${it.status === 'live' ? `<div class="roster"><b>${isV ? '租借名單' : '報名名單'}（${it.roster.length} 筆）</b>${it.roster.map((b) => `<div><span>${esc(b.buyer)}<br><span class="small muted">${dlabel(b.date)} ${esc(slotText(b.slots))}・${b.qty}${unitName(it)}・${esc(b.code)}</span></span>${b.redeemed_at ? '<span class="st used">已核銷</span>' : `<button class="btn line sm" data-a="redeem" data-v="${esc(b.trade_no)}">核銷</button>`}</div>`).join('') || '<div class="muted">尚無人報名</div>'}</div>` : ''}
  </div>`;
}
function vCenter() {
  if (!me) return `<h2>小城中心</h2>${guestCard('登入後開始上架課程或場地')}`;
  if (!listings) loadListings();
  const L = myLv();
  return `<h2>小城中心</h2>${lvCard()}
   <div class="card acct" style="margin-top:12px"><span class="dot">${esc(me.name.slice(0, 1))}</span><div style="flex:1"><b>${esc(me.name)}</b><div class="small muted">${esc(me.email)}</div></div><button class="btn line sm" data-a="logout">登出</button></div>
   <h3>等級折扣權益</h3><div class="card">${TIERS.map((t, i) => `<div class="tierrow ${i === L.t ? 'cur' : ''}"><div class="ic">${TIC[i].replace(/#fff/g, i === L.t ? '#fff' : 'currentColor')}</div>
    <div><b>${t.n}</b> <span class="small muted">${t.lv}</span><div class="small muted">${t.r}・平台優惠價再享 ${t.dz}${i === L.t ? '・<b class="disc">目前等級</b>' : ''}</div></div><strong>${t.dz}</strong></div>`).join('')}</div>
   <p class="small muted">消費 NT$10 = 1 點探索值。所有會員皆可同時購買、開課與出租場地。</p>
   <button class="btn fab" data-a="publish">＋ 我要上架</button>
   <h3>我的上架管理</h3><div class="list" style="margin-top:0">${listings ? listings.map(mineCard).join('') || '<div class="empty">還沒有上架項目，點上方按鈕發布第一個課程或場地</div>' : loading}</div>`;
}

/* ---------- 主畫面 ---------- */
function render() {
  const L = myLv();
  const views = { home: vHome, venues: vVenues, tickets: vTickets, center: vCenter };
  const navs = [['home', '探索首頁', IC.home], ['venues', '場地空間', IC.door], ['tickets', '我的票券', IC.ticket], ['center', '小城中心', IC.city]];
  $('#app').innerHTML = `<header><h1>小城探索</h1>
   ${me ? `<button class="chip-lv" data-a="tab" data-v="center" aria-label="會員等級"><span class="dot">${L.lv}</span>${L.tier.n}</button>` : '<button class="btn sm" data-a="auth" data-v="login">登入／註冊</button>'}</header>
   <main>${views[tab]()}</main>
   <nav>${navs.map(([k, n, i]) => `<button class="${tab === k ? 'on' : ''}" data-a="tab" data-v="${k}" aria-current="${tab === k ? 'page' : 'false'}">${i}${n}</button>`).join('')}</nav>`;
}

/* ---------- 登入／註冊 ---------- */
function sAuth() {
  const reg = auth.mode === 'register', f = auth.fields || {};
  const err = (k) => (f[k] ? `<div class="err">${esc(f[k])}</div>` : '');
  return head(reg ? '註冊小城會員' : '會員登入') + `<form class="sbody" data-form="auth" novalidate>
   <div class="seg" style="padding-top:0">${[['login', '登入'], ['register', '註冊']].map(([k, n]) => `<button type="button" class="${auth.mode === k ? 'on' : ''}" data-a="authmode" data-v="${k}">${n}</button>`).join('')}</div>
   ${reg ? `<label class="lbl" for="a-name">暱稱</label><input type="text" id="a-name" name="name" maxlength="20" autocomplete="nickname" value="${esc(auth.name || '')}" required>${err('name')}` : ''}
   <label class="lbl" for="a-email">Email</label><input type="email" id="a-email" name="email" maxlength="120" autocomplete="email" inputmode="email" value="${esc(auth.email || '')}" required>${err('email')}
   <label class="lbl" for="a-pw">密碼${reg ? '（至少 8 個字元）' : ''}</label><input type="password" id="a-pw" name="password" minlength="8" maxlength="72" autocomplete="${reg ? 'new-password' : 'current-password'}" required>${err('password')}
   ${auth.error ? `<div class="err" role="alert" style="margin-top:12px">${esc(auth.error)}</div>` : ''}
   <button type="submit" class="btn block" style="margin-top:18px" ${busy ? 'disabled' : ''}>${busy ? '<span class="spin"></span>' : reg ? '建立帳號並登入' : '登入'}</button>
   <p class="small muted" style="text-align:center">${reg ? '已經有帳號？' : '還沒有帳號？'}<button type="button" class="btn line sm" style="margin-inline-start:6px" data-a="authmode" data-v="${reg ? 'login' : 'register'}">${reg ? '改為登入' : '免費註冊'}</button></p>
  </form>`;
}
function openAuth(mode = 'login', then = null) { auth = { mode, then, fields: {}, error: '' }; openSheet(sAuth); }
async function submitAuth(form) {
  const fd = new FormData(form);
  auth.email = fd.get('email'); auth.name = fd.get('name');
  busy = true; auth.error = ''; auth.fields = {}; renderSheet();
  try {
    const body = { email: fd.get('email'), password: fd.get('password'), name: fd.get('name') };
    const r = await api(auth.mode === 'register' ? '/auth/register' : '/auth/login', { method: 'POST', body });
    me = r.user; invalidateMine();
    busy = false;
    const then = auth.then;
    closeSheet(); render();
    toast(auth.mode === 'register' ? `歡迎加入小城，${me.name}` : `歡迎回來，${me.name}`);
    if (then) then();
  } catch (e) {
    busy = false; auth.error = e.message; auth.fields = e.fields || {}; renderSheet();
  }
}

/* ---------- 商品詳情與結帳 ---------- */
function sDetail() {
  if (!sel.data) return head('載入中') + loading;
  const { item: it, availability: av } = sel.data, isV = it.cat === 'venue', L = myLv();
  const m = unitPrice(it.promo, me ? me.points : 0), u = unitName(it);
  if (!sel.date) sel.date = av.dates[0];
  const day = av.slots[sel.date] || {};
  const slotUI = isV
    ? `<div class="chips">${it.times.map((t) => `<button data-a="vslot" data-v="${esc(t)}" class="${sel.slots.includes(t) ? 'on' : ''}" ${day[t] ? '' : 'disabled'}>${esc(t)}<small>${day[t] ? '可租借' : '已租出'}</small></button>`).join('')}</div>
       <p class="small muted">可複選多個${u}，每${u} ${money(m)}</p>`
    : `<div class="chips">${it.times.map((t) => `<button data-a="cslot" data-v="${esc(t)}" class="${sel.slots[0] === t ? 'on' : ''}" ${day[t] > 0 ? '' : 'disabled'}>${esc(t)}<small>${day[t] > 0 ? '剩 ' + day[t] + ' 位' : '已額滿'}</small></button>`).join('')}</div>`;
  const max = !isV && sel.slots[0] ? day[sel.slots[0]] : 1;
  const qty = isV ? sel.slots.length : sel.qty;
  return head(CAT[it.cat] + '詳情') + `<div class="cover">${cov(it.cover)}</div><div class="sbody">
   <h2 style="margin-top:0">${esc(it.title)}</h2>
   <div class="meta"><span>${IC.pin}${esc(it.loc)}</span><span>${IC.ppl}${isV ? '可容納' : '人數上限'} ${it.cap} 人</span><span>${IC.user}${esc(it.owner_name)}${isV ? ' 出租' : ' 開設'}</span></div>
   ${isV ? `<div class="tags">${it.equip.map((e) => `<span>${esc(e)}</span>`).join('')}</div>` : ''}
   <p>${esc(it.desc)}</p>
   <div class="sum"><div class="r"><span class="muted">原價</span><span class="p-o" style="font-size:15px">${money(it.price)} /${u}</span></div>
    <div class="r"><span class="muted">平台優惠價</span><span>${money(it.promo)} /${u}</span></div>
    <div class="r t"><span>${me ? `${L.tier.n}專屬 ${L.tier.dz}` : '會員價（冒險者 95 折）'}</span><span>${money(m)}</span></div></div>
   ${me ? '' : '<div class="note">登入會員後依你的等級計算折上折價格，消費還能累積探索值。</div>'}
   <label class="lbl">選擇日期</label>${av.dates.length ? `<div class="chips">${av.dates.map((d) => `<button data-a="date" data-v="${d}" class="${sel.date === d ? 'on' : ''}">${dlabel(d)}</button>`).join('')}</div>` : '<p class="muted">近期沒有開放日期</p>'}
   <label class="lbl">選擇${isV ? (it.unit === 'hour' ? '租借小時' : '租借時段') : '場次時段'}</label>${slotUI}
   ${isV ? '' : `<label class="lbl">報名人數</label><div class="step"><button data-a="qty" data-v="-1" aria-label="減少">−</button><b>${sel.qty}</b><button data-a="qty" data-v="1" aria-label="增加" ${sel.qty >= max ? 'disabled' : ''}>＋</button></div>`}
  </div><div class="sfoot"><div class="row"><div class="grow"><div class="small muted">小計（${qty} ${u}）</div><div class="p-m" style="text-align:start">${money(m * qty)}</div></div>
   <button class="btn" data-a="checkout" ${qty < 1 || !sel.slots.length ? 'disabled' : ''}>${me ? '前往結帳' : '登入後結帳'}</button></div></div>`;
}
async function openDetail(id) {
  sel = { id, data: null, date: null, slots: [], qty: 1 };
  openSheet(sDetail);
  try { sel.data = await api('/items/' + id); renderSheet(); } catch (e) { closeSheet(); toast(e.message); }
}
function calc() {
  const it = sel.data.item, q = it.cat === 'venue' ? sel.slots.length : sel.qty, um = unitPrice(it.promo, me.points);
  return { q, o: it.price * q, p: it.promo * q, m: um * q, pts: pointsFor(um * q) };
}
function sCheckout() {
  const it = sel.data.item, c = calc(), L = myLv(), A = lvInfo(me.points + c.pts), u = unitName(it);
  const slots = it.cat === 'venue' ? it.times.filter((t) => sel.slots.includes(t)) : sel.slots;
  return head('確認結帳') + `<div class="sbody">
   <div class="row" style="align-items:flex-start"><div class="thumb">${cov(it.cover)}</div><div class="grow"><b>${esc(it.title)}</b><div class="small muted">${dlabel(sel.date)}・${esc(slots.join('、'))}・${c.q} ${u}</div></div></div>
   <label class="lbl">價格明細</label><div class="sum">
    <div class="r"><span>原價（${money(it.price)} × ${c.q}）</span><span>${money(c.o)}</span></div>
    <div class="r"><span>平台優惠</span><span class="disc">−${money(c.o - c.p)}</span></div>
    <div class="r"><span class="muted">平台優惠價小計</span><span>${money(c.p)}</span></div>
    <div class="r"><span>${L.tier.n} Lv.${L.lv} 等級折上折 ${L.tier.dz}</span><span class="disc">−${money(c.p - c.m)}</span></div>
    <div class="r t"><span>應付金額</span><span>${money(c.m)}</span></div></div>
   <div class="note">付款成功後獲得 <b>+${num(c.pts)}</b> 點探索值（${num(me.points)} → ${num(me.points + c.pts)}）${A.lv > L.lv ? `<br>將升級至 <b>${A.tier.n} Lv.${A.lv}</b>${A.t > L.t ? `，之後享 <b>${A.tier.dz}</b> 優惠！` : ''}` : A.lv < 30 ? `<br>付款後距 Lv.${A.lv + 1} 還差 ${num(A.toNext)} 點` : ''}</div>
   <label class="lbl">付款方式</label>
   <div class="sum small">${payMode === 'ecpay' ? '將前往<b>綠界科技 ECPay</b> 安全付款頁完成付款，付款成功後自動產生票券。' : '<b>開發模式：模擬付款</b>。設定 PAYMENT_PROVIDER=ecpay 後改為綠界付款頁。'}</div>
   <p class="small muted">名額會為你保留 20 分鐘，請於時間內完成付款。</p>
  </div><div class="sfoot"><div class="grid2"><button class="btn line" data-a="back">返回修改</button><button class="btn" data-a="pay" ${busy ? 'disabled' : ''}>${busy ? '<span class="spin"></span>' : `確認付款 ${money(c.m)}`}</button></div></div>`;
}
function goEcpay(action, fields) {
  const f = document.createElement('form');
  f.method = 'POST'; f.action = action; f.style.display = 'none';
  for (const [k, v] of Object.entries(fields)) { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; f.appendChild(i); }
  document.body.appendChild(f);
  f.submit();
}
async function pay() {
  const it = sel.data.item;
  const slots = it.cat === 'venue' ? it.times.filter((t) => sel.slots.includes(t)) : sel.slots;
  busy = true; renderSheet();
  try {
    const r = await api('/orders', { method: 'POST', body: { itemId: it.id, date: sel.date, slots, qty: sel.qty } });
    if (r.mode === 'ecpay') {
      swapSheet(() => head('前往付款') + `<div class="sbody" style="text-align:center;padding:40px 18px"><span class="spin"></span><p>正在前往綠界科技付款頁…</p><p class="small muted">訂單編號 ${esc(r.order.trade_no)}</p></div>`);
      goEcpay(r.action, r.fields);
      return;
    }
    const p = await api(`/orders/${r.order.trade_no}/mock-pay`, { method: 'POST' });
    busy = false;
    await afterPaid(p.order);
  } catch (e) {
    busy = false; renderSheet(); toast(e.message);
    if (e.status === 400 && sel?.id) { try { sel.data = await api('/items/' + sel.id); sel.slots = []; swapSheet(sDetail); } catch { /* 忽略 */ } }
  }
}
async function afterPaid(order) {
  lastOrder = order;
  await refreshMe().catch(() => {});
  invalidateMine();
  const b = lvInfo(order.points_before ?? 0), a = lvInfo(order.points_after ?? 0);
  render();
  if (a.lv > b.lv) openSheet(() => sLevelUp(b, a, order.trade_no));
  else openSheet(() => sTicket(order, true));
}
function sLevelUp(b, a) {
  const tierUp = a.t > b.t;
  confetti();
  return `<div class="lvup"><div class="badge">${TIC[a.t]}</div><div class="small muted">${tierUp ? '晉升新階級！' : '等級提升！'}</div>
   <h2>${a.tier.n} Lv.${a.lv}</h2><p>Lv.${b.lv} → Lv.${a.lv}${tierUp ? `<br>從「${b.tier.n}」晉升為「${a.tier.n}」，平台優惠價再享 <b class="disc">${a.tier.dz}</b>` : `<br>${a.nextTier ? `距「${a.nextTier.n}」還差 ${num(a.toTier)} 點` : '繼續累積，享受最優惠價格'}`}</p></div>
   <div class="sbody"><button class="btn block" data-a="lastticket">查看我的 QR Code 票券</button></div>`;
}
function qrHTML(t) {
  try {
    if (typeof window.qrcode === 'function') { const q = window.qrcode(0, 'M'); q.addData(t); q.make(); return q.createSvgTag({ cellSize: 5, margin: 2, scalable: true }); }
  } catch { /* 改用文字 */ }
  return `<div style="color:#3D405B;font-weight:900;font-size:22px;padding:60px 0">${esc(t)}</div>`;
}
function sTicket(b, fresh) {
  const it = b.item, used = !!b.redeemed_at;
  return head(fresh ? '付款成功' : (it.cat === 'venue' ? '場地租借憑證' : '課程報名憑證')) + `<div class="sbody" style="text-align:center">
   ${fresh ? '<p style="margin-top:0"><b class="disc">已完成付款，票券已存入「我的票券」</b></p>' : ''}
   <div class="ptitle">${esc(it.title)}</div><div class="small muted">${dlabel(b.date)}・${esc(b.slots.join('、'))}</div>
   <div class="qr" style="${used ? 'opacity:.35' : ''}">${qrHTML(b.code)}</div>
   <div style="font-size:22px;font-weight:900;letter-spacing:.08em">${esc(b.code)}</div>
   <div style="margin:6px 0 12px"><span class="st ${used ? 'used' : 'ok'}">${used ? '已核銷' : '待使用'}</span></div>
   <div class="sum" style="text-align:start"><div class="r"><span class="muted">地點</span><span>${esc(it.loc)}</span></div>
    <div class="r"><span class="muted">${it.cat === 'venue' ? '租借' : '人數'}</span><span>${b.qty} ${unitName(it)}</span></div>
    <div class="r"><span class="muted">實付金額</span><span>${money(b.total)}</span></div>
    <div class="r"><span class="muted">獲得探索值</span><span class="disc">+${num(b.points)}</span></div>
    <div class="r"><span class="muted">訂單編號</span><span>${esc(b.trade_no)}</span></div>
    <div class="r"><span class="muted">付款時間</span><span>${fmtTime(b.paid_at)}</span></div></div>
   <p class="small muted">到場時出示 QR Code 或核銷碼，由開課者／場地主在「我的上架管理」核銷。</p>
  </div><div class="sfoot"><button class="btn ${fresh ? '' : 'line'} block" data-a="${fresh ? 'gotk' : 'close'}">${fresh ? '前往我的票券' : '關閉'}</button></div>`;
}
// 從綠界付款頁回來：?paid=訂單編號
async function handleReturn() {
  const q = new URLSearchParams(location.search), tradeNo = q.get('paid');
  if (!tradeNo) return;
  history.replaceState(null, '', location.pathname + '#tickets');
  tab = 'tickets';
  if (!me) { toast('請登入以查看付款結果'); return; }
  openSheet(() => head('確認付款結果') + `<div class="sbody" style="text-align:center;padding:40px 18px"><span class="spin"></span><p>正在向綠界確認付款結果…</p></div>`);
  for (let i = 0; i < 10; i++) {
    try {
      const { order } = await api('/orders/' + encodeURIComponent(tradeNo));
      if (order.status === 'paid') { closeSheet(); return afterPaid(order); }
      if (order.status === 'failed') break;
    } catch { break; }
    await new Promise((r) => setTimeout(r, 1500));
  }
  swapSheet(() => head('付款未完成') + `<div class="sbody"><p>這筆訂單（${esc(tradeNo)}）尚未付款成功。若已扣款，系統收到綠界通知後會自動產生票券，請稍後到「我的票券」查看。</p></div><div class="sfoot"><button class="btn block" data-a="close">我知道了</button></div>`);
}

/* ---------- 上架 ---------- */
function newDraft(kind) {
  return { id: null, kind, cat: 'course', title: '', cover: kind === 'venue' ? 'svg:window' : 'svg:pottery', loc: '', cap: 10, price: '', promo: '', days: [6], times: kind === 'venue' ? ['10:00–13:00', '14:00–17:00'] : ['14:00–16:00'], unit: 'slot', equip: [], desc: '', newTime: '', err: {} };
}
function pricePreview() {
  const p = +draft.promo;
  return p ? '會員實付：' + TIERS.map((t) => `${t.n} ${money(Math.round(p * t.d))}`).join('・') : '填入平台優惠價後，會顯示各等級會員看到的折上折價格。';
}
function sPublish() {
  const d = draft, isV = d.kind === 'venue', e = d.err;
  const er = (k) => (e[k] ? `<div class="err">${esc(e[k])}</div>` : '');
  const keys = isV ? ['window', 'kitchen', 'roof', 'plant'] : ['pottery', 'coffee', 'night', 'dye', 'plant'];
  const upl = d.cover.startsWith('data:');
  return head(d.id ? '修改並重新送出' : '我要上架') + `<div class="sbody">
   <div class="seg" style="padding-top:0">${[['course', '課程／活動'], ['venue', '場地空間']].map(([k, n]) => `<button class="${d.kind === k ? 'on' : ''}" data-a="pkind" data-v="${k}" ${d.id ? 'disabled' : ''}>${n}</button>`).join('')}</div>
   ${isV ? '' : `<label class="lbl">類別</label><div class="chips">${[['course', '實體課程'], ['event', '主題活動']].map(([k, n]) => `<button class="${d.cat === k ? 'on' : ''}" data-a="pcat" data-v="${k}">${n}</button>`).join('')}</div>`}
   <label class="lbl" for="f-title">標題</label><input type="text" id="f-title" data-f="title" maxlength="40" value="${esc(d.title)}" placeholder="${isV ? '例：巷口的光影攝影棚' : '例：週日早晨的麵包烘焙課'}">${er('title')}
   <label class="lbl">封面圖</label><div class="covers">${keys.map((k) => `<button class="${d.cover === 'svg:' + k ? 'on' : ''}" data-a="pcover" data-v="svg:${k}" aria-label="內建封面">${coverSVG(k)}</button>`).join('')}
    <button type="button" class="${upl ? 'on' : ''} upl" data-a="upload">${upl ? `<img src="${esc(d.cover)}" alt="">` : '上傳圖片'}</button></div>${er('cover')}
   <input type="file" id="f-file" accept="image/jpeg,image/png,image/webp" hidden>
   <label class="lbl" for="f-loc">地點</label><input type="text" id="f-loc" data-f="loc" maxlength="40" value="${esc(d.loc)}" placeholder="例：河岸老街 5 號">${er('loc')}
   <div class="grid2"><div><label class="lbl" for="f-cap">${isV ? '容納人數' : '人數上限'}</label><input type="number" id="f-cap" data-f="cap" min="1" max="500" inputmode="numeric" value="${esc(d.cap)}"></div>
    ${isV ? `<div><label class="lbl">計價單位</label><div class="chips">${[['hour', '每小時'], ['slot', '每時段']].map(([k, n]) => `<button class="${d.unit === k ? 'on' : ''}" data-a="punit" data-v="${k}">${n}</button>`).join('')}</div></div>` : '<div></div>'}</div>${er('cap')}
   <div class="grid2"><div><label class="lbl" for="f-price">原價${isV ? '（/' + (d.unit === 'hour' ? '小時' : '時段') + '）' : ''}</label><input type="number" id="f-price" data-f="price" min="1" inputmode="numeric" value="${esc(d.price)}" placeholder="NT$"></div>
    <div><label class="lbl" for="f-promo">平台優惠價</label><input type="number" id="f-promo" data-f="promo" min="1" inputmode="numeric" value="${esc(d.promo)}" placeholder="NT$"></div></div>${er('price')}
   <div class="note" id="f-prev">${pricePreview()}</div>
   <label class="lbl">每週開放日</label><div class="chips">${[1, 2, 3, 4, 5, 6, 0].map((w) => `<button class="${d.days.includes(w) ? 'on' : ''}" data-a="pday" data-v="${w}" aria-pressed="${d.days.includes(w)}">週${WD[w]}</button>`).join('')}</div>${er('days')}
   <label class="lbl" for="f-time">${isV && d.unit === 'hour' ? '可租借起始時間' : '時段'}</label>
   <div class="chips" style="margin-bottom:8px">${d.times.map((t, i) => `<button class="on" data-a="ptdel" data-v="${i}" aria-label="移除 ${esc(t)}">${esc(t)} ×</button>`).join('')}</div>
   <div class="row"><input type="text" id="f-time" data-f="newTime" class="grow" maxlength="20" value="${esc(d.newTime)}" placeholder="${isV && d.unit === 'hour' ? '例：10:00' : '例：10:00–12:00'}"><button class="btn dark sm" data-a="ptadd" style="min-height:48px">加入</button></div>${er('times')}
   ${isV ? `<label class="lbl">設備標籤</label><div class="chips">${EQUIP.map((q) => `<button class="${d.equip.includes(q) ? 'on' : ''}" data-a="pequip" data-v="${q}">${q}</button>`).join('')}</div>` : ''}
   <label class="lbl" for="f-desc">介紹</label><textarea id="f-desc" data-f="desc" maxlength="500" placeholder="介紹內容、適合對象、注意事項">${esc(d.desc)}</textarea>${er('desc')}
  </div><div class="sfoot"><button class="btn block" data-a="psubmit" ${busy ? 'disabled' : ''}>${busy ? '<span class="spin"></span>' : '送出審核'}</button><div class="small muted" style="text-align:center;margin-top:6px">送出後狀態為「審核中（待退休城邦審核）」</div></div>`;
}
async function submitDraft() {
  const d = draft;
  const body = { cat: d.kind === 'venue' ? 'venue' : d.cat, title: d.title, cover: d.cover, loc: d.loc, cap: d.cap, price: d.price, promo: d.promo, days: d.days, times: d.times, unit: d.unit, equip: d.equip, desc: d.desc };
  busy = true; d.err = {}; renderSheet();
  try {
    await api(d.id ? `/listings/${d.id}` : '/listings', { method: d.id ? 'PUT' : 'POST', body });
    busy = false; closeSheet(); listings = null; tab = 'center'; location.hash = 'center'; render();
    toast('已送出，狀態：審核中（待退休城邦審核）');
  } catch (e) {
    busy = false; d.err = e.fields || {}; renderSheet(); toast(e.message);
  }
}

/* ---------- 動作 ---------- */
const A = {
  close: closeSheet,
  retry: () => location.reload(),
  tab: (v) => { tab = v; location.hash = v; render(); scrollTo(0, 0); },
  cat: (v) => { homeCat = v; render(); },
  tk: (v) => { tkTab = v; render(); },
  auth: (v) => openAuth(v),
  authmode: (v) => { auth.mode = v; auth.error = ''; auth.fields = {}; renderSheet(); },
  logout: async () => { try { await api('/auth/logout', { method: 'POST' }); } catch { /* 忽略 */ } me = null; invalidateMine(); tab = 'home'; location.hash = 'home'; render(); toast('已登出'); },
  detail: (v) => openDetail(v),
  date: (v) => { sel.date = v; sel.slots = []; sel.qty = 1; renderSheet(); },
  cslot: (v) => { sel.slots = [v]; sel.qty = Math.max(1, Math.min(sel.qty, sel.data.availability.slots[sel.date][v])); renderSheet(); },
  vslot: (v) => { sel.slots = sel.slots.includes(v) ? sel.slots.filter((s) => s !== v) : [...sel.slots, v]; renderSheet(); },
  qty: (v) => { const max = sel.slots[0] ? sel.data.availability.slots[sel.date][sel.slots[0]] : sel.data.item.cap; sel.qty = Math.max(1, Math.min(max, sel.qty + Number(v))); renderSheet(); },
  checkout: () => {
    if (!sel.slots.length) return toast('請先選擇時段');
    if (!me) return openAuth('login', () => openSheet(sCheckout));
    swapSheet(sCheckout);
  },
  back: () => swapSheet(sDetail),
  pay: () => { if (!busy) pay(); },
  ticket: (v) => { const b = tickets && tickets.find((x) => x.trade_no === v); if (b) openSheet(() => sTicket(b, false)); },
  lastticket: () => swapSheet(() => sTicket(lastOrder, true)),
  gotk: () => { closeSheet(); tab = 'tickets'; location.hash = 'tickets'; tkTab = lastOrder && lastOrder.item.cat === 'venue' ? 'venue' : 'course'; render(); scrollTo(0, 0); },
  redeem: async (v) => { try { await api(`/orders/${encodeURIComponent(v)}/redeem`, { method: 'POST' }); toast('核銷成功'); listings = null; render(); } catch (e) { toast(e.message); } },
  publish: () => { draft = newDraft('course'); openSheet(sPublish); },
  edit: (v) => {
    const it = listings.find((i) => i.id === Number(v));
    const kind = it.cat === 'venue' ? 'venue' : 'course';
    draft = { ...newDraft(kind), ...JSON.parse(JSON.stringify(it)), kind, cat: it.cat === 'venue' ? 'course' : it.cat, unit: it.unit || 'slot', newTime: '', err: {} };
    openSheet(sPublish);
  },
  pkind: (v) => { const keep = { title: draft.title, loc: draft.loc, desc: draft.desc }; draft = { ...newDraft(v), ...keep }; renderSheet(); },
  pcat: (v) => { draft.cat = v; renderSheet(); },
  pcover: (v) => { draft.cover = v; renderSheet(); },
  upload: () => $('#f-file').click(),
  punit: (v) => { draft.unit = v; renderSheet(); },
  pday: (v) => { v = Number(v); draft.days = draft.days.includes(v) ? draft.days.filter((x) => x !== v) : [...draft.days, v]; renderSheet(); },
  ptdel: (v) => { draft.times.splice(Number(v), 1); renderSheet(); },
  ptadd: () => { const t = draft.newTime.trim(); if (!t) return; if (!draft.times.includes(t)) draft.times.push(t); draft.newTime = ''; delete draft.err.times; renderSheet(); },
  pequip: (v) => { draft.equip = draft.equip.includes(v) ? draft.equip.filter((x) => x !== v) : [...draft.equip, v]; renderSheet(); },
  psubmit: () => { if (!busy) submitDraft(); },
};
bindActions(A);

document.addEventListener('submit', (e) => {
  if (e.target.dataset.form === 'auth') { e.preventDefault(); if (!busy) submitAuth(e.target); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'f-time') { e.preventDefault(); A.ptadd(); } });
document.addEventListener('input', (e) => {
  const f = e.target.dataset.f;
  if (f && draft && sheetOpen() === sPublish) { draft[f] = e.target.value; if (f === 'promo') { const p = $('#f-prev'); if (p) p.textContent = pricePreview(); } }
});
document.addEventListener('change', (e) => {
  if (e.target.id !== 'f-file' || !e.target.files[0]) return;
  const fr = new FileReader();
  fr.onload = () => {
    const img = new Image();
    img.onload = () => {
      const w = Math.min(960, img.width), hh = Math.round((img.height * w) / img.width), c = document.createElement('canvas');
      c.width = w; c.height = hh; c.getContext('2d').drawImage(img, 0, 0, w, hh);
      draft.cover = c.toDataURL('image/jpeg', 0.8); renderSheet();
    };
    img.onerror = () => toast('無法讀取這張圖片');
    img.src = fr.result;
  };
  fr.readAsDataURL(e.target.files[0]);
});
addEventListener('hashchange', () => {
  const h = location.hash.slice(1);
  if (['home', 'venues', 'tickets', 'center'].includes(h) && h !== tab) { tab = h; render(); }
});

/* ---------- 啟動 ---------- */
(async () => {
  render();
  try {
    await Promise.all([refreshMe(), loadItems()]);
  } catch (e) {
    $('#app').querySelector('main').innerHTML = errBox(e.message);
    return;
  }
  render();
  handleReturn();
})();
