// 능력치 합산, 레벨 배수, 경험치 식, 피해 굴림, 능력치 비교. 순수 모듈. 설계 3.3, 4.6, 기획 3.1, 4.4, 4.5, 4.8.
import {
  BASE_HP, BASE_ATK, BASE_ARMOR, BASE_CRIT_CHANCE, BASE_CRIT_DAMAGE, BASE_REGEN_PCT, BASE_MOVE_SPEED,
  ARMOR_K, DR_CAP, LEVEL_STAT_STEP, XP_BASE, XP_STEP, CAPS, KIND,
} from './constants.js';
import { SLOTS, AFFIX_IDS, WEAPONS, SKILLS, SETS, SET_SLOTS, BOOSTS, SIDEARMS, SIDEARM_TUNE, STACK_STEPS, SIDEARM_VARIANTS, SIDEARM_MELEE, LEGENDARIES } from './data.js';
import { LEVEL_CARDS, CHARACTERS, DEFAULT_CHARACTER } from './kits.js';
import { SKILL_DEFS } from './skilldefs.js';
import { createEmptyStats } from './state.js';
import { baseStatValue } from './items.js';
import { mpow } from './mathx.js';

const UNIQUE_IDS = Object.keys(LEGENDARIES);
const SET_IDS = Object.keys(SETS);
const SET_MASK = new Int32Array(SET_IDS.length);   // setCounts가 세트마다 부위 비트를 모으는 칸(할당 없음)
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

// 세트 id별 0을 채운 새 표. 화면 쪽이 setCounts의 out으로 쓴다
export function emptySetCounts() {
  const o = {};
  for (let i = 0; i < SET_IDS.length; i++) o[SET_IDS[i]] = 0;
  return o;
}

// 장착한 세트 부위 수(서로 다른 부위의 수). 세트 id마다 채운다.
export function setCounts(equipped, out) {
  const o = out || emptySetCounts();
  SET_MASK.fill(0);
  for (let i = 0; i < SLOTS.length; i++) {
    const it = equipped[SLOTS[i]];
    if (!it || !it.setId) continue;
    const k = SET_IDS.indexOf(it.setId);
    if (k >= 0) SET_MASK[k] |= SET_SLOT_BIT[SLOTS[i]] | 0;
  }
  for (let k = 0; k < SET_IDS.length; k++) o[SET_IDS[k]] = bitCount(SET_MASK[k]);
  return o;
}

// 전용 세트(SET_SKILL_DESIGN 2.1)의 주인인가. 세트의 대상 스킬을 그 인양사가 칸 3개 중 하나로 가졌는지로 본다. ch가 없으면 하람이다
export function ownsSetSkill(ch, setId) {
  const set = SETS[setId];
  if (!set || !set.skill) return false;
  const c = ch || CHARACTERS[DEFAULT_CHARACTER];
  return c.skills[0] === set.skill || c.skills[1] === set.skill || c.skills[2] === set.skill;
}

// 전용 세트 효과를 대상 스킬 id별 표에 쓴다(SET_SKILL_DESIGN 3장). 수치는 세트 표의 two, four에서 읽는다.
// 세트 수나 인양사당 세트 수를 가정하지 않는다. 한 스킬에 세트가 여럿 켜지면 2부위 수치는 더하고, 변형은 표에서 먼저 나온 세트를 쓴다.
// 주인(대상 스킬을 가진 인양사)이 아니면 아무것도 켜지지 않는다
function applySkillSets(s, ch) {
  for (let i = 0; i < SET_IDS.length; i++) {
    const set = SETS[SET_IDS[i]];
    if (!set.skill) continue;
    s.setDmg[set.skill] = 0;
    s.setCdr[set.skill] = 0;
    s.setSwap[set.skill] = '';
    s.setAtk[set.skill] = 0;
  }
  for (let i = 0; i < SET_IDS.length; i++) {
    const id = SET_IDS[i];
    const n = s.setCounts[id];
    if (n < 2 || !ownsSetSkill(ch, id)) continue;
    const set = SETS[id];
    s.setDmg[set.skill] += set.two.skillDmgPct || 0;
    s.setCdr[set.skill] += set.two.skillCdrPct || 0;
    s.setAtk[set.skill] += set.two.stanceAtkPct || 0;
    if (n >= 4 && set.four.variant && s.setSwap[set.skill] === '') s.setSwap[set.skill] = set.four.variant;
  }
}

