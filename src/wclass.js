// 무기 계열(WEAPON_CLASS_DESIGN 1.5, 1.7). 순수 모듈. 계열마다 장착한 무기 칸(save.weaponByClass)을 맞추고,
// 인양사가 낄 수 있는 무기를 판정하고, 무기가 없는 계열에 무기를 준다. save, inventory, runlogic, modes가 함께 쓰려고 낮은 층에 둔다.
import { WEAPON_CLASS_IDS } from './data.js';
import { CHARACTERS, CHARACTER_ORDER, DEFAULT_CHARACTER } from './kits.js';
import { weaponClassOf, classTail, baseStatValue } from './items.js';

function indexIn(list, id) {
  for (let i = 0; i < list.length; i++) if (list[i].id === id) return i;
  return -1;
}

function findIn(save, id) {
  let i = indexIn(save.stash, id);
  if (i >= 0) return save.stash[i];
  const of = save.overflow || [];
  i = indexIn(of, id);
  return i >= 0 ? of[i] : null;
}

// 계열마다 장착한 무기 id 칸. 옛 저장이나 시험용 저장처럼 칸이 없으면 만든다
export function weaponSlots(save) {
  if (!save.weaponByClass || typeof save.weaponByClass !== 'object') {
    save.weaponByClass = {};
    for (let i = 0; i < WEAPON_CLASS_IDS.length; i++) save.weaponByClass[WEAPON_CLASS_IDS[i]] = null;
  }
  return save.weaponByClass;
}


// 인양사의 무기 계열(없는 id면 하람의 계열)
export function charClassOf(charId) {
  return (CHARACTERS[charId] || CHARACTERS[DEFAULT_CHARACTER]).weaponClass;
}

// 이 인양사가 이 장비를 낄 수 있는가. 무기가 아니면 늘 참이다(WEAPON_CLASS_DESIGN 1.5)
export function canEquip(charId, item) {
  if (!item || item.slot !== 'weapon') return true;
  return weaponClassOf(item) === charClassOf(charId);
}

// 계열을 낄 수 있는 인양사 이름 목록('하람, 가람')
export function classCharNames(cls) {
  const out = [];
  for (let i = 0; i < CHARACTER_ORDER.length; i++) {
    const c = CHARACTERS[CHARACTER_ORDER[i]];
    if (c.weaponClass === cls) out.push(c.name);
  }
  return out.join(', ');
}

// 계열마다 칸이 비었거나 보관함에 없는 무기를 가리키면, 보관함에서 그 계열의 기본 능력치가 가장 높은 무기로 채운다.
// 그 뒤 equipped.weapon을 고른 인양사 계열의 칸과 같게 맞춘다. 여러 번 불러도 결과가 같다.
export function syncWeaponSlot(save) {
  const w = weaponSlots(save);
  for (let i = 0; i < WEAPON_CLASS_IDS.length; i++) {
    const c = WEAPON_CLASS_IDS[i];
    const k = indexIn(save.stash, w[c]);
    if (k >= 0 && save.stash[k].slot === 'weapon' && weaponClassOf(save.stash[k]) === c) continue;
    let best = null;
    let bestV = -1;
    for (let j = 0; j < save.stash.length; j++) {
      const it = save.stash[j];
      if (it.slot !== 'weapon' || weaponClassOf(it) !== c) continue;
      const v = baseStatValue(it);
      if (v > bestV) { best = it; bestV = v; }
    }
    w[c] = best ? best.id : null;
  }
  const sel = save.chars && CHARACTERS[save.chars.selected] ? save.chars.selected : DEFAULT_CHARACTER;
  save.equipped.weapon = w[charClassOf(sel)];
}

function hasClassWeapon(save, cls) {
  const lists = [save.stash, save.overflow || []];
  for (let l = 0; l < lists.length; l++) {
    for (let i = 0; i < lists[l].length; i++) if (lists[l][i].slot === 'weapon' && weaponClassOf(lists[l][i]) === cls) return true;
  }
  return false;
}

// 연 인양사의 계열 중 보관함과 임시 수령함에 무기가 하나도 없는 계열에 무기 하나를 보관함에 넣는다(1.7의 2번). 넣은 장비 목록을 돌려준다.
// fromEquipped가 참이면(옛 저장 이전) 장착 중이던 무기의 복사본을 준다. 강화 단계는 0이고 분해해도 재료가 나오지 않는다(copy).
// 아니면 일반 등급 빠름 틀 무기를 준다. ilvl은 가진 무기 중 최고 ilvl의 0.8배(내림, 최소 1)다.
// id에 계열 꼬리가 붙어 있어 계열 칸이 지워진 저장에서도 다시 주지 않는다. 보관함이 가득이어도 넣는다(계열당 1칸).
export function ensureClassWeapons(save, fromEquipped) {
  const added = [];
  const unlocked = save.chars && Array.isArray(save.chars.unlocked) ? save.chars.unlocked : [DEFAULT_CHARACTER];
  for (let i = 0; i < WEAPON_CLASS_IDS.length; i++) {
    const c = WEAPON_CLASS_IDS[i];
    let need = false;
    for (let k = 0; k < unlocked.length && !need; k++) need = !!CHARACTERS[unlocked[k]] && CHARACTERS[unlocked[k]].weaponClass === c;
    if (!need || hasClassWeapon(save, c)) continue;
    const src = fromEquipped ? findIn(save, save.equipped.weapon) : null;
    let item;
    if (src && src.slot === 'weapon') {
      item = {
        ...src, id: src.id + classTail(c), weaponClass: c, enh: 0, locked: false, copy: true,
        affixes: src.affixes.map((a) => ({ id: a.id, value: a.value })),
      };
    } else {
      let top = 1;
      const lists = [save.stash, save.overflow || []];
      for (let l = 0; l < lists.length; l++) {
        for (let j = 0; j < lists[l].length; j++) if (lists[l][j].slot === 'weapon' && lists[l][j].ilvl > top) top = lists[l][j].ilvl;
      }
      item = {
        id: 'start-weapon' + classTail(c), slot: 'weapon', weaponType: 'rifle', weaponClass: c, rarity: 0,
        ilvl: Math.max(1, Math.floor(top * 0.8)), affixes: [], uniqueId: null, setId: null, enh: 0,
        rerollIndex: null, rerollCount: 0, locked: false, copy: false,
      };
    }
    if (findIn(save, item.id)) continue;   // 같은 id가 다른 계열로 남아 있으면(손댄 저장) 겹쳐 넣지 않는다
    save.stash.push(item);
    added.push(item);
  }
  return added;
}

// 해금이나 계정 합치기 뒤에 부른다: 새 계열에 무기를 주고 계열 칸을 맞춘다
export function settleClassWeapons(save) {
  const added = ensureClassWeapons(save, false);
  syncWeaponSlot(save);
  return added;
}
