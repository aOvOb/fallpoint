// 전투 규칙: 사건 발행, 질의, 피해, 폭발, 처치, 드롭, 지연 타격과 지대 생성, 적 상태 이상. 순수 모듈. 설계 4.13, 기획 4.5, 7.2, 9.2.
// effects.js를 import하지 않는다(설계 1.3). 처리기 목록은 run.effects에 있고 여기서는 호출만 한다.
import {
  KIND, FX, DMG_STYLE, OWNER, STRIKE, ZONE, ENEMY_CAP, ELITE_XP_MULT, ELITE_FLUX_MULT, BOSS_FLUX,
  BURN_TICK, ZONE_TICK,
} from './constants.js';
import { ENEMIES, BOSSES, ELITES, SETS, BOOSTS, BOOST_DROP, GEAR_DROP, SCANNER_DROP } from './data.js';
import { dist2XZ, raySphere } from './mathx.js';
import { pushFx, usePlayer } from './state.js';
import { acquire } from './pool.js';
import { heightAt, segmentBlocked } from './terrain.js';
import { rollDrop, rollBoost } from './items.js';
import { rollHit } from './stats.js';
import { CHARACTERS } from './kits.js';
import { grantXp, addToBag } from './runlogic.js';
import { rewardR } from './coop.js';

export const NO_EVENTS = 1;
export const NO_HIT_FX = 2;   // 적중 입자(FX.HIT, FX.CRIT)를 내지 않는다. 보조 무장이 자기 입자(FX.SIDE_HIT)를 낸다.

const NEST_MAX = 8;
const HIT = { damage: 0, crit: false };

// 폭발이 중첩될 때(처치 연쇄) 바깥 폭발의 대상 목록을 지키려고 깊이마다 따로 쓰는 목록. 0단계는 run.scratch.combat을 쓴다.
const EXTRA_BUFS = [];
for (let i = 0; i < NEST_MAX - 1; i++) {
  const b = new Array(48);
  for (let k = 0; k < 48; k++) b[k] = null;
  EXTRA_BUFS.push(b);
}
let nest = 0;
// playerHit이 처치를 부를 때 넘길 연쇄 단계. explode가 감싸 설정하고 되돌린다.
let chainNow = 0;
// explodeDive가 다음 explode 한 번에만 거는 높이 제한. 기준 높이(착지 지면)와 허용 차. 0이면 제한 없음.
let dyLimit = 0;
let dyRef = 0;

// 처리기를 순서대로 (run, ev)로 부른다.
// @hot
export function emit(run, name, ev) {
  const list = run.player.effects[name];
  for (let i = 0; i < list.length; i++) list[i](run, ev);
}
// @endhot

// 반경 안의 살아 있는 적(사라지는 중 제외)을 out에 담고 개수를 돌려준다. out 길이를 넘기지 않는다.
// @hot
export function queryEnemies(run, x, z, radius, out, includeBoss) {
  const enemies = run.enemies;
  const cap = out.length;
  let n = 0;
  for (let i = 0; i < ENEMY_CAP && n < cap; i++) {
    const e = enemies[i];
    if (!e.alive || e.despawnT > 0) continue;
    const r = radius + e.radius;
    if (dist2XZ(e.x, e.z, x, z) <= r * r) out[n++] = e;
  }
  if (includeBoss && n < cap) {
    const b = run.boss;
    if (b.alive && b.despawnT <= 0) {
      const r = radius + b.radius;
      if (dist2XZ(b.x, b.z, x, z) <= r * r) out[n++] = b;
    }
  }
  return n;
}
// @endhot

