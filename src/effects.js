// 고유 효과(전설 L1~L10)와 세트 4부위 효과의 사건 처리기. 순수 모듈. 설계 4.14, 기획 4.7~4.9.
// 처리기는 모듈 최상위 함수이고 신호는 (run, ev)다. 장착이 바뀔 때 buildEffects가 run.effects에 넣는다.
import { KIND, FX, OWNER, STRIKE, ZONE } from './constants.js';
import { LEGENDARIES, SETS, SKILLS } from './data.js';
import { CHARACTERS } from './kits.js';
import { SKILL_DEFS } from './skilldefs.js';
import { dist2XZ } from './mathx.js';
import { pushFx } from './state.js';
import { fireWeapon } from './player.js';
import { queryEnemies, playerHit, explode, flatDamage, applyBurn, spawnStrike, spawnZone } from './combat.js';

const L = LEGENDARIES;
const EVENT_NAMES = ['onFire', 'onHit', 'onCrit', 'onKill', 'onSkillUse', 'onDamaged', 'onDash'];

// 처리기 안에서 다시 사건을 발행하면 run.ev가 덮어써진다. 뒤따르는 처리기가 값을 잃지 않게 깊이별로 보관한다.
const EV_DEPTH = 16;
const SAVED_EV = [];
for (let i = 0; i < EV_DEPTH; i++) {
  SAVED_EV.push({
    target: null, x: 0, y: 0, z: 0, kind: 0, procCoef: 0, isCrit: false, damage: 0,
    chainDepth: 0, skill: '', fromX: 0, fromZ: 0, toX: 0, toZ: 0, extraShot: false,
  });
}
let evDepth = 0;

// L1 튐 대상 중복 방지용
const HIT_SET = [null, null, null, null, null, null];

// L6 전용 버퍼. 피해를 주다 적이 죽으면 onKill의 L2가 run.scratch.effect를 덮어쓰므로 따로 둔다.
const L6_BUF = new Array(48).fill(null);

// @hot
function saveEv(run) {
  if (evDepth >= EV_DEPTH) { evDepth++; return; }
  const s = SAVED_EV[evDepth++];
  const e = run.ev;
  s.target = e.target; s.x = e.x; s.y = e.y; s.z = e.z; s.kind = e.kind; s.procCoef = e.procCoef;
  s.isCrit = e.isCrit; s.damage = e.damage; s.chainDepth = e.chainDepth; s.skill = e.skill;
  s.fromX = e.fromX; s.fromZ = e.fromZ; s.toX = e.toX; s.toZ = e.toZ; s.extraShot = e.extraShot;
}

function restoreEv(run) {
  evDepth--;
  if (evDepth >= EV_DEPTH) return;
  const s = SAVED_EV[evDepth];
  const e = run.ev;
  e.target = s.target; e.x = s.x; e.y = s.y; e.z = s.z; e.kind = s.kind; e.procCoef = s.procCoef;
  e.isCrit = s.isCrit; e.damage = s.damage; e.chainDepth = s.chainDepth; e.skill = s.skill;
  e.fromX = s.fromX; e.fromZ = s.fromZ; e.toX = s.toX; e.toZ = s.toZ; e.extraShot = s.extraShot;
  s.target = null;
}

// L1 천둥새김. 대상에서 가까운 안 맞은 적으로 최대 jumps번 튄다.
function onHitL1(run, ev) {
  const P = L.L1.p;
  const first = ev.target;
  if (first === null) return;
  if (!run.rng.chance(P.chance * ev.procCoef)) return;
  saveEv(run);
  const buf = run.scratch.effect;
  let hn = 1;
  HIT_SET[0] = first;
  let ax = first.x, ay = first.y + first.height * 0.5, az = first.z;
  for (let j = 0; j < P.jumps; j++) {
    const n = queryEnemies(run, ax, az, P.radius, buf, true);
    let best = null;
    let bd = Infinity;
    for (let i = 0; i < n; i++) {
      const e = buf[i];
      buf[i] = null;
      let seen = false;
      for (let k = 0; k < hn; k++) if (HIT_SET[k] === e) seen = true;
      if (seen) continue;
      const d = dist2XZ(e.x, e.z, ax, az);
      if (d < bd) { bd = d; best = e; }
    }
    if (best === null) break;
    const by = best.y + best.height * 0.5;
    pushFx(run, FX.LIGHTNING, ax, ay, az, best.x, by, best.z, null);
    HIT_SET[hn++] = best;
    ax = best.x; ay = by; az = best.z;
    playerHit(run, best, P.coef, KIND.PROC, 0, 0);
  }
  for (let k = 0; k < hn; k++) HIT_SET[k] = null;
  restoreEv(run);
}

