// 管理员「看牌」：粘贴手牌的 JSON，显示是哪些牌；点牌可以去掉，再复制新的 JSON
import { toast } from './app.js';

// 编号规则：每副 54 张，52 小王，53 大王，其余每 4 张一个点数（♠♥♣♦）
const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'], SUITS = ['♠', '♥', '♣', '♦'];
const info = (id) => {
  const k = id % 54;
  if (k >= 52) return { v: k, s: 0, label: k === 52 ? '小王' : '大王', suit: '', red: k === 53, joker: true };
  return { v: k >> 2, s: k % 4, label: RANKS[k >> 2], suit: SUITS[k % 4], red: k % 2 === 1 };
};
let saved = ''; // 切到别的页再回来，还是刚才那副牌

export function adminHand(main) {
  let ids = [], off = new Set(), quoted = true;
  main.innerHTML = `
    <div class="admin-head"><h1 class="serif">看牌</h1></div>
    <div class="admin-card hv">
      <p class="muted small">把 <code>ddz_hands</code> 表里的 cards 粘贴进来，就能看到是哪些牌。</p>
      <textarea id="hvIn" rows="4" spellcheck="false" placeholder='比如 ["39", "51"]' aria-label="手牌 JSON"></textarea>
      <div id="hvOut" hidden>
        <div class="hv-bar"><b id="hvCount"></b><span class="muted small">点一张牌可以去掉它，再点一次放回来</span>
          <button class="btn sm" id="hvReset">全部放回</button><button class="btn sm primary" id="hvCopy">复制 JSON</button></div>
        <p class="hv-warn" id="hvWarn"></p>
        <div class="hv-hand" id="hvHand"></div>
        <p class="hv-text" id="hvText"></p>
      </div>
    </div>`;
  const $ = (id) => main.querySelector('#' + id);
  const left = () => ids.filter((_, i) => !off.has(i));
  const draw = () => {
    $('hvOut').hidden = !ids.length;
    const list = ids.map((id, i) => ({ id, i, ...info(id) })).sort((a, b) => b.v - a.v || a.s - b.s || a.id - b.id);
    $('hvHand').innerHTML = list.map((c) => `<button type="button" data-i="${c.i}" aria-pressed="${!off.has(c.i)}" class="hv-card${c.red ? ' red' : ''}${c.joker ? ' joker' : ''}${off.has(c.i) ? ' off' : ''}" title="${c.suit}${c.label}，编号 ${c.id}"><span>${c.joker ? [...c.label].join('<br>') : `${c.label}<br>${c.suit}`}</span><s>${c.id}</s></button>`).join('');
    $('hvCount').textContent = `${left().length} 张`;
    $('hvText').textContent = list.filter((c) => !off.has(c.i)).map((c) => c.suit + c.label).join('  ') || '没有牌了';
    const dup = [...new Set(ids.filter((c, i) => ids.indexOf(c) !== i))], bad = [...new Set(ids.filter((c) => c > 107))];
    $('hvWarn').textContent = [dup.length && `编号重复了：${dup.join('、')}，同一张牌不能出现两次`, bad.length && `没有这些编号：${bad.join('、')}，最大是 107`].filter(Boolean).join('。');
    $('hvReset').disabled = !off.size;
  };
  const read = () => {
    saved = $('hvIn').value;
    ids = (saved.match(/\d+/g) || []).map(Number);
    quoted = !ids.length || /["'“”]/.test(saved); // 粘贴进来是什么格式，复制出去还是什么格式
    off = new Set();
    draw();
  };
  $('hvIn').value = saved;
  $('hvIn').oninput = read;
  $('hvReset').onclick = () => { off.clear(); draw(); };
  $('hvHand').onclick = (e) => {
    const i = e.target.closest('[data-i]')?.dataset.i;
    if (i === undefined) return;
    if (!off.delete(+i)) off.add(+i);
    draw();
  };
  $('hvCopy').onclick = async () => {
    const json = JSON.stringify(left().map((c) => (quoted ? String(c) : c)));
    try { await navigator.clipboard.writeText(json); toast('已复制'); } catch { prompt('复制这段：', json); }
  };
  read();
}
