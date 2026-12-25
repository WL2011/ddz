// 炸弹特效（欢乐豆商店）
// 每个特效都是「给一个时间，画出那一帧」：牌桌上播放、商店里的静止图、商店里循环播放，用的是同一份画。
// 全部平涂：墨线加几种哑光颜色，不用渐变和发光

const INK = '#37342E', PAPER = '#FAF9F5', CREAM = '#EDE7DA', WHITE = '#FFFFFF';
const TERRA = '#D97757', PEACH = '#E08F70', SAGE = '#A9BFA6', BLUE = '#A7BDD4', BLUSH = '#F0CDBD';
const TAU = Math.PI * 2;

// ---------- 时间和曲线 ----------
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const seg = (t, a, b) => clamp((t - a) / (b - a)); // t 走到 a、b 之间的几成
const mix = (a, b, p) => a + (b - a) * p;
const out3 = (x) => 1 - (1 - x) ** 3;
const out5 = (x) => 1 - (1 - x) ** 5;
const in3 = (x) => x ** 3;
const io = (x) => (x < .5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2);
const back = (x) => 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2; // 冲过头再回来
const inBack = (x) => 2.7 * x ** 3 - 1.7 * x ** 2; // 先往回缩一下再走
const rng = (seed) => () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ---------- 画图小工具 ----------
const P = (d) => new Path2D(d);
const polar = (r, n = 160) => {
  const p = new Path2D();
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU, v = r(a); p.lineTo(Math.cos(a) * v, Math.sin(a) * v); }
  p.closePath();
  return p;
};
// 圆角的星形（太阳）：顶点一长一短，中间用曲线带过去
const softStar = (n, r2) => {
  const v = Array.from({ length: n * 2 }, (_, i) => { const a = (i / n) * Math.PI, r = i % 2 ? r2 : 1.18; return [Math.cos(a) * r, Math.sin(a) * r]; });
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], p = new Path2D();
  p.moveTo(...mid(v[v.length - 1], v[0]));
  v.forEach((q, i) => p.quadraticCurveTo(...q, ...mid(q, v[(i + 1) % v.length])));
  p.closePath();
  return p;
};
const DISC = polar(() => 1, 48), COOKIE = polar((a) => 1 + .075 * Math.cos(a * 10)), CLOVER = polar((a) => 1 + .15 * Math.cos(a * 4)), SUN = softStar(12, .82);
const HALF = P('M-1 .42A1 1 0 0 1 1 .42Z'), TRI = P('M0 -1L.95 .72L-.95 .72Z'), SQUARE = P('M-.8 -.8H.8V.8H-.8Z'), ARCH = P('M-.8 .9V-.1A.8 .8 0 0 1 .8 -.1V.9H.28V-.05A.28 .28 0 0 0 -.28 -.05V.9Z');

// 移到 (x, y)、转 rot、放大 s，画完还原
const put = (c, x, y, s, rot, f, sy = s) => { c.save(); c.translate(x, y); if (rot) c.rotate(rot); c.scale(s, sy); f(); c.restore(); };
const fill = (c, p, color) => { c.fillStyle = color; c.fill(p); };
const line = (c, p, w, color = INK) => { c.strokeStyle = color; c.lineWidth = w; c.stroke(p); };
const shape = (c, p, x, y, r, rot, color, sy = r) => { if (Math.abs(r) > .1 && Math.abs(sy) > .01) put(c, x, y, r, rot, () => fill(c, p, color), sy); };
// 手写大字：纸色描边，压在什么上面都看得清
const word = (c, s, x, y, size, rot, color = INK) => {
  if (size < 1) return;
  c.save();
  c.translate(x, y); c.rotate(rot);
  c.font = `900 ${size}px "PingFang SC","HarmonyOS Sans SC","Microsoft YaHei","Noto Sans SC",sans-serif`;
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.strokeStyle = PAPER; c.lineWidth = size * .24; c.strokeText(s, 0, 0);
  c.fillStyle = color; c.fillText(s, 0, 0);
  c.restore();
};
// 只在桌子范围里画
const onTable = (c, { box }, f) => { c.save(); c.beginPath(); c.roundRect(box.x, box.y, box.w, box.h, box.r); c.clip(); f(); c.restore(); };
const reach = ({ box, x, y }) => Math.max(Math.hypot(x - box.x, y - box.y), Math.hypot(box.x + box.w - x, y - box.y), Math.hypot(x - box.x, box.y + box.h - y), Math.hypot(box.x + box.w - x, box.y + box.h - y));

