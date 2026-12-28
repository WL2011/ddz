// 成就和称号、扔鸡蛋番茄、玩法介绍、娱乐模式的技能牌和暗地主
import { S, esc, toast, rpc, modal, fmt, cardHtml, miniCards, bySeat, me, loadRoom, FUN_ART, funStage, skinAttr, loadWallet } from './app.js';
import * as R from './rules.js';
import { TOSS } from './toss.js';

// ---------- 称号 ----------
export const titleTag = (t) => (t?.n ? `<span class="title-tag t${+t.t}">${esc(t.n)}</span>` : '');

export function openAchievements() {
  return modal(`
    <div class="ach-head"><div><h3 class="serif">成就</h3><p class="muted" id="achSum">正在加载…</p></div><button class="btn sm ghost" data-x="close">关闭</button></div>
    <div class="ach-wear" id="achWear"></div>
    <div class="ach-list" id="achList"></div>`, (w, done) => {
    w.querySelector('.modal-box').classList.add('ach');
    w.querySelector('[data-x=close]').onclick = () => done(null);
    let data = null;
    const draw = () => {
      const got = data.list.filter((a) => a.got), cur = got.find((a) => a.k === data.title);
      w.querySelector('#achSum').textContent = `拿到 ${got.length} / ${data.list.length}，只能佩戴一个`;
      w.querySelector('#achWear').innerHTML = cur
        ? `<span class="muted">正在佩戴</span>${titleTag({ n: cur.name, t: cur.tier })}<button class="link-btn" data-wear="">摘下</button>`
        : `<span class="muted">${got.length ? '现在没有佩戴称号' : '还没有成就，去玩几局吧'}</span>`;
      w.querySelector('#achList').innerHTML = [...data.list].sort((a, b) => b.got - a.got).map((a) => `
        <div class="ach-item${a.got ? ' got' : ''}">
          <div class="ach-top">${titleTag({ n: a.name, t: a.tier })}${!a.got ? '' : a.k === data.title ? '<span class="ach-on">佩戴中</span>' : `<button class="btn sm" data-wear="${a.k}">佩戴</button>`}</div>
          <p>${esc(a.descr)}</p>
          ${a.got || a.need < 2 ? '' : `<div class="ach-bar"><i style="width:${Math.round((a.have / a.need) * 100)}%"></i></div>`}
          <div class="ach-foot">${a.got || a.need < 2 ? '' : `<span>${fmt(a.have)} / ${fmt(a.need)}</span>`}<span>${a.owners ? `${fmt(a.owners)} 人拥有此成就` : '还没有人拿到'}</span></div>
        </div>`).join('');
    };
    rpc('hub_my_achievements').then((d) => { data = d; draw(); }).catch(() => done(null));
    w.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-wear]');
      if (!b) return;
      const k = b.dataset.wear || null;
      try { await rpc('hub_set_title', { p_key: k }); } catch { return; }
      data.title = k;
      draw();
      if (S.view === 'room') loadRoom();
    });
  });
}

// 刚拿到的成就：在顶上弹出来，一个一个放
let popping = false;
const pops = [];
export async function checkAchievements() {
  const { data, error } = await S.sb.rpc('hub_new_achievements');
  if (error || !data?.length) return;
  pops.push(...data);
  if (popping) return;
  popping = true;
  while (pops.length) {
    const a = pops.shift();
    const el = document.createElement('div');
    el.className = `ach-pop t${+a.tier}`;
    el.innerHTML = `<span>获得成就</span>${titleTag({ n: a.name, t: a.tier })}<small>${esc(a.descr)}</small>`;
    document.body.appendChild(el);
    await new Promise((r) => setTimeout(r, 2900));
    el.classList.add('out');
    await new Promise((r) => setTimeout(r, 300));
    el.remove();
  }
  popping = false;
}

