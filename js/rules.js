// 牌：整数 id，0..53 为一副牌，两副牌为 0..107
// 娱乐模式：房间 decks = 14，每局随机一种玩法（room.fun）
export const FUN = 14;
export const FUN_MODES = {
  six7: { name: '67 狂欢', desc: '整副牌只有 6 和 7' },
  big: { name: '神仙打架', desc: '最小的牌是 10' },
  boom: { name: '忘了洗牌', desc: '牌没洗开，炸弹满天飞' },
  open: { name: '全员透视', desc: '所有人的手牌都亮着' },
  reverse: { name: '倒反天罡', desc: '3 最大，王最小；没有特殊牌，王炸和炸弹照旧' },
  swap: { name: '乾坤大挪移', desc: '一轮打完，可能全员把手牌传给下家' },
  flash: { name: '闪电战', desc: '每人只有 7 张牌' },
  draw: { name: '不要就摸牌', desc: '每次不要，都要摸一张牌' },
  mole: { name: '暗地主', desc: '有个农民其实是地主的人，只有他和地主知道', note: '4-6 人' },
  skill: { name: '技能牌', desc: '每人随机一个技能，一局只能用一次' },
  wild: { name: '万能牌', desc: '随机一个点数，可以当 3 到 2 的任何牌；没有特殊牌' },
  taboo: { name: '禁牌令', desc: '每一轮随机禁一种牌型，禁到什么就不准出什么' },
  gift: { name: '赢家送礼', desc: '别人都不要你的牌时，可以塞一张牌给指定的人' },
};
// 技能牌。target：要选一个人；card：要先选一张自己的牌
export const SKILLS = {
  peek: { name: '透视眼', desc: '偷看一个人的全部手牌', target: true },
  skip: { name: '定身术', desc: '让下家跳过一轮' },
  swap: { name: '偷梁换柱', desc: '用你选的一张牌，换走别人随机一张', target: true, card: true },
  dump: { name: '甩锅', desc: '把你选的一张牌塞给别人', target: true, card: true },
  lead: { name: '掀桌子', desc: '不管上一手是什么，这一轮改成由你先出' },
};
// 禁牌令：可能被禁的 5 类牌
export const TABOO = { single: '单张', pair: '对子', triple: '三张和飞机', straight: '顺子和连对', bomb: '炸弹和王炸' };
// 这一局的规则：[按几副牌算, 能不能出特殊牌, 是不是反过来比大小, 哪个点数是万能牌, 这一轮禁哪类牌]。14 表示炸弹固定 4 张
export function ruleArgs(room, players) {
  const special = room.allow_special !== false;
  if (room.decks !== FUN) return [room.decks, special, false, null, null];
  const m = room.fun || 'six7';
  const decks = m === 'six7' || m === 'big' ? FUN : players === 3 ? 1 : 2;
  return [decks, special && m !== 'reverse' && m !== 'wild', m === 'reverse', m === 'wild' ? room.wild : null, (m === 'taboo' && room.taboo) || null];
}
// 点数：3..15 对应 3..2，16 小王，17 大王
export const rank = (c) => {
  const x = c % 54;
  if (x === 52) return 16;
  if (x === 53) return 17;
  return Math.floor(x / 4) + 3;
};
export const suit = (c) => (c % 54) % 4; // 0♠ 1♥ 2♣ 3♦
export const SUITS = ['♠', '♥', '♣', '♦'];
export const rankLabel = (r) =>
  ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2', 16: '小王', 17: '大王' }[r] || String(r));
export const isRed = (c) => {
  const r = rank(c);
  if (r === 17) return true;
  if (r === 16) return false;
  return suit(c) === 1 || suit(c) === 3;
};

export const TYPE_NAMES = {
  single: '单张', pair: '对子', triple: '三张', triple1: '三带一', triple2: '三带二',
  straight: '顺子', pairs: '连对', plane: '飞机', plane1: '飞机带翅膀', plane2: '飞机带翅膀',
  four2: '四带二', four22: '四带两对', bomb: '炸弹', rocket: '王炸', ak47: 'AK47',
};
const B67_NAMES = { 2: '6767', 3: '676767', 4: '67676767' };
const b67Level = (p) => p.r || (p.cards ? p.cards.length / 2 : 2);