// ---------- 色块：剪纸 ----------
// 正反两面颜色不一样，翻起来才像纸
const PAPERS = [[TERRA, BLUSH], [PEACH, TERRA], [SAGE, '#CBD8C8'], [BLUE, '#CBD9E7'], [BLUSH, PEACH], [INK, '#6D685E']];
function confetti(c, t, e) {
  const { x, y, u, k, night } = e;
  const bits = e.m.bits ||= Array.from({ length: e.big ? 88 : 58 }, (_, i) => {
    const r = e.rand, a = r() * TAU, v = mix(46, 215, r() ** .8);
    return { a, v, s: i % 9 ? mix(1.7, 3.7, r()) : mix(4.4, 6.2, r()), p: [DISC, HALF, TRI, COOKIE, SQUARE, HALF, ARCH, COOKIE, TRI][i % 9], col: PAPERS[i % 11 ? i % 5 : 5], r0: r() * TAU, w: mix(-3.2, 3.2, r()), f0: r() * TAU, f: mix(5, 12, r()), ph: r() * TAU, end: mix(1080, 1420, r()) };
  });
  const pop = back(seg(t, 0, 120)) * (1 - in3(seg(t, 130, 270)));
  shape(c, SUN, x, y, 19 * u * k * pop, t / 600, BLUSH);
  shape(c, COOKIE, x, y, 13 * u * k * pop, -t / 500, TERRA);
  const s = Math.max(0, t - 40) / 1000;
  if (!s) return;
  const go = (1 - Math.exp(-4.3 * s)) / 4.3;
  for (const b of bits) {
    const live = 1 - inBack(seg(t, b.end, b.end + 230));
    if (live <= 0) continue;
    const d = b.v * go * u * k, px = x + Math.cos(b.a) * d + Math.sin(s * 5.5 + b.ph) * 2.2 * u * Math.min(1, s * 1.6), py = y + Math.sin(b.a) * d * .86 - 5 * u * Math.min(1, s * 5) + 24 * u * s ** 1.7;
    const flip = Math.cos(b.f0 + b.f * s), size = b.s * u * live * Math.min(1, t / 110), rot = b.r0 + b.w * s;
    const [front, rear] = b.col[0] === INK && night ? [CREAM, '#BDB6A6'] : b.col;
    c.globalAlpha = .1;
    shape(c, b.p, px + .35 * u, py + .8 * u, size, rot, '#14120E', size * flip); // 落在桌上的影子
    c.globalAlpha = 1;
    shape(c, b.p, px, py, size, rot, flip > 0 ? front : rear, size * flip);
  }
}

// ---------- 色块：色块爆开 ----------
const WAVES = [[COOKIE, BLUSH], [CLOVER, BLUE], [SUN, PEACH], [COOKIE, SAGE]];
function blocks(c, t, e) {
  const { x, y, u, k } = e, far = reach(e) * 1.2;
  const hole = far * io(seg(t, 470, 1130));
  onTable(c, e, () => {
    if (hole >= far) return;
    WAVES.forEach(([p, col], i) => {
      const q = seg(t, i * 115, i * 115 + 620);
      if (q) shape(c, p, x, y, mix(0, far, out3(q) * .9 + q * .1), .35 * i + out3(q) * (i % 2 ? -.9 : .9), col);
    });
    if (hole) { c.globalCompositeOperation = 'destination-out'; shape(c, CLOVER, x, y, hole, t / 900, '#000'); c.globalCompositeOperation = 'source-over'; }
  });
  const bits = e.m.bits ||= Array.from({ length: e.big ? 20 : 13 }, (_, i, r = e.rand) => ({ a: (i + r() * .7) / (e.big ? 20 : 13) * TAU, d: mix(24, 46, r()), s: mix(1.6, 3.6, r()), p: [COOKIE, CLOVER, SUN, DISC][i % 4], col: [TERRA, BLUE, SAGE, BLUSH, PEACH][i % 5], w: mix(-4, 4, r()), at: r() * 160 }));
  for (const b of bits) {
    const q = seg(t, 60 + b.at, 760 + b.at), sz = back(seg(t, 60 + b.at, 240 + b.at)) * (1 - inBack(seg(t, 720 + b.at, 1000 + b.at)));
    shape(c, b.p, x + Math.cos(b.a) * b.d * u * k * out3(q), y + Math.sin(b.a) * b.d * u * k * out3(q), b.s * u * Math.max(0, sz), b.w * q, b.col);
  }
}

// ---------- 细线：涂鸦爆炸 ----------
const STAR5 = (() => { const p = new Path2D(); for (let i = 0; i <= 5; i++) { const a = -Math.PI / 2 + (i * 4 * Math.PI) / 5; p.lineTo(Math.cos(a), Math.sin(a)); } return p; })(); // 一笔画的五角星
const LETTERS = [ // BOOM！一笔一笔写的
  [P('M2 1C1 11 1 21 2 32M1 2C17 -2 19 14 3 15C23 13 24 33 2 32'), 26], [P('M13 1C-2 1 -3 32 12 32C27 32 27 1 11 2'), 28], [P('M13 0C-2 2 -2 32 13 32C28 31 26 0 12 1'), 28],
  [P('M1 33C3 22 4 11 5 1C9 9 12 15 15 20C18 14 22 8 25 0C26 11 28 22 29 32'), 34], [P('M5 0C5 8 4 14 3 21M2 31L2.500 31.500'), 8]];
