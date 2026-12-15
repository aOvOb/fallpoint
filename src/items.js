// 장비 생성, 드롭 굴림, 분해와 강화와 다시 뽑기 비용 계산. 순수 모듈.
import {
  ENHANCE_STEP, ENHANCE_GOLD_K, ENHANCE_REFUND, REROLL_GOLD_K, REROLL_GOLD_GROWTH,
  PITY_THRESHOLD, TIER_Q_STEP,
} from './constants.js';
import {
  RARITY, RARITY_RANK, RARITIES, SLOTS, SLOT_INFO, WEAPON_TYPES, WEAPONS, AFFIXES, AFFIX_IDS,
  LEGENDARIES, SETS, SET_SLOTS, DROP_SOURCES, SALVAGE, BOOSTS, BOOST_IDS, BOOST_TIERS, GEAR_TOP_MULT,
  WEAPON_CLASSES, NEW_GEAR_DROP, EXPAND_GEAR_DROP,
} from './data.js';
import { CHARACTERS, DEFAULT_CHARACTER } from './kits.js';
import { mpow } from './mathx.js';

// 드롭에서 고르는 전설과 세트. 새 장비(L11, 전용 세트)는 NEW_GEAR_DROP이 켜져야 나온다(SET_SKILL_DESIGN 4.3)
const EXPAND_UNIQUES = ['L12', 'L13'];   // 확장 장비(EXPAND_GEAR_DROP)
const LEGENDARY_IDS = Object.keys(LEGENDARIES).filter((id) => (NEW_GEAR_DROP || id !== 'L11') && (EXPAND_GEAR_DROP || EXPAND_UNIQUES.indexOf(id) < 0));
const SET_IDS = Object.keys(SETS).filter((id) => (NEW_GEAR_DROP || !SETS[id].skill) && (EXPAND_GEAR_DROP || !SETS[id].ex));
// 인양사 id -> 세트 희귀도가 뽑혔을 때 고르는 표(SET_SKILL_DESIGN 4.1). 공용 세트를 자기 세트 수만큼, 자기 세트를 공용 세트 수만큼 되풀이해 자기 세트가 늘 절반이다.
// 자기 세트가 하나면 [storm, ash, 자기, 자기], 셋이면 길이 12다(SF_CYBER_DIRECTION 11장). 새 장비가 꺼져 있으면 공용 세트만이다
const COMMON_SET_IDS = Object.keys(SETS).filter((id) => !SETS[id].skill);
function buildSetTable(cid, on, ex) {
  const own = Object.keys(SETS).filter((id) => SETS[id].skill && (ex || !SETS[id].ex) && CHARACTERS[cid].skills.indexOf(SETS[id].skill) >= 0);
  if (!on || own.length === 0) return COMMON_SET_IDS.slice();
  const list = [];
  for (let k = 0; k < own.length; k++) for (let i = 0; i < COMMON_SET_IDS.length; i++) list.push(COMMON_SET_IDS[i]);
  for (let i = 0; i < own.length; i++) for (let k = 0; k < COMMON_SET_IDS.length; k++) list.push(own[i]);
  return list;
}
const SET_TABLE = {};
for (const cid of Object.keys(CHARACTERS)) SET_TABLE[cid] = buildSetTable(cid, NEW_GEAR_DROP, EXPAND_GEAR_DROP);
function setTableOf(charId) {
  const t = SET_TABLE[charId];
  return t !== undefined ? t : SET_TABLE[DEFAULT_CHARACTER];
}
// 시험용: 새 장비를 켰을 때(on)와 껐을 때의 세트 표
export function setDropTable(charId, on, ex = EXPAND_GEAR_DROP) {
  return buildSetTable(CHARACTERS[charId] ? charId : DEFAULT_CHARACTER, on, ex);
}

