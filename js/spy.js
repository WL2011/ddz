// 谁是卧底：大厅、等待房间、对局、聊天。谁都不会被告知自己是平民还是卧底，只看得到自己的词。
import {
  S, $app, esc, initial, ava, enterCls, ICON, fmt, bean, beans, adminTag, nameHtml, toast, rpc, confirmBox,
  userChip, themeBtn, openAccount, loadWallet, isBanErr, showBanned, ago, askRate,
} from './app.js';
import { createVoice } from './voice.js';
import { titleTag, checkAchievements } from './extras.js';
import { BUBBLES, bubHtml } from './bubbles.js';
import { paint } from './paint.js';

const RATES = [100, 500, 1000, 10000], MAX_RATE = 10000, MAX_SEATS = 10;
const ROLE = { civ: '平民', spy: '卧底', blank: '白板' };
const PHASE = { deal: '看自己的词', speak: '轮流描述', vote: '讨论和投票', reveal: '公布结果' };
const MIC = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/></svg>';
export const SPY_ART = '<div class="wd-art" aria-hidden="true"><i>苹果</i><i>苹果</i><i class="odd">梨子</i></div>';

const L = {};
const reset = () => Object.assign(L, {
  st: null, sel: null, chat: [], chatIds: new Set(), offset: 0, lastTick: 0, phaseKey: null, loadSeq: 0,
  spoke: false, hide: false, stamp: null, turn: null, voice: null, lastMic: false, userMicOff: false,
});
reset();

const auto = (n) => (n <= 6 ? 1 : n <= 9 ? 2 : 3); // 和数据库 _spy_auto 一致
const me = () => L.st.players.find((p) => p.user_id === S.uid);
const isHost = () => L.st.room.host === S.uid;
const nameOf = (seat) => {
  const p = (L.st.room.result?.players || L.st.players).find((x) => x.seat === seat);
  return `${seat + 1}号${p ? ' ' + esc(p.name) : ''}`;
};
const myTurn = () => { const { room, me: m } = L.st; return room.status === 'playing' && room.phase === 'speak' && !!m?.alive && room.speaker === m.seat; };

// =================== 大厅 ===================
export function showLobby() {
  S.view = 'spy-lobby';
  S.roomId = null;
  $app.innerHTML = `
  <div class="page wd-page${enterCls('spy-lobby')}">
    <nav class="nav">
      <a class="brand back-brand" href="#/">${ICON.back}<span class="mark">?</span><span class="serif">谁是卧底</span></a>
      <div class="nav-right">
        ${themeBtn()}
        <span class="bean-chip">${bean(18)}<b class="js-beans">${fmt(S.wallet?.beans)}</b></span>
        ${userChip()}
      </div>
    </nav>
    <main class="lobby-main">
      <section class="wd-hero">
        <div>
          <h1 class="serif">谁是卧底</h1>
          <p>每人拿到一个词，有人的词不太一样。轮流描述，再投票把他找出来。</p>
        </div>
        ${SPY_ART}
      </section>
      <section class="wd-open">
        <input id="wdName" class="wd-name" maxlength="20" placeholder="房间名（可选）" autocomplete="off">
        <button class="btn primary" id="wdCreate">创建房间</button>
        <span class="muted small">3 到 10 人，人数不用提前选</span>
      </section>
      <section class="rooms-sec">
        <div class="sec-head">
          <h2 class="serif">房间</h2>
          <button class="icon-btn" id="wdReload" title="刷新">${ICON.refresh}</button>
        </div>
        <div id="wdRooms" class="rooms">${'<div class="room-card skeleton"></div>'.repeat(3)}</div>
      </section>
    </main>
  </div>`;
  document.getElementById('rename').onclick = openAccount;
  document.getElementById('wdReload').onclick = loadRooms;
  const create = document.getElementById('wdCreate');
  create.onclick = async () => {
    if (S.busy) return;
    S.busy = true; create.disabled = true;
    try {
      const id = await rpc('spy_create_room', { p_name: S.name, p_room_name: document.getElementById('wdName').value });
      location.hash = `#/spy/room/${id}`;
    } catch { create.disabled = false; } finally { S.busy = false; }
  };
  document.getElementById('wdName').onkeydown = (e) => { if (e.key === 'Enter') create.click(); };
  loadWallet();
  loadRooms();
  let timer;
  S.channel = S.sb.channel('spy-lobby')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'spy_rooms' }, () => { clearTimeout(timer); timer = setTimeout(loadRooms, 300); })
    .subscribe();
  S.poll = setInterval(loadRooms, 15000);
}

