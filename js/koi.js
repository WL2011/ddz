// 会弯的锦鲤（从上往下看）：给一条脊柱 spine(t) → [x, y]，t 从 0（鼻尖）到 1（尾巴根），再往后是尾鳍；w 是最宽处的一半
// 头像框、名字、扔的东西用 SVG，炸弹特效用画布，画的是同一条鱼
export const KOI = { red: '#F0502B', black: '#2B3440', gold: '#F2A33A' };
const f1 = (n) => +n.toFixed(2);
// 点和点之间用曲线带过去
const soft = (v) => { const m = (a, b) => `${f1((a[0] + b[0]) / 2)} ${f1((a[1] + b[1]) / 2)}`; return `M${m(v[v.length - 1], v[0])}${v.map((q, i) => `Q${f1(q[0])} ${f1(q[1])} ${m(q, v[(i + 1) % v.length])}`).join('')}Z`; };
const fat = (t) => (t < .3 ? Math.sqrt(1 - ((.3 - t) / .3) ** 2) * .92 + .08 : 1 - ((t - .3) / .7) ** 1.7 * .84);
const steps = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
export function koiParts(spine, w) {
  const on = (t, k) => { // 脊柱上 t 处，往旁边挪 k
    const a = spine(t - .02), b = spine(t + .02), p = spine(t), dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1;
    return [p[0] - (dy / d) * k, p[1] + (dx / d) * k];
  };
  const patch = (a, b, lo, hi) => { // 身上的花斑：从 a 到 b，lo、hi 是占宽度的几成
    const mid = (lo + hi) / 2, h = (hi - lo) / 2, side = (s) => (u) => { const t = a + (b - a) * u; return on(t, (mid + s * h * Math.sin(Math.PI * Math.min(.96, Math.max(.04, u))) ** .45) * fat(t) * w); };
    return soft([...steps(6, side(1)), ...steps(6, side(-1)).reverse()]);
  };
  const fin = (s) => soft([on(.27, s * w * .8), on(.33, s * w * 1.75), on(.47, s * w * 2.15), on(.5, s * w * 1.5), on(.42, s * w * .75)]);
  return {
    body: soft([...steps(14, (t) => on(t, fat(t) * w)), ...steps(14, (t) => on(t, -fat(t) * w)).reverse()]),
    tail: soft([on(.94, w * .2), on(1.12, w * .7), on(1.34, w * 1.35), on(1.46, w * 1.2), on(1.3, w * .35), on(1.22, 0), on(1.3, -w * .35), on(1.46, -w * 1.2), on(1.34, -w * 1.35), on(1.12, -w * .7), on(.94, -w * .2)]),
    fins: [fin(1), fin(-1)],
    spots: [patch(.12, .36, -.55, .96), patch(.45, .72, -.96, .5), patch(.78, .98, -.7, .96)],
    eyes: [on(.13, w * .62), on(.13, -w * .62)],
  };
}
// edge：描边颜色；没有就不描
export function koiSvg(spine, w, color = KOI.red, edge = '', ew = 2.6) {
  const k = koiParts(spine, w), ink = edge ? ` stroke="${edge}" stroke-width="${ew}" stroke-linejoin="round"` : '';
  return `<g stroke="none"><path d="${k.fins.join('')}" fill="${color}" fill-opacity="${edge ? 1 : .55}"${ink}/><path d="${k.tail}" fill="${color}" fill-opacity="${edge ? 1 : .78}"${ink}/><path d="${k.body}" fill="#FFFDF8"${ink || ` stroke="${color}" stroke-width="${f1(w * .1)}"`}/><path d="${k.spots.join('')}" fill="${color}"/>${k.eyes.map(([x, y]) => `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(w * .17)}" fill="#26231E"/>`).join('')}</g>`;
}
// 直着游、尾巴摆一下的姿势：头在 (0, 0) 朝右，身长 len，摆动 amp
export const swim = (len, amp = 0, ph = 0) => (t) => [-t * len, Math.sin(ph - t * 4.4) * amp * (t * .9 + .1) - Math.sin(ph) * amp * .1];
// 沿着圆弧弯：半径 r，头在 deg 度（0 度朝上，顺时针），身子占 span 度
export const curl = (r, deg, span, cx = 100, cy = 100) => (t) => { const a = ((deg - t * span - 90) * Math.PI) / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
