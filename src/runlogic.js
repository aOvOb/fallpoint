// 위협도, 적 수와 정예 식, 원정 시작, 가방, 경험치, 정산. 순수 모듈. 설계 4.10, 기획 2.3, 6, 9.5, 13.3, 13.5.
// modes.js를 import하지 않는다. 원정 방식은 run.mode(RunMode 객체)로만 접근한다.
import {
  THREAT_PER_MIN, THREAT_PER_STAGE, THREAT_DMG_FACTOR, TIER_HP_BASE, TIER_DMG_BASE, TIER_Q_STEP, TIER_MAX,
  ENEMY_CAP, ENEMY_BASE_COUNT, ENEMY_PER_THREAT, ENEMY_PER_TIER, BEACON_SPAWN_MULT,
  ELITE_PER_TIER, ELITE_PER_THREAT, BAG_SIZE, STASH_SIZE, LEVEL_CAP, LEVEL_UP_HEAL,
  STAGE_CLEAR_GOLD, RUN_CLEAR_GOLD, FX,
} from './constants.js';
import { SLOTS, THREAT_LABELS, RARITY_RANK, RARITY, STACK_STEPS, SIDEARMS, SIDEARM_TUNE, BOOSTS, BOOST_IDS, BOOST_CONVERT } from './data.js';
import { createRunState, pushFx, usePlayer } from './state.js';
import { computeStats, xpToNext, skillCooldown } from './stats.js';
import { salvageYield, rollClearReward } from './items.js';
import { CHARACTERS, DEFAULT_CHARACTER, CARD_CATEGORIES, LEVEL_CARDS } from './kits.js';
import { SKILL_DEFS } from './skilldefs.js';
import { applyUnlocks } from './unlocks.js';
import { charClassOf, settleClassWeapons } from './wclass.js';
import { mpow } from './mathx.js';

// 기획 6.1, 13.3. 상한 없음
export function threatValue(threatTimeSec, depth) {
  return 1 + THREAT_PER_MIN * (threatTimeSec / 60) + THREAT_PER_STAGE * (depth - 1);
}

export function threatLabel(C) {
  let name = THREAT_LABELS[0].name;
  for (let i = 0; i < THREAT_LABELS.length; i++) {
    if (C >= THREAT_LABELS[i].min) name = THREAT_LABELS[i].name;
  }
  return name;
}

// 동시에 살아 있을 적 목표 수. 반올림하지 않는다(비교에만 쓴다)
export function targetEnemyCount(C, tier, charging) {
  let n = Math.min(ENEMY_CAP, ENEMY_BASE_COUNT + ENEMY_PER_THREAT * C + ENEMY_PER_TIER * tier);
  if (charging) n = Math.min(ENEMY_CAP, n * BEACON_SPAWN_MULT);
  return n;
}

// cap은 run.eliteCap
export function eliteChance(C, tier, cap) {
  const p = ELITE_PER_TIER * tier + ELITE_PER_THREAT * (C - 1);
  return Math.max(0, Math.min(cap, p));
}

export function tierHpMult(T) {
  return mpow(TIER_HP_BASE, T - 1);
}

export function tierDmgMult(T) {
  return mpow(TIER_DMG_BASE, T - 1);
}

export function tierQ(T) {
  return TIER_Q_STEP * (T - 1);
}

export function enemyHpScale(tier, C) {
  return tierHpMult(tier) * C;
}

export function enemyDmgScale(tier, C) {
  return tierDmgMult(tier) * (1 + THREAT_DMG_FACTOR * (C - 1));
}

// 스킬 id별 표의 키 순서와 충전식 스킬 목록. 모듈 로드 때 한 번 만든다.
const SKILL_KEYS = Object.keys(SKILL_DEFS);
const CHARGE_IDS = SKILL_KEYS.filter((id) => id === 'shatter' || SKILL_DEFS[id].charges > 0);

// 이 플레이어가 지금 가진 스킬(칸 3개, 이동기, 공중)인가. 칸 3개는 p.skills(변형 스킬 포함)를 본다
function ownsSkill(p, ch, id) {
  return p.skills[0] === id || p.skills[1] === id || p.skills[2] === id || ch.dash === id || ch.air === id;
}