// ch는 인양사 표 한 줄(CHARACTERS[id]). 없으면 하람의 기본 상수로 계산한다(기존 시험과 도구가 그대로 동작한다).
// 인양사의 기본 능력치, 기본 공격 표, tune(체력 배수), 기본 이동 속도가 여기서 반영된다.
// cards는 카드 id별 장수(없으면 카드 0장으로 계산한다). 카드 효과는 한 줄로 합산해 아래 식에 넣는다.
// stacks는 원정 중 강화 아이템 쌓임({ stackN } 모양. run.player가 그대로 맞는다). 없으면 쌓임 0으로 계산한다.
export function computeStats(equipped, level, out, cards, stacks, ch) {
  const s = out || createEmptyStats();
  const B = ch ? ch.base : null;
  const bHp = B ? B.hp : BASE_HP;
  const bAtk = B ? B.atk : BASE_ATK;
  const bArmor = B ? B.armor : BASE_ARMOR;
  const bCrit = B ? B.critChance : BASE_CRIT_CHANCE;
  const bCritDmg = B ? B.critDamage : BASE_CRIT_DAMAGE;
  const bRegen = B ? B.regenPct : BASE_REGEN_PCT;
  let cCrit = 0, cKillHeal = 0, cAoe = 0, cCdr = 0;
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
        case 'critChancePct': cCrit += v; break;
        case 'killHeal': cKillHeal += v; break;
        case 'aoePct': cAoe += v; break;
        case 'cdrPct': cCdr += v; break;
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
  applySkillSets(s, ch);

  const lm = levelMult(level);
  const L3 = s.uniques.L3;
  const L8 = s.uniques.L8;

  // 강화 아이템 효과(무기 스킬 설계 1.2, 1.3). 받는 피해 감소는 체감 식이라 카드 값과 곱으로 합친다.
  let kCritPct = 0, kMove = 0, kAtkLv = 0, kHpLv = 0, kFlux = 0, kTaken = 1;
  let kLeech = 0, kAtkSpd = 0, kRegen = 0, kCrit = 0, kSkill = 0, kCdr = 0;
  if (sn) {
    kCritPct = BOOSTS.head.per * sn.head;
    kMove = BOOSTS.legs.per * sn.legs;
    kAtkLv = BOOSTS.core.per * sn.core;
    kHpLv = BOOSTS.module.per * sn.module;
    kTaken = 1 / (1 + BOOSTS.body.k * sn.body);
    kAtkSpd = BOOSTS.spring.per * sn.spring;
    kRegen = BOOSTS.sap.per / 100 * sn.sap;
    kLeech = Math.min(BOOSTS.leech.cap, 100 * (1 - 1 / (1 + BOOSTS.leech.k * sn.leech)));
    kFlux = BOOSTS.magnet.per * sn.magnet;
    if (sn.scanner > 2) kFlux += Math.min(BOOSTS.scanner.fluxMax, BOOSTS.scanner.flux * (sn.scanner - 2));
    kCrit = Math.min(BOOSTS.eye.cap / 100, 1 - mpow(1 - BOOSTS.eye.p, sn.eye));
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
  s.atkDef = ch && ch.attack ? ch.attack[weaponType] : WEAPONS[weaponType];
  s.atk = (bAtk + weaponBase + SUM[I_A1]) * (1 + (corePct + SUM[I_A2]) / 100) * atkLv;
  s.maxHp = (bHp + headBase + legsBase + SUM[I_D1]) * (1 + (modulePct + SUM[I_D2]) / 100) * hpLv;
  if (ch && ch.tune.hp !== 1) s.maxHp *= ch.tune.hp;
  s.armor = bArmor + bodyBase + SUM[I_D3];
  s.dr = damageReduction(s.armor);
  s.critChance = Math.min(CAPS.critChance, bCrit + SUM[I_A4] / 100 + kCrit + cCrit / 100);
  s.critDamage = bCritDmg + (SUM[I_A5] + kCritPct) / 100 + (L3 ? L3_CRIT_DAMAGE : 0);
  s.atkSpdPct = SUM[I_A3] + (s.setCounts.storm >= 2 ? STORM_2_ATK_SPD : 0) + cAtkSpd + kAtkSpd;
  s.moveSpdPct = Math.min(CAPS.moveSpdPct, SUM[I_D5] + cMove + kMove);
  const moveGear = s.moveSpdPct;   // 장비와 카드로 오른 값(L8 피해 증가는 이 값을 쓴다)
  s.cdrPct = Math.min(CAPS.cdrPct, SUM[I_A7] + kCdr + cCdr);
  s.dashCdrPct = Math.min(CAPS.dashCdrPct, SUM[I_A7] + SUM[I_D6] + cDashCdr);
  s.skillDmgPct = SUM[I_A6] + (s.setCounts.ash >= 2 ? ASH_2_SKILL_DMG : 0) + cSkill + kSkill;
  s.eliteDmgPct = SUM[I_A8];
  s.procDmgPct = SUM[I_A9];
  s.aoePct = SUM[I_A10] + cAoe;
  s.fluxPct = SUM[I_U1] + kFlux;
  s.findPct = Math.min(CAPS.findPct, SUM[I_U2]);
  s.killHeal = SUM[I_A11] + cKillHeal;
  s.regenFlat = SUM[I_D4];
  s.leechPct = kLeech;
  s.regenPct = bRegen + cRegen + kRegen;
  s.dmgTakenPct = kTaken < 1 ? 100 * (1 - (1 - cTaken / 100) * kTaken) : cTaken;
  s.dashInvulnBonus = cInvuln;
  s.condDmgPct = L8 ? moveGear : 0;
  // 인양사의 기본 이동 속도는 퍼센트 값에 곱으로 녹인다. player와 autopilot이 BASE_MOVE_SPEED x (1 + moveSpdPct / 100)로 읽기 때문이다.
  if (B && B.moveSpeed !== BASE_MOVE_SPEED) s.moveSpdPct = ((1 + moveGear / 100) * (B.moveSpeed / BASE_MOVE_SPEED) - 1) * 100;
  return s;
}

export function damageReduction(armor) {
  if (!(armor > 0)) return 0;
  return Math.min(DR_CAP, armor / (armor + ARMOR_K));
}

// @hot
export function attackInterval(stats, extraAtkSpdPct) {
  const spd = Math.min(CAPS.atkSpdPct, stats.atkSpdPct + extraAtkSpdPct);
  return stats.atkDef.interval / (1 + spd / 100);
}

export function skillCooldown(stats, key) {
  const d = SKILL_DEFS[key];
  if (key === 'dash' || d.move) return d.cd * (1 - stats.dashCdrPct / 100);
  return d.cd * (1 - stats.cdrPct / 100);
}

// 한 번의 피해(기획 4.5). stats.condDmgPct는 여기서 더한다. condPct는 상황에 따라 붙는 값만(예: 잿더미 세트 4부위 버프 +25, 백분율 수) 받는다.
// 레일건 치명 확률 보너스는 기본 공격에만 더한다. extraCrit는 L3 쌓임 같은 추가 확률(0.25는 25%).
export function rollHit(stats, rng, coef, kind, isEliteOrBoss, condPct, extraCrit, out) {
  let kindMult = 1;
  if (kind === KIND.SKILL) kindMult = 1 + stats.skillDmgPct / 100;
  else if (kind === KIND.PROC) kindMult = 1 + stats.procDmgPct / 100;
  let chance = stats.critChance + extraCrit;
  if (kind === KIND.BASIC) chance += stats.atkDef.critBonus;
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

// ---- 강화 아이템 효과 설명(일시정지 목록용). n은 가진 개수다. 계산식은 computeStats, sidearm.js와 같다. ----
// 문장마다 무엇이 언제, 누구에게, 얼마나 일어나는지를 쓰고, 마지막 문장에 더 모으면 무엇이 좋아지는지 쓴다.
// 숫자는 10 이상이면 정수, 그 아래는 소수 한 자리까지 쓴다.
const num = (v) => String(Math.abs(v) >= 10 ? Math.round(v) : Math.round(v * 10) / 10);
function sideTier(n) {
  let t = 0;
  for (let i = 0; i < STACK_STEPS.length; i++) if (n >= STACK_STEPS[i]) t++;
  return t;
}
const DIMINISH_MORE = '더 모을수록 효과가 커지지만 늘어나는 폭은 점점 줄어든다.';
function diminish(B, n) { return 100 * (1 - 1 / (1 + B.k * n)); }
// 자동 공격 4종의 단계 변화 문장. 다음 단계가 있으면 그 개수와 바뀌는 값을 쓴다.
function sideNext(id, t, blade) {
  const S = SIDEARMS[id];
  if (t >= STACK_STEPS.length) return '';
  const at = STACK_STEPS[t];
  if (id === 'rifle') return ' ' + at + '개부터 ' + S.targets[t + 1] + '명을 ' + (blade ? '벤다.' : '맞힌다.');
  if (id === 'shotgun') return ' ' + at + '개부터 반경이 ' + (blade ? SIDEARM_VARIANTS.blade.shotgun.radius[t + 1] : S.radius[t + 1]) + ' m가 된다.';
  if (id === 'rail') return ' ' + at + '개부터 맞은 적이 ' + S.stun[t + 1] + '초 동안 멈춘다.';
  return ' ' + at + '개부터 ' + S.jumps[t + 1] + (blade ? '번 옮겨 간다.' : '번 튄다.');
}
// 칼 계열(노을)의 보조 무장 판 설명(WEAPON_CLASS_DESIGN 2.2). 수치 계산은 sidearm.js와 같다.
function bladeSideText(id, n) {
  const V = SIDEARM_VARIANTS.blade;
  if (id === 'loader') {
    return V.rifle.name + ', ' + V.shotgun.name + ', ' + V.rail.name + ', ' + V.arc.name + ' 같은 저절로 나가는 베기가 더 자주 나간다. 나가는 간격이 '
      + num(diminish(BOOSTS.loader, n)) + '% 짧아진다. ' + DIMINISH_MORE;
  }
  const S = SIDEARMS[id];
  const t = sideTier(n);
  const k = SIDEARM_TUNE.coefMult * SIDEARM_MELEE.coefMult;
  const pct = num(S.c1 * k * (1 + SIDEARM_TUNE.perStack * (n - 1)) * 100);
  const more = '더 모으면 한 개마다 피해가 공격력의 ' + num(S.c1 * k * SIDEARM_TUNE.perStack * 100) + '%씩 늘어난다.' + sideNext(id, t, true);
  const p = num(S.period);
  const near = SIDEARM_MELEE.range + ' m 안에 적이 있을 때 ';
  if (id === 'rifle') return near + p + '초마다 칼 기운이 저절로 나가 둘레 ' + V.rifle.range + ' m 안의 가까운 적 ' + S.targets[t] + '명을 벤다. 한 번에 공격력의 ' + pct + '% 피해를 준다. ' + more;
  if (id === 'shotgun') return near + p + '초마다 저절로 한 바퀴 돌려 벤다. 반경 ' + V.shotgun.radius[t] + ' m 안의 모든 적에게 공격력의 ' + pct + '% 피해를 준다. ' + more;
  if (id === 'rail') return near + p + '초마다 칼끝이 가장 가까운 적 쪽으로 저절로 뻗는다. 일직선 ' + V.rail.length + ' m 안의 모든 적에게 공격력의 ' + pct + '% 피해를 준다.'
    + (S.stun[t] > 0 ? ' 찔린 적은 ' + S.stun[t] + '초 동안 멈춘다(보스 제외).' : '') + ' ' + more;
  return near + p + '초마다 칼 기운이 저절로 나가 가장 가까운 적을 베고 근처 적에게 ' + S.jumps[t] + '번 더 옮겨 간다. 벤 적마다 공격력의 ' + pct + '% 피해를 준다. ' + more;
}

// blade가 참이면 칼 계열 인양사(노을)의 보조 무장 판으로 쓴다
export function boostEffectText(id, n, blade = false) {
  const B = BOOSTS[id];
  if (blade && (SIDEARMS[id] || id === 'loader')) return bladeSideText(id, n);
  switch (id) {
    case 'core': return '공격력이 ' + num(B.per * n * 100) + '% 오른다. 더 모으면 한 개마다 ' + num(B.per * 100) + '%씩 더 오른다.';
    case 'module': return '최대 체력이 ' + num(B.per * n * 100) + '% 오른다. 더 모으면 한 개마다 ' + num(B.per * 100) + '%씩 더 오른다.';
    case 'head': return '치명타 피해가 ' + num(B.per * n) + '% 오른다. 더 모으면 한 개마다 ' + num(B.per) + '%씩 더 오른다.';
    case 'spring': return '공격 속도가 ' + num(B.per * n) + '% 오른다. 더 모으면 한 개마다 ' + num(B.per) + '%씩 더 오른다.';
    case 'body': return '받는 피해가 ' + num(diminish(B, n)) + '% 줄어든다. ' + DIMINISH_MORE;
    case 'sap': return '1초마다 최대 체력의 ' + num(B.per * n) + '%만큼 체력이 더 찬다. 더 모으면 한 개마다 ' + num(B.per) + '%씩 더 찬다.';
    case 'leech': return '노을 전용. 주는 피해의 ' + num(Math.min(B.cap, diminish(B, n))) + '%만큼 체력을 되찾는다. ' + DIMINISH_MORE + ' 자동 공격과 지속 피해는 절반만 치고, 모두 합쳐 ' + B.cap + '%까지다.';
    case 'legs': return '이동 속도가 ' + num(Math.min(CAPS.moveSpdPct, B.per * n)) + '% 오른다. 더 모으면 한 개마다 ' + num(B.per) + '%씩 더 오르고, 이동 속도 증가는 모두 합쳐 ' + CAPS.moveSpdPct + '%까지다.';
    case 'magnet': return '얻는 섬광이 ' + num(B.per * n) + '% 늘어난다. 섬광은 상자를 여는 데 쓴다. 더 모으면 한 개마다 ' + num(B.per) + '%씩 더 늘어난다.';
    case 'eye': return '치명타 확률이 ' + num(100 * Math.min(B.cap / 100, 1 - mpow(1 - B.p, n))) + '% 오른다. ' + DIMINISH_MORE + ' 이 아이템으로는 ' + B.cap + '%까지 오른다.';
    case 'ring': return '스킬 피해가 ' + num(B.per * n) + '% 오른다. 더 모으면 한 개마다 ' + num(B.per) + '%씩 더 오른다.';
    case 'coolant': return '스킬을 쓴 뒤 다시 쓸 수 있을 때까지 걸리는 시간이 ' + num(Math.min(CAPS.cdrPct, diminish(B, n))) + '% 줄어든다. ' + DIMINISH_MORE + ' 모두 합쳐 ' + CAPS.cdrPct + '%까지 줄어든다.';
    case 'fuel': {
      const v = Math.min(B.max, B.per * n);
      return '활공을 ' + num(v) + '초 더 오래 할 수 있다. ' + (v < B.max ? '더 모으면 한 개마다 ' + num(B.per) + '초씩, 최대 ' + num(B.max) + '초까지 늘어난다.' : '최대치에 닿아 더 모아도 늘지 않는다.');
    }
    case 'loader': return '갈래탄, 파편 작렬, 관통 섬광, 연쇄 방전 같은 자동 공격이 더 자주 나간다. 쏘는 간격이 ' + num(diminish(B, n)) + '% 짧아진다. ' + DIMINISH_MORE;
    case 'amp': {
      const D = SKILLS.dive;
      const h = Math.min(D.hMax, B.per * n);
      return '내리꽂기가 ' + num(h) + ' m 더 높은 곳에서 떨어진 것처럼 세진다. 피해는 공격력의 ' + num(D.coefPerM * h * 100) + '%까지 더 늘고, 충격파 반경은 ' + num(D.radiusPerM * h) + ' m까지 더 넓어진다. 높이는 실제 낙차와 합쳐 ' + D.hMax + ' m까지만 친다.' + (h < D.hMax ? ' 더 모으면 한 개마다 ' + num(B.per) + ' m씩 더 높게 친다.' : '');
    }
    case 'wick': return '죽을 만큼 피해를 받아도 체력 1로 버틴다. 그때 ' + B.invuln + '초 동안 피해를 받지 않고, 주변 ' + B.radius + ' m 안의 적에게 공격력의 ' + num(B.coef * 100) + '% 피해를 준다. 스테이지마다 ' + n + '번 쓸 수 있고, 더 모으면 횟수가 늘어난다.';
    case 'scanner':
      if (n >= 3) {
        const f = Math.min(B.fluxMax, B.flux * (n - 2));
        return '비컨과 맵 전체의 상자, 봉인함, 수리 기둥 위치가 화면에 표시된다. 섬광을 ' + num(f) + '% 더 얻는다.' + (f < B.fluxMax ? ' 더 모으면 한 개마다 ' + num(B.flux) + '%씩, 최대 ' + B.fluxMax + '%까지 더 얻는다.' : '');
      }
      if (n === 2) return '비컨과 맵 전체의 상자, 봉인함, 수리 기둥 위치가 화면에 표시된다. 3개부터 섬광도 더 얻는다.';
      return '비컨과 80 m 안의 닫힌 상자 위치가 화면에 표시된다. 2개면 맵 전체의 상자가 보인다.';
    default: break;
  }
  const S = SIDEARMS[id];
  const t = sideTier(n);
  const pct = num(S.c1 * SIDEARM_TUNE.coefMult * (1 + SIDEARM_TUNE.perStack * (n - 1)) * 100);
  const step = num(S.c1 * SIDEARM_TUNE.coefMult * SIDEARM_TUNE.perStack * 100);
  const more = '더 모으면 한 개마다 피해가 공격력의 ' + step + '%씩 늘어난다.' + sideNext(id, t);
  const p = num(S.period);
  if (id === 'rifle') return p + '초마다 탄이 저절로 나가 조준한 적 근처의 적 ' + S.targets[t] + '명을 맞힌다. 한 발에 공격력의 ' + pct + '% 피해를 준다. ' + more;
  if (id === 'shotgun') return p + '초마다 조준한 적 자리에서 파편이 저절로 터진다. 반경 ' + S.radius[t] + ' m 안의 모든 적에게 공격력의 ' + pct + '% 피해를 준다. ' + more;
  if (id === 'rail') return p + '초마다 조준한 적 쪽으로 빛줄기가 저절로 나간다. 일직선 ' + S.length + ' m 안의 모든 적에게 공격력의 ' + pct + '% 피해를 준다.'
    + (S.stun[t] > 0 ? ' 맞은 적은 ' + S.stun[t] + '초 동안 멈춘다(보스 제외).' : '') + ' ' + more;
  return p + '초마다 번개가 저절로 나가 조준한 적을 맞히고 근처 적에게 ' + S.jumps[t] + '번 더 튄다. 맞은 적마다 공격력의 ' + pct + '% 피해를 준다. ' + more;
}
