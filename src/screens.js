// 시작, 일시정지, 스테이지 결과, 원정 종료, 설정, 복구, 안내 화면. 브라우저 전용 모듈. 설계 4.29, 기획 2.2, 2.3, 10.3, 13.5, 13.7.
import { RARITIES, SLOTS, MODE_NAMES, MATERIAL_NAMES, SETS, LEGENDARIES, BOOSTS, BOOST_ORDER } from './data.js';
import { boostEffectText } from './stats.js';
import { BAG_SIZE, STAGE_CLEAR_GOLD, RUN_CLEAR_GOLD } from './constants.js';
import { itemName } from './items.js';
import { getInfRecord } from './save.js';
import { threatValue, threatLabel } from './runlogic.js';
import { getMode } from './modes.js';
import { CHARACTERS } from './kits.js';
import { kitSkillList } from './kit_text.js';
import { skillIcon, passiveIcon } from './skill_icons.js';
import { el, clear, injectCss, confirmDialog, fmt, fmtTime } from './dom.js';
import { renderItemCell, openItemSheet, itemTitle, itemSubtitle, boostText, setNameLine } from './ui_item.js';
import { withIcon } from './icons.js';
import { boostIconArt, createItemIcon, gearIconArt } from './item_icons.js';
import { installState, promptInstall, onInstallChange, IOS_GUIDE } from './install.js';

const TOAST_MS = 1800;
const SALVAGE_CHOICES = Object.freeze([
  { id: 'off', label: '끔' },
  { id: 'common', label: '일반까지' },
  { id: 'uncommon', label: '고급까지' },
]);

