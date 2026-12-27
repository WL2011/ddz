// 头像框：色块、细线、小家伙三种风格。画布 200×200，头像是正中间半径 62 的圆
import { KOI, koiSvg, curl } from './koi.js';
const at = (r, d) => { const a = ((d - 90) * Math.PI) / 180; return [+(100 + r * Math.cos(a)).toFixed(2), +(100 + r * Math.sin(a)).toFixed(2)]; }; // 0 度朝上，顺时针
const arc = (r, a, b) => `M${at(r, a)}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${at(r, b)}`;
const cos = (d) => Math.cos((d * Math.PI) / 180);
const HOLE = 'M39 100a61 61 0 1 0 122 0a61 61 0 1 0-122 0Z'; // 中间挖空，形状像垫在头像后面
const wavy = (f) => `M${Array.from({ length: 180 }, (_, i) => at(f(i * 2), i * 2)).join('L')}Z${HOLE}`;
// 一圈圆角的尖：先取尖和谷，再用曲线连起来
const spiky = (n, out, dip) => {
  const v = Array.from({ length: n * 2 }, (_, i) => at(i % 2 ? dip : out, (i * 180) / n)), mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return `M${mid(v[0], v[1])}${v.map((_, i) => { const p = v[(i + 1) % v.length]; return `Q${p} ${mid(p, v[(i + 2) % v.length])}`; }).join('')}Z${HOLE}`;
};
const shape = (d, fill, sec, back = false) => `<path fill-rule="evenodd" fill="${fill}" d="${d}" style="animation:frSpin ${sec}s linear infinite${back ? ' reverse' : ''}"/>`;
const line = (d, w, more = '') => `<path class="ln" stroke-width="${w}" d="${d}" ${more}/>`;
const move = (name, sec, origin = '') => `style="animation:${name} ${sec}s ease-in-out infinite${origin && `;transform-origin:${origin}`}"`;

// ---------- 小家伙 ----------
const SPROUT = `<g ${move('frSway', 3.6, '100px 40px')}>${line('M100 41C100.500 34 99.500 30 100 24', 3.8)}
  <path d="M100 26C94 10 80 3 65 5C66 21 82 32 100 26Z" fill="#A8C3A0"/><path d="M100 25C103 8 118-3 136-1C136 17 120 30 100 25Z" fill="#8DB088"/>
  ${line('M100 26C94 10 80 3 65 5C66 21 82 32 100 26ZM100 25C103 8 118-3 136-1C136 17 120 30 100 25Z', 3.2)}${line('M79 13.500C85 16 91 19 96 22.500M121 9.500C115 13 109 17 105 20.500', 2.2, 'opacity=".55"')}</g>`;
const CLOUD = 'M71 33C59 33 52 25 55 16C58 8 67 6 74 9C78-1 94-6 105 2C113-3 127 0 129 11C139 11 145 18 142 26C140 31 135 33 129 33Z';
const RAIN = `<g fill="none" stroke="#7E9BB8" stroke-width="3.600" stroke-linecap="round">${[70, 85, 100, 115, 130].map((x, i) => `<path d="M${x} ${40 + (i % 2) * 3}v7" class="drop" style="animation:frRain 1.300s ${(-i * 0.37).toFixed(2)}s linear infinite"/>`).join('')}</g>
  <g ${move('frFloat', 4)}><path d="${CLOUD}" fill="var(--fr-paper)"/>${line(CLOUD, 3.2)}${line('M88 11C91 7 96 6 100 8', 2.2, 'opacity=".5"')}</g>`;
const CUPS = 'M24 84h7a7 7 0 0 1 7 7v24a7 7 0 0 1-7 7h-7a9 9 0 0 1-9-9V93a9 9 0 0 1 9-9ZM176 84h-7a7 7 0 0 0-7 7v24a7 7 0 0 0 7 7h7a9 9 0 0 0 9-9V93a9 9 0 0 0-9-9Z';
const PHONES = `${line(arc(72, -70, 70), 6.5)}<g ${move('frBeat', 0.9, '100px 104px')}><path d="${CUPS}" fill="#D97757"/>${line(CUPS, 3.2)}</g>
  <g ${move('frNote', 2.7)}>${line('M173 47V28l11-3v18', 2.8)}<ellipse cx="169.500" cy="47" rx="4" ry="3.200" fill="var(--fr-ink)"/><ellipse cx="180.500" cy="43" rx="4" ry="3.200" fill="var(--fr-ink)"/></g>
  <g ${move('frNote', 2.7)} class="late">${line('M24 40V24c4 0 7 2 7 6', 2.8)}<ellipse cx="20.500" cy="40" rx="4" ry="3.200" fill="var(--fr-ink)"/></g>`;
