// 저장 모듈. localStorage는 이 파일만 만진다(설계 3.2, 4.7, 기획 11.6).
import { TIER_MAX } from './constants.js';
import { SLOTS, WEAPON_TYPES, AFFIX_IDS, AFFIXES, RARITIES, RARITY, LEGENDARIES, SETS, SET_SLOTS, WEAPON_CLASS_IDS } from './data.js';
import { affixValueRange, weaponClassOf } from './items.js';
import { CHARACTERS, DEFAULT_CHARACTER } from './kits.js';
import { applyUnlocks } from './unlocks.js';
import { ensureClassWeapons, syncWeaponSlot } from './wclass.js';

export const SAVE_KEY = 'nakhajeom.save.v1';

const AUTO_SALVAGE = ['off', 'common', 'uncommon'];
const FX_LEVEL_IDS = ['high', 'mid', 'low'];   // 화려함 단계(glow.js FX_LEVELS와 같은 순서)
const SET_IDS = Object.keys(SETS);
const UNIQUE_IDS = Object.keys(LEGENDARIES);
const MODES = ['normal', 'infinite'];
const MATERIAL_KEYS = ['scrap', 'dust', 'shard', 'glow'];

// localStorage를 try/catch로 감싼다. 쓸 수 없으면 메모리 Map으로 대신한다.
export function createStorage() {
  let ls = null;
  try {
    if (typeof localStorage !== 'undefined' && localStorage) {
      const probe = SAVE_KEY + '.probe';
      localStorage.setItem(probe, '1');
      localStorage.removeItem(probe);
      ls = localStorage;
    }
  } catch (e) {
    ls = null;
  }
  const mem = new Map();
  return {
    getItem(k) {
      if (ls) {
        try { return ls.getItem(k); } catch (e) { /* 메모리로 대신 */ }
      }
      return mem.has(k) ? mem.get(k) : null;
    },
    setItem(k, v) {
      if (ls) {
        try { ls.setItem(k, v); return true; } catch (e) { /* 메모리로 대신 */ }
      }
      mem.set(k, String(v));
      return false;
    },
    removeItem(k) {
      mem.delete(k);
      if (ls) {
        try { ls.removeItem(k); } catch (e) { /* 무시 */ }
      }
    },
  };
}

function makeItem(id, slot, weaponType) {
  return {
    id, slot, weaponType, weaponClass: slot === 'weapon' ? 'gun' : null, rarity: 0, ilvl: 1, affixes: [],
    uniqueId: null, setId: null, enh: 0, rerollIndex: null, rerollCount: 0, locked: false, copy: false,
  };
}

// 계열마다 장착한 무기 id(WEAPON_CLASS_DESIGN 1.3). equipped.weapon은 늘 고른 인양사 계열의 칸과 같다
function createWeaponByClass() {
  const o = {};
  for (let i = 0; i < WEAPON_CLASS_IDS.length; i++) o[WEAPON_CLASS_IDS[i]] = null;
  o.gun = 'start-weapon';
  return o;
}

// 인양사 해금 진행(설계 CHARACTER_DESIGN 3.4). tally는 사건이 날 때마다 올라가는 누적 값이다.
function createDefaultChars() {
  return {
    selected: DEFAULT_CHARACTER,
    unlocked: [DEFAULT_CHARACTER],
    seen: [DEFAULT_CHARACTER],
    tally: { bossKills: 0, lookouts: 0, seals: 0 },
  };
}

