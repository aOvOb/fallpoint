// 능력치 합산, 레벨 배수, 경험치 식, 피해 굴림, 능력치 비교. 순수 모듈. 설계 3.3, 4.6, 기획 3.1, 4.4, 4.5, 4.8.
import {
  BASE_HP, BASE_ATK, BASE_ARMOR, BASE_CRIT_CHANCE, BASE_CRIT_DAMAGE, BASE_REGEN_PCT,
  ARMOR_K, DR_CAP, LEVEL_STAT_STEP, XP_BASE, XP_STEP, CAPS, KIND,
} from './constants.js';
import { SLOTS, AFFIX_IDS, WEAPONS, SKILLS, SETS, SET_SLOTS, BOOSTS, SIDEARMS, SIDEARM_TUNE, STACK_STEPS } from './data.js';
import { LEVEL_CARDS } from './kits.js';
import { createEmptyStats } from './state.js';
import { baseStatValue } from './items.js';

const UNIQUE_IDS = ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8', 'L9', 'L10'];
const SET_IDS = ['storm', 'ash'];
// 세트 부위 비트: SET_SLOTS 순서대로 1, 2, 4, 8. 세트 부위가 아닌 칸은 0이다.
const SET_SLOT_BIT = {};
for (let i = 0; i < SET_SLOTS.length; i++) SET_SLOT_BIT[SET_SLOTS[i]] = 1 << i;

// 옵션 번호 -> 합산 칸 번호. 합산 칸은 계산마다 0으로 비운다(할당 없음).
const AFFIX_INDEX = {};
for (let i = 0; i < AFFIX_IDS.length; i++) AFFIX_INDEX[AFFIX_IDS[i]] = i;
const SUM = new Float64Array(AFFIX_IDS.length);
const I_A1 = AFFIX_INDEX.A1, I_A2 = AFFIX_INDEX.A2, I_A3 = AFFIX_INDEX.A3, I_A4 = AFFIX_INDEX.A4;
const I_A5 = AFFIX_INDEX.A5, I_A6 = AFFIX_INDEX.A6, I_A7 = AFFIX_INDEX.A7, I_A8 = AFFIX_INDEX.A8;
const I_A9 = AFFIX_INDEX.A9, I_A10 = AFFIX_INDEX.A10, I_A11 = AFFIX_INDEX.A11;
const I_D1 = AFFIX_INDEX.D1, I_D2 = AFFIX_INDEX.D2, I_D3 = AFFIX_INDEX.D3, I_D4 = AFFIX_INDEX.D4;
const I_D5 = AFFIX_INDEX.D5, I_D6 = AFFIX_INDEX.D6, I_U1 = AFFIX_INDEX.U1, I_U2 = AFFIX_INDEX.U2;

const L3_CRIT_DAMAGE = 0.6;
const STORM_2_ATK_SPD = 15;
const ASH_2_SKILL_DMG = 20;
const EPS = 1e-9;
const CARD_IDS = Object.keys(LEVEL_CARDS);

export function levelMult(L) {
  return 1 + LEVEL_STAT_STEP * (L - 1);
}

export function xpToNext(L) {
  return XP_BASE + XP_STEP * (L - 1);
}

function bitCount(m) {
  let n = 0;
  while (m > 0) { n += m & 1; m >>= 1; }
  return n;
}

// 장착한 세트 부위 수(서로 다른 부위의 수).
export function setCounts(equipped, out) {
  const o = out || { storm: 0, ash: 0 };
  let storm = 0;
  let ash = 0;
  for (let i = 0; i < SLOTS.length; i++) {
    const it = equipped[SLOTS[i]];
    if (!it || !it.setId) continue;
    const bit = SET_SLOT_BIT[SLOTS[i]] | 0;
    if (it.setId === 'storm') storm |= bit;
    else if (it.setId === 'ash') ash |= bit;
  }
  o.storm = bitCount(storm);
  o.ash = bitCount(ash);
  return o;
}