// 牌型显示名
export const playName = (p) => {
  if (p?.t === 'custom') return p.name || '自定义';
  if (p?.t === 'b67') return B67_NAMES[b67Level(p)] || '67';
  return TYPE_NAMES[p?.t] || '';
};

// 牌型等级：等级高的直接压等级低的
// 普通牌（含 AK47、6767）0 < 炸弹 3 < 676767 4 < 王炸 5 < 67676767 6
export function power(p) {
  if (!p) return 0;
  if (p.t === 'b67') return { 3: 4, 4: 6 }[b67Level(p)] || 0;
  if (p.t === 'bomb') return 3;
  if (p.t === 'rocket') return 5;
  return 0;
}
// AK47 和 6767：能压单张、对子、三张、三带一、三带二（大小王除外），大小王能压它们
const gunRank = (p) => (p?.t === 'ak47' ? 1 : p?.t === 'b67' && b67Level(p) === 2 ? 2 : 0);
const SMALL = ['single', 'pair', 'triple', 'triple1', 'triple2'];
const isJoker = (p) => (p.t === 'single' || p.t === 'pair') && p.r >= 16;

// 禁牌令：这手牌属于哪一类（四带二、AK47、6767 不属于任何一类，不会被禁）
const KIND = { single: 'single', pair: 'pair', triple: 'triple', triple1: 'triple', triple2: 'triple', plane: 'triple', plane1: 'triple', plane2: 'triple', straight: 'straight', pairs: 'straight' };
export const kind = (p) => (power(p) ? 'bomb' : KIND[p?.t]);

// 是不是特殊牌（房间关掉特殊牌时不能出）
export const isSpecial = (p) => !!p && (p.t === 'b67' || p.t === 'ak47' || (p.t === 'pair' && p.r % 1 !== 0));

export const sortCards = (cards) =>
  [...cards].sort((a, b) => rank(b) - rank(a) || suit(a) - suit(b) || a - b);

export function counts(cards) {
  const c = new Array(18).fill(0);
  for (const x of cards) c[rank(x)]++;
  return c;
}

// 返回这组牌所有可能的牌型解释 [{t,r,n,len}]
export function classify(cards, decks, special = true, rev = false, wild = null) {
  if (wild && cards.some((x) => rank(x) === wild)) return classifyWild(cards, decks, wild);
  const L = cards.length;
  const c = counts(cards);
  const out = [];
  if (!L) return out;
  const ranks = [];
  for (let r = 3; r <= 17; r++) if (c[r]) ranks.push(r);
  const add = (t, r, n = 1) => out.push({ t, r, n, len: L });

  // 特殊牌放在最前面：同一组牌有多种解释时优先算特殊牌
  if (special) {
    // 6767 / 676767 / 67676767：k 张 6 + k 张 7
    if (ranks.length === 2 && c[6] === c[7] && c[6] >= 2 && c[6] <= 4) add('b67', c[6]);
    // AK47：A、K、4、7 各一张
    if (L === 4 && c[14] === 1 && c[13] === 1 && c[4] === 1 && c[7] === 1) add('ak47', 14);
  }

  // 王炸：一张小王 + 一张大王（几副牌都一样）；两副牌的四张王是更大的王炸
  if ((L === 2 && c[16] === 1 && c[17] === 1) ||
      (decks === 2 && L === 4 && c[16] === 2 && c[17] === 2)) add('rocket', 17);

  if (ranks.length === 1) {
    const r = ranks[0];
    if (L === 1) add('single', r);
    else if (L === 2) add('pair', r);
    else if (L === 3) add('triple', r);
    else if (L >= 4 && r <= 15 && (decks !== FUN || L === 4)) add('bomb', r);
  }

  // 自定义：一张 6 + 一张 7、一张 7 + 一张 8 也算对子，大小夹在两个对子之间
  if (special && L === 2 && c[6] === 1 && c[7] === 1) add('pair', 6.5);
  if (special && L === 2 && c[7] === 1 && c[8] === 1) add('pair', 7.5);

  const seq = (t, w, minN, per) => {
    if (L % per) return;
    const n = L / per;
    if (n < minN) return;
    for (let r = 14; r - n + 1 >= 3; r--) {
      let ok = true;
      for (let i = r - n + 1; i <= r; i++) if (c[i] !== w) { ok = false; break; }
      if (!ok) continue;
      if (t === 'plane2') {
        for (let s = 3; s <= 17; s++) if ((s < r - n + 1 || s > r) && c[s] % 2) ok = false;
        if (!ok) continue;
      }
      add(t, r, n);
    }
  };
  seq('straight', 1, 5, 1);
  seq('pairs', 2, 3, 2);
  seq('plane', 3, 2, 3);

  for (const r of ranks) {
    if (L === 4 && c[r] === 3) add('triple1', r);
    if (L === 5 && c[r] === 3 && ranks.some((s) => c[s] === 2)) add('triple2', r);
  }
  seq('plane1', 3, 2, 4);
  seq('plane2', 3, 2, 5);

  if (decks === 1) {
    for (const r of ranks) {
      if (L === 6 && c[r] === 4) add('four2', r);
      if (L === 8 && c[r] === 4 && ranks.every((s) => c[s] % 2 === 0)) add('four22', r);
    }
  }
  return out;
}