async function loadRooms() {
  const { data, error } = await S.sb.from('spy_rooms')
    .select('id,name,status,bean_rate,updated_at,day,spy_players(name,seat,user_id)')
    .order('created_at', { ascending: false });
  const box = document.getElementById('wdRooms');
  if (!box || S.view !== 'spy-lobby') return;
  if (error) { box.innerHTML = `<div class="empty"><p>加载失败：${esc(error.message)}</p></div>`; return; }
  const fresh = Date.now() - 6 * 3600 * 1000;
  const rooms = (data || []).filter((r) => new Date(r.updated_at).getTime() > fresh);
  if (!rooms.length) { box.innerHTML = '<div class="empty"><p>还没有房间，在上面开一局吧</p></div>'; return; }
  box.innerHTML = rooms.map((r, i) => {
    const ps = (r.spy_players || []).sort((a, b) => a.seat - b.seat);
    const mine = ps.some((p) => p.user_id === S.uid), playing = r.status === 'playing';
    const st = playing ? `<span class="status live"><i></i>第 ${Math.max(1, r.day)} 轮</span>`
      : r.status === 'finished' ? '<span class="status done"><i></i>已结束</span>' : '<span class="status open"><i></i>等待中</span>';
    const btn = mine ? `<a class="btn sm primary" href="#/spy/room/${r.id}">回到房间</a>`
      : playing || ps.length >= MAX_SEATS ? `<a class="btn sm" href="#/spy/watch/${r.id}">${ICON.eye}观战</a>`
        : `<a class="btn sm primary" href="#/spy/room/${r.id}">加入</a>`;
    return `
      <div class="room-card rise${mine ? ' mine' : ''}" style="--i:${i}">
        <div class="rc-head"><div class="rc-name">${esc(r.name)}</div>${st}</div>
        <div class="rc-mode">每局 ${fmt(r.bean_rate)} 豆</div>
        <div class="rc-foot">
          <div class="avatars">${ps.slice(0, 8).map((p) => `<span class="avatar xs" title="${esc(p.name)}">${initial(p.name)}</span>`).join('')}</div>
          <span class="rc-count">${ps.length}/${MAX_SEATS}</span>
          ${btn}
        </div>
      </div>`;
  }).join('');
}

// =================== 房间 ===================
export async function enterRoom(id, watch = false) {
  S.view = 'spy-room';
  S.roomId = id;
  reset();
  let timer = null, watching = false;
  S.onCleanup = () => {
    clearInterval(timer);
    L.voice?.destroy(); L.voice = null;
    if (watching) S.sb.rpc('spy_leave_room', { p_room: id });
  };
  $app.innerHTML = '<div class="page wd-page"><div class="center-block"><div class="spinner"></div></div></div>';
  try {
    if (watch) {
      const r = await rpc('spy_spectate', { p_room: id, p_name: S.name });
      if (r === 'player') { location.hash = `#/spy/room/${id}`; return; }
    } else {
      await rpc('spy_join_room', { p_room: id, p_name: S.name });
    }
  } catch { if (S.roomId === id) location.hash = '#/spy'; return; }
  if (S.roomId !== id || S.view !== 'spy-room') return;
  watching = L.watching = watch;
  if (!S.wallet) loadWallet();
  L.voice = createVoice({ sb: S.sb, room: id, uid: S.uid, getAudience, onUpdate: voiceUi });
  S.channel = S.sb.channel('spy-room-' + id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'spy_rooms', filter: `id=eq.${id}` }, () => loadState())
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'spy_messages', filter: `room_id=eq.${id}` },
      (p) => { if (p?.new) addMsgs([p.new]); else loadChat(); })
    .subscribe((s) => { if (s === 'SUBSCRIBED') { loadState(); loadChat(); } });
  S.poll = setInterval(() => { loadState(); loadChat(); }, 6000);
  if (watch) S.ping = setInterval(() => S.sb.rpc('spy_spectate', { p_room: id, p_name: S.name }), 20000);
  timer = setInterval(tick, 500);
  await loadState();
  loadChat();
}

