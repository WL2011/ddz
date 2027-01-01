// 狼人杀：大厅、等待房间、对局、聊天。暗牌局，结束前不公开任何身份。
import {
  S, $app, esc, initial, ava, enterCls, ICON, fmt, bean, beans, adminTag, nameHtml, toast, rpc, confirmBox,
  userChip, openAccount, loadWallet, isBanErr, showBanned, ago, askRate,
} from './app.js';
import { createVoice } from './voice.js';
import { titleTag, checkAchievements } from './extras.js';
import { BUBBLES, bubHtml } from './bubbles.js';

const RATES = [10, 50, 100, 200, 500, 1000, 10000], MAX_RATE = 10000; // 狼人杀每局赌多少豆（斗地主的是每分，另算）

export const ROLES = {
  wolf: { name: '狼人', icon: '🐺', team: 'wolf', desc: '每晚和狼队友一起刀一个人。白天藏好身份，别被投出去。' },
  villager: { name: '村民', icon: '🧑‍🌾', team: 'good', desc: '没有技能，靠发言和投票找出狼人。' },
  seer: { name: '预言家', icon: '🔮', team: 'good', desc: '每晚查验一名玩家，知道他是好人还是狼人。' },
  witch: { name: '女巫', icon: '🧪', team: 'good', desc: '一瓶解药、一瓶毒药，每晚最多用一瓶；自己被刀也可以救。' },
  hunter: { name: '猎人', icon: '🏹', team: 'good', desc: '被狼刀死或被投票出局时，可以开枪带走一人（被毒死不能开枪）。' },
  guard: { name: '守卫', icon: '🛡️', team: 'good', desc: '每晚守护一人不被狼刀；不能连续两晚守同一个人。' },
};
const PRESETS = {
  6: { wolf: 2, villager: 2, seer: 1, witch: 1 },
  9: { wolf: 3, villager: 3, seer: 1, witch: 1, hunter: 1 },
  12: { wolf: 4, villager: 4, seer: 1, witch: 1, hunter: 1, guard: 1 },
};
const PHASE = {
  night: { icon: '🌙', name: '天黑请闭眼' }, witch: { icon: '🌙', name: '天黑请闭眼' },
  day: { icon: '☀️', name: '白天发言' }, vote: { icon: '🗳️', name: '投票放逐' }, hunter: { icon: '🏹', name: '猎人开枪' },
};
const MOON = `<svg class="moon-svg" viewBox="0 0 64 64" aria-hidden="true"><defs><radialGradient id="mg" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#FFF8E1"/><stop offset=".6" stop-color="#F3DFA2"/><stop offset="1" stop-color="#C9A961"/></radialGradient></defs><circle cx="32" cy="32" r="26" fill="url(#mg)"/><circle cx="24" cy="26" r="4" fill="#E3C981" opacity=".6"/><circle cx="38" cy="38" r="6" fill="#E3C981" opacity=".5"/><circle cx="40" cy="22" r="2.5" fill="#E3C981" opacity=".6"/></svg>`;

const L = { st: null, sel: null, chat: [], chatIds: new Set(), offset: 0, lastTick: 0, phaseKey: null, revealRound: null, watching: false, loadSeq: 0, prevTheme: null, chatOpen: false, unread: 0 };

const seatName = (seat) => {
  const p = L.st?.players.find((x) => x.seat === seat);
  return p ? `${seat + 1}号 ${esc(p.name)}` : `${seat + 1}号`;
};
const seatTag = (seat) => `<b class="seat-no">${seat + 1}号</b>`;
const ROLE_ORDER = ['wolf', 'villager', 'seer', 'witch', 'hunter', 'guard'];
const compChips = (cfg) => ROLE_ORDER.filter((r) => cfg[r] > 0).map((r) =>
  `<span class="role-chip ${r}">${ROLES[r].icon} ${ROLES[r].name}${cfg[r] > 1 ? ` ×${cfg[r]}` : ''}</span>`).join('');
const ROLE_MAX = { wolf: 6, villager: 8, seer: 1, witch: 1, hunter: 1, guard: 1 };

// 胜负规则（和数据库 _lls_sides / _lls_winner 一致）：村民和神职都至少 2 个才用屠边
const godCount = (cfg) => ['seer', 'witch', 'hunter', 'guard'].reduce((n, r) => n + (cfg[r] || 0), 0);
const isSides = (cfg) => (cfg.villager || 0) >= 2 && godCount(cfg) >= 2;
const winRule = (cfg) => `狼人全部出局，好人赢；${isSides(cfg) ? '村民全部出局，或者神职全部出局，狼人赢' : '活着的狼人不比好人少，狼人赢'}。`;
function winWhy(res, players) {
  if (res.winner === 'good') return '狼人全部出局';
  const all = {}, alive = {};
  for (const p of players) {
    const r = res.roles[p.seat];
    if (!r) continue;
    all[r] = (all[r] || 0) + 1;
    if (p.alive) alive[r] = (alive[r] || 0) + 1;
  }
  const v = alive.villager || 0, g = godCount(alive), w = alive.wolf || 0;
  if (!v && !g) return '好人全部出局';
  if (isSides(all) && !v) return '村民全部出局';
  if (isSides(all) && !g) return '神职全部出局';
  return w >= v + g ? `剩 ${w} 狼 ${v + g} 好人，狼人数量追平` : '';
}

// 进入狼人杀页面：换成自己的主题
function enterTheme() {
  const html = document.documentElement;
  if (html.dataset.game !== 'lls') {
    L.prevTheme = html.dataset.theme || null;
    html.dataset.theme = 'night';
    html.dataset.game = 'lls';
  }
  S.onCleanup = () => {
    clearInterval(L.timer); L.timer = null;
    L.voice?.destroy(); L.voice = null;
    if (L.watching && S.roomId) S.sb.rpc('lls_leave_room', { p_room: S.roomId });
    L.watching = false;
    if (L.prevTheme) document.documentElement.dataset.theme = L.prevTheme;
    else delete document.documentElement.dataset.theme;
    document.querySelector('.lls-fx')?.remove();
  };
}