// 지금 쓰는 스킬 칸 3개를 p.skills에 쓴다(SET_SKILL_DESIGN 3장). 장비와 인양사로만 정해지므로 모든 기기에서 같다.
// 전용 세트 4부위가 켜졌으면 대상 스킬 칸이 변형 스킬이다. 칸이 바뀌었으면(처음 채울 때는 빼고) 참을 돌려준다.
function fillSkills(p, ch, s) {
  let changed = false;
  for (let i = 0; i < 3; i++) {
    const sw = s.setSwap[ch.skills[i]];
    const id = sw ? sw : ch.skills[i];
    if (p.skills[i] !== '' && p.skills[i] !== id) changed = true;
    p.skills[i] = id;
  }
  return changed;
}

// 원정 도중 변형이 켜지거나 꺼지면 새 스킬은 대기시간 0, 충전 가득으로 시작하고 옛 스킬의 타이머 칸은 0으로 되돌린다(SET_SKILL_DESIGN 2.1).
// 다온 패시브가 센 처치 수(kitT[0])는 남긴다.
function restartSkills(run, p) {
  for (let i = 0; i < 3; i++) {
    const id = p.skills[i];
    p.cd[id] = 0;
    if (p.chargeMax[id] > 0) p.charges[id] = p.chargeMax[id];
  }
  const brood = run.charId === 'daon' ? p.kitT[0] : 0;
  p.kitT.fill(0);
  p.kitN.fill(0);
  p.kitT[0] = brood;
  p.holdT = 0;
}

// 능력치를 다시 계산하고 쿨다운 상한과 충전 상한을 갱신한다. 체력은 비율을 유지한다.
export function refreshPlayerStats(run) {
  const p = run.player;
  const oldMax = p.stats.maxHp;
  const ratio = oldMax > 0 ? p.hp / oldMax : 1;
  const ch = CHARACTERS[run.charId];
  const s = computeStats(run.equipped, p.level, p.stats, p.cards, p, ch);
  const skillsChanged = fillSkills(p, ch, s);
  // 모듈 전설 L12, L13이면 이동기와 공중 기술이 그 인양사의 변형 스킬이다(변형이 없는 인양사는 그대로)
  p.dashSkill = s.uniques.L12 && ch.dashVariant ? ch.dashVariant : ch.dash;
  p.airSkill = s.uniques.L13 && ch.airVariant ? ch.airVariant : ch.air;
  // 한 공중의 공중 점프 횟수: 인양사 표의 airJumps(노을 1)에 허공 발판(L11)이면 1을 더한다(SET_SKILL_DESIGN 1.2)
  p.airJumpMax = (ch.airJumps | 0) + (s.uniques.L11 ? 1 : 0);
  if (p.airJumps > p.airJumpMax) p.airJumps = p.airJumpMax;
  for (let i = 0; i < SKILL_KEYS.length; i++) p.cdMax[SKILL_KEYS[i]] = skillCooldown(s, SKILL_KEYS[i]);
  // 전용 세트 2부위: 칸의 원래 스킬에 붙은 대기시간 감소(세트 표 two.skillCdrPct)를 그 칸에 지금 든 스킬(원래 또는 변형)에 곱한다. A7 등을 계산한 뒤다
  for (let i = 0; i < 3; i++) {
    const cut = s.setCdr[ch.skills[i]];
    if (cut > 0) p.cdMax[p.skills[i]] *= 1 - cut / 100;
  }
  // 충전식 스킬은 이 인양사가 지금 가진 것만 상한을 둔다. L7(이중 약실)은 A칸 스킬의 충전을 1 늘린다.
  for (let i = 0; i < CHARGE_IDS.length; i++) {
    const id = CHARGE_IDS[i];
    if (!ownsSkill(p, ch, id)) continue;
    let mx = id === 'shatter' ? 1 : SKILL_DEFS[id].charges;
    if (s.uniques.L7 && p.skills[0] === id) mx++;
    p.chargeMax[id] = mx;
    if (p.charges[id] > mx) p.charges[id] = mx;
  }
  if (skillsChanged) restartSkills(run, p);
  p.hp = Math.min(s.maxHp, ratio * s.maxHp);
}

// ---- 원정 중 쌓임(무기 스킬 설계 1장). 아래 함수는 할당하지 않는다. ----
const SIDEARM_IDS = Object.keys(SIDEARMS);   // 칸 순서가 sideT 번호다

// 보조 무장 종류의 첫 쌓임이면 타이머를 어긋나게 시작한다(설계 2.1).
function startSidearm(p, id) {
  const idx = SIDEARM_IDS.indexOf(id);
  if (idx >= 0) p.sideT[idx] = SIDEARMS[id].period * SIDEARM_TUNE.startStagger * idx;
}

