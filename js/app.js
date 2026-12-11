import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';
import * as R from './rules.js';

const $app = document.getElementById('app');
const S = {
  sb: null, uid: null, name: localStorage.getItem('ddz_name') || '',
  view: null, roomId: null, st: null, selected: new Set(),
  hints: null, hintIdx: 0, channel: null, poll: null, loadSeq: 0, busy: false, lobbyTimer: null,
};

// ---------- 工具 ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let toastTimer;
function toast(msg, err = false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = ''), 2600);
}

async function rpc(fn, args) {
  const { data, error } = await S.sb.rpc(fn, args);
  if (error) {
    toast(error.message || '操作失败', true);
    throw error;
  }
  return data;
}

function askName(initial = '') {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal';
    wrap.innerHTML = `
      <div class="modal-box">
        <h3>${initial ? '修改名字' : '给自己起个名字吧'}</h3>
        <input id="nameInput" maxlength="12" placeholder="你的名字" value="${esc(initial)}">
        <div class="row">
          ${initial ? '<button class="btn ghost" data-x="cancel">取消</button>' : ''}
          <button class="btn primary" data-x="ok">确定</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    const input = wrap.querySelector('input');
    input.focus();
    input.select();
    const done = (val) => { wrap.remove(); resolve(val); };
    const ok = () => {
      const v = input.value.trim().slice(0, 12);
      if (!v) { input.focus(); return; }
      S.name = v;
      localStorage.setItem('ddz_name', v);
      done(v);
    };
    wrap.querySelector('[data-x=ok]').onclick = ok;
    const c = wrap.querySelector('[data-x=cancel]');
    if (c) c.onclick = () => done(null);
    input.onkeydown = (e) => { if (e.key === 'Enter') ok(); };
  });
}

async function changeName() {
  const n = await askName(S.name);
  if (!n) return;
  try { await rpc('set_name', { p_name: n }); } catch { return; }
  toast('名字已修改');
  const el = document.getElementById('myname');
  if (el) el.textContent = n;
  if (S.view === 'room') loadRoom();
}

// ---------- 启动 ----------
async function main() {
  if (!SUPABASE_URL || SUPABASE_URL.includes('YOUR-PROJECT')) {
    $app.innerHTML = `<div class="setup panel"><h2>还没有配置 Supabase</h2><p>请在 <code>config.js</code> 中填写 SUPABASE_URL 和 SUPABASE_ANON_KEY。</p></div>`;
    return;
  }
  S.sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  let { data: { session } } = await S.sb.auth.getSession();
  if (!session) {
    const { data, error } = await S.sb.auth.signInAnonymously();
    if (error) {
      $app.innerHTML = `<div class="setup panel"><h2>登录失败</h2><p>${esc(error.message)}</p><p>请在 Supabase 控制台 Authentication → Sign In / Providers 中开启 <b>Allow anonymous sign-ins</b>。</p></div>`;
      return;
    }
    session = data.session;
  }
  S.uid = session.user.id;
  if (!S.name) await askName();
  window.addEventListener('hashchange', route);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (S.view === 'room') loadRoom();
    else if (S.view === 'lobby') loadLobby();
  });
  window.addEventListener('resize', () => { if (S.view === 'room' && S.st && S.st.room.status !== 'waiting') renderHand(); });
  route();
}

function cleanup() {
  if (S.channel) S.sb.removeChannel(S.channel);
  S.channel = null;
  clearInterval(S.poll);
  S.poll = null;
}

function route() {
  cleanup();
  const m = location.hash.match(/^#\/room\/([0-9a-f-]{36})/i);
  if (m) enterRoom(m[1]);
  else showLobby();
}

// ---------- 大厅 ----------
const STATUS_TEXT = { waiting: '等待中', bidding: '游戏中', playing: '游戏中', finished: '等待下一局' };
const modeText = (decks) => (decks === 2 ? '4-6人 · 2副牌' : '3人 · 1副牌');

function showLobby() {
  S.view = 'lobby';
  S.roomId = null;
  S.st = null;
  $app.innerHTML = `
  <div class="lobby">
    <header class="topbar">
      <h1>🃏 斗地主</h1>
      <div class="me">我是 <b id="myname">${esc(S.name)}</b> <button class="btn small ghost" id="rename">改名</button></div>
    </header>
    <div id="current"></div>
    <section class="panel">
      <h2>创建房间</h2>
      <input id="roomname" maxlength="20" placeholder="房间名（可不填）">
      <div class="modes">
        <label class="mode"><input type="radio" name="mode" value="classic" checked>
          <span><b>3 人</b><small>1 副牌 · 每人 17 张 · 底牌 3 张</small></span></label>
        <label class="mode"><input type="radio" name="mode" value="multi">
          <span><b>4 - 6 人</b><small>2 副牌 · 1 个地主对其余农民</small></span></label>
      </div>
      <button class="btn primary wide" id="create">创建房间</button>
    </section>
    <section class="panel">
      <h2>房间列表 <button class="btn small ghost" id="reload">刷新</button></h2>
      <div id="rooms" class="rooms"><div class="empty">加载中…</div></div>
    </section>
  </div>`;
  document.getElementById('rename').onclick = changeName;
  document.getElementById('reload').onclick = loadLobby;
  document.getElementById('create').onclick = async (e) => {
    if (S.busy) return;
    S.busy = true;
    e.target.disabled = true;
    try {
      const mode = document.querySelector('input[name=mode]:checked').value;
      const id = await rpc('create_room', {
        p_name: S.name, p_room_name: document.getElementById('roomname').value, p_mode: mode,
      });
      location.hash = `#/room/${id}`;
    } catch {
      e.target.disabled = false;
    } finally {
      S.busy = false;
    }
  };
  S.channel = S.sb
    .channel('lobby')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms' }, () => {
      clearTimeout(S.lobbyTimer);
      S.lobbyTimer = setTimeout(loadLobby, 300);
    })
    .subscribe();
  S.poll = setInterval(loadLobby, 15000);
  loadLobby();
}

