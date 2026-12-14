// 장비 칸, 장비 상세 시트, 옵션 문구. 브라우저 전용 모듈. 설계 4.28, 기획 10.4.
import { RARITIES, SLOTS, SLOT_INFO, WEAPONS, AFFIXES, LEGENDARIES, SETS } from './data.js';
import { baseStatKind, baseStatValue, itemName } from './items.js';
import { computeStats, compareStats } from './stats.js';
import { createEmptyStats } from './state.js';
import { el, injectCss, openSheet, confirmDialog, fmt } from './dom.js';
import { withIcon } from './icons.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const EPS = 0.05;

const BASE_LABEL = {
  atk: '공격력', hp: '최대 체력', armor: '방어도', atkPct: '공격력 %', hpPct: '최대 체력 %',
};

// 희귀도마다 색과 테두리 모양이 다르다. 색만으로 구분하지 않도록 굵기, 선 모양, 빛을 함께 바꾼다.
const RARITY_BORDER = [
  'border:2px solid',
  'border:2px solid',
  'border:3px solid',
  'border:3px double',
  'border:4px solid',
  'border:4px dashed',
];
const RARITY_GLOW = [
  'none',
  'none',
  'none',
  'inset 0 0 0 1px #0008',
  '0 0 8px 1px',
  '0 0 8px 1px',
];

function buildCss() {
  let css = `
.fpi-cell{position:relative;box-sizing:border-box;display:block;width:100%;aspect-ratio:1/1;min-width:56px;min-height:56px;padding:0;margin:0;color:#eee;background:#20232b;border-radius:10px;font:13px/1.2 system-ui,sans-serif;cursor:pointer;overflow:hidden;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
.fpi-cell:active{filter:brightness(1.3)}
.fpi-cell svg.fpi-icon{position:absolute;left:50%;top:50%;width:56%;height:56%;transform:translate(-50%,-52%)}
.fpi-tag{position:absolute;font-weight:700;font-size:13px;line-height:1;text-shadow:0 1px 2px #000}
.fpi-ilvl{left:4px;bottom:3px;color:#ddd}
.fpi-enh{right:4px;bottom:3px;color:#ffd24a}
.fpi-eq{left:3px;top:3px;padding:2px 3px;border-radius:4px;background:#000a;color:#fff}
.fpi-lock{position:absolute;right:3px;top:3px;width:16px;height:16px}
.fpi-up{position:absolute;right:3px;top:40%;width:16px;height:16px}
.fpi-sheet{color:#eee;font:15px/1.45 system-ui,sans-serif}
.fpi-head{display:flex;align-items:flex-start;gap:10px}
.fpi-head .fpi-ttl{flex:1;min-width:0}
.fpi-name{font-size:19px;font-weight:700;word-break:keep-all}
.fpi-sub{font-size:14px;color:#aab}
.fpi-sep{border:0;border-top:1px solid #3a3f4d;margin:10px 0}
.fpi-line{display:flex;justify-content:space-between;gap:8px;min-height:24px}
.fpi-up-c{color:#5fd068}
.fpi-dn-c{color:#ff6a5f}
.fpi-new{color:#ffd24a}
.fpi-uniq{color:#ff9a2e;white-space:pre-line}
.fpi-set{color:#2ee6c8;white-space:pre-line}
.fpi-h{font-weight:700;margin-bottom:4px}
.fpi-btns{display:flex;gap:10px;margin-top:14px;padding:8px 0;position:sticky;bottom:0;background:#1b1d24}
.fpi-btn{box-sizing:border-box;min-height:48px;min-width:48px;padding:0 16px;border:0;border-radius:10px;background:#3a3f4d;color:#fff;font:15px system-ui,sans-serif;cursor:pointer;touch-action:manipulation}
.fpi-btn[disabled]{opacity:.4;cursor:default}
.fpi-btn.fpi-main{flex:1;background:#c9822b;font-weight:700;font-size:16px}
.fpi-btn.fpi-lockbtn.fpi-on{background:#2a6a8a}
`;
  for (let i = 0; i < RARITIES.length; i++) {
    const c = RARITIES[i].color;
    const glow = RARITY_GLOW[i] === 'none' ? 'none' : RARITY_GLOW[i] + ' ' + c;
    css += '.fpi-r' + i + '{' + RARITY_BORDER[i] + ' ' + c + ';box-shadow:' + glow
      + ';background:linear-gradient(160deg,' + c + '33,#20232b 70%);color:' + c + '}\n';
    css += '.fpi-cell.fpi-r' + i + ' .fpi-ilvl,.fpi-cell.fpi-r' + i + ' .fpi-enh{color:#fff}\n';
    css += '.fpi-cell.fpi-r' + i + ' .fpi-enh{color:#ffd24a}\n';
    css += '.fpi-name.fpi-c' + i + '{color:' + c + '}\n';
  }
  return css;
}