// 강화 아이템(item.relic이 있는 드롭)의 쌓임을 1 올린다. 등급과 무관하게 늘 1이다. 장비는 받지 않는다(0을 돌려준다).
// 능력치를 다시 계산하고 효과 처리기를 다시 만들 표시를 켠다(sim이 처리한다). 오른 쌓임 값을 돌려준다.
export function gainStack(run, item) {
  const p = run.player;
  if (!item.relic) return 0;
  const id = item.relic;
  if (p.stackN[id] === undefined) return 0;
  const before = p.stackN[id];
  const v = 1;
  p.stackN[id] = before + v;
  if (before === 0) startSidearm(p, id);
  if (id === 'wick') p.wickLeft++;   // 이번 스테이지에서 바로 쓸 수 있다
  refreshPlayerStats(run);
  run.effectsDirty = true;
  // 연출 신호. a 새 쌓임, b 올라간 값, c 고리 수(단계 3, 6을 넘으면 2), ref 쌓임 id
  let rings = 1;
  for (let i = 0; i < STACK_STEPS.length; i++) if (before < STACK_STEPS[i] && before + v >= STACK_STEPS[i]) rings = 2;
  pushFx(run, FX.STACK_GAIN, p.x, p.y, p.z, before + v, v, before === 0 && SIDEARMS[id] !== undefined ? 3 : rings, id);
  return v;
}

// ---- 레벨 업 카드(스킬 설계 1.3, 1.5). 아래 세 함수는 할당하지 않는다. ----
const CARD_IDS = Object.keys(LEVEL_CARDS);
const BALANCED_ORDER = ['attack', 'survival', 'attack', 'survival', 'mobility'];
const LOW_HP_RATIO = 0.4;

function cardOpen(p, id, pool) {
  const c = LEVEL_CARDS[id];
  if (c.cap > 0 && p.cards[id] >= c.cap) return false;
  return pool === null || pool.indexOf(id) >= 0;
}

// 범주마다 상한에 닿지 않은 카드 중 하나를 cardRng로 고른다. 빈 범주는 건너뛰고 앞으로 당긴다. 보여 줄 카드 수를 돌려준다.
export function rollChoice(run) {
  const p = run.player;
  const ch = run.choice;
  const rng = run.cardRng;
  const pool = CHARACTERS[run.charId].cards;
  let n = 0;
  for (let c = 0; c < CARD_CATEGORIES.length; c++) {
    const cat = CARD_CATEGORIES[c];
    let cnt = 0;
    for (let i = 0; i < CARD_IDS.length; i++) {
      if (LEVEL_CARDS[CARD_IDS[i]].cat === cat && cardOpen(p, CARD_IDS[i], pool)) cnt++;
    }
    if (cnt === 0) continue;
    let k = rng.int(0, cnt - 1);
    for (let i = 0; i < CARD_IDS.length; i++) {
      const id = CARD_IDS[i];
      if (LEVEL_CARDS[id].cat !== cat || !cardOpen(p, id, pool)) continue;
      if (k === 0) { ch.ids[n++] = id; break; }
      k--;
    }
  }
  for (let i = n; i < ch.ids.length; i++) ch.ids[i] = null;
  ch.n = n;
  return n;
}

// 보이는 카드 칸 slot의 카드를 받는다. 장수와 남은 선택을 갱신하고 능력치를 다시 계산한다(체력은 비율 유지).
export function applyPick(run, slot) {
  const ch = run.choice;
  if (!(slot >= 0 && slot < ch.n)) return false;
  const id = ch.ids[slot];
  if (id === null) return false;
  const p = run.player;
  p.cards[id]++;
  if (p.pendingPicks > 0) p.pendingPicks--;
  if (!ch.lowHpPick) p.pickCount++;   // 체력이 낮아 끼어든 생존 선택은 균형 순서 칸을 쓰지 않는다
  ch.lowHpPick = false;
  ch.open = false;
  ch.n = 0;
  for (let i = 0; i < ch.ids.length; i++) ch.ids[i] = null;
  refreshPlayerStats(run);
  return true;
}

function slotOfCat(ch, cat) {
  for (let i = 0; i < ch.n; i++) {
    if (LEVEL_CARDS[ch.ids[i]].cat === cat) return i;
  }
  return -1;
}

// 균형 순서(공격, 생존, 공격, 생존, 기동). 체력이 40% 미만이면 생존을 먼저 본다. 비면 다음 순서로 넘어간다.
function balancedSlot(run) {
  const p = run.player;
  const ch = run.choice;
  ch.lowHpPick = false;
  if (p.hp < p.stats.maxHp * LOW_HP_RATIO) {
    const s = slotOfCat(ch, 'survival');
    if (s >= 0) { ch.lowHpPick = true; return s; }
  }
  for (let k = 0; k < BALANCED_ORDER.length; k++) {
    const s = slotOfCat(ch, BALANCED_ORDER[(p.pickCount + k) % BALANCED_ORDER.length]);
    if (s >= 0) return s;
  }
  return 0;
}