const navHtml = (title, back, extra = '') => `
  <nav class="nav lls-nav">
    <a class="brand back-brand" href="${back}">${ICON.back}<span class="mark">🐺</span><span class="serif">${title}</span></a>
    <div class="nav-right">${extra}
      <span class="bean-chip">${bean(18)}<b class="js-beans">${fmt(S.wallet?.beans)}</b></span>
      ${userChip()}
    </div>
  </nav>`;

// =================== 大厅 ===================
export function showLobby() {
  S.view = 'lls-lobby';
  S.roomId = null;
  enterTheme();
  $app.innerHTML = `
  <div class="page lls-page lls-lobby night${enterCls('lls-lobby')}">
    <div class="lls-sky" aria-hidden="true"><div class="lls-moon">${MOON}</div><div class="stars"></div><div class="fog"></div></div>
    ${navHtml('狼人杀', '#/')}
    <main class="lobby-main">
      <section class="lls-hero">
        <h1 class="serif">狼人杀</h1>
        <p>暗牌局 · 游戏结束前不公开任何人的身份，出局了也不亮牌。系统自动当法官。</p>
      </section>
      <section class="quick">
        <div class="sec-head">
          <h2 class="serif">开一局</h2>
          <input id="llsName" class="room-name" maxlength="20" placeholder="房间名（可选）" autocomplete="off">
        </div>
        <div class="tiles lls-tiles">
          ${[6, 9, 12].map((n) => `
            <button class="mode-tile lls-tile" data-size="${n}">
              <div class="lt-num serif">${n}<small>人局</small></div>
              <div class="lt-roles">${compChips(PRESETS[n])}</div>
              <span class="tile-go">创建 ${ICON.arrow}</span>
            </button>`).join('')}
        </div>
      </section>
      <section class="rooms-sec">
        <div class="sec-head">
          <h2 class="serif">房间</h2>
          <button class="icon-btn" id="llsReload" title="刷新">${ICON.refresh}</button>
        </div>
        <div id="llsRooms" class="rooms">${'<div class="room-card skeleton"></div>'.repeat(3)}</div>
      </section>
    </main>
  </div>`;
  document.getElementById('rename').onclick = openAccount;
  document.getElementById('llsReload').onclick = loadRooms;
  document.querySelectorAll('.lls-tile').forEach((b) => { b.onclick = () => createRoom(+b.dataset.size, b); });
  loadWallet();
  loadRooms();
  S.channel = S.sb.channel('lls-lobby')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'lls_rooms' }, () => {
      clearTimeout(L.lobbyTimer);
      L.lobbyTimer = setTimeout(loadRooms, 300);
    })
    .subscribe();
  S.poll = setInterval(loadRooms, 15000);
}

async function createRoom(size, btn) {
  if (S.busy) return;
  S.busy = true;
  btn.classList.add('loading');
  try {
    const id = await rpc('lls_create_room', { p_name: S.name, p_room_name: document.getElementById('llsName').value, p_size: size });
    location.hash = `#/lls/room/${id}`;
  } catch {
    btn.classList.remove('loading');
  } finally {
    S.busy = false;
  }
}

async function loadRooms() {
  const { data, error } = await S.sb.from('lls_rooms')
    .select('id,name,size,status,bean_rate,host,updated_at,day,phase,lls_players(name,seat,user_id)')
    .order('created_at', { ascending: false });
  const box = document.getElementById('llsRooms');
  if (!box || S.view !== 'lls-lobby') return;
  if (error) { box.innerHTML = `<div class="empty"><p>加载失败：${esc(error.message)}</p></div>`; return; }
  const fresh = Date.now() - 6 * 3600 * 1000;
  const rooms = (data || []).filter((r) => new Date(r.updated_at).getTime() > fresh);
  if (!rooms.length) {
    box.innerHTML = '<div class="empty lls-empty"><div class="big">🌕</div><p>还没有房间，在上面开一局吧</p></div>';
    return;
  }
  box.innerHTML = rooms.map((r, i) => {
    const ps = r.lls_players || [];
    const mine = ps.some((p) => p.user_id === S.uid);
    const playing = r.status === 'playing';
    const st = playing ? `<span class="status live"><i></i>第 ${r.day} ${['day', 'vote'].includes(r.phase) ? '天' : '夜'}</span>`
      : r.status === 'finished' ? '<span class="status done"><i></i>已结束</span>' : '<span class="status open"><i></i>等待中</span>';
    const btn = mine ? `<button class="btn sm primary" data-go="${r.id}">回到房间</button>`
      : playing ? `<button class="btn sm" data-watch="${r.id}">${ICON.eye}观战</button>`
      : ps.length >= r.size ? `<button class="btn sm" data-watch="${r.id}">${ICON.eye}观战</button>`
      : `<button class="btn sm primary" data-join="${r.id}">加入</button>`;
    return `
      <div class="room-card rise${mine ? ' mine' : ''}" style="--i:${i}">
        <div class="rc-head"><div class="rc-name">${esc(r.name)}</div>${st}</div>
        <div class="rc-mode">${r.size} 人局 · 每局 ${fmt(r.bean_rate)} 豆</div>
        <div class="rc-foot">
          <div class="avatars">${ps.slice(0, 8).map((p) => `<span class="avatar xs" title="${esc(p.name)}">${initial(p.name)}</span>`).join('')}</div>
          <span class="rc-count">${ps.length}/${r.size}</span>
          ${btn}
        </div>
      </div>`;
  }).join('');
  box.querySelectorAll('[data-join],[data-go]').forEach((b) => { b.onclick = () => { location.hash = `#/lls/room/${b.dataset.join || b.dataset.go}`; }; });
  box.querySelectorAll('[data-watch]').forEach((b) => { b.onclick = () => { location.hash = `#/lls/watch/${b.dataset.watch}`; }; });
}