// 광선(d는 단위 벡터)과 만나는 적을 가까운 순으로 out, outDist에 담는다. 적의 몸은 중심 y + height x 0.5, 반지름 radius인 구로 본다.
// @hot
export function raycastEnemies(run, ox, oy, oz, dx, dy, dz, range, out, outDist) {
  const enemies = run.enemies;
  const cap = out.length;
  let n = 0;
  for (let i = 0; i <= ENEMY_CAP; i++) {
    const e = i < ENEMY_CAP ? enemies[i] : run.boss;
    if (!e.alive || e.despawnT > 0) continue;
    const t = raySphere(ox, oy, oz, dx, dy, dz, e.x, e.y + e.height * 0.5, e.z, e.radius);
    if (t < 0 || t > range) continue;
    let k = n < cap ? n : cap - 1;
    if (n >= cap && outDist[k] <= t) continue;
    if (n < cap) n++;
    while (k > 0 && outDist[k - 1] > t) {
      out[k] = out[k - 1];
      outDist[k] = outDist[k - 1];
      k--;
    }
    out[k] = e;
    outDist[k] = t;
  }
  return n;
}
// @endhot

// 두 점 사이에 지형이나 소품이 없으면 참. 배치가 없으면 참.
// @hot
export function lineOfSight(run, ax, ay, az, bx, by, bz) {
  if (!run.layout) return true;
  return !segmentBlocked(run.layout, ax, ay, az, bx, by, bz);
}
// @endhot

function groundY(run, x, z) {
  return run.layout ? heightAt(run.layout, x, z) : 0;
}

// 차폐 정예의 오라가 target을 덮으면 감소 배수, 아니면 1. 겹쳐도 한 번만 적용한다.
// @hot
function auraMult(run, target) {
  const list = run.shieldElites;
  const n = run.shieldEliteCount;
  const reach = ELITES.shield.auraRadius;
  for (let i = 0; i < n; i++) {
    const s = list[i];
    if (s === null || s === target || !s.alive) continue;
    if (dist2XZ(s.x, s.z, target.x, target.z) <= reach * reach) return 1 - ELITES.shield.auraReduce;
  }
  return 1;
}

// 오라 감소, 보호막, 체력, 피해 숫자까지. 처치 처리는 부른 쪽이 한다. 입힌 피해(감소 뒤 값)를 돌려준다.
function dealDamage(run, target, dmg, style) {
  if (run.shieldEliteCount > 0) dmg *= auraMult(run, target);
  if (target.shield > 0) {
    if (target.shield >= dmg) {
      target.shield -= dmg;
      target.shieldRegenT = ELITES.shield.regenDelay;
      target.hitFlashT = 0.1;
      pushFx(run, FX.DMG_NUM, target.x, target.y + target.height, target.z, dmg, style, 0, null);
      return dmg;
    }
    target.hp -= dmg - target.shield;
    target.shield = 0;
  } else {
    target.hp -= dmg;
  }
  if (target.shieldMax > 0) target.shieldRegenT = ELITES.shield.regenDelay;
  target.hitFlashT = 0.1;
  pushFx(run, FX.DMG_NUM, target.x, target.y + target.height, target.z, dmg, style, 0, null);
  return dmg;
}

// 흡혈 송곳. 주는 피해 x leechPct%를 되찾되 0.1초 구간마다 최대 체력의 1.5%까지만 받는다(범위 공격, 다단 타격 보호).
// 구간은 처음 되찾을 때 열리고 player.js가 시간을 줄인다. 무적, 불사 심지와 무관하고 죽은 뒤에는 healPlayer가 막는다.
function leech(run, base) {
  const p = run.player;
  const L = BOOSTS.leech;
  if (p.leechT <= 0) { p.leechT = L.span; p.leechGot = 0; }
  let amount = base * p.stats.leechPct / 100;
  const left = p.stats.maxHp * L.spanCap - p.leechGot;
  if (amount > left) amount = left;
  if (!(amount > 0)) return;
  const before = p.hp;
  healPlayer(run, amount);
  p.leechGot += p.hp - before;
}