async function loadLobby() {
  const [rooms, mine] = await Promise.all([
    S.sb.from('rooms')
      .select('id,name,decks,min_players,max_players,status,host,updated_at,players(count)')
      .order('created_at', { ascending: false }).limit(100),
    S.sb.from('players').select('room_id').eq('user_id', S.uid),
  ]);
  if (S.view !== 'lobby') return;
  const box = document.getElementById('rooms');
  if (rooms.error) { box.innerHTML = `<div class="empty">加载失败：${esc(rooms.error.message)}</div>`; return; }
  const myRooms = new Set((mine.data || []).map((x) => x.room_id));
  const fresh = Date.now() - 6 * 3600 * 1000;
  const list = rooms.data.filter((r) => new Date(r.updated_at).getTime() > fresh);

  const cur = list.find((r) => myRooms.has(r.id));
  document.getElementById('current').innerHTML = cur
    ? `<div class="panel current">你正在房间「${esc(cur.name)}」中 <a class="btn small primary" href="#/room/${cur.id}">回到房间</a></div>`
    : '';

  if (!list.length) { box.innerHTML = '<div class="empty">还没有房间，创建一个吧</div>'; return; }
  box.innerHTML = list.map((r) => {
    const cnt = r.players?.[0]?.count ?? 0;
    const inRoom = myRooms.has(r.id);
    const canJoin = inRoom || ((r.status === 'waiting' || r.status === 'finished') && cnt < r.max_players);
    const label = inRoom ? '回到房间' : cnt >= r.max_players ? '已满' : canJoin ? '加入' : '游戏中';
    return `
      <div class="room-card ${r.status}">
        <div class="rc-top"><span class="rc-name">${esc(r.name)}</span><span class="badge">${modeText(r.decks)}</span></div>
        <div class="rc-mid">
          <span class="dots">${Array.from({ length: r.max_players }, (_, i) => `<i class="${i < cnt ? 'on' : ''}"></i>`).join('')}</span>
          <span>${cnt}/${r.max_players} 人</span>
          <span class="st">${STATUS_TEXT[r.status] || r.status}</span>
        </div>
        <button class="btn ${canJoin ? 'primary' : ''}" ${canJoin ? '' : 'disabled'} data-join="${r.id}">${label}</button>
      </div>`;
  }).join('');
  box.querySelectorAll('[data-join]').forEach((b) => {
    b.onclick = () => { location.hash = `#/room/${b.dataset.join}`; };
  });
}