// run.pickPolicy로 지금 보이는 카드 중 칸 번호를 정한다. 한쪽 정책은 그 범주만, 비었으면 균형 순서를 따른다.
export function policyPick(run) {
  const policy = run.pickPolicy;
  run.choice.lowHpPick = false;
  if (policy === 'attack' || policy === 'survival' || policy === 'mobility') {
    const s = slotOfCat(run.choice, policy);
    if (s >= 0) return s;
  }
  return balancedSlot(run);
}

// save.equipped의 id를 save.stash에서 찾아 run.equipped에 Item 참조로 복사한다.
// inventory.js와 같은 층이라 import할 수 없어 여기서 직접 찾는다.
function copyEquipped(save, run) {
  for (let i = 0; i < SLOTS.length; i++) {
    const id = save.equipped[SLOTS[i]];
    let found = null;
    if (id) {
      for (let k = 0; k < save.stash.length; k++) {
        if (save.stash[k].id === id) { found = save.stash[k]; break; }
      }
    }
    run.equipped[SLOTS[i]] = found;
  }
}

// mode는 RunMode 객체. save.equipped의 id를 save.stash에서 찾아 Item 참조로 복사한다.
// charId를 안 주면 저장에서 고른 인양사를 쓴다(save.chars.selected). 알 수 없는 id는 하람이다.
export function beginRun(save, mode, tier, seed, input, charId) {
  let cid = charId || (save.chars ? save.chars.selected : DEFAULT_CHARACTER);
  if (!CHARACTERS[cid]) cid = DEFAULT_CHARACTER;
  const run = createRunState({ tier, seed, input, mode, charId: cid });
  copyEquipped(save, run);
  run.autoSalvage = save.settings.autoSalvage;
  initPlayer(run);
  // 원정 시작 때 빈 pendingRun을 쓴다. 이후 주운 장비가 늘 이 칸에 복사되어 창을 닫아도 남는다(설계 1.6).
  writePendingRun(save, run, false, 0);
  return run;
}

// 협동 원정 시작(멀티플레이 설계 2.2, 4.2). loadouts[i]는 자리 i의 { charId, equipped(슬롯별 Item 또는 null), autoSalvage, bot }이다.
// 저장을 읽지 않는다. 모든 클라이언트가 같은 loadouts로 같은 run을 만든다. bot이 참인 자리는 카드를 균형 정책으로 바로 고른다.
// pendingRun은 부른 쪽(main)이 자기 자리 문맥에서 쓴다.
export function beginCoopRun(mode, tier, seed, input, loadouts) {
  const n = loadouts.length;
  const charIds = [];
  for (let i = 0; i < n; i++) charIds.push(CHARACTERS[loadouts[i].charId] ? loadouts[i].charId : DEFAULT_CHARACTER);
  const run = createRunState({ tier, seed, input, mode, charId: charIds[0], playerCount: n, charIds });
  for (let i = 0; i < n; i++) {
    usePlayer(run, i);
    const L = loadouts[i];
    for (let k = 0; k < SLOTS.length; k++) run.equipped[SLOTS[k]] = (L.equipped && L.equipped[SLOTS[k]]) || null;
    run.autoSalvage = L.autoSalvage || 'off';
    run.pickPolicy = L.bot ? 'balanced' : null;
    initPlayer(run);
  }
  usePlayer(run, 0);
  return run;
}

// 문맥 플레이어를 레벨 1, 가득 찬 체력, 가득 찬 충전으로 만들고 장착 무기의 보조 무장 쌓임 1을 준다.
function initPlayer(run) {
  const p = run.player;
  p.level = 1;
  p.xp = 0;
  p.xpNext = xpToNext(1);
  p.hp = 0;
  refreshPlayerStats(run);
  p.hp = p.stats.maxHp;
  for (let i = 0; i < CHARGE_IDS.length; i++) p.charges[CHARGE_IDS[i]] = p.chargeMax[CHARGE_IDS[i]];
  // 장착한 무기는 그 종류의 보조 무장 쌓임 1을 준다(설계 1.1의 3번). 시작부터 추가 공격이 보이게 한다.
  const w = run.equipped.weapon;
  if (w) {
    const wid = w.weaponType || 'rifle';
    if (p.stackN[wid] !== undefined) { p.stackN[wid] = 1; startSidearm(p, wid); run.startSidearm = wid; }
  }
}