function scribble(c, t, e) {
  const { x, y, u, k } = e, f = Math.floor(t / 125), z = u * k, r = rng(900 + f); // 每秒抖 8 次
  const grow = back(seg(t, 70, 230)) * (1 - inBack(seg(t, 880, 1080)));
  const fixed = e.m.fix ||= { spikes: Array.from({ length: 30 }, (_, i) => (i % 2 ? mix(16, 19, e.rand()) : mix(27, 36, e.rand()))), stars: Array.from({ length: 7 }, (_, i) => ({ a: (i + e.rand() * .5) / 7 * TAU, d: mix(34, 48, e.rand()), s: mix(2, 3.6, e.rand()), w: mix(-4, 4, e.rand()) })), curls: Array.from({ length: 5 }, (_, i) => ({ a: (i + .4) / 5 * TAU + e.rand() * .4, d: mix(30, 40, e.rand()), s: mix(3.4, 5, e.rand()) })) };
  const pen = Math.max(2.2, .42 * z);
  // 往外甩的短线
  const fly = seg(t, 90, 620);
  if (fly && fly < 1) for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU + (r() - .5) * .08, r0 = mix(20, 46, out3(fly)) * z * (i % 2 ? 1 : .92), len = (i % 2 ? 5 : 9) * z * (1 - fly) ** .7;
    c.strokeStyle = e.line; c.lineWidth = pen; c.beginPath(); c.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0 * .82); c.lineTo(x + Math.cos(a) * (r0 + len), y + Math.sin(a) * (r0 + len) * .82); c.stroke();
  }
  // 冒烟的小卷
  for (const s of fixed.curls) {
    const q = seg(t, 260, 760), gone = seg(t, 860, 1240), p = new Path2D(), n = 26;
    if (!q || gone >= 1) continue;
    for (let i = Math.floor(n * gone); i <= n * q; i++) { const a = i * .36, d = .16 + i * .036; p.lineTo(Math.cos(a) * d, Math.sin(a) * d); }
    put(c, x + Math.cos(s.a) * s.d * z, y + Math.sin(s.a) * s.d * z * .82 - 3 * z * q, s.s * z * 1.1, s.a + (r() - .5) * .16, () => line(c, p, pen / (s.s * z * 1.1), e.line));
  }
  // 先是一团乱线，再炸成一个大爆炸框
  if (t < 200) {
    const p = new Path2D(), n = 60 * seg(t, 0, 110);
    for (let i = 0; i < n; i++) { const a = i * 2.3 + r(), d = (3 + r() * 6) * z * out3(seg(t, 0, 130)); p.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d * .8); }
    line(c, p, pen, e.line);
  }
  if (grow > .02) {
    const ring = (m, off) => { const p = new Path2D(); fixed.spikes.forEach((d, i) => { const a = (i / 30) * TAU + (r() - .5) * .05, q = d * m * z * grow + (r() - .5) * 1.4 * z; p.lineTo(x + Math.cos(a) * q + off, y + Math.sin(a) * q * .8 + off); }); p.closePath(); return p; };
    const outer = ring(1, 0);
    fill(c, outer, PAPER); line(c, outer, pen * 1.15); line(c, ring(1.015, .3 * z), pen * .5);
    line(c, ring(.74, 0), pen * .9, TERRA);
    // 中间打底的斜线
    const h = new Path2D(), n = 26 * seg(t, 170, 420);
    for (let i = 0; i < n; i++) { const px = mix(-13, 13, i / 25), hh = Math.sqrt(1 - (px / 15) ** 2) * 6.4; h.lineTo(x + (px + (i % 2 ? 2 : -2) + r()) * z * grow, y + (i % 2 ? -hh : hh) * z * grow); }
    line(c, h, pen * .8, BLUSH);
    let lx = -62;
    LETTERS.forEach(([p, w], i) => {
      const q = back(seg(t, 190 + i * 45, 330 + i * 45)) * grow, s = .235 * z;
      if (q > .02) put(c, x + (lx + w / 2) * s * Math.min(1, grow), y, s * q, (r() - .5) * .09 + [-.1, .05, -.04, .06, .12][i], () => { c.translate(-w / 2, -16); line(c, p, 7.5); });
      lx += w;
    });
  }
  for (const s of fixed.stars) {
    const q = seg(t, 130, 900), sz = back(seg(t, 130, 300)) * (1 - in3(seg(t, 900, 1200)));
    if (sz > .02) put(c, x + Math.cos(s.a) * mix(16, s.d, out3(q)) * z, y + Math.sin(s.a) * mix(16, s.d, out3(q)) * z * .82, s.s * z * sz, s.w * out3(q) + (r() - .5) * .2, () => line(c, STAR5, pen / (s.s * z * sz), e.line));
  }
}