async function loadState() {
  const id = S.roomId;
  if (!id || S.view !== 'spy-room') return;
  const seq = ++L.loadSeq;
  const { data, error } = await S.sb.rpc('spy_get_state', { p_room: id });
  if (seq !== L.loadSeq || S.roomId !== id || S.view !== 'spy-room') return;
  if (error) { if (isBanErr(error.message)) showBanned(error.message); else toast(error.message, true); return; }
  if (!data) { toast('房间已解散'); location.hash = '#/spy'; return; }
  if (!L.watching && !data.me) { toast('你已离开该房间'); location.hash = '#/spy'; return; }
  L.offset = new Date(data.now).getTime() - Date.now();
  const prev = L.st, r = data.room;
  L.st = data;
  const key = [r.status, r.round, r.day, r.phase, r.speaker, !!r.pk].join(':'), moved = key !== L.phaseKey;
  L.phaseKey = key;
  if (moved) {
    L.sel = null; L.spoke = false;
    if (r.phase === 'vote' && data.mine) L.sel = data.mine.target;
    if (r.phase === 'deal') L.hide = false;
  }
  render();
  if (moved && myTurn() && window.matchMedia('(hover: hover)').matches) document.getElementById('wdSayInput').focus();
  // 开新一局，服务器清掉了上一局的聊天
  if (prev && prev.room.round !== r.round) { L.chat = []; L.chatIds.clear(); renderChat(); loadChat(); }
  if (r.status === 'finished' && prev?.room.status === 'playing') { loadWallet(); setTimeout(checkAchievements, 2500); }
}

const left = () => {
  const r = L.st?.room;
  return r?.phase_ends ? Math.max(0, (new Date(r.phase_ends).getTime() - (Date.now() + L.offset)) / 1000) : 0;
};
// 倒计时；时间到了由任何一个在线的人推进
function tick() {
  const r = L.st?.room;
  if (r?.status !== 'playing') return;
  const s = left(), el = document.getElementById('wdClock');
  if (el) {
    const total = { deal: 10, speak: r.speak_secs, vote: 90, reveal: 7 }[r.phase] || 60;
    el.querySelector('b').textContent = Math.ceil(s);
    el.style.setProperty('--p', Math.min(1, s / total).toFixed(3));
    el.classList.toggle('urgent', s <= 5 && r.phase !== 'reveal');
  }
  if (s <= 0 && Date.now() - L.lastTick > 2500) {
    L.lastTick = Date.now();
    S.sb.rpc('spy_tick', { p_room: S.roomId }).then(() => loadState());
  }
}

async function act(fn, args) {
  if (S.busy) return false;
  S.busy = true;
  try { await rpc(fn, { p_room: S.roomId, ...args }); return true; } catch { return false; } finally { S.busy = false; loadState(); }
}

function render() {
  const { room } = L.st, playing = room.status === 'playing';
  paint($app, `
  <div class="page wd-page wd-room ${room.status}${enterCls('spy-room:' + room.id)}">
    ${navHtml()}
    <main class="wd-main">${room.status === 'waiting' ? waitingHtml() : gameHtml()}</main>
    ${sayHtml()}
    ${chatHtml()}
  </div>`, ['wdSay', 'wdChat']);
  bind();
  const say = document.getElementById('wdSay');
  say.classList.toggle('on', myTurn());
  const ci = document.getElementById('wdChatInput'), c = channel();
  ci.disabled = !c.ch;
  ci.placeholder = c.label;
  document.getElementById('wdChat').classList.toggle('mute', !c.ch);
  if (playing) tick();
  if (L.voice) L.voice.refresh(); else voiceUi(null);
}