// L2 잿불 아가리. 처치 위치 폭발과 화상. 화상은 폭발 전에 걸어 처치로 중첩되는 호출과 목록을 공유하지 않는다.
function onKillL2(run, ev) {
  const P = L.L2.p;
  const depth = ev.chainDepth;
  if (depth >= P.maxDepth) return;
  const x = ev.x, y = ev.y, z = ev.z;
  saveEv(run);
  const st = run.player.stats;
  const buf = run.scratch.effect;
  const n = queryEnemies(run, x, z, P.radius * (1 + st.aoePct / 100), buf, true);
  for (let i = 0; i < n; i++) {
    applyBurn(run, buf[i], st.atk * P.burnCoef, P.burnTime);
    buf[i] = null;
  }
  explode(run, x, y, z, P.radius, P.coef, KIND.PROC, 0, 0, depth + 1);
  restoreEv(run);
}

// L3 긴 침묵. 기본 공격 적중마다 부르고 치명 여부만 기록한다. 쌓임 갱신은 fireWeapon이 발사 끝에 한 번 한다.
function onCritL3(run, ev) {
  if (ev.kind !== KIND.BASIC) return;
  if (ev.isCrit) run.player.railShotCrit = true;
}

// L4 별지기의 눈. player가 만든 첫 낙하를 60%로 낮추고, 0.4초 간격으로 두 번 더 떨어뜨린다.
function findBaseOrbital(run, x, z) {
  const list = run.strikes;
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (!s.active || s.owner !== OWNER.PLAYER || s.kind !== STRIKE.ORBITAL || s.chainIndex !== 0) continue;
    if (s.x !== x || s.z !== z || s.delay !== s.total) continue;
    if (Math.abs(s.delay - SKILLS.orbital.delay) > 1e-6) continue;
    return s;
  }
  return null;
}

function onSkillUseL4(run, ev) {
  if (ev.skill !== 'orbital') return;
  const P = L.L4.p;
  const x = ev.x, z = ev.z;
  const base = findBaseOrbital(run, x, z);
  if (base === null) return;
  base.coef *= P.dmgMult;
  // 첫 낙하가 떨어지는 적(가장 가까운 적)을 뺀 나머지 중에서 고른다.
  const buf = run.scratch.effect;
  let m = queryEnemies(run, x, z, P.radius, buf, true);
  let near = -1;
  let nd = Infinity;
  for (let i = 0; i < m; i++) {
    const d = dist2XZ(buf[i].x, buf[i].z, x, z);
    if (d < nd) { nd = d; near = i; }
  }
  if (near >= 0) {
    buf[near] = buf[m - 1];
    buf[m - 1] = null;
    m--;
  }
  for (let i = 1; i < P.count; i++) {
    let tx = x, tz = z;
    if (m > 0) {
      const k = run.rng.int(0, m - 1);
      const e = buf[k];
      tx = e.x; tz = e.z;
      // 같은 적에게 연속으로 떨어지지 않게 하나 남으면 그 적은 빼지 않는다.
      if (m > 1) { buf[k] = buf[m - 1]; buf[m - 1] = null; m--; }
    }
    const s = spawnStrike(run, OWNER.PLAYER, STRIKE.ORBITAL, tx, tz, base.radius, base.total + P.interval * i, base.coef, base.dmg, base.procCoef, base.stun);
    if (s !== null) s.chainIndex = i;
  }
  for (let i = 0; i < buf.length; i++) buf[i] = null;
}

// L5 굶주린 관. 공격 간격 계산은 player가 hungerStacks로 한다.
function onKillL5(run) {
  const p = run.player;
  const P = L.L5.p;
  if (p.hungerStacks < P.maxStacks) p.hungerStacks++;
  p.hungerT = P.time;
}

// L6 가시 용광로. 방어도 x 4 피해를 주변에 준다. 발동 효과 피해라 onHit을 부르지 않는다.
function onDamagedL6(run) {
  const p = run.player;
  if (p.thornsT > 0) return;
  const P = L.L6.p;
  p.thornsT = P.icd;
  saveEv(run);
  const buf = L6_BUF;
  const n = queryEnemies(run, p.x, p.z, P.radius, buf, true);
  const amount = p.stats.armor * P.armorCoef;
  for (let i = 0; i < n; i++) {
    const e = buf[i];
    buf[i] = null;
    if (e.alive && amount > 0) flatDamage(run, e, amount, KIND.PROC);
  }
  for (let i = n; i < buf.length; i++) buf[i] = null;
  restoreEv(run);
}

// L8 꼬리별 추진기. 피해 증가는 computeStats의 condDmgPct가 한다.
function onDashL8(run, ev) {
  const P = L.L8.p;
  spawnZone(run, OWNER.PLAYER, ZONE.PLAYER_FIRE, ev.fromX, ev.fromZ, ev.toX, ev.toZ, P.fireRadius, P.fireTime, run.player.stats.atk * P.fireCoef);
}

// L9 쌍둥이 심장. 추가 발사는 다시 굴리지 않는다.
function onFireL9(run, ev) {
  if (ev.extraShot) return;
  const target = ev.target;
  if (target === null) return;
  if (!run.rng.chance(L.L9.p.chance)) return;
  saveEv(run);
  fireWeapon(run, target, true);
  restoreEv(run);
}

