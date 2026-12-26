// 牌面皮肤。图画在这里，排版写在 skins.css。
// 用法：外层元素加 data-skin="名字"，里面的 .card 和 .pod-cnt（剩余张数）就换成那套牌面。
// 画布：花色 100×100，整张牌 100×140，剩余张数的小牌背 100×132。全是平涂，不用渐变和光。
const INK = '#37342E', PAPER = '#FAF9F5', CLAY = '#D97757', CLAY2 = '#E08F70', DEEP = '#C6613F', SAGE = '#A9BFA6', BLUE = '#A7BDD4', BLUSH = '#F0CDBD';

const uri = (w, h, body) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * 4}" height="${h * 4}">${body}</svg>`)}")`;
const suit = (b) => uri(100, 100, b);
const face = (b) => uri(100, 140, b);
const plate = (b) => uri(100, 132, b);
const n2 = (x) => +x.toFixed(2);
const pt = (cx, cy, r, d) => { const a = ((d - 90) * Math.PI) / 180; return [n2(cx + r * Math.cos(a)), n2(cy + r * Math.sin(a))]; }; // 0 度朝上，顺时针
const wavy = (cx, cy, r, amp, n, ph = 0) => `M${Array.from({ length: 120 }, (_, i) => pt(cx, cy, r + amp * Math.cos(((i * 3 * n + ph) * Math.PI) / 180), i * 3).join(' ')).join('L')}Z`; // n 瓣的曲奇
const star = (cx, cy, n, R, r) => { // 圆角的太阳
  const v = Array.from({ length: n * 2 }, (_, i) => pt(cx, cy, i % 2 ? r : R, (i * 180) / n)), m = (a, b) => [n2((a[0] + b[0]) / 2), n2((a[1] + b[1]) / 2)];
  return `M${m(v[0], v[1])}${v.map((_, i) => { const p = v[(i + 1) % v.length], q = v[(i + 2) % v.length]; return `Q${p} ${m(p, q)}`; }).join('')}Z`;
};
const g = (t, b) => `<g transform="${t}">${b}</g>`;
const ln = (w, c = INK) => `fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
const p = (d, a) => `<path d="${d}" ${a}/>`;
const dot = (x, y, r, c = INK, ry = r) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${ry}" fill="${c}"/>`;

// 普通花色的外形，顺序和 data-s 一样：♠ ♥ ♣ ♦
const SUIT = [
  'M50 6C45.500 6 7 34 7 57C7 69.500 16 77.500 27 77.500C34.800 77.500 41 74 45.200 68.500C44.600 78 41.800 85.500 35.600 90C33.600 91.600 34.400 94 36.800 94H63.200C65.600 94 66.400 91.600 64.400 90C58.200 85.500 55.400 78 54.800 68.500C59 74 65.200 77.500 73 77.500C84 77.500 93 69.500 93 57C93 34 54.500 6 50 6Z',
  'M50 91C45 91 6 64 6 36C6 19 18 9 31 9C39.500 9 46.500 13.500 50 20C53.500 13.500 60.500 9 69 9C82 9 94 19 94 36C94 64 55 91 50 91Z',
  'M36.800 94C34.400 94 33.600 91.600 35.600 90C41 86 44 80 45 71A21 21 0 1 1 31.200 37.300A21 21 0 1 1 68.800 37.300A21 21 0 1 1 55 71C56 80 59 86 64.400 90C66.400 91.600 65.600 94 63.200 94Z',
  'M50 5C52 5 53.400 5.900 54.600 7.400L85.600 47C87.200 49 87.200 51 85.600 53L54.600 92.600C53.400 94.100 52 95 50 95C48 95 46.600 94.100 45.400 92.600L14.400 53C12.800 51 12.800 49 14.400 47L45.400 7.400C46.600 5.900 48 5 50 5Z',
];
const RED = [0, 1, 0, 1];
const solid = (black, red) => SUIT.map((d, i) => suit(p(d, `fill="${RED[i] ? red : black}"`)));
const outline = (w, black, red) => SUIT.map((d, i) => suit(g(`translate(${w / 2} ${w / 2}) scale(${1 - w / 100})`, p(d, ln(w, RED[i] ? red : black)))));
const CROWN = 'M8 78L2 30C1.500 26 5 24.500 8 27L28 44L46 11C48 7.500 52 7.500 54 11L72 44L92 27C95 24.500 98.500 26 98 30L92 78Z';

