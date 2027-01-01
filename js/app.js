import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';
import * as R from './rules.js';
import * as LLS from './lls.js';
import * as SPY from './spy.js';
import { frameHtml } from './frames.js';
import { nameFx } from './names.js';
import { bubHtml } from './bubbles.js';
import { showShop } from './shop.js';
import * as X from './extras.js';
import { openTransfer, showIncoming } from './transfer.js';
import { adminHand } from './handview.js';
import './skins.js';
import { startFlow } from './flow.js';
import { playBoom, clearBooms } from './booms.js';

const $app = document.getElementById('app');
const S = {
  sb: null, uid: null, name: localStorage.getItem('ddz_name') || '',
  access: false, isAdmin: false,
  view: null, rendered: null, roomId: null, st: null, selected: new Set(),
  hints: null, hintIdx: 0, channel: null, poll: null, loadSeq: 0, busy: false, lobbyTimer: null,
  lobby: null, filter: 'all', lobbyAnimated: false,
  prevActs: {}, lastHand: null, drawn: null, incoming: new Set(), fresh: new Set(), dealRound: null, dealAnim: false, bottomKey: null, bottomPhase: null, bottomEnd: 0, bidKey: null, resultRound: null,
  adminTab: 'overview', wallet: null, data: { table: 'hub_wallets', q: '', offset: 0 },
  chat: null, bubbles: {}, watching: false, ping: null,
};

// 中文输入法里按回车是选字，不是提交；Safari 在选完字之后才报这个回车，只能靠 229 认出来
window.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.isComposing || e.keyCode === 229)) e.stopImmediatePropagation();
}, true);

// ---------- 工具 ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initial = (n) => esc(String(n || '?').slice(0, 1));
// 头像：带上买的头像框（p.look.f）；mine 是右上角、账号窗口里自己的头像，换了打扮要跟着变
// 机器人的脸：一条深色面罩、两只亮眼睛，眼睛颜色按名字定
const BOT_EYES = ['#8FE7DA', '#A9D3FF', '#FFC9A8', '#D3C2FF'];
const botFace = (name) => {
  const e = BOT_EYES[[...String(name)].reduce((a, c) => a + c.codePointAt(0), 0) % 4];
  return `<svg class="bot-face" viewBox="0 0 40 40" aria-hidden="true"><rect x="6.5" y="12" width="27" height="16" rx="8" fill="#262A33"/><g class="bot-eyes" fill="${e}"><rect x="13.4" y="16.2" width="3.9" height="7.6" rx="1.95"/><rect x="22.7" y="16.2" width="3.9" height="7.6" rx="1.95"/></g></svg>`;
};
const ava = (p, cls = '', attrs = '', mine = false) => {
  if (p.bot) return `<span class="avatar bot ${cls}"${attrs}>${botFace(p.name)}</span>`;
  const f = frameHtml(p.look?.f);
  return `<span class="avatar ${cls}${p.is_admin || p.admin ? ' is-admin' : ''}${f ? ' framed' : ''}"${attrs}><span class="ini${mine ? ' js-myinitial' : ''}">${initial(p.name)}</span>${f}</span>`;
};
const myAva = (cls) => ava({ name: S.name, look: S.wallet?.look }, `${cls} js-myava`, ` data-cls="${cls}"`, true);
// 加在外层：里面的牌用这个人的牌面。--t 让会动的牌面接着原来的节奏走，牌桌重画时不会从头开始
const skinAttr = (p) => (p?.look?.s ? ` data-skin="${esc(p.look.s)}" style="--t:-${(performance.now() / 1000).toFixed(2)}s"` : '');
const myNameHtml = () => nameFx(S.name, S.wallet?.look?.n, S.isAdmin) || esc(S.name);
// 页面上自己的名字：带 data-fx 的地方显示名字效果，其他地方（比如首页问候语）只写字
const paintMyName = () => document.querySelectorAll('.js-myname').forEach((el) => { if ('fx' in el.dataset) el.innerHTML = myNameHtml(); else el.textContent = S.name; });
const refreshMe = () => { document.querySelectorAll('.js-myava').forEach((el) => { el.outerHTML = myAva(el.dataset.cls); }); paintMyName(); };
// 只在第一次渲染某个视图时播放入场动画
function enterCls(key) {
  const first = S.rendered !== key;
  S.rendered = key;
  return first ? ' enter' : '';
}

const ICON = {
  pencil: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/></svg>',
  back: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>',
  link: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>',
  crown: '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M3 7l4.5 4L12 4l4.5 7L21 7l-2 12H5z"/></svg>',
  banMark: '<svg class="ban-mark" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M5 5l14 14" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>',
  image: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="m21 16-5-5-9 9"/></svg>',
  chat: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/></svg>',
  ban: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/></svg>',
  shield: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/></svg>',
  sun: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z"/></svg>',
  flag: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4M5 4.6c2.4-1.5 4.7-1.5 7 0s4.6 1.5 7 0v9c-2.4 1.5-4.7 1.5-7 0s-4.6-1.5-7 0"/></svg>',
  eye: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
  megaphone: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
};

// ---------- 欢乐豆 ----------
const fmt = (n) => Number(n || 0).toLocaleString('zh-CN');
let beanSeq = 0;
function bean(size = 16, cls = '') {
  const id = 'bg' + beanSeq++;
  return `<svg class="bean ${cls}" width="${size}" height="${size}" viewBox="0 0 32 32" role="img" aria-label="欢乐豆">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFDC7E"/><stop offset=".55" stop-color="#F2A93B"/><stop offset="1" stop-color="#D97757"/></linearGradient></defs>
    <path d="M10.5 4.5c4.2-2 9.6-.6 12.6 3.1 2.2 2.7 2.4 5.6 4.3 8.2 2.4 3.3 1.6 8.3-1.9 10.8-4.3 3.1-10.9 3-15.4-.3C5.3 23 2.6 16.8 4.4 11.4c1-3 3.3-5.6 6.1-6.9z" fill="url(#${id})" stroke="#B5582F" stroke-width="1.2"/>
    <path d="M9.6 8.6c1.5-1.4 3.6-2 5.5-1.7" stroke="#FFF6DD" stroke-width="2" stroke-linecap="round" fill="none" opacity=".9"/>
    <circle cx="12.6" cy="16" r="1.5" fill="#5A2E14"/><circle cx="19.6" cy="16" r="1.5" fill="#5A2E14"/>
    <path d="M13.2 20.1c1.8 1.6 4.3 1.6 6 0" stroke="#5A2E14" stroke-width="1.5" stroke-linecap="round" fill="none"/>
    <ellipse cx="10.4" cy="19" rx="1.6" ry="1" fill="#F07F5C" opacity=".55"/><ellipse cx="21.8" cy="19" rx="1.6" ry="1" fill="#F07F5C" opacity=".55"/>
  </svg>`;
}
const beans = (n, size = 14) => `<span class="beans">${bean(size)}<span>${fmt(n)}</span></span>`;
const beanDelta = (d, size = 14) => `<span class="beans ${d >= 0 ? 'plus' : 'minus'}">${d >= 0 ? '+' : ''}${fmt(d)}${bean(size)}</span>`;

// 管理员：名字流光 + 头像光环 + 「管理员」标签
const adminTag = (compact = false) => `<span class="admin-tag${compact ? ' compact' : ''}" title="管理员">${ICON.shield}${compact ? '' : '<b>管理员</b>'}</span>`;
// fx 是商店买的名字效果（look.n），管理员的彩色名字会和它叠在一起
const nameHtml = (name, isAdmin, cls = '', fx = '') => {
  const h = nameFx(name, fx, isAdmin);
  return `<span class="${cls}${isAdmin && !h ? ' admin-name' : ''}">${h || esc(name)}</span>`;
};
const adminIds = new Set();
const isAdminUid = (uid) => adminIds.has(uid);

function countUp(el, to) {
  const from = Number(el.dataset.v || 0);
  el.dataset.v = to;
  if (from === to) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / 700);
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(Math.round(from + (to - from) * e));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- 主题切换 ----------
const isNight = () => document.documentElement.dataset.theme === 'night';
function themeBtnInner() {
  return isNight() ? `${ICON.sun}<span>Claude 风</span>` : `${ICON.moon}<span>夜色风</span>`;
}
const themeBtn = (cls = '') => `<button class="btn sm ghost theme-btn ${cls}" data-theme-toggle title="切换风格">${themeBtnInner()}</button>`;
function toggleTheme() {
  const root = document.documentElement;
  const next = isNight() ? 'claude' : 'night';
  root.classList.add('theme-anim');
  if (next === 'night') root.dataset.theme = 'night';
  else delete root.dataset.theme;
  localStorage.setItem('ddz_theme', next);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', next === 'night' ? '#0B1120' : '#FAF9F5');
  document.querySelectorAll('[data-theme-toggle]').forEach((b) => { b.innerHTML = themeBtnInner(); });
  clearTimeout(toggleTheme.t);
  toggleTheme.t = setTimeout(() => root.classList.remove('theme-anim'), 500);
  toast(next === 'night' ? '已切换到夜色风' : '已切换到 Claude 风');
}
document.addEventListener('click', (e) => {
  if (!e.target.closest) return;
  if (e.target.closest('[data-theme-toggle]')) toggleTheme();
  if (e.target.closest('[data-chat-open]')) toggleChat(true);
});

let toastTimer;
function toast(msg, err = false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = ''), 2600);
}

const isBanErr = (msg) => typeof msg === 'string' && msg.includes('已被封禁');

async function rpc(fn, args) {
  const { data, error } = await S.sb.rpc(fn, args);
  if (error) {
    if (isBanErr(error.message)) showBanned(error.message);
    else toast(error.message || '操作失败', true);
    throw error;
  }
  return data;
}

function modal(inner, onMount) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal';
    wrap.innerHTML = `<div class="modal-box">${inner}</div>`;
    document.body.appendChild(wrap);
    const done = (val) => {
      wrap.classList.add('closing');
      setTimeout(() => wrap.remove(), 180);
      resolve(val);
    };
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) done(null); });
    onMount(wrap, done);
  });
}

function confirmBox(title, text, okText = '确定', danger = false) {
  return modal(`
    <h3 class="serif">${esc(title)}</h3>
    <p class="muted">${esc(text)}</p>
    <div class="modal-row">
      <button class="btn ghost" data-x="no">取消</button>
      <button class="btn ${danger ? 'danger' : 'primary'}" data-x="ok">${esc(okText)}</button>
    </div>`, (w, done) => {
    w.querySelector('[data-x=no]').onclick = () => done(false);
    w.querySelector('[data-x=ok]').onclick = () => done(true);
  });
}

function askName(initialName = '') {
  return modal(`
    <h3 class="serif">${initialName ? '修改名字' : '怎么称呼你？'}</h3>
    <p class="muted">${initialName ? '其他玩家会看到新的名字' : '起一个名字，其他玩家会看到它'}</p>
    <input id="nameInput" maxlength="12" placeholder="你的名字" value="${esc(initialName)}" autocomplete="off">
    <div class="modal-row">
      ${initialName ? '<button class="btn ghost" data-x="cancel">取消</button>' : ''}
      <button class="btn primary" data-x="ok">确定</button>
    </div>
    ${initialName ? '' : '<button class="gate-foot center" data-x="sync" type="button">已有账号？用同步码登录</button>'}`, (w, done) => {
    const input = w.querySelector('input');
    const sync = w.querySelector('[data-x=sync]');
    if (sync) sync.onclick = () => enterSyncCode(true);
    setTimeout(() => { input.focus(); input.select(); }, 50);
    const ok = () => {
      const v = input.value.trim().slice(0, 12);
      if (!v) { input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake'); input.focus(); return; }
      S.name = v;
      localStorage.setItem('ddz_name', v);
      done(v);
    };
    w.querySelector('[data-x=ok]').onclick = ok;
    const c = w.querySelector('[data-x=cancel]');
    if (c) c.onclick = () => done(null);
    input.onkeydown = (e) => { if (e.key === 'Enter') ok(); };
  }).then((v) => {
    if (v === null && !S.name) return askName();
    return v;
  });
}

async function changeName() {
  if (S.wallet?.names_locked) { toast('管理员暂时禁止修改名字', true); return; }
  const n = await askName(S.name);
  if (!n) return;
  try { await rpc('hub_set_name', { p_name: n }); } catch { return; }
  toast('名字已修改');
  S.name = n;
  paintMyName();
  document.querySelectorAll('.js-myinitial').forEach((el) => { el.textContent = n.slice(0, 1); });
  if (S.view === 'room') loadRoom();
}

// 名字以服务器登记的为准（同一个账号可能在别的设备上改过名）
function setMyName(n) {
  S.name = n;
  localStorage.setItem('ddz_name', n);
  paintMyName();
  document.querySelectorAll('.js-myinitial').forEach((el) => { el.textContent = initial(n); });
}

// ---------- 我的账号：改名、同步到别的设备 ----------
function openAccount() {
  let poll = null, tick = null;
  return modal(`
    <div class="acc-head">
      ${myAva('lg')}
      <div><h3 class="serif js-myname nbig" data-fx>${myNameHtml()}</h3><div class="acc-sub">${bean(15)}<span>${fmt(S.wallet?.beans)}</span></div></div>
      <button class="btn sm" data-x="rename">${ICON.pencil}改名</button>
    </div>
    <div class="acc-box" id="accSync">
      <b>在另一台设备上登录</b>
      <p class="muted">生成一个同步码，在另一台设备上输入，两边就是同一个账号，欢乐豆和名字都一样。</p>
      <button class="btn primary" data-x="make">生成同步码</button>
    </div>
    <button class="btn acc-ach" data-x="ach">成就和称号</button>
    <div class="acc-links">
      <button class="link-btn" data-x="enter">输入别的设备的同步码</button>
      <span id="accMore"></span>
    </div>`, (w, done) => {
    w.querySelector('.modal-box').classList.add('acc');
    const box = w.querySelector('#accSync');
    const stop = () => { clearInterval(poll); clearInterval(tick); };
    const close = () => { stop(); done(null); };
    let others = 0;
    const more = async () => {
      const { data } = await S.sb.rpc('hub_account');
      if (!data || !w.isConnected) return data;
      others = data.others;
      w.querySelector('#accMore').innerHTML = (data.others ? `<button class="link-btn" data-x="kick">让其他 ${data.others} 台设备退出</button>` : '') +
        (data.linked ? '<button class="link-btn" data-x="leave">这台设备退出账号</button>' : '');
      return data;
    };
    more();
    const make = async () => {
      let r;
      try { r = await rpc('hub_make_sync_code'); } catch { return; }
      stop();
      const end = Date.now() + r.seconds * 1000, before = others;
      box.innerHTML = `
        <b>同步码</b>
        <button class="sync-code" title="点击复制">${r.code}</button>
        <p class="muted"><span id="syncLeft"></span> 内有效，只能用一次。在新设备打开网站，点「用同步码登录」。</p>
        <p class="acc-warn">别发给其他人，拿到它的人能直接用你的账号。</p>`;
      box.querySelector('.sync-code').onclick = async () => {
        try { await navigator.clipboard.writeText(r.code); toast('同步码已复制'); } catch { /* 复制不了就手动抄 */ }
      };
      const again = (title, text) => {
        stop();
        box.innerHTML = `<b>${title}</b><p class="muted">${text}</p><button class="btn" data-x="make">再生成一个</button>`;
      };
      const show = () => {
        const s = Math.max(0, Math.round((end - Date.now()) / 1000)), el = box.querySelector('#syncLeft');
        if (el) el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
        if (!s) again('同步码过期了', '需要的话再生成一个。');
      };
      show();
      tick = setInterval(() => (w.isConnected ? show() : stop()), 1000);
      poll = setInterval(async () => {
        const d = await more();
        if (d && !d.code_active && box.querySelector('.sync-code')) again(d.others > before ? '新设备登录成功' : '同步码已经用掉了', '两台设备现在是同一个账号，可以同时在线。');
      }, 3000);
    };
    w.addEventListener('click', async (e) => {
      const x = e.target.closest('[data-x]')?.dataset.x;
      if (x === 'make') make();
      else if (x === 'rename') { close(); changeName(); }
      else if (x === 'ach') { close(); X.openAchievements(); }
      else if (x === 'enter') { close(); enterSyncCode(); }
      else if (x === 'kick') {
        if (!await confirmBox('让其他设备退出？', '它们会马上失去这个账号，想再用要重新输入同步码。', '全部退出', true)) return;
        try { await rpc('hub_unlink_others'); toast('其他设备已退出'); more(); } catch { /* 已提示 */ }
      } else if (x === 'leave') {
        if (!await confirmBox('这台设备退出账号？', '账号还在其他设备上。这台设备会回到同步之前自己的账号。', '退出', true)) return;
        try { await rpc('hub_unlink_me'); reboot(); } catch { /* 已提示 */ }
      }
    });
  });
}
// 换了账号：清掉旧名字，从首页重新开始
function reboot() {
  localStorage.removeItem('ddz_name');
  location.hash = '#/';
  location.reload();
}
// 用掉一个同步码。成功返回 null（页面会自动刷新），失败返回原因
async function useSyncCode(code) {
  const { data, error } = await S.sb.rpc('hub_use_sync_code', { p_code: code });
  if (data?.banned) { document.querySelectorAll('.modal').forEach((m) => m.remove()); showBanned(data.msg); return null; }
  if (error || !data?.ok) return error?.message || data.msg;
  toast(`已登录「${data.name || '玩家'}」`);
  setTimeout(reboot, 700);
  return null;
}
const looksLikeSync = (v) => /^[A-HJKMNP-Z2-9]{4}[-\s]?[A-HJKMNP-Z2-9]{4}$/i.test(v);

function enterSyncCode(fromGate = false) {
  return modal(`
    <h3 class="serif">输入同步码</h3>
    <p class="muted">在已经登录的设备上，点右上角自己的名字，再点「生成同步码」。</p>
    <input id="syncInput" class="sync-input" maxlength="9" placeholder="XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false">
    <div class="gate-err" id="syncErr"></div>
    ${fromGate ? '' : `<p class="muted small">这台设备会换成那个账号。现在的账号「${esc(S.name)}」不会合并过去，也不会删，退出后就能回来。</p>`}
    <div class="modal-row">
      <button class="btn ghost" data-x="no">取消</button>
      <button class="btn primary" data-x="ok">登录</button>
    </div>`, (w, done) => {
    const input = w.querySelector('input'), err = w.querySelector('#syncErr'), btn = w.querySelector('[data-x=ok]');
    setTimeout(() => input.focus(), 50);
    input.oninput = () => {
      const v = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      input.value = v.length > 4 ? `${v.slice(0, 4)}-${v.slice(4)}` : v;
    };
    const ok = async () => {
      if (btn.disabled) return;
      const bad = (m) => { err.textContent = m; input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake'); input.select(); };
      if (input.value.length < 9) { bad('同步码是 8 位字母和数字'); return; }
      btn.disabled = true;
      const msg = await useSyncCode(input.value);
      btn.disabled = false;
      if (msg) bad(msg);
    };
    btn.onclick = ok;
    w.querySelector('[data-x=no]').onclick = () => done(null);
    input.onkeydown = (e) => { if (e.key === 'Enter') ok(); };
  });
}

const userChip = () => `
  <button class="user-chip" id="rename" title="我的账号">
    ${myAva('xs')}
    <span class="uc-name js-myname" data-fx>${myNameHtml()}</span>
    <span class="uc-icon">${ICON.pencil}</span>
  </button>`;

function fatal(title, html) {
  S.rendered = 'fatal';
  $app.innerHTML = `
    <div class="center-page">
      <div class="panel fatal enter">
        <div class="mark big">♠</div>
        <h2 class="serif">${title}</h2>
        <p class="muted">${html}</p>
      </div>
    </div>`;
}

// ---------- 启动与路由 ----------
async function main() {
  if (!SUPABASE_URL || SUPABASE_URL.includes('YOUR-PROJECT')) {
    fatal('还没有配置 Supabase', '请在 <code>config.js</code> 中填写 SUPABASE_URL 和 SUPABASE_ANON_KEY。');
    return;
  }
  S.sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  let { data: { session } } = await S.sb.auth.getSession();
  if (!session) {
    const { data, error } = await S.sb.auth.signInAnonymously();
    if (error) {
      fatal('登录失败', `${esc(error.message)}<br>请在 Supabase 控制台 Authentication → Sign In / Providers 中开启 <b>Allow anonymous sign-ins</b>。`);
      return;
    }
    session = data.session;
  }
  S.uid = session.user.id;
  const ann = document.createElement('div');
  ann.id = 'announce';
  document.body.insertBefore(ann, $app);
  loadAnnouncement();
  startFlow();
  setInterval(loadAnnouncement, 60000);
  setInterval(() => { if (!document.hidden) checkSignups(); }, 20000);
  window.addEventListener('hashchange', route);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (S.view === 'room') loadRoom();
    else if (S.view === 'lobby') loadLobby();
    else if (S.view === 'hub') loadHubStats();
  });
  window.addEventListener('resize', () => {
    if (S.view === 'room' && S.st && S.st.room.status !== 'waiting') renderHand();
  });
  route();
}

function cleanup() {
  clearTimeout(S.botTimer);
  clearInterval(S.clock);
  document.querySelectorAll('.fun-fx, .draw-fly, .skill-fx, .modes-pop, .sk-modal').forEach((e) => e.remove());
  X.clearThrows();
  clearBooms();
  S.fxKey = S.moleRound = undefined;
  S.lastHand = S.drawn = null;
  S.incoming.clear();
  S.fresh.clear();
  S.bottomPhase = null;
  if (S.onCleanup) { const f = S.onCleanup; S.onCleanup = null; f(); }
  document.documentElement.removeAttribute('data-game');
  if (S.watching && S.roomId) S.sb.rpc('ddz_leave_spectate', { p_room: S.roomId });
  S.watching = false;
  clearInterval(S.ping);
  S.ping = null;
  unmountChat();
  if (S.channel) S.sb.removeChannel(S.channel);
  S.channel = null;
  clearInterval(S.poll);
  S.poll = null;
}

let routeSeq = 0;
// ---------- 全站公告 ----------
async function loadAnnouncement() {
  if (!S.sb) return;
  const { data } = await S.sb.rpc('hub_get_announcement');
  const box = document.getElementById('announce');
  if (!box) return;
  const key = data ? String(data.at) : '';
  if (!data || localStorage.getItem('ddz_ann_closed') === key) {
    box.innerHTML = '';
    box.className = '';
    box.dataset.key = '';
    return;
  }
  if (box.dataset.key === key && box.innerHTML) return;
  box.dataset.key = key;
  box.className = 'show';
  box.innerHTML = `
    <div class="ann-inner">
      <span class="ann-icon">${ICON.megaphone}</span>
      <span class="ann-text">${esc(data.text)}</span>
      <time>${fullTime(data.at)}</time>
      <button class="ann-close" title="关闭这条公告">✕</button>
    </div>`;
  box.querySelector('.ann-close').onclick = () => {
    localStorage.setItem('ddz_ann_closed', key);
    box.className = 'hide';
    setTimeout(() => { box.innerHTML = ''; box.className = ''; }, 250);
  };
}

// 浏览器标签页的标题跟着当前页面走
function setTitle(h = '') {
  const watch = /\/watch\//.test(h) ? '-观战' : '';
  document.title = h.startsWith('#/admin') && S.isAdmin ? '小游戏-管理员后台'
    : h.startsWith('#/shop') ? '小游戏-商店' : h.startsWith('#/lls') ? '狼人杀' + watch : h.startsWith('#/spy') ? '谁是卧底' + watch
      : /^#\/(ddz|room|watch)/.test(h) ? '斗地主' + watch : '小游戏';
}

async function route() {
  cleanup();
  const seq = ++routeSeq;
  const h = location.hash;
  if (!S.access) {
    const { data, error } = await S.sb.rpc('hub_access_status');
    if (seq !== routeSeq) return;
    if (error) {
      fatal('数据库还没有初始化', `${esc(error.message)}<br>请在 Supabase 的 SQL Editor 中运行 setup.sql。`);
      return;
    }
    if (data.ban) { showBanned(data.ban, data.ban_left); return; }
    if (data.user_id) S.uid = data.user_id; // 同步过来的设备：用账号的 ID，不是这台设备自己的
    if (!data.allowed) { if (data.signup) showPending(data.signup); else showGate(); return; }
    if (data.name) setMyName(data.name);
    S.access = true;
    const { data: adm } = await S.sb.rpc('hub_am_admin');
    S.isAdmin = !!adm;
    if (S.isAdmin) paintMyName();
    if (seq !== routeSeq) return;
  }
  if (!S.name) {
    $app.innerHTML = '';
    await askName();
    if (seq !== routeSeq) return;
  }
  setTitle(h);
  if (h.startsWith('#/admin')) { showAdmin(); return; }
  const id = '([0-9a-f-]{36})';
  let m;
  if ((m = h.match(new RegExp('^#/(?:ddz/)?room/' + id, 'i')))) enterRoom(m[1]);
  else if ((m = h.match(new RegExp('^#/(?:ddz/)?watch/' + id, 'i')))) enterRoom(m[1], true);
  else if ((m = h.match(new RegExp('^#/lls/room/' + id, 'i')))) LLS.enterRoom(m[1]);
  else if ((m = h.match(new RegExp('^#/lls/watch/' + id, 'i')))) LLS.enterRoom(m[1], true);
  else if ((m = h.match(new RegExp('^#/spy/room/' + id, 'i')))) SPY.enterRoom(m[1]);
  else if ((m = h.match(new RegExp('^#/spy/watch/' + id, 'i')))) SPY.enterRoom(m[1], true);
  else if (h.startsWith('#/spy')) SPY.showLobby();
  else if (h.startsWith('#/shop')) showShop();
  else if (h.startsWith('#/lls')) LLS.showLobby();
  else if (h.startsWith('#/ddz')) showLobby();
  else showHub();
}