// ---------- 万能牌 ----------
const WIDTH = { single: 1, pair: 2, triple: 3, triple1: 3, triple2: 3, straight: 1, pairs: 2, plane: 3, plane1: 3, plane2: 3, four2: 4, four22: 4 };
// 普通牌各点数 c 张、万能牌 W 张，能不能凑成 (t, r, n)。能就返回每张万能牌当几点
function fitWild(c, W, t, r, n, w) {
  const lo = r - n + 1, as = [];
  for (let i = lo; i <= r; i++) {
    if (c[i] > w) return null;
    for (let k = c[i]; k < w; k++) as.push(i);
  }
  if (as.length > W || as.some((x) => x > 15)) return null; // 万能牌不能当王
  const free = [15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3].find((x) => x < lo || x > r);
  const out = [];
  for (let i = 3; i <= 17; i++) if ((i < lo || i > r) && c[i]) out.push(i);
  if (['triple2', 'plane2', 'four22'].includes(t)) {
    for (const i of out) if (c[i] % 2) as.push(i); // 单着的牌配一张万能牌凑成对
    if (as.length > W || (W - as.length) % 2 || as.some((x) => x > 15)) return null;
  } else if (!['triple1', 'plane1', 'four2'].includes(t) && (out.length || as.length < W)) return null;
  while (as.length < W) as.push(free);
  return as;
}
function classifyWild(cards, decks, wild) {
  const L = cards.length, c = counts(cards), W = c[wild];
  c[wild] = 0;
  const out = [];
  const add = (t, n, w = WIDTH[t]) => {
    const top = n > 1 ? 14 : t === 'single' || t === 'pair' || t === 'triple' ? 17 : 15;
    for (let r = top; r - n + 1 >= 3; r--) {
      const as = fitWild(c, W, t, r, n, w);
      if (as) out.push({ t, r, n, len: L, as });
    }
  };
  if (L >= 4) add('bomb', 1, L);
  if (L % 3 === 0 && L >= 6) add('plane', L / 3);
  if (L % 4 === 0 && L >= 8) add('plane1', L / 4);
  if (L % 5 === 0 && L >= 10) add('plane2', L / 5);
  if (L % 2 === 0 && L >= 6) add('pairs', L / 2);
  if (L >= 5 && L <= 12) add('straight', L);
  if (decks === 1 && L === 8) add('four22', 1);
  if (decks === 1 && L === 6) add('four2', 1);
  if (L === 5) add('triple2', 1);
  if (L === 4) add('triple1', 1);
  if (L <= 3) add(['single', 'pair', 'triple'][L - 1], 1);
  return out;
}
function hintsWild(hand, last, decks, wild) {
  const by = {};
  for (const x of sortCards(hand).reverse()) (by[rank(x)] ||= []).push(x);
  const wilds = by[wild] || [];
  delete by[wild];
  const W = wilds.length, cnt = (r) => (by[r] ? by[r].length : 0);
  const asc = Object.keys(by).map(Number).sort((a, b) => a - b);
  if (!last) return asc.length ? asc.map((r) => (r <= 15 && cnt(r) >= 4 ? by[r] : by[r].slice(0, 3))) : [wilds.slice(0, W >= 4 ? W : 3)];
  const res = [];
  const add = (cards, used, cost) => { if (used <= W) res.push({ cards: [...cards, ...wilds.slice(0, used)], cost: used * 100 + cost }); };
  const { t, n } = last, w = WIDTH[t];
  if (w && last.r < 17) {
    const top = n > 1 ? 14 : t === 'single' || t === 'pair' ? 17 : 15;
    for (let r = Math.max(last.r + 1, n + 2); r <= top; r++) {
      const body = [], lo = r - n + 1;
      let used = 0, split = 0;
      for (let i = lo; i <= r; i++) {
        const k = Math.min(cnt(i), w);
        body.push(...(by[i] || []).slice(0, k));
        used += w - k;
        if (cnt(i) > w) split++;
      }
      if (r > 15 && used) continue;
      const others = asc.filter((x) => x < lo || x > r);
      let need = { triple1: 1, plane1: n, four2: 2 }[t] || 0;
      const singles = others.flatMap((x) => by[x].map((c) => [c, cnt(x)])).sort((a, b) => a[1] - b[1] || rank(a[0]) - rank(b[0]));
      for (const [c] of singles) { if (!need) break; body.push(c); need--; }
      used += need;
      need = { triple2: 1, plane2: n, four22: 2 }[t] || 0;
      for (const x of [...others].sort((a, b) => cnt(a) - cnt(b))) for (let k = 0; k + 1 < cnt(x) && need; k += 2) { body.push(...by[x].slice(k, k + 2)); need--; }
      for (const x of others) if (need && cnt(x) % 2 && x <= 15) { body.push(by[x][cnt(x) - 1]); used++; need--; }
      used += need * 2;
      add(body, used, split * 30 + r);
    }
  }
  for (let r = 3; r <= 15; r++) {
    const size = last.t === 'bomb' ? (r > last.r ? last.len : last.len + 1) : 4;
    const k = Math.min(cnt(r), size);
    if (k || W >= size) add((by[r] || []).slice(0, k), size - k, 2000 + size * 20 + r);
  }
  if (cnt(16) && cnt(17)) add([by[16][0], by[17][0]], 0, 5000);
  if (decks === 2 && cnt(16) === 2 && cnt(17) === 2) add([...by[16], ...by[17]], 0, 5001);
  const seen = new Set();
  return res.sort((a, b) => a.cost - b.cost).map((x) => x.cards).filter((h) => {
    const key = [...h].sort().join();
    if (seen.has(key)) return false;
    seen.add(key);
    return choosePlay(h, last, decks, false, false, wild);
  });
}