// =================== 房间 ===================
export async function enterRoom(id, watch = false) {
  S.view = 'lls-room';
  S.roomId = id;
  L.st = null; L.sel = null; L.chat = []; L.chatIds = new Set(); L.phaseKey = null; L.unread = 0;
  enterTheme();
  $app.innerHTML = '<div class="page lls-page night"><div class="center-block"><div class="spinner"></div></div></div>';
  try {
    if (watch) {
      const r = await rpc('lls_spectate', { p_room: id, p_name: S.name });
      if (r === 'player') { location.hash = `#/lls/room/${id}`; return; }
    } else {
      await rpc('lls_join_room', { p_room: id, p_name: S.name });
    }
  } catch {
    location.hash = '#/lls';
    return;
  }
  if (S.roomId !== id) return;
  if (!S.wallet) loadWallet(); // 在房间里刷新网页：没经过大厅，自己的打扮还没读
  L.watching = watch;
  L.voice?.destroy();
  L.voice = createVoice({ sb: S.sb, room: id, uid: S.uid, getAudience, onUpdate: voiceUi });
  S.channel = S.sb.channel('lls-room-' + id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'lls_rooms', filter: `id=eq.${id}` }, () => loadState())
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'lls_messages', filter: `room_id=eq.${id}` },
      (payload) => { if (payload?.new) addMsgs([payload.new], true); else loadChat(); })
    .subscribe((status) => { if (status === 'SUBSCRIBED') { loadState(); loadChat(); } });
  S.poll = setInterval(() => { loadState(); loadChat(); }, 6000);
  if (watch) S.ping = setInterval(() => S.sb.rpc('lls_spectate', { p_room: id, p_name: S.name }), 20000);
  L.timer = setInterval(tickClock, 500);
  await loadState();
  loadChat();
}

async function loadState() {
  const id = S.roomId;
  if (!id || S.view !== 'lls-room') return;
  const seq = ++L.loadSeq;
  const { data, error } = await S.sb.rpc('lls_get_state', { p_room: id });
  if (seq !== L.loadSeq || S.roomId !== id || S.view !== 'lls-room') return;
  if (error) { if (isBanErr(error.message)) showBanned(error.message); else toast(error.message, true); return; }
  if (!data) { toast('房间已解散'); location.hash = '#/lls'; return; }
  if (!L.watching && !data.me) { toast('你已离开该房间'); location.hash = '#/lls'; return; }
  L.offset = new Date(data.now).getTime() - Date.now();
  const prev = L.st;
  L.st = data;
  const key = `${data.room.round}:${data.room.day}:${data.room.phase}:${data.room.status}`;
  if (prev && key !== L.phaseKey && data.room.status === 'playing') L.sel = null;
  const phaseChanged = L.phaseKey && key !== L.phaseKey;
  L.phaseKey = key;
  render();
  if (phaseChanged) phaseFx(prev, data);
  if (data.room.status === 'playing' && data.me && L.revealRound !== data.room.round && data.room.day === 1 && data.room.phase === 'night') {
    L.revealRound = data.room.round;
    roleReveal(data.me.role);
  }
  if (data.room.status === 'finished' && prev && prev.room.status === 'playing') { loadWallet(); setTimeout(checkAchievements, 2500); }
}

const remaining = () => {
  const r = L.st?.room;
  if (!r?.phase_ends) return 0;
  return Math.max(0, (new Date(r.phase_ends).getTime() - (Date.now() + L.offset)) / 1000);
};
// 倒计时；时间到了由任何一个在线的人推进阶段
function tickClock() {
  if (!L.st || L.st.room.status !== 'playing') return;
  const left = remaining();
  const el = document.getElementById('clock');
  if (el) {
    el.textContent = Math.ceil(left);
    el.classList.toggle('urgent', left <= 5);
    const bar = document.getElementById('clockBar');
    if (bar && L.st.room.phase_ends) {
      const total = { night: 40, witch: 20, vote: 30, hunter: 20 }[L.st.room.phase] || Math.max(left, 60);
      bar.style.width = `${Math.min(100, (left / total) * 100)}%`;
    }
  }
  if (left <= 0 && Date.now() - L.lastTick > 2500) {
    L.lastTick = Date.now();
    S.sb.rpc('lls_tick', { p_room: S.roomId }).then(() => loadState());
  }
}

const me = () => L.st.players.find((p) => p.user_id === S.uid);
const isHost = () => L.st.room.host === S.uid;

// 换页面内容，但聊天框一直是同一个，不拆掉重建：
// 中文输入法拼到一半时输入框要是被换掉，拼音就断了
function paint(html) {
  const page = $app.querySelector(':scope > .page'), chat = page?.querySelector(':scope > #lchat');
  if (!chat) { $app.innerHTML = html; return; }
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  const next = t.content.firstElementChild;
  next.querySelector(':scope > #lchat').remove();
  if (page.className !== next.className) page.className = next.className;
  for (const c of [...page.childNodes]) if (c !== chat) c.remove();
  chat.before(...next.childNodes);
}

function render() {
  if (L.st.room.status === 'waiting') renderWaiting();
  else renderGame();
  renderChat();
  if (L.voice) L.voice.refresh(); else voiceUi(null);
}