// ---------- 细线：涟漪 ----------
function ripple(c, t, e) {
  const { x, y, u, k } = e, far = reach(e), step = Math.max(6.4 * u, far / 11), n = Math.ceil(far / step) + 1;
  // 一根秒针扫一圈，扫过的地方线就收掉
  const sweep = io(seg(t, 430, 1330)), from = -Math.PI / 2 + sweep * TAU, to = -Math.PI / 2 + TAU;
  const thin = Math.max(1, .15 * u), red = e.big ? [3, 6] : [3];
  onTable(c, e, () => {
    for (let i = 1; i <= n; i++) {
      const q = out5(seg(t, 40 + i * 26, 520 + i * 26));
      if (!q || sweep >= 1) continue;
      const r = i * step * q, hot = red.includes(i);
      c.strokeStyle = hot ? TERRA : e.line; c.globalAlpha = hot ? 1 : i % 2 ? .75 : .34; c.lineWidth = hot ? thin * 3 : thin * (i % 2 ? 1.25 : 1);
      c.beginPath(); c.arc(x, y, r, from, to); c.stroke();
      if (i === 2 || i === 5 || i === 8) { // 三圈刻度
        const m = i === 2 ? 60 : i === 5 ? 120 : 180;
        c.globalAlpha = .8; c.strokeStyle = e.line;
        for (let j = Math.ceil(sweep * m); j < m; j++) {
          const a = -Math.PI / 2 + (j / m) * TAU, long = j % 5 === 0, l = (long ? 2.2 : 1.1) * u * q;
          c.lineWidth = long ? thin * 1.7 : thin; c.beginPath(); c.moveTo(x + Math.cos(a) * (r + .7 * u), y + Math.sin(a) * (r + .7 * u)); c.lineTo(x + Math.cos(a) * (r + .7 * u + l), y + Math.sin(a) * (r + .7 * u + l)); c.stroke();
        }
      }
    }
    c.globalAlpha = 1;
    const len = far * out3(seg(t, 300, 520)) * (1 - in3(seg(t, 1290, 1470)));
    if (len > 1) { c.strokeStyle = TERRA; c.lineWidth = thin * 2.4; c.beginPath(); c.moveTo(x - Math.cos(from) * Math.min(len, 5 * u), y - Math.sin(from) * Math.min(len, 5 * u)); c.lineTo(x + Math.cos(from) * len, y + Math.sin(from) * len); c.stroke(); }
  });
  // 起爆的那一下：实心点弹开，最后收成秒针的轴
  const dot = t < 330 ? mix(0, 6.4, back(seg(t, 0, 110))) * (1 - .74 * io(seg(t, 130, 320))) : 1.66 * (1 - inBack(seg(t, 1290, 1480)));
  shape(c, DISC, x, y, dot * u * k, 0, t < 330 ? e.line : TERRA);
}

// ---------- 小家伙：猫一巴掌 ----------
// 爪子朝下伸过来，长度单位是 1/10 个爪子宽
const PAW_TOP = P('M-6 -90V-9C-10.500 -7 -11.500 -1 -9.500 3.500C-9 7.500 -5.600 8.600 -3.600 6.800C-2.200 9.400 2.200 9.400 3.600 6.800C5.600 8.600 9 7.500 9.500 3.500C11.500 -1 10.500 -7 6 -9V-90Z');
const PAW_LINES = P('M-3.600 6.600V2.600M3.600 6.600V2.600');
const PRINT = [P('M0 -.5C2.600 -.5 6 3.200 6 5.800C6 7.800 4.300 8.700 2.600 8.300C1.400 8 .9 7.800 0 7.800C-.9 7.800 -1.400 8 -2.600 8.300C-4.300 8.700 -6 7.800 -6 5.800C-6 3.200 -2.600 -.5 0 -.5Z')];
[[-6.700, -1.200, -.4], [-2.600, -5, -.1], [2.600, -5, .1], [6.700, -1.200, .4]].forEach(([a, b, r]) => { const q = new Path2D(); q.ellipse(a, b, 1.900, 2.700, r, 0, TAU); PRINT.push(q); });
function paw(c, t, e) {
  const { x, y, u, k, night } = e, z = 1.7 * u * k, HIT = 560;
  // 印子：爪子收走以后慢慢淡掉
  const print = seg(t, HIT, HIT + 10) * (1 - seg(t, 1500, 1900));
  if (print) { c.globalAlpha = print * .85; put(c, x, y, z * 1.05, .1, () => PRINT.forEach((q) => fill(c, q, night ? '#5A5A62' : INK))); c.globalAlpha = 1; }
  const q = seg(t, HIT, HIT + 420);
  if (q && q < 1) {
    for (let i = 0; i < 9; i++) { // 拍起来的灰
      const a = (i / 9) * TAU + .3, d = mix(9, 23, out3(q)) * z, r = (i % 2 ? 2.300 : 3.200) * z * Math.sin(Math.min(1, q * 1.15) * Math.PI);
      if (r > .5) { shape(c, DISC, x + Math.cos(a) * d, y + Math.sin(a) * d * .72, r + .35 * u, 0, INK); shape(c, DISC, x + Math.cos(a) * d, y + Math.sin(a) * d * .72, r, 0, i % 3 ? PAPER : BLUSH); }
    }
    c.strokeStyle = e.line; c.lineWidth = Math.max(2, .5 * u); c.beginPath();
    for (let i = 0; i < 14; i++) { const a = (i / 14) * TAU, d = mix(14, 32, out3(q)) * z, l = 5 * z * (1 - q); c.moveTo(x + Math.cos(a) * d, y + Math.sin(a) * d * .8); c.lineTo(x + Math.cos(a) * (d + l), y + Math.sin(a) * (d + l) * .8); }
    c.stroke();
  }
  // 伸过来 → 举着瞄准，晃两下 → 拍 → 按住 → 收回去
  const top = y + 60 * z, inn = back(seg(t, 0, 260)), aim = seg(t, 260, 440), lift = 26 + 7 * io(seg(t, 440, 500)), slam = in3(seg(t, 500, HIT)), away = inBack(seg(t, 1000, 1330));
  const py = y - lift * z * (1 - slam) - top * (1 - inn) - top * Math.max(-.05, away), px = x + Math.sin(aim * TAU * 1.5) * 3 * z * (1 - slam);
  const squash = t < HIT ? 0 : (1 - out3(seg(t, HIT, HIT + 230))) * .32;
  if (t > 1340) return void (print && 0);
  c.save(); c.translate(px, py); c.rotate(.16 * (1 - slam) + .06); c.scale(z * (1 + squash), z * (1 - squash * .7));
  if (night) line(c, PAW_TOP, 1.1, CREAM);
  fill(c, PAW_TOP, INK); line(c, PAW_LINES, .75, night ? CREAM : '#8B8576');
  c.restore();
  const w = back(seg(t, HIT + 20, HIT + 170)) * (1 - inBack(seg(t, 1080, 1260)));
  if (w > .02) word(c, '啪！', x + 19 * z, y - 13 * z, 8.500 * z * w, .16, TERRA);
}