// 전용 세트 바꿔 달기(SF_CYBER_DIRECTION 11.2): 같은 인양사의 다른 전용 세트 id 목록(지금 세트 제외). 공용 세트와 세트가 아닌 장비는 빈 목록이다.
// 확장 세트(ex)는 확장 장비 드롭이 켜졌을 때만 고를 수 있다(떨어지지 않는 세트를 바꿔 달기로 얻지 못하게 한다)
export function swapSetChoices(setId, ex = EXPAND_GEAR_DROP) {
  const cur = setId ? SETS[setId] : undefined;
  if (cur === undefined || !cur.skill) return [];
  let cid = null;
  const ids = Object.keys(CHARACTERS);
  for (let i = 0; i < ids.length && cid === null; i++) if (CHARACTERS[ids[i]].skills.indexOf(cur.skill) >= 0) cid = ids[i];
  if (cid === null) return [];
  return Object.keys(SETS).filter((id) => id !== setId && SETS[id].skill && (ex || !SETS[id].ex) && CHARACTERS[cid].skills.indexOf(SETS[id].skill) >= 0);
}

// 낙하 등급 T에서 오는 기본 Q(기획 9.2)
function tierQOf(tier) {
  return TIER_Q_STEP * (tier - 1);
}

function tierCoef(ilvl) {
  return Math.ceil(ilvl / 5);
}

// 기획 9.3. 기본 가중치는 RARITIES.baseWeight에서 읽고, Q에 따른 변화율만 여기에 둔다.
// minRarity는 null 또는 RARITY_RANK 기준 값
export function rarityWeights(Q, minRarity, out) {
  out[0] = RARITIES[0].baseWeight / (1 + Q);
  out[1] = RARITIES[1].baseWeight / (1 + 0.3 * Q);
  out[2] = RARITIES[2].baseWeight * (1 + 0.5 * Q);
  out[3] = RARITIES[3].baseWeight * (1 + Q);
  out[4] = RARITIES[4].baseWeight * (1 + 1.5 * Q);
  out[5] = RARITIES[5].baseWeight * (1 + 1.5 * Q);
  if (minRarity !== null && minRarity !== undefined) {
    for (let r = 0; r < 6; r++) {
      if (RARITY_RANK[r] < minRarity) out[r] = 0;
    }
  }
  return out;
}

const weightBuf = new Float64Array(6);

export function rollRarity(rng, Q, minRarity) {
  rarityWeights(Q, minRarity, weightBuf);
  return rng.weighted(weightBuf);
}

function slotsOfCategory(category) {
  if (category === null || category === undefined) return SLOTS;
  const list = [];
  for (let i = 0; i < SLOTS.length; i++) {
    if (SLOT_INFO[SLOTS[i]].category === category) list.push(SLOTS[i]);
  }
  return list;
}

function categoryHasSetSlot(category) {
  const list = slotsOfCategory(category);
  for (let i = 0; i < list.length; i++) if (SET_SLOTS.includes(list[i])) return true;
  return false;
}

export function rollSlot(rng, category) {
  const list = slotsOfCategory(category);
  const w = new Float64Array(list.length);
  for (let i = 0; i < list.length; i++) w[i] = SLOT_INFO[list[i]].weight;
  return list[rng.weighted(w)];
}

export function rollIlvl(rng, tier, high) {
  const top = 5 * tier;
  if (high) return rng.chance(0.5) ? top - 1 : top;
  return rng.int(top - 4, top);
}

// 정수 옵션은 .5에서 올림, % 옵션은 소수 첫째 자리 반올림. 부동소수 오차는 작은 값으로 보정한다
function roundValue(id, v) {
  if (AFFIXES[id].pct) return Math.round(v * 10 + 1e-6) / 10;
  return Math.round(v + 1e-9);
}

export function affixValueRange(affixId, ilvl) {
  const a = AFFIXES[affixId];
  const k = 1 + a.g * (ilvl - 1);
  return { min: roundValue(affixId, a.min * k), max: roundValue(affixId, a.max * k) };
}

export function rollAffixValue(rng, affixId, ilvl) {
  const a = AFFIXES[affixId];
  const k = 1 + a.g * (ilvl - 1);
  return roundValue(affixId, rng.range(a.min, a.max) * k);
}

export function rollAffixes(rng, slot, count, ilvl, excludeIds) {
  const pool = [];
  for (let i = 0; i < AFFIX_IDS.length; i++) {
    const id = AFFIX_IDS[i];
    if (!AFFIXES[id].slots.includes(slot)) continue;
    if (excludeIds && excludeIds.includes(id)) continue;
    pool.push(id);
  }
  const out = [];
  for (let n = 0; n < count && pool.length > 0; n++) {
    const idx = rng.int(0, pool.length - 1);
    const id = pool[idx];
    pool.splice(idx, 1);
    out.push({ id, value: rollAffixValue(rng, id, ilvl) });
  }
  return out;
}

