// 장비 칸, 장비 상세 시트, 옵션 문구. 브라우저 전용 모듈. 설계 4.28, 기획 10.4.
import { RARITIES, SLOTS, SLOT_INFO, WEAPONS, AFFIXES, LEGENDARIES, SETS, WEAPON_CLASSES, BOOSTS, SIDEARM_VARIANTS } from './data.js';
import { baseStatKind, baseStatValue, itemName, weaponTypeName, weaponClassOf } from './items.js';
import { canEquip, classCharNames } from './wclass.js';
import { computeStats, compareStats } from './stats.js';
import { CHARACTERS, DEFAULT_CHARACTER, LEGEND_VARIANT } from './kits.js';
import { createEmptyStats } from './state.js';
import { el, injectCss, openSheet, confirmDialog, fmt } from './dom.js';
import { withIcon } from './icons.js';
import { createItemIcon, gearIconArt, itemIconArt } from './item_icons.js';
import { SKILL_DEFS } from './skilldefs.js';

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
.fpi-cell.fpi-off svg.fpi-icon{filter:brightness(.6)}
.fpi-cls{right:4px;top:3px;padding:1px 3px;border-radius:4px;background:#000b;color:#ffd0f2;font-size:13px}
.fpi-cell .fpi-lock~.fpi-cls,.fpi-cls.fpi-cls-l{right:22px}
.fpi-no{color:#ffb0c8}
.fpi-sheet{color:#eee;font:15px/1.45 system-ui,sans-serif}
.fpi-head{display:flex;align-items:flex-start;gap:10px}
.fpi-detail-icon{box-sizing:border-box;flex:none;width:48px;height:48px;background:#20232b;border-radius:8px}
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

export function createSlotIcon(slot, className) {
  return createItemIcon(gearIconArt(slot), className || 'fpi-icon');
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
  const kind = item.slot === 'weapon' && item.weaponType ? weaponTypeName(item.weaponType, weaponClassOf(item)) : SLOT_INFO[item.slot].name;
  return RARITIES[item.rarity].name + ' ' + kind + '  ilvl ' + item.ilvl;
}

// 장비 문구를 보여 줄 인양사(거점에서 고른 인양사, 원정 중에는 출격한 인양사). 스킬 전용 전설 문구와 기본 공격 이름이 이 인양사를 따른다.
let viewChar = DEFAULT_CHARACTER;
export function setViewChar(id) {
  viewChar = CHARACTERS[id] ? id : DEFAULT_CHARACTER;
}

// 강화 아이템의 이름과 짧은 설명({ name, desc }). 칼 계열 인양사는 보조 무장을 칼 판으로 읽는다(WEAPON_CLASS_DESIGN 2.2).
// 이름과 설명을 보이는 곳은 모두 이 함수를 거친다. 표 객체를 그대로 돌려주므로 할당하지 않는다.
export function boostText(id, charId) {
  const ch = CHARACTERS[charId];
  const vs = ch ? SIDEARM_VARIANTS[ch.weaponClass] : undefined;
  return vs !== undefined && vs[id] !== undefined ? vs[id] : BOOSTS[id];
}

// 받침이 있으면 '은', 없으면 '는'
function eun(name) {
  const c = name.charCodeAt(name.length - 1);
  return c >= 0xAC00 && c <= 0xD7A3 && (c - 0xAC00) % 28 !== 0 ? '은' : '는';
}

// 지금 인양사가 못 끼는 무기의 안내 한 줄. 낄 수 있으면 빈 글(WEAPON_CLASS_DESIGN 1.6)
export function classLine(item) {
  if (canEquip(viewChar, item)) return '';
  const nm = CHARACTERS[viewChar].name;
  return nm + eun(nm) + ' 낄 수 없습니다. 낄 수 있는 인양사: ' + classCharNames(weaponClassOf(item));
}

// 허공 발판(L11) 문구. 인양사의 공중 기술로 고른다(SET_SKILL_DESIGN 1.1)
export function airJumpText(charId) {
  const ch = CHARACTERS[charId] || CHARACTERS[DEFAULT_CHARACTER];
  if (ch.air === 'double') return '고유: 공중에서 점프를 한 번 더 할 수 있다. 이단 점프가 삼단 점프가 된다.';
  if (ch.air === 'hover') return '고유: 공중에서 점프를 누르면 한 번 더 뛴다. 그 뒤에 점프를 다시 누르면 체공한다.';
  return '고유: 공중에서 점프를 누르면 한 번 더 뛴다. 그 뒤에 점프를 다시 누르면 활공한다.';
}

export function uniqueText(item) {
  if (!item.uniqueId || !LEGENDARIES[item.uniqueId]) return '';
  const id = item.uniqueId;
  if (id === 'L11') return airJumpText(viewChar) + '\n인양사에 따라 효과가 다릅니다.';
  const base = LEGEND_VARIANT[id] !== undefined && viewChar !== DEFAULT_CHARACTER ? LEGEND_VARIANT[id] : '고유: ' + LEGENDARIES[id].desc;
  return LEGEND_VARIANT[id] !== undefined ? base + '\n인양사에 따라 효과가 다릅니다.' : base;
}

// 장비 상세에 보이는 "지금 인양사의 기본 공격" 이름. 무기가 아니면 빈 글.
export function attackLine(item) {
  if (item.slot !== 'weapon' || !item.weaponType || !canEquip(viewChar, item)) return '';
  const ch = CHARACTERS[viewChar];
  const def = ch.attack ? ch.attack[item.weaponType] : WEAPONS[item.weaponType];
  return '지금 인양사(' + ch.name + ')의 기본 공격: ' + def.name;
}

// 전용 세트(SET_SKILL_DESIGN 2.1)의 주인 인양사 id. 세트의 대상 스킬을 칸 3개 중 하나로 가진 인양사다. 공용 세트면 null
export function setOwner(setId) {
  const s = SETS[setId];
  if (!s || !s.skill) return null;
  for (const id of Object.keys(CHARACTERS)) if (CHARACTERS[id].skills.indexOf(s.skill) >= 0) return id;
  return null;
}

// 세트 이름 한 줄. 전용 세트면 "(노을 전용)"을 붙인다
export function setNameLine(setId) {
  const s = SETS[setId];
  if (!s) return '';
  const own = setOwner(setId);
  return '세트: ' + s.name + (own ? ' (' + CHARACTERS[own].name + ' 전용)' : '');
}

export function setText(item) {
  if (!item.setId || !SETS[item.setId]) return '';
  const s = SETS[item.setId];
  let t = setNameLine(item.setId) + '\n2부위: ' + s.desc2 + '\n4부위: ' + s.desc4;
  const v = s.four && s.four.variant ? SKILL_DEFS[s.four.variant] : null;
  if (v) t += '\n' + v.name + '(대기시간 ' + v.cd + '초): ' + v.desc;
  const own = setOwner(item.setId);
  if (own && own !== viewChar) t += '\n지금 인양사(' + CHARACTERS[viewChar].name + ')에게는 세트 효과가 없습니다.';
  return t;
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
  cell.appendChild(createItemIcon(itemIconArt(item), 'fpi-icon'));
  cell.appendChild(el('span', 'fpi-tag fpi-ilvl', String(item.ilvl)));
  if (item.enh > 0) cell.appendChild(el('span', 'fpi-tag fpi-enh', '+' + item.enh));
  if (o.equipped) cell.appendChild(el('span', 'fpi-tag fpi-eq', '장착'));
  // 지금 인양사가 못 끼는 무기: 아이콘을 어둡게 하고 오른쪽 위에 계열 글자를 단다
  if (item.slot === 'weapon' && !canEquip(viewChar, item)) {
    cell.classList.add('fpi-off');
    cell.appendChild(el('span', 'fpi-tag fpi-cls' + (item.locked ? ' fpi-cls-l' : ''), WEAPON_CLASSES[weaponClassOf(item)].short));
  }
  // 다른 인양사의 전용 세트: 오른쪽 위에 주인 이름 첫 글자(계열 글자와 같은 자리, 같은 크기)
  const owner = item.setId ? setOwner(item.setId) : null;
  if (owner && owner !== viewChar) cell.appendChild(el('span', 'fpi-tag fpi-cls' + (item.locked ? ' fpi-cls-l' : ''), CHARACTERS[owner].name.charAt(0)));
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

// 이 장비와 견줄 장착 장비. 무기는 같은 계열 칸에 장착한 무기다
function equippedFor(save, item) {
  if (item.slot === 'weapon' && save.weaponByClass) return findById(save, save.weaponByClass[weaponClassOf(item)]);
  return findById(save, save.equipped[item.slot]);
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
  const before = computeStats(eq, level, createEmptyStats(), cards, undefined, CHARACTERS[viewChar]);
  eq[item.slot] = item;
  const after = computeStats(eq, level, createEmptyStats(), cards, undefined, CHARACTERS[viewChar]);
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
  const cur = equippedFor(save, item);
  const isEquipped = !!cur && cur.id === item.id;
  const noLine = classLine(item);   // 못 끼는 무기면 안내 줄. 견주기는 같은 계열 칸의 무기와 한다
  const root = el('div', 'fpi-sheet');
  let handle = null;
  const close = () => { if (handle) handle.close(); };

  // 머리줄: 이름과 잠금
  const head = el('div', 'fpi-head');
  const ttl = el('div', 'fpi-ttl');
  ttl.appendChild(el('div', 'fpi-name fpi-c' + item.rarity, itemTitle(item)));
  ttl.appendChild(el('div', 'fpi-sub', itemSubtitle(item)));
  head.appendChild(createItemIcon(itemIconArt(item), 'fpi-detail-icon fpi-r' + item.rarity));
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

  const al = attackLine(item);
  if (al) root.appendChild(el('div', 'fpi-sub', al));
  if (noLine) root.appendChild(el('div', 'fpi-sub fpi-no', noLine));
  if (item.copy) root.appendChild(el('div', 'fpi-sub', '옮겨 받은 무기입니다. 분해해도 재료가 나오지 않습니다.'));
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
  if (isEquipped) root.appendChild(el('div', 'fpi-sub', noLine ? WEAPON_CLASSES[weaponClassOf(item)].name + ' 칸에 장착 중인 장비입니다.' : '현재 장착 중인 장비입니다.'));
  else if (!noLine) root.appendChild(compareSection(item, ctx));

  // 버튼줄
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
  const equipBtn = el('button', 'fpi-btn fpi-main', isEquipped ? '장착 중' : noLine ? WEAPON_CLASSES[weaponClassOf(item)].name + ' 칸에 장착' : '장착');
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