// ---------- 扔东西 ----------
export const THROW = {
  egg: {
    name: '鸡蛋', desc: '啪叽，蛋黄流一脸',
    bits: ['#FFFDF6', '#F6D8B0', '#FFFDF6', '#FFB924', '#F6D8B0', '#FFFDF6', '#FFB924', '#F6D8B0'],
    fly: '<svg viewBox="0 0 40 40"><path d="M20 3.5c7.4 0 13.4 11 13.4 19.4A13.4 13.4 0 0 1 20 36.5 13.4 13.4 0 0 1 6.6 22.9C6.6 14.5 12.6 3.5 20 3.5Z" fill="#F6D8B0" stroke="#C8965C" stroke-width="1.6"/><path d="M30.8 20c1 8-4 14.5-11 14.5-4 0-7.5-2-9.5-5 9 2.5 17-1 20.5-9.5Z" fill="#E9BD8A" opacity=".75"/><path d="M11.8 18.5c.9-4.5 3-8 6-9.8" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/><g fill="#C8965C" opacity=".55"><circle cx="24" cy="15" r=".9"/><circle cx="21" cy="24" r="1"/><circle cx="26.5" cy="21.5" r=".7"/><circle cx="16" cy="27" r=".8"/></g></svg>',
    hit: '<svg viewBox="0 0 120 130"><path d="M58.1 11.9C60.7 10.4 67.5 7.4 71.4 8.4C75.3 9.4 79.3 14.8 81.4 17.7C83.5 20.6 81.3 24.5 83.8 25.7C86.3 26.8 92.6 23.4 96.6 24.6C100.5 25.8 105.9 29.2 107.5 32.8C109.1 36.5 108.1 42.9 106.4 46.5C104.6 50.1 97.8 52.1 97 54.6C96.2 57.2 100.8 58.7 101.6 62.1C102.5 65.4 103.9 71.3 102.2 74.6C100.6 77.9 94.7 80.8 92 81.8C89.2 82.8 87 78.6 85.7 80.6C84.4 82.6 83.6 90.1 84.2 93.7C84.9 97.3 89.5 99.4 89.7 102.3C90 105.3 87.9 110.5 85.6 111.6C83.3 112.6 78.1 110.6 76 108.4C74 106.3 75.2 101.5 73.3 98.6C71.3 95.6 67 89.7 64.5 90.7C62 91.7 59.4 99.5 58.2 104.4C57 109.4 59.3 116.7 57.4 120.5C55.6 124.2 50.1 127.4 47.2 126.9C44.2 126.4 40.1 121.5 39.7 117.3C39.2 113.2 44.4 107.4 44.4 102C44.5 96.6 41.9 87.5 39.8 85C37.8 82.6 35.7 87.8 32.4 87.1C29.1 86.4 22.4 84.2 20.2 80.8C18 77.5 18.4 70.7 19 67.2C19.5 63.7 24.4 62.2 23.5 59.8C22.5 57.4 15.3 56.4 13.1 53C10.8 49.7 8.9 43.5 10 39.7C11.1 35.8 16.1 31.5 19.7 30C23.3 28.4 29.3 31.4 31.7 30.2C34 29 32.3 25.7 33.7 22.9C35.1 20.1 37.3 15 40.3 13.6C43.3 12.1 49 13.5 51.7 14.1C54.3 14.7 55.1 17.6 56.1 17.2C57.2 16.8 55.6 13.4 58.1 11.9Z" fill="#EFE8DA"/><path d="M58.5 20.4C60.7 19.1 67.1 16.3 70.7 17.2C74.2 18.1 78.2 23.2 79.9 25.7C81.6 28.2 78.9 31.5 80.9 32.3C83 33 88.6 29.2 92.1 30.1C95.6 31 100.6 34.3 102.1 37.7C103.6 41 102.7 47.1 101.1 50.2C99.4 53.3 92.8 54.6 92 56.5C91.2 58.5 95.6 59.3 96.4 62.1C97.2 65 98.4 70.5 97 73.5C95.5 76.5 90 79.3 87.6 80.1C85.2 80.9 83.7 76.6 82.5 78.3C81.4 80 80.1 86.7 80.7 90.4C81.3 94 85.7 97.5 86.1 100.1C86.6 102.7 84.9 105.6 83.4 106.2C81.8 106.9 78.6 106.3 77 104.2C75.3 102.1 75.4 96.5 73.4 93.6C71.3 90.7 67.3 85.8 64.8 86.8C62.3 87.7 59.7 94.5 58.4 99.5C57.1 104.4 58.4 112.8 57 116.4C55.5 120 51.7 121.4 49.5 121C47.4 120.6 44.3 118 44.2 114.1C44 110.2 48.6 103.1 48.6 97.7C48.6 92.4 45.7 84.3 44.1 82C42.5 79.7 41.7 84.7 39 84.1C36.3 83.5 29.9 81.4 27.8 78.4C25.8 75.3 26.3 68.8 26.7 65.9C27.1 62.9 31.4 62.5 30.4 60.8C29.4 59.2 22.6 58.7 20.5 55.8C18.4 53 16.7 47.1 17.7 43.6C18.8 40.1 23.3 35.9 26.6 34.7C29.8 33.4 35.3 36.8 37.3 36.1C39.2 35.3 37.2 32.6 38.4 30.2C39.6 27.9 41.6 23.2 44.3 21.8C47 20.5 52.4 21.8 54.6 22.3C56.8 22.9 57.1 25.5 57.8 25.2C58.4 24.8 56.4 21.7 58.5 20.4Z" fill="#FFFEFA"/><path d="M38 52a19 19 0 0 1 38 0c0 9-6 14-9 20-2 5-1 12-2 17-1 4-7 4-8 0-1-5 0-10-3-14C47 68 38 62 38 52Z" fill="#F79A12"/><circle cx="56" cy="50" r="17.5" fill="#FFB924"/><path d="M45 47c1-6 5-10 11-11" fill="none" stroke="#FFF0B8" stroke-width="4" stroke-linecap="round"/><circle cx="65" cy="59" r="1.8" fill="#FFE08A"/><g transform="translate(91 31) rotate(38) scale(1)"><path d="M-13 3C-12-8-4-13 4-12c6 1 10 6 10 12L9-1 6 5 1 0-3 7-7 1Z" fill="#F6D8B0" stroke="#C8965C" stroke-width="1.6" stroke-linejoin="round"/><path d="M-8-3C-6-7-2-9 2-9" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".85"/></g><g transform="translate(27 24) rotate(-46) scale(0.82)"><path d="M-13 3C-12-8-4-13 4-12c6 1 10 6 10 12L9-1 6 5 1 0-3 7-7 1Z" fill="#F6D8B0" stroke="#C8965C" stroke-width="1.6" stroke-linejoin="round"/><path d="M-8-3C-6-7-2-9 2-9" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".85"/></g><g transform="translate(93 78) rotate(120) scale(0.72)"><path d="M-13 3C-12-8-4-13 4-12c6 1 10 6 10 12L9-1 6 5 1 0-3 7-7 1Z" fill="#F6D8B0" stroke="#C8965C" stroke-width="1.6" stroke-linejoin="round"/><path d="M-8-3C-6-7-2-9 2-9" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".85"/></g></svg>',
  },
  tomato: {
    name: '番茄', desc: '熟透了，很会溅',
    bits: ['#D93426', '#E8402F', '#C9261B', '#F2604C', '#D93426', '#E8402F', '#C9261B', '#4E9A3F'],
    fly: '<svg viewBox="0 0 40 40"><path d="M20 10.5c8-3 15.5 2 15.5 11.200C35.5 31 28.5 36.5 20 36.5S4.5 31 4.5 21.700C4.5 12.5 12 7.5 20 10.5Z" fill="#E5392B" stroke="#A8231A" stroke-width="1.6"/><path d="M33.5 24c-1 7-6.5 11-13.5 11-4.5 0-8.5-1.700-11-4.8 10 2.600 20 .8 24.5-6.200Z" fill="#C22A1E" opacity=".8"/><path d="M8.8 21c0-3.5 1.700-6 4.400-7.200" fill="none" stroke="#FF9A8A" stroke-width="3" stroke-linecap="round"/><path d="M20 11.5c-2.5 2.8-5.5 3.700-9 3.200 1.5-1.700 2.8-3 4.8-3.900-1.900-.7-3.300-1.8-4.300-3.300 3.200-.6 5.900.2 7.700 2L19 4.200h2.600l-.5 5.200c1.900-1.700 4.5-2.5 7.5-1.900-1 1.5-2.5 2.600-4.300 3.300 2 .9 3.300 2.200 4.8 3.900-3.600.5-6.600-.4-9.100-3.200Z" fill="#4E9A3F" stroke="#2F6E29" stroke-width="1.1" stroke-linejoin="round"/></svg>',
    hit: '<svg viewBox="0 0 120 130"><path d="M60.4 15.4C61.2 13.2 58.6 11.2 59.7 9.4C60.8 7.6 64.8 4.2 67 4.5C69.1 4.8 72 9.1 72.6 11.2C73.1 13.2 69.7 14.3 70.3 16.8C70.9 19.3 73.4 24.6 76 26.3C78.6 28 83.8 27.3 85.7 26.9C87.6 26.6 85.9 24.4 87.6 24.2C89.4 23.9 94.9 24 96.2 25.7C97.6 27.4 96.3 32.7 95.6 34.4C95 36.1 93.4 34.2 92.5 35.6C91.5 37.1 88.7 41.1 90.1 43.1C91.4 45 97.2 47.2 100.6 47.6C103.9 47.9 107.7 44.5 110.4 45.2C113.2 46 116.9 49.7 117 52C117 54.3 113.6 58.3 110.9 59.2C108.2 60.2 104.3 56.8 100.9 57.6C97.5 58.4 91.7 61.3 90.4 63.9C89.1 66.4 91.9 71.1 93 72.8C94.1 74.5 96.4 72.4 97.2 74.2C98 75.9 99.3 81.7 97.8 83.6C96.4 85.4 90.5 85.5 88.6 85.2C86.6 84.8 87.8 82.4 86.2 81.5C84.7 80.5 80.3 78.1 79.3 79.6C78.2 81 79 86.7 80 90.2C81 93.7 85 97.6 85.3 100.5C85.5 103.4 83.6 107 81.7 107.8C79.9 108.5 76 107.3 74.1 105C72.3 102.7 72.4 97.2 70.8 94C69.1 90.8 66.1 84.6 64.5 85.7C62.8 86.8 61.4 94.8 60.6 100.7C59.9 106.6 61.4 116.7 60 121.1C58.6 125.4 54.7 126.8 52.4 126.6C50 126.4 46.5 124.1 46.1 119.6C45.6 115.1 49.5 105.6 49.7 99.5C49.8 93.5 48.9 85.5 47 83.2C45.1 81 40.4 84.8 38.5 86.1C36.5 87.5 37.3 90.3 35.3 91.2C33.3 92 28.2 92.6 26.5 91.2C24.9 89.7 25 84.5 25.6 82.5C26.3 80.4 29.2 80.9 30.3 78.8C31.4 76.7 33.8 71.9 32.3 70C30.8 68.1 24.6 67.1 21.2 67.4C17.8 67.6 14.7 71.6 11.9 71.4C9 71.1 4.7 68.1 4.2 65.9C3.8 63.6 6.5 59.1 9 57.7C11.4 56.3 15.9 59 19.1 57.6C22.3 56.1 27.4 51.9 28.4 49C29.4 46.1 26.2 41.8 25 40.1C23.8 38.5 22.1 40.7 21.1 39.1C20.2 37.4 18.2 32.4 19.3 30.5C20.4 28.6 25.7 27.8 27.6 27.8C29.5 27.8 28.7 30.1 30.5 30.6C32.3 31.1 36.9 32.3 38.2 30.6C39.4 28.9 38.9 23.5 38.1 20.5C37.3 17.6 33.6 15.5 33.3 12.9C33 10.4 34.5 6.3 36.3 5.5C38.1 4.6 42.3 5.9 44.1 7.7C45.9 9.5 45.3 13.7 47.1 16.1C48.9 18.6 52.8 22.5 55 22.4C57.2 22.3 59.6 17.5 60.4 15.4Z" fill="#C9261B"/><path d="M68.9 23.6C73.2 23.3 75.7 22.5 78 23.8C80.3 25.2 81.2 28.6 82.7 31.6C84.3 34.7 85.4 38.8 87.2 42.3C89 45.8 92 49.6 93.5 52.8C95 56 96.9 58.8 96.4 61.4C96 64.1 92.5 67.1 90.7 68.5C89 70 86.8 68.9 86 70C85.2 71.1 86.5 73 86 75.1C85.6 77.2 84.9 81.1 83.1 82.6C81.4 84.1 77.7 83.9 75.3 84.1C72.9 84.3 71.4 81.9 68.8 83.7C66.1 85.5 61 90.7 59.3 94.9C57.7 99.2 59.7 106.2 58.8 109.1C57.9 112.1 55.4 112.8 53.9 112.7C52.4 112.5 50.1 111.3 49.9 108.2C49.6 105.1 53.2 98.8 52.4 94.2C51.5 89.6 47 83.1 44.5 80.7C42.1 78.3 40 80.7 37.4 79.9C34.9 79 30.8 77.9 29.3 75.7C27.8 73.5 28.4 69.9 28.5 66.6C28.6 63.3 30 59.5 30 56C30 52.6 28.8 49.3 28.6 46.1C28.4 43 27.5 39.3 28.8 37C30.2 34.7 32.7 34.1 36.6 32.3C40.5 30.4 46.9 27.5 52.2 26C57.6 24.6 64.6 24 68.9 23.6Z" fill="#E8402F"/><circle cx="60" cy="54" r="27" fill="#B91F16"/><circle cx="60" cy="54" r="24.5" fill="#F2604C"/><g transform="rotate(0 60 54)"><path d="M60 50c-7-3-11-9-9-14 2-4 6-5 9-5s7 1 9 5c2 5-2 11-9 14Z" fill="#FFA36B"/><g fill="#FFF0C4"><ellipse cx="55" cy="38" rx="1.9" ry="3.1" transform="rotate(-14 55 38)"/><ellipse cx="65" cy="38" rx="1.9" ry="3.1" transform="rotate(14 65 38)"/><ellipse cx="60" cy="43" rx="1.9" ry="3.1" transform="rotate(0 60 43)"/></g></g><g transform="rotate(120 60 54)"><path d="M60 50c-7-3-11-9-9-14 2-4 6-5 9-5s7 1 9 5c2 5-2 11-9 14Z" fill="#FFA36B"/><g fill="#FFF0C4"><ellipse cx="55" cy="38" rx="1.9" ry="3.1" transform="rotate(-14 55 38)"/><ellipse cx="65" cy="38" rx="1.9" ry="3.1" transform="rotate(14 65 38)"/><ellipse cx="60" cy="43" rx="1.9" ry="3.1" transform="rotate(0 60 43)"/></g></g><g transform="rotate(240 60 54)"><path d="M60 50c-7-3-11-9-9-14 2-4 6-5 9-5s7 1 9 5c2 5-2 11-9 14Z" fill="#FFA36B"/><g fill="#FFF0C4"><ellipse cx="55" cy="38" rx="1.9" ry="3.1" transform="rotate(-14 55 38)"/><ellipse cx="65" cy="38" rx="1.9" ry="3.1" transform="rotate(14 65 38)"/><ellipse cx="60" cy="43" rx="1.9" ry="3.1" transform="rotate(0 60 43)"/></g></g><circle cx="60" cy="54" r="3.4" fill="#FF9C86"/><g transform="translate(33 27) rotate(-18) scale(.95)"><path d="M0 0C-4-5-11-7-17-4-12-1-8 1-5 3-9 7-11 12-9 17-5 14-2 10 0 6 3 10 7 13 12 13 11 8 8 4 5 2 9 0 13-4 14-9 8-9 3-5 0 0Z" fill="#4E9A3F" stroke="#2F6E29" stroke-width="1.4" stroke-linejoin="round"/></g><g fill="#D93426"><circle cx="103" cy="17" r="4.2"/><circle cx="12" cy="86" r="3.6"/><circle cx="101" cy="101" r="3"/><circle cx="24" cy="6" r="2.6"/></g></svg>',
  },
};
Object.assign(THROW, TOSS);
const headOf = (uid) => document.querySelector(`[data-head="${CSS.escape(uid)}"]`);
const center = (r) => [r.left + r.width / 2, r.top + r.height / 2];