// ---------- 房间 ----------
async function enterRoom(id) {
  S.view = 'room';
  S.roomId = id;
  S.st = null;
  S.selected.clear();
  S.hints = null;
  $app.innerHTML = '<div class="loading">进入房间…</div>';
  try {
    await rpc('join_room', { p_room: id, p_name: S.name });
  } catch {
    location.hash = '#/';
    return;
  }
  if (S.roomId !== id) return;
  S.channel = S.sb
    .channel('room-' + id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${id}` }, () => loadRoom())
    .subscribe((status) => { if (status === 'SUBSCRIBED') loadRoom(); });
  S.poll = setInterval(loadRoom, 8000);
  await loadRoom();
}

async function loadRoom() {
  const id = S.roomId;
  if (!id || S.view !== 'room') return;
  const seq = ++S.loadSeq;
  const { data, error } = await S.sb.rpc('get_state', { p_room: id });
  if (seq !== S.loadSeq || S.roomId !== id || S.view !== 'room') return;
  if (error) { toast(error.message, true); return; }
  if (!data.room) { toast('房间已解散'); location.hash = '#/'; return; }
  if (!data.players.some((p) => p.user_id === S.uid)) { toast('你已离开该房间'); location.hash = '#/'; return; }
  const prev = S.st;
  if (prev && prev.room.ver === data.room.ver && JSON.stringify(prev.hand) === JSON.stringify(data.hand)) return;
  S.st = data;
  const hand = new Set(data.hand || []);
  for (const c of [...S.selected]) if (!hand.has(c)) S.selected.delete(c);
  if (!prev || prev.room.ver !== data.room.ver) { S.hints = null; S.hintIdx = 0; }
  renderRoom();
}

const me = () => S.st.players.find((p) => p.user_id === S.uid);
const bySeat = (s) => S.st.players.find((p) => p.seat === s);
const isHost = () => S.st.room.host === S.uid;
const inGame = () => ['bidding', 'playing'].includes(S.st.room.status);

async function leave() {
  if (inGame() && !confirm('现在离开会取消本局，确定离开吗？')) return;
  try { await rpc('leave_room', { p_room: S.roomId }); } catch { return; }
  location.hash = '#/';
}

async function act(fn, args) {
  if (S.busy) return;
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

function renderRoom() {
  if (S.st.room.status === 'waiting') renderWaiting();
  else renderTable();
}

function topbar(extra = '') {
  const r = S.st.room;
  return `
    <header class="topbar">
      <button class="btn small ghost" id="leave">← 离开</button>
      <div class="title"><b>${esc(r.name)}</b><span class="badge">${modeText(r.decks)}</span></div>
      <div class="tb-right">${extra}<button class="btn small ghost" id="rename">改名</button></div>
    </header>`;
}

function bindTop() {
  document.getElementById('leave').onclick = leave;
  document.getElementById('rename').onclick = changeName;
}

function renderWaiting() {
  const { room, players } = S.st;
  const n = players.length;
  const seats = [];
  for (let s = 0; s < room.max_players; s++) {
    const p = players.find((x) => x.seat === s);
    if (!p) { seats.push('<div class="seat empty"><div class="avatar">+</div><div>等待加入</div></div>'); continue; }
    seats.push(`
      <div class="seat ${p.user_id === S.uid ? 'mine' : ''}">
        <div class="avatar">${esc(p.name.slice(0, 1))}</div>
        <div class="nm">${esc(p.name)}</div>
        <div class="tags">${p.user_id === room.host ? '<span class="tag host">房主</span>' : ''}${p.user_id === S.uid ? '<span class="tag">我</span>' : ''}</div>
        ${p.score ? `<div class="score">积分 ${p.score}</div>` : ''}
        ${isHost() && p.user_id !== S.uid ? `<button class="btn small ghost kick" data-kick="${p.user_id}">移出</button>` : ''}
      </div>`);
  }
  const enough = n >= room.min_players && n <= room.max_players;
  const need = room.min_players === room.max_players ? `${room.min_players} 人` : `${room.min_players}-${room.max_players} 人`;
  $app.innerHTML = `
    <div class="room">
      ${topbar()}
      ${room.message ? `<div class="notice">${esc(room.message)}</div>` : ''}
      <div class="seats">${seats.join('')}</div>
      <div class="wait-actions">
        ${isHost()
          ? `<button class="btn primary big" id="start" ${enough ? '' : 'disabled'}>开始游戏</button>
             <div class="hint-text">${enough ? `当前 ${n} 人，可以开始` : `需要 ${need}，当前 ${n} 人`}</div>`
          : `<div class="hint-text">等待房主开始游戏…（需要 ${need}）</div>`}
        <button class="btn ghost" id="invite">复制邀请链接</button>
      </div>
    </div>`;
  bindTop();
  const st = document.getElementById('start');
  if (st) st.onclick = () => act('start_game', {});
  document.getElementById('invite').onclick = async () => {
    try { await navigator.clipboard.writeText(location.href); toast('邀请链接已复制'); }
    catch { prompt('复制这个链接发给朋友：', location.href); }
  };
  $app.querySelectorAll('[data-kick]').forEach((b) => {
    b.onclick = () => { if (confirm('确定把这名玩家移出房间？')) act('kick_player', { p_user: b.dataset.kick }); };
  });
}

// ---------- 牌面 ----------
function cardHtml(c, cls = '', style = '') {
  const st = style ? ` style="${style}"` : '';
  const r = R.rank(c);
  const red = R.isRed(c) ? ' red' : '';
  if (r >= 16) {
    return `<div class="card joker${red} ${cls}" data-c="${c}"${st}><span class="cr">${r === 17 ? '大<br>王' : '小<br>王'}</span><span class="cc">🃏</span></div>`;
  }
  const s = R.SUITS[R.suit(c)];
  return `<div class="card${red} ${cls}" data-c="${c}"${st}><span class="cr">${R.rankLabel(r)}<br>${s}</span><span class="cc">${s}</span></div>`;
}
const miniCards = (cards) => `<div class="mini-cards">${R.sortCards(cards).map((c) => cardHtml(c, 'mini')).join('')}</div>`;

function actionHtml(p) {
  const a = p.last_action;
  if (!a) return '';
  if (a.pass) return '<div class="say">不要</div>';
  if (a.bid !== undefined) return `<div class="say">${a.bid ? a.bid + ' 分' : '不叫'}</div>`;
  if (a.cards) return miniCards(a.cards) + (a.t ? `<div class="ptype">${R.TYPE_NAMES[a.t] || ''}</div>` : '');
  return '';
}

function roleTag(p) {
  const r = S.st.room;
  if (r.landlord_seat === null || r.landlord_seat === undefined) return '';
  return p.seat === r.landlord_seat ? '<span class="tag lord">地主</span>' : '<span class="tag farmer">农民</span>';
}

// ---------- 牌桌 ----------
function renderTable() {
  const { room, players } = S.st;
  const n = players.length;
  const my = me();
  const myTurn = room.turn_seat === my.seat;
  const last = room.last_play && room.last_play.seat !== my.seat ? room.last_play : null;
  const result = room.status === 'finished' ? room.result : null;

  // 对手：上家在最左，下家在最右
  const opps = [];
  for (let i = n - 1; i >= 1; i--) opps.push(bySeat((my.seat + i) % n));
  const oppHtml = opps.map((p, idx) => {
    const pos = n === 3 ? (idx === 0 ? '上家' : '下家') : idx === 0 ? '上家' : idx === opps.length - 1 ? '下家' : '';
    const turn = room.turn_seat === p.seat && !result;
    let body = actionHtml(p);
    if (result) {
      const left = result.hands?.[p.seat] || [];
      const d = result.delta?.[p.seat] ?? 0;
      body = `<div class="delta ${d >= 0 ? 'plus' : 'minus'}">${d >= 0 ? '+' : ''}${d}</div>` + (left.length ? miniCards(left) : '<div class="say">出完了</div>');
    }
    return `
      <div class="opp ${turn ? 'turn' : ''}">
        <div class="opp-head">
          <div class="avatar">${esc(p.name.slice(0, 1))}</div>
          <div class="opp-info">
            <div class="nm"><span class="nmt">${esc(p.name)}</span>${roleTag(p)}</div>
            <div class="sub"><span class="cnt">🂠 ${p.card_count}</span> · ${p.score} 分${pos ? ` · ${pos}` : ''}</div>
          </div>
        </div>
        <div class="opp-act">${turn ? '<div class="thinking">思考中…</div>' : body}</div>
      </div>`;
  }).join('');

  // 底牌
  const bcount = n === 3 ? 3 : n === 6 ? 6 : 8;
  const bottom = room.bottom
    ? R.sortCards(room.bottom).map((c) => cardHtml(c, 'mini')).join('')
    : Array.from({ length: bcount }, () => '<div class="card mini back"></div>').join('');

  // 状态文字
  let status = '';
  const turnName = room.turn_seat !== null ? esc(bySeat(room.turn_seat)?.name) : '';
  if (room.status === 'bidding') {
    status = myTurn ? `轮到你叫分${room.bid ? `（当前 ${room.bid} 分）` : ''}` : `等待 ${turnName} 叫分…`;
  } else if (room.status === 'playing') {
    if (myTurn) status = last ? `轮到你：要大过 ${esc(bySeat(last.seat)?.name)} 的${R.TYPE_NAMES[last.t]}` : '轮到你出牌';
    else status = `等待 ${turnName} 出牌…`;
  }

  let resultHtml = '';
  if (result) {
    const iAmLord = my.seat === room.landlord_seat;
    const win = (result.winner === 'landlord') === iAmLord;
    const d = result.delta?.[my.seat] ?? 0;
    resultHtml = `
      <div class="result ${win ? 'win' : 'lose'}">
        <div class="rt">${win ? '🎉 你赢了！' : '😢 你输了'}</div>
        <div class="rs">${result.winner === 'landlord' ? '地主' : '农民'}获胜${result.spring ? ' · 春天！' : ''} · 底分 ${room.bid} × ${result.multiplier} 倍 · 你 ${d >= 0 ? '+' : ''}${d}</div>
        ${isHost()
          ? `<button class="btn primary" id="again" ${n >= room.min_players ? '' : 'disabled'}>再来一局</button>${n < room.min_players ? `<div class="hint-text">人数不足 ${room.min_players} 人</div>` : ''}`
          : '<div class="hint-text">等待房主开始下一局…</div>'}
      </div>`;
  }

  // 我的操作区
  let controls = '';
  if (room.status === 'bidding' && myTurn) {
    controls = `<button class="btn" data-bid="0">不叫</button>` +
      [1, 2, 3].map((k) => `<button class="btn primary" data-bid="${k}" ${k <= room.bid ? 'disabled' : ''}>${k} 分</button>`).join('');
  } else if (room.status === 'playing' && myTurn) {
    controls = `
      <button class="btn" id="pass" ${last ? '' : 'disabled'}>不要</button>
      <button class="btn" id="hint">提示</button>
      <button class="btn primary" id="play">出牌</button>
      <span class="sel-info" id="selInfo"></span>`;
  }
  let myAct = actionHtml(my);
  if (result) {
    const left = result.hands?.[my.seat] || [];
    myAct = left.length ? miniCards(left) : '';
  }

  $app.innerHTML = `
    <div class="table ${room.status}">
      ${topbar(`<span class="mult">底分 <b>${room.bid || '-'}</b> · <b>${room.multiplier}</b> 倍</span>`)}
      ${room.message ? `<div class="notice">${esc(room.message)}</div>` : ''}
      <div class="opps n${opps.length}">${oppHtml}</div>
      <div class="center">
        <div class="bottom-cards"><span class="lbl">底牌</span>${bottom}</div>
        ${resultHtml || `<div class="status ${myTurn ? 'my-turn' : ''}">${status}</div>`}
      </div>
      <div class="mine ${myTurn && !result ? 'turn' : ''}">
        <div class="my-act">${myTurn && !result ? '' : myAct}</div>
        <div class="controls">${controls}</div>
        <div class="hand" id="hand"></div>
        <div class="mybar"><span class="avatar sm">${esc(my.name.slice(0, 1))}</span><b>${esc(my.name)}</b> ${roleTag(my)} <span>🂠 ${my.card_count}</span> <span>${my.score} 分</span></div>
      </div>
    </div>`;

  bindTop();
  $app.querySelectorAll('[data-bid]').forEach((b) => { b.onclick = () => act('bid', { p_amount: +b.dataset.bid }); });
  const again = document.getElementById('again');
  if (again) again.onclick = () => act('start_game', {});
  const pass = document.getElementById('pass');
  if (pass) pass.onclick = () => { S.selected.clear(); act('pass_turn', {}); };
  const hint = document.getElementById('hint');
  if (hint) hint.onclick = () => doHint(last);
  const play = document.getElementById('play');
  if (play) play.onclick = () => doPlay(last);

  renderHand();
}

function selInfo() {
  const el = document.getElementById('selInfo');
  const play = document.getElementById('play');
  if (!el || !play) return;
  const room = S.st.room;
  const my = me();
  const last = room.last_play && room.last_play.seat !== my.seat ? room.last_play : null;
  const cards = [...S.selected];
  if (!cards.length) { el.textContent = ''; play.disabled = true; return; }
  const cands = R.classify(cards, room.decks);
  const ok = R.choosePlay(cards, last, room.decks);
  if (ok) { el.textContent = R.TYPE_NAMES[ok.t]; el.className = 'sel-info ok'; play.disabled = false; }
  else { el.textContent = cands.length ? '管不上' : '不是有效牌型'; el.className = 'sel-info bad'; play.disabled = true; }
}

function doHint(last) {
  if (!S.hints) { S.hints = R.hints(S.st.hand || [], last, S.st.room.decks); S.hintIdx = 0; }
  if (!S.hints.length) { toast('没有能大过上家的牌'); return; }
  const h = S.hints[S.hintIdx % S.hints.length];
  S.hintIdx++;
  S.selected = new Set(h);
  renderHand();
}

async function doPlay(last) {
  const cards = [...S.selected];
  if (!cards.length) { toast('请先选牌'); return; }
  const claim = R.choosePlay(cards, last, S.st.room.decks);
  if (!claim) { toast(R.classify(cards, S.st.room.decks).length ? '管不上' : '不是有效牌型', true); return; }
  const ok = await act('play_cards', { p_cards: cards, p_claim: claim });
  if (ok) S.selected.clear();
}

// ---------- 手牌（支持点击和滑动多选） ----------
function renderHand() {
  const box = document.getElementById('hand');
  if (!box) return;
  const cards = R.sortCards(S.st.hand || []);
  const n = cards.length;
  const cw = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--cw')) || 56;
  const W = (box.clientWidth || window.innerWidth) - 4;
  const minStep = Math.max(18, cw * 0.36);
  let rows = 1;
  while (rows < 3 && n > 1 && (W - cw) / (Math.ceil(n / rows) - 1) < minStep) rows++;
  const per = Math.max(1, Math.ceil(n / rows));
  const step = per > 1 ? Math.min(cw * 0.6, (W - cw) / (per - 1)) : cw;
  let html = '';
  for (let r = 0; r * per < n; r++) {
    html += '<div class="hand-row">' + cards.slice(r * per, (r + 1) * per)
      .map((c, i) => cardHtml(c, S.selected.has(c) ? 'sel' : '', i ? `margin-left:${(step - cw).toFixed(1)}px` : ''))
      .join('') + '</div>';
  }
  box.innerHTML = html;
  selInfo();
  bindHandDrag(box, cards);
}

function bindHandDrag(box, cards) {
  let start = null;
  let cur = null;
  let moved = false;
  const idxOf = (el) => (el && el.dataset && el.dataset.c !== undefined ? cards.indexOf(+el.dataset.c) : -1);
  const at = (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    return idxOf(el && el.closest ? el.closest('#hand .card') : null);
  };
  const paint = () => {
    const [a, b] = [Math.min(start, cur), Math.max(start, cur)];
    box.querySelectorAll('.card').forEach((el, i) => el.classList.toggle('range', i >= a && i <= b));
  };
  box.onpointerdown = (e) => {
    const i = at(e);
    if (i < 0) return;
    e.preventDefault();
    start = cur = i;
    moved = false;
    paint();
    box.setPointerCapture?.(e.pointerId);
  };
  box.onpointermove = (e) => {
    if (start === null) return;
    const i = at(e);
    if (i >= 0 && i !== cur) { cur = i; moved = true; paint(); }
  };
  const end = () => {
    if (start === null) return;
    const [a, b] = [Math.min(start, cur), Math.max(start, cur)];
    for (let i = a; i <= b; i++) {
      const c = cards[i];
      if (S.selected.has(c)) S.selected.delete(c);
      else S.selected.add(c);
    }
    start = cur = null;
    renderHand();
  };
  box.onpointerup = end;
  box.onpointercancel = () => { start = cur = null; renderHand(); };
}

main().catch((e) => {
  console.error(e);
  $app.innerHTML = `<div class="setup panel"><h2>出错了</h2><p>${esc(e.message)}</p></div>`;
});
