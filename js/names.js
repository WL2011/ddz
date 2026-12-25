// 商店里的「名字」：nameFx(名字, 效果) 给出带效果的 HTML，没有效果就给空字符串。样子在 names.css
const TONES = { coral: '珊瑚', sea: '海蓝', pine: '松绿', berry: '莓粉', grape: '葡萄', ink: '墨色' };
export const NAMES = {
  ...Object.fromEntries(Object.entries(TONES).map(([k, n]) => [`tone-${k}`, { name: `渐次·${n}`, desc: '一个字比一个字偏一点，像色卡排开' }])),
  wave: { name: '波浪线', desc: '底下一条线，慢慢往前游' },
  off: { name: '错位印刷', desc: '两层颜色没对齐，偶尔跳一下' },
  hollow: { name: '空心字', desc: '颜色一个字一个字填过去，大字只有轮廓' },
  mark: { name: '荧光笔', desc: '像被人划了重点，隔几秒重划一遍' },
  goose: { name: '大鹅散步', desc: '一只鹅走来走去，踩到哪个字哪个就扁一下' },
};
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const letters = (s) => (window.Intl?.Segmenter ? [...new Intl.Segmenter('zh').segment(s)].map((x) => x.segment) : [...s]);
const GOOSE = '<svg viewBox="0 0 40 40" aria-hidden="true"><g stroke="#37342E" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><path d="M16 33v5h3M22 33v5h3" fill="none" stroke="#E08F70"/><path d="M4 21c4 0 6 2 11 1 5 0 8-3 8-9 0-5 3-8 7-8s6 4 5 8c-2 4-4 6-4 10 0 7-6 11-13 11S5 30 4 21Z" fill="#fff"/><path d="M35 9l5 2.500-5 2.500Z" fill="#E08F70"/></g><circle cx="30.500" cy="10" r="1.500" fill="#37342E"/></svg>';

// --t 让动画接着原来的节奏走，牌桌重画时不会从头开始。
// admin：管理员自带的流动彩色和买的效果叠在一起；渐次、错位印刷自己就是颜色，直接盖掉管理员的
export function nameFx(name, k, admin = false) {
  if (!NAMES[k]) return '';
  const s = String(name ?? ''), t = `--t:-${(performance.now() / 1000).toFixed(2)}s`;
  const [kind, color] = k.split('-'), both = admin && !['tone', 'off'].includes(kind), adm = both ? ' adm' : '';
  if (!['tone', 'hollow', 'goose'].includes(kind)) return `<span class="nfx n-${kind}${adm}" style="${t}">${both ? `<span class="admin-name">${esc(s)}</span>` : esc(s)}</span>`;
  const a = letters(s);
  return `<span class="nfx n-${kind}${color ? ` t-${color}` : ''}${adm}" style="${t};--c:${a.length}">${a.map((x, i) => `<span style="--i:${i}">${esc(x)}</span>`).join('')}${kind === 'goose' ? GOOSE : ''}</span>`;
}