export const throwTip = (p) => (p.user_id === S.uid ? '' : ' title="点一下，扔他"');
let lastThrow = 0;
const lastFrom = {};
// 点别人的头像就扔，从自己有的、打开的里面随机
async function sendThrow(to) {
  if (Date.now() - lastThrow < 120) return; // 只挡住误触的连击
  lastThrow = Date.now();
  if (!S.wallet) await loadWallet(); // 刚刷新还没读到自己选了哪些，读完再扔，别乱扔默认的
  const mine = (S.wallet?.toss || []).filter((x) => THROW[x]), all = mine.length ? mine : ['egg', 'tomato'], k = all[Math.floor(Math.random() * all.length)];
  S.channel?.send({ type: 'broadcast', event: 'throw', payload: { k, to, by: S.uid } });
  throwFx(k, S.uid, to);
}
// 收到别人扔的
export function onThrow(p) {
  if (!p || !THROW[p.k] || typeof p.to !== 'string' || typeof p.by !== 'string') return;
  if (Date.now() - (lastFrom[p.by] || 0) < 40) return; // 网络会把几个挤到一起，别卡太严
  lastFrom[p.by] = Date.now();
  throwFx(p.k, p.by, p.to);
}
const throwFx = (k, by, to) => throwAt(k, headOf(by), () => headOf(to));
// 从 src 扔向 aim()，牌桌可能中途重画，所以砸中时再找一次目标
export function throwAt(k, src, aim) {
  const target = aim();
  if (!target || document.querySelectorAll('.throw-fly').length > 30) return;
  const [x1, y1] = center(target.getBoundingClientRect());
  const [x0, y0] = src ? center(src.getBoundingClientRect()) : [innerWidth / 2, innerHeight + 30]; // 观战的人从下面扔上来
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, T = still ? 0 : 620;
  if (!still) {
    const el = document.createElement('div');
    el.className = 'throw-fly';
    el.innerHTML = `<div>${THROW[k].fly}</div>`;
    document.body.appendChild(el);
    const h = Math.min(170, 60 + Math.hypot(x1 - x0, y1 - y0) * .22);
    el.animate([{ transform: `translate(${x0}px, ${y0}px)` }, { transform: `translate(${x1}px, ${y1}px)` }], { duration: T, easing: 'linear', fill: 'both' });
    el.firstChild.animate([{ transform: 'translateY(0) rotate(0) scale(.8)', easing: 'cubic-bezier(.2, .6, .5, 1)' }, { transform: `translateY(${-h}px) rotate(330deg) scale(1.25)`, easing: 'cubic-bezier(.5, 0, .8, .4)' }, { transform: 'translateY(0) rotate(700deg) scale(1)' }], { duration: T, fill: 'both' });
    setTimeout(() => el.remove(), T);
  }
  setTimeout(() => {
    const now = aim();
    if (!now) return;
    const r = now.getBoundingClientRect(), [cx, cy] = center(r), size = Math.max(58, r.width * 1.6), s = document.createElement('div');
    s.className = 'throw-hit';
    s.style.cssText = `left:${cx - size / 2}px;top:${cy - size * .45}px;width:${size}px;--rot:${Math.round(Math.random() * 50 - 25)}deg`;
    s.innerHTML = THROW[k].hit;
    document.body.appendChild(s);
    const all = document.querySelectorAll('.throw-hit');
    for (let i = 0; i < all.length - 24; i++) all[i].remove(); // 糊得太多就先擦掉最早的
    if (!still) burst(THROW[k].bits, cx, cy, size);
    if (!still) now.animate([{ transform: 'none' }, { transform: 'translate(5px, 3px) rotate(9deg)' }, { transform: 'translate(-4px, 0) rotate(-6deg)' }, { transform: 'none' }], { duration: 320 });
    setTimeout(() => s.remove(), 2300);
  }, T);
}
// 砸中时往外溅的小碎片
function burst(colors, x, y, size) {
  const el = document.createElement('div');
  el.className = 'throw-bits';
  el.style.cssText = `left:${x}px;top:${y}px`;
  el.innerHTML = colors.map((c) => `<i style="background:${c}"></i>`).join('');
  document.body.appendChild(el);
  [...el.children].forEach((b, i) => {
    const a = (i / colors.length) * Math.PI * 2 + Math.random() * .7, d = size * (.65 + Math.random() * .45), dx = Math.cos(a) * d, dy = Math.sin(a) * d;
    b.animate([{ transform: 'scale(1)' }, { transform: `translate(${dx * .8}px, ${dy * .8 - 12}px) rotate(160deg) scale(1.1)`, offset: .45 }, { transform: `translate(${dx}px, ${dy + 30}px) rotate(300deg) scale(.5)`, opacity: 0 }], { duration: 560 + Math.random() * 140, easing: 'ease-out', fill: 'both' });
  });
  setTimeout(() => el.remove(), 720);
}
export function clearThrows() {
  document.querySelectorAll('.throw-fly, .throw-hit, .throw-bits').forEach((e) => e.remove());
}

