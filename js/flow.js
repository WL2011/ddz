// 省电：颜色会流动的名字。
// 直接在字上挪底色，浏览器每一帧都要重画，还会带着全页动画一起重算。
// 这里把字印成一张遮罩，下面垫一条加长的彩色整块平移，看着一样，但不用重画。
// 名字太长被省略、换行，或者浏览器不支持时，什么都不做，样式表里原来的画法照样能用。
const SEL = '.n-sunset, .n-rainbow, .n-shine, .n-sea, .n-soda > span, .n-spark:not(.adm) > span, .admin-name';
const MARK = '.n-mark, .n-off'; // 不用印遮罩，只看有没有被截短
const made = new Map(); // 同一个名字只印一次；图留着，牌桌重画时马上能用
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// 自己或外面几层有没有把它截短
const cut = (el) => { for (let e = el, i = 0; e && i < 4; e = e.parentElement, i++) if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth && getComputedStyle(e).overflowX !== 'visible') return true; return false; };

function stencil(el, node) {
  const box = el.getBoundingClientRect(), range = document.createRange();
  range.selectNodeContents(node);
  const lines = range.getClientRects();
  if (lines.length !== 1 || !box.width || !el.offsetWidth) return null;
  const k = Math.abs(box.width - el.offsetWidth) < 1 ? 1 : box.width / el.offsetWidth, r = lines[0]; // 正在放大缩小的弹窗里，量到的要换算回来
  const c = getComputedStyle(el), dpr = Math.max(devicePixelRatio || 1, 1), w = Math.ceil(box.width / k), h = Math.ceil(box.height / k), x = (r.left - box.left) / k, y = (r.top - box.top) / k;
  const key = [node.data, c.font, c.letterSpacing, dpr, w, h, x.toFixed(1), y.toFixed(1)].join('|');
  if (made.has(key)) return made.get(key);
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(w * dpr); cv.height = Math.ceil(h * dpr);
  const g = cv.getContext('2d');
  g.scale(dpr, dpr); g.font = c.font;
  if (c.letterSpacing !== 'normal') g.letterSpacing = c.letterSpacing;
  g.fillText(node.data, x, y + g.measureText(node.data).fontBoundingBoxAscent);
  const url = cv.toDataURL(), img = new Image(), m = { url: `url(${url})`, size: `${cv.width / dpr}px ${cv.height / dpr}px`, img, ok: false };
  img.src = url;
  m.wait = img.decode().then(() => { m.ok = true; }, () => {});
  if (made.size > 200) made.clear();
  made.set(key, m);
  return m;
}
function wear(el, m) {
  el.style.setProperty('--m', m.url); el.style.setProperty('--ms', m.size);
  el.classList.add('flowing');
}
function flow(el) {
  if (el.classList.contains('flowing') || el.childNodes.length !== 1 || el.firstChild.nodeType !== 3 || cut(el)) return;
  const inline = getComputedStyle(el).display === 'inline';
  if (inline) el.style.display = 'inline-block';
  const m = stencil(el, el.firstChild);
  if (!m) { if (inline) el.style.display = ''; return; }
  if (m.ok) wear(el, m); else m.wait.then(() => { if (m.ok && el.isConnected) wear(el, m); });
}
function scan(root) {
  if (calm.matches || !CSS.supports('overflow', 'clip')) return;
  const all = (s) => [...(root.matches?.(s) ? [root] : []), ...root.querySelectorAll(s)];
  all(SEL).forEach(flow);
  all(MARK).forEach((el) => { if (!(el.matches('.n-mark') && el.closest('.nbig')) && !cut(el)) el.classList.add('flowing'); });
}
function redo() {
  document.querySelectorAll('.flowing').forEach((el) => { el.classList.remove('flowing'); el.style.display = ''; });
  scan(document.body);
}
export function startFlow() {
  scan(document.body);
  new MutationObserver((list) => {
    const seen = new Set();
    for (const r of list) for (const n of r.addedNodes) { const el = n.nodeType === 1 ? n : n.parentElement; if (el?.isConnected) seen.add(el); }
    seen.forEach(scan);
  }).observe(document.body, { childList: true, subtree: true });
  let t; const later = () => { clearTimeout(t); t = setTimeout(redo, 150); };
  addEventListener('resize', later);
  new MutationObserver(later).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-game'] });
}