function setEv(run, target, kind, procCoef, crit, dmg) {
  const ev = run.ev;
  ev.target = target;
  ev.x = target.x; ev.y = target.y + target.height * 0.5; ev.z = target.z;
  ev.kind = kind; ev.procCoef = procCoef; ev.isCrit = crit; ev.damage = dmg;
  ev.chainDepth = chainNow; ev.skill = ''; ev.extraShot = false;
}

// 한 번의 적중. 순서: rollHit, 차폐 오라 감소, 보호막, 체력, 피해 숫자, onCrit, onHit, 처치. 입힌 피해를 돌려준다.
export function playerHit(run, target, coef, kind, procCoef, flags) {
  if (!target.alive || target.despawnT > 0) return 0;
  const p = run.player;
  const st = p.stats;
  let extraCrit = kind === KIND.BASIC && st.uniques.L3 ? 0.25 * p.railStacks : 0;
  if (kind === KIND.BASIC && target.markT > 0) extraCrit += p.kitMarkCrit;   // 노을: 표식 붙은 적에게 치명타 확률 보너스
  const cond = (p.ashBuffT > 0 ? SETS.ash.four.dmgPct : 0) + p.kitDmgPct + (p.kitQuarryPct > 0 && (target.stunT > 0 || target.slowT > 0) ? p.kitQuarryPct : 0);   // 여울: 묶였거나 느려진 적에게 보너스
  rollHit(st, run.rng, coef, kind, target.isElite || target.isBoss, cond, extraCrit, HIT);
  const crit = HIT.crit;
  const room = target.hp + (target.shield > 0 ? target.shield : 0);   // 남은 체력을 넘는 피해는 흡혈에 치지 않는다
  const dmg = dealDamage(run, target, HIT.damage, crit ? DMG_STYLE.CRIT : (kind === KIND.PROC ? DMG_STYLE.PROC : DMG_STYLE.NORMAL));
  if (st.leechPct > 0) leech(run, (dmg < room ? dmg : room) * (kind === KIND.PROC ? BOOSTS.leech.procMult : 1));
  if (!(flags & NO_HIT_FX)) pushFx(run, crit ? FX.CRIT : FX.HIT, target.x, target.y + target.height * 0.5, target.z, 0, 0, 0, null);
  if (!(flags & NO_EVENTS)) {
    // L3는 치명타가 아닌 기본 공격도 센다. 그래서 기본 공격은 치명타 여부와 관계없이 onCrit을 부른다.
    if (crit || kind === KIND.BASIC) {
      setEv(run, target, kind, procCoef, crit, dmg);
      emit(run, 'onCrit', run.ev);
    }
    if (kind !== KIND.PROC) {
      setEv(run, target, kind, procCoef, crit, dmg);
      emit(run, 'onHit', run.ev);
    }
  }
  if (target.hp <= 0) killEnemy(run, target, chainNow);
  return dmg;
}

// 반경에 aoePct를 곱한다. 보스는 기절 면역. 맞은 수를 돌려준다.
export function explode(run, x, y, z, radius, coef, kind, procCoef, stun, chainDepth) {
  const lim = dyLimit;
  const ref = dyRef;
  dyLimit = 0;   // 처치 연쇄로 중첩되는 폭발에는 걸지 않는다. 일찍 반환해도 남지 않게 먼저 지운다.
  if (nest >= NEST_MAX) return 0;
  const r = radius * (1 + run.player.stats.aoePct / 100);
  pushFx(run, FX.EXPLODE, x, y, z, r, 0, 0, null);
  const buf = nest === 0 ? run.scratch.combat : EXTRA_BUFS[nest - 1];
  const savedChain = chainNow;
  nest++;
  chainNow = chainDepth;
  const n = queryEnemies(run, x, z, r, buf, true);
  let hit = 0;
  for (let i = 0; i < n; i++) {
    const e = buf[i];
    buf[i] = null;
    if (!e.alive) continue;
    if (lim > 0 && Math.abs(groundY(run, e.x, e.z) - ref) > lim) continue;
    playerHit(run, e, coef, kind, procCoef, 0);
    hit++;
    if (stun > 0 && !e.isBoss && e.alive && e.stunT < stun) e.stunT = stun;
  }
  chainNow = savedChain;
  nest--;
  return hit;
}