// cards는 카드 id별 장수(없으면 카드 0장으로 계산한다). 카드 효과는 한 줄로 합산해 아래 식에 넣는다.
// stacks는 원정 중 강화 아이템 쌓임({ stackN } 모양. run.player가 그대로 맞는다). 없으면 쌓임 0으로 계산한다.
export function computeStats(equipped, level, out, cards, stacks) {
  const s = out || createEmptyStats();
  let cAtkLv = 0, cHpLv = 0, cSkill = 0, cAtkSpd = 0, cTaken = 0, cRegen = 0, cMove = 0, cDashCdr = 0, cInvuln = 0;
  const sn = stacks ? stacks.stackN : null;
  if (cards) {
    for (let i = 0; i < CARD_IDS.length; i++) {
      const n = cards[CARD_IDS[i]] | 0;
      if (n <= 0) continue;
      const c = LEVEL_CARDS[CARD_IDS[i]];
      const v = c.value * n;
      switch (c.stat) {
        case 'atkLevel': cAtkLv += v; break;
        case 'hpLevel': cHpLv += v; break;
        case 'skillDmgPct': cSkill += v; break;
        case 'atkSpdPct': cAtkSpd += v; break;
        case 'dmgTakenPct': cTaken += v; break;
        case 'regenPct': cRegen += v; break;
        case 'moveSpdPct': cMove += v; break;
        case 'dashCdrPct': cDashCdr += v; break;
        case 'dashInvulnBonus': cInvuln += v; break;
        default: break;
      }
    }
  }
  SUM.fill(0);
  let weaponBase = 0, headBase = 0, legsBase = 0, bodyBase = 0, corePct = 0, modulePct = 0;
  let weaponType = 'rifle';
  for (let u = 0; u < UNIQUE_IDS.length; u++) s.uniques[UNIQUE_IDS[u]] = false;

  for (let i = 0; i < SLOTS.length; i++) {
    const slot = SLOTS[i];
    const it = equipped[slot];
    if (!it) continue;
    const base = baseStatValue(it);
    if (slot === 'weapon') { weaponBase = base; weaponType = it.weaponType || 'rifle'; }
    else if (slot === 'head') headBase = base;
    else if (slot === 'body') bodyBase = base;
    else if (slot === 'legs') legsBase = base;
    else if (slot === 'core') corePct = base;
    else if (slot === 'module') modulePct = base;
    const affixes = it.affixes;
    for (let k = 0; k < affixes.length; k++) {
      const idx = AFFIX_INDEX[affixes[k].id];
      if (idx !== undefined) SUM[idx] += affixes[k].value;
    }
    if (it.uniqueId && s.uniques[it.uniqueId] === false) s.uniques[it.uniqueId] = true;
  }
  setCounts(equipped, s.setCounts);

  const lm = levelMult(level);
  const L3 = s.uniques.L3;
  const L8 = s.uniques.L8;

  // 강화 아이템 효과(무기 스킬 설계 1.2, 1.3). 받는 피해 감소는 체감 식이라 카드 값과 곱으로 합친다.
  let kCritPct = 0, kMove = 0, kAtkLv = 0, kHpLv = 0, kFlux = 0, kTaken = 1;
  let kAtkSpd = 0, kRegen = 0, kCrit = 0, kSkill = 0, kCdr = 0;
  if (sn) {
    kCritPct = BOOSTS.head.per * sn.head;
    kMove = BOOSTS.legs.per * sn.legs;
    kAtkLv = BOOSTS.core.per * sn.core;
    kHpLv = BOOSTS.module.per * sn.module;
    kTaken = 1 / (1 + BOOSTS.body.k * sn.body);
    kAtkSpd = BOOSTS.spring.per * sn.spring;
    kRegen = BOOSTS.sap.per / 100 * sn.sap;
    kFlux = BOOSTS.magnet.per * sn.magnet;
    if (sn.scanner > 2) kFlux += Math.min(BOOSTS.scanner.fluxMax, BOOSTS.scanner.flux * (sn.scanner - 2));
    kCrit = Math.min(BOOSTS.eye.cap / 100, 1 - Math.pow(1 - BOOSTS.eye.p, sn.eye));
    kSkill = BOOSTS.ring.per * sn.ring;
    kCdr = 100 * (1 - 1 / (1 + BOOSTS.coolant.k * sn.coolant));
  }

  const atkLv = lm + cAtkLv + kAtkLv;
  const hpLv = lm + cHpLv + kHpLv;
  s.level = level;
  s.levelMult = lm;
  s.atkLevelMult = atkLv;
  s.hpLevelMult = hpLv;
  s.weaponType = weaponType;
  s.atk = (BASE_ATK + weaponBase + SUM[I_A1]) * (1 + (corePct + SUM[I_A2]) / 100) * atkLv;
  s.maxHp = (BASE_HP + headBase + legsBase + SUM[I_D1]) * (1 + (modulePct + SUM[I_D2]) / 100) * hpLv;
  s.armor = BASE_ARMOR + bodyBase + SUM[I_D3];
  s.dr = damageReduction(s.armor);
  s.critChance = Math.min(CAPS.critChance, BASE_CRIT_CHANCE + SUM[I_A4] / 100 + kCrit);
  s.critDamage = BASE_CRIT_DAMAGE + (SUM[I_A5] + kCritPct) / 100 + (L3 ? L3_CRIT_DAMAGE : 0);
  s.atkSpdPct = SUM[I_A3] + (s.setCounts.storm >= 2 ? STORM_2_ATK_SPD : 0) + cAtkSpd + kAtkSpd;
  s.moveSpdPct = Math.min(CAPS.moveSpdPct, SUM[I_D5] + cMove + kMove);
  s.cdrPct = Math.min(CAPS.cdrPct, SUM[I_A7] + kCdr);
  s.dashCdrPct = Math.min(CAPS.dashCdrPct, SUM[I_A7] + SUM[I_D6] + cDashCdr);
  s.skillDmgPct = SUM[I_A6] + (s.setCounts.ash >= 2 ? ASH_2_SKILL_DMG : 0) + cSkill + kSkill;
  s.eliteDmgPct = SUM[I_A8];
  s.procDmgPct = SUM[I_A9];
  s.aoePct = SUM[I_A10];
  s.fluxPct = SUM[I_U1] + kFlux;
  s.findPct = Math.min(CAPS.findPct, SUM[I_U2]);
  s.killHeal = SUM[I_A11];
  s.regenFlat = SUM[I_D4];
  s.regenPct = BASE_REGEN_PCT + cRegen + kRegen;
  s.dmgTakenPct = kTaken < 1 ? 100 * (1 - (1 - cTaken / 100) * kTaken) : cTaken;
  s.dashInvulnBonus = cInvuln;
  s.condDmgPct = L8 ? s.moveSpdPct : 0;
  return s;
}