function autoSalvageMax(setting) {
  if (setting === 'common') return 0;
  if (setting === 'uncommon') return 1;
  return -1;
}

function addMaterials(run, item) {
  const y = salvageYield(item);
  const loot = run.loot;
  loot.scrap += y.scrap;
  loot.dust += y.dust;
  loot.shard += y.shard;
  loot.glow += y.glow;
}

// 낮은 쪽이면 참. 희귀도가 낮은 것, 같으면 ilvl이 낮은 것
function lowerThan(a, b) {
  const ra = RARITY_RANK[a.rarity];
  const rb = RARITY_RANK[b.rarity];
  if (ra !== rb) return ra < rb;
  return a.ilvl < b.ilvl;
}

// 가방에 장비를 넣는다. 주운 장비는 바로 확보 상태(bagSecured)로 들어가고 saveDirty가 켜진다(설계 1.6).
// bagStage는 늘 비어 있다. 반환 kept는 새 장비가 가방에 남았는지, salvaged는 자동 분해된 장비(없으면 null).
// 가방이 가득이면 잠금 없는 장비 중 가장 낮은 것 하나를 분해한다. 같은 가치면 새 장비를 분해한다.
export function addToBag(run, item) {
  const result = { kept: true, salvaged: null };
  if (item.relic) {   // 강화 아이템은 쌓임만 오르고 가방에 들어가지 않는다
    gainStack(run, item);
    result.kept = false;
    return result;
  }
  if (!item.locked && RARITY_RANK[item.rarity] <= autoSalvageMax(run.autoSalvage)) {
    addMaterials(run, item);
    result.kept = false;
    result.salvaged = item;
    return result;
  }
  const bagStage = run.bagStage;
  const bagSecured = run.bagSecured;
  if (bagStage.length + bagSecured.length >= BAG_SIZE) {
    let worst = item.locked ? null : item;
    let from = null;
    let idx = -1;
    for (let i = 0; i < bagSecured.length; i++) {
      const it = bagSecured[i];
      if (it.locked) continue;
      if (worst === null || lowerThan(it, worst)) { worst = it; from = bagSecured; idx = i; }
    }
    for (let i = 0; i < bagStage.length; i++) {
      const it = bagStage[i];
      if (it.locked) continue;
      if (worst === null || lowerThan(it, worst)) { worst = it; from = bagStage; idx = i; }
    }
    if (worst === null) {
      // 전부 잠겨 있으면 새 장비를 분해한다
      worst = item;
    }
    addMaterials(run, worst);
    result.salvaged = worst;
    if (worst === item) {
      result.kept = false;
      return result;
    }
    from.splice(idx, 1);
  }
  bagSecured.push(item);
  run.saveDirty = true;
  return result;
}

// 경험치를 더하고 오른 레벨 수를 반환한다. 레벨 상한에서는 경험치를 쌓지 않는다.
export function grantXp(run, amount) {
  const p = run.player;
  if (p.level >= LEVEL_CAP || !(amount > 0)) return 0;
  p.xp += amount;
  let gained = 0;
  while (p.level < LEVEL_CAP && p.xp >= p.xpNext) {
    p.xp -= p.xpNext;
    p.level++;
    p.xpNext = xpToNext(p.level);
    gained++;
  }
  if (p.level >= LEVEL_CAP) p.xp = 0;
  if (gained > 0) {
    p.pendingPicks += gained;
    refreshPlayerStats(run);
    // 쓰러진 상태(hp 0 이하)에서는 회복하지 않는다
    if (p.hp > 0) p.hp = Math.min(p.stats.maxHp, p.hp + LEVEL_UP_HEAL * p.stats.maxHp * gained);
    pushFx(run, FX.LEVEL_UP, p.x, p.y, p.z, p.level, gained, 0, null);
  }
  return gained;
}

// 이미 저장에 옮겼지만 정산 요약의 골드에 더해야 하는 값(깊이 완료나 확보 때 0으로 되돌린다)
const bankedGold = new WeakMap();

// 잔해 골드와 자동 분해 재료는 얻는 즉시 저장 객체에 옮긴다(기획 9.5: 사망해도 남는다).
// 옮겼으면 참. 호출한 쪽이 저장 파일에 쓴다. 정산 때 moveLoot는 남은 값만 옮기므로 중복 지급은 없다.
export function flushLoot(save, run) {
  const loot = run.loot;
  if (loot.gold === 0 && loot.scrap === 0 && loot.dust === 0 && loot.shard === 0 && loot.glow === 0) return false;
  bankedGold.set(run, (bankedGold.get(run) || 0) + loot.gold);
  moveLoot(save, run);
  return true;
}