export function createDefaultSave() {
  return {
    version: 1,
    gold: 0,
    materials: { scrap: 0, dust: 0, shard: 0, glow: 0 },
    unlockedTier: 1,
    selectedTier: 1,
    clearedTier: 0,
    selectedMode: 'normal',
    equipped: { weapon: 'start-weapon', head: 'start-head', body: 'start-body', legs: null, core: null, module: null },
    weaponByClass: createWeaponByClass(),
    stash: [
      makeItem('start-weapon', 'weapon', 'rifle'),
      makeItem('start-head', 'head', null),
      makeItem('start-body', 'body', null),
    ],
    overflow: [],
    pity: 0,
    settings: { autoSalvage: 'off', lookSensitivity: 1.0, sfxVolume: 0.8, portraitPlay: false, autoLook: true, orientation: 'auto', fxLevel: 'mid', fxChosen: false, nick: '' },
    stats: { runs: 0, clears: 0, deaths: 0, bestTier: 1, infiniteRuns: 0, coopRuns: 0 },
    infinite: {},
    pendingRun: null,
    pendingReroll: null,
    tutorial: { controls: false, chest: false, beacon: false },
    hints: { autoSalvage: false, infiniteUnlocked: false },
    chars: createDefaultChars(),
  };
}

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function num(v, def, min, max, int) {
  let n = typeof v === 'number' && Number.isFinite(v) ? v : def;
  if (int) n = Math.floor(n);
  if (n < min) n = min;
  if (n > max) n = max;
  return n;
}

function bool(v, def) {
  return typeof v === 'boolean' ? v : def;
}

// 잘못된 장비면 null
function validateItem(raw) {
  if (!isObj(raw)) return null;
  if (typeof raw.id !== 'string' || raw.id === '') return null;
  if (typeof raw.slot !== 'string' || SLOTS.indexOf(raw.slot) < 0) return null;
  if (typeof raw.rarity !== 'number' || !Number.isFinite(raw.rarity)) return null;
  const rarity = num(raw.rarity, 0, 0, RARITIES.length - 1, true);
  let weaponType = null;
  if (raw.slot === 'weapon') {
    weaponType = WEAPON_TYPES.indexOf(raw.weaponType) >= 0 ? raw.weaponType : 'rifle';
  }
  let uniqueId = null;
  let setId = null;
  if (rarity === RARITY.LEGENDARY) {
    if (UNIQUE_IDS.indexOf(raw.uniqueId) < 0) return null;
    if (LEGENDARIES[raw.uniqueId].slot !== raw.slot) return null;
    uniqueId = raw.uniqueId;
    weaponType = LEGENDARIES[uniqueId].weaponType;
  } else if (rarity === RARITY.SET) {
    if (SET_IDS.indexOf(raw.setId) < 0) return null;
    if (SET_SLOTS.indexOf(raw.slot) < 0) return null;
    setId = raw.setId;
  }
  const affixes = [];
  if (Array.isArray(raw.affixes)) {
    for (let i = 0; i < raw.affixes.length; i++) {
      const a = raw.affixes[i];
      if (isObj(a) && AFFIX_IDS.indexOf(a.id) >= 0 && typeof a.value === 'number' && Number.isFinite(a.value)) {
        affixes.push({ id: a.id, value: a.value });
      }
    }
  }
  const rerollIndex = typeof raw.rerollIndex === 'number' && Number.isFinite(raw.rerollIndex)
    ? num(raw.rerollIndex, 0, 0, 3, true) : null;
  return {
    id: raw.id,
    slot: raw.slot,
    weaponType,
    weaponClass: weaponClassOf(raw),   // 칸이 없으면 id 꼬리로 되살린다(옛 판 클라이언트가 지운 경우)
    rarity,
    ilvl: num(raw.ilvl, 1, 1, 30, true),
    affixes,
    uniqueId,
    setId,
    enh: num(raw.enh, 0, 0, RARITIES[rarity].maxEnh, true),
    rerollIndex,
    rerollCount: num(raw.rerollCount, 0, 0, 1e9, true),
    locked: bool(raw.locked, false),
    copy: raw.copy === true,   // 저장 이전으로 받은 복사본(분해해도 재료가 나오지 않는다)
  };
}

function validateItems(list, seen) {
  const out = [];
  if (!Array.isArray(list)) return out;
  for (let i = 0; i < list.length; i++) {
    const it = validateItem(list[i]);
    if (it && !seen.has(it.id)) {
      seen.add(it.id);
      out.push(it);
    }
  }
  return out;
}