export function newItemId(rng) {
  let s = 'i';
  for (let i = 0; i < 8; i++) s += rng.int(0, 35).toString(36);
  return s;
}

// 전설 고유 효과 번호를 슬롯에서 고른다. 무기는 L1~L3 중 고르게
function pickUnique(rng, slot) {
  const list = [];
  for (let i = 0; i < LEGENDARY_IDS.length; i++) {
    if (LEGENDARIES[LEGENDARY_IDS[i]].slot === slot) list.push(LEGENDARY_IDS[i]);
  }
  return rng.pick(list);
}

// 무기 계열의 id 꼬리('~b' 같은 것). 총포는 빈 글이다(WEAPON_CLASS_DESIGN 1.3)
export function classTail(cls) {
  const c = WEAPON_CLASSES[cls];
  return c && c.mark ? '~' + c.mark : '';
}

// 무기의 계열. weaponClass 칸이 올바르면 그대로, 아니면 id 꼬리로, 그것도 없으면 총포다. 무기가 아니면 null(1.7의 1번)
export function weaponClassOf(item) {
  if (!item || item.slot !== 'weapon') return null;
  if (typeof item.weaponClass === 'string' && WEAPON_CLASSES[item.weaponClass]) return item.weaponClass;
  const id = typeof item.id === 'string' ? item.id : '';
  const at = id.lastIndexOf('~');
  if (at >= 0) {
    const mark = id.slice(at + 1);
    for (const c of Object.keys(WEAPON_CLASSES)) if (WEAPON_CLASSES[c].mark !== '' && WEAPON_CLASSES[c].mark === mark) return c;
  }
  return 'gun';
}

// opts = { slot, weaponType, rarity, ilvl, uniqueId, setId, weaponClass, charId }. weaponClass가 없으면 총포다. charId(출격한 인양사)가 없으면 하람이다.
// 계열은 난수를 쓰지 않는다. 같은 시드면 계열을 바꿔도 틀, 희귀도, 옵션이 같고 id 꼬리와 계열 칸만 다르다.
export function createItem(rng, opts) {
  const rarity = opts.rarity;
  let slot = opts.slot;
  let setId = opts.setId || null;
  let uniqueId = opts.uniqueId || null;
  let weaponType = opts.weaponType || null;

  if (rarity === RARITY.SET) {
    if (!SET_SLOTS.includes(slot)) slot = rng.pick(SET_SLOTS);
    if (!setId) setId = rng.pick(setTableOf(opts.charId));
  } else {
    setId = null;
  }
  if (rarity === RARITY.LEGENDARY) {
    if (!uniqueId) uniqueId = pickUnique(rng, slot);
    else slot = LEGENDARIES[uniqueId].slot;
    weaponType = LEGENDARIES[uniqueId].weaponType;
  } else {
    uniqueId = null;
  }
  if (slot === 'weapon') {
    if (!weaponType) weaponType = rng.pick(WEAPON_TYPES);
  } else {
    weaponType = null;
  }

  const ilvl = opts.ilvl;
  const weaponClass = slot === 'weapon' ? (opts.weaponClass && WEAPON_CLASSES[opts.weaponClass] ? opts.weaponClass : 'gun') : null;
  return {
    id: newItemId(rng) + classTail(weaponClass),
    slot,
    weaponType,
    weaponClass,
    rarity,
    ilvl,
    affixes: rollAffixes(rng, slot, RARITIES[rarity].affixCount, ilvl, null),
    uniqueId,
    setId,
    enh: 0,
    rerollIndex: null,
    rerollCount: 0,
    locked: false,
    copy: false,
  };
}