// ---------- 小家伙：大鹅冲锋 ----------
const G_BODY = P('M-19 -2C-15 -3 -11 0 -6 -.5C1 -1 5 -4 6 -10C6.800 -16.500 11 -20 15.500 -19C19.800 -18 20.800 -13.500 19 -9.500C16.500 -5 14.800 -2 14.500 3C14 12 7 16.500 -2 16.500C-12 16.500 -18 11.500 -18.700 5C-19 2.500 -20.500 0 -19 -2Z'), G_WING = P('M-10 5C-6.500 10.500 1 10.500 5 5');
const G_BEAK = P('M19.500 -15.800L29.500 -12L19.300 -9.600Z'), G_OPEN = P('M19 -17.500L29.500 -17.500L20.500 -13L27.500 -7.500L18.500 -9.500Z');
const FEATHER = P('M0 -5C3 -2 3 3 0 5C-3 3 -3 -2 0 -5Z');
function gooseRun(c, x, y, s, t, seed, honk, night) {
  const step = t / 62 + seed;
  c.save(); c.translate(x, y - Math.abs(Math.sin(step)) * 3.500 * s); c.scale(s, s); c.rotate(-.1 + Math.sin(step) * .07);
  c.strokeStyle = PEACH; c.lineWidth = 2.600;
  for (const d of [0, Math.PI]) { const a = Math.sin(step + d); c.beginPath(); c.moveTo(-2 + (d ? 5 : 0), 15); c.lineTo(-2 + (d ? 5 : 0) + a * 7, 24 - Math.max(0, Math.cos(step + d)) * 4); c.lineTo(3 + (d ? 5 : 0) + a * 7, 24 - Math.max(0, Math.cos(step + d)) * 4); c.stroke(); }
  if (night) line(c, G_BODY, 4.500, '#0F1728');
  fill(c, G_BODY, WHITE); line(c, G_BODY, 2.200);
  c.save(); c.translate(0, honk ? -1.500 * Math.sin(step) : 0); line(c, G_WING, 2); c.restore();
  const b = honk ? G_OPEN : G_BEAK; fill(c, b, PEACH); line(c, b, 1.600);
  c.fillStyle = INK; c.beginPath(); c.arc(14.500, -14.300, 1.500, 0, TAU); c.fill();
  c.restore();
}
function geese(c, t, e) {
  const { x, y, u, k } = e, s = .46 * u * k, n = e.big ? 11 : 8, L = e.box.x - 24 * s, W = e.box.w + 60 * s;
  const birds = e.m.birds ||= [...Array.from({ length: n }, (_, i) => ({ at: i * 88 + e.rand() * 60, dy: ((i * 5) % n) / (n - 1) - .5, v: mix(.92, 1.08, e.rand()), s: mix(.9, 1.12, e.rand()), p: e.rand() * 6 })), { at: 1120, dy: .1, v: 1.25, s: .55, p: 1, late: true }].sort((a, b) => a.dy - b.dy);
  const fluff = e.m.fluff ||= Array.from({ length: e.big ? 26 : 17 }, () => ({ at: mix(250, 1250, e.rand()), x: e.rand(), y: mix(-22, 16, e.rand()), r: e.rand() * 6, w: mix(-3, 3, e.rand()), s: mix(.5, .95, e.rand()) }));
  onTable(c, e, () => {
    for (const f of fluff) {
      const q = seg(t, f.at, f.at + 850);
      if (!q || q >= 1) continue;
      put(c, e.box.x + f.x * e.box.w + Math.sin(q * 7 + f.r) * 3 * u, y + (f.y + q * 14) * u * k, s * f.s * (1 - in3(q)), f.r + f.w * q, () => { fill(c, FEATHER, WHITE); line(c, FEATHER, 1.500, e.night ? '#8E96A8' : INK); });
    }
    birds.forEach((b, i) => {
      const q = (t - b.at) / (930 / b.v);
      if (q <= 0 || q >= 1.02) return;
      const gx = L + W * q, gy = y + b.dy * 34 * u * k - 4 * u;
      for (let j = 1; j < 4; j++) shape(c, DISC, gx - (17 + j * 9) * s, gy + 23 * s, (5 - j) * s * (1 + Math.sin(t / 60 + j + i) * .2), 0, e.night ? '#3A4763' : '#E3DDCE');
      gooseRun(c, gx, gy, s * b.s, t, b.p, !b.late && (Math.floor(t / 210) + i) % 3 === 0, e.night);
    });
    [[300, -.27, -19, -.12], [640, .05, -25, .1], [960, .29, -15, -.06]].forEach(([at, dx, dy, r], i) => {
      const w = back(seg(t, at, at + 130)) * (1 - inBack(seg(t, at + 430, at + 580)));
      if (w > .02) word(c, i === 1 ? '嘎嘎！' : '嘎！', e.box.x + e.box.w * (.5 + dx), y + dy * u * k, 10 * u * k * w, r, TERRA);
    });
  });
}