// ---------- 玩法介绍 ----------
export const modesHelp = () => '<span class="help-btn" role="button" tabindex="0" data-modes-help aria-label="看看都有哪些玩法">?</span>';
let helpTimer;
function hideHelp() { document.querySelector('.modes-pop')?.remove(); }
function showHelp(btn) {
  clearTimeout(helpTimer);
  if (document.querySelector('.modes-pop')) return;
  const el = document.createElement('div');
  el.className = 'modes-pop';
  el.innerHTML = `<b class="mp-head">每局随机抽一种，共 ${Object.keys(R.FUN_MODES).length} 种</b>` + Object.entries(R.FUN_MODES).map(([k, m]) =>
    `<div class="mp-row"><b style="background:${FUN_ART[k].c}">${m.name}</b><span>${m.desc}${m.note ? `（${m.note}）` : ''}</span></div>`).join('');
  document.body.appendChild(el);
  const r = btn.getBoundingClientRect(), h = el.offsetHeight, w = el.offsetWidth;
  const clamp = (v, max) => Math.max(8, Math.min(max - 8, v));
  const below = r.bottom + 8, above = r.top - h - 8, side = r.right + 12;
  let left = clamp(r.left + r.width / 2 - w / 2, innerWidth - w), top = below;
  if (below + h > innerHeight - 8) {
    if (above >= 8) top = above;
    else {  // 上下都放不下就放到右边，别盖住问号
      top = clamp(r.top + r.height / 2 - h / 2, innerHeight - h);
      if (side + w <= innerWidth - 8) left = side;
    }
  }
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}
// 手机上点别处关掉，这一下不算点到下面的按钮，免得误开房间
let tapClosed = 0;
document.addEventListener('pointerdown', (e) => {
  if (!document.querySelector('.modes-pop') || e.target.closest('.modes-pop, [data-modes-help]')) return;
  hideHelp();
  if (e.pointerType !== 'mouse') tapClosed = Date.now();
}, true);
window.addEventListener('hashchange', hideHelp);
document.addEventListener('mouseover', (e) => {
  const b = e.target.closest('[data-modes-help]');
  if (b) showHelp(b);
  else if (e.target.closest('.modes-pop')) clearTimeout(helpTimer);
  else if (document.querySelector('.modes-pop')) { clearTimeout(helpTimer); helpTimer = setTimeout(hideHelp, 180); }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') hideHelp();
  if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('[data-modes-help]')) { e.preventDefault(); e.stopPropagation(); showHelp(e.target); }
}, true);
// 用捕获阶段：问号放在「创建」按钮里面，点它不能顺便创建房间
document.addEventListener('click', (e) => {
  const help = e.target.closest('[data-modes-help]');
  if (help) { e.preventDefault(); e.stopPropagation(); clearTimeout(helpTimer); showHelp(help); return; }
  if (Date.now() - tapClosed < 700) { tapClosed = 0; e.preventDefault(); e.stopPropagation(); return; }
  if (!e.target.closest('.modes-pop')) hideHelp();
  const head = e.target.closest('[data-head]');
  if (head && S.view === 'room' && head.dataset.head !== S.uid) sendThrow(head.dataset.head);
}, true);