function svg(tag, attrs, parent) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const k of Object.keys(attrs)) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
}

// 슬롯마다 다른 도형. 선은 현재 글자색(희귀도 색), 면은 같은 색의 옅은 채움.
const ICON_SHAPES = {
  // 총: 몸통, 총열, 손잡이
  weapon: [['path', { d: 'M3 9h14l2-2h6v5h-5l-1 3h-4v6h-5v-6H8l-1-3H3z' }]],
  // 투구: 둥근 윗부분과 바이저
  head: [['path', { d: 'M5 20V13a7 7 0 0 1 14 0v7z' }], ['path', { d: 'M5 14h14' }], ['path', { d: 'M12 14v6' }]],
  // 흉갑: 어깨가 넓은 몸통
  body: [['path', { d: 'M3 6l5-3h8l5 3v6l-3 1v8H6v-8l-3-1z' }]],
  // 다리: 두 다리와 발
  legs: [['path', { d: 'M6 3h12l1 9-4 0-1 9h-5l-1-9H5z' }], ['path', { d: 'M12 3v9' }]],
  // 코어: 육각 보석 안의 원
  core: [['path', { d: 'M12 2l9 5v10l-9 5-9-5V7z' }], ['circle', { cx: 12, cy: 12, r: 3.5 }]],
  // 모듈: 핀이 달린 칩
  module: [
    ['rect', { x: 6, y: 6, width: 12, height: 12, rx: 1.5 }],
    ['path', { d: 'M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4' }],
    ['rect', { x: 10, y: 10, width: 4, height: 4 }],
  ],
};