// 倒反天罡：点数小的压点数大的；炸弹、王炸的等级不变
function beatsRev(a, b) {
  if (b.t === 'custom') return false;
  const pa = power(a), pb = power(b);
  if (pa !== pb) return pa > pb;
  if (a.t === 'rocket') return a.len > b.len;
  if (a.t === 'bomb' && a.len !== b.len) return a.len > b.len;
  return a.t === b.t && a.n === b.n && a.len === b.len && a.r < b.r;
}

export function beats(a, b, rev = false) {
  if (!b) return true;
  if (rev) return beatsRev(a, b);
  if (b.t === 'custom') return false; // 管理员自定义出的牌谁都管不上
  const pa = power(a), pb = power(b);
  if (pa !== pb) return pa > pb;
  if (a.t === 'bomb') return a.len > b.len || (a.len === b.len && a.r > b.r);
  const ga = gunRank(a), gb = gunRank(b);
  if (ga) return gb ? ga >= gb : SMALL.includes(b.t) && !isJoker(b); // 6767 压 AK47，同样的能互压
  if (gb) return isJoker(a);                                          // 只有大小王能压它们
  if (a.t === 'b67') return true;                                     // 同级的 676767 / 67676767 互压
  if (a.t === 'rocket') return a.len > b.len;          // 四张王压两张王
  if (a.t !== b.t || a.n !== b.n || a.len !== b.len) return false;
  // 自定义：67 可以压 67，78 可以压 78
  if (a.t === 'pair' && a.r === b.r && a.r % 1 !== 0) return true;
  return a.r > b.r;
}