// ---------- 技能牌 ----------
// 选一张自己的牌、选一个人的窗口。run(座位, 牌) 成功后关掉
function pickDialog({ icon, color, name, text, needCard, needTarget, no, yes, run }) {
  const hand = R.sortCards(S.st.hand || []), others = S.st.players.filter((p) => p.seat !== me().seat);
  let card = needCard && S.selected.size === 1 ? [...S.selected][0] : null;
  let target = needTarget && others.length === 1 ? others[0].seat : null;
  return modal(`
    <div class="sk-head"${color ? ` style="--sk:${color}"` : ''}><span class="sk-icon">${icon}</span><div><h3 class="serif">${name}</h3><p class="muted">${text}</p></div></div>
    ${needCard ? `<label class="field-label">选一张自己的牌</label><div class="sk-cards"${skinAttr(me())}>${hand.map((c) => cardHtml(c, 'mini')).join('')}</div>` : ''}
    ${needTarget ? `<label class="field-label">选一个人</label><div class="sk-people">${others.map((p) => `<button class="btn" data-seat="${p.seat}">${esc(p.name)}<small>${p.card_count} 张</small></button>`).join('')}</div>` : ''}
    <div class="modal-row"><button class="btn ghost" data-x="no">${no}</button><button class="btn primary" data-x="ok">${yes}</button></div>`, (w, done) => {
    w.classList.add('sk-modal'); // 离开房间时一起关掉
    const ok = w.querySelector('[data-x=ok]');
    const paint = () => {
      w.querySelectorAll('.sk-cards .card').forEach((e) => e.classList.toggle('on', +e.dataset.c === card));
      w.querySelectorAll('[data-seat]').forEach((e) => e.classList.toggle('primary', +e.dataset.seat === target));
      ok.disabled = (needCard && card === null) || (needTarget && target === null);
    };
    paint();
    w.addEventListener('click', async (e) => {
      const c = e.target.closest('.sk-cards .card'), p = e.target.closest('[data-seat]'), x = e.target.closest('[data-x]')?.dataset.x;
      if (c) { card = +c.dataset.c; paint(); }
      if (p) { target = +p.dataset.seat; paint(); }
      if (x === 'no') done(null);
      if (x === 'ok') {
        ok.disabled = true;
        let after;
        try { after = await run(target, card); } catch { paint(); return; }
        S.selected.clear();
        done(true);
        loadRoom();
        after?.();
      }
    });
  });
}
export function skillDialog() {
  const k = S.st.skill.k, def = R.SKILLS[k], next = bySeat((me().seat + 1) % S.st.players.length)?.name || '';
  return pickDialog({
    icon: SKILL_ICON[k], name: def.name, text: `${k === 'skip' ? `让下家${esc(next)}跳过一轮` : def.desc}。一局只能用一次。`,
    needCard: def.card, needTarget: def.target, no: '先不用', yes: '使用',
    run: async (target, card) => {
      const res = await rpc('ddz_use_skill', { p_room: S.roomId, p_target: target, p_card: card });
      if (k === 'peek') return () => peekResult(bySeat(target), res.cards);
    },
  });
}
// 赢家送礼：拿到牌权时可以先送一张牌
export const giftButton = (myTurn) => (S.st.room.gift && myTurn && !S.watching && S.st.hand?.length > 1
  ? `<button class="btn skill-btn" id="giveCard" style="--sk:${FUN_ART.gift.c}">${SKILL_ICON.gift}<span>送一张牌</span></button>` : '');