// 睡着，偶尔睁开一只眼看看
const CAT = `<path d="M138 46C151 52 157 65 154 79C152.500 87 156 93 163 92" class="ln" stroke-width="8" ${move('frTail', 5, '138px 46px')}/>
  <g fill="var(--fr-ink)"><path d="M62 56C62 42 70 33 82 30C92 17 118 11 134 23C146 32 150 46 145 59C132 45 116 39 100 39C85 39 72 45 62 56Z" ${move('frPurr', 3.4, '105px 40px')}/>
  <path d="M51 42C51 32 54 22 56 15C57 12.300 60 12.300 62 14.500L68 21C72 20.200 77 20.200 81 21.200L87 15C89 13 91.500 13.500 92 16C94 23 96 32 95.500 42C95 53 85 59 73 59C61 59 51.500 53 51 42Z"/></g>
  <g fill="none" stroke="var(--fr-paper)" stroke-width="2.800" stroke-linecap="round"><path d="M60 41c2 3.400 6.500 3.400 8.500 0"/><path class="shut" d="M78 41c2 3.400 6.500 3.400 8.500 0"/></g>
  <g class="peek"><ellipse cx="82.300" cy="41" rx="4.600" ry="4.200" fill="#F1E9C9"/><ellipse cx="81.200" cy="41" rx="1.500" ry="3.200" fill="#26231E"/></g>
  <path d="M71 47h4.600l-2.300 2.800z" fill="#E9A98D"/><g class="zz">${line('M34 33h8l-8 9h8', 2.8)}${line('M21 15h6.500l-6.500 7.500h6.500', 2.8)}</g>`;
// 头像当成小星球，大鹅带着三只小鹅绕着走
const GOOSE = `${line('M96 30v8h4M105 29.500v8.500h4', 2.6, 'class="foot"').replaceAll('class="ln"', 'class="ln foot"')}<path d="M83 13C87 12 91 15 96 14.500C103 14 107 11 108 5C108.800-1.500 113-5 117.500-4C121.800-3 122.800 1.500 121 5.500C118.500 10 116.800 13 116.500 18C116 27 109 31.500 100 31.500C90 31.500 84 26.500 83.300 20C83 17.500 81.500 15 83 13Z" fill="#fff"/>
  ${line('M83 13C87 12 91 15 96 14.500C103 14 107 11 108 5C108.800-1.500 113-5 117.500-4C121.800-3 122.800 1.500 121 5.500C118.500 10 116.800 13 116.500 18C116 27 109 31.500 100 31.500C90 31.500 84 26.500 83.300 20C83 17.500 81.500 15 83 13Z', 2.8, 'style="stroke:#37342E"')}<path d="M121.500-.8L131 3L121 5.200Z" fill="#E98A5B" stroke="#37342E" stroke-width="2.200" stroke-linejoin="round"/><circle cx="116.500" cy=".8" r="1.500" fill="#37342E"/>${line('M92 20.500c3.500 5 11 5 15 0', 2.4, 'style="stroke:#37342E"')}`;
const GOSLING = `${line('M98 34v4M103 34v4', 2.2, 'style="stroke:#E98A5B"')}<path d="M91.500 25C94 25.500 96 26 98.500 25C99 20.500 102 18 105.500 18.500C109.500 19 111 23 109.500 26.500C108.500 32 105 35 100 35C95 35 91 31 91.500 25Z" fill="#FBEBBF" stroke="#37342E" stroke-width="2.400" stroke-linejoin="round"/><path d="M110.300 21.500l5.200 2-5.200 1.800z" fill="#E98A5B"/><circle cx="106.500" cy="22.500" r="1.200" fill="#37342E"/>`;
const walk = (deg, body, sec) => `<g transform="rotate(${deg} 100 100)"><g ${move('frWalk', sec, '100px 38px')}>${body}</g></g>`;
const GEESE = `<g style="animation:frSpin 26s linear infinite">${walk(38, GOOSE.replace(/stroke-width="2.6"/, 'stroke-width="2.6" style="stroke:#E98A5B"'), 0.9)}${walk(6, GOSLING, 0.56)}${walk(-13, GOSLING, 0.52)}${walk(-42, GOSLING, 0.34)}</g>`;