// 一小时内能解封的显示倒计时，到时间自动进去
let banTick;
function banCountdown(left) {
  clearInterval(banTick);
  const el = document.getElementById('banLeft');
  if (!el || !(left > 0) || left > 3600) return;
  const end = Date.now() + left * 1000;
  const tick = () => {
    const s = Math.ceil((end - Date.now()) / 1000);
    if (!el.isConnected || s <= 0) clearInterval(banTick);
    if (!el.isConnected) return;
    if (s <= 0) { S.access = false; route(); return; }
    el.innerHTML = `<b>${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}</b>后自动解封`;
  };
  banTick = setInterval(tick, 500);
  tick();
}
function showBanned(msg, left) {
  cleanup();
  setTitle();
  S.view = 'banned';
  S.access = false;
  S.roomId = null;
  S.st = null;
  S.rendered = 'banned';
  const text = String(msg || '你已被封禁').replace(/^你已被封禁[，,]?/, '');
  $app.innerHTML = `
    <div class="gate">
      <div class="gate-suits" aria-hidden="true">${floatingSuits()}</div>
      <div class="gate-card banned enter">
        <div class="ban-mark">${ICON.ban}</div>
        <h1 class="serif">你已被封禁</h1>
        <p class="muted">${esc(text) || '如有疑问请联系管理员'}</p>
        <div class="ban-left" id="banLeft"></div>
        <button class="btn" id="banRetry">${ICON.refresh}重新检查</button>
        <p class="muted small uid-line">我的 UID：<code>${esc(S.uid)}</code></p>
      </div>
    </div>`;
  document.getElementById('banRetry').onclick = () => { S.access = false; route(); };
  if (left !== undefined) banCountdown(left);
  else S.sb.rpc('hub_access_status').then(({ data }) => { if (S.view === 'banned') banCountdown(data?.ban_left); });
}

// ---------- 访问密钥页 ----------
function floatingSuits() {
  const s = '♠♥♣♦';
  let h = '';
  for (let i = 0; i < 16; i++) {
    h += `<span class="${i % 4 === 1 || i % 4 === 3 ? 'r' : ''}" style="--x:${(i * 37 + 7) % 100}%;--y:${(i * 53 + 11) % 100}%;--d:${(i % 8) * -1.7}s;--s:${0.7 + ((i * 13) % 10) / 9}">${s[i % 4]}</span>`;
  }
  return h;
}

function keyPage({ title, subtitle, placeholder, button, footer, onSubmit }) {
  $app.innerHTML = `
    <div class="gate">
      <div class="gate-suits" aria-hidden="true">${floatingSuits()}</div>
      <div class="gate-corner">${themeBtn()}</div>
      <form class="gate-card enter" id="gateForm" autocomplete="off">
        <div class="mark big">♠</div>
        <h1 class="serif">${title}</h1>
        <p class="muted">${subtitle}</p>
        <div class="gate-field">
          <span class="gf-icon">${ICON.lock}</span>
          <input type="password" id="gateKey" placeholder="${placeholder}" autocomplete="off" spellcheck="false">
          <button class="btn primary" type="submit">${button} ${ICON.arrow}</button>
        </div>
        <div class="gate-err" id="gateErr"></div>
      </form>
      ${footer || ''}
    </div>`;
  const form = document.getElementById('gateForm');
  const input = document.getElementById('gateKey');
  const err = document.getElementById('gateErr');
  const btn = form.querySelector('button');
  setTimeout(() => input.focus(), 100);
  const shake = (msg) => {
    err.textContent = msg;
    form.classList.remove('shake');
    void form.offsetWidth;
    form.classList.add('shake');
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const k = input.value.trim();
    if (!k) { shake('请输入密钥'); return; }
    btn.disabled = true;
    err.textContent = '';
    try {
      const msg = await onSubmit(k);
      if (msg) { shake(msg); input.select(); }
      else form.classList.add('leave');
    } finally {
      btn.disabled = false;
    }
  };
}

// 新号：填名字，发给管理员审核。返回要显示的错误，成功是 null
async function applySignup(key) {
  const v = await modal(`
    <h3 class="serif">申请账号</h3>
    <p class="muted">新账号要管理员同意才能进来</p>
    <input id="suName" maxlength="12" placeholder="你的名字" value="${esc(S.name || '')}" autocomplete="off" aria-label="你的名字">
    <input id="suNote" maxlength="40" placeholder="告诉管理员你是谁（可以不填）" autocomplete="off" aria-label="告诉管理员你是谁">
    <div class="modal-row"><button class="btn ghost" data-x="no">取消</button><button class="btn primary" data-x="ok">提交申请</button></div>
    <button class="gate-foot center" data-x="sync" type="button">已有账号？用同步码登录</button>`, (w, done) => {
    const name = w.querySelector('#suName'), note = w.querySelector('#suNote');
    setTimeout(() => name.focus(), 50);
    const ok = () => {
      if (!name.value.trim()) { name.classList.remove('shake'); void name.offsetWidth; name.classList.add('shake'); name.focus(); return; }
      done({ name: name.value.trim(), note: note.value.trim() });
    };
    w.querySelector('[data-x=ok]').onclick = ok;
    w.querySelector('[data-x=no]').onclick = () => done(null);
    w.querySelector('[data-x=sync]').onclick = () => { done(null); enterSyncCode(true); };
    w.onkeydown = (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') ok(); };
  });
  if (!v) return '还没有申请';
  const { data, error } = await S.sb.rpc('hub_request_signup', { p_key: key, p_name: v.name, p_note: v.note });
  if (error) return error.message;
  if (data?.banned) { setTimeout(() => showBanned(data.msg), 50); return null; }
  if (!data?.ok) return data?.msg || '申请没有发出去，再试一次';
  setTimeout(route, 260);
  return null;
}
// 等管理员审核：每 5 秒看一次，同意了自动进去
function showPending(g) {
  cleanup();
  setTitle();
  S.view = 'pending';
  S.rendered = 'pending';
  S.access = false;
  $app.innerHTML = `
    <div class="gate">
      <div class="gate-suits" aria-hidden="true">${floatingSuits()}</div>
      <div class="gate-corner">${themeBtn()}</div>
      <div class="gate-card pending enter">
        <div class="mark big">${g.rejected ? '✕' : '♠'}</div>
        <h1 class="serif">${g.rejected ? '申请没有通过' : '等管理员同意'}</h1>
        <p class="muted">${g.rejected ? '管理员没有同意这次申请。有疑问可以直接找管理员，一小时后也可以再申请' : `已经用「${esc(g.name)}」申请，管理员同意后这里会自动进去`}</p>
        ${g.rejected ? '<button class="btn" id="suAgain">重新申请</button>' : '<div class="waiting-pill"><span class="pulse-dot"></span>等待审核</div>'}
      </div>
      <button class="btn gate-sync" id="gateSync" type="button">已有账号，用同步码登录</button>
    </div>`;
  document.getElementById('gateSync').onclick = () => enterSyncCode(true);
  const again = document.getElementById('suAgain');
  if (again) again.onclick = () => { cleanup(); showGate(); };
  S.poll = setInterval(async () => {
    if (document.hidden) return;
    const { data } = await S.sb.rpc('hub_access_status');
    if (S.view !== 'pending' || !data) return;
    if (data.allowed || data.ban || !data.signup || data.signup.rejected !== g.rejected) route();
  }, 5000);
}

function showGate() {
  S.view = 'gate';
  S.rendered = 'gate';
  setTitle();
  keyPage({
    title: '小游戏',
    subtitle: '输入访问密钥，或者账号的同步码',
    placeholder: '密钥或同步码',
    button: '进入',
    footer: '<button class="btn gate-sync" id="gateSync" type="button">已有账号，用同步码登录</button>',
    onSubmit: async (k) => {
      let syncMsg = null;
      if (looksLikeSync(k)) { syncMsg = await useSyncCode(k); if (!syncMsg) return null; }
      const { data, error } = await S.sb.rpc('hub_verify_access', { p_key: k });
      if (error) return error.message;
      if (data?.banned) { setTimeout(() => showBanned(data.msg), 50); return null; }
      if (data?.review) return applySignup(k);
      if (!data?.ok) {
        if (data?.msg === '暂时不开放新账号') return '暂时不开放新账号，已有账号请用同步码登录';
        return syncMsg || data?.msg || '密钥错误';
      }
      setTimeout(route, 260); // 重新读一次账号信息
      return null;
    },
  });
  document.getElementById('gateSync').onclick = () => enterSyncCode(true);
}

// ---------- 大厅 ----------
const STATUS = {
  waiting: ['等待中', 'ok'], bidding: ['叫分中', 'live'], playing: ['游戏中', 'live'], finished: ['等待下一局', 'idle'],
};
const modeText = (decks) => (decks === R.FUN ? '娱乐模式' : decks === 2 ? '4-6 人 · 2 副牌' : '3 人 · 1 副牌');
const MAX_MULT = 64; // 倍数上限，数据库里也是这个数
const multText = (m) => `${m} 倍${m >= MAX_MULT ? '（封顶）' : ''}`;
const isFun = (r) => r.decks === R.FUN; // 每局随机玩法，不翻倍
const noBeans = (r) => isFun(r) && !r.bean_rate; // 娱乐模式默认不算欢乐豆，房主可以打开
const funMode = (r) => (isFun(r) && r.status !== 'waiting' ? R.FUN_MODES[r.fun || 'six7'] : null);
const isOpenRoom = (r, ps) => (r.status === 'waiting' || r.status === 'finished') && ps.filter((p) => !p.bot).length < r.max_players; // 机器人会给真人让位
const rateText = (r) => (noBeans(r) ? '不算欢乐豆' : `每分 ${fmt(r.bean_rate ?? 100)} 豆`);
function greet() {
  const h = new Date().getHours();
  if (h < 5) return '夜深了';
  if (h < 11) return '早上好';
  if (h < 13) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
}
const fan = (cards) => `<div class="fan">${cards.map((c, i) => cardHtml(c, 'mini', `--i:${i};--n:${cards.length}`)).join('')}</div>`;

// ---------- 首页：小游戏大厅 ----------
function showHub() {
  S.view = 'hub';
  S.roomId = null;
  S.st = null;
  $app.innerHTML = `
  <div class="page lobby hub${enterCls('hub')}">
    <nav class="nav">
      <div class="brand"><span class="mark">✦</span><span class="serif">小游戏</span></div>
      <div class="nav-right">
        ${themeBtn()}
        <span id="adminSlot">${S.isAdmin ? adminLink() : ''}</span>
        <span class="bean-chip" id="navBeans">${bean(18)}<b class="js-beans">${fmt(S.wallet?.beans)}</b></span>
        ${userChip()}
      </div>
    </nav>
    <main class="lobby-main">
      <div class="hero-row">
        <section class="hero">
          <h1 class="serif"><span class="spark">✻</span>${greet()}，<span class="js-myname">${esc(S.name)}</span></h1>
          <p class="muted">挑一个游戏，和朋友来一局。所有游戏共用一个欢乐豆钱包。</p>
        </section>
        <section class="wallet" id="wallet">
          <div class="wallet-top">
            <div class="wallet-icon">${bean(44, 'float')}</div>
            <div>
              <div class="wallet-label">我的欢乐豆</div>
              <div class="wallet-num serif js-beans" data-v="${S.wallet?.beans || 0}">${fmt(S.wallet?.beans)}</div>
              <div class="wallet-relief" id="reliefNote">${reliefText()}</div>
            </div>
            <button class="btn sm wallet-send" id="sendBeans" ${S.wallet?.transfer ? '' : 'hidden'}>转账</button>
          </div>
          <div class="wallet-actions">
            <button class="btn primary sm" id="claim" ${S.wallet && !S.wallet.can_claim ? 'disabled' : ''}>${S.wallet && !S.wallet.can_claim ? '今日已领取' : claimText()}</button>
            <a class="btn sm" href="#/shop">商店</a>
            <button class="btn sm" id="achBtn">成就</button>
          </div>
        </section>
      </div>
      <div id="current"></div>
      <div class="lobby-grid">
        <section>
          <div class="sec-head"><h2 class="serif">游戏</h2></div>
          <div class="game-tiles">
            <a class="game-tile ddz" href="#/ddz">
              <div class="gt-art">${fan([53, 52, 47, 22])}</div>
              <div class="gt-body">
                <div class="gt-title serif">斗地主</div>
                <div class="gt-desc">3 人 1 副牌 / 4-6 人 2 副牌 · 叫分、炸弹、春天，还有 67 和 AK47</div>
                <div class="gt-stat" id="stat-ddz">&nbsp;</div>
              </div>
              <span class="tile-go">进入 ${ICON.arrow}</span>
            </a>
            <a class="game-tile lls" href="#/lls">
              <div class="gt-art"><div class="moon"></div><span class="wolf">🐺</span><i></i><i></i><i></i></div>
              <div class="gt-body">
                <div class="gt-title serif">狼人杀</div>
                <div class="gt-desc">6 / 9 / 12 人局 · 暗牌局，结束前不公开任何身份 · 系统自动当法官</div>
                <div class="gt-stat" id="stat-lls">&nbsp;</div>
              </div>
              <span class="tile-go">进入 ${ICON.arrow}</span>
            </a>
            <a class="game-tile spy" href="#/spy" ${localStorage.getItem('hub_spy') ? '' : 'hidden'}>
              <div class="gt-art">${SPY.SPY_ART}</div>
              <div class="gt-body">
                <div class="gt-title serif">谁是卧底</div>
                <div class="gt-desc">3-10 人 · 每人一个词，有人的词不太一样 · 轮流描述，投票找出他</div>
                <div class="gt-stat" id="stat-spy">&nbsp;</div>
              </div>
              <span class="tile-go">进入 ${ICON.arrow}</span>
            </a>
          </div>
        </section>
        <aside class="rank-sec">
          <div class="sec-head"><h2 class="serif">欢乐豆排行</h2></div>
          <div class="rank" id="rank"><div class="rank-row skeleton"></div><div class="rank-row skeleton"></div></div>
        </aside>
      </div>
    </main>
    <footer class="foot"><button class="uid-chip" id="myUid" title="点击复制">我的 UID：<code>${esc(S.uid)}</code></button></footer>
  </div>`;
  document.getElementById('rename').onclick = openAccount;
  document.getElementById('claim').onclick = claimBeans;
  document.getElementById('achBtn').onclick = X.openAchievements;
  document.getElementById('sendBeans').onclick = openTransfer;
  X.checkAchievements();
  document.getElementById('myUid').onclick = async () => {
    try { await navigator.clipboard.writeText(S.uid); toast('UID 已复制'); } catch { prompt('你的 UID：', S.uid); }
  };
  refreshAdmin();
  loadWallet();
  loadRank();
  loadHubStats();
  S.poll = setInterval(() => { if (!document.hidden) { loadHubStats(); loadWallet(); } }, 15000);
}

async function loadHubStats() {
  const [d, l, dp, lp, y, yp] = await Promise.all([
    S.sb.from('ddz_rooms').select('id,status'),
    S.sb.from('lls_rooms').select('id,name,status'),
    S.sb.from('ddz_players').select('room_id').eq('user_id', S.uid),
    S.sb.from('lls_players').select('room_id').eq('user_id', S.uid),
    S.sb.from('spy_rooms').select('id,status'),
    S.sb.from('spy_players').select('room_id').eq('user_id', S.uid),
  ]);
  if (S.view !== 'hub') return;
  const stat = (rows, live) => {
    if (!rows) return '';
    const n = rows.length, p = rows.filter((r) => live.includes(r.status)).length;
    return n ? `<span class="pulse-dot"></span>${n} 个房间${p ? ` · ${p} 局进行中` : ''}` : '还没有房间，去开一局';
  };
  const sd = document.getElementById('stat-ddz'), sl = document.getElementById('stat-lls');
  if (sd) sd.innerHTML = stat(d.data, ['bidding', 'playing']);
  if (sl) sl.innerHTML = stat(l.data, ['playing']);
  // 数据库还没更新时没有这张表，先不显示入口
  const sy = document.getElementById('stat-spy');
  if (sy && y.data) { sy.innerHTML = stat(y.data, ['playing']); sy.closest('.game-tile').hidden = false; localStorage.setItem('hub_spy', '1'); }
  const cur = document.getElementById('current');
  if (!cur) return;
  const banners = [];
  if (dp.data?.length) banners.push(`<a class="current-banner" href="#/ddz/room/${dp.data[0].room_id}"><span class="pulse-dot"></span><span>你在一个<b>斗地主</b>房间里</span><span class="cb-go">回到房间 ${ICON.arrow}</span></a>`);
  if (lp.data?.length) banners.push(`<a class="current-banner" href="#/lls/room/${lp.data[0].room_id}"><span class="pulse-dot"></span><span>你在一个<b>狼人杀</b>房间里</span><span class="cb-go">回到房间 ${ICON.arrow}</span></a>`);
  if (yp.data?.length) banners.push(`<a class="current-banner" href="#/spy/room/${yp.data[0].room_id}"><span class="pulse-dot"></span><span>你在一个<b>谁是卧底</b>房间里</span><span class="cb-go">回到房间 ${ICON.arrow}</span></a>`);
  cur.innerHTML = banners.join('');
}

function showLobby() {
  S.view = 'lobby';
  S.roomId = null;
  S.st = null;
  S.lobbyAnimated = false;
  $app.innerHTML = `
  <div class="page lobby${enterCls('lobby')}">
    <nav class="nav">
      <a class="brand back-brand" href="#/">${ICON.back}<span class="mark">♠</span><span class="serif">斗地主</span></a>
      <div class="nav-right">
        ${themeBtn()}
        <span id="adminSlot">${S.isAdmin ? adminLink() : ''}</span>
        <span class="bean-chip" id="navBeans">${bean(18)}<b class="js-beans">${fmt(S.wallet?.beans)}</b></span>
        ${userChip()}
      </div>
    </nav>
    <main class="lobby-main">
      <section class="hero game-hero">
        <h1 class="serif"><span class="spark">♠</span>斗地主</h1>
        <p class="muted">创建一个房间，或者加入朋友的牌局。</p>
      </section>
      <div id="current"></div>
      <section class="quick">
        <div class="sec-head">
          <h2 class="serif">开一局</h2>
          <label class="check sp-check"><input type="checkbox" id="allowSpecial" ${localStorage.getItem('ddz_special') === '0' ? '' : 'checked'}><span>允许特殊牌</span></label>
          <label class="check sp-check"><input type="checkbox" id="useTimer" ${localStorage.getItem('ddz_timer') === '0' ? '' : 'checked'}><span>20 秒倒计时</span></label>
          <input id="roomname" class="room-name" maxlength="20" placeholder="房间名（可选）" autocomplete="off">
        </div>
        <div class="tiles">
          <button class="mode-tile" data-mode="classic">
            ${fan([52, 47, 22])}
            <div class="tile-body">
              <div class="tile-title">经典三人</div>
              <div class="tile-desc">1 副牌 · 每人 17 张 · 底牌 3 张</div>
            </div>
            <span class="tile-go">创建 ${ICON.arrow}</span>
          </button>
          <button class="mode-tile" data-mode="multi">
            ${fan([53, 52, 45, 99, 18])}
            <div class="tile-body">
              <div class="tile-title">多人混战</div>
              <div class="tile-desc">4-6 人 · 2 副牌 · 一个地主对其余农民</div>
            </div>
            <span class="tile-go">创建 ${ICON.arrow}</span>
          </button>
          <button class="mode-tile wide" data-mode="fun">
            ${fan([12, 17, 53, 1])}
            <div class="tile-body">
              <div class="tile-title">娱乐模式${X.modesHelp()}</div>
              <div class="tile-desc">3-6 人 · 每局随机一种玩法 · 算不算欢乐豆由房主定</div>
            </div>
            <span class="tile-go">创建 ${ICON.arrow}</span>
          </button>
        </div>
      </section>
      <div class="lobby-grid single">
      <section class="rooms-sec">
        <div class="sec-head">
          <h2 class="serif">房间</h2>
          <div class="tabs" id="tabs">
            <button data-f="all">全部 <i id="c-all">0</i></button>
            <button data-f="open">可加入 <i id="c-open">0</i></button>
            <button data-f="live">游戏中 <i id="c-live">0</i></button>
          </div>
          <button class="icon-btn" id="reload" title="刷新">${ICON.refresh}</button>
        </div>
        <div id="rooms" class="rooms">${'<div class="room-card skeleton"></div>'.repeat(3)}</div>
      </section>
      </div>
    </main>
  </div>`;
  document.getElementById('rename').onclick = openAccount;
  document.getElementById('reload').onclick = (e) => {
    const b = e.currentTarget;
    b.classList.remove('spin');
    void b.offsetWidth;
    b.classList.add('spin');
    loadLobby();
  };
  document.querySelectorAll('.mode-tile').forEach((b) => { b.onclick = () => createRoom(b.dataset.mode, b); });
  const spc = document.getElementById('allowSpecial');
  if (spc) spc.onchange = () => localStorage.setItem('ddz_special', spc.checked ? '1' : '0');
  const tmr = document.getElementById('useTimer');
  tmr.onchange = () => localStorage.setItem('ddz_timer', tmr.checked ? '1' : '0');
  refreshAdmin().then(loadRoomLock);
  loadWallet();
  document.querySelectorAll('#tabs button').forEach((b) => {
    b.onclick = () => { S.filter = b.dataset.f; renderRooms(); };
  });
  S.channel = S.sb
    .channel('lobby')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'ddz_rooms' }, () => {
      clearTimeout(S.lobbyTimer);
      S.lobbyTimer = setTimeout(loadLobby, 300);
    })
    .subscribe();
  S.poll = setInterval(() => { if (!document.hidden) { loadLobby(); loadWallet(); } }, 15000);
  loadLobby();
}

// 管理员是否暂停了创建房间
async function loadRoomLock() {
  const { data } = await S.sb.rpc('hub_room_lock');
  const sec = document.querySelector('.quick');
  if (!sec || !data) return;
  sec.querySelector('.lock-note')?.remove();
  const locked = !!data.locked;
  const blocked = locked && !S.isAdmin;
  sec.classList.toggle('locked', blocked);
  sec.querySelectorAll('.mode-tile').forEach((b) => { b.disabled = blocked; });
  if (!locked) return;
  const note = document.createElement('div');
  note.className = 'lock-note';
  note.innerHTML = `${ICON.lock}<span>${esc(data.msg || '管理员暂时关闭了创建房间')}${S.isAdmin ? '（你是管理员，仍然可以创建）' : '，可以先加入已有的房间'}</span>`;
  sec.querySelector('.sec-head').after(note);
}

async function refreshAdmin() {
  const { data } = await S.sb.rpc('hub_am_admin');
  if (S.isAdmin !== !!data) { S.isAdmin = !!data; paintMyName(); }
  const slot = document.getElementById('adminSlot');
  if (slot) slot.innerHTML = S.isAdmin ? adminLink() : '';
  checkSignups();
}
const signupDot = () => `<b class="su-dot js-signups" ${S.signups ? '' : 'hidden'}>${S.signups || ''}</b>`;
const adminLink = () => `<a class="btn sm admin-btn" href="#/admin">${ICON.shield}<span>管理员模式</span>${signupDot()}</a>`;
// 管理员：有人申请账号时提醒，数字标在「管理员模式」和「注册审核」上
async function checkSignups() {
  if (!S.isAdmin || !S.access) return;
  const { data } = await S.sb.rpc('hub_admin_signup_count');
  if (!data) return; // 数据库还没更新
  const fresh = data.n && data.at !== S.signupAt;
  if (fresh) toast(data.n > 1 ? `有 ${data.n} 个人在等你审核账号` : `「${data.last}」申请账号，等你审核`);
  const changed = S.signups !== data.n || fresh;
  S.signupAt = data.at;
  S.signups = data.n;
  document.querySelectorAll('.js-signups').forEach((e) => { e.textContent = data.n || ''; e.hidden = !data.n; });
  if (changed && S.view === 'admin' && S.adminTab === 'signups') adminSignups(document.getElementById('adminMain'));
}

