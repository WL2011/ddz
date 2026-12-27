// 欢乐豆商店：左边试穿，右边挑东西
import { S, $app, esc, ICON, fmt, bean, enterCls, toast, rpc, modal, cardHtml, countUp, userChip, themeBtn, openAccount, ava, refreshMe, isBanErr, showBanned } from './app.js';
import { FRAMES, SERIES, frameHtml } from './frames.js';
import { NAMES, nameFx } from './names.js';
import { SKINS } from './skins.js';
import { BUBBLES, bubHtml } from './bubbles.js';
import { BOOMS, playBoom, posterBoom } from './booms.js';
import { THROW, throwAt, titleTag } from './extras.js';

const KINDS = { frame: '头像框', name: '名字', skin: '牌面', chat: '聊天气泡', boom: '炸弹特效', toss: '扔的东西' };
const NOTE = { frame: '戴在头像上，两边游戏和排行榜都看得到', name: '两边游戏和排行榜上，你的名字都会变', skin: '你的手牌、出的牌和牌背都会换，别人也看得到', chat: '两个游戏里，你说的话都装在这个气泡里，别人也看得到', boom: '你打出炸弹、王炸时，全桌都看得到', toss: '在斗地主里点别人头像就扔，从打开的里面随机挑' };
const OF = { frame: (k) => FRAMES[k], name: (k) => NAMES[k], skin: (k) => SKINS[k], chat: (k) => BUBBLES[k], boom: (k) => BOOMS[k], toss: (k) => THROW[k] };
const LOOK = { frame: 'f', name: 'n', skin: 's', chat: 'c', boom: 'b' };
const HAND = [53, 45, 38, 31, 18];
let data = null, tab = 'frame', trying = {};

const worn = (it) => (it.kind === 'toss' ? data.toss.includes(it.k) : data.look[LOOK[it.kind]] === it.k);
const me = () => ({ name: S.name, look: { f: trying.frame } });

export async function showShop() {
  S.view = 'shop'; S.roomId = null; S.st = null;
  data = null; trying = {};
  $app.innerHTML = `
  <div class="page lobby shop${enterCls('shop')}">
    <nav class="nav">
      <div class="brand"><a class="btn sm ghost" href="#/">${ICON.back}<span>首页</span></a><span class="serif">商店</span></div>
      <div class="nav-right">${themeBtn()}<span class="bean-chip">${bean(18)}<b class="js-beans" data-v="${S.wallet?.beans || 0}">${fmt(S.wallet?.beans)}</b></span>${userChip()}</div>
    </nav>
    <main class="shop-main">
      <aside class="fit" id="fit"></aside>
      <section class="shop-right">
        <div class="tabs shop-tabs" id="shopTabs">${Object.entries(KINDS).map(([k, n]) => `<button data-k="${k}"${k === tab ? ' class="on"' : ''}>${n}</button>`).join('')}</div>
        <p class="muted shop-note" id="shopNote"></p>
        <div id="shopList"><div class="shop-grid">${'<div class="sitem skeleton"></div>'.repeat(4)}</div></div>
      </section>
    </main>
  </div>`;
  document.getElementById('rename').onclick = openAccount;
  document.getElementById('shopTabs').onclick = (e) => {
    const b = e.target.closest('[data-k]');
    if (!b) return;
    tab = b.dataset.k;
    document.querySelectorAll('#shopTabs button').forEach((x) => x.classList.toggle('on', x === b));
    list();
  };
  document.getElementById('shopList').onclick = onList;
  document.getElementById('fit').onclick = (e) => { if (e.target.closest('[data-boom]')) boom(); };
  await load();
}
async function load() {
  const { data: d, error } = await S.sb.rpc('hub_shop');
  if (S.view !== 'shop') return;
  if (error) {
    if (isBanErr(error.message)) showBanned(error.message);
    else document.getElementById('shopList').innerHTML = `<div class="empty">商店打不开：${esc(error.message)}</div>`;
    return;
  }
  data = d;
  trying = { frame: d.look.f, name: d.look.n, skin: d.look.s, chat: d.look.c, boom: BOOMS[d.look.b] ? d.look.b : null };
  document.querySelectorAll('.js-beans').forEach((el) => countUp(el, d.beans));
  fit(); list();
}