// 내리꽂기 충격파. explode와 같고, 적이 선 자리의 지면 높이가 착지 지면(gy)과 dyMax 넘게 다르면 맞지 않는다.
// 떠 있는 적도 발밑 지면으로 잰다. 높이 차 제한은 내리꽂기에만 둔다(스킬 설계 확인 필요 항목).
export function explodeDive(run, x, gy, z, radius, coef, procCoef, stun, dyMax) {
  dyLimit = dyMax;
  dyRef = gy;
  return explode(run, x, gy + 0.5, z, radius, coef, KIND.SKILL, procCoef, stun, 0);
}

// 공격력 대신 고정값. 치명타 판정과 종류 배수를 그대로 받는다.
export function flatDamage(run, target, amount, kind) {
  const atk = run.player.stats.atk;
  if (!(atk > 0)) return 0;
  return playerHit(run, target, amount / atk, kind, 0, 0);
}

// 같은 적에는 큰 값으로 덮어쓴다.
export function applyBurn(run, enemy, dps, time) {
  if (!enemy.alive) return;
  enemy.burnSeat = run.player.seat;
  if (enemy.burnT <= 0) {
    enemy.burnDps = dps;
    enemy.burnTickT = BURN_TICK;
    enemy.burnT = time;
    return;
  }
  if (dps > enemy.burnDps) enemy.burnDps = dps;
  if (time > enemy.burnT) enemy.burnT = time;
}

function removeShieldElite(run, enemy) {
  const list = run.shieldElites;
  const n = run.shieldEliteCount;
  for (let i = 0; i < n; i++) {
    if (list[i] !== enemy) continue;
    list[i] = list[n - 1];
    list[n - 1] = null;
    run.shieldEliteCount = n - 1;
    return;
  }
}

// 이미 죽은 적에게 다시 불러도 보상은 한 번만 준다.
export function killEnemy(run, enemy, chainDepth) {
  if (!enemy.alive) return;
  enemy.alive = false;
  enemy.hp = 0;
  const p = run.player;
  const st = p.stats;
  const isBoss = enemy.isBoss;
  const isElite = enemy.isElite;
  const ex = enemy.x, ey = enemy.y, ez = enemy.z;
  if (!isBoss) run.aliveCount--;
  const ps = run.players;
  for (let i = 0; i < ps.length; i++) if (ps[i].target === enemy) ps[i].target = null;
  if (isElite && enemy.variant === 'shield') removeShieldElite(run, enemy);
  run.stageKills++;
  run.totalKills++;

  const def = isBoss ? BOSSES[enemy.type] : ENEMIES[enemy.type];
  if (run.players.length > 1) coopKillRewards(run, enemy, def, isBoss, isElite, ex, ey, ez);
  else soloKillRewards(run, enemy, def, st, isBoss, isElite, ex, ey, ez);

  if (enemy.sealRef !== null) {
    if (enemy.sealRef.sealAlive > 0) enemy.sealRef.sealAlive--;
    enemy.sealRef = null;
  }

  if (isElite) {
    const ed = ELITES[enemy.variant];
    // 배수는 등급 피해 배수 x 시간 피해 배수이므로 정예 배수를 뺀다.
    const mult = enemy.dmg / (def.dmg * ed.dmgMult);
    if (enemy.variant === 'blaze') {
      spawnZone(run, OWNER.ENEMY, ZONE.ENEMY_FIRE, ex, ez, ex, ez, ed.deathFireRadius, ed.deathFireTime, ed.deathFireDps * mult);
    } else if (enemy.variant === 'frost') {
      spawnStrike(run, OWNER.ENEMY, STRIKE.ENEMY_AREA, ex, ez, ed.deathRadius, ed.deathDelay, 0, ed.deathDmg * mult, 0, 0);
    }
  }

  if (st.killHeal > 0) healPlayer(run, st.killHeal);

  const ev = run.ev;
  ev.target = enemy;
  ev.x = ex; ev.y = ey + enemy.height * 0.5; ev.z = ez;
  ev.kind = KIND.PROC; ev.procCoef = 0; ev.isCrit = false; ev.damage = 0;
  ev.chainDepth = chainDepth; ev.skill = ''; ev.extraShot = false;
  emit(run, 'onKill', ev);

  pushFx(run, FX.ENEMY_DIE, ex, ey, ez, enemy.radius, 0, 0, enemy.type);
}