async function loadWallet() {
  const { data, error } = await S.sb.rpc('hub_my_wallet', { p_name: S.name });
  if (error && isBanErr(error.message)) { showBanned(error.message); return; }
  if (error || !data) return;
  S.wallet = data;
  refreshMe();
  if (data.name && data.name !== S.name) setMyName(data.name);
  if (data.name_reset && data.name) toast(`你的名字已被管理员重置为「${data.name}」`);
  document.querySelectorAll('.js-beans').forEach((el) => countUp(el, data.beans));
  showIncoming(data.incoming);
  if (data.relief) toast(`豆不到 10,000，救济金到账 +${fmt(data.relief)} 豆（7 天一次）`);
  const sb = document.getElementById('sendBeans');
  if (sb) sb.hidden = !data.transfer; // 数据库还没更新时先不显示
  const rl = document.getElementById('reliefNote');
  if (rl) rl.textContent = reliefText();
  const c = document.getElementById('claim');
  if (c) { c.disabled = !data.can_claim; c.textContent = data.can_claim ? claimText() : '今日已领取'; }
}

async function loadRank() {
  const { data, error } = await S.sb.rpc('hub_bean_rank');
  const box = document.getElementById('rank');
  if (!box || error) return;
  if (!data.length) { box.innerHTML = '<div class="empty small"><p>还没有人上榜</p></div>'; return; }
  box.innerHTML = data.map((r, i) => `
    <div class="rank-row rise${r.me ? ' me' : ''}${r.banned ? ' banned' : ''}" style="--i:${i}">
      <span class="rank-no n${i + 1}">${i + 1}</span>
      ${r.banned
        ? `<span class="ava-ban" title="封禁中"><span class="avatar xs">${initial(r.name)}</span>${ICON.banMark}</span>`
        : ava(r, 'xs')}
      <span class="rank-name"><span class="rn">${nameHtml(r.name, r.admin, 'nmt', r.look?.n)}${r.admin ? adminTag(true) : ''}</span>${r.banned ? '' : X.titleTag(r.title)}</span>
      ${beans(r.beans)}
    </div>`).join('');
}

// 豆不到 10,000、这周的救济金又领过了：写明什么时候能再领
function reliefText() {
  const t = S.wallet?.relief_next;
  if (!t) return '';
  const d = new Date(t);
  return `救济金 ${d.getMonth() + 1} 月 ${d.getDate()} 日 ${hhmm(t)} 后可以再领`;
}
const claimText = () => (S.wallet ? `${S.wallet.weekend ? '周末' : '每日'}领取 +${fmt(S.wallet.daily ?? 500)}` : '每日领取'); // 资产的 5%，周末 10%，由数据库算
async function claimBeans(e) {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    const r = await rpc('hub_claim_beans');
    S.wallet = { ...S.wallet, beans: r.beans, can_claim: false };
    document.querySelectorAll('.js-beans').forEach((el) => countUp(el, r.beans));
    btn.textContent = '今日已领取';
    const icon = document.querySelector('.wallet-icon');
    if (icon) {
      for (let i = 0; i < 8; i++) {
        const b = document.createElement('span');
        b.className = 'bean-burst';
        b.style.cssText = `--a:${i * 45}deg;--d:${i * 30}ms`;
        b.innerHTML = bean(18);
        icon.appendChild(b);
        setTimeout(() => b.remove(), 1000);
      }
    }
    toast(`领取成功，+${fmt(r.added)} 欢乐豆`);
    loadRank();
  } catch {
    btn.disabled = false;
  }
}

async function createRoom(mode, btn) {
  if (S.busy) return;
  S.busy = true;
  btn.classList.add('loading');
  try {
    const id = await rpc('ddz_create_room', {
      p_name: S.name, p_room_name: document.getElementById('roomname').value, p_mode: mode,
      p_special: document.getElementById('allowSpecial')?.checked !== false,
      ...(document.getElementById('useTimer')?.checked === false ? { p_timer: false } : {}), // 默认就是开，数据库没更新时也能照常开房
    });
    location.hash = `#/ddz/room/${id}`;
  } catch {
    btn.classList.remove('loading');
  } finally {
    S.busy = false;
  }
}

async function loadLobby() {
  const load = () => S.sb.from('ddz_rooms')
    .select(`id,name,decks,min_players,max_players,status,host,updated_at,bean_rate,allow_special,players:ddz_players(name,seat,user_id${S.noBots ? '' : ',bot'})`)
    .order('created_at', { ascending: false }).limit(100);
  let [rooms, mine] = await Promise.all([load(), S.sb.from('ddz_players').select('room_id').eq('user_id', S.uid)]);
  // 数据库还没更新到有机器人的版本：没有 bot 这一列，照旧显示
  if (rooms.error && !S.noBots && /bot/.test(rooms.error.message)) { S.noBots = true; rooms = await load(); }
  if (S.view !== 'lobby') return;
  if (rooms.error) {
    document.getElementById('rooms').innerHTML = `<div class="empty"><p>加载失败：${esc(rooms.error.message)}</p></div>`;
    return;
  }
  const fresh = Date.now() - 6 * 3600 * 1000;
  S.lobby = {
    rooms: rooms.data.filter((r) => new Date(r.updated_at).getTime() > fresh),
    mine: new Set((mine.data || []).map((x) => x.room_id)),
  };
  renderRooms();
}

function renderRooms() {
  if (!S.lobby || S.view !== 'lobby') return;
  const { rooms, mine } = S.lobby;
  const isOpen = (r) => isOpenRoom(r, r.players);
  const isLive = (r) => r.status === 'bidding' || r.status === 'playing';
  document.getElementById('c-all').textContent = rooms.length;
  document.getElementById('c-open').textContent = rooms.filter(isOpen).length;
  document.getElementById('c-live').textContent = rooms.filter(isLive).length;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.f === S.filter));

  const cur = rooms.find((r) => mine.has(r.id));
  document.getElementById('current').innerHTML = cur
    ? `<a class="current-banner" href="#/ddz/room/${cur.id}">
         <span class="pulse-dot"></span>
         <span>你正在房间「<b>${esc(cur.name)}</b>」中</span>
         <span class="cb-go">回到房间 ${ICON.arrow}</span>
       </a>`
    : '';

  const list = rooms.filter((r) => (S.filter === 'open' ? isOpen(r) : S.filter === 'live' ? isLive(r) : true));
  const box = document.getElementById('rooms');
  const anim = !S.lobbyAnimated;
  S.lobbyAnimated = true;
  if (!list.length) {
    box.innerHTML = `
      <div class="empty${anim ? ' rise' : ''}">
        <div class="empty-suits"><span>♠</span><span class="r">♥</span><span>♣</span><span class="r">♦</span></div>
        <p>${S.filter === 'all' ? '还没有房间，在上面开一局吧' : '没有符合条件的房间'}</p>
      </div>`;
    return;
  }
  box.innerHTML = list.map((r, i) => {
    const ps = [...r.players].sort((a, b) => a.seat - b.seat);
    const cnt = ps.length;
    const inRoom = mine.has(r.id);
    const canJoin = inRoom || isOpen(r);
    const label = inRoom ? '回到房间' : canJoin ? '加入' : cnt >= r.max_players ? '已满' : '进行中';
    const [stText, stCls] = STATUS[r.status] || [r.status, 'idle'];
    const avatars = Array.from({ length: r.max_players }, (_, k) => {
      const p = ps[k];
      return p ? ava({ name: p.name, bot: p.bot }, 'xs', ` title="${esc(p.name)}${p.bot ? '（机器人）' : ''}"`) : '<span class="avatar xs empty"></span>';
    }).join('');
    return `
      <div class="room-card${anim ? ' rise' : ''}${inRoom ? ' mine' : ''}" style="--i:${i}">
        <div class="rc-head">
          <div class="rc-name">${esc(r.name)}</div>
          <span class="status ${stCls}"><i></i>${stText}</span>
        </div>
        <div class="rc-mode">${modeText(r.decks)} · ${rateText(r)}${r.allow_special === false ? ' · 无特殊牌' : ''}</div>
        <div class="rc-foot">
          <div class="avatars">${avatars}</div>
          <span class="rc-count">${cnt}/${r.max_players}</span>
          ${canJoin || inRoom
            ? `<button class="btn sm primary" data-join="${r.id}">${label}</button>`
            : `<button class="btn sm" data-watch="${r.id}">${ICON.eye}观战</button>`}
        </div>
      </div>`;
  }).join('');
  box.querySelectorAll('[data-join]').forEach((b) => {
    b.onclick = () => { location.hash = `#/ddz/room/${b.dataset.join}`; };
  });
  box.querySelectorAll('[data-watch]').forEach((b) => {
    b.onclick = () => { location.hash = `#/ddz/watch/${b.dataset.watch}`; };
  });
}

// ---------- 房间 ----------
async function enterRoom(id, watch = false) {
  S.view = 'room';
  S.roomId = id;
  S.st = null;
  S.selected.clear();
  S.hints = null;
  S.prevActs = {};
  S.rendered = null;
  $app.innerHTML = '<div class="center-page"><div class="spinner"></div></div>';
  try {
    if (watch) {
      const r = await rpc('ddz_spectate_room', { p_room: id, p_name: S.name });
      if (r === 'player') { location.hash = `#/ddz/room/${id}`; return; }
    } else {
      await rpc('ddz_join_room', { p_room: id, p_name: S.name });
    }
  } catch {
    location.hash = '#/ddz';
    return;
  }
  if (S.roomId !== id) return;
  if (!S.wallet) loadWallet(); // 在房间里刷新网页：没经过大厅，自己的打扮和要扔的东西还没读
  S.watching = watch;
  if (watch) S.ping = setInterval(() => S.sb.rpc('ddz_spectate_room', { p_room: id, p_name: S.name }), 20000);
  mountChat();
  S.channel = S.sb
    .channel('room-' + id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'ddz_rooms', filter: `id=eq.${id}` }, () => loadRoom())
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ddz_messages', filter: `room_id=eq.${id}` },
      (payload) => (payload && payload.new ? addMsgs([payload.new], true) : syncChat()))
    .on('broadcast', { event: 'throw' }, ({ payload }) => X.onThrow(payload))
    .subscribe((status) => { if (status === 'SUBSCRIBED') { loadRoom(); syncChat(); } });
  S.poll = setInterval(() => { loadRoom(); syncChat(); }, 8000);
  loadChat();
  await loadRoom();
}

async function loadRoom() {
  const id = S.roomId;
  if (!id || S.view !== 'room') return;
  const seq = ++S.loadSeq;
  const { data, error } = await S.sb.rpc('ddz_get_state', { p_room: id });
  if (seq !== S.loadSeq || S.roomId !== id || S.view !== 'room') return;
  if (error) { if (isBanErr(error.message)) showBanned(error.message); else toast(error.message, true); return; }
  if (!data.room) { toast('房间已解散'); location.hash = '#/ddz'; return; }
  if (!S.watching && !data.players.some((p) => p.user_id === S.uid)) { toast('你已离开该房间'); location.hash = '#/ddz'; return; }
  const prev = S.st;
  if (prev && prev.room.ver === data.room.ver && JSON.stringify(prev.hand) === JSON.stringify(data.hand)) return;
  S.st = data;
  S.turnEnd = data.turn_left == null ? 0 : Date.now() + data.turn_left * 1000;
  // 没在结算，豆却变多了：多半是别人转账，去读一下是谁
  const rich = (st) => st?.players.find((p) => p.user_id === S.uid)?.beans ?? 0;
  if (prev && prev.room.status === data.room.status && rich(data) > rich(prev)) loadWallet();
  const before = [...adminIds].sort().join();
  for (const pl of data.players) { if (pl.is_admin) adminIds.add(pl.user_id); else adminIds.delete(pl.user_id); }
  if (before !== [...adminIds].sort().join()) rerenderChat();
  const hand = new Set(data.hand || []);
  for (const c of [...S.selected]) if (!hand.has(c)) S.selected.delete(c);
  if (!prev || prev.room.ver !== data.room.ver) { S.hints = null; S.hintIdx = 0; }
  renderRoom();
}

const me = () => S.st.players.find((p) => p.user_id === S.uid);
// 观战时用 1 号位的视角
const viewer = () => (S.watching ? S.st.players.find((p) => p.seat === 0) || S.st.players[0] : me());
const canJoinNow = () => isOpenRoom(S.st.room, S.st.players);
const hasBot = () => S.st.players.some((p) => p.bot);
const canAddBot = () => isHost() && !S.watching && S.st.players.length < S.st.room.max_players && 'bot' in S.st.players[0]; // 没有 bot 这个字段说明数据库还没更新
const bySeat = (s) => S.st.players.find((p) => p.seat === s);
const isHost = () => S.st.room.host === S.uid;
const inGame = () => ['bidding', 'playing'].includes(S.st.room.status);

async function leave() {
  if (S.watching) { location.hash = '#/ddz'; return; }
  const room = S.roomId, playing = inGame();
  if (playing) {
    // 中途退出判负（管理员、等不到别人出牌的、只和机器人打的除外），扣多少由数据库算：null = 不用扣，0 = 这局不算豆
    const cost = async () => (await S.sb.rpc('ddz_quit_penalty', { p_room: room })).data;
    const free = (c) => c === null || c === undefined || c === false;
    const farmer = () => S.st.room.status === 'playing' && me()?.seat !== S.st.room.landlord_seat; // 农民连队友的一起赔
    const warn = (c) => confirmBox('中途退出？', c === true ? '本局会取消，你会被封号 5 分钟。' // 数据库还没更新
      : c ? `会判你负，按现在的底分和倍数扣 ${fmt(c)} 豆${farmer() ? '（农民退出要连队友的一起赔）' : ''}。` : '会判你负，本局取消。这局不算欢乐豆，不会扣豆。', '仍要退出', true);
    let c = await cost();
    if (free(c)) {
      if (!await confirmBox('离开房间？', '现在离开会取消本局，其他玩家需要重新开始。', '离开', true)) return;
      c = await cost();
      if (!free(c) && !await warn(c)) return;
    } else if (!await warn(c)) return;
  }
  try { await rpc('ddz_leave_room', { p_room: room }); } catch { return; }
  if (playing) S.access = false; // 重新检查一次，被封了就直接显示封禁页
  location.hash = '#/ddz';
}

// ---------- 投降 ----------
// 地主点了就算输；农民要所有真人队友都同意。S.st.giveup 没有就是不能投降（没在打、观战、数据库还没更新）
function giveupButton() {
  const g = S.st.giveup, my = me();
  if (!g || !my || S.watching) return '';
  const on = g.seats.includes(my.seat), n = g.seats.length;
  const tip = on ? '你想投降，正在等队友同意' : n ? '队友想投降' : '投降';
  return `<button class="giveup${on ? ' on' : n ? ' ask' : ''}" id="giveup" title="${tip}" aria-label="${tip}">${ICON.flag}${n ? `<span class="gu-n">${n}/${g.need}</span>` : ''}</button>`;
}
const seatNames = (ss) => ss.map((s) => bySeat(s)?.name || '').join('、');
async function giveupDialog() {
  const g = S.st.giveup, my = me(), room = S.st.room;
  if (!g || !my) return;
  if (g.seats.includes(my.seat)) {
    if (await confirmBox('不投降了？', `还在等队友同意（${g.seats.length}/${g.need}）。撤回以后继续打。`, '撤回投降')) act('ddz_surrender', { p_on: false });
    return;
  }
  const lord = my.seat === room.landlord_seat, mole = S.st.mole ?? null, n = S.st.players.length;
  // 按现在的倍数算，不算春天；有暗地主时地主少赔两份
  const units = Math.max(room.bid, 1) * Math.min(MAX_MULT, room.multiplier) * (lord ? (mole === null ? n - 1 : n - 3) : 1);
  const cost = nowRate() ? `${lord ? '' : '每人'}扣 ${fmt(lord ? Math.min(units * nowRate(), my.beans ?? Infinity) : units * nowRate())} 豆` : '这局不算欢乐豆，不会扣豆';
  const asked = g.seats.length ? `${seatNames(g.seats)} 想投降。` : '';
  const text = lord ? `地主投降，这局就算农民赢。按现在的倍数${cost}。`
    : my.seat === mole ? `${asked}农民都同意投降的话，你和地主就赢了。`
    : `${asked}${g.need - g.seats.length > 1 ? '要所有农民都同意才会投降。' : '你同意后，这局马上算地主赢。'}投降后${nowRate() ? '按现在的倍数' : ''}${cost}。`;
  if (await confirmBox(g.seats.length ? '同意投降？' : '投降？', text, g.seats.length ? '同意投降' : '投降', true)) act('ddz_surrender', { p_on: true });
}
// 队友刚提出投降：提醒一下
function giveupNotice() {
  const g = S.st.giveup, my = me(), key = g && my ? `${S.st.room.id}:${S.st.room.round}` : null;
  const old = S.giveupSeen?.key === key ? S.giveupSeen.seats : [];
  S.giveupSeen = { key, seats: g?.seats || [] };
  if (!key) return;
  const fresh = g.seats.filter((s) => s !== my.seat && !old.includes(s));
  if (fresh.length && !g.seats.includes(my.seat)) toast(`${seatNames(fresh)} 想投降，点左边的小旗子可以同意`);
}

async function act(fn, args) {
  if (S.busy) return false;
  S.busy = true;
  try {
    await rpc(fn, { p_room: S.roomId, ...args });
    return true;
  } catch {
    return false;
  } finally {
    S.busy = false;
    loadRoom();
  }
}

// 机器人在数据库里出牌，房间里的人负责叫它。座位最前的真人先叫，他掉线了后面的人接着叫；
// 带着 ver，几个人同时叫也只会走一步
function driveBot() {
  clearTimeout(S.botTimer);
  const { room, players, spectators } = S.st;
  if (!inGame() || !bySeat(room.turn_seat)?.bot) return;
  const people = [...players].filter((p) => !p.bot).sort((a, b) => a.seat - b.seat).map((p) => p.user_id);
  const at = S.watching ? people.length + Math.max(0, (spectators || []).findIndex((x) => x.user_id === S.uid)) : people.indexOf(S.uid);
  const first = room.status === 'bidding' && !room.bid_count; // 等发牌、揭晓玩法的动画放完
  const dealing = room.status !== 'playing' ? 0 : S.bidKey === roundKey(room) && S.bottomKey !== S.bidKey ? BOTTOM_MS : Math.max(0, S.bottomEnd - Date.now()); // 等底牌的动画放完
  const step = async () => {
    if (S.view !== 'room' || S.roomId !== room.id) return;
    await S.sb.rpc('ddz_bot_step', { p_room: room.id, p_ver: room.ver });
    if (S.view !== 'room' || S.roomId !== room.id) return;
    await loadRoom();
    if (S.st?.room.id === room.id && S.st.room.ver === room.ver) S.botTimer = setTimeout(step, 3000); // 没走成（断网之类），过会儿再叫
  };
  S.botTimer = setTimeout(step, (first ? (isFun(room) ? 5200 : 1800) : Math.max(dealing + 300, 1000 + Math.random() * 900)) + at * 2500);
}

// 出牌倒计时：刚轮到时动画没放完，最多显示 20。到时间由房间里的人叫数据库自动不要：先是他自己，没反应别人接着叫
const clockNum = () => Math.min(20, Math.max(0, Math.ceil((S.turnEnd - Date.now()) / 1000)));
const clockHtml = () => (S.turnEnd ? `<div class="turn-clock${clockNum() <= 5 ? ' hurry' : ''}" role="timer" aria-label="剩余时间" style="--p:${clockNum() * 5}%"><b>${clockNum()}</b></div>` : '');
function driveClock() {
  clearInterval(S.clock);
  const { room, players } = S.st;
  if (!inGame() || !S.turnEnd) return;
  const turn = bySeat(room.turn_seat)?.user_id;
  const others = players.filter((p) => !p.bot && p.user_id !== turn).map((p) => p.user_id);
  const at = turn === S.uid ? 0 : 1 + (S.watching ? others.length : Math.max(0, others.indexOf(S.uid)));
  let next = S.turnEnd + 200 + at * 1500;
  S.clock = setInterval(() => {
    if (S.view !== 'room' || S.roomId !== room.id) { clearInterval(S.clock); return; }
    const el = document.querySelector('.turn-clock'), n = clockNum();
    if (el && el.textContent !== String(n)) {
      el.firstChild.textContent = n;
      el.style.setProperty('--p', `${n * 5}%`);
      el.classList.toggle('hurry', n <= 5);
    }
    if (Date.now() < next) return;
    next = Date.now() + 3000; // 没走成（断网之类），过会儿再叫
    S.sb.rpc('ddz_turn_timeout', { p_room: room.id, p_ver: room.ver }).then(({ data }) => {
      if (S.view !== 'room' || S.roomId !== room.id) return;
      if (data && turn === S.uid && !S.watching) { S.selected.clear(); toast(data === 'play' ? '时间到，自动出了最小的一张' : data === 'bid' ? '时间到，自动不叫' : '时间到，自动不要'); }
      loadRoom();
    });
  }, 250);
}

function renderRoom() {
  driveBot();
  driveClock();
  document.getElementById('chat')?.classList.toggle('in-game', S.st.room.status !== 'waiting');
  if (S.st.room.status === 'waiting') renderWaiting();
  else renderTable();
}

function roomNav(extra = '') {
  const r = S.st.room;
  return `
    <nav class="nav room-nav">
      <button class="btn ghost sm" id="leave">${ICON.back}<span>离开</span></button>
      <div class="nav-title"><span class="serif">${esc(r.name)}</span><span class="chip">${funMode(r)?.name || modeText(r.decks)}</span></div>
      <div class="nav-right">${watchChip()}${extra}${themeBtn('icon-only')}${userChip()}</div>
    </nav>`;
}

function watchChip() {
  const sp = S.st.spectators || [];
  if (!sp.length) return '';
  return `<span class="watch-chip" title="观战：${esc(sp.map((x) => x.name).join('、'))}">${ICON.eye}<b>${sp.length}</b><span class="wc-label"> 人观战</span></span>`;
}

function bindNav() {
  document.getElementById('leave').onclick = leave;
  document.getElementById('rename').onclick = openAccount;
}