/* ---------- 细线：几根线，一枚表盘 ---------- */
const ticks = (cx, cy, r, len, n, w) => Array.from({ length: n }, (_, i) => { const big = i % (n / 12) === 0, a = (i * 360) / n; return p(`M${pt(cx, cy, r, a)}L${pt(cx, cy, r - len * (big ? 1.500 : 1), a)}`, `${ln(big ? w * 1.400 : w)}${big ? '' : ' opacity=".5"'}`); }).join('');
const line = {
  s: outline(8.500, INK, DEEP), m: outline(12, INK, DEEP), b: outline(4, INK, DEEP),
  j1: p('M80 85A24 24 0 1 0 84 117A19.500 19.500 0 0 1 80 85Z', ln(1.700)),
  j2: `<circle cx="61" cy="102" r="13.500" ${ln(1.700, DEEP)}/>${Array.from({ length: 24 }, (_, i) => p(`M${pt(61, 102, 19, i * 15)}L${pt(61, 102, i % 2 ? 23 : 28, i * 15)}`, ln(1.700, DEEP))).join('')}`,
  k: ticks(50, 70, 35, 5, 60, 1.200) + dot(50, 70, 1.800), k2: p('M50 34V48', ln(3.200, CLAY)),
  km: ticks(50, 70, 38, 8, 24, 2.400) + dot(50, 70, 3.200), km2: p('M50 30V50', ln(5.500, CLAY)),
  n: Array.from({ length: 12 }, (_, i) => p('M50 14V22', `${ln(i % 3 ? 3.200 : 5, i ? INK : CLAY)} transform="translate(0 4) rotate(${i * 30} 50 62)"`)).join(''),
};

/* ---------- 铅字：印在纸上的大字 ---------- */
const quote = (x, y, l, w, c, flip = 1) => p(`M${x} ${y + l * flip}V${y}H${x + l * flip}`, `fill="none" stroke="${c}" stroke-width="${w}"`);
const type = {
  s: solid(INK, CLAY),
  k: quote(17, 21, 30, 8.500, PAPER) + quote(83, 119, 30, 8.500, CLAY, -1),
  n: quote(12, 13, 26, 9, PAPER) + quote(88, 119, 26, 9, CLAY, -1),
};

/* ---------- 色块：每种花色一个颜色 ---------- */
const eyes = (x, y, gap, r, c = INK) => dot(x - gap, y, r, c) + dot(x + gap, y, r, c);
const block = {
  s: solid(INK, INK), b: SUIT.map((d) => suit(p(d, `fill="${PAPER}"`))),
  j1: p(wavy(62, 98, 28, 5.500, 4), `fill="${BLUE}"`) + eyes(62, 94, 8, 2.600) + p('M56 103C59 106.500 65 106.500 68 103', ln(2.800)),
  j2: p(star(58, 92, 12, 46, 30), `fill="${CLAY2}"`) + eyes(58, 86, 9.500, 3.200) + p('M45 95H71C71 104 65 109 58 109C51 109 45 104 45 95Z', `fill="${INK}"`),
  k: p(wavy(64, 38, 47, 3.500, 12), `fill="${SAGE}"`) + p(wavy(34, 104, 33, 7, 4), `fill="${CLAY2}"`),
  n: p(wavy(72, 26, 46, 4, 10), `fill="${SAGE}"`) + p(wavy(22, 112, 36, 8, 4), `fill="${CLAY2}"`),
};