function navHtml() {
  const { room, spectators: sp = [] } = L.st;
  return `
    <nav class="nav room-nav">
      <button class="btn ghost sm" id="leave">${ICON.back}<span>离开</span></button>
      <div class="nav-title"><span class="serif">${esc(room.name)}</span></div>
      <div class="nav-right">
        ${sp.length ? `<span class="watch-chip" title="观战：${esc(sp.map((x) => x.name).join('、'))}">${ICON.eye}<b>${sp.length}</b></span>` : ''}
        ${themeBtn()}
        <span class="bean-chip">${bean(18)}<b class="js-beans">${fmt(S.wallet?.beans)}</b></span>
        ${userChip()}
      </div>
    </nav>`;
}

// ---------- 房主设置 ----------
function optsHtml() {
  const { room, players } = L.st, n = players.length;
  const k = room.spies || auto(Math.max(3, n)), need = Math.max(3, room.blank ? 5 : 0, (k + room.blank) * 2 + 1);
  const roles = `${k} 个卧底${room.blank ? '、1 个白板' : ''}`;
  if (!isHost()) return `<p class="wd-rule muted">${roles} · 每人描述 ${room.speak_secs} 秒 · 每局输赢 ${fmt(room.bean_rate)} 豆</p>`;
  const seg = (k2, v, label, on) => `<button class="${on ? 'on' : ''}" data-opt='${JSON.stringify({ [k2]: v })}'>${label}</button>`;
  return `
    <div class="wd-opts">
      <div><span>卧底人数</span><div class="rate-opts">${[0, 1, 2, 3, 4].map((v) => seg('spies', v, v || `自动 (${auto(Math.max(3, n))})`, room.spies === v)).join('')}</div></div>
      <div><span>白板</span><div class="rate-opts">${seg('blank', false, '没有', !room.blank)}${seg('blank', true, '1 个', room.blank)}</div></div>
      <div><span>每人描述</span><div class="rate-opts">${[30, 45, 60].map((v) => seg('secs', v, `${v} 秒`, room.speak_secs === v)).join('')}</div></div>
      <div><span>每局欢乐豆</span><div class="rate-opts">${RATES.map((v) => seg('rate', v, fmt(v), room.bean_rate === v)).join('')}<button class="${RATES.includes(room.bean_rate) ? '' : 'on'}" data-opt="custom">${RATES.includes(room.bean_rate) ? '自定义' : fmt(room.bean_rate)}</button></div></div>
      ${n < need ? `<p class="muted small">${roles}的局，至少要 ${need} 个人。</p>` : ''}
    </div>`;
}
const startBtn = (label) => (L.watching
  ? (L.st.players.length < MAX_SEATS ? '<button class="btn primary" id="wdJoin">加入游戏</button>' : '<div class="waiting-pill">观战中</div>')
  : isHost() ? `<button class="btn primary lg" id="wdStart" ${L.st.players.length < 3 ? 'disabled' : ''}>${label}</button>`
    : '<div class="waiting-pill"><span class="pulse-dot"></span>等待房主开始</div>');

// ---------- 等待房间 ----------
function waitingHtml() {
  const { room, players } = L.st, n = players.length;
  return `
    ${room.message ? `<div class="notice">${esc(room.message)}</div>` : ''}
    <div class="room-head">
      <h1 class="serif">等待玩家</h1>
      <p class="muted">${n} 人 · 3 个人就能开始，最多 ${MAX_SEATS} 人</p>
    </div>
    <div class="wd-seats">
      ${players.map((p) => `
        <div class="wd-seat${p.user_id === S.uid ? ' mine' : ''}" data-uid="${p.user_id}">
          ${ava(p, 'lg')}
          <div class="wd-pname">${nameHtml(p.name, p.is_admin, '', p.look?.n)}</div>
          <div class="wd-tags">${p.user_id === room.host ? '<span class="chip accent">房主</span>' : ''}${p.is_admin ? adminTag(true) : ''}${titleTag(p.title)}</div>
          <div class="wd-beans">${beans(p.beans)}</div>
          ${isHost() && p.user_id !== S.uid ? `<button class="seat-kick" data-kick="${p.user_id}" title="移出房间">×</button>` : ''}
        </div>`).join('')}
      ${n < MAX_SEATS ? '<div class="wd-seat vacant">等待加入</div>' : ''}
    </div>
    ${optsHtml()}
    <div class="room-actions">${startBtn('开始游戏')}${n < 3 ? `<p class="muted small">还差 ${3 - n} 人</p>` : ''}</div>
    <ol class="wd-how">
      <li><b>看词</b>平民的词都一样，卧底的词很像但不同。没人会告诉你，你是哪一边。</li>
      <li><b>描述</b>轮流说一句，可以打字或者开麦。不能直接说出你的词。</li>
      <li><b>投票</b>票最多的人出局，并公布身份。平票就加赛，弃票比投票多就作废。</li>
      <li><b>输赢</b>卧底和白板全出局，平民赢；剩下的卧底和白板不比平民少，他们赢。</li>
    </ol>`;
}