// 每分多少豆：上限平时 50,000，房间里每个人都很有钱时更高，由数据库算（rate_cap）
const rateCap = () => S.st.rate_cap ?? 50000;
function rateControl(room, compact = false) {
  const cap = rateCap(), rate = Math.min(room.bean_rate ?? 100, cap); // 自己定的数超过现在的上限时，按上限算
  if (!isHost()) return `<div class="rate-view">${bean(16)}每分 <b>${fmt(rate)}</b> 豆</div>`;
  const list = cap > 50000 ? [500, 10000, 50000, cap] : [500, 1000, 10000, 50000], custom = !list.includes(rate);
  return `
    <div class="rate${compact ? ' compact' : ''}">
      <span class="rate-label">${bean(16)}每分</span>
      <div class="rate-opts">
        ${list.map((v) => `<button class="${v === rate ? 'on' : ''}" data-rate="${v}">${fmt(v)}</button>`).join('')}
        <button class="${custom ? 'on' : ''}" data-rate="custom">${custom ? fmt(rate) : '自定义'}</button>
      </div>
      <span class="rate-label unit">豆</span>
    </div>`;
}
// 等待房间里的说明：现在每分多少、上限怎么来的、要多少豆才能进
function rateNote(room) {
  const r = nowRate() || (room.bean_rate ?? 100);
  const why = r >= room.bean_rate ? '' : hasBot() && r === 1000 ? '（有机器人，封顶）' : '（按资产封顶）';
  return `1 分 = ${fmt(r)} 豆${why} · 入场至少 ${fmt(S.st.rate_need ?? r * 3)} 豆${rateCap() > 50000 ? `<br>大家都有 ${fmt(rateCap() * 10)} 豆以上，每分最多能设 ${fmt(rateCap())}` : ''}`;
}
// 特殊牌开关：房主可以在等待中、一局结束后切换
function specialControl(on, compact = false) {
  on = on !== false;
  if (!isHost()) return `<span class="chip${on ? ' accent' : ''}">特殊牌：${on ? '开启' : '关闭'}</span>`;
  return `
    <div class="rate${compact ? ' compact' : ''}">
      <span class="rate-label">特殊牌</span>
      <div class="rate-opts">
        <button class="${on ? 'on' : ''}" data-special="1">开启</button>
        <button class="${on ? '' : 'on'}" data-special="0">关闭</button>
      </div>
    </div>`;
}
// 出牌倒计时开关
function timerControl(room, compact = false) {
  if (!('timer' in room)) return ''; // 数据库还没更新
  if (!isHost()) return `<span class="chip${room.timer ? ' accent' : ''}">倒计时：${room.timer ? '20 秒' : '关闭'}</span>`;
  return `
    <div class="rate${compact ? ' compact' : ''}">
      <span class="rate-label">倒计时</span>
      <div class="rate-opts">
        <button class="${room.timer ? 'on' : ''}" data-timer="1">20 秒</button>
        <button class="${room.timer ? '' : 'on'}" data-timer="0">关闭</button>
      </div>
    </div>`;
}
// 娱乐模式：房主选算不算欢乐豆，算的话再选每分多少豆
function beansControl(room, compact = false) {
  const off = noBeans(room);
  if (!isHost()) return off ? '<span class="chip">不算欢乐豆</span>' : rateControl(room, compact);
  return `
    <div class="rate${compact ? ' compact' : ''}">
      <span class="rate-label">${bean(16)}欢乐豆</span>
      <div class="rate-opts">
        <button class="${off ? 'on' : ''}" data-beans="0">不算</button>
        <button class="${off ? '' : 'on'}" data-beans="1">算</button>
      </div>
    </div>${off ? '' : rateControl(room, compact)}`;
}
function askRate(cur, max) {
  return modal(`
    <h3 class="serif">自定义每分欢乐豆</h3>
    <p class="muted">每局结算时，1 分换多少个欢乐豆（1 - ${fmt(max)}）</p>
    <input id="rateInput" type="number" min="1" max="${max}" step="1" value="${cur ?? 100}" inputmode="numeric">
    <div class="modal-row">
      <button class="btn ghost" data-x="no">取消</button>
      <button class="btn primary" data-x="ok">确定</button>
    </div>`, (w, done) => {
    const input = w.querySelector('input');
    setTimeout(() => { input.focus(); input.select(); }, 50);
    const ok = () => {
      const v = Math.floor(Number(input.value));
      if (!(v >= 1 && v <= max)) { input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake'); return; }
      done(v);
    };
    w.querySelector('[data-x=ok]').onclick = ok;
    w.querySelector('[data-x=no]').onclick = () => done(null);
    input.onkeydown = (e) => { if (e.key === 'Enter') ok(); };
  });
}
function bindRate() {
  $app.querySelectorAll('[data-rate]').forEach((b) => {
    b.onclick = async () => {
      let v = b.dataset.rate;
      if (v === 'custom') {
        v = await askRate(Math.min(S.st.room.bean_rate, rateCap()), rateCap());
        if (!v) return;
      }
      if (+v === S.st.room.bean_rate) return;
      if (await act('ddz_set_bean_rate', { p_rate: +v })) toast(`已设置为每分 ${fmt(v)} 豆`);
    };
  });
  $app.querySelectorAll('[data-beans]').forEach((b) => {
    b.onclick = async () => {
      const on = b.dataset.beans === '1';
      if (on === !noBeans(S.st.room)) return;
      if (await act('ddz_set_bean_rate', { p_rate: on ? 500 : 0 })) toast(on ? '下一局开始算欢乐豆，每分 500 豆' : '已改成不算欢乐豆');
    };
  });
  $app.querySelectorAll('[data-timer]').forEach((b) => {
    b.onclick = async () => {
      const on = b.dataset.timer === '1';
      if (on === S.st.room.timer) return;
      if (await act('ddz_set_timer', { p_on: on })) toast(on ? '20 秒没出牌会自动不要' : '已关闭倒计时');
    };
  });
  $app.querySelectorAll('[data-special]').forEach((b) => {
    b.onclick = async () => {
      const on = b.dataset.special === '1';
      if (on === (S.st.room.allow_special !== false)) return;
      if (await act('ddz_set_special', { p_on: on })) toast(on ? '已开启特殊牌' : '已关闭特殊牌');
    };
  });
}

// 这一局实际每分多少豆：数据库按真人和机器人的人数算好；没有这个字段说明数据库还没更新，有机器人就不算豆
const nowRate = () => S.st.rate ?? (hasBot() ? 0 : S.st.room.bean_rate ?? 100);
function botNote() {
  const swap = isFun(S.st.room) ? '房间坐满后再有真人进来，机器人会让位。' : '有真人进来时，机器人会让位。';
  if (noBeans(S.st.room)) return `有机器人的局不算成就。${swap}`;
  if (nowRate()) return `机器人补位的这局算欢乐豆，每分最多 1,000 豆，不算成就。${swap}`;
  if (S.st.rate === 0 && isFun(S.st.room)) return `有机器人时，正好 2 个真人 + 1 个机器人才算欢乐豆（每分最多 1,000 豆）。都不算成就。${swap}`;
  if (S.st.rate === 0 && S.st.room.max_players === 3) return `凑够 2 个真人就算欢乐豆（每分最多 1,000 豆）；只有 1 个真人时不算，豆不够也能玩。都不算成就。${swap}`;
  return `有机器人的局不算欢乐豆，也不算成就，豆不够也能玩。${swap}`;
}
function bindBots() {
  $app.querySelectorAll('[data-addbot]').forEach((b) => { b.onclick = () => act('ddz_add_bot', {}); });
  $app.querySelectorAll('[data-delbot]').forEach((b) => { b.onclick = () => act('ddz_remove_bot', { p_user: b.dataset.delbot }); });
}

function renderWaiting() {
  const { room, players } = S.st;
  const n = players.length;
  const seats = [];
  for (let s = 0; s < room.max_players; s++) {
    const p = players.find((x) => x.seat === s);
    if (!p) {
      seats.push(`<div class="seat empty" style="--i:${s}"><div class="avatar lg empty"></div><div class="seat-name">等待加入<span class="dots"><i></i><i></i><i></i></span></div>${canAddBot() ? '<button class="btn sm" data-addbot>＋ 机器人</button>' : ''}</div>`);
      continue;
    }
    const host = p.user_id === room.host;
    const mine = p.user_id === S.uid;
    seats.push(`
      <div class="seat${mine ? ' mine' : ''}" style="--i:${s}">
        ${bubbleFor(p.user_id)}
        ${host ? `<span class="crown" title="房主">${ICON.crown}</span>` : ''}
        ${ava(p, 'lg', ` data-head="${p.user_id}"${X.throwTip(p)}`)}
        <div class="seat-name">${nameHtml(p.name, p.is_admin, '', p.look?.n)}</div>
        ${X.titleTag(p.title)}
        <div class="seat-tags">${p.bot ? '<span class="chip">机器人</span>' : ''}${p.is_admin ? adminTag() : ''}${host ? '<span class="chip accent">房主</span>' : ''}${mine ? '<span class="chip">我</span>' : ''}${p.score ? `<span class="chip">${p.score} 分</span>` : ''}</div>
        ${p.bot ? '' : `<div class="seat-beans">${beans(p.beans)}</div>`}
        ${isHost() && !mine ? `<button class="seat-kick" data-${p.bot ? 'delbot' : 'kick'}="${p.user_id}" title="${p.bot ? '移除机器人' : '移出房间'}">×</button>` : ''}
      </div>`);
  }
  const enough = n >= room.min_players && n <= room.max_players;
  const need = room.min_players === room.max_players ? `${room.min_players} 人` : `${room.min_players}-${room.max_players} 人`;
  $app.innerHTML = `
    <div class="page room${enterCls('waiting:' + room.id)}">
      ${roomNav(`<button class="btn sm" id="invite">${ICON.link}<span>邀请</span></button>`)}
      <main class="room-main">
        ${room.message ? `<div class="notice">${esc(room.message)}</div>` : ''}
        <div class="room-head">
          <h1 class="serif">等待玩家</h1>
          <p class="muted">${n} / ${room.max_players} 人 · 需要 ${need}</p>
        </div>
        ${isFun(room) ? `<div class="rate-card"><p>每局随机抽一种玩法，开局揭晓${X.modesHelp()}</p>
          <div class="sp-line">${beansControl(room)}</div>
          <div class="sp-line">${timerControl(room)}</div>
          <p class="muted small">${noBeans(room) ? '输赢只记房间里的分，豆不够也能玩' : !nowRate() ? '有机器人，现在的人数不算欢乐豆，豆不够也能玩' : `不翻倍，${rateNote(room)}`}</p></div>` : `<div class="rate-card">
          ${rateControl(room)}
          <p class="muted small">${rateNote(room)}</p>
          <div class="sp-line">${specialControl(room.allow_special)}${timerControl(room)}</div>
        </div>`}
        <div class="seats">${seats.join('')}</div>
        ${hasBot() ? `<p class="muted small bot-note">${botNote()}</p>` : ''}
        <div class="room-actions">
          ${S.watching
            ? `<div class="waiting-pill">${ICON.eye}你正在观战</div>
               ${canJoinNow() ? '<button class="btn primary lg" id="joinWatch">加入游戏</button>' : '<p class="muted small">房间已满，可以继续观战</p>'}`
            : isHost()
            ? `<button class="btn primary lg" id="start" ${enough ? '' : 'disabled'}>开始游戏</button>
               <p class="muted small">${enough ? '人数已够，随时可以开始' : `还差 ${room.min_players - n} 人`}</p>`
            : '<div class="waiting-pill"><span class="pulse-dot"></span>等待房主开始游戏</div>'}
        </div>
      </main>
    </div>`;
  bindNav();
  const st = document.getElementById('start');
  if (st) st.onclick = () => act('ddz_start_game', {});
  bindRate();
  bindBots();
  const jw = document.getElementById('joinWatch');
  if (jw) jw.onclick = () => { location.hash = `#/ddz/room/${room.id}`; };
  document.getElementById('invite').onclick = async () => {
    try { await navigator.clipboard.writeText(location.href); toast('邀请链接已复制，发给朋友吧'); }
    catch { prompt('复制这个链接发给朋友：', location.href); }
  };
  $app.querySelectorAll('[data-kick]').forEach((b) => {
    b.onclick = async () => {
      const p = players.find((x) => x.user_id === b.dataset.kick);
      if (await confirmBox('移出玩家', `确定把「${p?.name || ''}」移出房间吗？`, '移出', true)) act('ddz_kick_player', { p_user: b.dataset.kick });
    };
  });
}

// ---------- 聊天 ----------
const QUICK = ['快点呀～', '这把稳了', '好牌！', '手滑了…', '让我想想', '再来一局！', '哈哈哈哈', '厉害厉害'];
const hhmm = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

function mountChat() {
  unmountChat();
  S.chat = { msgs: [], ids: new Set(), lastId: 0, unread: 0, open: false };
  S.bubbles = {};
  const el = document.createElement('div');
  el.id = 'chat';
  el.className = 'chat';
  el.innerHTML = `
    <button class="chat-fab" id="chatFab" title="聊天">${ICON.chat}<span class="chat-badge" id="chatBadge"></span></button>
    <div class="chat-panel" id="chatPanel">
      <div class="chat-head"><b class="serif">房间聊天</b><button class="icon-btn" id="chatClose" title="收起">✕</button></div>
      <div class="chat-list" id="chatList"><div class="chat-empty">还没有消息，打个招呼吧 👋</div></div>
      <div class="chat-quick">${QUICK.map((q) => `<button type="button" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <form class="chat-form" id="chatForm" autocomplete="off">
        ${S.isAdmin ? `<button class="chat-photo" id="chatPhoto" type="button" title="发照片：在牌桌中间展示 3 秒">${ICON.image}</button><input type="file" id="chatFile" accept="image/*" hidden>` : ''}
        <input id="chatInput" maxlength="100" placeholder="说点什么…" enterkeyhint="send">
        <button class="btn primary sm" type="submit">发送</button>
      </form>
    </div>`;
  document.body.appendChild(el);
  document.getElementById('chatFab').onclick = () => toggleChat();
  document.getElementById('chatClose').onclick = () => toggleChat(false);
  el.querySelectorAll('[data-q]').forEach((b) => { b.onclick = () => sendChat(b.dataset.q); });
  document.getElementById('chatForm').onsubmit = (e) => {
    e.preventDefault();
    const input = document.getElementById('chatInput');
    const v = input.value;
    if (!v.trim()) return;
    input.value = '';
    sendChat(v);
  };
  const file = document.getElementById('chatFile');
  if (file) {
    document.getElementById('chatPhoto').onclick = () => file.click();
    file.onchange = () => { const f = file.files[0]; file.value = ''; if (f) sendPhoto(f); };
    document.getElementById('chatInput').onpaste = (e) => {
      const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'));
      if (f) { e.preventDefault(); sendPhoto(f); }
    };
  }
  document.getElementById('chatList').onclick = (e) => {
    const b = e.target.closest('[data-photo]');
    const m = b && S.chat?.msgs.find((x) => String(x.id) === b.dataset.photo);
    if (m && !photoQueue.some((x) => x.id === m.id)) showPhoto(m);
  };
}

function unmountChat() {
  document.getElementById('chat')?.remove();
  S.chat = null;
  photoQueue.length = 0;
  photoCache.clear();
  document.getElementById('photoShow')?.remove();
}

function toggleChat(open) {
  if (!S.chat) return;
  S.chat.open = open === undefined ? !S.chat.open : open;
  document.getElementById('chat').classList.toggle('open', S.chat.open);
  if (S.chat.open) {
    S.chat.unread = 0;
    updateBadge();
    scrollChat(true);
    if (window.matchMedia('(hover: hover)').matches) setTimeout(() => document.getElementById('chatInput')?.focus(), 150);
  }
}

function updateBadge() {
  if (!S.chat) return;
  const n = S.chat.unread;
  document.querySelectorAll('.chat-badge').forEach((b) => {
    b.textContent = n > 99 ? '99+' : n || '';
    b.classList.toggle('on', n > 0);
    if (n > 0) { b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); }
  });
}

function scrollChat(force) {
  const list = document.getElementById('chatList');
  if (!list) return;
  const near = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  if (force || near) list.scrollTop = list.scrollHeight;
}

async function loadChat() {
  const id = S.roomId;
  const { data } = await S.sb.from('ddz_messages').select('*').eq('room_id', id).order('id', { ascending: false }).limit(50);
  if (data && S.roomId === id) addMsgs(data, false);
}

async function syncChat() {
  if (!S.chat || !S.roomId) return;
  const id = S.roomId;
  const { data } = await S.sb.from('ddz_messages').select('*').eq('room_id', id).gt('id', S.chat.lastId).order('id', { ascending: true }).limit(50);
  if (data && data.length && S.roomId === id) addMsgs(data, true);
}

function msgHtml(m) {
  const mine = m.user_id === S.uid;
  return `
    <div class="msg${mine ? ' me' : ''}">
      ${ava({ name: m.name, is_admin: isAdminUid(m.user_id), look: S.st?.players?.find((p) => p.user_id === m.user_id)?.look }, 'xs')}
      <div class="msg-body">
        <div class="msg-meta">${mine ? '' : `<b>${nameHtml(m.name, isAdminUid(m.user_id))}</b>${isAdminUid(m.user_id) ? adminTag(true) : ''}${m.spectator ? '<span class="chip spec">观战</span>' : ''}`}<time>${hhmm(m.created_at)}</time></div>
        ${m.photo ? `<button type="button" class="msg-photo" data-photo="${m.id}" title="再看一次"><span>照片</span></button>` : bubHtml(m.bub, m.text) || `<div class="msg-text">${esc(m.text)}</div>`}
      </div>
    </div>`;
}

function addMsgs(list, live) {
  if (!S.chat) return;
  const fresh = list.filter((m) => m && !S.chat.ids.has(m.id)).sort((a, b) => a.id - b.id);
  if (!fresh.length) return;
  const box = document.getElementById('chatList');
  box?.querySelector('.chat-empty')?.remove();
  for (const m of fresh) {
    S.chat.ids.add(m.id);
    S.chat.lastId = Math.max(S.chat.lastId, m.id);
    S.chat.msgs.push(m);
    if (box) box.insertAdjacentHTML('beforeend', msgHtml(m));
    if (m.photo) fillThumb(m.id);
  }
  scrollChat(!live || fresh.some((m) => m.user_id === S.uid));
  if (!live) return;
  const now = Date.now();
  for (const m of fresh) {
    if (now - new Date(m.created_at).getTime() > 30000) continue;
    if (m.photo) showPhoto(m);
    else S.bubbles[m.user_id] = { text: m.text, until: now + 4500, id: m.id, bub: m.bub };
    if (m.user_id !== S.uid && !S.chat.open) S.chat.unread++;
  }
  updateBadge();
  if (S.st && S.view === 'room') renderRoom();
  setTimeout(() => { if (S.st && S.view === 'room') renderRoom(); }, 4600);
}

async function sendChat(text) {
  const t = String(text || '').trim().slice(0, 100);
  if (!t || !S.roomId) return;
  try {
    const m = await rpc('ddz_send_message', { p_room: S.roomId, p_text: t });
    if (m) addMsgs([m], true);
  } catch { /* 已提示 */ }
}

function rerenderChat() {
  const box = document.getElementById('chatList');
  if (!box || !S.chat || !S.chat.msgs.length) return;
  box.innerHTML = S.chat.msgs.map(msgHtml).join('');
  S.chat.msgs.forEach((m) => { if (m.photo) fillThumb(m.id); });
  scrollChat(true);
}

// ---------- 管理员照片 ----------
const PHOTO_MAX = 1280;      // 最长边
const PHOTO_CHARS = 420000;  // 压缩后的目标大小（约 300 KB）
const photoCache = new Map();
const photoQueue = [];

async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    let side = PHOTO_MAX, q = 0.85, out = '';
    for (let i = 0; i < 8; i++) {
      const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      out = c.toDataURL('image/jpeg', q);
      if (out.length <= PHOTO_CHARS) break;
      if (q > 0.6) q -= 0.12; else side *= 0.8;
    }
    return out;
  } finally { URL.revokeObjectURL(url); }
}

async function sendPhoto(file) {
  const id = S.roomId;
  const btn = document.getElementById('chatPhoto');
  if (!id || !btn || btn.disabled) return;
  btn.disabled = true;
  btn.classList.add('busy');
  try {
    let data;
    try { data = await shrinkPhoto(file); } catch { toast('这张图片打不开，换一张试试', true); return; }
    const m = await rpc('ddz_send_photo', { p_room: id, p_data: data });
    if (m && S.roomId === id) { photoCache.set(m.id, Promise.resolve(data)); addMsgs([m], true); }
  } catch { /* 已提示 */ } finally {
    btn.disabled = false;
    btn.classList.remove('busy');
  }
}

function getPhoto(id) {
  if (!photoCache.has(id)) {
    photoCache.set(id, S.sb.rpc('ddz_get_photo', { p_id: id }).then(({ data, error }) => {
      if (error) photoCache.delete(id);
      return data || null;
    }));
  }
  return photoCache.get(id);
}

async function fillThumb(id) {
  const src = await getPhoto(id);
  const b = document.querySelector(`#chatList [data-photo="${id}"]`);
  if (!b) return;
  if (!src) { b.disabled = true; b.innerHTML = '<span>照片已过期</span>'; return; }
  const img = new Image();
  img.alt = '照片';
  img.onload = () => { b.replaceChildren(img); scrollChat(); };
  img.src = src;
}

// 一张一张排队放，每张完整展示 3 秒；不挡点击，照样能出牌
function showPhoto(m) {
  photoQueue.push(m);
  if (photoQueue.length === 1) playPhotos();
}

async function playPhotos() {
  while (photoQueue.length) {
    const m = photoQueue[0];
    const src = await getPhoto(m.id);
    if (photoQueue[0] !== m) return; // 已经离开房间
    if (src) await stagePhoto(m, src);
    if (photoQueue[0] !== m) return;
    photoQueue.shift();
  }
}

async function stagePhoto(m, src) {
  const img = new Image();
  img.alt = '';
  img.src = src;
  try { await img.decode(); } catch { return; }
  if (photoQueue[0] !== m) return;
  // 放在牌桌正中间；等待房间没有牌桌，就放屏幕中间
  const r = document.querySelector('.board')?.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  const top = r ? Math.max(0, r.top) : 0;
  const bottom = r ? Math.min(vh, r.bottom) : vh;
  const maxW = Math.min(r ? r.width : vw, vw) * 0.92 - 24;
  const maxH = Math.max(bottom - top, vh * 0.5) - 64;
  const k = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 3);
  img.style.width = Math.round(img.naturalWidth * k) + 'px';
  img.style.height = Math.round(img.naturalHeight * k) + 'px';
  const el = document.createElement('div');
  el.id = 'photoShow';
  el.className = 'photo-show';
  el.style.left = (r ? r.left + r.width / 2 : vw / 2) + 'px';
  el.style.top = (top + bottom) / 2 + 'px';
  el.innerHTML = `<div class="ps-card"><div class="ps-img"></div><div class="ps-cap"><b>${esc(m.name)}</b> 发了一张照片</div><i class="ps-bar"></i></div>`;
  el.querySelector('.ps-img').append(img);
  document.body.append(el);
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  await wait(550 + 3000);
  el.classList.add('out');
  await wait(400);
  el.remove();
}

function bubbleFor(uid) {
  const b = S.bubbles[uid];
  if (!b || b.until < Date.now()) return '';
  const dressed = bubHtml(b.bub, b.text);
  return `<div class="bubble${dressed ? ' themed' : ''}" data-b="${b.id}">${dressed || esc(b.text)}</div>`;
}

// ---------- 牌面 ----------
function cardHtml(c, cls = '', style = '') {
  const st = style ? ` style="${style}"` : '';
  const r = R.rank(c);
  const red = R.isRed(c) ? ' red' : '';
  if (r >= 16) {
    return `<div class="card joker${red} ${cls}" data-c="${c}"${st}><span class="cr">${r === 17 ? '大<br>王' : '小<br>王'}</span><span class="cc"><i>★</i></span></div>`;
  }
  const s = R.SUITS[R.suit(c)];
  return `<div class="card${red} ${cls}" data-c="${c}" data-s="${R.suit(c)}" data-r="${R.rankLabel(r)}"${st}><span class="cr">${R.rankLabel(r)}<br><i>${s}</i></span><span class="cc"><i>${s}</i></span></div>`;
}
// 管理员观战用：把手牌写成文字，比如「大王 2♠ K♥ …」
const handText = (cards) => R.sortCards(cards).map((c) => {
  const r = R.rank(c);
  const label = r >= 16 ? R.rankLabel(r) : R.rankLabel(r) + R.SUITS[R.suit(c)];
  return `<span class="hc${R.isRed(c) ? ' red' : ''}">${label}</span>`;
}).join('');
const wildCls = (c) => (S.st?.room.wild && R.rank(c) === S.st.room.wild ? ' wild' : ''); // 「万能牌」这局的万能牌
const miniCards = (cards, anim = false, ordered = null) =>
  `<div class="mini-cards${anim ? ' pop' : ''}">${(ordered || R.sortCards(cards)).map((c, i) => cardHtml(c, 'mini' + wildCls(c), `--i:${i}`)).join('')}</div>`;

// 特殊牌按读法排：AK47 → A K 4 7，6767 → 6 7 6 7，67 → 小的在前
function playOrder(a) {
  const cs = R.sortCards(a.cards);
  if (a.t === 'ak47') {
    const want = [14, 13, 4, 7];
    return [...cs].sort((x, y) => want.indexOf(R.rank(x)) - want.indexOf(R.rank(y)));
  }
  if (a.t === 'b67' || (a.t === 'pair' && cs.length === 2 && R.rank(cs[0]) !== R.rank(cs[1]))) {
    const lo = cs.filter((c) => R.rank(c) === Math.min(...cs.map(R.rank)));
    const hi = cs.filter((c) => !lo.includes(c));
    return lo.flatMap((c, i) => [c, hi[i]]).filter((c) => c !== undefined);
  }
  return null;
}

// 打出来的牌：万能牌显示成它当的那张
function playedCards(a, anim = false) {
  if (!a.v) return miniCards(a.cards, anim, playOrder(a));
  const wild = S.st.room.wild;
  const list = a.cards.map((c, i) => ({ c, v: a.v[i] })).sort((x, y) => y.v - x.v || (R.rank(x.c) === wild) - (R.rank(y.c) === wild));
  return `<div class="mini-cards${anim ? ' pop' : ''}">${list.map(({ c, v }, i) => (R.rank(c) === wild
    ? `<div class="card mini wild" style="--i:${i}" title="万能牌 ${R.rankLabel(wild)} 当 ${R.rankLabel(v)}"><span class="cr">${R.rankLabel(v)}<br><i>★</i></span></div>`
    : cardHtml(c, 'mini', `--i:${i}`))).join('')}</div>`;
}

function actionHtml(p, anim, got = null) {
  const a = p.last_action;
  if (!a) return '';
  if (a.pass && a.draw && got) return `<div class="say${anim ? ' pop' : ''}">不要</div><div class="drew${anim ? ' late' : ''}">摸到 ${got.map((c) => cardHtml(c, 'mini')).join('')}</div>`;
  if (a.pass) return `<div class="say${anim ? ' pop' : ''}">不要${a.late ? '<small>超时</small>' : ''}${a.draw ? '<small>摸了 1 张</small>' : ''}</div>`;
  if (a.skip) return `<div class="say skip${anim ? ' pop' : ''}">被定住了</div>`;
  if (a.bid !== undefined) return `<div class="say${anim ? ' pop' : ''}${a.bid ? ' bid' : ''}">${a.bid ? a.bid + ' 分' : '不叫'}</div>`;
  if (a.custom) { // 管理员的「自定义出牌」已经去掉，这里只为没打完的局还能显示
    return `<div class="mini-cards custom-cards${anim ? ' pop' : ''}">${a.custom.map((t, i) => `<div class="card mini custom" style="--i:${i}"><span>${esc(t)}</span></div>`).join('')}</div>` +
      `<div class="ptype custom${anim ? ' pop' : ''}">✦ ${esc(a.name || '自定义')}</div>`;
  }
  if (a.cards) {
    const bomb = ['bomb', 'rocket', 'b67', 'ak47'].includes(a.t);
    return playedCards(a, anim) + (a.t ? `<div class="ptype${bomb ? ' boom' : ''}${anim && bomb ? ' pop' : ''}">${R.playName(a)}</div>` : '');
  }
  return '';
}