// 솔로 처치 보상: 경험치, 섬광, 드롭 굴림
function soloKillRewards(run, enemy, def, st, isBoss, isElite, ex, ey, ez) {
  let xp = def.xp;
  let flux = isBoss ? BOSS_FLUX : def.flux;
  if (isElite) { xp *= ELITE_XP_MULT; flux *= ELITE_FLUX_MULT; }
  grantXp(run, xp);
  flux = Math.round(flux * (1 + st.fluxPct / 100));
  if (flux > 0) {
    run.player.flux += flux;
    pushFx(run, FX.FLUX, ex, ey, ez, flux, 0, 0, null);
  }

  if (isBoss) {
    run.beacon.bossDead = true;
    run.tally.bossKills++;   // 인양사 해금 조건(보스 처치 수). 죽은 판에서도 정산된다
    const count = run.mode ? run.mode.bossDrops(enemy.type) : def.drops;
    dropBoost(run, 'boss', ex, ez, count, 'high', null);
    dropLoot(run, 'boss', ex, ez, def.gear);
    if (!run.mode || run.mode.bossRelic(run)) rollScanner(run, 'boss', ex, ez);
  } else if (isElite) {
    if (run.rng.chance(GEAR_DROP.elite.chance)) dropLoot(run, 'elite', ex, ez, 1);
    if (run.relicRng.chance(BOOST_DROP.elite.chance)) dropBoost(run, 'elite', ex, ez, 1, 'plain', null);
    rollScanner(run, 'elite', ex, ez);
  } else {
    if (run.rng.chance(GEAR_DROP.enemy.chance)) dropLoot(run, 'enemy', ex, ez, 1);
    if (run.relicRng.chance(BOOST_DROP.enemy.chance)) dropBoost(run, 'enemy', ex, ez, 1, 'plain', null);
  }
}

// 협동 처치 보상(멀티플레이 설계 3.2). 경험치는 모든 자리가 적 경험치 x R을 받는다(쓰러진 사람도).
// 섬광은 모든 자리가 적 섬광 x R x 자기 섬광 획득 보정을 받는다. 드롭은 자리 순서대로 드롭 확률 x R을 굴리고 주인은 그 자리다.
// 보스는 R을 곱하지 않고 자리마다 전부 준다. 자리 비움은 섬광과 드롭 굴림을 받지 않는다. 끝나면 문맥은 처치한 자리다.
function coopKillRewards(run, enemy, def, isBoss, isElite, ex, ey, ez) {
  const killer = run.player.seat;
  const R = isBoss ? 1 : rewardR(run);
  let xp = def.xp;
  let flux0 = isBoss ? BOSS_FLUX : def.flux;
  if (isElite) { xp *= ELITE_XP_MULT; flux0 *= ELITE_FLUX_MULT; }
  if (isBoss) {
    run.beacon.bossDead = true;
    run.tally.bossKills++;
  }
  const ps = run.players;
  for (let i = 0; i < ps.length; i++) {
    const q = ps[i];
    if (q.left) continue;
    usePlayer(run, i);
    grantXp(run, xp * R);
    if (q.away) continue;
    const flux = Math.round(flux0 * R * (1 + q.stats.fluxPct / 100));
    if (flux > 0) {
      q.flux += flux;
      pushFx(run, FX.FLUX, ex, ey, ez, flux, 0, i, null);
    }
    if (isBoss) {
      const count = run.mode ? run.mode.bossDrops(enemy.type) : def.drops;
      dropBoost(run, 'boss', ex, ez, count, 'high', null);
      dropLoot(run, 'boss', ex, ez, def.gear);
      if (!run.mode || run.mode.bossRelic(run)) rollScanner(run, 'boss', ex, ez);
    } else if (isElite) {
      if (run.rng.chance(GEAR_DROP.elite.chance * R)) dropLoot(run, 'elite', ex, ez, 1);
      if (run.relicRng.chance(BOOST_DROP.elite.chance * R)) dropBoost(run, 'elite', ex, ez, 1, 'plain', null);
      rollScanner(run, 'elite', ex, ez, R);
    } else {
      if (run.rng.chance(GEAR_DROP.enemy.chance * R)) dropLoot(run, 'enemy', ex, ez, 1);
      if (run.relicRng.chance(BOOST_DROP.enemy.chance * R)) dropBoost(run, 'enemy', ex, ez, 1, 'plain', null);
    }
  }
  usePlayer(run, killer);
}