// ---------- 对局 ----------
function wordHtml() {
  const { room, me: m, see_all } = L.st;
  if (!m) return `<div class="wd-word none"><small>${see_all ? '管理员观战' : '观战中'}</small><p>${see_all ? '每个人的词和身份都写在他的卡片上，别说出去' : '结束以后公布所有人的词'}</p></div>`;
  const big = room.phase === 'deal', fresh = big && L.dealt !== room.round;
  if (fresh) L.dealt = room.round;
  if (m.blank) return `<div class="wd-word blank${big ? ' big' : ''}${fresh ? ' fresh' : ''}"><small>你是白板</small><strong class="serif">没有词</strong><p>听别人怎么说，编一句混过去</p></div>`;
  return `<button class="wd-word${big ? ' big' : ''}${fresh ? ' fresh' : ''}${L.hide ? ' hid' : ''}" id="wdWord" title="点一下${L.hide ? '显示' : '藏起来'}"><small>你的词</small><strong class="serif">${L.hide ? '••' : esc(m.word)}</strong>${big ? '<p>记住它，别直接说出来</p>' : ''}</button>`;
}

function hintText(last) {
  const { room, me: m, mine } = L.st;
  const who = nameOf(room.speaker ?? 0);
  if (room.phase === 'deal') return '马上开始轮流描述';
  if (room.phase === 'speak') return myTurn() ? '轮到你了，用一句话描述你的词' : `${who} 正在描述${room.pk ? '（加赛）' : ''}`;
  if (room.phase === 'vote') {
    const pk = room.pk ? `加赛：只能投 ${room.pk.map((s) => s + 1 + '号').join('、')}。` : '';
    if (!m?.alive) return pk + '大家正在讨论和投票';
    if (!mine) return pk + '先讨论，再点一个人投票';
    return pk + (mine.target === null ? '你弃票了，结束前可以改' : `你投了 ${nameOf(mine.target)}，结束前可以改`);
  }
  if (!last) return '';
  if (last.out !== null) return `${nameOf(last.out)} 出局，${last.role === 'civ' ? '他是<b class="wd-c civ">平民</b>' : `他就是<b class="wd-c ${last.role}">${ROLE[last.role]}</b>`}`;
  if (last.tie) return `平票，${last.tie.map((s) => s + 1 + '号').join('、')}${last.pk ? ' 还是平票，这轮没人出局' : ' 再说一次，然后加赛投票'}`;
  return last.voted ? `${last.blank} 人弃票、${last.voted} 人投票，弃票更多，投票作废` : '没有人投票，这轮没人出局';
}