function roleTag(p) {
  const r = S.st.room;
  if (r.landlord_seat === null || r.landlord_seat === undefined) return '';
  if (p.seat === (r.result?.mole ?? S.st.mole)) return '<span class="role mole">暗地主</span>'; // 对局中只有他自己和地主知道
  return p.seat === r.landlord_seat ? '<span class="role lord">地主</span>' : '<span class="role farmer">农民</span>';
}

// ---------- 67 / AK47 搞笑特效 ----------
// 判断刚出的牌是不是要放特效的特殊牌
function specialPair(a) {
  if (!a || !a.cards || a.v) return null;
  if (a.t === 'ak47') return 'ak47';
  if (a.t === 'b67') return '67x' + (a.cards.length / 2);
  if (a.t !== 'pair' || a.cards.length !== 2) return null;
  return a.cards.map(R.rank).sort((x, y) => x - y).join('') === '67' ? '67' : null;
}

// 卡通 AK47 侧面剪影（枪口朝右），muzzle 是枪口火焰
const AK_GUN = `
  <svg class="ak-gun" viewBox="0 0 220 64" aria-hidden="true">
    <path d="M2 26 L44 20 L46 33 L10 44 Q4 44 2 38 Z" fill="#8B4A1E" stroke="#3A1C08" stroke-width="2" stroke-linejoin="round"/>
    <rect x="42" y="17" width="66" height="16" rx="3" fill="#2E2F33" stroke="#111" stroke-width="2"/>
    <path d="M66 32 L76 32 L71 50 L61 50 Z" fill="#6B3A17" stroke="#2A1406" stroke-width="2" stroke-linejoin="round"/>
    <path d="M86 32 Q90 48 104 58 L113 51 Q101 44 97 32 Z" fill="#3A3B40" stroke="#111" stroke-width="2" stroke-linejoin="round"/>
    <rect x="106" y="19" width="38" height="12" rx="3" fill="#A0582A" stroke="#3A1C08" stroke-width="2"/>
    <rect x="106" y="13" width="44" height="5" rx="2" fill="#2E2F33" stroke="#111" stroke-width="1.5"/>
    <rect x="143" y="21" width="52" height="5" rx="1.5" fill="#2E2F33" stroke="#111" stroke-width="1.5"/>
    <rect x="183" y="12" width="4" height="10" fill="#2E2F33" stroke="#111" stroke-width="1.2"/>
    <rect x="193" y="19.5" width="10" height="8" rx="1.5" fill="#1D1E21" stroke="#111" stroke-width="1.5"/>
    <rect x="50" y="20" width="40" height="3" rx="1.5" fill="#55575E"/>
    <g class="muzzle">
      <path d="M204 23 L222 14 L216 22 L236 23 L216 25 L222 33 Z" fill="#FFD23F"/>
      <path d="M204 23 L214 18 L212 22 L224 23 L212 24 L214 28 Z" fill="#FFF6C7"/>
    </g>
  </svg>`;

// 商店买的炸弹特效：从打出来的那几张牌上炸开
function boomFx(p, my) {
  const from = document.querySelector(p.seat === my.seat ? '.my-act .mini-cards' : `.pod[data-seat="${p.seat}"] .mini-cards`) || document.querySelector('.b-center');
  const r = from?.getBoundingClientRect();
  if (r) playBoom(p.look.b, { x: r.left + r.width / 2, y: r.top + r.height / 2, big: p.last_action.t === 'rocket' });
}
let fxTimer;
const FX_TIME = { '67': 2600, '67x2': 2900, '67x3': 3400, '67x4': 4200, ak47: 3600 };
function funnyFx({ kind, name }) {
  document.querySelector('.fx')?.remove();
  clearTimeout(fxTimer);
  const el = document.createElement('div');
  el.className = `fx fx-${kind}`;
  const flyers = (emoji, count) => Array.from({ length: count }, (_, i) =>
    `<i style="--x:${Math.round(Math.random() * 100)}%;--d:${(Math.random() * 0.6).toFixed(2)}s;--r:${Math.round(Math.random() * 720 - 360)}deg;--s:${(0.8 + Math.random() * 0.9).toFixed(2)}">${emoji[i % emoji.length]}</i>`).join('');
  let hard = false;
  if (kind === '67' || kind.startsWith('67x')) {
    // 67 家族：67 → 6767 → 676767 → 67676767，一级比一级夸张
    const k = kind === '67' ? 1 : +kind.slice(3);
    const digits = [...'67'.repeat(k)].map((d, i) => `<span class="d${d}" style="--i:${i}">${d}</span>`).join('');
    const sub = { 1: 'SIX SEVEN 🤷', 2: 'SIX SEVEN ×2 🤷🤷', 3: 'SIX SEVEN ×3 · 炸弹都拦不住', 4: '终极 SIX SEVEN · 天下无敌' }[k];
    const warn = '⚠ 67 OVERLOAD ⚠ 警告 ⚠ 67 OVERLOAD ⚠ 警告 ⚠ 67 OVERLOAD ⚠ 警告 ⚠ 67 OVERLOAD ⚠ 警告 ';
    el.className = `fx fx-67 lv${k}`;
    el.innerHTML = `
      ${k >= 3 ? '<div class="fx-flash"></div>' : ''}
      ${k === 4 ? `<div class="fx-warn top"><span>${warn}${warn}</span></div><div class="fx-warn bottom"><span>${warn}${warn}</span></div>` : ''}
      <div class="fx-rain">${flyers(['🤲', '🤷', '6️⃣', '7️⃣'], 12 + k * 8)}</div>
      <div class="fx-stage">
        <span class="fx-hand left">🤲</span>
        <div class="fx-big">${digits}</div>
        <span class="fx-hand right">🤲</span>
      </div>
      <div class="fx-sub">${sub}</div>
      <div class="fx-who">${esc(name)} 打出了 ${'67'.repeat(k)}${k >= 3 ? '！！！' : '！'}</div>`;
    hard = k >= 3;
  } else if (kind === 'ak47') {
    // AK47：枪滑进来连射 9 发，「AK-47」一个字一个字砸下来，弹壳乱飞
    const letters = ['A', 'K', '-', '4', '7'].map((ch, i) =>
      `<span class="${ch === '-' ? 'dash' : ''}" style="--i:${i};--lr:${[-6, 4, 0, -3, 7][i]}deg">${ch}</span>`).join('');
    const shells = Array.from({ length: 9 }, (_, i) => `<i style="--i:${i};--sx:${40 + Math.round(Math.random() * 70)}px"></i>`).join('');
    el.innerHTML = `
      <div class="ak-word">${letters}</div>
      <div class="ak-gunwrap">${AK_GUN}<div class="ak-shells">${shells}</div></div>
      <div class="fx-sub ak">突突突！给我掉！</div>
      <div class="fx-who">${esc(name)} 掏出了 AK47！</div>`;
    document.body.classList.remove('fx-burst');
    void document.body.offsetWidth;
    document.body.classList.add('fx-burst');
  }
  document.body.appendChild(el);
  document.body.classList.remove('fx-shake', 'hard');
  void document.body.offsetWidth;
  if (kind !== 'ak47') document.body.classList.add('fx-shake');
  if (hard) document.body.classList.add('hard');
  fxTimer = setTimeout(() => { el.remove(); document.body.classList.remove('fx-shake', 'hard', 'fx-burst'); }, FX_TIME[kind] || 2600);
}

// 娱乐模式：每种玩法一张卡。c 是卡的颜色，art 是中间的图案（浅色画在彩色底上）
const FUN_ART = {
  six7: { c: '#D2694A', art: `<g transform="rotate(-11 42 64)"><rect x="16" y="26" width="50" height="72" rx="8"/><text x="41" y="79" class="t">6</text></g><g transform="rotate(10 80 60)"><rect class="o" x="54" y="22" width="50" height="72" rx="8"/><text x="79" y="75" class="t">7</text></g>` },
  big: { c: '#7257A3', art: `<path d="M22 80 13 38l25 19 22-33 22 33 25-19-9 42Z"/><rect x="22" y="87" width="76" height="11" rx="5.5"/><circle cx="13" cy="33" r="6"/><circle cx="60" cy="18" r="6"/><circle cx="107" cy="33" r="6"/><path class="c" d="m60 51 9 12-9 12-9-12Z"/>` },
  boom: { c: '#BE3B2B', art: `<circle cx="52" cy="72" r="35"/><rect x="68" y="32" width="20" height="15" rx="4" transform="rotate(42 78 40)"/><path class="l" d="M84 33c6-11 15-8 18-17"/><path d="m104 2 3 8 8-2-5 7 6 6-8 0-3 8-3-8-8 0 6-6-4-7 7 2Z"/><path class="lc" d="M33 68a20 20 0 0 1 14-15"/>` },
  open: { c: '#2F817C', art: `<path d="M6 62c14-23 32-35 54-35s40 12 54 35c-14 23-32 35-54 35S20 85 6 62Z"/><circle class="c" cx="60" cy="62" r="25"/><path d="m60 45 12 17-12 17-12-17Z"/>` },
  reverse: { c: '#34466E', art: `<rect x="17" y="40" width="54" height="72" rx="8"/><text x="44" y="94" class="t">3</text><path d="m24 33-5-22 13 9 12-16 12 16 13-9-5 22Z"/><g transform="rotate(192 90 84)"><rect class="o" x="74" y="60" width="34" height="48" rx="6"/><text x="91" y="92" class="t s">王</text></g>` },
  swap: { c: '#3F70AE', art: `<rect x="24" y="34" width="34" height="50" rx="6" transform="rotate(-8 41 59)"/><rect class="o" x="62" y="36" width="34" height="50" rx="6" transform="rotate(8 79 61)"/><path class="l" d="M26 22C44 6 76 6 93 20M94 98c-18 16-50 16-67 2"/><path d="m101 28-17-2 12-13ZM19 92l17 2-12 13Z"/>` },
  flash: { c: '#C2486F', art: `<path d="M70 4 24 68h28l-10 48 54-68H66Z"/>` },
  draw: { c: '#4C7F57', art: `<rect class="o" x="42" y="32" width="54" height="76" rx="8" transform="rotate(14 69 70)"/><rect class="o" x="34" y="28" width="54" height="76" rx="8" transform="rotate(4 61 66)"/><rect x="24" y="20" width="54" height="76" rx="8" transform="rotate(-8 51 58)"/><path class="lc" d="M51 43v30M36 58h30"/>` },
  mole: { c: '#4B3D63', art: `<path d="M30 46c2-22 8-34 16-34 6 0 8 5 14 5s8-5 14-5c8 0 14 12 16 34Z"/><rect x="10" y="46" width="100" height="11" rx="5.5"/><path d="M22 66h76c2 12-6 25-19 25-9 0-13-8-19-8s-10 8-19 8C28 91 20 78 22 66Z"/><path class="c" d="M33 74c8-3 16-1 20 5-7 5-17 3-20-5ZM87 74c-8-3-16-1-20 5 7 5 17 3 20-5Z"/><path class="lc" d="M31 38h58"/>` },
  skill: { c: '#2B7299', art: `<path d="M60 8 73 41l35 3-27 23 9 34-30-19-30 19 9-34L12 44l35-3Z" opacity=".35"/><rect x="33" y="24" width="54" height="76" rx="8"/><path class="c" d="M60 38l6 16 17 1-13 11 4 16-14-9-14 9 4-16-13-11 17-1Z"/>` },
  wild: { c: '#A83A7E', art: `<rect class="o" x="20" y="30" width="48" height="68" rx="8" transform="rotate(-14 44 64)"/><rect class="o" x="54" y="30" width="48" height="68" rx="8" transform="rotate(14 78 64)"/><rect class="o" x="34" y="20" width="54" height="78" rx="8"/><path class="c" d="M61 34l7 17 18 1-14 12 5 18-16-10-16 10 5-18-14-12 18-1Z"/>` },
  taboo: { c: '#4E5661', art: `<rect class="o" x="20" y="30" width="48" height="68" rx="8" transform="rotate(-13 44 64)"/><rect class="o" x="40" y="22" width="56" height="78" rx="8"/><circle class="lc" cx="68" cy="61" r="19"/><path class="lc" d="M55 48l26 26"/>` },
  gift: { c: '#D65A86', art: `<path class="l" d="M60 38C47 39 34 34 37 25s19-4 23 13c4-17 20-22 23-13s-10 14-23 13Z"/><rect x="16" y="40" width="88" height="20" rx="5"/><path d="M23 65h74v31a6 6 0 0 1-6 6H29a6 6 0 0 1-6-6Z"/><path class="c" d="M53 40h14v20H53ZM53 65h14v37H53Z"/>` },
};
// 牌桌上那行玩法说明
function funText(room) {
  if (room.wild) return `这局的万能牌是 <strong>${R.rankLabel(room.wild)}</strong>，可以当 3 到 2 的任何牌`;
  if (R.TABOO[room.taboo]) return `这一局不准出 <strong class="ban">${R.TABOO[room.taboo]}</strong>`;
  const sk = room.fun === 'skill' && !S.watching && S.st.skill, d = sk && R.SKILLS[sk.k];
  if (d) return sk.used ? `你的技能「${d.name}」已经用掉了` : `你的技能是 <strong>${d.name}</strong>：${d.desc}，只能用一次`;
  return funMode(room).desc;
}
const phrases = (s) => s.match(/[^，；]+[，；]?/g).map((t) => `<span class="ph">${t}</span>`).join(''); // 换行只断在标点后面
function funCard(room) {
  const key = room.fun || 'six7', m = R.FUN_MODES[key], a = FUN_ART[key];
  const desc = room.wild ? `这局 ${R.rankLabel(room.wild)} 是万能牌，能当 3 到 2 的任何牌`
    : R.TABOO[room.taboo] ? `这一局谁都不准出${R.TABOO[room.taboo]}` : m.desc;
  return `<div class="fd-face fd-front" style="--fc:${a.c}"><svg viewBox="0 0 120 120" aria-hidden="true">${a.art}</svg><b>${m.name}</b><p>${desc}</p></div>`;
}
function funStage(cls, html) {
  document.querySelector('.fun-fx')?.remove();
  const el = document.createElement('div');
  el.className = `fun-fx ${cls}`;
  el.innerHTML = html;
  document.body.appendChild(el);
  return el;
}
// 开局揭晓：展开 8 张牌背，挑来挑去抽出一张，翻开就是这一局的玩法，最后收进桌上的玩法标签（不挡点击）
function funIntro(room) {
  const n = 8, pick = 2 + Math.floor(Math.random() * (n - 4));
  const el = funStage('intro', Array.from({ length: n }, (_, i) => {
    const x = i - (n - 1) / 2;
    return `<div class="fd${i === pick ? ' pick' : ''}" style="--x:${x};--y:${(x * x).toFixed(2)};--i:${i}"><div class="fd-in"><div class="fd-face fd-back"></div>${i === pick ? funCard(room) : ''}</div></div>`;
  }).join(''));
  const cards = [...el.querySelectorAll('.fd')];
  const at = (ms, f) => setTimeout(() => { if (el.isConnected) f(); }, ms);
  at(30, () => el.classList.add('spread'));
  const path = [0, 1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 3, 2].filter((i) => i < n);
  path.length = path.lastIndexOf(pick) + 1; // 从左扫到右再扫回来，停在抽中的那张
  path.forEach((c, k) => at(880 + k * 55 + k * k * 3, () => cards.forEach((d, i) => d.classList.toggle('hot', i === c))));
  const open = 880 + path.length * 55 + path.length ** 2 * 3 + 220;
  at(open, () => el.classList.add('open'));
  at(open + 2700, () => {
    const to = document.querySelector('.fun-line')?.getBoundingClientRect(), from = cards[pick].getBoundingClientRect();
    if (to) {
      el.style.setProperty('--tx', `${to.left + to.width / 2 - from.left - from.width / 2}px`);
      el.style.setProperty('--ty', `${to.top + to.height / 2 - from.top - from.height / 2}px`);
    }
    el.classList.add('out');
  });
  at(open + 3150, () => { el.remove(); if (S.st?.room.id === room.id && S.st.room.round === room.round) X.skillIntro(); });
}
// 乾坤大挪移：每个人一叠牌，绕着桌子转一格
function swapFx(count) {
  const el = funStage('swapping', `<div class="sw-ring" style="--turn:${360 / count}deg">${Array.from({ length: count }, (_, i) => `<i style="--a:${(360 / count) * i}deg"><span class="fd-back"></span><span class="fd-back"></span><span class="fd-back"></span></i>`).join('')}</div>
    <div class="sw-text"><b>乾坤大挪移</b><p>手牌全部传给了下家</p></div>`);
  setTimeout(() => el.classList.add('out'), 2100);
  setTimeout(() => el.remove(), 2500);
}

// ---------- 「不要就摸牌」：摸到的牌飞出来翻开，再插进手牌 ----------
// 和上一次的手牌比，多出来的就是刚摸到的
function trackDraw(room, hand) {
  const key = `${room.id}:${room.round}:${S.watching}`;
  const prev = S.lastHand;
  S.lastHand = ['draw', 'skill', 'gift'].includes(room.fun) && room.status === 'playing' && hand ? { key, cards: hand } : null;
  if (!S.lastHand) { S.drawn = null; return []; }
  if (prev?.key !== key) { S.drawn = null; return []; }
  const got = hand.filter((c) => !prev.cards.includes(c));
  if (got.length) S.drawn = got;
  if (reduceMotion()) { got.forEach(markFresh); return []; }
  got.forEach((c) => S.incoming.add(c));
  return got;
}
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const handCard = (c) => document.querySelector(`#hand .card[data-c="${c}"]`);
function markFresh(c) {
  S.incoming.delete(c);
  S.fresh.add(c);
  const el = handCard(c);
  if (el) { el.classList.remove('incoming'); el.classList.add('fresh'); }
  setTimeout(() => { S.fresh.delete(c); handCard(c)?.classList.remove('fresh'); }, 1800);
}
function flyer(html, w, p) { // p：用谁的牌面
  const el = document.createElement('div');
  if (p?.look?.s) el.dataset.skin = p.look.s;
  el.className = 'draw-fly';
  el.style.cssText = `--cw:${w}px;width:${w}px;height:${w * 1.4}px`;
  el.innerHTML = html;
  document.body.appendChild(el);
  return el;
}
// 把宽 w 的牌放到某个元素中间 / 正好盖住某个元素
const at = (x, y, k = 1) => `translate(${x}px, ${y}px) scale(${k})`;
const over = (r, w, k) => at(r.left + r.width / 2 - (w * k) / 2, r.top + r.height / 2 - (w * 1.4 * k) / 2, k);
function drawFx(cards, tip = '摸到', from = null, drop = 0) {
  const pile = (from || document.querySelector('.bottom-cards'))?.getBoundingClientRect();
  const board = document.querySelector('.board')?.getBoundingClientRect();
  if (!pile || !board) { cards.forEach(markFresh); return; }
  const w = Math.min(104, board.width * .24);
  cards.forEach((c, i) => {
    const el = flyer(`<div class="df-in"><div class="card back"></div>${cardHtml(c)}</div><div class="df-tip">${tip}</div>`, w, me());
    const mid = over({ left: board.left + (i - (cards.length - 1) / 2) * w * 1.15, top: board.top + w * drop, width: board.width, height: board.height }, w, 1);
    const ease = 'cubic-bezier(.2, .8, .3, 1)';
    el.animate([{ transform: over(pile, w, .35), opacity: 0 }, { opacity: 1, offset: .25 }, { transform: mid }], { duration: 480, easing: ease, fill: 'both' });
    setTimeout(() => el.classList.add('open'), 380);
    setTimeout(() => {
      const t = el.isConnected && handCard(c)?.getBoundingClientRect();
      el.classList.add('going');
      if (t) el.animate([{ transform: mid }, { transform: at(t.left, t.top, t.width / w) }], { duration: 380, easing: 'cubic-bezier(.5, 0, .3, 1)', fill: 'both' });
      else el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'both' });
    }, 1650);
    setTimeout(() => { el.remove(); markFresh(c); }, 2020);
  });
}
// 定下地主：底牌飞到桌子中间翻开给大家看，再插进地主的手牌（别人看到的是飞到地主头像上）
const roundKey = (room) => `${room.id}:${room.round}`;
const BOTTOM_MS = 2700;
function bottomHtml(room, count, flip) {
  const back = (i) => `<div class="card mini back" style="--i:${i}"></div>`;
  if (!room.bottom) return Array.from({ length: count }, (_, i) => back(i)).join('');
  const cls = S.bottomPhase === 'away' ? ' away' : flip ? ' flip' : ''; // away：牌正在桌子中间，原位先空着
  return R.sortCards(room.bottom).map((c, i) => cardHtml(c, `mini${cls}${wildCls(c)}`, `--i:${i}`)).join('');
}
// 返回 true 表示这次要放动画；中途刷新进来的、玩法还没揭晓完的，只在原位翻开
function startBottom(room) {
  if (!room.bottom || room.status !== 'playing' || S.bottomKey === roundKey(room)) return false;
  S.bottomKey = roundKey(room);
  S.bottomPhase = null;
  if (S.bidKey !== S.bottomKey || reduceMotion() || document.querySelector('.fun-fx')) return false;
  S.bottomPhase = 'away';
  S.bottomEnd = Date.now() + BOTTOM_MS;
  if (bySeat(room.landlord_seat)?.user_id === viewer().user_id) room.bottom.forEach((c) => S.incoming.add(c));
  return true;
}
function bottomFx(room) {
  const cards = R.sortCards(room.bottom), n = cards.length, key = S.bottomKey;
  const lord = bySeat(room.landlord_seat), mine = lord.user_id === viewer().user_id;
  const slots = [...document.querySelectorAll('.bc-row .card')].map((e) => e.getBoundingClientRect());
  const board = document.querySelector('.board').getBoundingClientRect();
  const rows = n > 4 && board.width / n < 66 ? 2 : 1, per = Math.ceil(n / rows); // 手机上 6、8 张排两行
  const w = Math.min(n > 4 ? 84 : 104, board.width * (n > 4 ? .9 / per / 1.1 : .24));
  const gap = w * (n > 4 ? 1.08 : 1.15), high = w * 1.4 + 8;
  const top = board.top + board.height / 2 - (rows * high - 8) / 2;
  const live = (f) => () => { if (S.bottomPhase === 'away' && S.bottomKey === key) f(); };
  const tip = flyer(`<div class="df-tip">${mine && !S.watching ? '你的底牌' : `${esc(lord.name)} 的底牌`}</div>`, w, lord);
  tip.style.transform = at(board.left + board.width / 2 - w / 2, top);
  setTimeout(() => tip.classList.add('open'), 420);
  setTimeout(() => tip.classList.add('going'), 1950);
  setTimeout(() => tip.remove(), 2300);
  cards.forEach((c, i) => {
    const row = Math.floor(i / per), inRow = Math.min(per, n - row * per), col = i % per;
    const el = flyer(`<div class="df-in"><div class="card back"></div>${cardHtml(c, wildCls(c))}</div>`, w, lord);
    const mid = at(board.left + board.width / 2 + (col - (inRow - 1) / 2) * gap - w / 2, top + row * high);
    const lag = i * (n > 4 ? 45 : 90);
    el.animate([{ transform: over(slots[i], w, slots[i].width / w) }, { transform: mid }], { duration: 480, delay: lag, easing: 'cubic-bezier(.2, .8, .3, 1)', fill: 'both' });
    setTimeout(() => el.classList.add('open'), 420 + lag);
    setTimeout(() => {
      if (!el.isConnected) return;
      const to = mine ? handCard(c)?.getBoundingClientRect() : document.querySelector(`.pod[data-seat="${lord.seat}"] .pod-avatar`)?.getBoundingClientRect();
      const o = { duration: 380, easing: 'cubic-bezier(.5, 0, .3, 1)', fill: 'both' };
      if (mine && to) el.animate([{ transform: mid }, { transform: at(to.left, to.top, to.width / w) }], o);
      else if (to) el.animate([{ transform: mid, opacity: 1 }, { opacity: 1, offset: .75 }, { transform: over(to, w, .3), opacity: 0 }], o);
      else el.animate([{ opacity: 1 }, { opacity: 0 }], o);
    }, 1950 + lag * .6);
    setTimeout(() => { el.remove(); if (mine) live(() => markFresh(c))(); }, 2330 + lag * .6);
  });
  setTimeout(live(() => { // 原位补上，之后一直能看到底牌是什么
    S.bottomPhase = null;
    const box = document.querySelector('.bc-row');
    if (box && S.st?.room.bottom) box.innerHTML = bottomHtml(S.st.room, n, true);
  }), BOTTOM_MS);
}
// 别人摸牌：只看到一张牌背飞过去
function drawFxOther(seat) {
  if (reduceMotion()) return;
  const pile = document.querySelector('.bottom-cards')?.getBoundingClientRect();
  const to = (document.querySelector(`.pod[data-seat="${seat}"] .pod-avatar`) || document.getElementById('hand'))?.getBoundingClientRect();
  if (!pile || !to) return;
  const el = flyer('<div class="card back"></div>', 44, bySeat(seat));
  el.animate([{ transform: over(pile, 44, .8), opacity: 0 }, { opacity: 1, offset: .2 }, { opacity: 1, offset: .8 }, { transform: over(to, 44, .6), opacity: 0 }], { duration: 750, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'both' });
  setTimeout(() => el.remove(), 760);
}