// ---------- 试穿 ----------
function fit() {
  const names = ['frame', 'name', 'skin', 'chat', 'boom'].filter((k) => trying[k]).map((k) => OF[k](trying[k])?.name).filter(Boolean);
  document.getElementById('fit').innerHTML = `
    <div class="fit-top"><span class="fit-ava" data-head="shop-me">${ava(me(), 'xl')}</span>
      <div class="fit-name nbig"><b>${nameFx(S.name, trying.name, S.isAdmin) || esc(S.name)}</b>${titleTag(S.wallet?.title_tag)}</div></div>
    ${trying.chat ? `<div class="fit-chat">${bubHtml(trying.chat, '打得不错！')}</div>` : ''}
    <div class="fit-hand"${trying.skin ? ` data-skin="${trying.skin}"` : ''}>${HAND.map((c, i) => cardHtml(c, '', `--i:${i}`)).join('')}<div class="card back" style="--i:5"></div></div>
    <p class="fit-now">${names.length ? `正在试：${names.join('、')}` : '点右边的东西，先试再买'}</p>
    <button class="btn sm" data-boom ${trying.boom ? '' : 'disabled'}>${trying.boom ? `放一个「${esc(BOOMS[trying.boom]?.name || '')}」` : '还没选炸弹特效'}</button>`;
}
function boom() {
  const r = document.querySelector('.fit-hand')?.getBoundingClientRect();
  if (r && trying.boom) playBoom(trying.boom, { x: r.left + r.width / 2, y: r.top + r.height / 2, big: false });
}