export function createSlotIcon(slot, className) {
  const root = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', class: className || 'fpi-icon' });
  const g = svg('g', { fill: 'currentColor', 'fill-opacity': '0.25', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, root);
  const list = ICON_SHAPES[slot] || ICON_SHAPES.weapon;
  for (let i = 0; i < list.length; i++) svg(list[i][0], list[i][1], g);
  return root;
}

function lockIcon() {
  const root = svg('svg', { viewBox: '0 0 24 24', class: 'fpi-lock', 'aria-label': '잠금' });
  const g = svg('g', { fill: '#fff', stroke: '#000', 'stroke-width': '1.2' }, root);
  svg('rect', { x: 5, y: 11, width: 14, height: 10, rx: 2 }, g);
  svg('path', { d: 'M8 11V8a4 4 0 0 1 8 0v3', fill: 'none', stroke: '#fff', 'stroke-width': '2.4' }, g);
  return root;
}

function upIcon() {
  const root = svg('svg', { viewBox: '0 0 24 24', class: 'fpi-up', 'aria-label': '더 높은 기본 능력치' });
  svg('path', { d: 'M12 3l9 11h-6v7H9v-7H3z', fill: '#5fd068', stroke: '#000', 'stroke-width': '1.2', 'stroke-linejoin': 'round' }, root);
  return root;
}

function fmtPct1(v) {
  return v.toFixed(1);
}

function signed(text, v) {
  return (v >= 0 ? '+' : '-') + text;
}

function affixLabel(def) {
  return def.name.replace(/\s*%$/, '');
}

// '공격 속도 +8.2%', '공격력 +4'
export function affixText(affix) {
  const def = AFFIXES[affix.id];
  if (!def) return String(affix.id);
  const v = Number(affix.value) || 0;
  if (def.pct) return affixLabel(def) + ' ' + signed(fmtPct1(Math.abs(v)), v) + '%';
  return affixLabel(def) + ' ' + signed(fmt(Math.abs(v)), v);
}

// '천둥새김 +4'
export function itemTitle(item) {
  return itemName(item) + (item.enh > 0 ? ' +' + item.enh : '');
}

// '전설 연사총  ilvl 18'
export function itemSubtitle(item) {
  const kind = item.slot === 'weapon' && item.weaponType ? WEAPONS[item.weaponType].name : SLOT_INFO[item.slot].name;
  return RARITIES[item.rarity].name + ' ' + kind + '  ilvl ' + item.ilvl;
}

export function uniqueText(item) {
  if (!item.uniqueId || !LEGENDARIES[item.uniqueId]) return '';
  return '고유: ' + LEGENDARIES[item.uniqueId].desc;
}

export function setText(item) {
  if (!item.setId || !SETS[item.setId]) return '';
  const s = SETS[item.setId];
  return '세트: ' + s.name + '\n2부위: ' + s.desc2 + '\n4부위: ' + s.desc4;
}

function baseText(item) {
  const kind = baseStatKind(item.slot);
  const v = baseStatValue(item);
  const pct = kind === 'atkPct' || kind === 'hpPct';
  return { label: BASE_LABEL[kind], value: v, text: pct ? fmtPct1(v) + '%' : fmt(v) };
}

// 칸 하나. opts = { equipped, upgrade, onClick }
export function renderItemCell(item, opts) {
  injectCss('fpi-css', buildCss());
  const o = opts || {};
  const cell = el('button', 'fpi-cell fpi-r' + item.rarity);
  cell.type = 'button';
  cell.setAttribute('aria-label', itemTitle(item) + ', ' + itemSubtitle(item));
  cell.appendChild(createSlotIcon(item.slot, 'fpi-icon'));
  cell.appendChild(el('span', 'fpi-tag fpi-ilvl', String(item.ilvl)));
  if (item.enh > 0) cell.appendChild(el('span', 'fpi-tag fpi-enh', '+' + item.enh));
  if (o.equipped) cell.appendChild(el('span', 'fpi-tag fpi-eq', '장착'));
  if (item.locked) cell.appendChild(lockIcon());
  if (o.upgrade) cell.appendChild(upIcon());
  if (o.onClick) cell.addEventListener('click', () => o.onClick(item));
  return cell;
}

function findById(save, id) {
  if (!id) return null;
  const list = save.stash || [];
  for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
  return null;
}

function equippedMap(save) {
  const m = {};
  for (let i = 0; i < SLOTS.length; i++) m[SLOTS[i]] = findById(save, save.equipped[SLOTS[i]]);
  return m;
}

function arrow(dir) {
  return dir > 0 ? '▲' : dir < 0 ? '▼' : '';
}

function dirClass(dir) {
  return dir > 0 ? 'fpi-up-c' : dir < 0 ? 'fpi-dn-c' : '';
}

function line(left, right, cls) {
  const row = el('div', 'fpi-line');
  row.appendChild(el('span', '', left));
  if (right !== undefined && right !== '') row.appendChild(el('span', cls || '', right));
  return row;
}

function diffText(delta, pct) {
  const mag = pct ? fmtPct1(Math.abs(delta)) : fmt(Math.abs(delta));
  return '(' + arrow(delta) + ' ' + (delta > 0 ? '+' : '-') + mag + ')';
}

function statValueText(key, v) {
  if (key === 'critChance' || key === 'critDamage') return Math.round(v * 1000) / 10 + '%';
  if (key === 'atkSpdPct') return fmtPct1(v) + '%';
  if (key.startsWith('set:')) return v === 0 ? '꺼짐' : v + '부위';
  return fmt(v);
}

function compareSection(item, ctx) {
  const eq = equippedMap(ctx.save);
  const level = ctx.level || 1;
  const cards = ctx.cards || null;   // 원정 중이면 지금 고른 카드 장수. 레벨 배수에 들어가 공격력과 체력 값이 달라진다
  const before = computeStats(eq, level, createEmptyStats(), cards);
  eq[item.slot] = item;
  const after = computeStats(eq, level, createEmptyStats(), cards);
  const lines = compareStats(before, after, []);
  const box = el('div');
  box.appendChild(el('div', 'fpi-h', '장착 시 변화'));
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const same = l.dir === 0;
    const right = statValueText(l.key, l.before) + ' → ' + statValueText(l.key, l.after) + (same ? '' : ' ' + arrow(l.dir));
    box.appendChild(line(l.label, right, dirClass(l.dir)));
  }
  return box;
}