// L10 메아리 상자. ev.x, ev.z는 스킬의 목표 지점이다. 되풀이는 onSkillUse를 부르지 않는다.
function onSkillUseL10(run, ev) {
  const skill = ev.skill === 'fork' ? 'shatter' : ev.skill === 'rift' ? 'dive' : ev.skill;   // 하람 변형은 원래 스킬과 같은 되풀이 규칙을 탄다
  const P = L.L10.p;
  if (skill !== 'shatter' && skill !== 'orbital' && skill !== 'dive') {
    // 새 인양사: 30% 확률로 그 스킬의 대기시간이 절반만 남는다(설계 CHARACTER_DESIGN 2.1)
    if (SKILL_DEFS[skill] === undefined || !run.rng.chance(P.chance)) return;
    run.player.cd[skill] *= 0.5;
    return;
  }
  if (!run.rng.chance(P.chance)) return;
  if (skill === 'dive') {
    // 내리꽂기는 착지 P.delay초 뒤 같은 자리에 충격파가 난다. 예약만 하고 player가 착지 때 만든다.
    run.player.diveEcho = true;
  } else if (skill === 'shatter') {
    const S = SKILLS.shatter;
    spawnStrike(run, OWNER.PLAYER, STRIKE.SHATTER_LAUNCH, ev.x, ev.z, S.radius, P.delay, S.coef * P.dmgMult, 0, S.procCoef, 0);
  } else {
    const S = SKILLS.orbital;
    spawnStrike(run, OWNER.PLAYER, STRIKE.ORBITAL, ev.x, ev.z, S.radius, S.delay + P.delay, S.coef * P.dmgMult, 0, S.procCoef, S.stun);
  }
}

// 폭풍 전령 4부위. 기본 공격이 10번 적중할 때마다 낙뢰.
function onHitStorm4(run, ev) {
  if (ev.kind !== KIND.BASIC) return;
  const p = run.player;
  const F = SETS.storm.four;
  p.stormHits++;
  if (p.stormHits < F.hits) return;
  p.stormHits = 0;
  const x = ev.x, y = ev.y, z = ev.z;
  const depth = ev.chainDepth;
  saveEv(run);
  pushFx(run, FX.LIGHTNING, x, y + 12, z, x, y, z, null);
  explode(run, x, y, z, F.radius, F.coef, KIND.PROC, 0, 0, depth);
  restoreEv(run);
}

// 잿더미 순례자 4부위. 처치하면 대기시간 감소, 스킬을 쓰면 피해 버프. 버프 값은 combat이 ashBuffT로 읽는다.
function onKillAsh4(run) {
  const p = run.player;
  const d = SETS.ash.four.cdrOnKill;
  const ids = p.skills;   // 지금 쓰는 스킬 칸 3개(하람은 파쇄탄, 궤도 낙하, 내리꽂기. 변형 스킬 포함)
  for (let i = 0; i < 3; i++) {
    const k = ids[i];
    p.cd[k] = p.cd[k] > d ? p.cd[k] - d : 0;
  }
}

function onSkillUseAsh4(run) {
  run.player.ashBuffT = SETS.ash.four.buffTime;
}
// @endhot

export const UNIQUE_HANDLERS = {
  L1: { onHit: onHitL1 },
  L2: { onKill: onKillL2 },
  L3: { onCrit: onCritL3 },
  L4: { onSkillUse: onSkillUseL4 },
  L5: { onKill: onKillL5 },
  L6: { onDamaged: onDamagedL6 },
  L7: {}, // 충전 2는 refreshPlayerStats, 불길 지대는 파쇄탄이 터지는 player가 만든다(설계 4.14)
  L8: { onDash: onDashL8 },
  L9: { onFire: onFireL9 },
  L10: { onSkillUse: onSkillUseL10 },
};

export const SET_HANDLERS = {
  storm: { onHit: onHitStorm4 },
  ash: { onKill: onKillAsh4, onSkillUse: onSkillUseAsh4 },
};

const UNIQUE_ORDER = ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8', 'L9', 'L10'];
const SET_ORDER = ['storm', 'ash'];

function addHandlers(table, effectsOut) {
  for (let i = 0; i < EVENT_NAMES.length; i++) {
    const name = EVENT_NAMES[i];
    if (table[name]) effectsOut[name].push(table[name]);
  }
}

// 장착 효과의 처리기를 넣는다. 고유 효과는 번호 순, 세트는 4부위일 때만 그 뒤에 붙인다.
export function buildEffects(stats, effectsOut) {
  for (let i = 0; i < EVENT_NAMES.length; i++) effectsOut[EVENT_NAMES[i]].length = 0;
  for (let i = 0; i < UNIQUE_ORDER.length; i++) {
    const id = UNIQUE_ORDER[i];
    if (stats.uniques[id]) addHandlers(UNIQUE_HANDLERS[id], effectsOut);
  }
  for (let i = 0; i < SET_ORDER.length; i++) {
    const id = SET_ORDER[i];
    if (stats.setCounts[id] >= 4) addHandlers(SET_HANDLERS[id], effectsOut);
  }
}