function moveLoot(save, run) {
  const loot = run.loot;
  const m = save.materials;
  const gold = loot.gold;
  save.gold += gold;
  m.scrap += loot.scrap;
  m.dust += loot.dust;
  m.shard += loot.shard;
  m.glow += loot.glow;
  loot.gold = 0; loot.scrap = 0; loot.dust = 0; loot.shard = 0; loot.glow = 0;
  return gold;
}

// 보관함 빈칸까지 stash, 나머지는 overflow. overflow로 간 개수를 반환한다.
function placeItems(save, items) {
  let over = 0;
  for (let i = 0; i < items.length; i++) {
    if (save.stash.length < STASH_SIZE) save.stash.push(items[i]);
    else { save.overflow.push(items[i]); over++; }
  }
  return over;
}

// depth는 완료한 깊이(출격 직후는 0). final은 마지막 깊이를 완료했다는 표시다. 복구 때 완주로 정산한다.
function writePendingRun(save, run, final, depth) {
  save.pendingRun = {
    mode: run.mode.id, tier: run.tier, depth, timeSec: run.runTime,
    securedItems: run.bagSecured.slice(), gold: run.flux, final,
  };
}

// 주운 장비를 pendingRun에 맞춘다. 장비를 주울 때마다 main이 저장 전에 부른다.
export function syncPendingRun(save, run) {
  if (save.pendingRun) save.pendingRun.securedItems = run.bagSecured.slice();
  else writePendingRun(save, run, false, run.depth - 1);
}

function secureBag(run) {
  for (let i = 0; i < run.bagStage.length; i++) run.bagSecured.push(run.bagStage[i]);
  run.bagStage.length = 0;
}

// 이번 원정에서 센 해금 값(run.tally)을 저장에 더하고 조건을 채운 인양사를 연다. 설계 CHARACTER_DESIGN 3.1, 3.4.
// 깊이 완료와 원정 종료(사망, 포기 포함)에서 부른다. 더한 값은 0으로 되돌리므로 두 번 불러도 같은 값을 두 번 더하지 않는다.
// 이 원정에서 새로 열린 인양사는 run 단위로 모아 두었다가 원정 종료 요약(summary.newChars)에 넣는다. 새로 열린 id 목록을 돌려준다.
const openedInRun = new WeakMap();
export function flushTally(save, run) {
  const t = run.tally;
  const st = save.chars.tally;
  st.bossKills += t.bossKills; st.lookouts += t.lookouts; st.seals += t.seals;
  t.bossKills = 0; t.lookouts = 0; t.seals = 0;
  const opened = applyUnlocks(save);
  if (opened.length > 0) settleClassWeapons(save);   // 새 인양사의 계열에 무기가 없으면 하나 준다
  if (opened.length > 0) {
    const list = openedInRun.get(run);
    if (list) for (let i = 0; i < opened.length; i++) list.push(opened[i]);
    else openedInRun.set(run, opened.slice());
  }
  return opened;
}

// 깊이 완료 정산. 골드와 확보 상태를 저장에 반영하고 방식 객체의 기록 갱신을 부른다.
export function settleDepthComplete(save, run, rng) {
  save.gold += STAGE_CLEAR_GOLD * run.tier;
  moveLoot(save, run);
  bankedGold.delete(run);
  secureBag(run);
  const report = run.mode.onDepthComplete(save, run, rng);
  flushTally(save, run);   // 방식의 기록(심층 낙하 최고 깊이)이 오른 뒤에 부른다. 깊이 5 해금이 바로 읽힌다
  writePendingRun(save, run, run.mode.isFinalDepth(run.depth), run.depth);
  run.lastReport = report;
  return report;
}

// 완료 뒤 장비 확보(기획 2.2의 6~7번). 결과 화면에 들어갈 때 settleDepthComplete 뒤에 한 번 부른다.
// 바닥에 남은 드롭(보스 장비 포함)을 addToBag 규칙으로 가방에 담고, 가방 전부를 확보 상태로 옮기고,
// 그 사이 쌓인 자원을 저장에 반영하고, pendingRun을 다시 쓴다. 골드와 기록 정산은 하지 않는다.
// 반환은 이 호출에서 가방에 남은 장비 수.
export function secureStage(save, run) {
  let kept = 0;
  const drops = run.drops;
  for (let i = 0; i < drops.length; i++) {
    const d = drops[i];
    if (!d.active) continue;
    const item = d.item;
    d.active = false;
    d.item = null;
    if (!item) continue;
    if (addToBag(run, item).kept) kept++;
  }
  secureBag(run);
  moveLoot(save, run);
  bankedGold.delete(run);
  writePendingRun(save, run, !!(save.pendingRun && save.pendingRun.final), run.depth);
  return kept;
}