function confetti() {
  const box = document.createElement('div');
  box.className = 'confetti';
  const colors = ['#D97757', '#E8B04B', '#6A9B6E', '#5E86C4', '#C2412D', '#F2C9B6'];
  for (let i = 0; i < 46; i++) {
    const s = document.createElement('i');
    s.style.cssText = `left:${Math.random() * 100}%;background:${colors[i % colors.length]};animation-delay:${Math.random() * 0.5}s;animation-duration:${1.8 + Math.random() * 1.4}s;--r:${Math.random() * 720 - 360}deg;--x:${Math.random() * 160 - 80}px`;
    box.appendChild(s);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 3600);
}

// ---------- 牌桌 ----------
function scoreDelta(result, seat) {
  const d = result.delta?.[seat] ?? 0;
  return `<span class="beans ${d >= 0 ? 'plus' : 'minus'}">${d > 0 ? '+' : ''}${d} 分</span>`;
}
// 暗地主：打完才公布是谁
const moleLine = (result) => ((result.mole ?? null) === null ? '' : `<div class="mole-line">暗地主是 <b>${bySeat(result.mole)?.user_id === S.uid ? '你' : esc(bySeat(result.mole)?.name || '')}</b></div>`);
// 结算时显示赢家最后打出的那一手（管理员直接判负的局没有最后一手）
function lastHand(room, result) {
  const lp = room.last_play;
  if (!lp?.cards || lp.seat !== result.winner_seat || result.hands?.[lp.seat]?.length) return '';
  const p = bySeat(lp.seat);
  const mine = p && p.user_id === S.uid;
  return `<div class="last-hand"${skinAttr(p)}><span class="lh-label">${mine ? '你' : `<b>${esc(p?.name || '赢家')}</b> `}最后出的是<b>${R.playName(lp)}</b></span>${playedCards(lp)}</div>`;
}

function renderTable() {
  const { room, players } = S.st;
  const n = players.length;
  const my = viewer();
  const myTurn = !S.watching && room.turn_seat === my.seat;
  const viewTurn = room.turn_seat === my.seat;
  const freeGame = room.result && (room.result.bots || noBeans({ ...room, bean_rate: room.result.bean_rate })); // 刚结束的这局没算豆（房主可能已经改了下一局的）
  const openHands = room.fun === 'open'; // 娱乐模式「全员透视」：大家都看得到
  const allHands = S.watching || openHands ? S.st.all_hands : null;
  const last = room.last_play && room.last_play.seat !== my.seat ? room.last_play : null;
  const result = room.status === 'finished' ? room.result : null;

  // 新的一局：重置动画状态
  if (room.status === 'bidding' && S.dealRound !== room.round) {
    S.dealRound = room.round;
    S.dealAnim = true;
    S.prevActs = {};
  }
  const fxQueue = [];
  let boomBy = null; // 刚打出炸弹、又买了特效的人
  const drawSeats = []; // 刚摸了牌的对手
  const actChanged = (p) => {
    const k = JSON.stringify(p.last_action || null);
    const changed = S.prevActs[p.seat] !== undefined && S.prevActs[p.seat] !== k;
    S.prevActs[p.seat] = k;
    if (changed) {
      const kind = specialPair(p.last_action);
      if (kind) fxQueue.push({ kind, name: p.name });
      else if (['bomb', 'rocket'].includes(p.last_action?.t) && p.look?.b) boomBy = p;
    }
    return changed;
  };

  // 对手围坐在牌桌四周：上家在左，下家在右，其余的在上方
  const opps = [];
  for (let i = n - 1; i >= 1; i--) opps.push(bySeat((my.seat + i) % n));
  const k = opps.length;
  const slots = ['left', ...Array(Math.max(0, k - 2)).fill('top'), 'right'];
  const podHtml = (p, slot, idx) => {
    const turn = room.turn_seat === p.seat && !result;
    const changed = actChanged(p);
    if (changed && p.last_action?.draw) drawSeats.push(p.seat);
    let play = actionHtml(p, changed);
    if (result) {
      const left = result.hands?.[p.seat] || [];
      const d = result.beans?.[p.seat] ?? (result.delta?.[p.seat] ?? 0) * (room.bean_rate ?? 100);
      play = `<div class="delta">${freeGame || p.bot ? scoreDelta(result, p.seat) : beanDelta(d, 16)}</div>` + (left.length ? miniCards(left) : '<div class="say">出完了</div>');
    }
    const warn = p.card_count > 0 && p.card_count <= 2 && room.status === 'playing';
    const pos = idx === 0 ? '上家' : idx === k - 1 ? '下家' : '';
    const seen = allHands && !result ? allHands[p.seat] : null;
    return `
      <div class="pod pod-${slot}${turn ? ' turn' : ''}" data-seat="${p.seat}"${skinAttr(p)}>
        <div class="pod-side">
        <div class="pod-info">
          ${bubbleFor(p.user_id)}
          <div class="pod-avatar" data-head="${p.user_id}"${X.throwTip(p)}>${ava(p)}<span class="pod-cnt${warn ? ' warn' : ''}" title="剩余手牌">${p.card_count}</span></div>
          <div class="pod-text">
            <div class="pod-name">${nameHtml(p.name, p.is_admin, 'nmt', p.look?.n)}${p.is_admin ? adminTag(true) : ''}${X.titleTag(p.title)}${roleTag(p)}</div>
            <div class="pod-sub">${p.bot ? '<span>机器人</span>' : beans(p.beans, 12)}${pos ? `<span class="pos">${pos}</span>` : ''}</div>
          </div>
        </div>
        ${seen ? `<div class="pod-hand">${handText(seen)}</div>` : ''}
        </div>
        <div class="pod-play">${turn ? '<div class="thinking"><i></i><i></i><i></i></div>' : play}</div>
      </div>`;
  };
  const pods = opps.map((p, i) => ({ slot: slots[i], html: podHtml(p, slots[i], i) }));
  const leftPod = pods.find((x) => x.slot === 'left')?.html || '';
  const rightPod = pods.find((x) => x.slot === 'right')?.html || '';
  const topPods = pods.filter((x) => x.slot === 'top').map((x) => x.html).join('');

  // 底牌
  const bcount = n === 3 || ['flash', 'draw'].includes(room.fun) ? 3 : n === 6 ? 6 : 8;
  if (room.status === 'bidding') S.bidKey = roundKey(room);
  const opened = room.status === 'playing' && room.bottom && S.bottomKey !== roundKey(room);
  const flyBottom = startBottom(room);
  const bottom = bottomHtml(room, bcount, opened);

  // 状态
  let status = '';
  const turnName = room.turn_seat !== null ? esc(bySeat(room.turn_seat)?.name) : '';
  if (room.status === 'bidding') {
    status = myTurn ? `轮到你叫分${room.bid ? `<small>当前 ${room.bid} 分</small>` : ''}` : `等待 <b>${turnName}</b> 叫分`;
  } else if (room.status === 'playing') {
    if (myTurn) status = last ? `轮到你出牌<small>要大过 ${esc(bySeat(last.seat)?.name)} 的${R.playName(last)}</small>` : `轮到你出牌<small>${room.gift ? '可以先送一张牌给别人' : R.TABOO[room.taboo] ? `这一局不准出${R.TABOO[room.taboo]}` : '可以出任意牌型'}</small>`;
    else status = `等待 <b>${turnName}</b> 出牌`;
  }

  let resultHtml = '';
  const giveup = result?.giveup ? `${result.giveup === 'landlord' ? '地主' : '农民'}投降 · ` : '';
  const resultInfo = result && `底分 ${room.bid} × ${multText(result.multiplier)} · ${result.bots ? '有机器人，不算欢乐豆' : rateText({ ...room, bean_rate: result.bean_rate ?? room.bean_rate })}`;
  if (result && S.watching) {
    resultHtml = `
      <div class="result win">
        <div class="result-emoji">🏆</div>
        <div class="result-title serif">${result.winner === 'landlord' ? '地主' : '农民'}获胜</div>
        <div class="result-sub">${giveup}${result.spring ? '<b>春天</b> · ' : ''}${resultInfo}</div>
        ${moleLine(result)}${lastHand(room, result)}
        <div class="waiting-pill">${ICON.eye}观战中 · 等待下一局</div>
      </div>`;
  } else if (result) {
    const iAmLord = my.seat === room.landlord_seat || my.seat === (result.mole ?? null); // 暗地主和地主一伙
    const win = (result.winner === 'landlord') === iAmLord;
    const d = result.beans?.[my.seat] ?? (result.delta?.[my.seat] ?? 0) * (room.bean_rate ?? 100);
    if (S.resultRound !== room.round) {
      S.resultRound = room.round;
      if (win) setTimeout(confetti, 150);
      setTimeout(X.checkAchievements, 1200);
      setTimeout(loadWallet, 1800); // 输到不足 10,000 豆的话，这时候发救济金
    }
    resultHtml = `
      <div class="result ${win ? 'win' : 'lose'}">
        <div class="result-emoji">${win ? '🎉' : '🍂'}</div>
        <div class="result-title serif">${win ? '你赢了' : '你输了'}</div>
        <div class="result-sub">${giveup}${result.winner === 'landlord' ? '地主' : '农民'}获胜${result.spring ? ' · <b>春天</b>' : ''} · ${resultInfo}</div>
        <div class="result-delta">${freeGame ? scoreDelta(result, my.seat) : beanDelta(d, 26)}</div>
        ${moleLine(result)}${lastHand(room, result)}
        ${isFun(room) ? `<div class="result-rate fun">${beansControl(room, true)}</div>` : `<div class="result-rate">${rateControl(room, true)}</div>
        <div class="result-rate">${specialControl(room.allow_special, true)}</div>`}
        <div class="result-rate">${timerControl(room, true)}</div>
        ${isHost()
          ? `<button class="btn primary" id="again" ${n >= room.min_players ? '' : 'disabled'}>再来一局</button>${canAddBot() && n < room.min_players ? '<button class="btn" data-addbot>＋ 机器人补位</button>' : ''}${n < room.min_players ? `<p class="muted small">人数不足 ${room.min_players} 人</p>` : ''}`
          : '<div class="waiting-pill"><span class="pulse-dot"></span>等待房主开始下一局</div>'}
      </div>`;
  }

  let controls = '';
  if (room.status === 'bidding' && myTurn) {
    controls = `<button class="btn" data-bid="0">不叫</button>` +
      [1, 2, 3].map((k) => `<button class="btn primary" data-bid="${k}" ${k <= room.bid ? 'disabled' : ''}>${k} 分</button>`).join('');
  } else if (room.status === 'playing' && myTurn) {
    controls = `
      <button class="btn" id="pass" ${last ? '' : 'disabled'}>不要</button>
      <button class="btn" id="hint">提示</button>
      <button class="btn primary" id="play">出牌</button>`;
  }
  controls += X.skillButton(myTurn) + X.giftButton(myTurn);
  if (S.watching) {
    controls = `<div class="watch-bar">${ICON.eye}<span>观战中 · <b>${esc(my.name)}</b> 的视角</span>${allHands && !openHands ? '<span class="chip accent">管理员：可看所有手牌</span>' : ''}
      ${canJoinNow() ? '<button class="btn sm primary" id="joinWatch">加入游戏</button>' : ''}</div>`;
  }
  const myChanged = actChanged(my);
  const drewNow = trackDraw(room, S.watching ? allHands?.[my.seat] : S.st.hand);
  let myAct = myTurn && !result ? '' : actionHtml(my, myChanged, S.drawn);
  if (S.watching && viewTurn && !result) myAct = '<div class="thinking"><i></i><i></i><i></i></div>';
  if (result) {
    const left = result.hands?.[my.seat] || [];
    myAct = left.length ? miniCards(left) : '';
  }

  $app.innerHTML = `
    <div class="page game ${room.status}${enterCls('table:' + room.id)}">
      ${roomNav(`<span class="mult-chip">底分 <b>${room.bid || '-'}</b><i></i><b>${room.multiplier}</b> 倍${room.multiplier >= MAX_MULT ? '（封顶）' : ''}${!nowRate() ? '' : `<i class="mc-rate"></i><span class="mc-rate"><b>${fmt(nowRate())}</b> 豆/分</span>`}</span>`)}
      ${room.message ? `<div class="notice">${esc(room.message)}</div>` : ''}
      <div class="board n${k}">
        <div class="b-top">
          <div class="bottom-cards"><span class="lbl">底牌</span><div class="bc-row"${room.bottom ? skinAttr(bySeat(room.landlord_seat)) : ''}>${bottom}</div></div>
          ${funMode(room) ? `<div class="fun-line"><b style="background:${FUN_ART[room.fun || 'six7'].c}">${funMode(room).name}</b>${phrases(funText(room))}${X.modesHelp()}</div>` : ''}
          ${topPods ? `<div class="top-pods">${topPods}</div>` : ''}
        </div>
        <div class="b-left">${leftPod}</div>
        <div class="b-center">${resultHtml || `<div class="table-status${myTurn ? ' my-turn' : ''}">${status}</div>${clockHtml()}`}</div>
        <div class="b-right">${rightPod}</div>
        <div class="b-mine"><div class="my-act"${skinAttr(my)}>${myAct}</div></div>
      </div>
      <div class="my-area${myTurn && !result ? ' turn' : ''}">
        <div class="controls${S.st.giveup && !S.watching ? ' has-gu' : ''}">${giveupButton()}${controls}<span class="sel-info" id="selInfo"></span>
          <button class="chat-inline" data-chat-open title="聊天">${ICON.chat}<span class="chat-badge${S.chat?.unread ? ' on' : ''}">${S.chat?.unread || ''}</span></button>
        </div>
        <div class="hand" id="hand"${skinAttr(my)}></div>
        <div class="mybar">
          ${bubbleFor(my.user_id)}
          ${S.watching ? `<span class="chip">${ICON.eye}视角</span>` : ''}
          <span class="mb-g">${ava(my, 'xs', ` data-head="${my.user_id}"`, !S.watching)}
          <b class="${S.watching ? '' : 'js-myname'}${my.is_admin && !my.look?.n ? ' admin-name' : ''}" data-fx>${nameFx(my.name, my.look?.n, my.is_admin) || esc(my.name)}</b>${my.is_admin ? adminTag(true) : ''}${X.titleTag(my.title)}${roleTag(my)}</span>
          <span class="mb-g"><span>${my.card_count} 张</span>
          <span class="mb-sep"></span>${my.bot ? '机器人' : beans(my.beans)}
          <span class="mb-sep"></span><span>${my.score} 分</span></span>
        </div>
      </div>
    </div>`;

  bindNav();
  $app.querySelectorAll('[data-bid]').forEach((b) => { b.onclick = () => act('ddz_bid', { p_amount: +b.dataset.bid }); });
  const again = document.getElementById('again');
  if (again) again.onclick = () => act('ddz_start_game', {});
  bindRate();
  bindBots();
  const pass = document.getElementById('pass');
  if (pass) pass.onclick = () => { S.selected.clear(); act('ddz_pass_turn', {}); };
  const hint = document.getElementById('hint');
  if (hint) hint.onclick = () => doHint(last);
  const play = document.getElementById('play');
  if (play) play.onclick = () => doPlay(last);
  const us = document.getElementById('useSkill');
  if (us) us.onclick = X.skillDialog;
  const gu = document.getElementById('giveup');
  if (gu) gu.onclick = giveupDialog;
  giveupNotice();
  const gc = document.getElementById('giveCard');
  if (gc) gc.onclick = X.giftDialog;
  const jw = document.getElementById('joinWatch');
  if (jw) jw.onclick = () => { location.hash = `#/ddz/room/${room.id}`; };

  renderHand();
  if (flyBottom) bottomFx(room);
  if (drewNow.length && room.fun !== 'draw') {
    const other = room.fx?.by === my.seat ? room.fx?.to : room.fx?.by;
    drawFx(drewNow, room.fx?.k === 'swap' ? '换到' : '收到', document.querySelector(`.pod[data-seat="${other}"] .pod-avatar`), .8); // 放低一点，上面要放技能横幅
  } else if (drewNow.length) drawFx(drewNow);
  else if (myChanged && my.last_action?.draw) drawSeats.push(my.seat);
  drawSeats.forEach(drawFxOther);
  if (fxQueue.length) funnyFx(fxQueue[fxQueue.length - 1]);
  else if (boomBy) boomFx(boomBy, my);
  if (funMode(room) && room.status === 'bidding' && S.funRound !== `${room.id}:${room.round}`) {
    S.funRound = `${room.id}:${room.round}`;
    funIntro(room);
  }
  if (room.fun === 'swap' && room.message?.startsWith('乾坤大挪移') && S.swapVer !== `${room.id}:${room.ver}`) {
    S.swapVer = `${room.id}:${room.ver}`;
    swapFx(S.st.players.length);
  }
  if (room.fun === 'mole' && room.status === 'playing' && S.moleRound !== room.round) {
    // 只在刚定下地主时弹；中途刷新进来不重复弹
    if (S.moleRound !== undefined && !S.watching) setTimeout(() => { if (S.st?.room.id === room.id && S.st.room.status === 'playing') X.moleIntro(); }, flyBottom ? BOTTOM_MS : 0);
    S.moleRound = room.round;
  } else if (S.moleRound === undefined) S.moleRound = 0;
  const fxKey = room.fx ? `${room.round}:${room.fx.id}` : null;
  if (fxKey && S.fxKey !== undefined && S.fxKey !== fxKey) X.skillFx(room.fx);
  S.fxKey = fxKey;
  autoPass(room, my, myTurn, last);
}

// 要不起时自动不要
function autoPass(room, my, myTurn, last) {
  if (room.status !== 'playing' || !myTurn || !last) return;
  if (S.st.skill && !S.st.skill.used) return; // 还有技能没用，可能想用技能
  const key = `${room.id}:${room.round}:${JSON.stringify(room.last_play)}`;
  const showIt = () => {
    const st = document.querySelector('.table-status');
    if (st) st.textContent = '要不起，自动不要…';
    document.getElementById('play')?.setAttribute('disabled', '');
  };
  if (S.autoPassKey === key) { showIt(); return; }
  if (R.hints(S.st.hand || [], last, ...rules()).length) return;
  S.autoPassKey = key;
  showIt();
  setTimeout(() => {
    const r = S.st?.room;
    if (!r || r.id !== room.id || r.status !== 'playing' || r.turn_seat !== my.seat) return;
    if (`${r.id}:${r.round}:${JSON.stringify(r.last_play)}` !== key) return;
    S.selected.clear();
    S.sb.rpc('ddz_pass_turn', { p_room: room.id }).then(() => { if (S.roomId === room.id) loadRoom(); });
  }, 1000);
}

// 这一局的规则参数，传给 rules.js
const rules = () => R.ruleArgs(S.st.room, S.st.players.length);
// 选的牌为什么不能出
function whyNot(cards, last) {
  const a = rules(), ban = a[4];
  if (ban && R.choosePlay(cards, last, ...a.slice(0, 4))) return `这一局不准出${R.TABOO[ban]}`;
  return R.classify(cards, ...a).length ? '管不上' : '不是有效牌型';
}

function selInfo() {
  const el = document.getElementById('selInfo');
  const play = document.getElementById('play');
  if (!el) return;
  if (!play) { el.textContent = ''; return; }
  const room = S.st.room;
  const my = me();
  const last = room.last_play && room.last_play.seat !== my.seat ? room.last_play : null;
  const cards = [...S.selected];
  if (!cards.length) { el.textContent = ''; el.className = 'sel-info'; play.disabled = true; return; }
  const ok = R.choosePlay(cards, last, ...rules());
  if (ok) { el.textContent = R.playName(ok) + (ok.as?.some((r) => r !== room.wild) ? `（万能牌当 ${[...new Set(ok.as)].map(R.rankLabel).join('、')}）` : ''); el.className = 'sel-info ok'; play.disabled = false; }
  else { el.textContent = whyNot(cards, last); el.className = 'sel-info bad'; play.disabled = true; }
}

function doHint(last) {
  if (!S.hints) { S.hints = R.hints(S.st.hand || [], last, ...rules()); S.hintIdx = 0; }
  if (!S.hints.length) { toast('没有能大过上家的牌'); return; }
  const h = S.hints[S.hintIdx % S.hints.length];
  S.hintIdx++;
  S.selected = new Set(h);
  renderHand();
}

async function doPlay(last) {
  const cards = [...S.selected];
  if (!cards.length) { toast('请先选牌'); return; }
  const claim = R.choosePlay(cards, last, ...rules());
  if (!claim) { toast(whyNot(cards, last), true); return; }
  const ok = await act('ddz_play_cards', { p_cards: cards, p_claim: claim });
  if (ok) S.selected.clear();
}

// ---------- 手牌（支持点击和滑动多选） ----------
function sortHand(cards) {
  const w = S.st.room.wild, cs = R.sortCards(cards);
  return w ? [...cs.filter((c) => R.rank(c) === w), ...cs.filter((c) => R.rank(c) !== w)] : cs;
}
function renderHand() {
  const box = document.getElementById('hand');
  if (!box) return;
  const watchCount = S.watching ? (viewer()?.card_count || 0) : 0;
  const seenHand = S.watching && S.st.all_hands ? S.st.all_hands[viewer()?.seat] : null;
  const cards = S.watching
    ? (seenHand ? sortHand(seenHand) : Array.from({ length: watchCount }, (_, i) => -1 - i))
    : sortHand(S.st.hand || []);
  const n = cards.length;
  const cw = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--cw')) || 60;
  const W = Math.min(box.clientWidth || window.innerWidth, 1100) - 4;
  const minStep = Math.max(18, cw * 0.36);
  let rows = 1;
  while (rows < 3 && n > 1 && (W - cw) / (Math.ceil(n / rows) - 1) < minStep) rows++;
  const per = Math.max(1, Math.ceil(n / rows));
  const step = per > 1 ? Math.min(cw * 0.6, (W - cw) / (per - 1)) : cw;
  let html = '';
  for (let r = 0; r * per < n; r++) {
    html += '<div class="hand-row">' + cards.slice(r * per, (r + 1) * per)
      .map((c, i) => {
        const style = `--i:${r * per + i};${i ? `margin-left:${(step - cw).toFixed(1)}px` : ''}`;
        if (c < 0) return `<div class="card back" style="${style}"></div>`;
        return cardHtml(c, `${S.selected.has(c) ? 'sel' : ''}${S.incoming.has(c) ? ' incoming' : ''}${S.fresh.has(c) ? ' fresh' : ''}${wildCls(c)}`, style);
      })
      .join('') + '</div>';
  }
  box.innerHTML = html;
  box.classList.toggle('deal', S.dealAnim);
  if (S.dealAnim) setTimeout(() => { S.dealAnim = false; box.classList.remove('deal'); }, 1500);
  box.classList.toggle('watching', S.watching);
  if (S.watching) { box.onpointerdown = box.onpointermove = box.onpointerup = null; return; }
  selInfo();
  bindHandDrag(box, cards);
}

function bindHandDrag(box, cards) {
  let start = null;
  let cur = null;
  const idxOf = (el) => (el && el.dataset && el.dataset.c !== undefined ? cards.indexOf(+el.dataset.c) : -1);
  const at = (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    return idxOf(el && el.closest ? el.closest('#hand .card') : null);
  };
  const paint = () => {
    const [a, b] = [Math.min(start, cur), Math.max(start, cur)];
    box.querySelectorAll('.card').forEach((el) => {
      const i = cards.indexOf(+el.dataset.c);
      el.classList.toggle('range', i >= a && i <= b);
    });
  };
  box.onpointerdown = (e) => {
    const i = at(e);
    if (i < 0) return;
    e.preventDefault();
    start = cur = i;
    paint();
    box.setPointerCapture?.(e.pointerId);
  };
  box.onpointermove = (e) => {
    if (start === null) return;
    const i = at(e);
    if (i >= 0 && i !== cur) { cur = i; paint(); }
  };
  box.onpointerup = () => {
    if (start === null) return;
    const [a, b] = [Math.min(start, cur), Math.max(start, cur)];
    for (let i = a; i <= b; i++) {
      const c = cards[i];
      if (S.selected.has(c)) S.selected.delete(c);
      else S.selected.add(c);
    }
    start = cur = null;
    S.dealAnim = false;
    renderHand();
  };
  box.onpointercancel = () => { start = cur = null; renderHand(); };
}