function gameHtml() {
  const { room, me: m, mine } = L.st, fin = room.status === 'finished', log = room.log || [];
  const last = log.filter((e) => e.kind === 'vote').pop();
  const showVotes = last && (fin || room.phase === 'reveal');
  const res = room.result;
  // 结束后按这局的人显示：可能有人走了，也可能有新人进来
  const people = fin ? res.players.map((p) => ({ ...L.st.players.find((x) => x.user_id === p.user_id), ...p })) : L.st.players;
  const canVote = room.phase === 'vote' && !!m?.alive;
  const stampKey = showVotes && !fin && last.out !== null ? `${room.round}:${room.day}:${last.pk}` : null;
  const fresh = stampKey && stampKey !== L.stamp;
  if (stampKey) L.stamp = stampKey;

  const cards = people.map((p) => {
    const says = log.filter((e) => e.kind === 'say' && e.seat === p.seat);
    const pick = canVote && p.alive && p.seat !== m.seat && (!room.pk || room.pk.includes(p.seat));
    const from = showVotes ? Object.entries(last.votes).filter(([, to]) => to === p.seat).map(([f]) => +f + 1) : [];
    const now = room.phase === 'speak' && room.speaker === p.seat;
    const tag = pick ? 'button' : 'div';
    return `
      <${tag} class="wd-card${p.alive ? '' : ' out'}${now ? ' now' : ''}${pick ? ' pick' : ''}${L.sel === p.seat && canVote ? ' sel' : ''}${p.user_id === S.uid ? ' mine' : ''}" data-uid="${p.user_id}"${pick ? ` data-seat="${p.seat}"` : ''}>
        <div class="wd-chead">
          ${ava(p, 'sm')}
          <div class="wd-who"><span class="wd-no">${p.seat + 1}</span><span class="wd-pname">${nameHtml(p.name, p.is_admin, '', p.look?.n)}</span></div>
          ${p.acted ? '<span class="wd-done">已投</span>' : ''}
          ${p.role ? `<span class="wd-role ${p.role}${fresh && last.out === p.seat ? ' fresh' : ''}">${ROLE[p.role]}</span>` : ''}
        </div>
        ${fin || (L.st.see_all && p.role) ? `<div class="wd-known"><b>${p.word ? esc(p.word) : '没有词'}</b>${fin ? `<span class="${p.win ? 'up' : 'down'}">${p.win ? '+' : '−'}${fmt(Math.abs(p.beans))}</span>` : ''}</div>` : ''}
        <ul class="wd-says">${says.map((e) => `<li class="${e.day === room.day && !fin ? 'cur' : ''}"><i>${e.pk ? '加' : e.day}</i>${e.text ? `<span>${esc(e.text)}</span>` : `<span class="muted">${e.voice ? '用语音说了' : '没有描述'}</span>`}</li>`).join('')}${now ? '<li class="cur typing"><i></i><span><em></em><em></em><em></em></span></li>' : ''}</ul>
        ${from.length ? `<div class="wd-from">${from.map((f) => `<i>${f}</i>`).join('')}<span>投了他</span></div>` : ''}
      </${tag}>`;
  }).join('');

  const btns = canVote ? `
    <button class="btn primary" id="wdVote" ${L.sel === null || L.sel === mine?.target ? 'disabled' : ''}>${L.sel === null ? '投票' : `投 ${L.sel + 1}号`}</button>
    <button class="btn" id="wdAbstain" ${mine && mine.target === null ? 'disabled' : ''}>弃票</button>` : '';
  const fresh2 = fin ? L.st.players.filter((p) => !res.players.some((x) => x.user_id === p.user_id)) : [];
  const head = fin ? `
    <section class="wd-result ${res.winner}">
      <h1 class="serif">${res.winner === 'civ' ? '平民赢了' : res.players.some((p) => p.role === 'blank') ? '卧底和白板赢了' : '卧底赢了'}</h1>
      <div class="wd-pair"><div><small>平民的词</small><b class="serif">${esc(res.words.civ)}</b></div><i></i><div><small>卧底的词</small><b class="serif">${esc(res.words.spy)}</b></div></div>
      ${fresh2.length ? `<p class="muted small">${fresh2.map((p) => esc(p.name)).join('、')} 刚加入，下一局一起玩</p>` : ''}
      <div class="room-actions">${startBtn('再来一局')}</div>
    </section>` : `
    <section class="wd-top">
      <div class="wd-phase">
        <div class="wd-clock" id="wdClock"><svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="21"/><circle class="v" cx="24" cy="24" r="21" pathLength="1"/></svg><b>${Math.ceil(left())}</b></div>
        <div><small>${room.day ? `第 ${room.day} 轮 · ` : ''}${PHASE[room.phase] || ''} · ${room.cfg.spy} 个卧底${room.cfg.blank ? '、1 个白板' : ''}</small><p>${hintText(last)}</p></div>
      </div>
      ${wordHtml()}
    </section>`;
  return `${head}<div class="wd-cards">${cards}</div>${btns ? `<div class="wd-act">${btns}</div>` : ''}${fin && isHost() && !L.watching ? optsHtml() : ''}`;
}