// ctx = { save, mode: 'stash'|'bag', onEquip, onSalvage, onLock, level, cards }
export function openItemSheet(item, ctx) {
  injectCss('fpi-css', buildCss());
  const save = ctx.save;
  const cur = findById(save, save.equipped[item.slot]);
  const isEquipped = !!cur && cur.id === item.id;
  const root = el('div', 'fpi-sheet');
  let handle = null;
  const close = () => { if (handle) handle.close(); };

  // 머리줄: 이름과 잠금
  const head = el('div', 'fpi-head');
  const ttl = el('div', 'fpi-ttl');
  ttl.appendChild(el('div', 'fpi-name fpi-c' + item.rarity, itemTitle(item)));
  ttl.appendChild(el('div', 'fpi-sub', itemSubtitle(item)));
  head.appendChild(ttl);
  const lockBtn = el('button', 'fpi-btn fpi-lockbtn');
  lockBtn.type = 'button';
  const paintLock = () => {
    lockBtn.textContent = item.locked ? '잠금 중' : '잠금';
    withIcon(lockBtn, 'lock');
    lockBtn.className = 'fpi-btn fpi-lockbtn' + (item.locked ? ' fpi-on' : '');
    if (salvageBtn) salvageBtn.disabled = !!item.locked || isEquipped;
  };
  lockBtn.addEventListener('click', () => {
    if (ctx.onLock) ctx.onLock(item); // 호출한 쪽이 item.locked를 바꾼다
    paintLock();
  });
  head.appendChild(lockBtn);
  root.appendChild(head);

  // 기본 능력치와 장착 중인 것과의 차이
  const b = baseText(item);
  let baseDiff = '';
  let baseCls = '';
  if (cur && !isEquipped && baseStatKind(cur.slot) === baseStatKind(item.slot)) {
    const d = b.value - baseStatValue(cur);
    if (Math.abs(d) >= EPS) { baseDiff = diffText(d, b.text.endsWith('%')); baseCls = dirClass(d); }
  }
  root.appendChild(line(b.label + ' ' + b.text, baseDiff, baseCls));

  // 옵션
  if (item.affixes.length > 0) {
    root.appendChild(el('hr', 'fpi-sep'));
    for (let i = 0; i < item.affixes.length; i++) {
      const a = item.affixes[i];
      let right = '';
      let cls = '';
      if (cur && !isEquipped) {
        let same = null;
        for (let k = 0; k < cur.affixes.length; k++) if (cur.affixes[k].id === a.id) same = cur.affixes[k];
        if (!same) { right = '(신규)'; cls = 'fpi-new'; }
        else {
          const d = a.value - same.value;
          if (Math.abs(d) >= EPS) { right = diffText(d, AFFIXES[a.id] ? AFFIXES[a.id].pct : false); cls = dirClass(d); }
        }
      }
      root.appendChild(line(affixText(a), right, cls));
    }
  }

  const uq = uniqueText(item);
  if (uq) {
    root.appendChild(el('hr', 'fpi-sep'));
    root.appendChild(el('div', 'fpi-uniq', uq));
  }
  const st = setText(item);
  if (st) {
    root.appendChild(el('hr', 'fpi-sep'));
    root.appendChild(el('div', 'fpi-set', st));
  }

  root.appendChild(el('hr', 'fpi-sep'));
  if (isEquipped) root.appendChild(el('div', 'fpi-sub', '현재 장착 중인 장비입니다.'));
  else root.appendChild(compareSection(item, ctx));

  // 단추줄
  const btns = el('div', 'fpi-btns');
  const salvageBtn = el('button', 'fpi-btn', '분해');
  salvageBtn.type = 'button';
  withIcon(salvageBtn, 'spark');
  salvageBtn.addEventListener('click', async () => {
    if (item.locked || isEquipped) return;
    if (item.rarity >= 2) {
      const ok = await confirmDialog(itemTitle(item) + ' 장비를 분해할까요?', '분해', '취소');
      if (!ok) return;
    }
    close();
    if (ctx.onSalvage) ctx.onSalvage(item);
  });
  const equipBtn = el('button', 'fpi-btn fpi-main', isEquipped ? '장착 중' : '장착');
  equipBtn.type = 'button';
  withIcon(equipBtn, 'check');
  equipBtn.disabled = isEquipped;
  equipBtn.addEventListener('click', () => {
    close();
    if (ctx.onEquip) ctx.onEquip(item);
  });
  btns.appendChild(salvageBtn);
  btns.appendChild(equipBtn);
  root.appendChild(btns);
  paintLock();

  handle = openSheet(root, {});
  return { close };
}