// 결과 화면에서 장착을 바꾼 뒤 부른다. run.equipped, 능력치, pendingRun을 저장에 맞춘다.
// effects.js를 import하면 순환이라(effects -> combat -> runlogic) 효과 목록은 여기서 다시 만들지 않는다.
// 호출한 쪽(main)이 이 함수 다음에 buildEffects(run.player.stats, run.effects)를 부르고 save를 쓴다.
export function refreshRun(run, save) {
  copyEquipped(save, run);
  refreshPlayerStats(run);
  if (save.pendingRun) save.pendingRun.securedItems = run.bagSecured.slice();
}

// 완주 보상과 등급 해금. 골드와 장비를 저장에 더하고 결과를 돌려준다.
function applyClear(save, mode, tier, findPct, rng, charId) {
  const out = { gold: 0, rewardItem: null, unlockedTier: null, infiniteHint: false, toOverflow: 0 };
  if (mode.hasClearReward) {
    save.gold += RUN_CLEAR_GOLD * tier;
    out.gold = RUN_CLEAR_GOLD * tier;
    const r = rollClearReward(rng, tier, findPct, save.pity, charClassOf(charId), charId);
    save.pity = r.pity;
    out.rewardItem = r.item;
    out.toOverflow = placeItems(save, [r.item]);
  }
  if (mode.unlocksTier) {
    const next = Math.max(save.unlockedTier, Math.min(TIER_MAX, tier + 1));
    if (next > save.unlockedTier) out.unlockedTier = next;
    save.unlockedTier = next;
    save.clearedTier = Math.max(save.clearedTier, tier);
    save.stats.clears++;
    if (tier === 1 && !save.hints.infiniteUnlocked) {
      out.infiniteHint = true;
      save.hints.infiniteUnlocked = true;
    }
  }
  return out;
}

// 원정 끝 강화 아이템을 재료로 바꾼다(설계 1.7). frac는 1(완주, 귀환) 또는 0.5(사망, 포기, 내림).
// 장착 무기가 출격 때 준 쌓임 1은 뺀다. 고철은 등급 T 곱, 별가루와 핵편은 등급별 개수의 분수다.
function convertBoosts(run, frac) {
  const sn = run.player.stackN;
  const T = run.tier;
  let count = 0, scrap = 0;
  const byTier = { common: 0, rare: 0, legend: 0, special: 0 };   // alloc-ok: 정산 때 한 번
  for (let i = 0; i < BOOST_IDS.length; i++) {
    const id = BOOST_IDS[i];
    let n = sn[id];
    if (id === run.startSidearm) n -= 1;
    if (n <= 0) continue;
    const b = BOOSTS[id];
    count += n;
    byTier[b.tier] += n;
    scrap += n * BOOST_CONVERT[b.tier].scrap * T;
  }
  let dust = 0, shard = 0;
  for (const t of Object.keys(byTier)) {
    const c = BOOST_CONVERT[t];
    dust += Math.floor(byTier[t] * c.dust[0] / c.dust[1]);
    shard += Math.floor(byTier[t] * c.shard[0] / c.shard[1]);
  }
  return {
    count,
    scrap: Math.floor(scrap * frac), dust: Math.floor(dust * frac), shard: Math.floor(shard * frac),
  };
}

// 이미 정산한 원정을 다시 정산하지 않도록 첫 결과를 기억한다
const settled = new WeakMap();

