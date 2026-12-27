// 商店里的「名字」：nameFx(名字, 效果) 给出带效果的 HTML，没有效果就给空字符串。样子在 names.css
import { KOI, koiSvg, swim } from './koi.js';
const TONES = { coral: '珊瑚', sea: '海蓝', pine: '松绿', berry: '莓粉', grape: '葡萄', ink: '墨色' };
const NEON = { pink: '粉', cyan: '青', blue: '蓝', green: '绿', grape: '紫', orange: '橙' };
export const NAMES = {
  ...Object.fromEntries(Object.entries(TONES).map(([k, n]) => [`tone-${k}`, { name: `渐次·${n}`, desc: '一个字比一个字偏一点，像色卡排开' }])),
  wave: { name: '波浪线', desc: '底下一条线，慢慢往前游' },
  off: { name: '错位印刷', desc: '两层颜色没对齐，偶尔跳一下' },
  hollow: { name: '空心字', desc: '颜色一个字一个字填过去，大字只有轮廓' },
  mark: { name: '荧光笔', desc: '像被人划了重点，隔几秒重划一遍' },
  sunset: { name: '日落', desc: '橙、粉、紫，像傍晚的天慢慢流过去' },
  shine: { name: '流光', desc: '一道亮光从字上扫过' },
  ...Object.fromEntries(Object.entries(NEON).map(([k, n]) => [`neon-${k}`, { name: `霓虹灯·${n}`, desc: '会发光，偶尔接触不良闪一下' }])),
  sea: { name: '海浪', desc: '字里装着水，一晃一晃的' },
  soda: { name: '汽水', desc: '咕嘟咕嘟往上冒泡泡' },
  rainbow: { name: '彩虹', desc: '七种颜色一直流' },
  spark: { name: '星星眼', desc: '旁边有小星星一闪一闪' },
  goose: { name: '大鹅散步', desc: '一只鹅走来走去，踩到哪个字哪个就扁一下' },
  koi: { name: '锦鲤戏水', desc: '锦鲤从字底下游过去，游到哪个字，哪个就浮起来变红' },
};
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const letters = (s) => (window.Intl?.Segmenter ? [...new Intl.Segmenter('zh').segment(s)].map((x) => x.segment) : [...s]);
const GOOSE = '<i class="gw"><svg viewBox="0 0 40 40" aria-hidden="true"><g stroke="#37342E" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><path d="M16 33v5h3M22 33v5h3" fill="none" stroke="#E08F70"/><path d="M4 21c4 0 6 2 11 1 5 0 8-3 8-9 0-5 3-8 7-8s6 4 5 8c-2 4-4 6-4 10 0 7-6 11-13 11S5 30 4 21Z" fill="#fff"/><path d="M35 9l5 2.500-5 2.500Z" fill="#E08F70"/></g><circle cx="30.500" cy="10" r="1.500" fill="#37342E"/></svg></i>';

const FISH = `<i class="kw"><i><svg viewBox="0 0 64 26" aria-hidden="true"><g transform="translate(62 13)">${koiSvg(swim(42, 3, .6), 7.6, KOI.red)}</g></svg></i></i>`;
// --t 让动画接着原来的节奏走，牌桌重画时不会从头开始。
const STARS = ['#F2A62B', '#F0709E', '#5B9FF0'].map((c) => `<svg viewBox="-10 -10 20 20" aria-hidden="true"><path d="M0-10C1-2 2-1 10 0C2 1 1 2 0 10C-1 2-2 1-10 0C-2-1-1-2 0-10Z" fill="${c}"/></svg>`).join('');
const BUBBLES = [[4, 2, 0], [27, 2.6, 1.1], [52, 1.9, .5], [74, 2.4, 1.7], [92, 2.1, .9]].map(([x, d, w]) => `<i style="left:${x}%;--d:${d}s;--w:-${w}s"></i>`).join('');
const EXTRA = { spark: STARS, soda: BUBBLES };
// admin：管理员自带的流动彩色和买的效果叠在一起；本身就是颜色的（渐次、错位印刷、日落这些）直接盖掉管理员的
export function nameFx(name, k, admin = false) {
  if (!NAMES[k]) return '';
  const s = String(name ?? ''), t = `--t:-${(performance.now() / 1000).toFixed(2)}s`;
  const [kind, color] = k.split('-'), both = admin && !['tone', 'off', 'sunset', 'shine', 'rainbow', 'neon', 'sea', 'soda'].includes(kind), adm = both ? ' adm' : '';
  if (!['tone', 'hollow', 'goose', 'koi'].includes(kind)) return `<span class="nfx n-${kind}${color ? ` t-${color}` : ''}${adm}" style="${t}"${kind === 'off' ? ` data-x="${esc(s)}"` : ''}>${both ? `<span class="admin-name">${esc(s)}</span>` : EXTRA[kind] ? `<span>${esc(s)}</span>` : esc(s)}${kind === 'off' ? `<i aria-hidden="true">${esc(s)}</i>` : EXTRA[kind] || ''}</span>`;
  const a = letters(s);
  return `<span class="nfx n-${kind}${color ? ` t-${color}` : ''}${adm}" style="${t};--c:${a.length}">${a.map((x, i) => `<span style="--i:${i}"${kind === 'hollow' || kind === 'koi' ? ` data-x="${esc(x)}"` : ''}>${esc(x)}</span>`).join('')}${kind === 'goose' ? GOOSE : kind === 'koi' ? FISH : ''}</span>`;
}