function buildCss() {
  let css = `
.fps-layer{position:absolute;inset:0;z-index:40;pointer-events:auto;display:flex;flex-direction:column;box-sizing:border-box;color:#eee;font:15px/1.45 system-ui,sans-serif;background:rgba(8,10,16,.93);padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);user-select:none;-webkit-user-select:none}
.fps-layer *{box-sizing:border-box}
.fps-layer.fps-clear{background:rgba(8,10,16,.55)}
.fps-layer.fps-center{align-items:center;justify-content:center}
.fps-title{background:linear-gradient(180deg,rgba(10,14,24,.35),rgba(10,14,24,.9))}
.fps-big{font-size:44px;font-weight:800;letter-spacing:.12em;color:#fff;text-shadow:0 2px 12px rgba(0,0,0,.8)}
.fps-tag{margin:6px 0 28px;font-size:15px;color:#aab}
.fps-panel{width:min(92vw,420px);max-height:100%;overflow-y:auto;background:#1b1d24;border-radius:14px;padding:18px;display:flex;flex-direction:column;gap:12px}
.fps-h1{margin:0;font-size:24px;font-weight:800;color:#fff;word-break:keep-all}
.fps-h2{margin:0 0 6px;font-size:15px;font-weight:700;color:#ccd}
.fps-sub{font-size:14px;color:#aab}
.fps-gold{color:#ffe08a}
.fps-teal{color:#2ee6c8}
.fps-cyan{color:#8fe8ff}
.fps-warn{color:#ff8a80}
.fps-kv{display:flex;justify-content:space-between;gap:10px;min-height:26px;align-items:baseline;font-size:15px}
.fps-kv span:first-child{color:#aab;font-size:14px}
.fps-kv span:last-child{text-align:right;font-weight:600}
.fps-btn{min-width:48px;min-height:48px;padding:0 18px;border:0;border-radius:10px;background:#3a3f4d;color:#fff;font:600 15px system-ui,sans-serif;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.fps-btn:active{filter:brightness(1.25)}
.fps-btn.fps-main{background:#c9822b;font-size:17px;font-weight:800}
.fps-btn.fps-danger{background:#6a2a2e}
.fps-btn.fps-wide{width:100%}
.fps-btns{display:flex;gap:10px}
.fps-btns .fps-main{flex:1}
.fps-btns.fps-col{flex-direction:column}
.fps-body{flex:1;min-height:0;overflow-y:auto;padding:14px 14px 8px;display:flex;flex-direction:column;gap:14px}
.fps-side,.fps-mainc{display:flex;flex-direction:column;gap:12px;min-width:0}
.fps-foot{flex:none;display:flex;gap:12px;padding:10px 14px 14px;background:linear-gradient(180deg,rgba(8,10,16,0),rgba(8,10,16,.95) 30%)}
.fps-foot .fps-main{flex:1;min-height:56px}
.fps-foot .fps-ret{flex:none;min-width:96px}
@media (orientation:landscape){
  .fps-body{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,6fr);gap:16px;overflow:hidden}
  .fps-side,.fps-mainc{overflow-y:auto;min-height:0}
  .fps-h1{font-size:22px}
}
.fps-banner{border-radius:12px;padding:12px 14px;background:linear-gradient(135deg,#ff9a2e44,#2ee6c833);border:2px solid #ffd24a;box-shadow:0 0 16px #ffd24a66}
.fps-banner .fps-bt{font-size:17px;font-weight:800;color:#ffe08a}
.fps-banner.fps-rec{background:#2a6a8a44;border-color:#8fe8ff;box-shadow:0 0 14px #8fe8ff55}
.fps-banner.fps-rec .fps-bt{color:#8fe8ff}
.fps-banner.fps-unlock{background:#2ee6c833;border-color:#2ee6c8;box-shadow:0 0 14px #2ee6c855}
.fps-banner.fps-unlock .fps-bt{color:#2ee6c8}
.fps-card{background:#20232b;border-radius:12px;padding:10px 12px}
.fps-eq{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px}
.fps-eq .fpi-cell{min-width:0;min-height:0}
.fps-eq .fps-empty .fpi-icon{opacity:.55}
.fps-list{display:flex;flex-direction:column;gap:8px}
.fps-row{position:relative;display:flex;align-items:center;gap:10px;min-height:64px;padding:6px 10px 6px 6px;border-radius:12px;background:#20232b;border-left:5px solid #888;text-align:left}
.fps-row.fps-tap{cursor:pointer;touch-action:manipulation}
.fps-row.fps-tap:active{filter:brightness(1.3)}
.fps-rcell{flex:none;width:52px;pointer-events:none}
.fps-rcell .fpi-cell{min-width:0;min-height:0}
.fps-rtxt{flex:1;min-width:0}
.fps-rname{font-size:16px;font-weight:700;word-break:keep-all}
.fps-rsub{font-size:13px;color:#aab}
.fps-rx{font-size:13px;color:#ddd;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.fps-bdg{flex:none;align-self:flex-start;padding:2px 8px;border-radius:6px;font-size:13px;font-weight:800;color:#111}
.fps-row.fps-top{min-height:84px;padding-top:10px;padding-bottom:10px}
.fps-row.fps-top .fps-rcell{width:64px}
.fps-row.fps-top .fps-rname{font-size:18px}
.fps-row.fps-lost{opacity:.55;border-left-style:dashed}
.fps-row.fps-lost .fps-rname{text-decoration:line-through}
.fps-bw{display:flex;flex-direction:column;gap:4px;min-width:0}
.fps-bh{font-size:13px;color:#9aa3b2}
.fps-bl{display:flex;flex-direction:column;gap:4px;max-height:46vh;overflow-y:auto}
.fps-br{display:flex;align-items:center;gap:8px;padding:5px 8px;border-left:3px solid #888;border-radius:6px;background:#20232b;text-align:left}
.fps-bhd{display:flex;align-items:center;gap:6px;min-width:0}
.fps-bn{min-width:0;font-size:14px;font-weight:700;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fps-bc{flex:none;padding:0 7px;border:1px solid currentColor;border-radius:999px;font-size:12px;font-weight:800;line-height:18px}
.fps-be{font-size:12px;line-height:1.4;color:#aab3c2}
.fps-btx{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 auto}
.fps-boost-icon{width:28px;height:28px;flex:none}
.fps-pause .fps-info{gap:4px}
.fps-tabs{display:flex;gap:6px}
.fps-tab{flex:1;min-height:44px;padding:0 8px;border:1px solid #3a3f4d;border-radius:8px;background:#20232b;color:#aab3c2;font:700 13px system-ui,sans-serif;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.fps-tab.fps-on{background:#3a3f4d;border-color:#ffb02e;color:#fff}
.fps-sr{display:flex;align-items:flex-start;gap:8px;padding:5px 8px;border-left:3px solid #ffb02e;border-radius:6px;background:#20232b;text-align:left}
.fps-sic{flex:none;width:30px;height:30px;padding:3px;border-radius:8px;background:rgba(255,255,255,.08)}
.fps-sic svg{display:block;width:100%;height:100%}
.fps-stag{flex:none;padding:0 6px;border:1px solid #aab3c2;border-radius:999px;font-size:13px;font-weight:800;line-height:18px;color:#aab3c2}
.fps-sn{min-width:0;font-size:14px;font-weight:700;line-height:1.3;color:#fff}
.fps-sd{font-size:13px;line-height:1.4;color:#aab3c2;word-break:keep-all}
.fps-empty{padding:14px;border-radius:12px;background:#20232b;color:#aab;font-size:14px;text-align:center}
.fps-toast{position:absolute;left:50%;bottom:calc(84px + env(safe-area-inset-bottom));transform:translateX(-50%);max-width:88vw;padding:10px 16px;border-radius:10px;background:rgba(10,14,24,.92);border:1px solid #ffffff55;font-size:14px;font-weight:600;z-index:2;text-align:center}
.fps-rot{position:absolute;inset:0;z-index:60;pointer-events:auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;box-sizing:border-box;padding:24px;background:#080a10;color:#fff;font:600 19px/1.4 system-ui,sans-serif;text-align:center}
.fps-rot[hidden]{display:none}
.fps-rot svg{width:110px;height:110px}
.fps-rot .fps-ph{transform-origin:32px 32px;animation:fps-rotphone 2.4s ease-in-out infinite}
.fps-rot small{display:block;max-width:320px;font-weight:500;font-size:14px;color:#aab}
@keyframes fps-rotphone{0%,15%{transform:rotate(0deg)}55%,100%{transform:rotate(-90deg)}}
@media (prefers-reduced-motion:reduce){.fps-rot .fps-ph{animation:none;transform:rotate(-90deg)}}
.fps-seg{display:flex;gap:6px}
.fps-seg .fps-btn{flex:1;padding:0 6px;font-size:14px}
.fps-seg .fps-btn.fps-on{background:#c9822b}
.fps-slider{display:flex;align-items:center;gap:10px;min-height:48px}
.fps-slider input{flex:1;min-height:44px;margin:0;accent-color:#c9822b}
.fps-slider .fps-val{flex:none;min-width:52px;text-align:right;font-weight:700}
.fps-set{font-size:13px;color:#2ee6c8}
@media (max-height:480px){.fps-panel{gap:6px;padding:12px 18px}.fps-h1{font-size:20px}.fps-slider{min-height:44px}}
.fps-link{margin-top:12px;min-width:180px;background:transparent;border:1px solid #ffffff66;font-size:14px;font-weight:600}
.fps-hint{margin:0;font-size:13px;color:#aab}
.fps-hint.fps-oh{display:block}
.fps-info,.fps-col{display:flex;flex-direction:column;gap:12px;min-width:0}
@media (orientation:landscape) and (max-height:560px){
.fps-big{font-size:38px}
.fps-tag{margin:4px 0 16px}
.fps-body{padding:8px 12px 4px;gap:12px}
.fps-foot{padding:6px 12px 8px}
.fps-foot .fps-main{min-height:48px}
.fps-panel{gap:8px;padding:12px 16px}
.fps-pause{width:min(94vw,760px);display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,1.2fr);grid-template-rows:auto auto 1fr;grid-template-areas:"h l" "i l" "b l";column-gap:20px;align-content:center}
.fps-pause .fps-bw{grid-area:l;min-height:0}
.fps-pause .fps-bl{max-height:calc(100vh - 134px)}
.fps-pause .fps-h1{grid-area:h}
.fps-pause .fps-info{grid-area:i;gap:2px}
.fps-pause .fps-btns{grid-area:b;align-self:end}
.fps-setp{width:min(92vw,700px);display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:22px;align-content:start}
.fps-setp .fps-h1{grid-column:1/-1}
.fps-col{gap:6px}
.fps-hint{display:none}
}
@media (orientation:landscape) and (max-height:360px){
.fps-pause{padding:10px 14px;row-gap:6px}
.fps-pause .fps-h1{font-size:18px}
.fps-pause .fps-kv{min-height:20px;font-size:13px}
.fps-pause .fps-kv span:first-child{font-size:12px}
.fps-pause .fps-btns{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:6px}
.fps-pause .fps-btns .fps-btn{min-height:44px;padding:0 4px;font-size:14px;white-space:nowrap}
.fps-pause .fps-btns .fps-btn:first-child{grid-column:1/-1}
.fps-pause .fps-bl{max-height:calc(100vh - 90px)}
}
@keyframes fps-pop{0%{transform:scale(.94);opacity:0}100%{transform:scale(1);opacity:1}}
@keyframes fps-glint{0%,100%{box-shadow:0 0 6px 0 var(--fps-c)}50%{box-shadow:0 0 18px 3px var(--fps-c)}}
.fps-row.fps-top{animation:fps-pop .35s ease-out,fps-glint 2.2s ease-in-out .35s infinite}
.fps-banner{animation:fps-pop .35s ease-out}
@media (prefers-reduced-motion:reduce){.fps-row.fps-top,.fps-banner{animation:none}}
`;
  for (let i = 0; i < RARITIES.length; i++) {
    const c = RARITIES[i].color;
    css += '.fps-row.fps-r' + i + '{border-left-color:' + c + ';--fps-c:' + c + '88}\n';
    css += '.fps-row.fps-top.fps-r' + i + '{background:linear-gradient(100deg,' + c + '55,#20232b 65%);border:2px solid ' + c + ';border-left-width:6px}\n';
    css += '.fps-c' + i + '{color:' + c + '}\n';
    css += '.fps-bdg.fps-b' + i + '{background:' + c + '}\n';
  }
  return css;
}