// 选出一个合法且能压过 last 的牌型解释；last 为 null 表示自由出牌
export function choosePlay(cards, last, decks, special = true, rev = false, wild = null, ban = null) {
  const cands = classify(cards, decks, special, rev, wild).filter((x) => !ban || kind(x) !== ban);
  if (!last) return cands[0] || null;
  return cands.find((x) => beats(x, last, rev)) || null;
}

// 提示：返回若干组可出的牌
export function hints(hand, last, decks, special = true, rev = false, wild = null, ban = null) {
  if (ban) {
    const can = (h) => choosePlay(h, last, decks, special, rev, wild, ban);
    if (last) return hints(hand, last, decks, special, rev, wild).filter(can);
    // 自由出牌：每个点数能出几张就出几张，正好被禁就少出一张
    const by = {};
    for (const x of sortCards(hand).reverse()) (by[rank(x)] ||= []).push(x);
    return Object.keys(by).map(Number).sort((a, b) => a - b)
      .map((r) => by[r].map((_, i) => by[r].slice(0, by[r].length - i)).find(can)).filter(Boolean);
  }
  if (wild) return hintsWild(hand, last, decks, wild);
  if (rev) {
    // 先按「压最小的」找出所有同类型的牌，再留下反过来能压的；大的点数更弱，所以先出大的
    const all = hints(hand, last && { ...last, r: 2 }, decks, false);
    if (last?.t === 'bomb') all.push(...hints(hand, { ...last, r: 2, len: last.len + 1 }, decks, false));
    const isBomb = (h) => (['bomb', 'rocket'].includes(classify(h, decks, false)[0]?.t) ? 1 : 0);
    return all.filter((h) => choosePlay(h, last, decks, false, true))
      .sort((a, b) => isBomb(a) - isBomb(b) || a.length - b.length || rank(b[0]) - rank(a[0]));
  }
  const by = {};
  for (const x of sortCards(hand).reverse()) (by[rank(x)] ||= []).push(x);
  const cnt = (r) => (by[r] ? by[r].length : 0);
  const asc = Object.keys(by).map(Number).sort((a, b) => a - b);
  const res = [];

  if (!last) {
    for (const r of asc) res.push(cnt(r) >= 4 && r <= 15 ? by[r].slice(0, decks === FUN ? 4 : undefined) : by[r].slice(0, Math.min(3, cnt(r))));
    return res.filter((h) => choosePlay(h, null, decks, special));
  }

  // 按"不拆牌优先"排序候选点数
  const pick = (w, minR, exclude = []) =>
    asc.filter((r) => r > minR && cnt(r) >= w && !exclude.includes(r))
       .sort((a, b) => (cnt(a) >= 4) - (cnt(b) >= 4) || (cnt(a) > w) - (cnt(b) > w) || a - b);
  const wings = (need, w, exclude) => {
    const out = [];
    for (const r of pick(w, 2, exclude)) {
      if (r >= 16 && w === 1 && cnt(16) && cnt(17)) continue; // 不拆王炸
      out.push(...by[r].slice(0, w));
      if (out.length >= need * w) return out.slice(0, need * w);
    }
    return null;
  };

  const t = last.t;
  if (t === 'pair') {
    // 普通对子 + 自定义的 67、78 对子，按"不拆牌优先、再从小到大"排序
    const list = pick(2, last.r).map((r) => ({ v: r, split: cnt(r) >= 4 ? 2 : cnt(r) > 2 ? 1 : 0, cards: by[r].slice(0, 2) }));
    if (special && last.r <= 6.5 && cnt(6) && cnt(7)) list.push({ v: 6.5, split: cnt(6) > 1 || cnt(7) > 1 ? 1 : 0, cards: [by[6][0], by[7][0]] });
    if (special && last.r <= 7.5 && cnt(7) && cnt(8)) list.push({ v: 7.5, split: cnt(7) > 1 || cnt(8) > 1 ? 1 : 0, cards: [by[7][0], by[8][0]] });
    list.sort((a, b) => a.split - b.split || a.v - b.v);
    res.push(...list.map((x) => x.cards));
  } else if (t === 'single' || t === 'triple') {
    const w = { single: 1, triple: 3 }[t];
    for (const r of pick(w, last.r)) res.push(by[r].slice(0, w));
  } else if (t === 'triple1' || t === 'triple2') {
    const w = t === 'triple1' ? 1 : 2;
    for (const r of pick(3, last.r)) {
      const wg = wings(1, w, [r]);
      if (wg) res.push([...by[r].slice(0, 3), ...wg]);
    }
  } else if (['straight', 'pairs', 'plane', 'plane1', 'plane2'].includes(t)) {
    const w = t === 'straight' ? 1 : t === 'pairs' ? 2 : 3;
    const n = last.n;
    for (let top = last.r + 1; top <= 14; top++) {
      const body = [];
      let ok = true;
      for (let i = top - n + 1; i <= top; i++) {
        if (cnt(i) < w) { ok = false; break; }
        body.push(...by[i].slice(0, w));
      }
      if (!ok) continue;
      if (t === 'plane1' || t === 'plane2') {
        const bodyRanks = [];
        for (let i = top - n + 1; i <= top; i++) bodyRanks.push(i);
        const wg = wings(n, t === 'plane1' ? 1 : 2, bodyRanks);
        if (!wg) continue;
        body.push(...wg);
      }
      res.push(body);
    }
  }

  // 别人出了 AK47 / 6767：大小王可以压
  if (gunRank(last)) {
    for (const r of [16, 17]) if (cnt(r)) res.push([by[r][0]]);
    for (const r of [16, 17]) if (cnt(r) >= 2) res.push(by[r].slice(0, 2));
  }
  // 特殊牌：AK47、6767
  const b67 = (k) => (special && cnt(6) >= k && cnt(7) >= k ? [[...by[6].slice(0, k), ...by[7].slice(0, k)]] : []);
  if (special && cnt(14) && cnt(13) && cnt(4) && cnt(7)) res.push([by[14][0], by[13][0], by[4][0], by[7][0]]);
  res.push(...b67(2));

  // 炸弹
  const bombs = [];
  for (const r of asc) {
    if (r > 15 || cnt(r) < 4) continue;
    let size = 4;
    if (last.t === 'bomb') {
      size = r > last.r ? last.len : last.len + 1;
      if (size < 4) size = 4;
    }
    if (cnt(r) >= size && (decks !== FUN || size === 4)) bombs.push(by[r].slice(0, size));
  }
  bombs.sort((a, b) => a.length - b.length || rank(a[0]) - rank(b[0]));
  res.push(...bombs);
  res.push(...b67(3));
  if (cnt(16) && cnt(17)) res.push([by[16][0], by[17][0]]);
  if (decks === 2 && cnt(16) === 2 && cnt(17) === 2) res.push([...by[16], ...by[17]]);
  res.push(...b67(4));

  return res.filter((h) => choosePlay(h, last, decks, special));
}
