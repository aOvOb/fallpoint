// 보관함 처리: 장착, 분해, 강화, 옵션 다시 뽑기, 임시 수령함. 순수 모듈. 모두 save를 직접 바꾼다.
import { STASH_SIZE } from './constants.js';
import { SLOTS, AFFIXES, WEAPON_CLASS_IDS } from './data.js';
import { DEFAULT_CHARACTER } from './kits.js';
import {
  salvageYield, enhanceCost, rerollCost, rerollCandidates, affixValueRange, weaponClassOf, swapSetChoices,
} from './items.js';
import { weaponSlots, canEquip, syncWeaponSlot } from './wclass.js';

const MATERIAL_KEYS = ['scrap', 'dust', 'shard', 'glow'];
const MATERIAL_NAMES = { gold: '골드', scrap: '고철', dust: '별가루', shard: '궤도 핵편', glow: '잔광' };
const COST_KEYS = ['gold', 'scrap', 'dust', 'shard', 'glow'];

function fail(reason) {
  return { ok: false, reason };
}

function indexIn(list, id) {
  for (let i = 0; i < list.length; i++) {
    if (list[i].id === id) return i;
  }
  return -1;
}

export function findItem(save, id) {
  let i = indexIn(save.stash, id);
  if (i >= 0) return save.stash[i];
  i = indexIn(save.overflow, id);
  if (i >= 0) return save.overflow[i];
  return null;
}

// 다른 계열 칸에 장착해 둔 무기도 장착 중으로 친다(일괄 분해, 자동 분해에서 사라지지 않게)
export function isEquipped(save, id) {
  for (let i = 0; i < SLOTS.length; i++) {
    if (save.equipped[SLOTS[i]] === id) return true;
  }
  const w = save.weaponByClass;
  if (w && typeof w === 'object') {
    for (let i = 0; i < WEAPON_CLASS_IDS.length; i++) if (w[WEAPON_CLASS_IDS[i]] === id) return true;
  }
  return false;
}

export function equippedItems(save) {
  const out = {};
  for (let i = 0; i < SLOTS.length; i++) {
    const id = save.equipped[SLOTS[i]];
    out[SLOTS[i]] = id ? findItem(save, id) : null;
  }
  return out;
}

// 무기는 그 무기의 계열 칸에 장착한다. 지금 고른 인양사의 계열이 아니어도 된다(그 계열 인양사가 출격할 때 쓴다)
export function equip(save, id) {
  const item = indexIn(save.stash, id) >= 0 ? findItem(save, id) : null;
  if (!item) return { ok: false, prevId: null, reason: '보관함에 없는 장비입니다.' };
  if (item.slot === 'weapon') {
    const w = weaponSlots(save);
    const cls = weaponClassOf(item);
    const prev = w[cls] || null;
    if (prev === id) return { ok: false, prevId: prev, reason: '이미 장착 중입니다.' };
    w[cls] = id;
    syncWeaponSlot(save);
    return { ok: true, prevId: prev, weaponClass: cls };
  }
  const prevId = save.equipped[item.slot] || null;
  if (prevId === id) return { ok: false, prevId, reason: '이미 장착 중입니다.' };
  save.equipped[item.slot] = id;
  return { ok: true, prevId };
}

export function addMaterials(save, yieldObj) {
  for (let i = 0; i < MATERIAL_KEYS.length; i++) {
    const k = MATERIAL_KEYS[i];
    save.materials[k] += yieldObj[k] || 0;
  }
}

function removeFrom(list, id) {
  const i = indexIn(list, id);
  if (i >= 0) list.splice(i, 1);
}

// 분해한 장비의 다시 뽑기 대기 후보는 함께 지운다
function dropPendingReroll(save, ids) {
  if (save.pendingReroll && ids.indexOf(save.pendingReroll.id) >= 0) save.pendingReroll = null;
}

export function salvage(save, id) {
  const item = findItem(save, id);
  if (!item) return { ok: false, yield: null, reason: '없는 장비입니다.' };
  if (item.locked) return { ok: false, yield: null, reason: '잠긴 장비는 분해할 수 없습니다.' };
  if (isEquipped(save, id)) return { ok: false, yield: null, reason: '장착 중인 장비는 분해할 수 없습니다.' };
  const y = salvageYield(item);
  addMaterials(save, y);
  removeFrom(save.stash, id);
  removeFrom(save.overflow, id);
  dropPendingReroll(save, [id]);
  return { ok: true, yield: y };
}