// ---------- 动感 ----------
const EQ = Array.from({ length: 44 }, (_, i) => { // 一圈跳动的彩条，长短和快慢看着乱，其实每次都一样
  const r = (n) => ((Math.sin((i + 1) * n) * 43758.5453) % 1 + 1) % 1, a = (i * 360) / 44;
  return `<g transform="translate(100 100) rotate(${a.toFixed(2)}) translate(0 -66) scale(1 -1)"><rect class="eqb" x="-2.600" width="5.200" height="${(20 + r(12.9898) * 12).toFixed(1)}" rx="2.600" fill="hsl(${Math.round(a + 340) % 360} 66% 63%)" style="--d:${(.45 + r(78.233) * .5).toFixed(2)}s;--w:-${(r(37.719) * 2).toFixed(2)}s"/></g>`;
}).join('');
// 锦鲤池：水一层、鱼一层，各自整层转，省电
const POND = `<circle cx="100" cy="100" r="75" fill="none" stroke="#A9DDD6" stroke-width="25"/><circle cx="100" cy="100" r="86" fill="none" stroke="#7CC7C6" stroke-width="4"/>${[[67, 26, 34, 2.2], [76, 40, 45, 2.2], [82, 22, 52, 1.8]].map(([r, a, b, w]) => `<circle cx="100" cy="100" r="${r}" fill="none" stroke="#fff" stroke-width="${w}" stroke-linecap="round" stroke-dasharray="${a} ${b}" opacity=".85"/>`).join('')}`;
const LILY = (deg, r, s) => { const [x, y] = at(r, deg); return `<g transform="translate(${x} ${y}) rotate(${deg}) scale(${s})"><path d="M0 0L9-6A11 11 0 1 0 10.500 3Z" fill="#6FAE84"/><path d="M0 0L-7-5M0 0L-8 3M0 0L0 9" stroke="#A8D3A9" stroke-width="1.400" stroke-linecap="round" fill="none"/></g>`; };
const KOIS = [[84, KOI.red, 76.5], [204, KOI.black, 76], [324, KOI.gold, 77]].map(([d, c, r]) => koiSvg(curl(r, d, 50), 8.8, c)).join('');
// 由几层叠成的头像框：每层自己整块转，不用重画，省电
const layer = (cls, sty, body) => (t) => `<svg class="fr ${cls}" viewBox="0 0 200 200" aria-hidden="true" style="${t};${sty}">${body}</svg>`;
const AURORA = [['#5FD9B0', .75, 18, 3, 0], ['#5BB7F0', .6, 25, 4, 40], ['#A583F0', .55, 33, 3, 90]].map(([c, o, sec, n, ph], i) => layer('fr-spin', `--s:${sec}s${i % 2 ? ';animation-direction:reverse' : ''}`, `<path fill-rule="evenodd" fill="${c}" fill-opacity="${o}" d="${wavy((d) => 78 + 10 * cos(d * n + ph) + 4 * cos(d * (n + 2)))}"/>`));
const FIZZ = [[1, 3.2, 0, 8], [1, 3.2, .8, 5.5], [1, 3.2, 1.6, 9.5], [1, 3.2, 2.4, 6.5], [-1, 3.6, .4, 9], [-1, 3.6, 1.3, 6], [-1, 3.6, 2.2, 7], [-1, 3.6, 3.1, 5]].map(([side, sec, w, r]) => layer('fr-fizz', `--k:${side};--s:${sec}s;--w:-${w}s`, `<circle cx="100" cy="16" r="${r}" fill="#EAFBFF" fill-opacity=".85" stroke="#4FB3DE" stroke-width="2"/><circle cx="${100 - r * .3}" cy="${16 - r * .3}" r="${r * .25}" fill="#fff"/>`));
const spin = (sec, body, back = false) => layer('fr-spin', `--s:${sec}s${back ? ';animation-direction:reverse' : ''}`, body);
const band = (cls, sec, back = false) => (t) => `<i class="fr fr-band fr-spin ${cls}" style="${t};--s:${sec}s${back ? ';animation-direction:reverse' : ''}"></i>`; // 渐变色的细圈，颜色在 shop.css
const MOON = spin(16, `<g fill="none" stroke="#9DABC6" stroke-width="2.200" stroke-dasharray="1.500 7.500" stroke-linecap="round"><path d="${arc(76, 14, 167)}"/><path d="${arc(76, 194, 347)}"/></g><g transform="translate(100 24)"><circle r="8" fill="#FFB92E"/>${Array.from({ length: 8 }, (_, i) => `<path d="M0-11V-14" transform="rotate(${i * 45})" stroke="#FFB92E" stroke-width="2.600" stroke-linecap="round"/>`).join('')}</g><path transform="translate(100 176) rotate(180)" d="M3-9.500A9.500 9.500 0 1 0 9.500 3A7.800 7.800 0 0 1 3-9.500Z" fill="#8C9BE0"/>`);
const ORBIT = [['#F0709E', 0, 7], ['#F2A62B', 60, 9], ['#4FA9E8', 120, 11]].map(([c, r, sec], i) => { const [x, y] = at(91, 90 + r); return spin(sec, `<ellipse cx="100" cy="100" rx="91" ry="70" fill="none" stroke="${c}" stroke-width="3" transform="rotate(${r} 100 100)"/><circle cx="${x}" cy="${y}" r="5" fill="${c}"/>`, i % 2); });
const WAVES = [['#2F8FD0', 9, 72, 3.6], ['#5FC1E0', 12, 78, 3], ['#A5DDEB', 15, 84, 2.4]].map(([c, sec, r, w], i) => spin(sec, `<path fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" d="M${Array.from({ length: 180 }, (_, k) => at(r + 3.2 * cos(k * 18), k * 2)).join('L')}Z"/>`, i % 2));
const TIPS = spin(2.8, [[150, '#F0567F'], [330, '#3E9BE8']].map(([d, c]) => { const [x, y] = at(72.5, d); return `<circle cx="${x}" cy="${y}" r="5" fill="${c}"/>`; }).join(''));
export const FRAMES = {
  cookie: { name: '曲奇', desc: '一圈软软的波浪边', series: 'block', art: () => shape(wavy((d) => 80 + 5 * cos(d * 10)), '#A9BFA6', 40) },
  clover: { name: '四叶', desc: '四片叶子，转得很慢', series: 'block', art: () => shape(wavy((d) => 78 + 11 * cos(d * 4)), '#A7BDD4', 50) },
  sun: { name: '小太阳', desc: '十二个圆圆的尖', series: 'block', art: () => shape(spiky(12, 100, 66), '#E08F70', 44) },
  overlap: { name: '叠色', desc: '两片颜色叠在一起，朝相反方向转', series: 'block', art: () => shape(wavy((d) => 78 + 8 * cos(d * 5)), '#E9A48A', 36) + shape(wavy((d) => 78 + 8 * cos(d * 5 + 90)), '#A9BFD8', 52, true) },
  offset: { name: '错位', desc: '两个圆，怎么都对不齐', series: 'line', art: () => `<circle cx="100" cy="100" r="74" class="ln" stroke-width="3"/><circle cx="106" cy="100" r="74" class="ln hot" stroke-width="3" style="animation:frSpin 14s linear infinite"/>` },
  gap: { name: '缺口', desc: '一个圆，缺的那块变成了点', series: 'line', art: () => `<g style="animation:frSpin 20s linear infinite">${line(arc(75, 16, 344), 3.6)}<circle cx="100" cy="25" r="6" fill="#D97757"/></g>` },
  quote: { name: '引号', desc: '给你的名字加上引号', series: 'line', art: () => `<g ${move('frBreathe', 4)}>${line('M27 66V27H66', 5.5)}<path class="ln hot" stroke-width="5.500" d="M173 134V173H134"/></g>` },
  tick: { name: '秒针', desc: '真的会走的表，时针分针都对得上', series: 'line', art: () => `${Array.from({ length: 60 }, (_, i) => line(`M${at(74, i * 6)}L${at(i % 5 ? 79 : 83, i * 6)}`, i % 5 ? 1.8 : 2.6, `opacity="${i % 5 ? 0.35 : 0.8}"`)).join('')}
    <g class="clock">${line(`M${at(70, 0)}L${at(80, 0)}`, 7, 'style="animation:frSpin 43200s linear infinite"')}${line(`M${at(70, 0)}L${at(90, 0)}`, 4.4, 'style="animation:frSpin 3600s linear infinite"')}<path class="ln hot" stroke-width="4" d="M${at(69, 0)}L${at(94, 0)}" style="animation:frSpin 60s steps(60) infinite"/></g>` },
  sprout: { name: '发芽', desc: '头顶长出一棵小苗，风一吹就晃', series: 'pal', art: () => SPROUT },
  rain: { name: '小雨云', desc: '只下在你一个人头上', series: 'pal', art: () => RAIN },
  phones: { name: '耳机', desc: '听歌呢，别吵', series: 'pal', art: () => PHONES },
  cat: { name: '打盹猫', desc: '睡着了，偶尔睁一只眼看看你', series: 'pal', art: () => CAT },
  ripple: { name: '涟漪', desc: '像往水里丢了颗石子，一圈一圈荡开', series: 'live', art: () => ['#4FB6D8', '#7C9BE8', '#5FC9B5'].map((c, i) => `<circle class="rpl" style="--w:-${(i * 1.2).toFixed(1)}s" cx="100" cy="100" r="64" fill="none" stroke="${c}" stroke-width="5"/>`).join('') + '<circle cx="100" cy="100" r="64.500" fill="none" stroke="#5BB9DB" stroke-width="4"/>' },
  flow: { name: '流彩', desc: '一条细细的彩线绕着流', series: 'live', layers: [band('b-flow', 4)] },
  holo: { name: '镭射', desc: '细细一圈，反光绕着跑', series: 'live', layers: [band('b-holo', 14), band('b-glint', 3.5)] },
  chase: { name: '追逐', desc: '两道光你追我赶，永远差一点', series: 'live', layers: [band('b-chase', 2.8), TIPS] },
  wave: { name: '浪花', desc: '三条波浪线，一高一低地晃', series: 'live', layers: WAVES },
  orbit: { name: '环绕', desc: '三条细线，像电子绕着原子', series: 'live', layers: ORBIT },
  moon: { name: '日月', desc: '太阳在一边，月亮在另一边，绕着你慢慢转', series: 'live', layers: [MOON] },
  aurora: { name: '极光', desc: '几条光带叠在一起，慢慢飘', series: 'live', layers: AURORA },
  soda: { name: '汽水', desc: '泡泡从底下贴着头像往上冒，到顶就破', series: 'live', layers: [(t) => `<i class="fr fr-soda" style="${t}"></i>`, ...FIZZ] },
  eq: { name: '音浪', desc: '一圈彩条跟着节奏跳，停不下来', series: 'live', art: () => EQ },
  koi: { name: '锦鲤池', desc: '三条锦鲤绕着你游，一圈又一圈', series: 'pal', under: () => POND + LILY(28, 80, .85) + LILY(160, 79, .7) + LILY(270, 81, .75), art: () => KOIS },
  geese: { name: '遛鹅', desc: '大鹅带着三只小鹅绕圈散步，最后一只总是跟不上', series: 'pal', art: () => GEESE },
};
export const SERIES = { block: '色块', line: '细线', live: '动感', pal: '小家伙' };
export const frameHtml = (key) => {
  const f = FRAMES[key];
  if (!f) return '';
  // --t 让动画接着全站的时间走，牌桌重画时不会从头开始；--now 是今天过了多少秒，给「秒针」用
  const d = new Date(), now = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds() + d.getMilliseconds() / 1000;
  const t = `--t:-${(performance.now() / 1000).toFixed(2)}s`, under = f.under ? `<svg class="fr f-${key}-u" viewBox="0 0 200 200" aria-hidden="true" style="${t}">${f.under()}</svg>` : '';
  if (f.layers) return f.layers.map((l) => l(t)).join('');
  return `${under}<svg class="fr f-${key}" viewBox="0 0 200 200" aria-hidden="true" style="${t}${key === 'tick' ? `;--now:-${now.toFixed(2)}s` : ''}">${f.art()}</svg>`;
};