// 다시 뽑기 후보 하나. 슬롯과 값 범위가 맞지 않으면 null.
// 값 범위는 items.js의 affixValueRange로 구하고, 부동소수점 오차 1e-6만 허용한다.
function validatePendingAffix(raw, item, index) {
  if (!isObj(raw) || AFFIX_IDS.indexOf(raw.id) < 0) return null;
  if (typeof raw.value !== 'number' || !Number.isFinite(raw.value)) return null;
  const a = AFFIXES[raw.id];
  if (a.slots.indexOf(item.slot) < 0) return null;
  for (let i = 0; i < item.affixes.length; i++) {
    if (i !== index && item.affixes[i].id === raw.id) return null;
  }
  const range = affixValueRange(raw.id, item.ilvl);
  if (raw.value < range.min - 1e-6 || raw.value > range.max + 1e-6) return null;
  return { id: raw.id, value: raw.value };
}

// 어긋나면 null. 장비가 stash나 overflow에 있고, index가 그 장비의 rerollIndex와 같고, 후보 1~2개가 모두 올바를 때만 남긴다.
function validatePendingReroll(raw, stash, overflow) {
  if (!isObj(raw) || typeof raw.id !== 'string') return null;
  let item = null;
  const lists = [stash, overflow];
  for (let l = 0; l < lists.length && !item; l++) {
    for (let i = 0; i < lists[l].length; i++) {
      if (lists[l][i].id === raw.id) { item = lists[l][i]; break; }
    }
  }
  if (!item) return null;
  if (!Number.isInteger(raw.index) || raw.index !== item.rerollIndex) return null;
  if (raw.index >= item.affixes.length) return null;
  if (!Array.isArray(raw.options) || raw.options.length < 1 || raw.options.length > 2) return null;
  const options = [];
  for (let i = 0; i < raw.options.length; i++) {
    const o = validatePendingAffix(raw.options[i], item, raw.index);
    if (!o) return null;
    options.push(o);
  }
  return { id: item.id, index: raw.index, options };
}

function validateInfRecord(raw) {
  const r = isObj(raw) ? raw : {};
  const claimed = [];
  if (Array.isArray(r.claimed)) {
    for (let i = 0; i < r.claimed.length; i++) {
      const d = r.claimed[i];
      if (typeof d === 'number' && Number.isFinite(d) && d >= 1) {
        const f = Math.floor(d);
        if (claimed.indexOf(f) < 0) claimed.push(f);
      }
    }
  }
  return {
    bestDepth: num(r.bestDepth, 0, 0, 1e9, true),
    bestTimeSec: num(r.bestTimeSec, 0, 0, 1e9, true),
    bestKills: num(r.bestKills, 0, 0, 1e9, true),
    claimed,
  };
}

// CHARACTERS에 있는 id만, 겹침 없이, 하람을 맨 앞에 넣어 돌려준다.
function validateCharList(raw) {
  const out = [DEFAULT_CHARACTER];
  if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length; i++) {
      const id = raw[i];
      if (typeof id === 'string' && CHARACTERS[id] && out.indexOf(id) < 0) out.push(id);
    }
  }
  return out;
}

function validateChars(raw) {
  const c = isObj(raw) ? raw : {};
  const unlocked = validateCharList(c.unlocked);
  const seen = validateCharList(c.seen);
  const t = isObj(c.tally) ? c.tally : {};
  return {
    selected: typeof c.selected === 'string' && unlocked.indexOf(c.selected) >= 0 && CHARACTERS[c.selected].ready ? c.selected : DEFAULT_CHARACTER,
    unlocked,
    seen,
    tally: {
      bossKills: num(t.bossKills, 0, 0, 1e9, true),
      lookouts: num(t.lookouts, 0, 0, 1e9, true),
      seals: num(t.seals, 0, 0, 1e9, true),
    },
  };
}