function bulkTargets(save, rarities) {
  const ids = [];
  const total = { scrap: 0, dust: 0, shard: 0, glow: 0 };
  for (let i = 0; i < save.stash.length; i++) {
    const it = save.stash[i];
    if (it.locked || isEquipped(save, it.id)) continue;
    if (!rarities.includes(it.rarity)) continue;
    ids.push(it.id);
    const y = salvageYield(it);
    for (let k = 0; k < MATERIAL_KEYS.length; k++) total[MATERIAL_KEYS[k]] += y[MATERIAL_KEYS[k]];
  }
  return { ids, yield: total };
}

export function bulkSalvagePreview(save, rarities) {
  return bulkTargets(save, rarities);
}

export function bulkSalvage(save, rarities) {
  const t = bulkTargets(save, rarities);
  addMaterials(save, t.yield);
  const gone = new Set(t.ids);
  save.stash = save.stash.filter((it) => !gone.has(it.id));
  dropPendingReroll(save, t.ids);
  return { count: t.ids.length, yield: t.yield };
}

export function toggleLock(save, id) {
  const item = findItem(save, id);
  if (!item) return false;
  item.locked = !item.locked;
  return item.locked;
}

function missingOf(save, cost) {
  const missing = [];
  for (let i = 0; i < COST_KEYS.length; i++) {
    const k = COST_KEYS[i];
    const have = k === 'gold' ? save.gold : save.materials[k];
    if ((cost[k] || 0) > have) missing.push(MATERIAL_NAMES[k]);
  }
  return missing;
}

function pay(save, cost) {
  save.gold -= cost.gold || 0;
  for (let i = 0; i < MATERIAL_KEYS.length; i++) {
    save.materials[MATERIAL_KEYS[i]] -= cost[MATERIAL_KEYS[i]] || 0;
  }
}

export function enhanceCheck(save, id) {
  const item = findItem(save, id);
  if (!item) return { ok: false, cost: null, missing: [], reason: '없는 장비입니다.' };
  const cost = enhanceCost(item);
  if (!cost) return { ok: false, cost: null, missing: [], reason: '최대 강화 단계입니다.' };
  const missing = missingOf(save, cost);
  return { ok: missing.length === 0, cost, missing };
}

export function enhance(save, id) {
  const check = enhanceCheck(save, id);
  if (!check.ok) return { ok: false, reason: check.reason || '재료가 부족합니다.' };
  pay(save, check.cost);
  findItem(save, id).enh++;
  return { ok: true };
}

export function rerollCheck(save, id, index) {
  if (save.pendingReroll) {
    return { ok: false, cost: null, missing: [], reason: '고르지 않은 다시 뽑기 후보가 있습니다. 먼저 하나를 고르세요.' };
  }
  const item = findItem(save, id);
  if (!item) return { ok: false, cost: null, missing: [], reason: '없는 장비입니다.' };
  if (!Number.isInteger(index) || index < 0 || index >= item.affixes.length) {
    return { ok: false, cost: null, missing: [], reason: '옵션 칸이 올바르지 않습니다.' };
  }
  if (item.rerollIndex !== null && item.rerollIndex !== index) {
    return { ok: false, cost: null, missing: [], reason: '이 장비는 다른 옵션 칸으로 고정되어 있습니다.' };
  }
  const cost = rerollCost(item);
  const missing = missingOf(save, cost);
  if (missing.length > 0) return { ok: false, cost, missing, reason: '재료가 부족합니다.' };
  return { ok: true, cost, missing, reason: '' };
}

export function rerollRoll(save, id, index, rng) {
  const check = rerollCheck(save, id, index);
  if (!check.ok) return { ok: false, candidates: [], reason: check.reason };
  const item = findItem(save, id);
  const found = rerollCandidates(rng, item, index);
  pay(save, check.cost);
  item.rerollIndex = index;
  item.rerollCount++;
  const cur = item.affixes[index];
  save.pendingReroll = { id, index, options: found.map((c) => ({ id: c.id, value: c.value })) };
  return { ok: true, candidates: [{ id: cur.id, value: cur.value }, ...found] };
}

