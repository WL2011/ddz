// 换页面内容，但 keep 里的那几块（聊天框、描述框）一直是同一个，不拆掉重建：
// 中文输入法拼到一半时输入框要是被换掉，拼音就断了。它们必须直接放在 .page 下面
export function paint($app, html, keep) {
  const page = $app.querySelector(':scope > .page');
  const kept = page ? keep.map((id) => page.querySelector(`:scope > #${id}`)) : [];
  if (!page || kept.some((k) => !k)) { $app.innerHTML = html; return; }
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  const next = t.content.firstElementChild;
  if (page.className !== next.className) page.className = next.className;
  for (const c of [...page.childNodes]) if (!kept.includes(c)) c.remove();
  let ref = page.firstChild;
  for (const c of [...next.childNodes]) {
    const k = kept.find((x) => x.id === c.id);
    if (k) ref = k.nextSibling; else page.insertBefore(c, ref);
  }
}
