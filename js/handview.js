// 管理员「看牌」：选一个斗地主房间、一个玩家，显示他现在的手牌，每 3 秒更新。
// 点牌可以去掉，再复制 JSON，方便贴回 ddz_hands 表
import { S, esc, ICON, toast } from './app.js';

// 编号规则：每副 54 张，52 小王，53 大王，其余每 4 张一个点数（♠♥♣♦）
const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'], SUITS = ['♠', '♥', '♣', '♦'];
const info = (id) => {
  const k = id % 54;
  if (k >= 52) return { v: k, s: 0, label: k === 52 ? '小王' : '大王', suit: '', red: k === 53, joker: true };
  return { v: k >> 2, s: k % 4, label: RANKS[k >> 2], suit: SUITS[k % 4], red: k % 2 === 1 };
};
const SQL = `select r.id, r.name, r.status, r.round, r.landlord_seat, r.turn_seat,
  (select jsonb_agg(jsonb_build_object('id', p.user_id, 'name', p.name, 'seat', p.seat, 'bot', p.bot, 'cards', coalesce(to_jsonb(h.cards), '[]')) order by p.seat)
   from ddz_players p left join ddz_hands h on h.room_id = p.room_id and h.user_id = p.user_id where p.room_id = r.id) as players
  from ddz_rooms r order by r.status in ('bidding', 'playing') desc, r.updated_at desc`;
const STATE = { waiting: '等待中', bidding: '叫分中', playing: '游戏中', finished: '已打完' };
let roomId, userId, timer; // 切到别的页再回来，还是刚才选的

export function adminHand(main) {
  let rooms = null, off = new Set(), shown = '', painted = '';
  const here = () => S.view === 'admin' && S.adminTab === 'hand' && main.isConnected;
  main.innerHTML = `
    <div class="admin-head"><h1 class="serif">看牌</h1><button class="icon-btn" id="hvReload" title="刷新">${ICON.refresh}</button></div>
    <div id="hvBody"><div class="center-block"><div class="spinner"></div></div></div>`;
  const body = main.querySelector('#hvBody');
  const now = () => {
    const room = rooms.find((r) => r.id === roomId) || rooms[0];
    const ps = room?.players || [];
    return { room, ps, p: ps.find((x) => x.id === userId) || ps[0] };
  };
  const paint = () => {
    const { room, ps, p } = now();
    if (!room) { body.innerHTML = '<div class="admin-card"><div class="empty small"><p>现在没有斗地主房间</p></div></div>'; painted = ''; return; }
    // 换了人、换了局、牌变了，就把「去掉」的牌放回来
    const key = JSON.stringify([room.id, room.round, p?.id, p?.cards]);
    if (key !== shown) { shown = key; off = new Set(); }
    const cards = (p?.cards || []).map((id) => ({ id, ...info(id) })).sort((a, b) => b.v - a.v || a.s - b.s || a.id - b.id);
    const left = cards.filter((c) => !off.has(c.id));
    const live = ['bidding', 'playing'].includes(room.status);
    if (live) roomId = room.id; // 同时有几个房间在打时，不会自己跳到别的房间
    const html = `
      <div class="admin-card">
        <p class="field-label">房间</p>
        <div class="hv-pick">${rooms.map((r) => `<button type="button" data-room="${r.id}" aria-pressed="${r === room}"><b>${esc(r.name)}</b><span>${STATE[r.status] || ''} · ${(r.players || []).length} 人</span></button>`).join('')}</div>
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
    if (html !== painted) { painted = html; body.innerHTML = html; } // 没变就不动，免得点到一半被刷掉
  };
  const load = async () => {
    const { data, error } = await S.sb.rpc('hub_admin_sql', { p_sql: SQL });
    if (!here()) return;
    if (error || data?.error) {
      if (!rooms) body.innerHTML = `<div class="admin-card"><div class="empty small"><p>读取失败：${esc(error?.message || data.error)}</p></div></div>`;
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
  clearInterval(timer);
  timer = setInterval(() => { if (!here()) clearInterval(timer); else if (!document.hidden) load(); }, 3000);
  load();
}