// 슬롯을 먼저 정하고 희귀도가 세트면 세트 슬롯에서 다시 고른다(기획 9.4)
function rollDropSlot(rng, rarity, category) {
  let slot = rollSlot(rng, category);
  if (rarity === RARITY.SET && !SET_SLOTS.includes(slot)) {
    const list = slotsOfCategory(category);
    const allowed = [];
    for (let i = 0; i < list.length; i++) if (SET_SLOTS.includes(list[i])) allowed.push(list[i]);
    slot = rng.pick(allowed.length > 0 ? allowed : SET_SLOTS);
  }
  return slot;
}

// opts = { category: null|'weapon'|'armor'|'trinket', forceRarity: null|rarity, ilvl: null|수, weaponClass: null|계열 id, charId: 출격한 인양사(없으면 하람) }
export function rollDrop(rng, source, tier, findPct, qBonus, opts) {
  const src = DROP_SOURCES[source];
  const category = opts ? opts.category : null;
  const forceRarity = opts ? opts.forceRarity : null;
  const forceIlvl = opts ? opts.ilvl : null;
  const weaponClass = opts ? opts.weaponClass : null;
  const charId = opts ? opts.charId : undefined;
  const Q = tierQOf(tier) + src.q + findPct / 100 + qBonus;
  let rarity = forceRarity;
  if (rarity === null || rarity === undefined) {
    rarityWeights(Q, src.minRarity, weightBuf);
    // 전설과 세트는 장비가 드물어진 만큼 가중치를 올린다(완주 보상 상자는 그대로)
    if (source !== 'clear') {
      weightBuf[RARITY.LEGENDARY] *= GEAR_TOP_MULT;
      weightBuf[RARITY.SET] *= GEAR_TOP_MULT;
    }
    // 지정 분류에 세트 슬롯이 없으면(무기) 세트는 나오지 않는다
    if (!categoryHasSetSlot(category)) weightBuf[RARITY.SET] = 0;
    rarity = rng.weighted(weightBuf);
  }
  const slot = rollDropSlot(rng, rarity, category);
  const high = source === 'boss' || source === 'clear';
  const ilvl = forceIlvl !== null && forceIlvl !== undefined ? forceIlvl : rollIlvl(rng, tier, high);
  return createItem(rng, { slot, weaponType: null, rarity, ilvl, uniqueId: null, setId: null, weaponClass, charId });
}

// 강화 아이템 굴림(1.4). kind는 BOOST_TIERS의 키('plain' 또는 'high'), category는 null 또는 'atk', 'def', 'util'.
// 등급을 먼저 정하고 그 등급 안에서 고르게 뽑는다. 고른 범주에 없는 등급은 뺀 비율로 다시 계산한다. 탐사 신호기는 나오지 않는다.
// 호출하는 쪽이 전용 난수(run.relicRng)를 넘긴다. 아이템 id를 돌려준다.
const BOOST_TIER_KEYS = ['common', 'rare', 'legend'];
const BOOST_CAT_KEYS = [null, 'atk', 'def', 'util'];
const BOOST_LISTS = BOOST_TIER_KEYS.map((tk) => BOOST_CAT_KEYS.map((ck) => BOOST_IDS.filter((id) => BOOSTS[id].tier === tk && (ck === null || BOOSTS[id].cat === ck))));

export function rollBoost(rng, kind, category) {
  const w = BOOST_TIERS[kind];
  const ci = category === null || category === undefined ? 0 : BOOST_CAT_KEYS.indexOf(category);
  let total = 0;
  for (let k = 0; k < 3; k++) if (BOOST_LISTS[k][ci].length > 0) total += w[BOOST_TIER_KEYS[k]];
  let r = rng.next() * total;
  let chosen = 0;
  for (let k = 0; k < 3; k++) {
    const wk = BOOST_LISTS[k][ci].length > 0 ? w[BOOST_TIER_KEYS[k]] : 0;
    if (wk <= 0) continue;
    chosen = k;
    if (r < wk) break;
    r -= wk;
  }
  return rng.pick(BOOST_LISTS[chosen][ci]);
}