/* ---------- 叠色：两块颜色错开印 ---------- */
// 两个形状叠在一起，重叠的地方是第三个颜色（自己算好，不靠混合模式，每个浏览器都一样）
let clipNo = 0;
const over = (a, ca, b, cb, mix) => { const id = `o${clipNo++}`; return `<clipPath id="${id}"><path d="${a}"/></clipPath>${p(a, `fill="${ca}"`)}${p(b, `fill="${cb}"`)}${p(b, `fill="${mix}" clip-path="url(#${id})"`)}`; };
const O_RED = ['#F0B49E', '#F3D3C4', '#E08F70'], O_BLUE = ['#B4C7DB', '#BFD0BC', '#8BA3AC'], O_ALL = ['#E9A48A', '#A9BFD8', '#94797F'];
const flower = (x, y, r, ph = 0) => wavy(x, y, r, r * .13, 5, ph);
const crown = (x, y, k) => `M${CROWN.match(/[A-Z]|-?[\d.]+/g).reduce((o, v) => { if (/[A-Z]/.test(v)) { if (v !== 'M') o.s += v; o.i = 0; } else { o.s += `${n2((o.i % 2 ? y : x) + v * k)} `; o.i++; } return o; }, { s: '', i: 0 }).s}`;
const overlap = {
  s: solid(INK, '#A8482B'), b: solid(INK, '#A8482B'),
  f: over(flower(26, 28, 34), O_BLUE[0], flower(72, 66, 38, 36), O_BLUE[1], O_BLUE[2]),
  fr: over(flower(26, 28, 34), O_RED[0], flower(72, 66, 38, 36), O_RED[1], O_RED[2]),
  j1: over(crown(26, 74, .52), O_BLUE[0], crown(33, 80, .52), O_BLUE[1], O_BLUE[2]),
  j2: over(crown(12, 56, .76), O_ALL[0], crown(21, 65, .76), O_ALL[1], O_ALL[2]),
  k: [[18, 16], [82, 36], [22, 78], [84, 104], [30, 138]].map(([x, y], i) => over(flower(x, y, 27, i * 20), O_ALL[0], flower(x + 19, y + 11, 27, i * 20 + 36), O_ALL[1], O_ALL[2])).join(''),
};