function bind() {
  const on = (id, f) => { const e = document.getElementById(id); if (e) e.onclick = f; };
  on('leave', leave);
  on('rename', openAccount);
  on('wdStart', () => act('spy_start_game', {}));
  on('wdJoin', () => { location.hash = `#/spy/room/${S.roomId}`; });
  on('wdWord', () => { L.hide = !L.hide; render(); });
  on('wdVote', () => act('spy_act', { p_kind: 'vote', p_target: L.sel }));
  on('wdAbstain', () => { L.sel = null; act('spy_act', { p_kind: 'abstain' }); });
  $app.querySelectorAll('[data-seat]').forEach((b) => { b.onclick = () => { L.sel = L.sel === +b.dataset.seat ? null : +b.dataset.seat; render(); }; });
  $app.querySelectorAll('[data-kick]').forEach((b) => { b.onclick = async () => { if (await confirmBox('移出房间？', '他之后还可以再进来。', '移出', true)) act('spy_kick', { p_user: b.dataset.kick }); }; });
  $app.querySelectorAll('[data-opt]').forEach((b) => {
    b.onclick = async () => {
      let o = b.dataset.opt;
      if (o === 'custom') { const v = await askRate(L.st.room.bean_rate, MAX_RATE); if (!v) return; o = { rate: v }; } else o = JSON.parse(o);
      act('spy_set_options', { p_opts: o });
    };
  });
  bindSay();
  bindChat();
}
async function leave() {
  if (L.watching) { location.hash = '#/spy'; return; }
  if (L.st.room.status === 'playing' && me()) { toast('对局中不能离开，打完再走吧', true); return; }
  try { await rpc('spy_leave_room', { p_room: S.roomId }); } catch { return; }
  location.hash = '#/spy';
}

// =================== 描述 ===================
const sayHtml = () => `
  <form class="wd-say" id="wdSay">
    <input id="wdSayInput" maxlength="40" placeholder="用一句话描述你的词" autocomplete="off" enterkeyhint="send">
    <button type="button" class="wd-mic" data-mic>${MIC}<span>开麦</span></button>
    <button class="btn primary" id="wdSayBtn">说完了</button>
  </form>`;
function bindSay() {
  const f = document.getElementById('wdSay');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const input = document.getElementById('wdSayInput'), text = input.value.trim();
    if (!text && !L.spoke) { toast('先写一句，或者开麦说', true); input.focus(); return; }
    if (await act('spy_act', { p_kind: 'say', p_text: text, p_voice: L.spoke })) input.value = '';
  };
}

// =================== 语音 ===================
// 能聊天的时候都能开麦；描述阶段只有轮到的人能说。声音只发给该听的人
function getAudience() {
  const none = { channel: null, targets: new Set() };
  if (!L.st) return none;
  const { room, players, spectators = [], me: m } = L.st;
  const to = (ps) => new Set([...ps.map((p) => p.user_id), ...spectators.map((x) => x.user_id)].filter((u) => u !== S.uid));
  if (room.status !== 'playing') return { channel: 'all', targets: to(players) };
  if (!m?.alive) return { channel: 'dead', targets: to(players.filter((p) => !p.alive)) };
  if (myTurn() || ['vote', 'reveal'].includes(room.phase)) return { channel: 'all', targets: to(players) };
  return none;
}
function voiceUi(v) {
  document.querySelectorAll('[data-mic]').forEach((b) => {
    b.disabled = !v?.canTalk;
    b.classList.toggle('on', !!v?.micOn);
    b.querySelector('span').textContent = v?.micOn ? '闭麦' : '开麦';
    b.title = !v?.canTalk ? '现在不能说话' : v.channel === 'dead' ? '只有出局的人和观战的人能听到' : '所有人都能听到';
  });
  if (v?.micOn && L.st && myTurn()) L.spoke = true;
  const un = document.getElementById('wdUnlock');
  if (un) un.hidden = !v?.needGesture;
  const sp = v?.speaking || new Set();
  document.querySelectorAll('.wd-page [data-uid]').forEach((el) => el.classList.toggle('talking', sp.has(el.dataset.uid)));
  if (v && L.lastMic && !v.micOn && !L.userMicOff) toast('现在不能说话，麦克风已关闭');
  L.lastMic = !!v?.micOn;
  L.userMicOff = false;
}
async function toggleMic() {
  if (!L.voice) return;
  L.userMicOff = L.voice.status().micOn;
  try { await L.voice.toggle(); } catch (e) {
    L.userMicOff = false;
    toast(e?.name === 'NotAllowedError' ? '没有麦克风权限，请在浏览器设置里允许这个网站使用麦克风' : `打不开麦克风：${e?.message || e}`, true);
  }
}