// 불사 심지: 체력이 0 이하로 떨어졌고 이번 스테이지에 쓸 횟수가 남았으면 체력 1로 버티고
// 2초 무적이 되며 주변에 공격력의 500%를 준다. 막았으면 참.
export function wickSave(run) {
  const p = run.player;
  if (p.hp > 0 || p.wickLeft <= 0) return false;
  const W = BOOSTS.wick;
  p.wickLeft--;
  p.hp = 1;
  p.invulnT = W.invuln;
  p.burnT = 0; p.burnDps = 0; p.burnTickT = 0.5; p.lavaT = 0;   // 화상이 무적이 끝난 뒤 다시 죽이지 않게 지운다
  pushFx(run, FX.WICK, p.x, p.y, p.z, W.radius, 0, 0, null);
  explode(run, p.x, p.y, p.z, W.radius, W.coef, KIND.PROC, 0, 0, 0);
  return true;
}

// 무적, god, 피해 경감, 정예 변형 효과(작열 화상, 서리 감속), onDamaged. 받은 피해를 돌려준다.
// source가 객체(적)이면 ev.target에 넣는다. variant는 정예 변형 이름이고 그 밖의 값은 무시한다.
export function damagePlayer(run, amount, source, variant) {
  const p = run.player;
  if (p.invulnT > 0 && p.hp > 0 && !run.debug.god) { p.blockN++; return 0; }   // 무적으로 막은 공격 수(노을의 칼춤 마무리가 읽는다)
  if (p.invulnT > 0 || run.debug.god || p.hp <= 0) return 0;
  const dmg = amount * (1 - p.stats.dr) * (1 - p.stats.dmgTakenPct / 100) * p.kitDmgTaken;   // 방어도 경감 뒤에 카드 경감, 인양사 패시브 배수를 곱한다
  p.hp -= dmg;
  const saved = wickSave(run);
  if (p.hp < 0) p.hp = 0;
  p.hurtFlashT = 0.2;
  // 심지가 터진 피해에는 작열과 서리를 걸지 않는다
  if (saved) variant = null;
  if (variant === 'blaze') {
    const ed = ELITES.blaze;
    if (p.burnT < ed.burnTime) p.burnT = ed.burnTime;
    const bd = dmg * ed.burnPct;
    if (bd > p.burnDps) p.burnDps = bd;
  } else if (variant === 'frost') {
    const ed = ELITES.frost;
    if (p.slowT < ed.slowTime) p.slowT = ed.slowTime;
    p.slowPct = ed.slowPct;
  }
  pushFx(run, FX.PLAYER_HURT, p.x, p.y, p.z, dmg, 0, 0, null);
  pushFx(run, FX.DMG_NUM, p.x, p.y + 1.8, p.z, dmg, DMG_STYLE.PLAYER, 0, null);
  const ev = run.ev;
  ev.target = source !== null && typeof source === 'object' ? source : null;
  ev.x = p.x; ev.y = p.y; ev.z = p.z;
  ev.kind = KIND.BASIC; ev.procCoef = 0; ev.isCrit = false; ev.damage = dmg;
  ev.chainDepth = 0; ev.skill = ''; ev.extraShot = false;
  emit(run, 'onDamaged', ev);
  return dmg;
}

