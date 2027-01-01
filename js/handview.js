// 管理员「看牌」，每 3 秒更新。斗地主：选房间、选玩家，显示他现在的手牌，点牌可以去掉再复制 JSON，方便贴回 ddz_hands 表。
// 狼人杀、谁是卧底：选房间，显示每个人的身份和词
import { S, esc, ICON, toast } from './app.js';
import { ROLES } from './lls.js';

// 编号规则：每副 54 张，52 小王，53 大王，其余每 4 张一个点数（♠♥♣♦）
const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'], SUITS = ['♠', '♥', '♣', '♦'];
const info = (id) => {
  const k = id % 54;
  if (k >= 52) return { v: k, s: 0, label: k === 52 ? '小王' : '大王', suit: '', red: k === 53, joker: true };
  return { v: k >> 2, s: k % 4, label: RANKS[k >> 2], suit: SUITS[k % 4], red: k % 2 === 1 };
};
const seats = (t, extra) => `select r.id, r.name, r.status, r.round, r.day, r.phase${t === 'spy' ? ", s.data->>'civ' as civ, s.data->>'spy' as spy" : ''},
  (select jsonb_agg(jsonb_build_object('id', p.user_id, 'name', p.name, 'seat', p.seat, 'alive', p.alive, 'role', x.role${extra}) order by p.seat)
   from ${t}_players p left join ${t}_roles x on x.room_id = p.room_id and x.user_id = p.user_id where p.room_id = r.id) as players
  from ${t}_rooms r${t === 'spy' ? ' left join spy_secret s on s.room_id = r.id' : ''} order by r.status = 'playing' desc, r.updated_at desc`;
const SQL = { lls: seats('lls', ''), spy: seats('spy', ", 'word', x.word"), ddz: `select r.id, r.name, r.status, r.round, r.landlord_seat, r.turn_seat,
  (select jsonb_agg(jsonb_build_object('id', p.user_id, 'name', p.name, 'seat', p.seat, 'bot', p.bot, 'cards', coalesce(to_jsonb(h.cards), '[]')) order by p.seat)
   from ddz_players p left join ddz_hands h on h.room_id = p.room_id and h.user_id = p.user_id where p.room_id = r.id) as players
  from ddz_rooms r order by r.status in ('bidding', 'playing') desc, r.updated_at desc` };
const GAMES = { ddz: '斗地主', lls: '狼人杀', spy: '谁是卧底' };
const SPY = { civ: '平民', spy: '卧底', blank: '白板' };
const STATE = { waiting: '等待中', bidding: '叫分中', playing: '游戏中', finished: '已打完' };
let game = 'ddz', roomId, userId, timer; // 切到别的页再回来，还是刚才选的