// ---------- 管理后台 ----------
async function adminRpc(fn, args = {}) {
  const { data, error } = await S.sb.rpc(fn, args);
  if (error) {
    if (isBanErr(error.message)) showBanned(error.message);
    else toast(error.message, true);
    return null;
  }
  if (data && data.error) {
    toast(data.error, true);
    if (data.error === '你不是管理员') { S.isAdmin = false; location.hash = '#/'; }
    return null;
  }
  return data;
}

async function showAdmin() {
  S.view = 'admin';
  $app.innerHTML = '<div class="center-page"><div class="spinner"></div></div>';
  const { data, error } = await S.sb.rpc('hub_am_admin');
  if (S.view !== 'admin') return;
  if (error) { fatal('数据库还没有初始化', `${esc(error.message)}<br>请在 Supabase 的 SQL Editor 中运行 setup.sql。`); return; }
  S.isAdmin = !!data;
  if (!S.isAdmin) { toast('你不是管理员', true); location.hash = '#/'; return; }
  renderAdminShell();
}

function renderAdminShell() {
  if (S.view !== 'admin') return;
  $app.innerHTML = `
  <div class="page admin${enterCls('admin')}">
    <nav class="nav">
      <div class="brand"><span class="mark">♠</span><span class="serif">管理员模式</span></div>
      <div class="nav-right">
        ${themeBtn()}
        <a class="btn sm" href="#/">${ICON.back}<span>退出管理员模式</span></a>
      </div>
    </nav>
    <div class="admin-wrap">
      <aside class="admin-side" id="adminTabs">
        <button data-tab="overview"><span class="ic">▦</span>概览</button>
        <button data-tab="signups"><span class="ic">✓</span>注册审核${signupDot()}</button>
        <button data-tab="bans"><span class="ic">⊘</span>封禁管理</button>
        <button data-tab="data"><span class="ic">▤</span>数据管理</button>
        <button data-tab="hand"><span class="ic">♠</span>看牌</button>
        <button data-tab="settings"><span class="ic">⚙</span>设置</button>
      </aside>
      <main class="admin-main" id="adminMain"></main>
    </div>
  </div>`;
  document.querySelectorAll('#adminTabs button').forEach((b) => {
    b.onclick = () => { S.adminTab = b.dataset.tab; renderAdminTab(); };
  });
  renderAdminTab();
}