// ---------- 小家伙：恐龙来了 ----------
// 脚底中间是原点，脸朝右
const D_BODY = P('M-25 1C-27 -5 -27 -12 -26 -17C-40 -15 -52 -20 -62 -34C-66 -38 -70 -34 -69 -29C-66 -12 -50 1 -31 1ZM-25 1H-9V-5H2V1H20V-5C26 -20 24 -42 15 -56L-20 -58C-32 -44 -33 -22 -25 1Z');
const D_HEAD = P('M-22 -52C-28 -66 -27 -88 -14 -97C-2 -104 20 -104 32 -97C41 -92 43 -80 40 -73C39 -70 37 -69 34 -69H10C10 -60 8 -54 2 -50Z');
const D_JAW = P('M6 -70H35C36 -62 28 -57 18 -57C10 -57 5 -60 3 -64Z'), D_BELLY = P('M14 -44C22 -32 22 -14 14 -4C2 -4 -2 -14 -1 -26C0 -36 6 -44 14 -44Z');
const D_SPIKES = [[-20, -96, -.5], [-29, -78, -1.1], [-31, -58, -1.35], [-32, -39, -1.4], [-41, -23, -.7], [-56, -27, -.6]], SPIKE = P('M-6 3L0 -9L6 3Z');
function flame(c, x0, y0, x1, y1, u, p, t) {
  const L = Math.hypot(x1 - x0, y1 - y0) * p, a = Math.atan2(y1 - y0, x1 - x0), f = Math.floor(t / 85);
  c.save(); c.translate(x0, y0); c.rotate(a);
  [[1.16, 1, TERRA], [.94, .66, PEACH], [.66, .34, PAPER]].forEach(([len, fat, col], j) => {
    const r = rng(f * 7 + j), q = new Path2D(), n = 7, up = [], dn = [];
    for (let i = 0; i <= n; i++) { const g = i / n, wide = (2 + 11 * Math.sin(Math.min(1, g * 1.12) * Math.PI * .62)) * fat * u, pt = L * len * g; up.push([pt, -wide * (i % 2 ? .72 : 1.1 + r() * .22)]); dn.push([pt, wide * (i % 2 ? 1.1 + r() * .22 : .72)]); }
    q.moveTo(0, 0); up.forEach(([a1, b1]) => q.lineTo(a1, b1)); q.lineTo(L * len + 6 * u * fat, 0); dn.reverse().forEach(([a1, b1]) => q.lineTo(a1, b1)); q.closePath();
    fill(c, q, col); if (!j) line(c, q, .55 * u);
  });
  c.restore();
}
function dino(c, t, e) {
  const { x, y, u, k, box } = e, s = .6 * u * k, floor = box.y + box.h, side = x > box.x + box.w * .45 ? 1 : -1;
  const up = back(seg(t, 0, 380)) - inBack(seg(t, 2230, 2600));
  const hop = [520, 820].reduce((m, at) => m + Math.sin(seg(t, at - 190, at) * Math.PI) * 11, 0), land = [520, 820].reduce((m, at) => m + (t >= at ? (1 - out3(seg(t, at, at + 200))) * .14 : 0), 0);
  const roar = back(seg(t, 960, 1120)) * (1 - io(seg(t, 1760, 1900))), proud = seg(t, 1900, 1980) * (1 - seg(t, 2300, 2400));
  const dx = x - side * Math.min(34 * u, box.w * .27), dy = floor + 110 * s * (1 - up) - hop * s, ink = Math.max(2, .55 * u) / s;
  const tilt = -.13 * io(seg(t, 860, 980)) * (1 - seg(t, 980, 1090)) + .07 * roar - .06 * proud;
  c.save(); c.beginPath(); c.rect(0, 0, e.w, floor); c.clip();
  [520, 820].forEach((at) => { // 踩出来的灰
    const q = seg(t, at, at + 380); if (!q || q >= 1) return;
    for (let i = 0; i < 6; i++) { const d = (i - 2.5) * mix(11, 20, out3(q)) * s, r = (i % 2 ? 6 : 8) * s * Math.sin(q * Math.PI); shape(c, DISC, dx + d, floor - r * .5, r, 0, e.night ? '#3A4763' : '#E3DDCE'); }
  });
  c.save(); c.translate(dx, dy); c.scale(side * s * (1 + land), s * (1 - land)); c.rotate(tilt);
  if (e.night) { line(c, D_BODY, ink * 2.600, CREAM); line(c, D_HEAD, ink * 2.600, CREAM); }
  D_SPIKES.forEach(([a, b, r]) => put(c, a, b, 1.15, r, () => { fill(c, SPIKE, TERRA); line(c, SPIKE, ink); }));
  line(c, D_BODY, ink * 2); fill(c, D_BODY, SAGE); fill(c, D_BELLY, '#D5DFD2');
  c.save(); c.translate(8, -66); c.rotate(.52 * roar); c.translate(-8, 66); fill(c, D_JAW, '#8FAA8B'); line(c, D_JAW, ink); c.restore();
  if (roar > .1) { c.fillStyle = '#7A3A2E'; c.beginPath(); c.moveTo(5, -70); c.lineTo(34, -70); c.lineTo(30, -70 + 13 * roar); c.lineTo(8, -63); c.fill(); }
  line(c, D_HEAD, ink * 2); fill(c, D_HEAD, SAGE);
  c.fillStyle = PAPER; c.strokeStyle = INK; c.lineWidth = ink * .7; for (const a of [15, 22, 29]) { c.beginPath(); c.moveTo(a, -69); c.lineTo(a + 3, -64); c.lineTo(a + 6, -69); c.closePath(); c.fill(); c.stroke(); }
  c.lineWidth = ink; c.lineCap = 'round';
  const flap = Math.sin(t / 50) * 3 * roar; // 小短手
  c.beginPath(); c.moveTo(12, -45); c.quadraticCurveTo(22, -45 + flap, 25, -40 + flap * 1.6); c.moveTo(17, -34); c.quadraticCurveTo(24, -33 - flap, 27, -29 - flap * 1.6); c.stroke();
  if (proud > .5 || roar > .5) { c.beginPath(); c.moveTo(7, -84); c.quadraticCurveTo(12, proud > .5 ? -90 : -80, 17, -84); c.stroke(); } else { c.fillStyle = PAPER; c.beginPath(); c.arc(12, -85, 5.200, 0, TAU); c.fill(); c.stroke(); c.fillStyle = INK; c.beginPath(); c.arc(14, -84.500, 2.400, 0, TAU); c.fill(); }
  c.fillStyle = INK; c.beginPath(); c.arc(35, -89, 1.300, 0, TAU); c.fill();
  if (proud > .5) { c.fillStyle = BLUSH; c.beginPath(); c.ellipse(5, -76, 5, 3, 0, 0, TAU); c.fill(); }
  c.restore(); c.restore();
  if (roar > .05) flame(c, dx + side * 30 * s, dy - 66 * s, x + side * 7 * u, y, u * k * Math.min(1, roar), clamp(roar), t);
  const w = back(seg(t, 990, 1130)) * (1 - inBack(seg(t, 1700, 1850)));
  if (w > .02) word(c, '嗷——！', dx + side * 4 * s, Math.max(9 * u, dy - 122 * s), 11 * u * k * w, -.06 * side, TERRA);
}