// how: 'clear' | 'return' | 'abandon' | 'death'
// 같은 run에 두 번째로 부르면 저장을 바꾸지 않고 첫 결과를 그대로 돌려준다(완주 즉시 정산 뒤 귀환 방어).
// summary.depth는 완료한 깊이다. clear와 return은 결과 화면에서 부르므로 run.depth, abandon과 death는 run.depth - 1.
// summary.gold는 이 호출이 저장에 더한 골드(자원 골드, 섬광 환전, 완주 골드)다. 깊이 완료 골드는 포함하지 않는다.
// summary.unlockedTier는 이번에 새로 열린 등급, 없으면 null. summary.infiniteHint는 심층 낙하 안내를 띄울지 여부.
export function settleRunEnd(save, run, how, rng) {
  const done = settled.get(run);
  if (done) return done;
  const mode = run.mode;
  const tier = run.tier;
  let kind = how;
  if (kind === 'clear' && !mode.isFinalDepth(run.depth)) kind = 'return';
  const ended = kind === 'clear' || kind === 'return';

  let gold = moveLoot(save, run) + (bankedGold.get(run) || 0);
  bankedGold.delete(run);
  let fluxConverted = 0;
  if (ended) fluxConverted = run.flux;
  else if (kind === 'abandon') fluxConverted = save.pendingRun ? save.pendingRun.gold : 0;
  save.gold += fluxConverted;
  gold += fluxConverted;

  // 장비는 끝나는 방식과 무관하게 모두 보관함으로 간다(설계 1.6). 잃는 장비는 없다.
  const items = run.bagSecured.concat(run.bagStage);
  const lostItems = [];
  let toOverflow = placeItems(save, items);
  const conv = convertBoosts(run, ended ? 1 : 0.5);
  const m = save.materials;
  m.scrap += conv.scrap; m.dust += conv.dust; m.shard += conv.shard;

  let rewardItem = null;
  let unlockedTier = null;
  let infiniteHint = false;
  if (kind === 'clear') {
    const c = applyClear(save, mode, tier, run.player.stats.findPct, rng, run.charId);
    gold += c.gold;
    rewardItem = c.rewardItem;
    unlockedTier = c.unlockedTier;
    infiniteHint = c.infiniteHint;
    toOverflow += c.toOverflow;
  } else if (kind === 'death') {
    save.stats.deaths++;
  }

  flushTally(save, run);   // 완주 기록(clears)이 오른 뒤에 부른다. 죽은 판과 포기한 판의 세는 값도 여기서 저장에 간다
  save.pendingRun = null;
  const summary = {
    how: kind, modeId: mode.id, tier,
    depth: ended ? run.depth : run.depth - 1,
    timeSec: run.runTime, kills: run.totalKills,
    items, lostItems, gold, fluxConverted, rewardItem, unlockedTier,
    recordUpdated: run.lastReport ? run.lastReport.recordUpdated : false,
    toOverflow, infiniteHint,
    boostCount: conv.count, boostMaterials: { scrap: conv.scrap, dust: conv.dust, shard: conv.shard },
    newChars: openedInRun.get(run) || [],   // 이 원정에서 새로 합류한 인양사 id
  };
  settled.set(run, summary);
  return summary;
}

// 부팅 때 pendingRun이 있으면 귀환으로 처리한다(abandon과 같은 환전). 기록은 다시 계산하지 않는다.
// p.final이고 mode(RunMode 객체)와 rng를 받았으면 마지막 깊이를 끝낸 원정이므로 완주('clear')로 정산한다.
// 이때 장비 발견율은 알 수 없어 0으로 굴린다.
export function recoverPendingRun(save, rng, mode) {
  const p = save.pendingRun;
  if (!p) return null;
  const items = Array.isArray(p.securedItems) ? p.securedItems.slice() : [];
  const flux = typeof p.gold === 'number' ? p.gold : 0;
  // 출격 직후 닫은 원정(완료한 깊이 0, 장비와 섬광 없음)은 되돌려 줄 것이 없으므로 복구 화면을 띄우지 않는다
  if (!(p.depth > 0) && items.length === 0 && flux === 0 && p.final !== true) { save.pendingRun = null; return null; }
  save.gold += flux;
  let toOverflow = placeItems(save, items);
  let gold = flux;
  let how = 'return';
  let rewardItem = null;
  let unlockedTier = null;
  let infiniteHint = false;
  if (p.final === true && rng && mode) {
    const c = applyClear(save, mode, p.tier, 0, rng, save.chars.selected);   // 끊긴 원정은 출격 인양사를 따로 적지 않아 고른 인양사로 친다
    how = 'clear';
    gold += c.gold;
    rewardItem = c.rewardItem;
    unlockedTier = c.unlockedTier;
    infiniteHint = c.infiniteHint;
    toOverflow += c.toOverflow;
  }
  const opened = applyUnlocks(save);   // 복구한 완주가 조건을 채웠을 수 있다
  if (opened.length > 0) settleClassWeapons(save);
  save.pendingRun = null;
  return {
    how, modeId: p.mode, tier: p.tier, depth: p.depth, timeSec: p.timeSec, kills: 0,
    items, lostItems: [], gold, fluxConverted: flux, rewardItem, unlockedTier,
    recordUpdated: false, toOverflow, infiniteHint,
    boostCount: 0, boostMaterials: { scrap: 0, dust: 0, shard: 0 }, newChars: opened,
  };
}