export function adminHand(main) {
  let rooms = null, off = new Set(), shown = '', painted = '';
  const here = () => S.view === 'admin' && S.adminTab === 'hand' && main.isConnected;
  main.innerHTML = `
    <div class="admin-head"><h1 class="serif">看牌</h1><button class="icon-btn" id="hvReload" title="刷新">${ICON.refresh}</button></div>
    <div class="hv-pick hv-games">${Object.entries(GAMES).map(([k, n]) => `<button type="button" data-game="${k}" aria-pressed="${k === game}"><b>${n}</b></button>`).join('')}</div>
    <div id="hvBody"><div class="center-block"><div class="spinner"></div></div></div>`;
  const body = main.querySelector('#hvBody');
  const now = () => {
    const room = rooms.find((r) => r.id === roomId) || rooms[0];
    const ps = room?.players || [];
    return { room, ps, p: ps.find((x) => x.id === userId) || ps[0] };
  };
  const put = (html) => { if (html !== painted) { painted = html; body.innerHTML = html; } }; // 没变就不动，免得点到一半被刷掉
  const roomPick = (room) => `
        <p class="field-label">房间</p>
        <div class="hv-pick">${rooms.map((r) => `<button type="button" data-room="${r.id}" aria-pressed="${r === room}"><b>${esc(r.name)}</b><span>${STATE[r.status] || ''} · ${(r.players || []).length} 人</span></button>`).join('')}</div>`;
  // 狼人杀、谁是卧底：一个房间里所有人的身份
  const paintRoles = (room, ps) => {
    if (room.status === 'playing') roomId = room.id;
    const dealt = room.status !== 'waiting' && ps.some((p) => p.role);
    const list = ps.map((p) => {
      const r = game === 'lls' ? ROLES[p.role] : p.role && { name: SPY[p.role] };
      const bad = game === 'lls' ? p.role === 'wolf' : p.role && p.role !== 'civ';
      return `<li class="${bad ? 'bad' : ''}${p.alive ? '' : ' out'}"><i>${p.seat + 1}</i><div><b>${esc(p.name)}</b>${p.alive ? '' : '<span>已出局</span>'}</div>
        ${game === 'spy' && p.role ? `<strong>${p.word ? esc(p.word) : '没有词'}</strong>` : ''}<em>${r ? `${r.icon || ''} ${r.name}` : '这局没参加'}</em></li>`;
    }).join('');
    put(`
      <div class="admin-card">${roomPick(room)}</div>
      <div class="admin-card">
        ${dealt ? `<div class="hv-bar"><b>${room.status === 'finished' ? '上一局的身份' : `第 ${Math.max(1, room.day)} ${game === 'spy' ? '轮' : ['night', 'witch'].includes(room.phase) ? '夜' : '天'}，还剩 ${ps.filter((p) => p.alive && p.role).length} 人`}</b>${game === 'spy' ? `<span class="hv-words">平民的词 <b>${esc(room.civ)}</b>　卧底的词 <b>${esc(room.spy)}</b></span>` : ''}</div>
        <ul class="hv-roles">${list}</ul>` : `<div class="empty small"><p>还没开始，开局以后才有身份</p></div>`}
      </div>`);
  };
  const paint = () => {
    const { room, ps, p } = now();
    if (!room) { put(`<div class="admin-card"><div class="empty small"><p>现在没有${GAMES[game]}房间</p></div></div>`); return; }
    if (game !== 'ddz') { paintRoles(room, ps); return; }
    // 换了人、换了局、牌变了，就把「去掉」的牌放回来
    const key = JSON.stringify([room.id, room.round, p?.id, p?.cards]);
    if (key !== shown) { shown = key; off = new Set(); }
    const cards = (p?.cards || []).map((id) => ({ id, ...info(id) })).sort((a, b) => b.v - a.v || a.s - b.s || a.id - b.id);
    const left = cards.filter((c) => !off.has(c.id));
    const live = ['bidding', 'playing'].includes(room.status);
    if (live) roomId = room.id; // 同时有几个房间在打时，不会自己跳到别的房间
    const html = `
      <div class="admin-card">${roomPick(room)}
        <p class="field-label">玩家</p>
        <div class="hv-pick">${ps.map((x) => `<button type="button" data-user="${x.id}" aria-pressed="${x === p}"><b>${esc(x.name)}</b><span>${[room.landlord_seat === x.seat && '地主', x.bot && '机器人', `${x.cards.length} 张`, live && room.turn_seat === x.seat && (room.status === 'bidding' ? '该叫分了' : '该出牌了')].filter(Boolean).join(' · ')}</span></button>`).join('') || '<span class="muted small">房间里没有人</span>'}</div>
      </div>
      ${p ? `<div class="admin-card">
        ${cards.length ? `
        <div class="hv-bar"><b>${esc(p.name)}的手牌，${left.length} 张</b><span class="muted small">点一张牌可以去掉它再复制，不会改动真的牌</span>
          <button class="btn sm" data-hv="reset" ${off.size ? '' : 'disabled'}>全部放回</button><button class="btn sm" data-hv="copy">复制 JSON</button></div>
        <div class="hv-hand">${cards.map((c) => `<button type="button" data-c="${c.id}" aria-pressed="${!off.has(c.id)}" class="hv-card${c.red ? ' red' : ''}${c.joker ? ' joker' : ''}${off.has(c.id) ? ' off' : ''}" title="${c.suit}${c.label}，编号 ${c.id}"><span>${c.joker ? [...c.label].join('<br>') : `${c.label}<br>${c.suit}`}</span><s>${c.id}</s></button>`).join('')}</div>`
    : `<div class="empty small"><p>${room.status === 'waiting' ? '还没发牌' : '手里没有牌了'}</p></div>`}
      </div>` : ''}`;
    put(html);
  };
  const load = async () => {
    const g = game;
    const { data, error } = await S.sb.rpc('hub_admin_sql', { p_sql: SQL[g] });
    if (!here() || g !== game) return;
    if (error || data?.error) {
      if (!rooms) body.innerHTML = `<div class="admin-card"><div class="empty small"><p>${/spy_\w+" does not exist/.test(error?.message || data.error) ? '数据库里还没有谁是卧底，先运行新的 SQL' : `读取失败：${esc(error?.message || data.error)}`}</p></div></div>`;
      return;
    }
    rooms = data.rows || [];
    paint();
  };
  body.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.room) { roomId = d.room; userId = null; } else if (d.user) { roomId = now().room.id; userId = d.user; } else if (d.c) { if (!off.delete(+d.c)) off.add(+d.c); } else if (d.hv === 'reset') off.clear();
    else if (d.hv === 'copy') {
      const json = JSON.stringify(now().p.cards.filter((c) => !off.has(c)).map(String));
      try { await navigator.clipboard.writeText(json); toast('已复制'); } catch { prompt('复制这段：', json); }
      return;
    }
    paint();
    if (d.room || d.user) load();
  };
  main.querySelector('#hvReload').onclick = load;
  main.querySelectorAll('[data-game]').forEach((b) => {
    b.onclick = () => {
      if (b.dataset.game === game) return;
      game = b.dataset.game; roomId = userId = null; rooms = null; painted = '';
      main.querySelectorAll('[data-game]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      body.innerHTML = '<div class="center-block"><div class="spinner"></div></div>';
      load();
    };
  });
  clearInterval(timer);
  timer = setInterval(() => { if (!here()) clearInterval(timer); else if (!document.hidden) load(); }, 3000);
  load();
}