export function damageReduction(armor) {
  if (!(armor > 0)) return 0;
  return Math.min(DR_CAP, armor / (armor + ARMOR_K));
}

// @hot
export function attackInterval(stats, extraAtkSpdPct) {
  const spd = Math.min(CAPS.atkSpdPct, stats.atkSpdPct + extraAtkSpdPct);
  return WEAPONS[stats.weaponType].interval / (1 + spd / 100);
}

export function skillCooldown(stats, key) {
  if (key === 'dash') return SKILLS.dash.cd * (1 - stats.dashCdrPct / 100);
  return SKILLS[key].cd * (1 - stats.cdrPct / 100);
}

// 한 번의 피해(기획 4.5). stats.condDmgPct는 여기서 더한다. condPct는 상황에 따라 붙는 값만(예: 잿더미 세트 4부위 버프 +25, 백분율 수) 받는다.
// 레일건 치명 확률 보너스는 기본 공격에만 더한다. extraCrit는 L3 쌓임 같은 추가 확률(0.25는 25%).
export function rollHit(stats, rng, coef, kind, isEliteOrBoss, condPct, extraCrit, out) {
  let kindMult = 1;
  if (kind === KIND.SKILL) kindMult = 1 + stats.skillDmgPct / 100;
  else if (kind === KIND.PROC) kindMult = 1 + stats.procDmgPct / 100;
  let chance = stats.critChance + extraCrit;
  if (kind === KIND.BASIC) chance += WEAPONS[stats.weaponType].critBonus;
  if (chance > CAPS.critChance) chance = CAPS.critChance;
  const crit = rng.next() < chance;
  const targetMult = isEliteOrBoss ? 1 + stats.eliteDmgPct / 100 : 1;
  out.damage = stats.atk * coef * kindMult * (crit ? stats.critDamage : 1) * targetMult * (1 + (stats.condDmgPct + condPct) / 100);
  out.crit = crit;
  return out;
}
// @endhot

function setTier(n) {
  return n >= 4 ? 4 : n >= 2 ? 2 : 0;
}

function setLine(out, n, key, label, before, after) {
  let line = out[n];
  if (!line) { line = { key: '', label: '', before: 0, after: 0, dir: 0 }; out[n] = line; }
  line.key = key;
  line.label = label;
  line.before = before;
  line.after = after;
  line.dir = after > before + EPS ? 1 : after < before - EPS ? -1 : 0;
  return n + 1;
}