export const giftDialog = () => pickDialog({
  icon: SKILL_ICON.gift, color: FUN_ART.gift.c, name: '送一张牌', text: '送完还是由你先出牌。', needCard: true, needTarget: true, no: '先不送', yes: '送出',
  run: async (target, card) => { await rpc('ddz_give_card', { p_room: S.roomId, p_target: target, p_card: card }); },
});
function peekResult(p, cards) {
  modal(`<h3 class="serif">${esc(p?.name)} 的手牌</h3><p class="muted">${cards.length} 张，关掉以后就看不到了</p><div class="sk-cards look"${skinAttr(p)}>${R.sortCards(cards).map((c) => cardHtml(c, 'mini')).join('')}</div>
    <div class="modal-row"><button class="btn primary" data-x="ok">记住了</button></div>`, (w, done) => { w.querySelector('[data-x=ok]').onclick = () => done(null); });
}
const ico = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const SKILL_ICON = {
  peek: ico('<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'),
  skip: ico('<circle cx="12" cy="12" r="9"/><path d="M9.5 9v6M14.5 9v6"/>'),
  swap: ico('<path d="M4 8h14l-3-3M20 16H6l3 3"/>'),
  dump: ico('<path d="M12 3v11m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>'),
  lead: ico('<path d="M3 17h18M6 17v4M18 17v4M5 11l12-7M8 14l-1.500-2.600"/>'),
  gift: ico('<path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M3 8h18v4H3zM12 8v12M12 8S7.500 8.200 7 5.700 11 3.500 12 8Zm0 0s4.500.2 5-2.300S13 3.500 12 8Z"/>'),
};
export function skillButton(myTurn) {
  const sk = S.st.skill;
  if (S.watching || !sk || sk.used || !['bidding', 'playing'].includes(S.st.room.status)) return '';
  const d = R.SKILLS[sk.k];
  return `<button class="btn skill-btn" id="useSkill" title="${d.desc}" ${myTurn && S.st.room.status === 'playing' ? '' : 'disabled'}>${SKILL_ICON[sk.k]}<span>${d.name}</span></button>`;
}
// 有人用了技能：所有人都看到谁对谁用了什么
export function skillFx(fx) {
  const nm = (s) => { const p = bySeat(s); return p?.user_id === S.uid ? '你' : esc(p?.name || ''); };
  if (fx.k === 'peek' && nm(fx.by) === '你') return; // 自己偷看时已经弹出对方的手牌了
  document.querySelector('.skill-fx')?.remove();
  const el = document.createElement('div'), to = nm(fx.to);
  el.className = 'skill-fx';
  if (fx.k === 'gift') el.style.setProperty('--sk', FUN_ART.gift.c);
  el.innerHTML = `<span class="sk-icon">${SKILL_ICON[fx.k]}</span><div><b>${R.SKILLS[fx.k]?.name || '赢家送礼'}</b><p>${nm(fx.by)}${{ peek: `偷看了${to}的手牌`, skip: `让${to}跳过一轮`, swap: `和${to}换了一张牌`,
    dump: `塞给${to}一张牌`, gift: `送给${to}一张牌`, lead: `掀了桌子，这一轮由${nm(fx.by)}先出` }[fx.k]}</p></div>`;
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('out'), 2300);
  setTimeout(() => el.remove(), 2600);
}