function kv(label, value, cls) {
  const row = el('div', 'fps-kv');
  row.appendChild(el('span', '', label));
  row.appendChild(el('span', cls || '', value));
  return row;
}

// 버튼 글자에 따라 앞에 붙이는 아이콘
const BUTTON_ICONS = Object.freeze({
  '시작': 'play', '계속': 'play', '설정': 'gear', '결과로': 'list', '원정 포기': 'flag', '닫기': 'close', '확인': 'check',
  '귀환': 'home', '거점으로': 'home', '더 깊이': 'deep',
});

function button(text, cls, onClick) {
  const b = el('button', 'fps-btn' + (cls ? ' ' + cls : ''), text);
  b.type = 'button';
  if (BUTTON_ICONS[text]) withIcon(b, BUTTON_ICONS[text]);
  b.addEventListener('click', onClick);
  return b;
}

function sortedIndices(items) {
  const idx = [];
  for (let i = 0; i < items.length; i++) idx.push(i);
  idx.sort((a, b) => (items[b].rarity - items[a].rarity) || (a - b));
  return idx;
}

// 장비 한 줄. 전설과 세트는 크고 빛나며 이름 아래에 고유 효과나 세트 이름을 보인다.
function itemRow(item, o) {
  const top = item.rarity >= 4;
  const row = el('div', 'fps-row fps-r' + item.rarity + (top ? ' fps-top' : '') + (o.lost ? ' fps-lost' : '') + (o.onOpen ? ' fps-tap' : ''));
  const cellBox = el('div', 'fps-rcell');
  const cell = renderItemCell(item, {});
  cell.tabIndex = -1;
  cellBox.appendChild(cell);
  row.appendChild(cellBox);
  const txt = el('div', 'fps-rtxt');
  txt.appendChild(el('div', 'fps-rname fps-c' + item.rarity, itemTitle(item)));
  txt.appendChild(el('div', 'fps-rsub', itemSubtitle(item)));
  if (item.setId && SETS[item.setId]) txt.appendChild(el('div', 'fps-set', setNameLine(item.setId)));
  else if (item.uniqueId && LEGENDARIES[item.uniqueId]) txt.appendChild(el('div', 'fps-rx', LEGENDARIES[item.uniqueId].desc));
  row.appendChild(txt);
  if (o.tag) row.appendChild(el('span', 'fps-bdg fps-b' + item.rarity, o.tag));
  else if (top) row.appendChild(el('span', 'fps-bdg fps-b' + item.rarity, RARITIES[item.rarity].name));
  if (o.onOpen) {
    row.setAttribute('role', 'button');
    row.tabIndex = 0;
    row.setAttribute('aria-label', itemTitle(item) + ', ' + itemSubtitle(item));
    row.addEventListener('click', () => o.onOpen(item));
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); o.onOpen(item); }
    });
  }
  return row;
}

function itemList(items, o) {
  const list = el('div', 'fps-list');
  const idx = sortedIndices(items);
  for (let i = 0; i < idx.length; i++) list.appendChild(itemRow(items[idx[i]], o));
  return list;
}

// onOpen이 null이면 보여 주기만 한다.
function equippedCells(save, onOpen) {
  const box = el('div', 'fps-eq');
  for (let i = 0; i < SLOTS.length; i++) {
    const id = save.equipped[SLOTS[i]];
    let item = null;
    for (let k = 0; k < save.stash.length; k++) if (save.stash[k].id === id) { item = save.stash[k]; break; }
    if (item) box.appendChild(renderItemCell(item, { equipped: false, onClick: onOpen }));
    else {
      const empty = el('div', 'fpi-cell fps-empty');
      empty.style.border = '2px dashed #3a3f4d';
      empty.setAttribute('aria-label', '빈칸');
      empty.appendChild(createItemIcon(gearIconArt(SLOTS[i]), 'fpi-icon'));
      box.appendChild(empty);
    }
  }
  return box;
}

function rewardBanner(r) {
  const box = el('div', 'fps-banner');
  box.appendChild(el('div', 'fps-bt', '기록 보상 (깊이 ' + r.depth + ')'));
  const parts = ['골드 +' + fmt(r.gold)];
  if (r.glow > 0) parts.push(MATERIAL_NAMES.glow + ' +' + r.glow);
  box.appendChild(el('div', 'fps-gold', parts.join(', ')));
  if (r.item) box.appendChild(itemRow(r.item, { tag: '기록 보상' }));
  return box;
}

