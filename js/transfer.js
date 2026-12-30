// 转账：选人、填数量、确认；下面是最近的记录
import { esc, fmt, beans, ava, nameHtml, modal, confirmBox, rpc, toast, ago, loadWallet } from './app.js';

export async function openTransfer() {
  let info;
  try { info = await rpc('hub_transfer_info'); } catch { return; }
  const people = info.people;
  let to = null, q = '';
  modal(`
    <h3 class="serif">转账</h3>
    <p class="muted">你有 <b class="tr-mine">${fmt(info.beans)}</b> 豆${info.busy ? '。这局还没打完，打完才能转' : '，转出去就不能撤回'}</p>
    ${people.length > 8 ? '<input class="tr-find" type="search" placeholder="搜索名字" aria-label="搜索名字">' : ''}
    <div class="tr-people"></div>
    <div class="tr-amt">
      <input class="tr-num" type="number" min="1" step="1" inputmode="numeric" placeholder="转多少豆" aria-label="转多少豆">
      <div class="tr-quick">${[1000, 10000, 100000].map((n) => `<button type="button" class="chip-btn" data-n="${n}">${fmt(n)}</button>`).join('')}<button type="button" class="chip-btn" data-n="all">全部</button></div>
    </div>
    <div class="modal-row"><button class="btn ghost" data-x="no">关闭</button><button class="btn primary" data-x="ok" disabled>转账</button></div>
    <div class="tr-log"></div>`, (w, done) => {
    w.querySelector('.modal-box').classList.add('transfer');
    const box = w.querySelector('.tr-people'), num = w.querySelector('.tr-num'), ok = w.querySelector('[data-x=ok]');
    const amount = () => { const v = Number(num.value); return Number.isInteger(v) && v > 0 ? v : 0; };
    const paint = () => {
      const n = amount();
      box.querySelectorAll('[data-to]').forEach((b) => b.classList.toggle('on', b.dataset.to === to));
      num.classList.toggle('bad', n > info.beans);
      ok.disabled = info.busy || !to || !n || n > info.beans;
      ok.textContent = n > info.beans ? '豆不够' : '转账';
    };
    const list = () => {
      const show = people.filter((p) => p.name.toLowerCase().includes(q));
      box.innerHTML = show.length ? show.map((p) => `<button type="button" class="tr-p" data-to="${p.id}">${ava(p, 'xs')}<span class="tr-name">${nameHtml(p.name, p.admin, '', p.look?.n)}</span>${beans(p.beans)}</button>`).join('')
        : `<p class="muted">${people.length ? '没有这个名字' : '还没有别的玩家'}</p>`;
      paint();
    };
    const log = () => {
      w.querySelector('.tr-log').innerHTML = info.log.length ? `<h4>最近的转账</h4>${info.log.map((t) => `<div class="tr-row"><span class="tr-who">${t.out ? '转给' : '收到'} ${esc(t.name)}</span><b class="${t.out ? 'out' : 'in'}">${t.out ? '-' : '+'}${fmt(t.amount)}</b><small class="muted">${ago(t.at)}</small></div>`).join('')}` : '';
    };
    list(); log();
    w.querySelector('.tr-find')?.addEventListener('input', (e) => { q = e.target.value.trim().toLowerCase(); list(); });
    num.addEventListener('input', paint);
    w.addEventListener('click', async (e) => {
      const p = e.target.closest('[data-to]'), n = e.target.closest('[data-n]')?.dataset.n, x = e.target.closest('[data-x]')?.dataset.x;
      if (p) { to = p.dataset.to; paint(); }
      if (n) { num.value = n === 'all' ? info.beans : n; paint(); }
      if (x === 'no') done(null);
      if (x === 'ok') {
        const v = amount(), who = people.find((y) => y.id === to);
        ok.disabled = true;
        if (!await confirmBox(`转给「${who.name}」`, `转 ${fmt(v)} 豆，转完你还剩 ${fmt(info.beans - v)} 豆。转出去就不能撤回。`, '确认转账')) { paint(); return; }
        try { await rpc('hub_transfer', { p_to: to, p_amount: v }); } catch { paint(); return; }
        toast(`已转给 ${who.name} ${fmt(v)} 豆`);
        done(true);
        loadWallet();
      }
    });
  });
}

// 别人转来的，钱包读到时提示一次
export function incomingToast(list) {
  if (!list?.length) return;
  const sum = list.reduce((a, t) => a + t.amount, 0), names = [...new Set(list.map((t) => t.name))];
  toast(`${names.length > 2 ? `${names.slice(0, 2).join('、')} 等人` : names.join('、')} 给你转了 ${fmt(sum)} 豆`);
}