export function healPlayer(run, amount) {
  const p = run.player;
  if (p.hp <= 0) return;
  const before = p.hp;
  const max = p.stats.maxHp;
  p.hp = before + amount > max ? max : before + amount;
  const got = p.hp - before;
  if (got > 0) pushFx(run, FX.HEAL, p.x, p.y, p.z, got, 0, 0, null);
}

// 드롭 풀이 가득이면 바로 가방에 넣는다.
export function spawnDrop(run, item, x, z) {
  const d = acquire(run.drops);
  if (d === null) {
    addToBag(run, item); // alloc-ok: 드롭
    return;
  }
  d.item = item;
  d.seat = run.player.seat;
  d.x = x; d.z = z;
  d.y = groundY(run, x, z);
  d.age = 0;
  pushFx(run, FX.ITEM_DROP, x, d.y, z, item.rarity, 0, 0, item);
}

// 탐사 신호기 굴림(무기 스킬 설계 3.3). 장비 드롭과 따로, 전용 난수로 굴려 전투 난수 순서를 바꾸지 않는다.
// mult는 협동 보상 계수 R이다(주지 않으면 1).
export function rollScanner(run, source, x, z, mult) {
  if (run.relicRng.chance(mult === undefined ? SCANNER_DROP[source] : SCANNER_DROP[source] * mult)) spawnDrop(run, BOOSTS.scanner.item, x, z);
}

// 강화 아이템이 이 인양사에게 쓸모 있는가(WEAPON_CLASS_DESIGN 2.4). 조건 칸이 없으면 참이다.
export function boostUsable(id, charId) {
  const B = BOOSTS[id];
  const ch = CHARACTERS[charId];
  if (B.needSkill !== undefined && ch.skills.indexOf(B.needSkill) < 0) return false;
  if (B.onlyChar !== undefined && B.onlyChar.indexOf(charId) < 0) return false;   // 인양사 전용(흡혈 송곳은 노을)
  if (B.needAir !== undefined && B.needAir.indexOf(ch.air) < 0) return false;
  return true;
}

// 강화 아이템 드롭(1.5). 첫째만 minTier('plain' 또는 'high')로 굴리고 나머지는 보통 굴림이다.
// category는 null 또는 'atk', 'def', 'util'. 전용 난수(run.relicRng)만 쓴다. 드롭 객체는 종류별 고정 객체다.
export function dropBoost(run, source, x, z, count, minTier, category) {
  for (let i = 0; i < count; i++) {
    let id = rollBoost(run.relicRng, i === 0 ? minTier : 'plain', category);
    // 쓸 수 없는 아이템(낙하 증폭기는 내리꽂기, 추진 연료통은 활공이나 체공이 필요)이 나오면 다시 굴린다(굴림 순서는 같은 시드, 같은 인양사에서 늘 같다).
    for (let k = 0; k < 16 && !boostUsable(id, run.player.charId); k++) id = rollBoost(run.relicRng, 'plain', category);
    spawnDrop(run, BOOSTS[id].item, x, z);
  }
}