export function createScreens(root, app) {
  injectCss('fps-css', buildCss());
  const layers = new Map();
  let toastTimer = 0;

  function drop(name) {
    const l = layers.get(name);
    if (!l) return;
    layers.delete(name);
    if (l._cleanup) l._cleanup();
    if (l.parentNode) l.parentNode.removeChild(l);
  }

  function open(name, node) {
    drop(name);
    layers.set(name, node);
    root.appendChild(node);
    return node;
  }

  function layer(cls) {
    const n = el('div', 'fps-layer' + (cls ? ' ' + cls : ''));
    return n;
  }

  function toast(host, text) {
    const old = host.querySelector('.fps-toast');
    if (old) old.remove();
    const t = el('div', 'fps-toast', text);
    t.setAttribute('role', 'status');
    host.appendChild(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { if (t.parentNode) t.parentNode.removeChild(t); }, TOAST_MS);
  }

  // "앱으로 설치" 버튼. 설치할 수 없거나 이미 설치했으면 숨기고, 상태가 바뀌면 다시 맞춘다. 레이어가 닫힐 때 구독을 끊도록 해제 함수를 돌려준다.
  function installButton(cls) {
    const b = button('앱으로 설치', cls, () => {
      if (installState() === 'ios') showNotice(IOS_GUIDE);
      else promptInstall();
    });
    withIcon(b, 'install');
    const sync = (st) => { b.hidden = st === 'hidden'; };
    sync(installState());
    return { node: b, off: onInstallChange(sync) };
  }

  function showTitle(onStart) {
    const n = layer('fps-title fps-center');
    n.appendChild(el('div', 'fps-big', '낙하점'));
    n.appendChild(el('div', 'fps-tag', '낙하해서 장비를 챙기고, 귀환한다'));
    n.appendChild(button('시작', 'fps-main', () => { if (onStart) onStart(); }));
    n.lastChild.style.minWidth = '180px';
    n.lastChild.style.minHeight = '56px';
    const ins = installButton('fps-link');
    n.appendChild(ins.node);
    n._cleanup = ins.off;
    open('title', n);
  }

  function hideTitle() { drop('title'); }

  function showPause(run, cb) {
    const n = layer('fps-clear fps-center');
    const p = el('div', 'fps-panel fps-pause');
    p.appendChild(el('h1', 'fps-h1', '일시정지'));
    const info = el('div', 'fps-info');
    info.appendChild(kv('방식', run.mode.name + ', 등급 ' + run.tier));
    if (run.mode.showDepth) info.appendChild(kv('깊이', String(run.depth), 'fps-cyan'));
    info.appendChild(kv('경과 시간', fmtTime(run.runTime)));
    info.appendChild(kv('처치 수', fmt(run.totalKills)));
    info.appendChild(kv('섬광', fmt(run.flux), 'fps-gold'));
    info.appendChild(kv('가방', (run.bagStage.length + run.bagSecured.length) + '/' + BAG_SIZE));
    p.appendChild(info);
    // 가진 강화 아이템 전부: 이름, 개수, 효과 설명(설계 1.9)
    let kinds = 0;
    for (let i = 0; i < BOOST_ORDER.length; i++) if (run.player.stackN[BOOST_ORDER[i]] > 0) kinds++;
    const bw = el('div', 'fps-bw');
    // 탭: 강화 아이템 목록과 지금 인양사의 스킬 설명. 두 목록은 같은 자리를 나눠 쓴다.
    const tabs = el('div', 'fps-tabs');
    const tabItems = el('button', 'fps-tab fps-on', kinds > 0 ? '강화 아이템 ' + kinds + '종' : '강화 아이템');
    const tabSkills = el('button', 'fps-tab', '스킬 설명');
    tabItems.type = 'button';
    tabSkills.type = 'button';
    tabs.appendChild(tabItems);
    tabs.appendChild(tabSkills);
    bw.appendChild(tabs);
    const bl = el('div', 'fps-bl');
    if (kinds === 0) bl.appendChild(el('div', 'fps-empty', '아직 얻은 강화 아이템이 없습니다.'));
    for (let i = 0; i < BOOST_ORDER.length; i++) {
      const id = BOOST_ORDER[i];
      const n = run.player.stackN[id];
      if (!(n > 0)) continue;
      const b = BOOSTS[id];
      const row = el('div', 'fps-br');
      row.style.borderLeftColor = b.color;
      // 왼쪽은 아이콘, 오른쪽 첫 줄은 이름과 개수 칩, 둘째 줄은 설명. 이름, 개수, 설명이 붙어 읽히지 않게 한다
      const blade = CHARACTERS[run.charId] !== undefined && CHARACTERS[run.charId].weaponClass === 'blade';   // 칼 계열은 보조 무장을 칼 판으로 보인다
      row.appendChild(createItemIcon(boostIconArt(id, blade), 'fps-boost-icon'));
      const tx = el('div', 'fps-btx');
      const hd = el('div', 'fps-bhd');
      hd.style.color = b.color;
      hd.appendChild(el('span', 'fps-bn', boostText(id, run.charId).name));
      hd.appendChild(el('span', 'fps-bc', '×' + n));
      tx.appendChild(hd);
      tx.appendChild(el('div', 'fps-be', boostEffectText(id, n, blade)));
      row.appendChild(tx);
      bl.appendChild(row);
    }
    bw.appendChild(bl);
    const sl = el('div', 'fps-bl fps-sl');
    sl.hidden = true;
    sl.style.display = 'none';
    const list = kitSkillList(run.charId);
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const row = el('div', 'fps-sr');
      const ic = el('div', 'fps-sic');
      ic.innerHTML = s.id === null ? passiveIcon(run.charId) : skillIcon(s.id);   // skill_icons.js의 고정 SVG 문자열
      const tx = el('div', 'fps-btx');
      const hd = el('div', 'fps-bhd');
      hd.appendChild(el('span', 'fps-stag', s.tag));
      hd.appendChild(el('span', 'fps-sn', s.name));
      tx.appendChild(hd);
      tx.appendChild(el('div', 'fps-sd', s.desc));
      row.appendChild(ic);
      row.appendChild(tx);
      sl.appendChild(row);
    }
    bw.appendChild(sl);
    const showTab = (skills) => {
      bl.style.display = skills ? 'none' : '';
      sl.style.display = skills ? '' : 'none';
      sl.hidden = !skills;
      tabItems.classList.toggle('fps-on', !skills);
      tabSkills.classList.toggle('fps-on', skills);
    };
    tabItems.addEventListener('click', () => showTab(false));
    tabSkills.addEventListener('click', () => showTab(true));
    p.appendChild(bw);
    const btns = el('div', 'fps-btns fps-col');
    btns.appendChild(button('계속', 'fps-main fps-wide', () => { if (cb.onResume) cb.onResume(); }));
    btns.appendChild(button('설정', 'fps-wide', () => { if (cb.onSettings) cb.onSettings(); }));
    if (cb.onResult) {
      // 깊이를 완료한 뒤에는 포기할 것이 없다. 결과 화면으로 가서 정산을 마친다.
      btns.appendChild(button('결과로', 'fps-main fps-wide', () => { cb.onResult(); }));
    } else {
      btns.appendChild(button('원정 포기', 'fps-danger fps-wide', async () => {
        const ok = await confirmDialog('원정을 포기할까요?\n주운 장비는 모두 가져갑니다. 이번 스테이지에서 모은 섬광은 사라지고, 강화 아이템은 재료의 절반만 받습니다.', '포기', '취소');
        if (ok && cb.onAbandon) cb.onAbandon();
      }));
    }
    p.appendChild(btns);
    n.appendChild(p);
    open('pause', n);
  }

  function showStageResult(run, cb) {
    const mode = run.mode;
    const save = app.save;
    const isFinal = mode.isFinalDepth(run.depth);
    const n = layer();
    const body = el('div', 'fps-body');
    const side = el('div', 'fps-side');
    const mainc = el('div', 'fps-mainc');
    body.appendChild(side);
    body.appendChild(mainc);

    // 위: 제목, 시간, 처치 수
    const title = isFinal ? '원정 완주' : (mode.showDepth ? '깊이 ' + run.depth + ' 완료' : '스테이지 완료');
    side.appendChild(el('h1', 'fps-h1', title));
    const stats = el('div', 'fps-card');
    stats.appendChild(kv('이번 스테이지 시간', fmtTime(run.stageTime)));
    stats.appendChild(kv('이번 스테이지 처치', fmt(run.stageKills)));
    stats.appendChild(kv('누적 시간', fmtTime(run.runTime)));
    stats.appendChild(kv('누적 처치', fmt(run.totalKills)));
    stats.appendChild(kv('깊이 완료 골드', '+' + fmt(STAGE_CLEAR_GOLD * run.tier), 'fps-gold'));
    side.appendChild(stats);

    // 기록 갱신과 보상(심층 낙하)
    const report = run.lastReport;
    if (report && report.recordUpdated) {
      const b = el('div', 'fps-banner fps-rec');
      b.appendChild(el('div', 'fps-bt', '깊이 기록 갱신'));
      b.appendChild(el('div', 'fps-sub', '최고 깊이 ' + run.depth + ', ' + fmtTime(run.runTime) + ', 처치 ' + fmt(run.totalKills)));
      side.appendChild(b);
    }
    if (report && report.rewards) {
      for (let i = 0; i < report.rewards.length; i++) side.appendChild(rewardBanner(report.rewards[i]));
    }

    // 완주: 정산 내역(완주는 결과 진입 전에 정산을 끝냈다). 아니면 다음 깊이 정보
    if (isFinal) {
      const c = el('div', 'fps-card');
      c.appendChild(el('div', 'fps-h2', '완주 정산'));
      c.appendChild(kv('남은 섬광 환전', fmt(run.flux), 'fps-gold'));
      if (mode.hasClearReward) {
        c.appendChild(kv('완주 골드', '+' + fmt(RUN_CLEAR_GOLD * run.tier), 'fps-gold'));
        c.appendChild(kv('완주 보상 장비', '1개', 'fps-teal'));
      }
      if (mode.unlocksTier) c.appendChild(kv('다음 낙하 등급', '열림', 'fps-teal'));
      side.appendChild(c);
    } else {
      const pv = mode.previewNext(save, run);
      const c = el('div', 'fps-card');
      c.appendChild(el('div', 'fps-h2', '다음 스테이지'));
      c.appendChild(kv('스테이지', pv.stageName));
      if (mode.showDepth) {
        const C = threatValue(run.threatTime, pv.depth);
        c.appendChild(kv('시작 위협도', threatLabel(C) + ' (' + C.toFixed(2) + ')', 'fps-gold'));
        c.appendChild(kv('깊이 보너스', pv.qBonus > 0 ? '장비 품질 +' + pv.qBonus.toFixed(2) : '없음', 'fps-cyan'));
        c.appendChild(kv('이 등급 최고 기록', pv.bestDepth > 0 ? '깊이 ' + pv.bestDepth : '없음'));
        c.appendChild(kv('다음 기록 보상', pv.nextRewardDepth === null ? '남은 보상 없음' : '깊이 ' + pv.nextRewardDepth + ' (앞으로 ' + pv.remaining + '깊이)', 'fps-teal'));
      }
      side.appendChild(c);
    }

    // 가운데: 착용 중, 확보한 장비. 완주는 main이 화면 전에 정산을 끝내 장비가 보관함에 있으므로 보여 주기만 한다.
    const eqHead = el('div', 'fps-h2', '착용 중');
    const eqBox = el('div');
    const listHead = el('div', 'fps-h2');
    const listBox = el('div');
    mainc.appendChild(eqHead);
    mainc.appendChild(eqBox);
    mainc.appendChild(listHead);
    mainc.appendChild(listBox);

    const equipFrom = (item) => {
      const idx = run.bagSecured.indexOf(item);
      if (idx < 0) return;
      const r = cb.onEquip ? cb.onEquip(idx) : null;
      if (r && r.ok === false) {
        toast(n, r.reason || '장착할 수 없습니다.');
        return;
      }
      toast(n, itemName(item) + ' 장착');
      paint();
    };
    const openSheet = (item) => {
      openItemSheet(item, {
        save, mode: 'bag', level: run.player ? run.player.level : 1, cards: run.player ? run.player.cards : null,
        onEquip: equipFrom,
        onLock: (it) => { it.locked = !it.locked; if (app.persist) app.persist(); paint(); },
        onSalvage: () => toast(n, '분해는 거점의 보관함에서 할 수 있습니다.'),
      });
    };
    function paint() {
      clear(eqBox);
      eqBox.appendChild(equippedCells(save, isFinal ? null : (it) => openSheet(it)));
      listHead.textContent = '확보한 장비 ' + run.bagSecured.length + '개';
      clear(listBox);
      if (run.bagSecured.length === 0) listBox.appendChild(el('div', 'fps-empty', '확보한 장비가 없습니다.'));
      else listBox.appendChild(itemList(run.bagSecured, isFinal ? {} : { onOpen: openSheet }));
    }
    paint();

    // 아래: 버튼
    const foot = el('div', 'fps-foot');
    if (isFinal) {
      foot.appendChild(button('거점으로', 'fps-main', () => { if (cb.onReturn) cb.onReturn(); }));
    } else {
      foot.appendChild(button('귀환', 'fps-ret', async () => {
        const msg = mode.showDepth ? '여기서 귀환할까요?\n확보한 장비를 가져가고 남은 섬광은 골드로 바뀝니다.' : '지금 귀환할까요?\n확보한 장비를 가져가고 남은 섬광은 골드로 바뀝니다.';
        const ok = await confirmDialog(msg, '귀환', '취소');
        if (ok && cb.onReturn) cb.onReturn();
      }));
      foot.appendChild(button(mode.showDepth ? '더 깊이' : '계속', 'fps-main', () => { if (cb.onContinue) cb.onContinue(); }));
    }
    n.appendChild(body);
    n.appendChild(foot);
    open('result', n);
  }

  // 원정 종료와 복구가 함께 쓰는 본문
  function summaryLayer(summary, titleText, noteText, closeLabel, onClose) {
    const mode = getMode(summary.modeId);
    const n = layer();
    const body = el('div', 'fps-body');
    const side = el('div', 'fps-side');
    const mainc = el('div', 'fps-mainc');
    body.appendChild(side);
    body.appendChild(mainc);

    side.appendChild(el('h1', 'fps-h1', titleText));
    if (noteText) side.appendChild(el('div', 'fps-sub', noteText));
    const c = el('div', 'fps-card');
    c.appendChild(kv('방식', MODE_NAMES[summary.modeId] + ', 등급 ' + summary.tier));
    c.appendChild(kv(mode.showDepth ? '완료한 깊이' : '완료한 스테이지', String(summary.depth), mode.showDepth ? 'fps-cyan' : ''));
    c.appendChild(kv('걸린 시간', fmtTime(summary.timeSec)));
    if (summary.kills > 0) c.appendChild(kv('처치 수', fmt(summary.kills)));
    c.appendChild(kv('얻은 골드', '+' + fmt(summary.gold), 'fps-gold'));
    if (summary.fluxConverted > 0) c.appendChild(kv('섬광 환전 (골드에 포함)', fmt(summary.fluxConverted), 'fps-gold'));
    side.appendChild(c);

    if (summary.unlockedTier) {
      const b = el('div', 'fps-banner fps-unlock');
      b.appendChild(el('div', 'fps-bt', '낙하 등급 ' + summary.unlockedTier + ' 열림'));
      side.appendChild(b);
    }
    // 새 인양사 합류 카드(설계 CHARACTER_DESIGN 3.2). 이펙트 색 띠, 이름과 직함, 한 줄 콘셉트. 여러 명이면 나란히 둔다.
    const joined = Array.isArray(summary.newChars) ? summary.newChars : [];
    for (let i = 0; i < joined.length; i++) {
      const ch = CHARACTERS[joined[i]];
      if (!ch) continue;
      const b = el('div', 'fps-banner fps-unlock fps-join');
      b.style.borderLeft = '6px solid ' + ch.fx;
      b.appendChild(el('div', 'fps-bt', '새 인양사 합류'));
      b.appendChild(el('div', 'fps-sub', ch.name + ', ' + ch.title));
      b.appendChild(el('div', 'fps-sub', ch.concept));
      side.appendChild(b);
    }
    if (summary.infiniteHint) {
      const b = el('div', 'fps-banner fps-unlock');
      b.appendChild(el('div', 'fps-bt', MODE_NAMES.infinite + ' 열림'));
      b.appendChild(el('div', 'fps-sub', '거점의 출격 탭에서 "' + MODE_NAMES.infinite + '"로 바꿀 수 있습니다.'));
      side.appendChild(b);
    }
    if (summary.modeId === 'infinite') {
      const rec = getInfRecord(app.save, summary.tier);
      if (summary.recordUpdated) {
        const b = el('div', 'fps-banner fps-rec');
        b.appendChild(el('div', 'fps-bt', '깊이 기록 갱신'));
        b.appendChild(el('div', 'fps-sub', '최고 깊이 ' + rec.bestDepth + ', ' + fmtTime(rec.bestTimeSec) + ', 처치 ' + fmt(rec.bestKills)));
        side.appendChild(b);
      } else if (rec.bestDepth > 0) {
        side.appendChild(kv('이 등급 최고 기록', '깊이 ' + rec.bestDepth));
      }
    }
    if (summary.toOverflow > 0) {
      side.appendChild(el('div', 'fps-sub fps-warn', '보관함이 가득 차 ' + summary.toOverflow + '개는 임시 수령함으로 갔습니다. 거점에서 정리하세요.'));
    }

    // 강화 아이템 환산, 장비(완주 보상, 가져가는 장비)
    if (summary.boostCount > 0) {
      const bm = summary.boostMaterials;
      const parts = [];
      if (bm.scrap > 0) parts.push('고철 ' + fmt(bm.scrap));
      if (bm.dust > 0) parts.push('별가루 ' + fmt(bm.dust));
      if (bm.shard > 0) parts.push('궤도 핵편 ' + fmt(bm.shard));
      const half = summary.how === 'death' || summary.how === 'abandon' ? ' (절반만 받습니다)' : '';
      mainc.appendChild(el('div', 'fps-h2', '강화 아이템 ' + summary.boostCount + '개가 재료로 바뀌었습니다'));
      mainc.appendChild(el('div', 'fps-sub', (parts.length > 0 ? parts.join(', ') : '받는 재료 없음') + half));
    }

    const total = summary.items.length + (summary.rewardItem ? 1 : 0);
    mainc.appendChild(el('div', 'fps-h2', '가져가는 장비 ' + total + '개'));
    if (total === 0) mainc.appendChild(el('div', 'fps-empty', '가져가는 장비가 없습니다.'));
    else {
      const list = el('div', 'fps-list');
      if (summary.rewardItem) list.appendChild(itemRow(summary.rewardItem, { tag: '완주 보상' }));
      const idx = sortedIndices(summary.items);
      for (let i = 0; i < idx.length; i++) list.appendChild(itemRow(summary.items[idx[i]], {}));
      mainc.appendChild(list);
    }
    const foot = el('div', 'fps-foot');
    foot.appendChild(button(closeLabel, 'fps-main', () => { drop('end'); if (onClose) onClose(); }));
    n.appendChild(body);
    n.appendChild(foot);
    return open('end', n);
  }

  function showRunEnd(summary, onClose) {
    const titles = { clear: '원정 완주', return: '귀환', death: '원정 실패', abandon: '원정 포기' };
    const notes = {
      clear: '완주 보상을 받았습니다.',
      return: '주운 장비를 모두 가져갑니다.',
      death: '주운 장비는 모두 가져갑니다. 섬광과 완주 보상은 잃었습니다.',
      abandon: '주운 장비는 모두 가져갑니다.',
    };
    summaryLayer(summary, titles[summary.how] || '원정 종료', notes[summary.how] || '', '거점으로', onClose);
  }

  function showRecovered(summary, onClose) {
    if (summary.how === 'clear') {
      summaryLayer(summary, '이전 원정 완주', '원정을 완주했지만 보상을 받기 전에 게임이 꺼져서 지금 정산했습니다. 완주 보상을 받았습니다.', '확인', onClose);
      return;
    }
    summaryLayer(summary, '이전 원정 복구', '원정 도중에 게임이 꺼져서 귀환한 것으로 처리했습니다. 주운 장비와, 남은 섬광을 바꾼 골드를 받았습니다.', '확인', onClose);
  }

  function showSettings(appArg, onClose) {
    const a = appArg || app;
    const st = a.save.settings;
    const n = layer('fps-clear fps-center');
    const p = el('div', 'fps-panel fps-setp');
    p.appendChild(el('h1', 'fps-h1', '설정'));
    const colA = el('div', 'fps-col');
    const colB = el('div', 'fps-col');
    p.appendChild(colA);
    p.appendChild(colB);

    colA.appendChild(el('div', 'fps-h2', '자동 분해'));
    const seg = el('div', 'fps-seg');
    const segBtns = [];
    const paintSeg = () => {
      for (let i = 0; i < segBtns.length; i++) segBtns[i].className = 'fps-btn' + (SALVAGE_CHOICES[i].id === st.autoSalvage ? ' fps-on' : '');
    };
    for (let i = 0; i < SALVAGE_CHOICES.length; i++) {
      const b = button(SALVAGE_CHOICES[i].label, '', () => {
        st.autoSalvage = SALVAGE_CHOICES[i].id;
        paintSeg();
        if (a.persist) a.persist();
      });
      segBtns.push(b);
      seg.appendChild(b);
    }
    paintSeg();
    colA.appendChild(seg);

    const slider = (label, min, max, step, get, set, show) => {
      colA.appendChild(el('div', 'fps-h2', label));
      const row = el('div', 'fps-slider');
      const input = el('input');
      input.type = 'range';
      input.min = String(min); input.max = String(max); input.step = String(step);
      input.value = String(get());
      input.setAttribute('aria-label', label);
      const val = el('span', 'fps-val', show(get()));
      input.addEventListener('input', () => { set(Number(input.value)); val.textContent = show(get()); });
      input.addEventListener('change', () => { if (a.persist) a.persist(); });
      row.appendChild(input);
      row.appendChild(val);
      colA.appendChild(row);
    };
    slider('시점 감도', 0.2, 3, 0.1, () => st.lookSensitivity, (v) => { st.lookSensitivity = v; }, (v) => v.toFixed(1) + '배');
    slider('효과음 크기', 0, 1, 0.05, () => st.sfxVolume, (v) => { st.sfxVolume = v; }, (v) => Math.round(v * 100) + '%');

    colB.appendChild(el('div', 'fps-h2', '화려함'));
    const fxSeg = el('div', 'fps-seg');
    const fxBtns = [];
    const fxChoices = [['높음', 'high'], ['보통', 'mid'], ['낮음', 'low']];
    const fxHint = el('div', 'fps-hint');
    const paintFx = () => {
      for (let i = 0; i < fxBtns.length; i++) fxBtns[i].className = 'fps-btn' + (fxChoices[i][1] === st.fxLevel ? ' fps-on' : '');
      fxHint.textContent = st.fxLevel === 'low' ? '낮음: 빛 번짐을 끄고 화면을 조금 거칠게 그려 배터리를 아낍니다.'
        : st.fxLevel === 'high' ? '높음: 빛이 더 넓게 번집니다. 휴대폰이 뜨거워지면 낮추세요.'
          : '보통: 탄과 스킬의 빛이 번집니다.';
    };
    for (let i = 0; i < fxChoices.length; i++) {
      const b = button(fxChoices[i][0], '', () => {
        st.fxLevel = fxChoices[i][1];
        st.fxChosen = true;   // 직접 고른 값은 자동으로 낮추지 않는다
        paintFx();
        if (a.persist) a.persist();
      });
      fxBtns.push(b);
      fxSeg.appendChild(b);
    }
    paintFx();
    colB.appendChild(fxSeg);
    colB.appendChild(fxHint);

    colB.appendChild(el('div', 'fps-h2', '화면 방향'));
    const orientSeg = el('div', 'fps-seg');
    const orientBtns = [];
    const orientChoices = [['자동', 'auto'], ['끄기', 'off']];
    const orientHint = el('div', 'fps-hint fps-oh');   // 좁은 가로 화면에서도 보이게 한다
    const portraitHead = el('div', 'fps-h2', '세로 화면에서도 플레이');
    const portraitSeg = el('div', 'fps-seg');
    const paintOrient = () => {
      for (let i = 0; i < orientBtns.length; i++) orientBtns[i].className = 'fps-btn' + (orientChoices[i][1] === st.orientation ? ' fps-on' : '');
      orientHint.textContent = st.orientation === 'off'
        ? '끄기: 휴대폰 방향 그대로 보여 줍니다.'
        : '자동: 휴대폰을 세워 들어도 게임을 가로로 보여 줍니다. 휴대폰을 왼쪽으로 눕혀 쥐세요.';
      // 세로 플레이 항목은 화면 방향이 끄기일 때만 뜻이 있다
      portraitHead.style.display = st.orientation === 'off' ? '' : 'none';
      portraitSeg.style.display = st.orientation === 'off' ? '' : 'none';
    };
    for (let i = 0; i < orientChoices.length; i++) {
      const b = button(orientChoices[i][0], '', () => {
        st.orientation = orientChoices[i][1];
        paintOrient();
        if (a.persist) a.persist();
      });
      orientBtns.push(b);
      orientSeg.appendChild(b);
    }
    colB.appendChild(orientSeg);
    colB.appendChild(orientHint);

    colB.appendChild(portraitHead);
    const portraitBtns = [];
    const paintPortrait = () => {
      for (let i = 0; i < portraitBtns.length; i++) portraitBtns[i].className = 'fps-btn' + ((i === 1) === !!st.portraitPlay ? ' fps-on' : '');
    };
    const portraitChoices = [['끔', false], ['켬', true]];
    for (let i = 0; i < portraitChoices.length; i++) {
      const b = button(portraitChoices[i][0], '', () => {
        st.portraitPlay = portraitChoices[i][1];
        paintPortrait();
        if (a.persist) a.persist();
      });
      portraitBtns.push(b);
      portraitSeg.appendChild(b);
    }
    paintPortrait();
    colB.appendChild(portraitSeg);
    paintOrient();

    // 계정(구글 로그인). /api가 없는 환경이거나 확인 중이면 통째로 숨긴다.
    const acct = a.account;
    let offAcct = () => {};
    if (acct) {
      const box = el('div', 'fps-col');
      box.appendChild(el('div', 'fps-h2', '계정'));
      const info = el('div', 'fps-hint');
      const btns = el('div', 'fps-col');
      box.appendChild(info);
      box.appendChild(btns);
      const paintAcct = () => {
        box.hidden = !acct.visible();
        clear(btns);
        if (acct.status === 'online') {
          info.textContent = acct.stale ? '다른 기기에서 더 새 판으로 저장했습니다. 새로 고침해서 새 판을 받아 주세요.' : '로그인했습니다. 저장 데이터가 서버와 자동으로 맞춰집니다.';
          btns.appendChild(button('로그아웃', 'fps-wide', async () => {
            const r = await acct.logout();
            if (!r.ok) showNotice(r.error);
          }));
          btns.appendChild(button('계정 삭제', 'fps-danger fps-wide', async () => {
            const first = await confirmDialog('계정을 삭제할까요?\n서버에 저장된 데이터가 지워집니다. 이 기기의 저장은 남습니다.', '계속', '취소');
            if (!first) return;
            const second = await confirmDialog('정말 삭제할까요?\n되돌릴 수 없습니다.', '삭제', '취소');
            if (!second) return;
            const r = await acct.deleteAccount();
            showNotice(r.ok ? '계정을 삭제했습니다. 이 기기에서는 게스트로 계속 플레이할 수 있습니다.' : r.error);
          }));
        } else if (acct.status === 'guest') {
          info.textContent = '게스트로 플레이 중입니다. 저장은 이 기기에만 있습니다.';
          btns.appendChild(button('구글로 로그인', 'fps-wide', () => {
            if (acct.login()) return;
            showNotice(acct.takeNotice() || '원정 중에는 로그인할 수 없습니다. 거점에서 다시 눌러 주세요.');
          }));
        } else {
          info.textContent = '서버에 연결할 수 없어 이 기기에만 저장합니다.';
        }
      };
      paintAcct();
      offAcct = acct.subscribe(paintAcct);
      colB.appendChild(box);
    }

    const ins = installButton('fps-wide');
    const insBox = el('div', 'fps-col');
    insBox.appendChild(el('div', 'fps-h2', '앱으로 설치'));
    insBox.appendChild(el('div', 'fps-hint', '홈 화면에 추가하면 주소창 없이 전체 화면으로 바로 켜집니다.'));
    insBox.appendChild(ins.node);
    const syncBox = () => { insBox.hidden = ins.node.hidden; };
    syncBox();
    const offSync = onInstallChange(() => { syncBox(); });
    n._cleanup = () => { ins.off(); offSync(); offAcct(); };
    colB.appendChild(insBox);
    colB.appendChild(button('닫기', 'fps-main fps-wide', () => { drop('settings'); if (onClose) onClose(); }));
    n.appendChild(p);
    open('settings', n);
  }

  function showNotice(text, onClose) {
    const n = layer('fps-clear fps-center');
    const p = el('div', 'fps-panel');
    const t = el('div', '', text);
    t.style.whiteSpace = 'pre-line';
    p.appendChild(t);
    p.appendChild(button('확인', 'fps-main fps-wide', () => { drop('notice'); if (onClose) onClose(); }));
    n.appendChild(p);
    open('notice', n);
  }

  // 원정 중 세로 화면 안내. 층 목록 밖에 두어 hideAll이 지우지 않는다.
  let rotateNode = null;
  function setRotateGuard(on) {
    if (on && !rotateNode) {
      const n = el('div', 'fps-rot');
      n.setAttribute('role', 'alert');
      const icon = el('div', '');
      icon.innerHTML = '<svg viewBox="0 0 64 64" aria-hidden="true"><g class="fps-ph"><rect x="19" y="8" width="26" height="48" rx="5" fill="none" stroke="#fff" stroke-width="3"/><circle cx="32" cy="49" r="2" fill="#fff"/></g><path d="M54 8a26 26 0 0 1 4 22" fill="none" stroke="#ffd36b" stroke-width="3" stroke-linecap="round"/><path d="M52 29l6 3 3-6" fill="none" stroke="#ffd36b" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>'; // 고정 SVG
      n.appendChild(icon);
      n.appendChild(el('div', '', '휴대폰을 가로로 돌려 주세요'));
      n.appendChild(el('small', '', '가로로 돌리면 일시정지 화면이 나옵니다. 계속을 눌러 이어 하세요.'));
      n.appendChild(button('세로로 계속하기', '', () => {
        const st = app.save.settings;
        st.portraitPlay = true;
        if (app.persist) app.persist();
      }));
      root.appendChild(n);
      rotateNode = n;
    }
    if (rotateNode) rotateNode.hidden = !on;
  }

  function hideAll() {
    clearTimeout(toastTimer);
    for (const name of Array.from(layers.keys())) drop(name);
  }

  return { showTitle, hideTitle, showPause, showStageResult, showRunEnd, showSettings, showRecovered, showNotice, setRotateGuard, hideAll };
}