// affix는 rerollRoll이 돌려준 후보 하나({ id, value }). 대기 후보(save.pendingReroll)에 없는 값은 거부한다.
// 성공하면 대기 후보를 지운다.
export function rerollChoose(save, id, index, affix) {
  const item = findItem(save, id);
  if (!item || item.rerollIndex !== index || !affix || !AFFIXES[affix.id]) return { ok: false };
  const cur = item.affixes[index];
  if (!cur) return { ok: false };
  const pend = save.pendingReroll;
  if (!pend || pend.id !== id || pend.index !== index) return { ok: false };
  let listed = affix.id === cur.id && affix.value === cur.value;
  for (let i = 0; i < pend.options.length && !listed; i++) {
    listed = pend.options[i].id === affix.id && pend.options[i].value === affix.value;
  }
  if (!listed) return { ok: false };
  if (affix.id !== cur.id) {
    if (!AFFIXES[affix.id].slots.includes(item.slot)) return { ok: false };
    for (let i = 0; i < item.affixes.length; i++) {
      if (i !== index && item.affixes[i].id === affix.id) return { ok: false };
    }
  }
  const range = affixValueRange(affix.id, item.ilvl);
  if (affix.id !== cur.id && (affix.value < range.min || affix.value > range.max)) return { ok: false };
  item.affixes[index] = { id: affix.id, value: affix.value };
  save.pendingReroll = null;
  return { ok: true };
}

// 전용 세트 바꿔 달기(SF_CYBER_DIRECTION 11.2): 같은 부위, 같은 인양사의 다른 전용 세트로 setId만 바꾼다. 아이템 레벨, 강화, 옵션, 다시 뽑기 기록은 그대로다. 난수를 쓰지 않는다.
export const SWAP_SET_COST = Object.freeze({ shard: 3, glow: 1 });

export function swapSetCheck(save, id, setId, ex) {
  const item = findItem(save, id);
  if (!item) return { ok: false, cost: null, missing: [], reason: '없는 장비입니다.' };
  const choices = swapSetChoices(item.setId, ex);
  if (choices.length === 0) return { ok: false, cost: null, missing: [], reason: '바꿀 수 있는 세트가 없는 장비입니다.' };
  if (choices.indexOf(setId) < 0) return { ok: false, cost: SWAP_SET_COST, missing: [], reason: '이 장비로 바꿀 수 없는 세트입니다.' };
  const missing = missingOf(save, SWAP_SET_COST);
  if (missing.length > 0) return { ok: false, cost: SWAP_SET_COST, missing, reason: '재료가 부족합니다.' };
  return { ok: true, cost: SWAP_SET_COST, missing, reason: '' };
}

export function swapSet(save, id, setId, ex) {
  const check = swapSetCheck(save, id, setId, ex);
  if (!check.ok) return { ok: false, reason: check.reason };
  pay(save, check.cost);
  findItem(save, id).setId = setId;
  return { ok: true };
}

export function claimOverflow(save) {
  let moved = 0;
  while (save.overflow.length > 0 && save.stash.length < STASH_SIZE) {
    save.stash.push(save.overflow.shift());
    moved++;
  }
  return moved;
}

export function canSortie(save) {
  return save.overflow.length === 0;
}

// charId는 출격한 인양사다(없으면 고른 인양사). 그 인양사가 못 끼는 무기는 거절한다.
export function equipFromBag(save, bag, bagIndex, charId) {
  const item = bag[bagIndex];
  if (!item) return { ok: false, reason: '가방에 없는 장비입니다.' };
  const who = charId || (save.chars ? save.chars.selected : DEFAULT_CHARACTER);
  if (!canEquip(who, item)) return { ok: false, reason: '이 인양사는 낄 수 없는 무기입니다.' };
  const weapon = item.slot === 'weapon';
  const cls = weapon ? weaponClassOf(item) : null;
  const prevId = weapon ? weaponSlots(save)[cls] || null : save.equipped[item.slot] || null;
  const prevIdx = prevId ? indexIn(save.stash, prevId) : -1;
  if (prevIdx < 0 && save.stash.length >= STASH_SIZE) {
    return { ok: false, reason: '보관함이 가득 찼습니다.' };
  }
  save.stash.push(item);
  if (weapon) weaponSlots(save)[cls] = item.id;
  save.equipped[item.slot] = item.id;
  if (prevIdx >= 0) {
    bag[bagIndex] = save.stash.splice(prevIdx, 1)[0];
  } else {
    bag.splice(bagIndex, 1);
  }
  if (weapon) syncWeaponSlot(save);
  return { ok: true };
}