/* ---------- 涂鸦：猫、蘑菇、小芽、小鱼 ---------- */
const HEAD = 'M14 57C12 41 15 25 19 13C20.500 8.500 25.500 8 28.500 11L41 23.500C47 22 53 22 59 23.500L71.500 11C74.500 8 79.500 8.500 81 13C85 25 88 41 86 57C84 77 69 89 50 89C31 89 16 77 14 57Z';
const doodles = (w, big) => [
  p(HEAD, `fill="${INK}"`) + (big
    ? p('M22 25L26 16L34 25Z', `fill="${BLUSH}"`) + p('M78 25L74 16L66 25Z', `fill="${BLUSH}"`) + p('M27 50H45C45 57 41 60 36 60C31 60 27 57 27 50ZM55 50H73C73 57 69 60 64 60C59 60 55 57 55 50Z', `fill="${PAPER}"`) + dot(39, 54, 3.600) + dot(67, 54, 3.600) +
      p('M46.500 66H53.500L50 70Z', `fill="${BLUSH}"`) + p('M50 71C49 76 43 76 41.500 73M50 71C51 76 57 76 58.500 73', ln(2.400, PAPER)) + p('M12 62L1 59M13 70L3 72M88 62L99 59M87 70L97 72', ln(3))
    : dot(35, 55, 6, PAPER, 7.500) + dot(65, 55, 6, PAPER, 7.500)),
  p('M37 56C38 68 35 77 34 84C33.500 90 40 93 50 93C60 93 66.500 90 66 84C65 77 62 68 63 56Z', `fill="${PAPER}" stroke="${INK}" stroke-width="${w}"`) +
    p('M8 51C8 27 27 9 50 9C73 9 92 27 92 51C92 58 86 61 78 61H22C14 61 8 58 8 51Z', `fill="${CLAY}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"`) +
    dot(34, 35, 8.500, PAPER, 7) + dot(63, 41, 9.500, PAPER, 7.500) + (big ? dot(57, 20, 5.500, PAPER, 4) + dot(44, 74, 2.200) + dot(56, 74, 2.200) + p('M47 80C49 82.500 51 82.500 53 80', ln(2.400)) : ''),
  p('M50 94C50.500 78 49.500 66 50 52', ln(w * 1.150)) + p('M50 57C41 28 20 18 4 23C7 48 26 65 50 57Z', `fill="${SAGE}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"`) +
    p('M50 54C55 25 76 9 96 11C97 38 78 59 50 54Z', `fill="#90AF8B" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"`) + (big ? p('M23 37C32 41 41 47 48 54M76 28C66 35 57 43 52 51', `${ln(2.400)} opacity=".6"`) + p('M32 95H68', ln(w)) : ''),
  p('M76 50C83 41 90 34 97 31C94 44 94 57 97 70C90 67 83 59 76 50Z', `fill="${CLAY2}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"`) +
    p('M5 52C15 31 36 21 54 27C66 31 74 41 80 50C74 61 66 70 54 74C36 80 15 72 5 52Z', `fill="${big ? BLUSH : CLAY2}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"`) +
    (big ? dot(26, 46, 7, PAPER) + `<circle cx="26" cy="46" r="7" ${ln(2.400)}/>` + dot(28, 45, 3.200) + p('M43 35C49 44 49 57 43 66M56 42C60 45 60 49 56 52M65 45C69 48 69 52 65 55M57 57C61 59.500 61 63 57 66', ln(2.600)) + p('M9 57C13 57 16 58 18 61', ln(2.600)) : dot(29, 47, 5.500)),
];
const spread = (list, bits) => bits.map(([i, x, y, k, r]) => g(`translate(${x} ${y}) rotate(${r}) scale(${k}) translate(-50 -50)`, list[i])).join('');
const hat = (x, y, k, r, c, w = 2.600) => g(`translate(${x} ${y}) rotate(${r}) scale(${k})`, p('M-12 9L-14.500 -7L-6 0L0 -11L6 0L14.500 -7L12 9Z', `fill="${c}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"`));
const frog = (c, x, y, k, more = '') => g(`translate(${x} ${y}) scale(${k})`,
  p('M-36 -14C-36 -27 -30 -33 -25 -35C-27 -47 -19 -54 -11 -51C-7 -49.500 -4 -46 -3 -42C-1 -42.500 1 -42.500 3 -42C4 -46 7 -49.500 11 -51C19 -54 27 -47 25 -35C30 -33 36 -27 36 -14C36 2 20 9 0 9C-20 9 -36 2 -36 -14Z', `fill="${c}" stroke="${INK}" stroke-width="2.600"`) +
  [-15, 15].map((e) => dot(e, -40, 7.500, PAPER) + `<circle cx="${e}" cy="-40" r="7.500" ${ln(2.200)}/>` + dot(e - 2.500, -41, 3.600)).join('') + dot(-3, -25, 1.100) + dot(3, -25, 1.100) + dot(-26, -13, 4.500, BLUSH, 3) + dot(26, -13, 4.500, BLUSH, 3) + more);
const pals = doodles(5.200, true);
const doodle = {
  s: doodles(7.500, false).map(suit), b: doodles(3.600, true).map(suit),
  j1: frog(SAGE, 60, 128, .82, p('M-22 -13C-10 -5 10 -5 22 -13', ln(2.600))) + hat(60, 82, .8, -8, BLUE),
  j2: p('M57 112C64 126 96 118 88 84C84 66 70 58 78 40', `fill="none" stroke="${INK}" stroke-width="9" stroke-linecap="round"`) + p('M57 112C64 126 96 118 88 84C84 66 70 58 78 40', `fill="none" stroke="${CLAY}" stroke-width="4.500" stroke-linecap="round"`) + frog(CLAY2, 50, 130, 1.080),
  k: spread(pals, [[0, 28, 24, .34, -14], [1, 76, 40, .33, 12], [2, 24, 66, .32, -8], [3, 72, 80, .36, 10], [1, 26, 108, .33, -14], [0, 74, 119, .34, 14]]),
  n: '',
};