export const BOOMS = {
  confetti: { name: '剪纸', desc: '一把彩色纸片炸开，翻着跟头飘下来', ms: 1660, still: 300, hits: [[50, .7]], draw: confetti },
  blocks: { name: '色块爆开', desc: '一层盖一层的大色块铺满桌子', ms: 1300, still: 330, hits: [[30, .6], [620, .5]], draw: blocks },
  scribble: { name: '涂鸦爆炸', desc: '像在本子上画出来的爆炸，线还会抖', ms: 1250, still: 640, hits: [[110, .8]], draw: scribble },
  ripple: { name: '涟漪', desc: '一圈圈细线铺开，秒针扫一圈收走', ms: 1490, still: 520, hits: [[60, .35, 'wave']], draw: ripple },
  paw: { name: '猫一巴掌', desc: '一只大黑爪伸进来，瞄准，啪', ms: 1900, still: 640, hits: [[560, 1.1]], draw: paw, at: .62 },
  geese: { name: '大鹅冲锋', desc: '一群鹅嘎嘎叫着冲过去，还有一只掉队的', ms: 2050, still: 760, hits: [[480, .6], [700, .7], [920, .6]], draw: geese, at: .6 },
  dino: { name: '恐龙来了', desc: '从桌子底下冒出来，跺两脚，喷一口火', ms: 2600, still: 1400, hits: [[520, 1], [820, 1.1], [1130, .5]], draw: dino, at: .58 },
};

// ---------- 桌上的东西跟着蹦一下 ----------
function shake([, power, how], { x, y, box }) {
  const table = document.querySelector('.board');
  if (!table) return;
  if (power >= 1) table.animate([0, -7, 5, -3, 2, 0].map((d, i) => ({ transform: `translate(${i % 2 ? d * .5 : 0}px, ${d * power}px)` })), { duration: 340, easing: 'ease-out' });
  const far = Math.hypot(box.w, box.h);
  table.querySelectorAll('.mini-cards .card, .bc-row .card, .pod-info, .say, .mode-chip').forEach((el, i) => {
    const r = el.getBoundingClientRect(), d = Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y) / far;
    const up = power * (how === 'wave' ? 9 : 20 * (1 - d * .7)), tilt = (i % 2 ? 1 : -1) * power * (1 - d) * (el.classList.contains('card') ? 7 : 1.5);
    el.animate([{ transform: 'none' }, { transform: `translateY(${-up}px) rotate(${tilt}deg)`, offset: .38, easing: 'cubic-bezier(.5, 0, .8, .5)' }, { transform: 'none', offset: .74 }, { transform: `translateY(${-up * .16}px)`, offset: .86 }, { transform: 'none' }], { duration: how === 'wave' ? 380 : 430, delay: d * (how === 'wave' ? 620 : 110), easing: 'cubic-bezier(.2, .7, .4, 1)' });
  });
}