// ---------- 暗地主：地主定下来以后，告诉每个人自己的身份 ----------
// 技能牌：揭晓玩法以后，告诉每个人自己抽到什么技能、怎么用
export function skillIntro() {
  const sk = S.st.skill, d = sk && R.SKILLS[sk.k];
  if (!d || sk.used || S.watching || S.st.room.fun !== 'skill') return;
  const el = funStage('mole-intro skill', `<div class="mi-card">${SKILL_ICON[sk.k]}<small>你的技能</small><b>${d.name}</b><p>${d.desc}</p><p class="mi-tip">轮到你出牌时点下面的按钮<br>一局只能用一次</p></div>`);
  setTimeout(() => el.classList.add('out'), 5000);
  setTimeout(() => el.remove(), 5400);
}
export function moleIntro() {
  const { room, mole } = S.st, my = me();
  if (!my) return;
  const known = mole !== null && mole !== undefined;
  const who = known && my.seat === mole ? 'mole' : known && my.seat === room.landlord_seat ? 'lord' : 'farmer';
  const lord = esc(bySeat(room.landlord_seat)?.name || '');
  const [title, text] = {
    mole: ['你是暗地主', `你和地主 ${lord} 是一伙的。装成农民，别被看出来`],
    lord: [`${esc(bySeat(mole)?.name || '')} 是你的暗地主`, '他会装成农民帮你，别让其他人看出来'],
    farmer: ['农民里有一个暗地主', `他其实在帮地主 ${lord}，打完才会公布，小心点`],
  }[who];
  const el = funStage(`mole-intro ${who}`, `<div class="mi-card"><svg viewBox="0 6 120 92" aria-hidden="true">${FUN_ART.mole.art}</svg><b>${title}</b><p>${text}</p></div>`);
  setTimeout(() => el.classList.add('out'), 4200);
  setTimeout(() => el.remove(), 4600);
}