/* ---------- 黑猫：爪印、伸进来的爪子、夜里的眼睛 ---------- */
const PAW = (c) => p('M50 47C62 47 79 65 79 78C79 87.500 71.500 92 63 90C57 88.500 54 87.500 50 87.500C46 87.500 43 88.500 37 90C28.500 92 21 87.500 21 78C21 65 38 47 50 47Z', `fill="${c}"`) + g('translate(17 45) rotate(-22)', dot(0, 0, 9.500, c, 13)) + g('translate(37 23) rotate(-6)', dot(0, 0, 10, c, 14.500)) + g('translate(63 23) rotate(6)', dot(0, 0, 10, c, 14.500)) + g('translate(83 45) rotate(22)', dot(0, 0, 9.500, c, 13));
const reach = (c) => g('translate(70 104) rotate(-24)', p('M-14 70V9C-21 6 -24 -3 -21.500 -11C-20 -16.500 -15 -19.500 -10.500 -18C-8.500 -23.500 -2.500 -25 0 -21.500C2.500 -25 8.500 -23.500 10.500 -18C15 -19.500 20 -16.500 21.500 -11C24 -3 21 6 14 9V70Z', `fill="${c}"`) +
  p('M0 -8C5.500 -8 10.500 -2 10 2.500C9.500 6.500 5 6.500 0 5.500C-5 6.500 -9.500 6.500 -10 2.500C-10.500 -2 -5.500 -8 0 -8Z', `fill="${BLUSH}"`) + dot(-14.500, -10, 2.800, BLUSH, 3.600) + dot(-5.500, -16, 2.800, BLUSH, 3.800) + dot(5.500, -16, 2.800, BLUSH, 3.800) + dot(14.500, -10, 2.800, BLUSH, 3.600));
const eye = (x, y, c) => p(`M${x - 13} ${y}C${x - 7} ${y - 11} ${x + 7} ${y - 11} ${x + 13} ${y}C${x + 7} ${y + 9} ${x - 7} ${y + 9} ${x - 13} ${y}Z`, `fill="${c}"`) + dot(x, y - 1, 3, INK, 7.500);
const cat = {
  s: [0, 1, 0, 1].map((r) => suit(PAW(r ? CLAY : INK))),
  f: reach(INK), fr: reach(CLAY2),
  j1: g('translate(60 104) scale(.62) translate(-50 -50)', p(HEAD, `fill="${INK}"`) + p('M27 52C31 58 41 58 45 52M55 52C59 58 69 58 73 52', ln(4, PAPER)) + p('M46 65H54L50 69.500Z', `fill="${BLUSH}"`) + p('M12 62L-2 58M12 71L-1 74M88 62L102 58M88 71L101 74', ln(3.500))) + hat(60, 79, .95, -10, BLUE),
  j2: g('translate(54 106) scale(.98 .92) translate(-50 -50)', p(HEAD, `fill="${CLAY2}" stroke="${INK}" stroke-width="2.700"`) + p('M43 25V37M50 24V41M57 25V37', ln(4.500, DEEP)) + p('M15 62L26 60M16 71L26 68M85 62L74 60M84 71L74 68', ln(3.500, DEEP)) + p('M27 53C31 46 41 46 45 53M55 53C59 46 69 46 73 53', ln(3.600)) + p('M45.500 62H54.500L50 67Z', `fill="${INK}"`) + p('M50 67C48 74 40 74 38 69M50 67C52 74 60 74 62 69', ln(2.800))) + hat(54, 66, 1.350, 7, PAPER),
  k: eye(29, 66, '#DCE4D8') + eye(71, 66, '#DCE4D8'), k2: p('M8 24C9 14 13 5 17 1C19 -1 22 -1 24 1C29 6 34 14 37 24Z', `fill="${INK}"`) + p('M63 24C66 14 71 6 76 1C78 -1 81 -1 83 1C87 5 91 14 92 24Z', `fill="${INK}"`),
};