// 장비 드롭. 장비 굴림은 run.rng를 쓴다. 무기는 출격한 인양사의 계열로만 나온다(WEAPON_CLASS_DESIGN 1.4). 계열은 난수를 쓰지 않는다.
// 세트는 출격한 인양사의 세트 표에서 고른다(SET_SKILL_DESIGN 4.1)
const DROP_OPTS = {}; // alloc-ok: 모듈 로드 때 한 번. 인양사 id -> rollDrop opts
for (const id of Object.keys(CHARACTERS)) {
  DROP_OPTS[id] = Object.freeze({ category: null, forceRarity: null, ilvl: null, weaponClass: CHARACTERS[id].weaponClass, charId: id }); // alloc-ok: 모듈 로드 때 한 번
}
export function dropLoot(run, source, x, z, count) {
  const findPct = run.player.stats.findPct;
  const opts = DROP_OPTS[run.player.charId];
  for (let i = 0; i < count; i++) {
    const item = rollDrop(run.rng, source, run.tier, findPct, run.qBonus, opts); // alloc-ok: 드롭
    spawnDrop(run, item, x, z);
  }
}

// 풀이 가득이면 null
export function spawnStrike(run, owner, kind, x, z, radius, delay, coef, dmg, procCoef, stun) {
  const s = acquire(run.strikes);
  if (s === null) return null;
  s.owner = owner; s.kind = kind;
  s.x = x; s.z = z; s.y = groundY(run, x, z);
  s.radius = radius; s.delay = delay; s.total = delay;
  s.coef = coef; s.dmg = dmg; s.procCoef = procCoef; s.stun = stun;
  s.variant = 0; s.chainIndex = 0;
  s.seat = run.player.seat;
  return s;
}

// 가득 차면 남은 시간이 가장 짧은 지대를 덮어쓴다.
export function spawnZone(run, owner, kind, ax, az, bx, bz, radius, time, dps) {
  const zones = run.zones;
  let z = acquire(zones);
  if (z === null) {
    z = zones[0];
    for (let i = 1; i < zones.length; i++) if (zones[i].t < z.t) z = zones[i];
    z.active = true;
  }
  z.owner = owner; z.kind = kind;
  z.ax = ax; z.az = az; z.bx = bx; z.bz = bz;
  z.radius = radius; z.t = time; z.dps = dps; z.tickT = ZONE_TICK;
  z.seat = run.player.seat;
  return z;
}

// 화상 틱, 기절, 감속, 피격 번쩍임, 보호막 재충전.
// @hot
function stepOne(run, e, dt) {
  if (e.hitFlashT > 0) e.hitFlashT = e.hitFlashT > dt ? e.hitFlashT - dt : 0;
  if (e.stunT > 0) e.stunT = e.stunT > dt ? e.stunT - dt : 0;
  if (e.slowT > 0) e.slowT = e.slowT > dt ? e.slowT - dt : 0;
  if (e.shieldMax > 0 && e.shield < e.shieldMax) {
    e.shieldRegenT -= dt;
    if (e.shieldRegenT <= 0) e.shield = e.shieldMax;
  }
  if (e.burnT > 0) {
    e.burnT -= dt;
    e.burnTickT -= dt;
    if (e.burnTickT <= 0 && e.despawnT <= 0) {
      e.burnTickT += BURN_TICK;
      if (run.players.length > 1) usePlayer(run, e.burnSeat);   // 화상 처치의 보상과 처치 효과는 화상을 건 자리 문맥이다
      dealDamage(run, e, e.burnDps * BURN_TICK, DMG_STYLE.PROC);
      if (e.hp <= 0) { killEnemy(run, e, 0); return; }
    }
    if (e.burnT <= 0) { e.burnT = 0; e.burnDps = 0; }
  }
}

export function stepEnemyStatus(run, dt) {
  const enemies = run.enemies;
  for (let i = 0; i < ENEMY_CAP; i++) {
    if (enemies[i].alive) stepOne(run, enemies[i], dt);
  }
  if (run.boss.alive) stepOne(run, run.boss, dt);
  if (run.players.length > 1) usePlayer(run, 0);
}
// @endhot