// =================== 语音 ===================
// 能发聊天的时候就能开麦；声音只发给当前频道里该听的人
function getAudience() {
  if (!L.st) return { channel: null, targets: new Set() };
  const ch = myChannel().ch;
  const players = L.st.players;
  const specs = (L.st.spectators || []).map((x) => x.user_id);
  const set = (arr) => new Set(arr.filter((u) => u && u !== S.uid));
  if (ch === 'all') return { channel: ch, targets: set([...players.map((p) => p.user_id), ...specs]) };
  if (ch === 'wolf') return { channel: ch, targets: set(players.filter((p) => p.role === 'wolf' && p.alive).map((p) => p.user_id)) };
  if (ch === 'dead') return { channel: ch, targets: set([...players.filter((p) => !p.alive).map((p) => p.user_id), ...specs]) };
  return { channel: null, targets: new Set() };
}
const VOICE_TO = { all: '所有人都能听到', wolf: '只有狼队友能听到', dead: '只有出局的人和观战者能听到' };
function voiceUi(v) {
  const btn = document.getElementById('micBtn');
  if (btn && v) {
    btn.classList.toggle('on', v.micOn);
    btn.disabled = !v.canTalk;
    btn.title = v.canTalk ? (v.micOn ? `闭麦（现在${VOICE_TO[v.channel]}）` : `开麦（${VOICE_TO[v.channel]}）`) : '现在不能说话';
    btn.querySelector('span').textContent = v.micOn ? '闭麦' : '开麦';
    btn.classList.toggle('wolf', v.channel === 'wolf');
  }
  const un = document.getElementById('voiceUnlock');
  if (un) un.hidden = !v?.needGesture;
  const speaking = v?.speaking || new Set();
  document.querySelectorAll('[data-uid]').forEach((el) => el.classList.toggle('speaking', speaking.has(el.dataset.uid)));
  // 天黑了 / 出局了，麦克风被自动关掉时提示一下
  if (v && L.lastMic && !v.micOn && !L.userMicOff) toast('现在不能说话，麦克风已关闭');
  L.lastMic = !!v?.micOn;
  L.userMicOff = false;
}
async function toggleMic() {
  if (!L.voice) return;
  L.userMicOff = L.voice.status().micOn;
  try {
    await L.voice.toggle();
  } catch (e) {
    L.userMicOff = false;
    toast(e?.name === 'NotAllowedError' ? '没有麦克风权限，请在浏览器设置里允许这个网站使用麦克风' : `打不开麦克风：${e?.message || e}`, true);
  }
}

// ---------- 等待房间 ----------
function renderWaiting() {
  const { room, players } = st();
  const n = players.length;
  const seats = [];
  for (let s = 0; s < room.size; s++) {
    const p = players.find((x) => x.seat === s);
    if (!p) { seats.push(`<div class="lseat vacant"><div class="ls-no">${s + 1}</div><div class="avatar lg ghost"></div><div class="ls-name muted">等待加入</div></div>`); continue; }
    const host = p.user_id === room.host;
    seats.push(`
      <div class="lseat${p.user_id === S.uid ? ' mine' : ''}" data-uid="${p.user_id}">
        <div class="ls-no">${s + 1}</div>
        ${host ? `<span class="crown" title="房主">${ICON.crown}</span>` : ''}
        ${ava(p, 'lg')}
        <div class="ls-name">${nameHtml(p.name, p.is_admin, '', p.look?.n)}${p.is_admin ? adminTag(true) : ''}</div>
        ${titleTag(p.title)}
        <div class="ls-beans">${beans(p.beans)}</div>
        ${isHost() && p.user_id !== S.uid ? `<button class="seat-kick" data-kick="${p.user_id}" title="移出房间">×</button>` : ''}
      </div>`);
  }
  const rate = room.bean_rate;
  const rateCtl = isHost()
    ? `<div class="rate"><span class="rate-label">${bean(16)}每局</span><div class="rate-opts">
        ${RATES.map((v) => `<button class="${v === rate ? 'on' : ''}" data-rate="${v}">${fmt(v)}</button>`).join('')}
        <button class="${RATES.includes(rate) ? '' : 'on'}" data-rate="custom">${RATES.includes(rate) ? '自定义' : fmt(rate)}</button>
      </div><span class="rate-label">豆</span></div>`
    : `<div class="rate-view">${bean(16)}每局输赢 <b>${fmt(rate)}</b> 豆</div>`;
  const cfg = room.roles || {};
  const isPreset = (n) => JSON.stringify(ROLE_ORDER.map((r) => PRESETS[n][r] || 0)) === JSON.stringify(ROLE_ORDER.map((r) => cfg[r] || 0));
  const wolves = cfg.wolf || 0;
  const roleCtl = isHost()
    ? `<div class="role-editor">
        <div class="re-head"><span>角色配置</span><b>${room.size} 人 · ${wolves} 狼 ${room.size - wolves} 好人</b></div>
        <div class="re-presets">${[6, 9, 12].map((v) => `<button class="${isPreset(v) ? 'on' : ''}" data-size="${v}">${v} 人标准</button>`).join('')}</div>
        <div class="re-rows">${ROLE_ORDER.map((r) => `
          <div class="re-row ${r}">
            <span class="re-name">${ROLES[r].icon} ${ROLES[r].name}</span>
            <button class="re-btn" data-role="${r}" data-d="-1" ${(cfg[r] || 0) <= 0 ? 'disabled' : ''}>−</button>
            <b class="re-num">${cfg[r] || 0}</b>
            <button class="re-btn" data-role="${r}" data-d="1" ${(cfg[r] || 0) >= ROLE_MAX[r] ? 'disabled' : ''}>+</button>
          </div>`).join('')}
        </div>
        <p class="muted small">神职每种最多 1 个；狼要比好人少；总共 4-16 人。房里已经坐下的人数不能超过总人数。</p>
      </div>`
    : `<div class="lt-roles">${compChips(cfg)}</div>`;
  paint(`
  <div class="page lls-page night room${enterCls('lls-wait:' + room.id)}">
    <div class="lls-sky" aria-hidden="true"><div class="lls-moon">${MOON}</div><div class="stars"></div><div class="fog"></div></div>
    ${roomNav()}
    <main class="room-main lls-wait">
      ${room.message ? `<div class="notice">${esc(room.message)}</div>` : ''}
      <div class="room-head">
        <h1 class="serif">等待玩家</h1>
        <p class="muted">${n} / ${room.size} 人 · 暗牌局 · 人齐了房主开始</p>
      </div>
      <div class="lls-opts">
        ${roleCtl}
        <p class="muted small">${winRule(cfg)}</p>
        ${rateCtl}
        <p class="muted small">赢的阵营每人 +${fmt(rate)} 豆，输的每人 -${fmt(rate)} 豆。豆不够 ${fmt(rate)} 的人不能进局。</p>
      </div>
      <div class="lseats">${seats.join('')}</div>
      <div class="room-actions">
        ${L.watching
          ? (n < room.size ? '<button class="btn primary" id="joinWatch">加入游戏</button>' : '<div class="waiting-pill">观战中</div>')
          : isHost()
            ? `<button class="btn primary lg" id="start" ${n === room.size ? '' : 'disabled'}>开始游戏</button>${n === room.size ? '' : `<p class="muted small">还差 ${room.size - n} 人</p>`}`
            : '<div class="waiting-pill"><span class="pulse-dot"></span>等待房主开始</div>'}
      </div>
    </main>
    ${chatShell()}
  </div>`);
  bindRoomNav();
  $app.querySelectorAll('[data-kick]').forEach((b) => { b.onclick = () => roomAct('lls_kick', { p_user: b.dataset.kick }); });
  $app.querySelectorAll('[data-size]').forEach((b) => { b.onclick = () => roomAct('lls_set_options', { p_size: +b.dataset.size, p_rate: null, p_roles: null }); });
  $app.querySelectorAll('[data-role]').forEach((b) => {
    b.onclick = () => {
      const next = { ...(room.roles || {}) };
      next[b.dataset.role] = Math.max(0, (next[b.dataset.role] || 0) + +b.dataset.d);
      roomAct('lls_set_options', { p_size: null, p_rate: null, p_roles: next });
    };
  });
  $app.querySelectorAll('[data-rate]').forEach((b) => {
    b.onclick = async () => {
      let v = b.dataset.rate;
      if (v === 'custom') { v = await askRate(rate, MAX_RATE); if (!v) return; }
      roomAct('lls_set_options', { p_size: null, p_rate: +v, p_roles: null });
    };
  });
  const start = document.getElementById('start');
  if (start) start.onclick = () => roomAct('lls_start_game', {});
  const jw = document.getElementById('joinWatch');
  if (jw) jw.onclick = () => { L.watching = false; location.hash = `#/lls/room/${room.id}`; };
  bindChat();
}