function renderAdminTab() {
  document.querySelectorAll('#adminTabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.adminTab));
  const main = document.getElementById('adminMain');
  if (!main) return;
  main.classList.remove('swap');
  void main.offsetWidth;
  main.classList.add('swap');
  if (S.adminTab === 'data') adminData(main);
  else if (S.adminTab === 'settings') adminSettings(main);
  else if (S.adminTab === 'bans') adminBans(main);
  else if (S.adminTab === 'signups') adminSignups(main);
  else if (S.adminTab === 'hand') adminHand(main);
  else adminOverview(main);
}

function ago(t) {
  const s = Math.max(0, (Date.now() - new Date(t).getTime()) / 1000);
  if (s < 60) return '刚刚';
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  return `${Math.floor(s / 86400)} 天前`;
}

async function adminSignups(main) {
  const d = await adminRpc('hub_admin_signups');
  if (!d || S.adminTab !== 'signups' || !main) return;
  const row = (g) => `
    <div class="su-row">
      ${ava({ name: g.name }, 'xs')}
      <div class="su-info">
        <b>${esc(g.name)}</b><span class="muted small">${ago(g.at)}${g.rejected ? '拒绝' : '申请'}</span>
        ${g.note ? `<p>${esc(g.note)}</p>` : ''}
        ${g.same?.length ? `<p class="su-same">同一个网络下已经有：${g.same.map(esc).join('、')}，可能是小号</p>` : ''}
      </div>
      ${g.rejected ? '' : `<button class="btn sm" data-su="0" data-id="${g.id}">拒绝</button>`}
      <button class="btn sm primary" data-su="1" data-id="${g.id}">同意</button>
    </div>`;
  const wait = d.list.filter((g) => !g.rejected), no = d.list.filter((g) => g.rejected);
  main.innerHTML = `
    <div class="admin-head"><h1 class="serif">注册审核</h1></div>
    <div class="admin-card"><div class="card-title">等待审核 <span class="muted">${wait.length}</span></div>${wait.map(row).join('') || '<div class="empty small"><p>没有人在等审核</p></div>'}</div>
    ${no.length ? `<div class="admin-card"><div class="card-title">拒绝过的 <span class="muted">${no.length}</span></div>${no.map(row).join('')}</div>` : ''}`;
  main.querySelectorAll('[data-su]').forEach((b) => {
    b.onclick = async () => {
      const yes = b.dataset.su === '1';
      b.disabled = true;
      if (await adminRpc('hub_admin_signup', { p_user: b.dataset.id, p_ok: yes })) toast(yes ? '已同意，对方会自动进来' : '已拒绝');
      await checkSignups();
      if (S.view === 'admin') adminSignups(main);
    };
  });
}

async function adminOverview(main) {
  main.innerHTML = '<div class="center-block"><div class="spinner"></div></div>';
  const d = await adminRpc('hub_admin_overview');
  if (!d || S.adminTab !== 'overview') return;
  const st = d.stats;
  const stat = (label, val, i) => `<div class="stat rise" style="--i:${i}"><div class="stat-val serif">${val}</div><div class="stat-label">${label}</div></div>`;
  main.innerHTML = `
    <div class="admin-head">
      <h1 class="serif">概览</h1>
      <button class="icon-btn" id="ovReload" title="刷新">${ICON.refresh}</button>
    </div>
    <div class="stats">
      ${stat('房间', st.rooms, 0)}${stat('房间内玩家', st.players, 1)}${stat('进行中的对局', st.playing, 2)}${stat('已授权设备', st.allowed, 3)}${stat('封禁中', st.banned, 4)}${stat('欢乐豆总量', fmt(st.beans), 5)}${stat('10 分钟内密钥错误', st.failures, 6)}
    </div>
    <div class="admin-card rise" style="--i:2">
      <div class="card-title">快捷操作</div>
      <div class="quick-actions">
        <button class="btn" data-q="stale">清理 1 小时未活动的房间</button>
        <button class="btn" data-q="revoke">让所有人重新输入访问密钥</button>
        <button class="btn danger" data-q="all">解散全部房间</button>
      </div>
    </div>
    <div class="admin-card rise" style="--i:3">
      <div class="card-title">斗地主房间 <span class="muted">${d.rooms.length}</span></div>
      ${d.rooms.length ? `<div class="admin-rooms">${d.rooms.map((r) => {
        const [stText, stCls] = STATUS[r.status] || [r.status, 'idle'];
        return `
        <div class="ar">
          <div class="ar-head">
            <div class="ar-title"><b>${esc(r.name)}</b><span class="status ${stCls}"><i></i>${stText}</span></div>
            <div class="ar-meta muted">${modeText(r.decks)} · ${rateText(r)} · ${r.players.length}/${r.max_players} 人 · 第 ${r.round} 局 · ${ago(r.updated_at)}活动</div>
            <div class="ar-actions">
              <button class="btn sm" data-ra="abort" data-room="${r.id}" ${['bidding', 'playing'].includes(r.status) ? '' : 'disabled'}>重置本局</button>
              <button class="btn sm" data-ra="reset_scores" data-room="${r.id}">积分清零</button>
              <button class="btn sm danger" data-ra="delete" data-room="${r.id}">解散</button>
            </div>
          </div>
          <div class="ar-players">${r.players.map((p) => `
            <span class="ap">
              ${ava({ name: p.name, bot: p.bot }, 'xs')}${esc(p.name)}${p.bot ? ' <span class="chip">机器人</span>' : ''}${p.user_id === r.host ? ' <span class="chip accent">房主</span>' : ''}
              <span class="muted">${p.score} 分</span>
              <button class="ap-kick" data-ra="kick" data-room="${r.id}" data-user="${p.user_id}" title="移出">×</button>
              ${p.bot ? '' : `<button class="ap-kick ban" data-ban="${p.user_id}" data-name="${esc(p.name)}" title="封禁">${ICON.ban}</button>`}
            </span>`).join('') || '<span class="muted">没有玩家</span>'}
          </div>
        </div>`;
      }).join('')}</div>` : '<div class="empty small"><p>没有房间</p></div>'}
    </div>
    <div class="admin-card rise" style="--i:4">
      <div class="card-title">狼人杀房间 <span class="muted">${(d.lls_rooms || []).length}</span></div>
      ${(d.lls_rooms || []).length ? `<div class="admin-rooms">${d.lls_rooms.map((r) => `
        <div class="ar">
          <div class="ar-head">
            <div class="ar-title"><b>${esc(r.name)}</b><span class="status ${r.status === 'playing' ? 'live' : r.status === 'finished' ? 'done' : 'open'}"><i></i>${r.status === 'playing' ? `第 ${r.day} 天` : r.status === 'finished' ? '已结束' : '等待中'}</span></div>
            <div class="ar-meta muted">${r.size} 人局 · 每局 ${fmt(r.bean_rate)} 豆 · ${r.players.length}/${r.size} 人 · 第 ${r.round} 局 · ${ago(r.updated_at)}活动</div>
            <div class="ar-actions">
              <a class="btn sm" href="#/lls/watch/${r.id}">观战</a>
              <button class="btn sm" data-la="reset" data-room="${r.id}" ${r.status === 'playing' ? '' : 'disabled'}>重置本局</button>
              <button class="btn sm danger" data-la="dissolve" data-room="${r.id}">解散</button>
            </div>
          </div>
          <div class="ar-players">${r.players.map((p) => `
            <span class="ap${p.alive ? '' : ' muted'}">
              <span class="avatar xs">${initial(p.name)}</span>${p.seat + 1}号 ${esc(p.name)}${p.user_id === r.host ? ' <span class="chip accent">房主</span>' : ''}
              <button class="ap-kick" data-la="kick" data-room="${r.id}" data-user="${p.user_id}" title="移出">×</button>
              <button class="ap-kick ban" data-ban="${p.user_id}" data-name="${esc(p.name)}" title="封禁">${ICON.ban}</button>
            </span>`).join('') || '<span class="muted">没有玩家</span>'}
          </div>
        </div>`).join('')}</div>` : '<div class="empty small"><p>没有狼人杀房间</p></div>'}
    </div>
    <div class="admin-card rise" style="--i:5">
      <div class="card-title">谁是卧底房间 <span class="muted">${(d.spy_rooms || []).length}</span></div>
      ${(d.spy_rooms || []).length ? `<div class="admin-rooms">${d.spy_rooms.map((r) => `
        <div class="ar">
          <div class="ar-head">
            <div class="ar-title"><b>${esc(r.name)}</b><span class="status ${r.status === 'playing' ? 'live' : r.status === 'finished' ? 'done' : 'open'}"><i></i>${r.status === 'playing' ? `第 ${Math.max(1, r.day)} 轮` : r.status === 'finished' ? '已结束' : '等待中'}</span></div>
            <div class="ar-meta muted">每局 ${fmt(r.bean_rate)} 豆 · ${r.players.length} 人 · 第 ${r.round} 局 · ${ago(r.updated_at)}活动</div>
            <div class="ar-actions">
              <a class="btn sm" href="#/spy/watch/${r.id}">观战</a>
              <button class="btn sm" data-g="spy" data-la="reset" data-room="${r.id}" ${r.status === 'playing' ? '' : 'disabled'}>重置本局</button>
              <button class="btn sm danger" data-g="spy" data-la="dissolve" data-room="${r.id}">解散</button>
            </div>
          </div>
          <div class="ar-players">${r.players.map((p) => `
            <span class="ap${p.alive ? '' : ' muted'}">
              <span class="avatar xs">${initial(p.name)}</span>${p.seat + 1}号 ${esc(p.name)}${p.user_id === r.host ? ' <span class="chip accent">房主</span>' : ''}
              <button class="ap-kick" data-g="spy" data-la="kick" data-room="${r.id}" data-user="${p.user_id}" title="移出">×</button>
              <button class="ap-kick ban" data-ban="${p.user_id}" data-name="${esc(p.name)}" title="封禁">${ICON.ban}</button>
            </span>`).join('') || '<span class="muted">没有玩家</span>'}
          </div>
        </div>`).join('')}</div>` : '<div class="empty small"><p>没有谁是卧底房间</p></div>'}
    </div>`;
  document.getElementById('ovReload').onclick = () => adminOverview(main);
  main.querySelectorAll('[data-la]').forEach((b) => {
    b.onclick = async () => {
      const a = b.dataset.la;
      const t = { dissolve: ['解散房间', '房间和正在进行的对局都会被删除。', '解散'], reset: ['重置本局', '当前对局作废，回到等待状态，欢乐豆不变。', '重置'], kick: ['移出玩家', '把这名玩家移出房间。', '移出'] }[a];
      if (!(await confirmBox(t[0], t[1], t[2], true))) return;
      if (await adminRpc(`${b.dataset.g || 'lls'}_admin_room_action`, { p_room: b.dataset.room, p_action: a, p_user: b.dataset.user || null })) adminOverview(main);
    };
  });
  main.querySelectorAll('[data-q]').forEach((b) => {
    b.onclick = async () => {
      const q = b.dataset.q;
      if (q === 'stale') {
        const r = await adminRpc('hub_admin_cleanup', { p_hours: 1 });
        if (r) toast(`已清理 ${r.deleted} 个房间`);
      } else if (q === 'all') {
        if (!(await confirmBox('解散全部房间', '所有房间和正在进行的对局都会被删除，无法恢复。', '全部解散', true))) return;
        const r = await adminRpc('hub_admin_cleanup', { p_hours: 0 });
        if (r) toast(`已解散 ${r.deleted} 个房间`);
      } else if (q === 'revoke') {
        if (!(await confirmBox('撤销所有授权', '除管理员外，所有设备下次进入都需要重新输入访问密钥。', '撤销', true))) return;
        const r = await adminRpc('hub_admin_revoke_access');
        if (r) toast(`已撤销 ${r.revoked} 个设备的授权`);
      }
      adminOverview(main);
    };
  });
  main.querySelectorAll('[data-ban]').forEach((b) => {
    b.onclick = async () => { if (await banDialog({ user_id: b.dataset.ban, name: b.dataset.name })) adminOverview(main); };
  });
  main.querySelectorAll('[data-ra]').forEach((b) => {
    b.onclick = async () => {
      const a = b.dataset.ra;
      const names = {
        delete: ['解散房间', '房间内的所有玩家都会被移出。', '解散'],
        abort: ['重置本局', '当前对局会被取消，回到等待状态。', '重置'],
        reset_scores: ['积分清零', '房间内所有玩家的积分都会变成 0。', '清零'],
        kick: ['移出玩家', '如果正在对局，本局会被取消。', '移出'],
      };
      const [t, txt, ok] = names[a];
      if (!(await confirmBox(t, txt, ok, a !== 'reset_scores'))) return;
      const r = await adminRpc('ddz_admin_room_action', { p_room: b.dataset.room, p_action: a, p_user: b.dataset.user || null });
      if (r) toast('操作成功');
      adminOverview(main);
    };
  });
}


// ---------- 数据管理（不用写 SQL） ----------
const DATA_TABLES = {
  hub_wallets: {
    label: '玩家欢乐豆', desc: '每个玩家的账号和欢乐豆余额。点带 ✎ 的格子就能直接修改；「删除」会删掉整个账号。',
    del: ['删除', '删除账号', '会删掉整个账号：欢乐豆、买过的东西、成就和访问授权，正在打的斗地主会取消，不能撤销。对方要重新输访问密钥才能进来，从新账号开始（开着注册审核的话，还要你同意）。'],
    cols: [
      { k: 'name', t: '名字', edit: 'text' }, { k: 'beans', t: '欢乐豆', edit: 'int', fmt: 'beans' },
      { k: 'last_claim', t: '上次每日领取', edit: 'date' }, { k: 'updated_at', t: '最近变动', fmt: 'ago' }, { k: 'key', t: 'UID', fmt: 'uid' },
    ],
  },
  ddz_rooms: {
    label: '房间', desc: '所有房间。可以改房间名和每分欢乐豆。',
    del: ['解散', '解散房间', '房间里的玩家都会被移出，正在进行的对局会取消。'],
    cols: [
      { k: 'name', t: '房间名', edit: 'text' }, { k: 'status', t: '状态', fmt: 'status' }, { k: 'decks', t: '模式', fmt: 'mode' },
      { k: 'player_count', t: '人数' }, { k: 'bean_rate', t: '每分欢乐豆', edit: 'int' }, { k: 'round', t: '已打局数' }, { k: 'updated_at', t: '最近活动', fmt: 'ago' },
    ],
  },
  ddz_players: {
    label: '房间里的玩家', desc: '现在在房间里的玩家。可以改名字和积分。',
    del: ['移出', '移出房间', '如果正在对局，本局会被取消。'],
    cols: [
      { k: 'name', t: '名字', edit: 'text' }, { k: 'room', t: '所在房间' }, { k: 'seat', t: '座位', fmt: 'seat' },
      { k: 'score', t: '积分', edit: 'int' }, { k: 'card_count', t: '手牌数' }, { k: 'joined_at', t: '加入时间', fmt: 'ago' },
    ],
  },
  ddz_messages: {
    label: '聊天记录', desc: '所有房间的聊天消息，最新的在最上面。',
    del: ['删除', '删除消息', '这条消息会从聊天记录里消失。'],
    cols: [
      { k: 'created_at', t: '时间', fmt: 'time' }, { k: 'room', t: '房间' }, { k: 'name', t: '发送人' }, { k: 'text', t: '内容', edit: 'text', wide: true },
    ],
  },
  hub_bans: {
    label: '封禁记录', desc: '所有封禁，包括已经过期的。可以改原因和解封时间（清空表示永久）。',
    del: ['解封', '解封', '对方马上就能重新进入网站。'],
    cols: [
      { k: 'name', t: '玩家' }, { k: 'active', t: '状态', fmt: 'active' }, { k: 'reason', t: '原因', edit: 'text' },
      { k: 'until', t: '解封时间', edit: 'datetime', fmt: 'until' }, { k: 'ip', t: 'IP' }, { k: 'created_at', t: '封禁时间', fmt: 'ago' },
    ],
  },
  hub_allowed_users: {
    label: '已授权设备', desc: '输过访问密钥的设备。撤销后对方需要重新输入密钥。',
    del: ['撤销', '撤销授权', '这台设备下次进入需要重新输入访问密钥。'],
    cols: [
      { k: 'name', t: '玩家' }, { k: 'is_admin', t: '身份', fmt: 'admin' }, { k: 'ip', t: 'IP' },
      { k: 'last_seen', t: '最近活跃', fmt: 'ago' }, { k: 'created_at', t: '授权时间', fmt: 'ago' }, { k: 'key', t: 'UID', fmt: 'uid' },
    ],
  },
};

const pad2 = (n) => String(n).padStart(2, '0');
const fullTime = (t) => { const d = new Date(t); return `${d.getMonth() + 1}-${d.getDate()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const toLocalInput = (t) => { if (!t) return ''; const d = new Date(t); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };

function dataCell(col, v) {
  if (col.fmt === 'beans') return beans(v);
  if (v === null || v === undefined || v === '') {
    if (col.fmt === 'until') return '<span class="chip warn">永久</span>';
    return '<span class="null">-</span>';
  }
  switch (col.fmt) {
    case 'ago': return ago(v);
    case 'time': return fullTime(v);
    case 'until': return fullTime(v);
    case 'uid': return `<code title="${esc(v)}">${esc(String(v).slice(0, 8))}</code>`;
    case 'status': { const [t, c] = STATUS[v] || [v, 'idle']; return `<span class="status ${c}"><i></i>${t}</span>`; }
    case 'mode': return modeText(v);
    case 'seat': return `${v + 1} 号`;
    case 'active': return v ? '<span class="chip warn">封禁中</span>' : '<span class="chip">已过期</span>';
    case 'admin': return v ? '<span class="chip accent">管理员</span>' : '玩家';
    default: return esc(v);
  }
}

async function adminData(main) {
  main.innerHTML = `
    <div class="admin-head">
      <h1 class="serif">数据管理</h1>
    </div>
    <form class="admin-card beans-form rise" id="beanForm">
      <div class="card-title">${bean(18)}发 / 扣欢乐豆</div>
      <div class="bf-row">
        <select id="bfUser"><option value="">加载中…</option></select>
        <input id="bfAmount" type="number" step="1" placeholder="数量（负数是扣除）" inputmode="numeric">
        <button class="btn primary" type="submit">确定</button>
      </div>
      <div class="bf-quick">${[100, 500, 1000, 5000, -500].map((n) => `<button type="button" class="chip-btn" data-amt="${n}">${n > 0 ? '+' : ''}${fmt(n)}</button>`).join('')}</div>
    </form>
    <div class="admin-card rise" style="--i:1">
      <div class="data-tabs" id="dataTabs">${Object.entries(DATA_TABLES).map(([k, t]) => `<button data-t="${k}">${t.label}</button>`).join('')}</div>
      <p class="muted small data-desc" id="dataDesc"></p>
      <form class="user-search" id="dataSearch"><input id="dataQ" placeholder="搜索…" autocomplete="off"><button class="btn" type="submit">搜索</button></form>
      <div id="dataGrid"><div class="center-block"><div class="spinner"></div></div></div>
    </div>
    <details class="admin-card adv rise" style="--i:2">
      <summary>高级：直接输入 SQL 命令（懂 SQL 才用）</summary>
      <div id="sqlBox"></div>
    </details>`;
  adminSql(document.getElementById('sqlBox'));

  // 发豆
  const users = await adminRpc('hub_admin_users');
  const sel = document.getElementById('bfUser');
  if (users && sel) {
    sel.innerHTML = '<option value="">选择玩家…</option><option value="*">所有玩家</option>' +
      users.users.map((u) => `<option value="${u.user_id}">${esc(u.name)}（${fmt(u.beans)} 豆 · ${esc(u.user_id.slice(0, 8))}）</option>`).join('');
  }
  main.querySelectorAll('[data-amt]').forEach((b) => { b.onclick = () => { document.getElementById('bfAmount').value = b.dataset.amt; }; });
  document.getElementById('beanForm').onsubmit = async (e) => {
    e.preventDefault();
    const who = sel.value;
    const n = Math.trunc(Number(document.getElementById('bfAmount').value));
    if (!who) { toast('先选一个玩家', true); return; }
    if (!n) { toast('填一个数量，不能是 0', true); return; }
    const name = who === '*' ? '所有玩家' : sel.selectedOptions[0].textContent.split('（')[0];
    if (!(await confirmBox(n > 0 ? '发欢乐豆' : '扣欢乐豆', `给「${name}」${n > 0 ? '发' : '扣'} ${fmt(Math.abs(n))} 个欢乐豆？${n < 0 ? '最多扣到 0。' : ''}`, '确定'))) return;
    const r = await adminRpc('hub_admin_add_beans', { p_user: who === '*' ? null : who, p_delta: n });
    if (r) {
      toast(`已${n > 0 ? '发给' : '扣除'} ${r.count} 个玩家`);
      document.getElementById('bfAmount').value = '';
      if (S.data.table === 'hub_wallets') loadDataGrid();
    }
  };

  // 表格
  main.querySelectorAll('[data-t]').forEach((b) => {
    b.onclick = () => { S.data = { table: b.dataset.t, q: '', offset: 0 }; document.getElementById('dataQ').value = ''; loadDataGrid(); };
  });
  document.getElementById('dataSearch').onsubmit = (e) => {
    e.preventDefault();
    S.data.q = document.getElementById('dataQ').value.trim();
    S.data.offset = 0;
    loadDataGrid();
  };
  document.getElementById('dataQ').value = S.data.q;
  loadDataGrid();
}

async function loadDataGrid() {
  const { table, q, offset } = S.data;
  const def = DATA_TABLES[table];
  document.querySelectorAll('#dataTabs [data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === table));
  const desc = document.getElementById('dataDesc');
  if (desc) desc.textContent = def.desc;
  const box = document.getElementById('dataGrid');
  if (!box) return;
  box.classList.add('loading');
  const d = await adminRpc('hub_admin_table', { p_table: table, p_q: q || null, p_offset: offset });
  box.classList.remove('loading');
  if (!d || S.data.table !== table || S.adminTab !== 'data') return;
  if (!d.rows.length) {
    box.innerHTML = `<div class="empty small"><p>${q ? '没有搜到符合的记录' : '这里还没有数据'}</p></div>`;
    return;
  }
  const page = Math.floor(offset / 50) + 1;
  const pages = Math.max(1, Math.ceil(d.total / 50));
  box.innerHTML = `
    <div class="table-wrap"><table class="data grid">
      <thead><tr>${def.cols.map((c) => `<th>${c.t}${c.edit ? ' <span class="pen">✎</span>' : ''}</th>`).join('')}<th></th></tr></thead>
      <tbody>${d.rows.map((r, i) => `
        <tr data-i="${i}">${def.cols.map((c) => `<td class="${c.edit ? 'editable' : ''}${c.wide ? ' wide' : ''}" data-col="${c.k}">${dataCell(c, r[c.k])}</td>`).join('')}
          <td class="act"><button class="btn sm danger" data-del="${i}">${def.del[0]}</button></td>
        </tr>`).join('')}</tbody>
    </table></div>
    <div class="pager">
      <span class="muted small">共 ${fmt(d.total)} 条${pages > 1 ? ` · 第 ${page} / ${pages} 页` : ''}</span>
      ${pages > 1 ? `<button class="btn sm" id="pgPrev" ${page <= 1 ? 'disabled' : ''}>上一页</button><button class="btn sm" id="pgNext" ${page >= pages ? 'disabled' : ''}>下一页</button>` : ''}
    </div>`;
  const prev = document.getElementById('pgPrev');
  if (prev) prev.onclick = () => { S.data.offset = Math.max(0, offset - 50); loadDataGrid(); };
  const next = document.getElementById('pgNext');
  if (next) next.onclick = () => { S.data.offset = offset + 50; loadDataGrid(); };

  box.querySelectorAll('[data-del]').forEach((b) => {
    b.onclick = async () => {
      const r = d.rows[+b.dataset.del];
      const who = r.name ? `「${r.name}」` : '';
      if (!(await confirmBox(def.del[1] + who, def.del[2], def.del[0], true))) return;
      const res = await adminRpc('hub_admin_delete', { p_table: table, p_key: r.key });
      if (res) { toast('操作成功'); loadDataGrid(); }
    };
  });

  box.querySelectorAll('td.editable').forEach((td) => {
    td.onclick = () => {
      if (td.classList.contains('editing')) return;
      const row = d.rows[+td.parentElement.dataset.i];
      const col = def.cols.find((c) => c.k === td.dataset.col);
      const old = row[col.k];
      const type = { int: 'number', date: 'date', datetime: 'datetime-local', text: 'text' }[col.edit];
      const init = col.edit === 'datetime' ? toLocalInput(old) : (old ?? '');
      td.classList.add('editing');
      td.innerHTML = `
        <div class="cell-edit">
          <input type="${type}" value="${esc(init)}" ${col.edit === 'int' ? 'step="1"' : ''} ${col.edit === 'text' ? 'maxlength="100"' : ''}>
          <button class="ce-ok" title="保存（回车）">✓</button><button class="ce-no" title="取消（Esc）">✕</button>
        </div>
        ${col.edit === 'datetime' ? '<div class="ce-hint">清空表示永久</div>' : ''}`;
      const input = td.querySelector('input');
      input.focus();
      if (input.select && col.edit !== 'date' && col.edit !== 'datetime') input.select();
      const cancel = () => { td.classList.remove('editing'); td.innerHTML = dataCell(col, old); };
      const save = async () => {
        let v = input.value;
        if (col.edit === 'datetime' && v) v = new Date(v).toISOString();
        if (String(v) === String(old ?? '')) { cancel(); return; }
        input.disabled = true;
        const res = await adminRpc('hub_admin_edit', { p_table: table, p_key: row.key, p_col: col.k, p_val: v });
        if (res) {
          toast('已保存');
          loadDataGrid();
        } else {
          input.disabled = false;
          input.focus();
        }
      };
      td.querySelector('.ce-ok').onclick = (e) => { e.stopPropagation(); save(); };
      td.querySelector('.ce-no').onclick = (e) => { e.stopPropagation(); cancel(); };
      input.onkeydown = (e) => {
        if (e.key === 'Enter') { e.preventDefault(); save(); }
        if (e.key === 'Escape') cancel();
      };
    };
  });
}

const SNIPPETS = [
  ['所有房间', 'select id, name, status, decks, round, updated_at\nfrom rooms\norder by updated_at desc;'],
  ['所有玩家', 'select p.name, p.score, p.seat, p.card_count, r.name as room\nfrom players p join ddz_rooms r on r.id = p.room_id\norder by r.name, p.seat;'],
  ['积分榜', 'select name, sum(score) as total\nfrom players\ngroup by name\norder by total desc;'],
  ['欢乐豆', 'select name, beans, last_claim, updated_at\nfrom wallets\norder by beans desc;'],
  ['发欢乐豆', "update hub_wallets set beans = beans + 1000\nwhere name = '玩家名字';"],
  ['已授权设备', 'select * from hub_allowed_users\norder by last_seen desc nulls last;'],
  ['封禁记录', 'select * from hub_bans\norder by created_at desc;'],
  ['管理员', 'select * from hub_admins;'],
  ['密钥错误记录', 'select kind, count(*), max(at) as last_try\nfrom auth_failures\ngroup by kind;'],
  ['聊天记录', 'select m.created_at, r.name as room, m.name, m.text\nfrom messages m join ddz_rooms r on r.id = m.room_id\norder by m.id desc\nlimit 100;'],
  ['清理闲置房间', "delete from ddz_rooms\nwhere updated_at < now() - interval '1 hour';"],
];

function cellHtml(v) {
  if (v === null || v === undefined) return '<span class="null">NULL</span>';
  if (typeof v === 'object') return `<code>${esc(JSON.stringify(v))}</code>`;
  return esc(v);
}

function adminSql(main) {
  main.innerHTML = `
    <p class="muted small">这里可以直接输入 SQL 命令，以数据库所有者身份执行，写错可能会删掉数据。不懂 SQL 的话用上面的表格就够了。</p>
    <div class="sql-card">
      <div class="snippets">${SNIPPETS.map((s, i) => `<button class="chip-btn" data-s="${i}">${s[0]}</button>`).join('')}</div>
      <textarea id="sqlInput" spellcheck="false" autocomplete="off">${esc(sessionStorage.getItem('ddz_sql') || SNIPPETS[0][1])}</textarea>
      <div class="sql-bar">
        <span class="muted small">⌘/Ctrl + Enter 运行 · SELECT 最多返回 500 行</span>
        <button class="btn primary" id="runSql">运行 ${ICON.arrow}</button>
      </div>
    </div>
    <div id="sqlOut"></div>`;
  const ta = document.getElementById('sqlInput');
  const out = document.getElementById('sqlOut');
  ta.oninput = () => sessionStorage.setItem('ddz_sql', ta.value);
  main.querySelectorAll('[data-s]').forEach((b) => {
    b.onclick = () => { ta.value = SNIPPETS[+b.dataset.s][1]; ta.oninput(); ta.focus(); };
  });
  const run = async () => {
    const sql = ta.value.trim();
    if (!sql) return;
    if (/^\s*(drop|truncate|delete|update|alter)\b/i.test(sql) && !(await confirmBox('确认执行', '这条语句会修改或删除数据，确定执行吗？', '执行', true))) return;
    const btn = document.getElementById('runSql');
    btn.disabled = true;
    const t0 = performance.now();
    const { data, error } = await S.sb.rpc('hub_admin_sql', { p_sql: sql });
    btn.disabled = false;
    const ms = Math.round(performance.now() - t0);
    if (error) { out.innerHTML = `<div class="sql-msg err rise">${esc(error.message)}</div>`; return; }
    if (data.error) {
      out.innerHTML = `<div class="sql-msg err rise">${esc(data.error)}</div>`;
      if (data.error === '你不是管理员') location.hash = '#/';
      return;
    }
    if (data.message) { out.innerHTML = `<div class="sql-msg ok rise">${esc(data.message)} <span class="muted">· ${ms} ms</span></div>`; return; }
    const rows = data.rows || [];
    if (!rows.length) { out.innerHTML = `<div class="sql-msg rise">查询成功，没有结果 <span class="muted">· ${ms} ms</span></div>`; return; }
    const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    out.innerHTML = `
      <div class="admin-card rise">
        <div class="card-title">${rows.length} 行 <span class="muted">· ${ms} ms</span></div>
        <div class="table-wrap"><table class="data">
          <thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
          <tbody>${rows.map((r) => `<tr>${cols.map((c) => `<td>${cellHtml(r[c])}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div>
      </div>`;
  };
  document.getElementById('runSql').onclick = run;
  ta.onkeydown = (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); run(); }
    if (e.key === 'Tab') {
      e.preventDefault();
      const s = ta.selectionStart;
      ta.value = ta.value.slice(0, s) + '  ' + ta.value.slice(ta.selectionEnd);
      ta.selectionStart = ta.selectionEnd = s + 2;
    }
  };
}


const BAN_TIMES = [[1, '1 小时'], [24, '1 天'], [168, '7 天'], [720, '30 天'], [0, '永久']];

function banDialog(u) {
  return modal(`
    <h3 class="serif">封禁「${esc(u.name || '玩家')}」</h3>
    <p class="muted">被封禁的人会立刻被移出房间，期间无法进入网站。</p>
    <input id="banReason" maxlength="100" placeholder="封禁原因（可选，对方能看到）" autocomplete="off">
    <div class="ban-times">${BAN_TIMES.map(([h, t], i) => `<button type="button" class="${i === 1 ? 'on' : ''}" data-h="${h}">${t}</button>`).join('')}</div>
    <label class="check"><input type="checkbox" id="banIp"><span>同时封禁 IP${u.ip ? `（${esc(u.ip)}）` : ''}：防止换浏览器继续进。注意同一个 Wi-Fi 下的其他人也会被封</span></label>
    <label class="check"><input type="checkbox" id="banAnn" checked><span>同时发布全站公告（所有人进网站都能看到，可以改）：</span></label>
    <input id="banAnnText" maxlength="200" autocomplete="off">
    <div class="modal-row">
      <button class="btn ghost" data-x="no">取消</button>
      <button class="btn danger" data-x="ok">确认封禁</button>
    </div>`, (w, done) => {
    let hours = 24;
    let edited = false;
    const reason = w.querySelector('#banReason');
    const annBox = w.querySelector('#banAnn');
    const annText = w.querySelector('#banAnnText');
    const timeLabel = () => (BAN_TIMES.find(([h]) => h === hours) || [0, '永久'])[1];
    const autoText = () => {
      const who = u.name || '玩家';
      const why = reason.value.trim();
      const how = hours ? `被封禁 ${timeLabel()}` : '被永久封禁';
      return why ? `${who} 因为 ${why} ${how}` : `${who} ${how}`;
    };
    const refresh = () => { if (!edited) annText.value = autoText(); annText.disabled = !annBox.checked; };
    annText.oninput = () => { edited = true; };
    annBox.onchange = refresh;
    reason.oninput = refresh;
    refresh();
    w.querySelectorAll('[data-h]').forEach((b) => {
      b.onclick = () => {
        hours = +b.dataset.h;
        w.querySelectorAll('[data-h]').forEach((x) => x.classList.toggle('on', x === b));
        refresh();
      };
    });
    w.querySelector('[data-x=no]').onclick = () => done(false);
    w.querySelector('[data-x=ok]').onclick = async () => {
      const r = await adminRpc('hub_admin_ban', {
        p_user: u.user_id, p_reason: w.querySelector('#banReason').value, p_hours: hours, p_ip: w.querySelector('#banIp').checked,
      });
      if (r) {
        if (annBox.checked && annText.value.trim()) {
          await adminRpc('hub_admin_set_announcement', { p_text: annText.value.trim() });
          localStorage.removeItem('ddz_ann_closed');
          loadAnnouncement();
        }
        toast(`已封禁「${u.name || '玩家'}」`);
        done(true);
      }
    };
    setTimeout(() => w.querySelector('#banReason').focus(), 50);
  });
}

function banUntil(t) {
  if (!t) return '永久';
  const d = new Date(t);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} 解封`;
}

async function adminBans(main, q = '') {
  main.innerHTML = '<div class="center-block"><div class="spinner"></div></div>';
  const [b, u] = await Promise.all([adminRpc('hub_admin_bans'), adminRpc('hub_admin_users', { p_q: q || null })]);
  if (!b || !u || S.adminTab !== 'bans') return;
  main.innerHTML = `
    <div class="admin-head">
      <h1 class="serif">封禁管理</h1>
      <button class="icon-btn" id="banReload" title="刷新">${ICON.refresh}</button>
    </div>
    <div class="admin-card rise">
      <div class="card-title">封禁中 <span class="muted">${b.bans.length}</span></div>
      ${b.bans.length ? `<div class="ban-list">${b.bans.map((x) => `
        <div class="ban-row">
          <span class="avatar xs">${initial(x.name)}</span>
          <div class="ban-info">
            <div><b>${esc(x.name || '玩家')}</b>${x.ip ? ` <span class="chip">IP ${esc(x.ip)}</span>` : ''}</div>
            <div class="muted small">${x.reason ? `原因：${esc(x.reason)} · ` : ''}${banUntil(x.until)} · ${ago(x.created_at)}封禁</div>
          </div>
          <button class="btn sm" data-unban="${x.id}">解封</button>
        </div>`).join('')}</div>` : '<div class="empty small"><p>没有人被封禁</p></div>'}
    </div>
    <div class="admin-card rise" style="--i:1">
      <div class="card-title">所有玩家 <span class="muted">${u.users.length}</span></div>
      <form class="user-search" id="userSearch"><input id="userQ" placeholder="按名字、UID 或 IP 搜索" value="${esc(q)}" autocomplete="off"><button class="btn" type="submit">搜索</button></form>
      ${u.users.length ? `<div class="table-wrap"><table class="data users">
        <thead><tr><th>玩家</th><th>UID</th><th>IP</th><th>欢乐豆</th><th>所在房间</th><th>最近活跃</th><th></th></tr></thead>
        <tbody>${u.users.map((x) => `
          <tr class="${x.banned ? 'is-banned' : ''}">
            <td><span class="avatar xs">${initial(x.name)}</span> ${esc(x.name)}${x.is_admin ? ' <span class="chip accent">管理员</span>' : ''}${x.user_id === S.uid ? ' <span class="chip">我</span>' : ''}${x.banned ? ' <span class="chip warn">封禁中</span>' : ''}</td>
            <td><code title="${esc(x.user_id)}">${esc(x.user_id.slice(0, 8))}</code></td>
            <td>${x.ip ? esc(x.ip) : '<span class="null">未知</span>'}</td>
            <td>${fmt(x.beans)}</td>
            <td>${x.room ? esc(x.room) : '<span class="null">-</span>'}</td>
            <td>${x.last_seen ? ago(x.last_seen) : '-'}</td>
            <td class="act">${x.is_admin ? '' : x.banned
              ? `<button class="btn sm" data-unuser="${x.user_id}">解封</button>`
              : `<button class="btn sm danger" data-ban="${x.user_id}" data-name="${esc(x.name)}" data-ip="${esc(x.ip || '')}">封禁</button>`}</td>
          </tr>`).join('')}</tbody>
      </table></div>` : '<div class="empty small"><p>没有找到玩家</p></div>'}
    </div>`;
  document.getElementById('banReload').onclick = () => adminBans(main, q);
  document.getElementById('userSearch').onsubmit = (e) => { e.preventDefault(); adminBans(main, document.getElementById('userQ').value.trim()); };
  main.querySelectorAll('[data-ban]').forEach((btn) => {
    btn.onclick = async () => {
      if (await banDialog({ user_id: btn.dataset.ban, name: btn.dataset.name, ip: btn.dataset.ip })) adminBans(main, q);
    };
  });
  main.querySelectorAll('[data-unban]').forEach((btn) => {
    btn.onclick = async () => { if (await adminRpc('hub_admin_unban', { p_ban: +btn.dataset.unban })) { toast('已解封'); adminBans(main, q); } };
  });
  main.querySelectorAll('[data-unuser]').forEach((btn) => {
    btn.onclick = async () => { if (await adminRpc('hub_admin_unban', { p_user: btn.dataset.unuser })) { toast('已解封'); adminBans(main, q); } };
  });
}

function randomKey(len = 48) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const a = crypto.getRandomValues(new Uint32Array(len));
  return Array.from(a, (x) => chars[x % chars.length]).join('');
}

async function adminSettings(main) {
  main.innerHTML = `
    <div class="admin-head"><h1 class="serif">设置</h1></div>
    <form class="admin-card key-form rise" id="fLock">
      <div class="card-title">${ICON.lock}创建房间 <span class="chip" id="lockState">…</span></div>
      <p class="muted small">暂停后，普通玩家不能创建新房间（已有的房间照常玩，也能加入）。管理员自己不受影响。</p>
      <input id="lockMsg" maxlength="60" placeholder="提示语（可选），例如：维护中，晚上 8 点恢复" autocomplete="off">
      <div class="key-actions">
        <button type="button" class="btn" id="lockOff">恢复创建</button>
        <button class="btn primary" type="submit">暂停创建</button>
      </div>
    </form>
    <div class="admin-card key-form rise">
      <div class="card-title">账号</div>
      <label class="check"><input type="checkbox" id="lkNames"><span>禁止改名（管理员除外）</span></label>
      <p class="field-label">新账号</p>
      <label class="check"><input type="radio" name="signups" value="review"><span>输对密钥后，要管理员在「注册审核」里同意才能进</span></label>
      <label class="check"><input type="radio" name="signups" value="open"><span>输对密钥就能进</span></label>
      <label class="check"><input type="radio" name="signups" value="closed"><span>不开放：只有以前来过的人能进</span></label>
    </div>
    <form class="admin-card key-form rise" id="fAnn">
      <div class="card-title">${ICON.megaphone}全站公告</div>
      <p class="muted small">所有人一进网站就能在最上面看到，包括还没输密钥和被封禁的人。最多 200 个字。</p>
      <textarea id="annText" maxlength="200" placeholder="例如：张三 因为 挂机 被封禁 3 天"></textarea>
      <div class="key-actions">
        <button type="button" class="btn" id="annClear">清除公告</button>
        <button class="btn primary" type="submit">发布公告</button>
      </div>
    </form>
    <form class="admin-card key-form rise" id="fAccess">
      <div class="card-title">访问密钥</div>
      <p class="muted small">玩家进入网站前需要输入的密钥。服务器只保存它的哈希值。</p>
      <div class="key-row">
        <input id="kAccess" type="text" placeholder="新的访问密钥（至少 6 位）" autocomplete="off" spellcheck="false">
        <button type="button" class="btn" id="genKey">随机生成</button>
      </div>
      <label class="check"><input type="checkbox" id="kReset" checked><span>同时撤销所有已授权的设备（管理员除外）</span></label>
      <div class="key-actions"><button class="btn primary" type="submit">保存访问密钥</button></div>
    </form>
    <div class="admin-card rise" style="--i:1">
      <div class="card-title">管理员</div>
      <p class="muted small">管理员按 UID 认定。每个浏览器的 UID 不同，在大厅页面最底下可以看到并复制。</p>
      <div class="admin-list" id="adminList"><div class="center-block"><div class="spinner"></div></div></div>
      <form class="key-row" id="fAddAdmin">
        <input id="newAdmin" placeholder="要添加的管理员 UID" autocomplete="off" spellcheck="false">
        <button class="btn primary" type="submit">添加管理员</button>
      </form>
    </div>`;
  document.getElementById('genKey').onclick = () => { document.getElementById('kAccess').value = randomKey(); };
  const showLock = (d) => {
    const st = document.getElementById('lockState');
    if (!st) return;
    st.textContent = d?.locked ? '已暂停' : '正常';
    st.className = 'chip' + (d?.locked ? ' warn' : ' ok');
    if (d?.msg) document.getElementById('lockMsg').value = d.msg;
  };
  S.sb.rpc('hub_room_lock').then(({ data }) => {
    showLock(data);
    const n = document.getElementById('lkNames');
    if (n) n.checked = !!data?.names_locked;
    main.querySelectorAll('[name=signups]').forEach((r) => { r.checked = r.value === (data?.signups || (data?.signups_locked ? 'closed' : 'open')); });
  });
  const lkNames = document.getElementById('lkNames');
  lkNames.onchange = async () => {
    if (await adminRpc('hub_admin_set_account_locks', { p_names: lkNames.checked, p_signups: null })) toast(lkNames.checked ? '已禁止改名' : '已允许改名');
    else lkNames.checked = !lkNames.checked;
  };
  main.querySelectorAll('[name=signups]').forEach((r) => {
    r.onchange = async () => {
      if (await adminRpc('hub_admin_set_signups', { p_mode: r.value })) toast({ review: '新账号要你同意才能进', open: '新账号输对密钥就能进', closed: '已不开放新账号' }[r.value]);
      else renderAdminTab();
    };
  });
  document.getElementById('fLock').onsubmit = async (e) => {
    e.preventDefault();
    const msg = document.getElementById('lockMsg').value.trim();
    if (await adminRpc('hub_admin_set_room_lock', { p_on: true, p_msg: msg })) { toast('已暂停创建房间'); showLock({ locked: true, msg }); }
  };
  document.getElementById('lockOff').onclick = async () => {
    if (await adminRpc('hub_admin_set_room_lock', { p_on: false, p_msg: document.getElementById('lockMsg').value.trim() })) { toast('已恢复创建房间'); showLock({ locked: false }); }
  };
  S.sb.rpc('hub_get_announcement').then(({ data }) => {
    const ta = document.getElementById('annText');
    if (ta && data) ta.value = data.text;
  });
  const publishAnn = async (text) => {
    if (await adminRpc('hub_admin_set_announcement', { p_text: text })) {
      toast(text ? '公告已发布' : '公告已清除');
      localStorage.removeItem('ddz_ann_closed');
      loadAnnouncement();
    }
  };
  document.getElementById('fAnn').onsubmit = (e) => {
    e.preventDefault();
    const t = document.getElementById('annText').value.trim();
    if (!t) { toast('先写点内容，或者点「清除公告」', true); return; }
    publishAnn(t);
  };
  document.getElementById('annClear').onclick = async () => {
    if (!(await confirmBox('清除公告', '所有人顶部的公告条都会消失。', '清除', true))) return;
    document.getElementById('annText').value = '';
    publishAnn('');
  };
  document.getElementById('fAccess').onsubmit = async (e) => {
    e.preventDefault();
    const v = document.getElementById('kAccess').value.trim();
    if (v.length < 6) { toast('新密钥至少 6 位', true); return; }
    const reset = document.getElementById('kReset').checked;
    if (!(await confirmBox('修改访问密钥', reset ? '保存后除管理员外，所有设备都需要输入新密钥才能进入。请先把新密钥复制保存好。' : '保存后新玩家需要输入新密钥。', '保存'))) return;
    const r = await adminRpc('hub_admin_set_access_key', { p_new: v, p_reset: reset });
    if (r) toast('访问密钥已更新');
  };
  const loadAdmins = async () => {
    const d = await adminRpc('hub_admin_admins');
    const box = document.getElementById('adminList');
    if (!d || !box) return;
    box.innerHTML = d.admins.map((a) => `
      <div class="ban-row">
        <span class="avatar xs">${initial(a.name)}</span>
        <div class="ban-info">
          <div><b>${esc(a.name)}</b>${a.me ? ' <span class="chip">我</span>' : ''}</div>
          <div class="muted small"><code>${esc(a.user_id)}</code></div>
        </div>
        ${d.admins.length > 1 ? `<button class="btn sm danger" data-rm="${a.user_id}">移除</button>` : ''}
      </div>`).join('');
    box.querySelectorAll('[data-rm]').forEach((b) => {
      b.onclick = async () => {
        const self = b.dataset.rm === S.uid;
        if (!(await confirmBox('移除管理员', self ? '移除自己后，你将无法再进入管理员模式。' : '对方将无法再进入管理员模式。', '移除', true))) return;
        if (await adminRpc('hub_admin_remove_admin', { p_user: b.dataset.rm })) {
          toast('已移除');
          if (self) { S.isAdmin = false; location.hash = '#/'; } else loadAdmins();
        }
      };
    });
  };
  document.getElementById('fAddAdmin').onsubmit = async (e) => {
    e.preventDefault();
    const v = document.getElementById('newAdmin').value.trim();
    if (!/^[0-9a-f-]{36}$/i.test(v)) { toast('UID 格式不对，应该像 ac67859e-f3ae-…', true); return; }
    if (await adminRpc('hub_admin_add_admin', { p_user: v })) { toast('已添加管理员'); e.target.reset(); loadAdmins(); }
  };
  loadAdmins();
}

main().catch((e) => {
  console.error(e);
  fatal('出错了', esc(e.message));
});

// 给狼人杀模块用的公共工具
export {
  refreshMe, S, $app, esc, initial, enterCls, ICON, fmt, bean, beans, adminTag, nameHtml, countUp, toast, rpc, modal, confirmBox,
  userChip, themeBtn, openAccount, loadWallet, isBanErr, showBanned, cleanup, ago, askRate,
  cardHtml, miniCards, bySeat, me, loadRoom, FUN_ART, funStage, ava, skinAttr,
};