// ---------- 货架 ----------
const stage = (it) => {
  if (it.kind === 'frame') return `<span class="avatar st-ava framed"><span class="ini">${esc(S.name.slice(0, 1))}</span>${frameHtml(it.k)}</span>`;
  if (it.kind === 'name') return `<span class="st-name"><span class="nbig">${nameFx(S.name, it.k, S.isAdmin)}</span><small><span class="avatar xs">${esc(S.name.slice(0, 1))}</span>${nameFx(S.name, it.k, S.isAdmin)}</small></span>`;
  if (it.kind === 'skin') return `<div class="st-cards" data-skin="${it.k}">${cardHtml(45, '', '--i:0')}${cardHtml(30, '', '--i:1')}<div class="card back" style="--i:2"></div></div>`;
  if (it.kind === 'chat') return `<span class="st-chat">${bubHtml(it.k, '快点出啊，花儿都谢了')}</span>`;
  if (it.kind === 'boom') return `<div class="st-boom" data-poster="${it.k}"></div>`;
  return `<span class="st-toss">${THROW[it.k].fly}</span>`;
};
function action(it) {
  if (it.own) {
    const on = worn(it);
    return it.kind === 'toss' ? `<button class="btn sm${on ? '' : ' primary'}" data-act="toss">${on ? '不扔这个' : '要扔这个'}</button>`
      : `<button class="btn sm${on ? '' : ' primary'}" data-act="wear">${on ? '摘下' : '戴上'}</button>`;
  }
  const lack = it.price - data.beans;
  return lack > 0 ? `<span class="lack">还差 ${fmt(lack)}</span>` : '<button class="btn sm primary" data-act="buy">购买</button>';
}
const item = (it) => {
  const m = OF[it.kind](it.k), on = it.own && worn(it), sel = it.kind !== 'toss' && trying[it.kind] === it.k;
  return `<div class="sitem${sel ? ' sel' : ''}" data-item="${it.kind}:${it.k}">
    <button class="sstage" title="试试看">${stage(it)}${on ? `<i class="son">${it.kind === 'toss' ? '会扔' : '戴着'}</i>` : ''}</button>
    <div class="sbody"><b>${m.name}</b><p>${m.desc}</p>
      <div class="sfoot"><span class="sprice">${it.free ? '免费' : it.own ? '已拥有' : `${bean(15)}${fmt(it.price)}`}</span>${action(it)}</div>
      <small>${it.free ? '人人都有' : it.owners ? `${fmt(it.owners)} 人拥有` : '还没有人买'}</small></div></div>`;
};
function list() {
  if (!data) return;
  document.getElementById('shopNote').textContent = NOTE[tab];
  let its = data.items.filter((x) => x.kind === tab && OF[tab](x.k));
  if (tab === 'toss') its = [...['egg', 'tomato'].map((k) => ({ kind: 'toss', k, own: true, free: true })), ...its];
  const groups = tab !== 'frame' ? [['', its]] : Object.keys(SERIES).map((s) => [s, its.filter((x) => FRAMES[x.k].series === s)]);
  const box = document.getElementById('shopList');
  box.innerHTML = groups.map(([s, l]) => (l.length ? `${s ? `<h3 class="serif">${SERIES[s]}</h3>` : ''}<div class="shop-grid">${l.map(item).join('')}</div>` : '')).join('') || '<div class="empty">这一类还没上架</div>';
  box.querySelectorAll('[data-poster]').forEach((el) => posterBoom(el.dataset.poster, el, { live: false }));
}
const redraw = () => { fit(); list(); refreshMe(); };
async function onList(e) {
  const box = e.target.closest('[data-item]');
  if (!box || !data) return;
  const [kind, k] = box.dataset.item.split(':'), act = e.target.closest('[data-act]')?.dataset.act;
  const it = data.items.find((x) => x.kind === kind && x.k === k) || { kind, k, own: true, free: true };
  if (act === 'buy') { buy(it); return; }
  if (act === 'wear') {
    const next = worn(it) ? null : k;
    try { data.look = await rpc('hub_wear', { p_kind: kind, p_k: next }); } catch { return; }
    trying[kind] = next;
    if (S.wallet) S.wallet.look = data.look;
    redraw(); return;
  }
  if (act === 'toss') {
    try { data.toss = await rpc('hub_toss', { p_k: k, p_on: !worn(it) }); } catch { return; }
    if (S.wallet) S.wallet.toss = data.toss;
    list(); return;
  }
  if (kind === 'toss') { throwAt(k, box.querySelector('.st-toss'), () => document.querySelector('.fit-ava')); return; }
  trying[kind] = trying[kind] === k ? data.look[LOOK[kind]] : k;
  fit();
  document.querySelectorAll('.sitem').forEach((x) => x.classList.toggle('sel', x.dataset.item === `${kind}:${trying[kind]}`));
  if (kind === 'boom' && trying.boom) boom();
}
async function buy(it) {
  const m = OF[it.kind](it.k), left = data.beans - it.price;
  const ok = await modal(`
    <div class="buy-stage">${stage(it)}</div>
    <h3 class="serif">买下「${m.name}」？</h3>
    <p class="muted">${bean(15)} ${fmt(it.price)}，买完还剩 ${fmt(left)} 豆。${left < 1000 ? '剩得不多了，可能进不了一些房间。' : ''}</p>
    <div class="modal-row"><button class="btn ghost" data-x="no">再想想</button><button class="btn primary" data-x="ok">买下</button></div>`, (w, done) => {
    w.querySelectorAll('[data-poster]').forEach((el) => posterBoom(el.dataset.poster, el, { live: true }));
    w.querySelector('[data-x=no]').onclick = () => done(false);
    w.querySelector('[data-x=ok]').onclick = () => done(true);
  });
  if (!ok) return;
  let r;
  try { r = await rpc('hub_buy', { p_kind: it.kind, p_k: it.k }); } catch { return; }
  if (S.wallet) Object.assign(S.wallet, { beans: r.beans, look: r.look, toss: r.toss });
  toast(it.kind === 'toss' ? `「${m.name}」到手，去牌桌上扔吧` : `「${m.name}」到手，已经戴上了`);
  if (S.view !== 'shop') return;
  await load();
  refreshMe();
  document.querySelector(`[data-item="${it.kind}:${it.k}"]`)?.classList.add('got');
}