const st = () => L.st;

function roomNav() {
  const r = L.st.room;
  const sp = L.st.spectators || [];
  return `
    <nav class="nav room-nav lls-nav">
      <button class="btn ghost sm" id="leave">${ICON.back}<span>离开</span></button>
      <div class="nav-title"><span class="serif">${esc(r.name)}</span><span class="chip">${r.size} 人局 · 暗牌</span></div>
      <div class="nav-right">
        ${sp.length ? `<span class="watch-chip" title="观战：${esc(sp.map((x) => x.name).join('、'))}">${ICON.eye}<b>${sp.length}</b></span>` : ''}
        <span class="bean-chip">${bean(18)}<b class="js-beans">${fmt(S.wallet?.beans)}</b></span>
        ${userChip()}
      </div>
    </nav>`;
}
function bindRoomNav() {
  document.getElementById('leave').onclick = leave;
  document.getElementById('rename').onclick = openAccount;
}
async function leave() {
  if (L.watching) { location.hash = '#/lls'; return; }
  if (L.st.room.status === 'playing' && me()) { toast('对局中不能离开，打完再走吧', true); return; }
  try { await rpc('lls_leave_room', { p_room: S.roomId }); } catch { return; }
  location.hash = '#/lls';
}
async function roomAct(fn, args) {
  if (S.busy) return null;
  S.busy = true;
  try { return await rpc(fn, { p_room: S.roomId, ...args }); } catch { return null; } finally { S.busy = false; loadState(); }
}

// ---------- 对局 ----------
function logText(e) {
  if (e.kind === 'night') return e.dead.length ? `第 ${e.day} 夜：${e.dead.map(seatName).join('、')} 死亡` : `第 ${e.day} 夜：平安夜，没有人死亡`;
  if (e.kind === 'vote') {
    const n = Object.values(e.votes || {}).filter((x) => x !== null).length;
    const why = !n ? '没有人投票' : e.blank > n ? `${e.blank} 人弃票、${n} 人投票，弃票更多，投票无效` : '平票';
    return e.out === null || e.out === undefined ? `第 ${e.day} 天投票：${why}，没有人出局` : `第 ${e.day} 天投票：${seatName(e.out)} 被放逐`;
  }
  if (e.kind === 'shot') return e.target === null || e.target === undefined ? `猎人 ${seatName(e.seat)} 没有开枪` : `猎人 ${seatName(e.seat)} 开枪带走了 ${seatName(e.target)}`;
  return '';
}
function voteDetail(e) {
  if (e.kind !== 'vote' || !e.votes) return '';
  const by = {};
  for (const [from, to] of Object.entries(e.votes)) { const k = to === null ? 'x' : to; (by[k] ||= []).push(+from + 1); }
  return `<div class="vote-detail">${Object.entries(by).sort((a, b) => b[1].length - a[1].length).map(([to, from]) =>
    `<span>${to === 'x' ? '弃票' : `${+to + 1}号`} ← ${from.join('、')}号</span>`).join('')}</div>`;
}