/* ---------- 大鹅：探头、怼脸、嘎 ---------- */
const goose = {
  s: solid(INK, CLAY),
  f: p('M118 150H74C78 138 80 128 78 120C70 121 60 118 57 109C54 99 60 88 71 86C84 84 94 92 97 104C99 112 106 116 118 118Z', `fill="#fff" stroke="${INK}" stroke-width="2.600" stroke-linejoin="round"`) + p('M59 99C50 99 41 103 35 108C33 110 34 112 36.500 112.500C45 114.500 54 114 61 110Z', `fill="${CLAY2}" stroke="${INK}" stroke-width="2.400" stroke-linejoin="round"`) + dot(72, 98, 2.800) + p('M66 91L77 93.500', ln(2.600)),
  // 牌背三层：后面是天和太阳（k3），中间一只浮着的鹅（k），前面是水（k2）
  k: p('M89 68C85 72 79 74 72 73C62 70 55 72 50 77C46 67 51 57 51 45C51 34 44 27 35 27C26 27 21 33 22 41C23 47 28 50 33 50C36 53 35 59 32 66C26 77 24 88 31 98C36 105 46 107 56 107H66C82 107 91 90 89 68Z', `fill="#fff" stroke="${INK}" stroke-width="2.600" stroke-linejoin="round"`) + p('M23 35L9 40C6.500 41.500 7 45 10 45.500L24 45.500C25.500 42 25 38 23 35Z', `fill="${CLAY2}" stroke="${INK}" stroke-width="2.400" stroke-linejoin="round"`) + dot(32, 37.500, 2.500) + p('M52 84C60 78 71 78 81 81C78 90 68 95 57 92', ln(2.600)) + p('M62 86C67 84 72 84 76 85', ln(2.200)),
  k2: p('M-10 97Q0 91 10 97T30 97T50 97T70 97T90 97T110 97V150H-10Z', 'fill="#8FAFC4"') + p('M-10 111Q0 106 10 111T30 111T50 111T70 111T90 111T110 111V150H-10Z', 'fill="#7598B2"') + p('M22 104H40M62 103H74M12 122H28M48 126H72M80 119H92', ln(2.400, '#DCE8EE')),
  k3: dot(68, 44, 22, '#EFA07F') + p('M6 24H26M14 30H34M78 18H96', ln(2.400, '#fff')),
};

/* ---------- 会动的：流彩、星空、锦鲤（排版和动画在 skins.css） ---------- */
const flow = { s: solid('#5A3FCB', '#EE3B63') };
const NIGHT = { s: solid('#DCE7FF', '#FFA3B5'), k: `<path d="M66 32A34 34 0 1 0 84 80A28 28 0 0 1 66 32Z" fill="#FFE9A8"/><path d="M76 44l2.500 7 7 2.500-7 2.500-2.500 7-2.500-7-7-2.500 7-2.500Z" fill="#fff"/>${dot(18, 20, 1.700, '#fff')}${dot(84, 22, 1.900, '#FFE9A8')}${dot(20, 118, 1.700, '#BFD4FF')}${dot(82, 116, 1.900, '#fff')}${dot(48, 126, 1.300, '#fff')}` };
const fish = (c) => `<path d="M22 7L30 1L33 8ZM22 21L30 27L33 20Z" fill="${c}" opacity=".55"/><path d="M42 14C50 6 58 4 62 5C58 10 58 18 62 23C58 24 50 22 42 14Z" fill="${c}" opacity=".75"/><path d="M3 14C8 5 24 3 48 14C24 25 8 23 3 14Z" fill="#FFFDF8"/><path d="M13 7.500C18 5.500 23 5.800 26 6.800C26 11 20 13 14 12ZM29 20.500C31 15 37 11 44 12.500L48 14C42 17 36 19.500 29 20.500Z" fill="${c}"/>${dot(8.500, 10.500, 1.300, '#222')}${dot(8.500, 17.500, 1.300, '#222')}`;
const koi = {
  s: solid('#1E3B4C', '#D93A25'),
  f: [58, 76, 96, 116].map((y, i) => p(`M${-10 + i * 7} ${y}q12-7 24 0t24 0t24 0t24 0t24 0`, `fill="none" stroke="#fff" stroke-width="2.200" stroke-linecap="round" opacity="${.75 - i * .1}" stroke-dasharray="${26 + i * 6} ${15 + i * 4}"`)).join(''),
  k: g('translate(50 70)', [['', '#F0502B'], ['rotate(180)', '#2B3440']].map(([t, c]) => g(`${t} translate(-32 -34) rotate(-8 32 14)`, fish(c))).join('')),
};