// =================== 聊天 ===================
function channel() {
  const { room, me: m } = L.st;
  if (room.status !== 'playing') return { ch: 'all', label: '说点什么…' };
  if (!m?.alive) return { ch: 'dead', label: '只有出局的人和观战的人能看到' };
  if (['vote', 'reveal'].includes(room.phase)) return { ch: 'all', label: '说说你怀疑谁…' };
  return { ch: null, label: '描述的时候不能聊天' };
}
const chatHtml = () => `
  <aside class="wd-chat" id="wdChat">
    <div class="wd-chat-head"><b>聊天</b><button id="wdUnlock" class="btn sm" hidden>开启声音</button><button type="button" class="wd-mic" data-mic>${MIC}<span>开麦</span></button></div>
    <div class="wd-msgs" id="wdMsgs"></div>
    <form class="wd-chat-form" id="wdChatForm"><input id="wdChatInput" maxlength="100" autocomplete="off" enterkeyhint="send"><button class="btn primary sm">发送</button></form>
  </aside>`;
function bindChat() {
  document.querySelectorAll('[data-mic]').forEach((b) => { b.onclick = toggleMic; });
  document.getElementById('wdUnlock').onclick = () => L.voice?.unlock();
  document.getElementById('wdChatForm').onsubmit = async (e) => {
    e.preventDefault();
    const input = document.getElementById('wdChatInput'), text = input.value.trim();
    if (!text) return;
    input.value = '';
    try { addMsgs([await rpc('spy_send_message', { p_room: S.roomId, p_text: text })]); } catch { if (!input.value) input.value = text; }
  };
  if (!document.getElementById('wdMsgs').childNodes.length) renderChat();
}
function renderChat() {
  const box = document.getElementById('wdMsgs');
  if (!box) return;
  const end = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  box.innerHTML = L.chat.map((m) => `
    <div class="wd-msg${m.user_id === S.uid ? ' me' : ''}${m.channel === 'dead' ? ' dead' : ''}${BUBBLES[m.bub] ? ' themed' : ''}">
      <div class="wd-mhead"><b>${esc(m.name)}</b>${m.channel === 'dead' ? '<span>场外</span>' : ''}<time>${ago(m.created_at)}</time></div>
      ${bubHtml(m.bub, m.text) || `<div class="wd-mtext">${esc(m.text)}</div>`}
    </div>`).join('') || '<p class="wd-nomsg muted small">还没有人说话</p>';
  if (end) box.scrollTop = box.scrollHeight;
}
async function loadChat() {
  const id = S.roomId;
  const { data } = await S.sb.from('spy_messages').select('*').eq('room_id', id).order('id', { ascending: false }).limit(80);
  if (S.roomId !== id || !data || S.view !== 'spy-room') return;
  addMsgs(data);
}
function addMsgs(msgs) {
  const add = msgs.filter((m) => m && !L.chatIds.has(m.id));
  if (!add.length) return;
  add.forEach((m) => L.chatIds.add(m.id));
  L.chat = [...L.chat, ...add].sort((a, b) => a.id - b.id).slice(-120);
  renderChat();
}