function actionUI() {
  const { room, info } = L.st;
  const m = L.st.me;
  const mine = L.st.mine;
  const sel = L.sel;
  const selTxt = sel === null || sel === undefined ? '' : `${sel + 1}号`;
  const need = (label, kind, cls = 'primary') => `<button class="btn ${cls}" data-act="${kind}" ${sel === null || sel === undefined ? 'disabled' : ''}>${label}${selTxt ? ` ${selTxt}` : ''}</button>`;
  const btn = (label, kind, cls = '') => `<button class="btn ${cls}" data-act="${kind}">${label}</button>`;
  if (L.watching || !m) return { hint: '观战中', buttons: '' };
  if (room.phase === 'hunter') {
    if (m.seat === info.hunter) return { hint: '你是猎人，出局了。选一个人带走，或者不开枪。', buttons: need('开枪带走', 'shoot', 'danger') + btn('不开枪', 'skip'), pick: true };
    return { hint: `等待 ${seatName(info.hunter)} 决定要不要开枪……` };
  }
  if (!m.alive) return { hint: '你已经出局了，可以在死者频道和其他出局的人、观战者聊天。' };
  const r = m.role;
  if (room.phase === 'night') {
    if (r === 'wolf') return { hint: mine ? `你选了刀 ${mine.target + 1}号，可以改。刀口取狼队票数最多的人。` : '选一个人，今晚刀他。', buttons: need('刀', 'kill', 'danger'), pick: true };
    if (r === 'seer') {
      if (mine) return { hint: `今晚查验了 ${mine.target + 1}号：${mine.result?.wolf ? '🐺 狼人' : '😇 好人'}` };
      return { hint: '选一个人查验身份。', buttons: need('查验', 'check'), pick: true };
    }
    if (r === 'guard') return { hint: mine ? `今晚守护 ${mine.target + 1}号，可以改。` : `选一个人守护${info.guard_last !== null && info.guard_last !== undefined ? `（不能再守 ${info.guard_last + 1}号）` : ''}。`, buttons: need('守护', 'guard'), pick: true };
    return { hint: '天黑请闭眼……等待天亮。' };
  }
  if (room.phase === 'witch') {
    if (r !== 'witch') return { hint: '天黑请闭眼……等待天亮。' };
    if (mine) return { hint: mine.kind === 'save' ? `你救了 ${mine.target + 1}号` : mine.kind === 'poison' ? `你毒了 ${mine.target + 1}号` : '今晚你没有用药' };
    const victim = info.victim;
    const parts = [];
    if (info.antidote) parts.push(victim === null || victim === undefined ? '今晚没有人被刀（或者你不知道）。' : victim === m.seat ? '今晚你被刀了，可以用解药救自己。' : `今晚 ${seatName(victim)} 被刀了。`);
    else parts.push('解药已经用掉了，看不到刀口。');
    return {
      hint: parts.join('') + `${info.poison ? '可以选一个人毒他。' : '毒药已经用掉了。'}`,
      buttons: (info.antidote && victim !== null && victim !== undefined ? btn(victim === m.seat ? '救自己' : `救 ${victim + 1}号`, 'save', 'primary') : '')
        + (info.poison ? need('毒', 'poison', 'danger') : '') + btn('不用药', 'skip'),
      pick: info.poison,
    };
  }
  if (room.phase === 'day') {
    return mine ? { hint: '你已经发言完毕，等其他人……所有人都点了就提前投票。' }
      : { hint: '轮流在聊天里发言，说完点「发言完毕」。时间到或者所有人都点了就开始投票。', buttons: btn('发言完毕', 'ready', 'primary') };
  }
  if (room.phase === 'vote') {
    if (mine) return { hint: mine.kind === 'abstain' ? '你弃票了，可以改。' : `你投给了 ${mine.target + 1}号，可以改。`, buttons: need('改投', 'vote') + btn('弃票', 'abstain'), pick: true };
    return { hint: '选一个人投票放逐。票数最多的出局；平票，或者弃票的人更多（没投也算弃票），没人出局。', buttons: need('投给', 'vote', 'primary') + btn('弃票', 'abstain'), pick: true };
  }
  return { hint: '' };
}