const holo = { s: solid('#3D3478', '#DB3A78') };
const FLAKES = [[12, 9, 2.4], [38, 22, 1.7], [71, 6, 2], [90, 30, 2.6], [24, 44, 2], [55, 50, 2.7], [80, 62, 1.7], [8, 72, 2.6], [44, 80, 1.8], [68, 92, 2.4], [94, 100, 1.8], [20, 106, 2], [52, 116, 2.6], [82, 128, 2], [32, 132, 1.7]];
const snow = {
  s: solid('#2C4468', '#D5405C'), f: FLAKES.map(([x, y, r]) => dot(x, y, r, '#fff')).join(''),
  k3: g('translate(0 76)', p('M0 64V40L22 16L38 34L58 6L82 36L100 24V64Z', 'fill="#9FB7D6"') + p('M22 16L30 25L25 28L20 24L14 25ZM58 6L70 21L63 25L57 20L50 24L46 23Z', 'fill="#fff"') + p('M0 64V52Q25 42 50 51T100 48V64Z', 'fill="#fff"') + p('M14 52l5-12 5 12ZM80 50l4-10 4 10Z', 'fill="#5F8A86"')),
};
const glint = (l, c, w, o) => l.map(([x, y, len], i) => p(`M${x - len / 2} ${y}h${len}`, `${ln(w, c)} opacity="${n2(o - i * .09)}"`)).join('');
const dusk = {
  s: solid('#54305E', '#C81F3F'),
  f: glint([[50, 101, 21], [49, 108, 29], [52, 115, 19], [48, 122, 31], [51, 129, 24], [49, 136, 35]], '#FFE3A8', 3, .95) + glint([[15, 106, 10], [85, 112, 9], [12, 125, 11], [89, 131, 11]], '#D9B8F0', 2, .65),
};

/* ---------- 写成样式 ---------- */
export const SKINS = {
  line: { name: '细线', desc: '一根细边、几笔线条，牌背是一枚走着的表' },
  type: { name: '铅字', desc: '像刚印出来的海报，点数大得放不下' },
  block: { name: '色块', desc: '四种花色四个颜色，一眼就分得开' },
  overlap: { name: '叠色', desc: '两层颜色错开印，像复古印刷' },
  doodle: { name: '涂鸦', desc: '黑猫、蘑菇、小芽、小鱼，都是手画的' },
  cat: { name: '黑猫', desc: '爪子伸进来捣乱，牌背会眨眼' },
  flow: { name: '流彩', desc: '彩色的边一直在转，牌背整张都是' },
  star: { name: '星空', desc: '星星一闪一闪，偶尔划过一颗流星' },
  holo: { name: '镭射', desc: '像闪卡，颜色跟着光慢慢变' },
  snow: { name: '初雪', desc: '雪一直下，落在山上' },
  dusk: { name: '晚霞', desc: '太阳快掉进海里了，水面一闪一闪' },
  koi: { name: '锦鲤', desc: '红牌游红鲤，黑牌游黑鲤，牌背两条追着绕圈' },
  goose: { name: '大鹅', desc: '探头偷看你的牌，牌背那只在湖上漂' },
};
// 每张图一个 CSS 变量：s0-s3 角上的小花色，m0-m3 小牌用的，b0-b3 右下角的大花色，f 牌面图案（fr 红色花色的），
// j1 小王、j2 大王，k 牌背、k2 牌背上会动的一层、k3 最底下的景（km 小牌用的），n 剩余张数
const ART = { line, type, block, overlap, doodle, cat, goose, flow, star: NIGHT, koi, holo, snow, dusk };
const css = Object.entries(ART).map(([key, a]) => `[data-skin="${key}"]{${Object.entries(a).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x, i) => `--${k}${i}:${x}`) : v ? [`--${k}:${(k === 'n' ? plate : face)(v)}`] : [])).join(';')}}`).join('\n');
document.head.append(Object.assign(document.createElement('style'), { textContent: `${css}\n[data-skin="koi"]{--fishr:${uri(64, 28, fish('#F0502B'))};--fishb:${uri(64, 28, fish('#2B3440'))}}` }));