// out은 배열이다. 줄 객체는 재사용하고 길이를 줄 수로 맞춘다.
// 값은 stats 필드 그대로다(critChance, critDamage는 배수, atkSpdPct는 백분율 수). 세트 줄은 켜진 단계(0, 2, 4)를 담는다.
export function compareStats(before, after, out) {
  let n = 0;
  n = setLine(out, n, 'atk', '공격력', before.atk, after.atk);
  n = setLine(out, n, 'maxHp', '최대 체력', before.maxHp, after.maxHp);
  n = setLine(out, n, 'armor', '방어도', before.armor, after.armor);
  n = setLine(out, n, 'critChance', '치명타 확률', before.critChance, after.critChance);
  n = setLine(out, n, 'critDamage', '치명타 피해', before.critDamage, after.critDamage);
  n = setLine(out, n, 'atkSpdPct', '공격 속도', before.atkSpdPct, after.atkSpdPct);
  for (let i = 0; i < SET_IDS.length; i++) {
    const id = SET_IDS[i];
    const tb = setTier(before.setCounts[id]);
    const ta = setTier(after.setCounts[id]);
    if (tb !== ta) n = setLine(out, n, 'set:' + id, SETS[id].name, tb, ta);
  }
  out.length = n;
  return out;
}

// ---- 강화 아이템 효과 한 줄(일시정지 목록용). n은 쌓임이다. 계산식은 computeStats와 같다. ----
const r1 = (v) => String(Math.round(v * 10) / 10);
function sideTier(n) {
  let t = 0;
  for (let i = 0; i < STACK_STEPS.length; i++) if (n >= STACK_STEPS[i]) t++;
  return t;
}
export function boostEffectText(id, n) {
  const B = BOOSTS[id];
  switch (id) {
    case 'core': return '공격력 +' + r1(B.per * n * 100) + '%';
    case 'module': return '최대 체력 +' + r1(B.per * n * 100) + '%';
    case 'head': return '치명타 피해 +' + r1(B.per * n) + '%';
    case 'spring': return '공격 속도 +' + r1(B.per * n) + '%';
    case 'body': return '받는 피해 -' + r1(100 * (1 - 1 / (1 + B.k * n))) + '%';
    case 'sap': return '체력 재생 초당 +' + r1(B.per * n) + '%';
    case 'legs': return '이동 속도 +' + r1(Math.min(CAPS.moveSpdPct, B.per * n)) + '%';
    case 'magnet': return '섬광 획득 +' + r1(B.per * n) + '%';
    case 'eye': return '치명타 확률 +' + r1(100 * Math.min(B.cap / 100, 1 - Math.pow(1 - B.p, n))) + '%';
    case 'ring': return '스킬 피해 +' + r1(B.per * n) + '%';
    case 'coolant': return '스킬 대기시간 -' + r1(Math.min(CAPS.cdrPct, 100 * (1 - 1 / (1 + B.k * n)))) + '%';
    case 'fuel': return '활공 지속 +' + r1(Math.min(B.max, B.per * n)) + '초';
    case 'loader': return '보조 무장 주기 -' + r1(100 * (1 - 1 / (1 + B.k * n))) + '%';
    case 'amp': return '내리꽂기 낙차 +' + r1(B.per * n) + ' m (최대 28 m)';
    case 'wick': return '죽을 피해를 스테이지마다 ' + n + '번 막는다';
    case 'scanner':
      return n >= 3 ? '지도 전체 표식, 섬광 획득 +' + r1(Math.min(B.fluxMax, B.flux * (n - 2))) + '%'
        : n === 2 ? '지도 전체 상자 표식' : '비컨과 80 m 안 상자 표식';
    default: break;
  }
  const S = SIDEARMS[id];
  const t = sideTier(n);
  const pct = r1(S.c1 * SIDEARM_TUNE.coefMult * (1 + SIDEARM_TUNE.perStack * (n - 1)) * 100);
  if (id === 'rifle') return S.period + '초마다 적 ' + S.targets[t] + '명에게 ' + pct + '%씩';
  if (id === 'shotgun') return S.period + '초마다 반경 ' + S.radius[t] + ' m 폭발 ' + pct + '%';
  if (id === 'rail') return S.period + '초마다 일직선 모든 적에게 ' + pct + '%' + (S.stun[t] > 0 ? ', 경직 ' + S.stun[t] + '초' : '');
  return S.period + '초마다 번개가 ' + S.jumps[t] + '번 튀며 ' + pct + '%씩';
}