function renderGame() {
  const { room, players, info } = L.st;
  const m = L.st.me;
  const fin = room.status === 'finished';
  const night = ['night', 'witch'].includes(room.phase);
  const ph = PHASE[room.phase] || { icon: '🏁', name: '游戏结束' };
  const ui = fin ? { hint: '' } : actionUI();
  const picks = info?.wolf_picks || {};
  const pickCount = {};
  for (const t of Object.values(picks)) pickCount[t] = (pickCount[t] || 0) + 1;
  const checks = Object.fromEntries((info?.checks || []).map((c) => [c.seat, c.wolf]));
  const res = room.result;
  const seats = players.map((p) => {
    const role = fin ? res.roles[p.seat] : p.role;
    const selectable = ui.pick && p.alive;
    const delta = fin ? res.beans[p.seat] : null;
    return `
      <button class="lcard${p.alive ? '' : ' dead'}${p.user_id === S.uid ? ' mine' : ''}${L.sel === p.seat ? ' sel' : ''}${selectable ? ' pickable' : ''}${role ? ` r-${role}` : ''}" data-seat="${p.seat}" data-uid="${p.user_id}" ${selectable ? '' : 'tabindex="-1"'}>
        <span class="lc-no">${p.seat + 1}</span>
        ${p.acted ? '<span class="lc-acted" title="已操作">✓</span>' : ''}
        ${pickCount[p.seat] ? `<span class="lc-picks" title="狼队友选了他">🐺×${pickCount[p.seat]}</span>` : ''}
        ${checks[p.seat] !== undefined ? `<span class="lc-check ${checks[p.seat] ? 'bad' : 'good'}">${checks[p.seat] ? '查杀' : '金水'}</span>` : ''}
        ${ava(p, 'lg')}
        ${nameHtml(p.name, p.is_admin && !!p.look?.n, 'lc-name', p.look?.n)}
        ${titleTag(p.title)}
        ${role ? `<span class="lc-role ${role}">${ROLES[role].icon} ${ROLES[role].name}</span>` : '<span class="lc-role hidden">？</span>'}
        ${p.alive ? '' : '<span class="lc-dead">出局</span>'}
        ${delta !== null && delta !== undefined ? `<span class="lc-delta ${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '+' : ''}${fmt(delta)}</span>` : ''}
      </button>`;
  }).join('');
  const roleCard = m?.role ? `
    <div class="role-card ${m.role}">
      <div class="rc-icon">${ROLES[m.role].icon}</div>
      <div><div class="rc-title">你是 <b>${ROLES[m.role].name}</b>${m.alive ? '' : '（已出局）'}</div><div class="rc-desc">${ROLES[m.role].desc}</div>
      ${m.role === 'wolf' && info?.wolves ? `<div class="rc-extra">狼队友：${info.wolves.filter((x) => x !== m.seat).map((x) => `${x + 1}号`).join('、') || '只有你'}</div>` : ''}
      ${m.role === 'witch' && info ? `<div class="rc-extra">解药：${info.antidote ? '有' : '已用'} · 毒药：${info.poison ? '有' : '已用'}</div>` : ''}
      ${m.role === 'seer' && info?.checks?.length ? `<div class="rc-extra">查验：${info.checks.map((c) => `${c.seat + 1}号${c.wolf ? '🐺' : '😇'}`).join(' ')}</div>` : ''}
      </div>
    </div>` : L.watching ? `<div class="role-card watch"><div class="rc-icon">👁</div><div><div class="rc-title">观战中</div><div class="rc-desc">${L.st.see_all ? '管理员观战：能看到所有身份' : '暗牌局，观战也看不到身份'}</div></div></div>` : '';
  const log = room.log || [];
  const last = log[log.length - 1];
  // 只在有新消息 / 刚结束时播放动画，平时刷新不闪
  const freshNews = L.newsLen !== `${room.round}:${log.length}`;
  L.newsLen = `${room.round}:${log.length}`;
  const freshResult = fin && L.resultRound !== room.round;
  if (fin) L.resultRound = room.round;
  const resultBox = fin ? `
    <div class="lls-result ${res.winner}${freshResult ? ' fresh' : ''}">
      <div class="lr-title serif">${res.winner === 'wolf' ? '🐺 狼人阵营胜利' : '🌞 好人阵营胜利'}</div>
      ${winWhy(res, players) ? `<div class="lr-why">${winWhy(res, players)}</div>` : ''}
      ${m ? `<div class="lr-me">${(res.beans[m.seat] ?? 0) >= 0 ? '你赢了' : '你输了'} · ${beans(Math.abs(res.beans[m.seat] ?? 0))}</div>` : ''}
      <div class="lr-actions">
        ${isHost() && !L.watching ? '<button class="btn primary" id="again">再来一局</button>' : '<div class="waiting-pill"><span class="pulse-dot"></span>等待房主开始下一局</div>'}
      </div>
    </div>` : '';
  paint(`
  <div class="page lls-page lls-game ${fin ? 'over' : night ? 'night' : 'day'} room${enterCls('lls-game:' + room.id + ':' + room.round)}">
    <div class="lls-sky" aria-hidden="true"><div class="lls-moon">${MOON}</div><div class="lls-sun"></div><div class="stars"></div><div class="fog"></div></div>
    ${roomNav()}
    <main class="lls-main">
      <div class="phase-bar">
        <div class="pb-left"><span class="pb-icon">${ph.icon}</span><div><div class="pb-name serif">${fin ? '游戏结束' : ph.name}</div><div class="pb-day">${fin ? `共 ${room.day} 天` : `第 ${room.day} ${night ? '夜' : '天'}`} · 存活 ${players.filter((p) => p.alive).length}/${players.length}</div></div></div>
        ${fin ? '' : `<div class="pb-clock"><span id="clock">${Math.ceil(remaining())}</span><small>秒</small></div>`}
        <div class="pb-bar"><i id="clockBar"></i></div>
      </div>
      ${last && !fin ? `<div class="lls-news${freshNews ? ' fresh' : ''}">📣 ${logText(last)}${voteDetail(last)}</div>` : ''}
      ${resultBox}
      <div class="lcards n${players.length}">${seats}</div>
      ${fin ? '' : `<div class="lls-action">
        <div class="la-hint">${ui.hint}</div>
        ${ui.buttons ? `<div class="la-btns">${ui.buttons}</div>` : ''}
      </div>`}
      <div class="lls-side">
        ${roleCard}
        ${log.length ? `<div class="lls-log"><div class="ll-title">记录</div>${log.slice().reverse().map((e) => `<div class="ll-row">${logText(e)}${voteDetail(e)}</div>`).join('')}</div>` : ''}
      </div>
    </main>
    ${chatShell()}
  </div>`);
  bindRoomNav();
  if (ui.pick) {
    $app.querySelectorAll('.lcard.pickable').forEach((b) => {
      b.onclick = () => { L.sel = L.sel === +b.dataset.seat ? null : +b.dataset.seat; render(); };
    });
  }
  $app.querySelectorAll('[data-act]').forEach((b) => {
    b.onclick = async () => {
      const kind = b.dataset.act;
      const target = ['kill', 'check', 'guard', 'poison', 'vote', 'shoot'].includes(kind) ? L.sel : null;
      if (kind === 'poison' && !(await confirmBox('确定用毒药？', `毒死 ${target + 1}号。毒药只有一瓶。`, '毒他', true))) return;
      const r = await roomAct('lls_act', { p_kind: kind, p_target: target });
      if (r && kind === 'check') toast(`${target + 1}号 是 ${r.wolf ? '🐺 狼人' : '😇 好人'}`);
    };
  });
  const again = document.getElementById('again');
  if (again) again.onclick = () => roomAct('lls_start_game', {});
  tickClock();
  bindChat();
}

// ---------- 特效：发身份、天黑天亮 ----------
function roleReveal(role) {
  if (!role) return;
  document.querySelector('.lls-fx')?.remove();
  const R = ROLES[role];
  const el = document.createElement('div');
  el.className = `lls-fx reveal ${R.team}`;
  el.innerHTML = `
    <div class="rv-card"><div class="rv-inner">
      <div class="rv-back">🌙</div>
      <div class="rv-front ${role}"><div class="rv-icon">${R.icon}</div><div class="rv-name serif">${R.name}</div><div class="rv-desc">${R.desc}</div></div>
    </div></div>
    <div class="rv-tip">你的身份 · 别让别人看到</div>`;
  el.onclick = () => el.remove();
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}
function phaseFx(prev, cur) {
  const r = cur.room;
  let text = '', cls = '';
  if (r.status === 'finished') { text = r.result.winner === 'wolf' ? '狼人阵营胜利' : '好人阵营胜利'; cls = 'end ' + r.result.winner; }
  else if (r.phase === 'night' && prev?.room.phase !== 'night') { text = '天黑请闭眼'; cls = 'dusk'; }
  else if (r.phase === 'day' && prev?.room.phase !== 'day') { text = '天亮了'; cls = 'dawn'; }
  else if (r.phase === 'vote') { text = '开始投票'; cls = 'vote'; }
  else if (r.phase === 'hunter') { text = '猎人开枪'; cls = 'vote'; }
  if (!text) return;
  if (document.querySelector('.lls-fx.reveal')) return;
  document.querySelector('.lls-fx')?.remove();
  const el = document.createElement('div');
  el.className = `lls-fx banner ${cls}`;
  el.innerHTML = `<div class="bn-text serif">${text}</div>`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1900);
}

// =================== 聊天 ===================
function chatShell() {
  return `
    <aside class="lchat${L.chatOpen ? ' open' : ''}" id="lchat">
      <div class="lchat-bar">
        <button class="lvoice-unlock" id="voiceUnlock" hidden>🔈 点一下开启声音</button>
        <button class="lmic" id="micBtn" disabled title="现在不能说话"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v4"/></svg><span>开麦</span></button>
        <button class="lchat-toggle" id="lchatToggle">${ICON.chat}<span>聊天</span><i class="chat-badge${L.unread ? ' on' : ''}">${L.unread || ''}</i></button>
      </div>
      <div class="lchat-body">
        <div class="lchat-list" id="lchatList"></div>
        <form class="lchat-form" id="lchatForm"><input id="lchatInput" maxlength="100" autocomplete="off"><button class="btn primary sm">发送</button></form>
      </div>
    </aside>`;
}
function myChannel() {
  const { room } = L.st;
  const m = L.st.me;
  if (room.status !== 'playing') return { ch: 'all', label: '所有人' };
  if (!m || !m.alive) return { ch: 'dead', label: '死者频道（只有出局的人和观战者能看到）' };
  if (['night', 'witch'].includes(room.phase)) return m.role === 'wolf' ? { ch: 'wolf', label: '狼队频道（只有狼人能看到）' } : { ch: null, label: '天黑请闭眼，夜里不能说话' };
  return { ch: 'all', label: '所有人' };
}
const CH = { all: '', wolf: '<span class="ch-tag wolf">狼队</span>', dead: '<span class="ch-tag dead">死者</span>' };
function renderChat() {
  const list = document.getElementById('lchatList');
  if (!list) return;
  list.innerHTML = L.chat.length ? L.chat.map((m) => `
    <div class="lmsg${m.user_id === S.uid ? ' me' : ''} ch-${m.channel}${BUBBLES[m.bub] ? ' themed' : ''}">
      <div class="lm-head">${CH[m.channel] || ''}<b>${esc(m.name)}</b><time>${ago(m.created_at)}</time></div>
      ${bubHtml(m.bub, m.text) || `<div class="lm-text">${esc(m.text)}</div>`}
    </div>`).join('') : '<div class="muted small lchat-empty">还没有人说话</div>';
  list.scrollTop = list.scrollHeight;
  const input = document.getElementById('lchatInput');
  if (input && L.st) {
    const c = myChannel();
    input.placeholder = c.ch ? `发到：${c.label}` : c.label;
    input.disabled = !c.ch;
  }
}
function bindChat() {
  const mic = document.getElementById('micBtn');
  if (mic) mic.onclick = toggleMic;
  const un = document.getElementById('voiceUnlock');
  if (un) un.onclick = () => L.voice?.unlock();
  const t = document.getElementById('lchatToggle');
  if (t) t.onclick = () => {
    L.chatOpen = !L.chatOpen; L.unread = 0;
    const box = document.getElementById('lchat');
    box.classList.toggle('open', L.chatOpen);
    box.classList.toggle('opening', L.chatOpen);
    t.querySelector('.chat-badge').classList.remove('on');
    if (L.chatOpen) { const l = document.getElementById('lchatList'); if (l) l.scrollTop = l.scrollHeight; }
  };
  const f = document.getElementById('lchatForm');
  if (f) f.onsubmit = async (e) => {
    e.preventDefault();
    const input = document.getElementById('lchatInput');
    const text = input.value.trim();
    if (!text) return;
    input.value = ''; // 先清空：等发送完再清，会把这期间新打的字也清掉
    try {
      const m = await rpc('lls_send_message', { p_room: S.roomId, p_text: text });
      addMsgs([m], false);
    } catch { if (!input.value) input.value = text; /* rpc 已经提示 */ }
  };
}
async function loadChat() {
  const id = S.roomId;
  const { data } = await S.sb.from('lls_messages').select('*').eq('room_id', id).order('id', { ascending: false }).limit(80);
  if (S.roomId !== id || !data) return;
  addMsgs(data.reverse(), false);
}
function addMsgs(msgs, live) {
  let added = 0;
  for (const m of msgs) {
    if (!m || L.chatIds.has(m.id)) continue;
    L.chatIds.add(m.id);
    L.chat.push(m);
    added++;
    if (live && m.user_id !== S.uid && !L.chatOpen) L.unread++;
  }
  if (!added) return;
  L.chat.sort((a, b) => a.id - b.id);
  if (L.chat.length > 120) L.chat = L.chat.slice(-120);
  renderChat();
  const badge = document.querySelector('#lchatToggle .chat-badge');
  if (badge) { badge.textContent = L.unread || ''; badge.classList.toggle('on', L.unread > 0); }
}