// 보정 장치. pity는 전설이나 세트가 나오지 않은 연속 횟수. weaponClass는 출격한 인양사의 계열이다(무기가 나오면 이 계열). charId는 출격한 인양사(세트 표)
export function rollClearReward(rng, tier, findPct, pity, weaponClass, charId) {
  if (pity >= PITY_THRESHOLD) {
    return { item: rollLegendaryOrSet(rng, rollIlvl(rng, tier, true), weaponClass, charId), pity: 0 };
  }
  const item = rollDrop(rng, 'clear', tier, findPct, 0, weaponClass || charId ? { category: null, forceRarity: null, ilvl: null, weaponClass: weaponClass || null, charId } : null);
  const top = item.rarity === RARITY.LEGENDARY || item.rarity === RARITY.SET;
  return { item, pity: top ? 0 : pity + 1 };
}

export function rollLegendaryOrSet(rng, ilvl, weaponClass, charId) {
  const rarity = rng.chance(0.5) ? RARITY.LEGENDARY : RARITY.SET;
  const slot = rollDropSlot(rng, rarity, null);
  return createItem(rng, { slot, weaponType: null, rarity, ilvl, uniqueId: null, setId: null, weaponClass, charId });
}

export function baseStatKind(slot) {
  return SLOT_INFO[slot].base;
}

export function baseStatValue(item) {
  const s = SLOT_INFO[item.slot];
  return (s.a + s.b * item.ilvl) * RARITIES[item.rarity].baseMult * (1 + ENHANCE_STEP * item.enh);
}

// +n에서 +n+1로 올리는 고철(기획 5.3)
function enhanceScrapAt(n, T) {
  return 4 * (n + 1) * T;
}

export function spentEnhanceScrap(item) {
  const T = tierCoef(item.ilvl);
  let sum = 0;
  for (let n = 0; n < item.enh; n++) sum += enhanceScrapAt(n, T);
  return sum;
}

// 저장 이전으로 받은 복사본(copy)은 재료가 나오지 않는다. 받은 뒤 들인 강화 고철만 돌려준다.
export function salvageYield(item) {
  const T = tierCoef(item.ilvl);
  const s = SALVAGE[item.rarity];
  if (item.copy === true) return { scrap: Math.floor(spentEnhanceScrap(item) * ENHANCE_REFUND), dust: 0, shard: 0, glow: 0 };
  return {
    scrap: s.scrap * T + Math.floor(spentEnhanceScrap(item) * ENHANCE_REFUND),
    dust: s.dust,
    shard: s.shard,
    glow: s.glow,
  };
}

export function enhanceCost(item) {
  const n = item.enh;
  if (n >= RARITIES[item.rarity].maxEnh) return null;
  const T = tierCoef(item.ilvl);
  const target = n + 1;
  return {
    gold: ENHANCE_GOLD_K * item.ilvl * (n + 1),
    scrap: enhanceScrapAt(n, T),
    dust: target >= 5 ? 2 * (n - 3) : 0,
    shard: target >= 8 ? target - 7 : 0,
    glow: target >= 9 ? target - 8 : 0,
  };
}

export function rerollCost(item) {
  const k = item.rerollCount;
  return {
    gold: Math.floor(REROLL_GOLD_K * item.ilvl * mpow(REROLL_GOLD_GROWTH, k) + 1e-9),
    dust: 2 + k,
    glow: RARITY_RANK[item.rarity] >= 4 ? 1 : 0,
  };
}

// 고른 칸을 뺀 다른 칸의 옵션을 제외하고 새 후보 2개를 굴린다
export function rerollCandidates(rng, item, index) {
  const exclude = [];
  for (let i = 0; i < item.affixes.length; i++) {
    if (i !== index) exclude.push(item.affixes[i].id);
  }
  return rollAffixes(rng, item.slot, 2, item.ilvl, exclude);
}

// 무기 이름은 계열과 틀로 정한다(WEAPON_CLASS_DESIGN 1.1). 계열이 없으면 총포 이름이다.
export function weaponTypeName(type, cls) {
  const c = WEAPON_CLASSES[cls] || WEAPON_CLASSES.gun;
  return c.names[type] || WEAPONS[type].name;
}

export function itemName(item) {
  if (item.uniqueId) return LEGENDARIES[item.uniqueId].name;
  if (item.setId) return SETS[item.setId].pieces[item.slot];
  if (item.slot === 'weapon') return weaponTypeName(item.weaponType, weaponClassOf(item));
  return SLOT_INFO[item.slot].name;
}