// ---------- 播放 ----------
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const isNight = () => document.documentElement.dataset.theme === 'night';
function scene(w, h, x, y, u, box, big, seed) {
  const night = isNight();
  return { w, h, x, y, u, k: big ? 1.22 : 1, big, night, line: night ? CREAM : INK, box, rand: rng(seed), m: {} };
}
function stage(w, h) {
  const cv = document.createElement('canvas'), d = Math.min(window.devicePixelRatio || 1, 2), c = cv.getContext('2d');
  cv.width = Math.round(w * d); cv.height = Math.round(h * d);
  cv.setAttribute('aria-hidden', 'true');
  return { cv, frame: (b, t, e, under) => { c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, h); c.globalAlpha = 1; c.lineCap = c.lineJoin = 'round'; under?.(c, t, e); b.draw(c, t, e); } };
}

let stop = null; // 同一时间只放一个
export function clearBooms() { stop?.(); }
export function playBoom(key, { x, y, big = false } = {}) {
  const b = BOOMS[key];
  if (!b || document.hidden) return;
  clearBooms();
  const w = innerWidth, h = innerHeight, r = document.querySelector('.board')?.getBoundingClientRect() || { left: 0, top: 0, width: w, height: h };
  const { cv, frame } = stage(w, h);
  const e = scene(w, h, x ?? w / 2, y ?? h / 2, Math.min(w, h * .9) / 100, { x: r.left, y: r.top, w: r.width, h: Math.min(r.height, h - r.top), r: Math.min(40, r.width * .08) }, big, (Math.random() * 1e9) | 0);
  cv.className = 'boom-layer';
  cv.style.cssText = `position:fixed;left:0;top:0;width:${w}px;height:${h}px;z-index:95;pointer-events:none`;
  document.body.appendChild(cv);
  let raf = 0, n = 0;
  const still = calm(), t0 = performance.now(), end = setTimeout(() => stop?.(), still ? 750 : b.ms + 500);
  stop = () => { cancelAnimationFrame(raf); clearTimeout(end); cv.remove(); stop = null; };
  if (still) return frame(b, b.still, e);
  const tick = (now) => {
    const t = Math.max(0, now - t0);
    if (t >= b.ms) return stop?.();
    while (b.hits[n]?.[0] <= t) shake(b.hits[n++], e);
    frame(b, t, e);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

// ---------- 商店里的小图 ----------
// 中间摆一手炸弹，被炸到时也会跳一下
function bombCards(b) {
  return (c, t, { x, y, u }) => {
    const hit = b.hits.filter(([at]) => at <= t).pop(), s = hit ? (t - hit[0]) / 400 : 9, up = s < 1 ? Math.sin(s * Math.PI) * 5 * u * hit[1] : 0;
    for (let i = 0; i < 4; i++) put(c, x + (i - 1.5) * 5.6 * u, y - up * (i % 2 ? 1 : .7), u, (i - 1.5) * .07 + (s < 1 ? Math.sin(s * Math.PI) * (i % 2 ? .1 : -.1) : 0), () => {
      c.beginPath(); c.roundRect(-5.5, -7.7, 11, 15.4, 1.3); c.fillStyle = WHITE; c.fill(); c.strokeStyle = '#D9D5C8'; c.lineWidth = .35; c.stroke();
      c.fillStyle = i % 2 ? '#C2553A' : INK; c.font = '700 4.6px -apple-system,"PingFang SC",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('8', -3.1, -4.6);
    });
  };
}
export function posterBoom(key, el, { live = false } = {}) {
  const b = BOOMS[key];
  if (!b || !el) return () => {};
  const w = el.clientWidth || 260, h = el.clientHeight || 170, { cv, frame } = stage(w, h), under = bombCards(b);
  const e = scene(w, h, w / 2, h * (b.at || .56), h / 66, { x: 0, y: 0, w, h, r: 0 }, false, 7);
  cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
  el.querySelector('canvas[data-boom]')?.remove();
  cv.dataset.boom = key;
  el.appendChild(cv);
  let raf = 0;
  const t0 = performance.now(), loop = b.ms + 900;
  const tick = (now) => {
    if (!cv.isConnected) return;
    const t = (now - t0) % loop;
    if (t < b.ms) frame(b, t, e, under); else if (t < b.ms + 60) frame({ draw() {} }, 1e6, e, under);
    raf = requestAnimationFrame(tick);
  };
  if (live && !calm()) raf = requestAnimationFrame(tick); else frame(b, b.still, e, under);
  return () => { cancelAnimationFrame(raf); if (cv.isConnected) frame(b, b.still, e, under); };
}
// 测试和预览页用：把某一帧画到画布上
export const boomFrame = (key, w, h, t, o = {}) => {
  const b = BOOMS[key], { cv, frame } = stage(w, h);
  const e = scene(w, h, o.x ?? w / 2, o.y ?? h / 2, o.u ?? Math.min(w, h * .9) / 100, o.box || { x: 0, y: 0, w, h, r: 0 }, !!o.big, 7);
  frame(b, t, e, o.cards ? bombCards(b) : null);
  return cv;
};