export function validateSave(obj) {
  const def = createDefaultSave();
  if (!isObj(obj)) return def;
  const s = {};
  s.version = 1;
  s.gold = num(obj.gold, 0, 0, Number.MAX_SAFE_INTEGER, true);
  const m = isObj(obj.materials) ? obj.materials : {};
  s.materials = {};
  for (let i = 0; i < MATERIAL_KEYS.length; i++) {
    const k = MATERIAL_KEYS[i];
    s.materials[k] = num(m[k], 0, 0, Number.MAX_SAFE_INTEGER, true);
  }
  s.unlockedTier = num(obj.unlockedTier, 1, 1, TIER_MAX, true);
  s.selectedTier = num(obj.selectedTier, 1, 1, s.unlockedTier, true);
  s.clearedTier = num(obj.clearedTier, s.unlockedTier - 1, 0, s.unlockedTier, true);
  s.selectedMode = MODES.indexOf(obj.selectedMode) >= 0 ? obj.selectedMode : 'normal';

  const seen = new Set();
  s.stash = validateItems(obj.stash, seen);
  s.overflow = validateItems(obj.overflow, seen);

  const eq = isObj(obj.equipped) ? obj.equipped : {};
  s.equipped = {};
  for (let i = 0; i < SLOTS.length; i++) {
    const slot = SLOTS[i];
    const id = eq[slot];
    let found = null;
    if (typeof id === 'string') {
      for (let j = 0; j < s.stash.length; j++) {
        if (s.stash[j].id === id) { found = s.stash[j]; break; }
      }
    }
    s.equipped[slot] = found && found.slot === slot ? found.id : null;
  }
  // 계열 칸. 보관함에 있고 계열이 맞는 무기만 남긴다. 장착 중인 무기는 그 계열 칸을 이긴다. 나머지는 끝의 이전에서 채운다
  const hadClassSlots = isObj(obj.weaponByClass);
  const wbc = hadClassSlots ? obj.weaponByClass : {};
  s.weaponByClass = {};
  for (let i = 0; i < WEAPON_CLASS_IDS.length; i++) {
    const c = WEAPON_CLASS_IDS[i];
    let ok = null;
    for (let j = 0; j < s.stash.length && typeof wbc[c] === 'string'; j++) {
      if (s.stash[j].id === wbc[c]) { if (s.stash[j].slot === 'weapon' && s.stash[j].weaponClass === c) ok = wbc[c]; break; }
    }
    s.weaponByClass[c] = ok;
  }
  if (s.equipped.weapon !== null) {
    for (let j = 0; j < s.stash.length; j++) {
      if (s.stash[j].id === s.equipped.weapon) { s.weaponByClass[s.stash[j].weaponClass] = s.equipped.weapon; break; }
    }
  }

  s.pity = num(obj.pity, 0, 0, 1e9, true);
  const st = isObj(obj.settings) ? obj.settings : {};
  s.settings = {
    autoSalvage: AUTO_SALVAGE.indexOf(st.autoSalvage) >= 0 ? st.autoSalvage : 'off',
    lookSensitivity: num(st.lookSensitivity, 1.0, 0.2, 3, false),
    sfxVolume: num(st.sfxVolume, 0.8, 0, 1, false),
    portraitPlay: bool(st.portraitPlay, false),
    autoLook: bool(st.autoLook, true),
    orientation: st.orientation === 'off' ? 'off' : 'auto',   // 화면 방향: auto는 가로 고정 시도와 강제 가로 표시, off는 건드리지 않는다
    fxLevel: FX_LEVEL_IDS.indexOf(st.fxLevel) >= 0 ? st.fxLevel : 'mid',   // 화려함(빛 번짐과 픽셀 비율). 그림에만 쓴다
    fxChosen: bool(st.fxChosen, false),   // 사용자가 화려함을 직접 골랐는가. 아니면 느릴 때 자동으로 낮춘다
    nick: typeof st.nick === 'string' ? Array.from(st.nick).slice(0, 8).join('') : '',   // 협동 닉네임(멀티플레이 설계 2.1)
  };
  const ss = isObj(obj.stats) ? obj.stats : {};
  s.stats = {
    runs: num(ss.runs, 0, 0, 1e9, true),
    clears: num(ss.clears, 0, 0, 1e9, true),
    deaths: num(ss.deaths, 0, 0, 1e9, true),
    bestTier: num(ss.bestTier, 1, 1, TIER_MAX, true),
    infiniteRuns: num(ss.infiniteRuns, 0, 0, 1e9, true),
    coopRuns: num(ss.coopRuns, 0, 0, 1e9, true),   // 협동 원정 횟수(멀티플레이 설계 3.9)
  };
  s.infinite = {};
  if (isObj(obj.infinite)) {
    for (let t = 1; t <= TIER_MAX; t++) {
      const key = String(t);
      if (isObj(obj.infinite[key])) s.infinite[key] = validateInfRecord(obj.infinite[key]);
    }
  }
  s.pendingRun = null;
  const p = obj.pendingRun;
  if (isObj(p)) {
    s.pendingRun = {
      mode: MODES.indexOf(p.mode) >= 0 ? p.mode : 'normal',
      tier: num(p.tier, 1, 1, TIER_MAX, true),
      depth: num(p.depth, 0, 0, 1e9, true),
      timeSec: num(p.timeSec, 0, 0, 1e9, false),
      securedItems: validateItems(p.securedItems, new Set()),
      gold: num(p.gold, 0, 0, Number.MAX_SAFE_INTEGER, true),
      final: p.final === true,
    };
  }
  s.pendingReroll = validatePendingReroll(obj.pendingReroll, s.stash, s.overflow);
  const tu = isObj(obj.tutorial) ? obj.tutorial : {};
  s.tutorial = {
    controls: bool(tu.controls, false),
    chest: bool(tu.chest, false),
    beacon: bool(tu.beacon, false),
  };
  const hi = isObj(obj.hints) ? obj.hints : {};
  s.hints = {
    autoSalvage: bool(hi.autoSalvage, false),
    infiniteUnlocked: bool(hi.infiniteUnlocked, false),
  };
  s.chars = validateChars(obj.chars);
  // 옛 저장(chars 없음) 소급: 일반 원정 한 번 완주는 보스 3마리를 쓰러뜨린 것이다. 완주 횟수 x 3을 보스 처치 수로 친다.
  if (!isObj(obj.chars) && s.stats.clears > 0) s.chars.tally.bossKills = s.stats.clears * 3;
  applyUnlocks(s);   // 조건을 채운 인양사를 연다(옛 저장의 완주 기록과 심층 낙하 기록도 여기서 읽힌다)
  // 무기 계열 이전(WEAPON_CLASS_DESIGN 1.7). 계열 칸이 없던 옛 저장은 장착 중이던 무기의 복사본을, 아니면 기본 무기를
  // 무기가 없는 계열에 준다. 그 뒤 계열 칸과 equipped.weapon을 맞춘다. 여러 번 검증해도 결과가 같다.
  ensureClassWeapons(s, !hadClassSlots);
  syncWeaponSlot(s);
  return s;
}

export function loadSave(storage) {
  let raw = null;
  try {
    raw = storage.getItem(SAVE_KEY);
  } catch (e) {
    raw = null;
  }
  if (raw === null || raw === undefined) return { save: createDefaultSave(), status: 'new' };
  try {
    const parsed = JSON.parse(raw);
    if (!isObj(parsed)) return { save: createDefaultSave(), status: 'corrupt' };
    return { save: validateSave(parsed), status: 'ok' };
  } catch (e) {
    return { save: createDefaultSave(), status: 'corrupt' };
  }
}

export function writeSave(storage, save) {
  try {
    return storage.setItem(SAVE_KEY, JSON.stringify(save)) === true;
  } catch (e) {
    return false;
  }
}

export function resetSave(storage) {
  const save = createDefaultSave();
  writeSave(storage, save);
  return save;
}

export function getInfRecord(save, tier) {
  if (!isObj(save.infinite)) save.infinite = {};
  const key = String(tier);
  let r = save.infinite[key];
  if (!r) {
    r = { bestDepth: 0, bestTimeSec: 0, bestKills: 0, claimed: [] };
    save.infinite[key] = r;
  }
  return r;
}
