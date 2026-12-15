// 적 생성과 행동, 적 탄환. 순수 모듈. 설계 3.7, 4.16, 기획 6.1, 7.1, 7.2.
// 피해는 combat.js의 damagePlayer로 처리한다. 보스는 bosses.js가 맡고 여기서는 건드리지 않는다.
import {
  ENEMY_CAP, ELITE_SCALE, COMPLETE_FADE_TIME, PLAYER_RADIUS, PLAY_HALF, FX, OWNER, GRAVITY,
  PAD_ENEMY_RADIUS, PAD_ENEMY_GAP, PAD_SHELL_STUN, PAD_MAX,
} from './constants.js';
import { ENEMIES, ELITES, ELITE_TYPES } from './data.js';
import { pushFx, usePlayer } from './state.js';
import { acquire, releaseAll } from './pool.js';
import { heightAt, resolveCollision, moveBody, slideBody, steepAt, padFlightFrom, fieldAt, FIELD } from './terrain.js';
import { straightWalkable, flowDir, flowDist, nearestWalkable } from './nav.js';
import { enemyHpScale, enemyDmgScale } from './runlogic.js';
import { damagePlayer, lineOfSight } from './combat.js';
import { hpMult, dmgMult, initTarget, retarget } from './coop.js';
import { matan2 } from './mathx.js';

// 플레이어 몸 중심 높이(발 기준). 탄과 조준이 이 높이를 향한다.
const BODY_Y = 1.0;
// 기절이 아닌 감속 상태일 때 이동 속도 배수(서리 변형의 감속 30%와 같다)
const SLOW_MULT = 0.7;
const SHOT_RADIUS = 0.4;
const SHOT_LIFE = 3;
const EYE_RANGE = 45;
const EYE_HIT_PAD = 0.25;
// 같은 종류끼리만 서로 밀어낸다(뜬눈은 공중이라 지상 적과 따로 센다)
const SEPARATE_RATE = 10;

// 돌등 상태
const SHELL_WALK = 0;
const SHELL_WINDUP = 1;
const SHELL_CHARGE = 2;
const SHELL_RECOVER = 3;
// 뜬눈 상태
const EYE_ORBIT = 0;
const EYE_BURST = 1;
// 씨앗폭 상태
const SEED_ROLL = 0;
const SEED_FUSE = 1;

const OUT = { x: 0, z: 0 };
const MB = { x: 0, z: 0, blocked: false, fall: false };   // moveBody 출력
const FD = { x: 0, z: 0, link: -1 };                         // flowDir 출력
const SL = { x: 0, z: 0 };                                 // slideBody 출력
const FL = { x: 0, y: 0, z: 0 };                           // padFlightFrom 출력

const FALL_START = 0.01;       // 떨어지기 시작하는 초속(fallV는 음수가 낙하)
const EYE_FOLLOW = 10;         // 뜬눈이 지면 높이를 따라가는 속도(m/s)
const LOS_REPATH = 2;          // 침꾼이 이 시간 시야가 막히면 흐름장으로 돌아간다
const STUCK_WINDOW = 2;        // 끼임 판정 창(초)
const STUCK_MOVE = 0.5;        // 창 동안 이만큼도 못 움직이면 끼임
const NAV_STEP = 2.5;          // 끼임 때 옮길 길찾기 칸 크기
let dropOk = false;     // 흐름장을 따라 걷는 동안만 참. 흐름장이 내려가라고 할 때만 절벽에서 뛰어내린다
const DETOUR_RATIO = 1.4;      // 걷는 거리가 직선의 이 배수(+DETOUR_PAD m)를 넘으면 직진 판정이 통과해도 흐름장을 따른다
const DETOUR_PAD = 4;
const STRAIGHT_NEAR = 12;      // 이 거리 안에서만 직진을 쓴다(nav의 직선 검사 범위와 같다)

function variantIndex(v) {
  if (v === 'blaze') return 1;
  if (v === 'frost') return 2;
  if (v === 'shield') return 3;
  return 0;
}

function groundY(run, x, z) {
  return run.layout ? heightAt(run.layout, x, z) : 0;
}

// 재사용 레코드의 모든 필드를 다시 쓴다. serial을 올려 view가 바뀐 개체를 알게 한다.
function initEnemy(run, e, type, x, z, variant) {
  const def = ENEMIES[type];
  const p = run.player;
  const rng = run.rng;
  const elite = variant !== null && variant !== undefined;
  const ed = elite ? ELITES[variant] : null;
  const scale = elite ? ELITE_SCALE : 1;
  let hpScale = enemyHpScale(run.tier, run.threat) * (elite ? ed.hpMult : 1);
  let dmgScale = enemyDmgScale(run.tier, run.threat) * (elite ? ed.dmgMult : 1);
  if (run.players.length > 1) { hpScale *= hpMult(run); dmgScale *= dmgMult(run); }   // 인원수 배율(멀티플레이 설계 3.1). 생성 순간의 n
  e.alive = true;
  e.serial++;
  e.type = type;
  e.isBoss = false;
  e.isElite = elite;
  e.variant = elite ? variant : null;
  e.x = x; e.z = z;
  e.y = groundY(run, x, z) + (type === 'eye' ? def.hover : 0);
  e.vx = 0; e.vz = 0;
  e.stuckT = 0; e.stuckX = x; e.stuckZ = z; e.stuckN = 0; e.fallV = 0; e.losT = 0;
  e.flightT = 0; e.flightPad = -1;
  e.yaw = matan2(p.x - x, p.z - z);
  e.radius = def.radius * scale;
  e.height = def.height * scale;
  e.scale = scale;
  e.maxHp = def.hp * hpScale;
  e.hp = e.maxHp;
  e.shieldMax = elite && variant === 'shield' ? e.maxHp * ed.shieldPct : 0;
  e.shield = e.shieldMax;
  e.shieldRegenT = 0;
  e.dmg = def.dmg * dmgScale;
  e.speed = def.speed;
  const base = def.interval !== undefined ? def.interval : 1;
  e.ai = 0; e.aiT = 0;
  e.attackT = rng.range(0.3 * base, base);
  e.burstLeft = 0;
  e.tele = 0; e.teleKind = 0;
  e.aimX = 0; e.aimY = 0; e.aimZ = 0;
  e.stunT = 0; e.slowT = 0; e.burnT = 0; e.burnDps = 0; e.burnTickT = 0; e.markT = 0;
  e.hitFlashT = 0; e.despawnT = 0;
  e.sealRef = null;
  e.orbitDir = rng.chance(0.5) ? 1 : -1;
  // 돌등은 patternT를 돌진 대기시간으로 쓴다
  e.pattern = 0;
  e.patternT = type === 'shell' ? rng.range(1, def.chargeCd) : 0;
  e.patternStep = 0;
  e.phase2 = false; e.summoned = false; e.fixedC = 1; e.enhanced = false;
  for (let i = 0; i < e.beams.length; i++) {
    const b = e.beams[i];
    b.active = false; b.warn = false; b.angle = 0; b.speed = 0; b.hitT = 0;
  }
  e.orbAngle = 0;
  if (run.players.length > 1) initTarget(run, e);
  run.aliveCount++;
  if (elite && variant === 'shield' && run.shieldEliteCount < ENEMY_CAP) {
    run.shieldElites[run.shieldEliteCount++] = e;
  }
  pushFx(run, FX.SPAWN, x, e.y, z, 0, 0, 0, null);
}

function removeShieldElite(run, e) {
  const list = run.shieldElites;
  const n = run.shieldEliteCount;
  for (let i = 0; i < n; i++) {
    if (list[i] !== e) continue;
    list[i] = list[n - 1];
    list[n - 1] = null;
    run.shieldEliteCount = n - 1;
    return;
  }
}

// 보상 없이 지운다(사라짐, 자폭, 강제 생성으로 밀려남). 봉인함 수는 combat.killEnemy만 줄이므로 연결만 끊는다.
function removeEnemy(run, e) {
  if (!e.alive) return;
  e.alive = false;
  run.aliveCount--;
  const ps = run.players;
  for (let i = 0; i < ps.length; i++) if (ps[i].target === e) ps[i].target = null;
  if (e.isElite && e.variant === 'shield') removeShieldElite(run, e);
  e.sealRef = null;
}

export function spawnEnemy(run, type, x, z, variant) {
  const enemies = run.enemies;
  for (let i = 0; i < ENEMY_CAP; i++) {
    if (!enemies[i].alive) {
      initEnemy(run, enemies[i], type, x, z, variant);
      return enemies[i];
    }
  }
  return null;
}

// 빈 칸이 없으면 플레이어에게서 가장 먼 일반 적을 지우고 쓴다. 일반 적이 없으면 가장 먼 정예를 쓴다. 봉인함에 묶인 적은 밀어내지 않는다.
export function forceSpawn(run, type, x, z, variant) {
  const e = spawnEnemy(run, type, x, z, variant);
  if (e !== null) return e;
  const p = run.player;
  const enemies = run.enemies;
  let far = null;
  let farD = -1;
  for (let pass = 0; pass < 2 && far === null; pass++) {
    for (let i = 0; i < ENEMY_CAP; i++) {
      const c = enemies[i];
      if (!c.alive || c.sealRef !== null || (pass === 0 && c.isElite)) continue;
      const dx = c.x - p.x;
      const dz = c.z - p.z;
      const d = dx * dx + dz * dz;
      if (d > farD) { farD = d; far = c; }
    }
  }
  if (far === null) return null;
  removeEnemy(run, far);
  initEnemy(run, far, type, x, z, variant);
  return far;
}

function releaseEnemyOwned(pool) {
  for (let i = 0; i < pool.length; i++) {
    if (pool[i].active && pool[i].owner === OWNER.ENEMY) pool[i].active = false;
  }
}

// 깊이 완료 때 모든 적을 서서히 지운다. 날아가는 적 탄과 적이 만든 낙하, 장판도 끈다.
export function fadeAllEnemies(run) {
  const enemies = run.enemies;
  for (let i = 0; i < ENEMY_CAP; i++) {
    const e = enemies[i];
    if (e.alive && e.despawnT <= 0) e.despawnT = COMPLETE_FADE_TIME;
  }
  releaseAll(run.enemyShots);
  releaseEnemyOwned(run.strikes);
  releaseEnemyOwned(run.zones);
}

// @hot
function face(e, dx, dz) {
  e.yaw = matan2(-dx, -dz);
}

// 몸 하나를 (vx, vz)로 dt만큼 옮긴다. 가파른 면 규칙은 플레이어와 같다(moveBody). 막히면 참.
function stepBody(run, e, dt) {
  const layout = run.layout;
  const nx = e.x + e.vx * dt;
  const nz = e.z + e.vz * dt;
  if (!layout || e.type === 'eye') {
    e.x = nx;
    e.z = nz;
    return false;
  }
  // 흐름장을 따를 때만 절벽에서 뛰어내린다. 그 밖에는 가장자리에서 멈춘다.
  moveBody(layout, e.x, e.z, e.y, nx, nz, e.fallV === 0, MB, !dropOk);
  e.x = MB.x;
  e.z = MB.z;
  if (MB.fall && e.fallV === 0) e.fallV = -FALL_START;
  return MB.blocked;
}

function moveDir(run, e, ux, uz, speed, dt) {
  let s = e.slowT > 0 ? speed * SLOW_MULT : speed;
  // 순풍 물길, 깊은 눈(테마 설계 3.6): 지상 적도 구역 안에서 빨라지거나 느려진다. 뜬눈은 제외
  if (e.type !== 'eye' && run.layout && run.stageDef && run.layout.fields !== undefined) {
    const fk = fieldAt(run.layout, e.x, e.z);
    if (fk === FIELD.tailwind || fk === FIELD.drift) s *= 1 + run.stageDef.gimmick.movePct / 100;
  }
  e.vx = ux * s;
  e.vz = uz * s;
  return stepBody(run, e, dt);
}

// 플레이어 쪽으로 간다. 직진이 막혀 있으면 흐름장의 다음 칸 쪽으로 간다(지형 설계 6.4).
function approach(run, e, ux, uz, speed, dt) {
  const layout = run.layout;
  if (layout) {
    const p = run.player;
    const dx = p.x - e.x;
    const dz = p.z - e.z;
    // 직선 검사는 12 m까지만 보므로, 그보다 멀면 흐름장을 따른다
    const straight = dx * dx + dz * dz <= STRAIGHT_NEAR * STRAIGHT_NEAR
      && straightWalkable(layout, e.x, e.z, p.x, p.z)
      && flowDist(layout, run.player.nav, e.x, e.z) <= Math.sqrt(dx * dx + dz * dz) * DETOUR_RATIO + DETOUR_PAD;
    if (straight) {
      const sx = e.x;
      const sz = e.z;
      if (!moveDir(run, e, ux, uz, speed, dt)) return;
      // 직진이 막혔다(절벽 가장자리 등). 옆으로 미끄러진 만큼을 되돌리고 흐름장 쪽으로 한 번만 간다.
      e.x = sx;
      e.z = sz;
    }
    if (flowDir(layout, run.player.nav, e.x, e.z, FD)) {
      // 흐름장이 부양구 연결을 고르고 부양구 중심 1 m 안이면 솟는다. 아래 목표를 쫓는 적은 연결을 고르지 않으므로 날지 않는다.
      if (FD.link >= 0 && e.type !== 'eye' && tryLaunch(run, e, FD.link)) return;
      ux = FD.x;
      uz = FD.z;
      dropOk = true;
    }
  }
  moveDir(run, e, ux, uz, speed, dt);
  dropOk = false;
}

// 부양구 idx의 중심 1 m 안이고 그 부양구가 0.5초 안에 쓰이지 않았으면 적을 솟게 한다.
function tryLaunch(run, e, idx) {
  const pad = run.layout.pads[idx];
  const dx = e.x - pad.x;
  const dz = e.z - pad.z;
  if (dx * dx + dz * dz > PAD_ENEMY_RADIUS * PAD_ENEMY_RADIUS) return false;
  if (run.padCd[idx] > 0) return false;
  run.padCd[idx] = PAD_ENEMY_GAP;
  e.flightPad = idx;
  e.flightT = 0;
  e.flightX0 = e.x; e.flightY0 = e.y; e.flightZ0 = e.z;
  e.vx = 0; e.vz = 0;
  e.fallV = 0;
  e.tele = 0; e.teleKind = 0;
  pushFx(run, FX.PAD_LAUNCH, pad.x, pad.y, pad.z, pad.h, 0, 0, null);
  return true;
}

// 비행 중인 적: 포물선으로 옮기고 닿으면 선다. 돌등은 착지 뒤 경직한다.
function stepFlight(run, e, dt) {
  const pad = run.layout.pads[e.flightPad];
  e.flightT += dt;
  e.vx = 0; e.vz = 0;
  if (e.flightT < pad.time) {
    padFlightFrom(pad, e.flightX0, e.flightY0, e.flightZ0, e.flightT, FL);
    e.x = FL.x; e.y = FL.y; e.z = FL.z;
    return;
  }
  e.x = pad.lx;
  e.z = pad.lz;
  e.y = groundY(run, e.x, e.z);
  e.flightPad = -1;
  e.flightT = 0;
  e.fallV = 0;
  e.stuckT = 0; e.stuckX = e.x; e.stuckZ = e.z; e.stuckN = 0;
  if (e.type === 'shell') {
    // 돌등은 착지 뒤 1초 굳는다(돌진 뒤 회복 상태를 쓴다. 이 시간에는 움직이지도 돌진하지도 않는다)
    e.ai = SHELL_RECOVER;
    e.aiT = PAD_SHELL_STUN;
    e.burstLeft = 0;
  }
  pushFx(run, FX.LAND, e.x, e.y, e.z, 0, 0, 0, null);
}

function halt(e) {
  e.vx = 0;
  e.vz = 0;
}

function fireShot(run, e, speed) {
  const s = acquire(run.enemyShots);
  if (s === null) return false;
  const p = run.player;
  const sy = e.y + e.height * 0.8;
  let dx = p.x - e.x;
  let dy = p.y + BODY_Y - sy;
  let dz = p.z - e.z;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
  dx /= len; dy /= len; dz /= len;
  s.x = e.x; s.y = sy; s.z = e.z;
  s.vx = dx * speed; s.vy = dy * speed; s.vz = dz * speed;
  s.life = SHOT_LIFE;
  s.dmg = e.dmg;
  s.radius = SHOT_RADIUS;
  s.variant = variantIndex(e.variant);
  pushFx(run, FX.ENEMY_SHOT, e.x, sy, e.z, 0, 0, 0, null);
  return true;
}

function stepCrack(run, e, def, dt, d, ux, uz) {
  if (d > def.range * 0.8) approach(run, e, ux, uz, e.speed, dt); else halt(e);
  if (d <= def.range + PLAYER_RADIUS && e.attackT <= 0) {
    damagePlayer(run, e.dmg, e, e.variant);
    e.attackT = def.interval;
  }
}

function stepSpitter(run, e, def, dt, d, ux, uz) {
  // 시야가 막히면 쏘지 못한다. 2초 넘게 막히면 거리 두기를 멈추고 흐름장으로 돌아 들어간다.
  const p = run.player;
  const sy = e.y + e.height * 0.8;
  const los = lineOfSight(run, e.x, sy, e.z, p.x, p.y + BODY_Y, p.z);
  if (los) e.losT = 0; else e.losT += dt;
  // 사거리는 3차원 거리로 잰다(수직 설계 3장). 높이 차가 커서 못 쏘는 자리면 거리를 둔 채 있지 않고 다가가 부양구를 찾는다.
  const dy = p.y + BODY_Y - sy;
  const d3 = Math.sqrt(d * d + dy * dy);
  if (!los && e.losT > LOS_REPATH) approach(run, e, ux, uz, e.speed, dt);
  else if (!los && d <= def.keepMax && d3 <= def.keepMax + 4) halt(e);   // 시야가 막힌 채 물러나거나 돌아도 소용없다. 서서 기다리다 LOS_REPATH 뒤 흐름장으로 간다
  else if (d < def.keepMin) moveDir(run, e, -ux, -uz, e.speed, dt);
  else if (d > def.keepMax || d3 > def.keepMax + 4) approach(run, e, ux, uz, e.speed, dt);
  else moveDir(run, e, -uz * e.orbitDir, ux * e.orbitDir, e.speed * 0.5, dt);
  if (los && e.attackT <= 0 && d3 <= def.keepMax + 4) {
    if (fireShot(run, e, def.shotSpeed)) e.attackT = def.interval; else e.attackT = 0.2;
  }
}

function stepShell(run, e, def, dt, d, ux, uz) {
  const p = run.player;
  if (e.ai === SHELL_WALK) {
    if (e.patternT > 0) e.patternT -= dt;
    // 돌진은 걷는 길이 직선과 비슷할 때만 건다. 층이 다르면 절벽 아래로 떨어져 한참 돌아오게 된다.
    if (e.patternT <= 0 && d >= def.chargeMin && d <= def.chargeMax
      && (!run.layout || flowDist(run.layout, run.player.nav, e.x, e.z) <= d * DETOUR_RATIO + DETOUR_PAD)) {
      e.ai = SHELL_WINDUP;
      e.aiT = def.windup;
      e.tele = 0; e.teleKind = 1;
      halt(e);
      return;
    }
    if (d > def.range * 0.8) approach(run, e, ux, uz, e.speed, dt); else halt(e);
    if (d <= def.range + PLAYER_RADIUS && e.attackT <= 0) {
      damagePlayer(run, e.dmg, e, e.variant);
      e.attackT = def.interval;
    }
  } else if (e.ai === SHELL_WINDUP) {
    halt(e);
    e.aiT -= dt;
    e.tele = 1 - (e.aiT > 0 ? e.aiT : 0) / def.windup;
    if (e.aiT <= 0) {
      e.ai = SHELL_CHARGE;
      e.aiT = def.chargeTime;
      e.tele = 0; e.teleKind = 0;
      e.burstLeft = 0;
      e.vx = ux * def.chargeSpeed;
      e.vz = uz * def.chargeSpeed;
    }
  } else if (e.ai === SHELL_CHARGE) {
    // 벽(오르막 가파른 면)에 닿으면 돌진을 끝낸다
    // 층 높이가 7 m라 돌진이 절벽 밑으로 떨어지면 한참 돌아와야 한다. 가장자리에서 멈춘다.
    const hitWall = stepBody(run, e, dt);
    e.aiT -= dt;
    if (hitWall) e.aiT = 0;
    if (e.burstLeft === 0) {
      const dx = p.x - e.x;
      const dz = p.z - e.z;
      const r = e.radius + PLAYER_RADIUS + 0.3;
      if (dx * dx + dz * dz <= r * r) {
        damagePlayer(run, e.dmg * (def.chargeDmg / def.dmg), e, e.variant);
        e.burstLeft = 1;
      }
    }
    if (e.aiT <= 0) {
      e.ai = SHELL_RECOVER;
      e.aiT = def.recover;
      e.burstLeft = 0;
      e.patternT = def.chargeCd;
      halt(e);
    }
  } else {
    halt(e);
    e.aiT -= dt;
    if (e.aiT <= 0) e.ai = SHELL_WALK;
  }
}

// 발사 순간 조준 방향을 고정하고, 그 직선이 플레이어 몸을 지나가면 맞는다(즉시 명중, 옆으로 빼면 피한다).
function eyeShoot(run, e, def) {
  const p = run.player;
  const ox = e.x;
  const oy = e.y + e.height * 0.5;
  const oz = e.z;
  const tx = p.x;
  const ty = p.y + BODY_Y;
  const tz = p.z;
  let dx = e.aimX - ox;
  let dy = e.aimY - oy;
  let dz = e.aimZ - oz;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
  dx /= len; dy /= len; dz /= len;
  pushFx(run, FX.ENEMY_SHOT, ox, oy, oz, 0, 0, 0, null);
  const px = tx - ox;
  const py = ty - oy;
  const pz = tz - oz;
  const along = px * dx + py * dy + pz * dz;
  if (along < 0 || along > EYE_RANGE) return;
  const cx = px - dx * along;
  const cy = py - dy * along;
  const cz = pz - dz * along;
  const pad = PLAYER_RADIUS + EYE_HIT_PAD;
  if (cx * cx + cy * cy + cz * cz > pad * pad) return;
  if (!lineOfSight(run, ox, oy, oz, tx, ty, tz)) return;
  damagePlayer(run, e.dmg, e, e.variant);
}

function stepEye(run, e, def, dt, d, ux, uz) {
  const p = run.player;
  // 반경 orbit을 유지하며 플레이어 주변을 돈다
  let radial = (d - def.orbit) / 4;
  radial = radial < -1 ? -1 : radial > 1 ? 1 : radial;
  let vx = ux * radial - uz * e.orbitDir;
  let vz = uz * radial + ux * e.orbitDir;
  const vl = Math.sqrt(vx * vx + vz * vz) || 1;
  vx /= vl; vz /= vl;
  moveDir(run, e, vx, vz, e.speed, dt);
  if (e.ai === EYE_ORBIT) {
    e.aimX = p.x; e.aimY = p.y + BODY_Y; e.aimZ = p.z;
    if (e.attackT <= def.aimTime) {
      e.teleKind = 2;
      e.tele = 1 - (e.attackT > 0 ? e.attackT : 0) / def.aimTime;
    }
    // 사거리는 3차원 거리다. 탑 위의 플레이어는 멀리서 쏘이지 않는다.
    const edy = p.y + BODY_Y - (e.y + e.height * 0.5);
    if (e.attackT <= 0 && d * d + edy * edy <= EYE_RANGE * EYE_RANGE) {
      e.ai = EYE_BURST;
      e.burstLeft = def.burst;
      e.aiT = 0;
      e.tele = 1;
    }
  }
  if (e.ai === EYE_BURST) {
    e.aiT -= dt;
    if (e.aiT <= 0) {
      eyeShoot(run, e, def);
      e.burstLeft--;
      e.aiT = def.burstGap;
      if (e.burstLeft <= 0) {
        e.ai = EYE_ORBIT;
        e.attackT = def.interval;
        e.tele = 0; e.teleKind = 0;
      }
    }
  }
}

function stepSeed(run, e, def, dt, d, ux, uz) {
  if (e.ai === SEED_ROLL) {
    approach(run, e, ux, uz, e.speed, dt);
    if (d <= def.trigger) {
      e.ai = SEED_FUSE;
      e.aiT = def.fuse;
      e.tele = 0; e.teleKind = 3;
      halt(e);
    }
    return;
  }
  halt(e);
  e.aiT -= dt;
  e.tele = 1 - (e.aiT > 0 ? e.aiT : 0) / def.fuse;
  if (e.aiT > 0) return;
  const p = run.player;
  const r = def.blast + PLAYER_RADIUS;
  const dx = p.x - e.x;
  const dz = p.z - e.z;
  pushFx(run, FX.EXPLODE, e.x, e.y, e.z, def.blast, 1, 0, null);
  if (run.players.length > 1) {
    // 협동: 폭발 반경 안의 모든 자리가 맞는다. 문맥은 표적 자리로 되돌린다
    const ps = run.players;
    const me = p.seat;
    for (let k = 0; k < ps.length; k++) {
      const q = ps[k];
      const qx = q.x - e.x;
      const qz = q.z - e.z;
      if (qx * qx + qz * qz > r * r) continue;
      usePlayer(run, k);
      damagePlayer(run, e.dmg, e, e.variant);
    }
    usePlayer(run, me);
  } else if (dx * dx + dz * dz <= r * r) damagePlayer(run, e.dmg, e, e.variant);
  removeEnemy(run, e);
}

function stepOne(run, e, dt) {
  const p = run.player;
  if (e.despawnT > 0) {
    halt(e);
    e.despawnT -= dt;
    if (e.despawnT <= 0) removeEnemy(run, e);
    return;
  }
  if (e.flightPad >= 0) { stepFlight(run, e, dt); return; }
  if (e.stunT > 0) { halt(e); return; }
  if (e.attackT > 0) e.attackT -= dt;
  const dx = p.x - e.x;
  const dz = p.z - e.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  const ux = d > 1e-6 ? dx / d : 0;
  const uz = d > 1e-6 ? dz / d : 1;
  // 돌진 중과 도화선 중에는 방향을 바꾸지 않는다
  if (!(e.type === 'shell' && e.ai === SHELL_CHARGE) && !(e.type === 'seed' && e.ai === SEED_FUSE)) face(e, ux, uz);
  const def = ENEMIES[e.type];
  const t = e.type;
  if (t === 'crack') stepCrack(run, e, def, dt, d, ux, uz);
  else if (t === 'spitter') stepSpitter(run, e, def, dt, d, ux, uz);
  else if (t === 'shell') stepShell(run, e, def, dt, d, ux, uz);
  else if (t === 'eye') stepEye(run, e, def, dt, d, ux, uz);
  else if (t === 'seed') stepSeed(run, e, def, dt, d, ux, uz);
  checkStuck(run, e, dt);
}

// 끼임 방지(지형 설계 6.4): 움직이려는데 2초 동안 0.5 m도 못 가면 흐름장의 다음 칸으로 옮긴다.
// 창이 두 번 이어서 실패하면 stuckN이 2 이상이 되고, spawner가 다시 배치한다.
function checkStuck(run, e, dt) {
  const layout = run.layout;
  if (!layout || e.type === 'eye' || e.fallV < 0 || !e.alive || e.vx * e.vx + e.vz * e.vz < 0.01) {
    e.stuckT = 0;
    e.stuckX = e.x;
    e.stuckZ = e.z;
    return;
  }
  e.stuckT += dt;
  if (e.stuckT < STUCK_WINDOW) return;
  const dx = e.x - e.stuckX;
  const dz = e.z - e.stuckZ;
  e.stuckT = 0;
  e.stuckX = e.x;
  e.stuckZ = e.z;
  if (dx * dx + dz * dz >= STUCK_MOVE * STUCK_MOVE) { e.stuckN = 0; return; }
  e.stuckN++;
  if (flowDir(layout, run.player.nav, e.x, e.z, FD) && nearestWalkable(layout, e.x + FD.x * NAV_STEP, e.z + FD.z * NAV_STEP, OUT)) {
    e.x = OUT.x;
    e.z = OUT.z;
    e.stuckX = e.x;
    e.stuckZ = e.z;
  }
}

// 같은 층(지상끼리, 공중끼리)의 겹친 적을 서로 민다. O(n²).
function separate(run, dt) {
  const enemies = run.enemies;
  const layout = run.layout;
  const k = Math.min(1, SEPARATE_RATE * dt) * 0.5;
  for (let i = 0; i < ENEMY_CAP; i++) {
    const a = enemies[i];
    if (!a.alive || a.despawnT > 0) continue;
    for (let j = i + 1; j < ENEMY_CAP; j++) {
      const b = enemies[j];
      if (!b.alive || b.despawnT > 0) continue;
      if (a.flightPad >= 0 || b.flightPad >= 0) continue;
      if ((a.type === 'eye') !== (b.type === 'eye')) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const min = a.radius + b.radius;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2);
      let nx = 1;
      let nz = 0;
      if (d > 1e-4) { nx = dx / d; nz = dz / d; }
      const push = (min - d) * k;
      const ax = a.x;
      const az = a.z;
      const bx = b.x;
      const bz = b.z;
      a.x -= nx * push; a.z -= nz * push;
      b.x += nx * push; b.z += nz * push;
      // 밀린 뒤에도 벽 판정을 지킨다. 오르막 가파른 면으로 밀린 이동은 취소한다.
      if (layout) {
        if (a.type !== 'eye') {
          moveBody(layout, ax, az, a.y, a.x, a.z, a.fallV === 0, MB);
          if (MB.blocked || MB.fall) { a.x = ax; a.z = az; }
        }
        if (b.type !== 'eye') {
          moveBody(layout, bx, bz, b.y, b.x, b.z, b.fallV === 0, MB);
          if (MB.blocked || MB.fall) { b.x = bx; b.z = bz; }
        }
      }
    }
  }
}

// 지형 충돌, 높이, 차폐 목록을 정리한다.
function settle(run, dt) {
  const enemies = run.enemies;
  const layout = run.layout;
  let shields = 0;
  for (let i = 0; i < ENEMY_CAP; i++) {
    const e = enemies[i];
    if (!e.alive) continue;
    if (e.type === 'eye') {
      const lim = PLAY_HALF - e.radius;
      e.x = e.x < -lim ? -lim : e.x > lim ? lim : e.x;
      e.z = e.z < -lim ? -lim : e.z > lim ? lim : e.z;
      // 뜬눈은 지면 높이를 부드럽게 따라간다(절벽 앞에서 순간 이동하지 않는다)
      const want = groundY(run, e.x, e.z) + ENEMIES.eye.hover;
      const step = EYE_FOLLOW * dt;
      e.y = e.y < want - step ? e.y + step : e.y > want + step ? e.y - step : want;
    } else if (e.flightPad >= 0) {
      // 비행 중에는 지형 규칙을 건너뛴다(stepFlight가 위치를 정한다)
    } else if (layout) {
      if (e.fallV === 0 && steepAt(layout, e.x, e.z)) {
        // 가파른 면 위에 서 있으면 미끄러진다
        slideBody(layout, e.x, e.z, dt, SL);
        e.x = SL.x; e.z = SL.z;
      }
      resolveCollision(layout, e.x, e.z, e.radius, OUT);
      e.x = OUT.x; e.z = OUT.z;
      const g = heightAt(layout, e.x, e.z);
      if (e.fallV < 0) {
        // 높이는 순간 이동하지 않고 중력으로 떨어진다. 피해는 없다.
        e.fallV -= GRAVITY * dt;
        e.y += e.fallV * dt;
        if (e.y <= g) { e.y = g; e.fallV = 0; }
      } else {
        e.y = g;
      }
    }
    if (e.isElite && e.variant === 'shield' && e.despawnT <= 0) run.shieldElites[shields++] = e;
  }
  const old = run.shieldEliteCount;
  for (let i = shields; i < old; i++) run.shieldElites[i] = null;
  run.shieldEliteCount = shields;
}

export function stepEnemies(run, dt) {
  const enemies = run.enemies;
  const cd = run.padCd;
  for (let i = 0; i < PAD_MAX; i++) if (cd[i] > 0) cd[i] -= dt;
  const multi = run.players.length > 1;
  for (let i = 0; i < ENEMY_CAP; i++) {
    const e = enemies[i];
    if (!e.alive) continue;
    if (multi) { retarget(run, e); usePlayer(run, e.tgt); }   // 적 코드의 run.player는 "내 표적"이다(멀티플레이 설계 4.1, 4.4)
    stepOne(run, e, dt);
  }
  if (multi) usePlayer(run, 0);
  separate(run, dt);
  settle(run, dt);
}

// 적 탄은 모든 자리와 부딪힌다. 자리 순서로 먼저 맞은 한 명만 맞는다. 끝나면 문맥은 자리 0이다.
export function stepEnemyShots(run, dt) {
  const shots = run.enemyShots;
  const players = run.players;
  const layout = run.layout;
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i];
    if (!s.active) continue;
    const px = s.x;
    const py = s.y;
    const pz = s.z;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.z += s.vz * dt;
    s.life -= dt;
    if (s.life <= 0) { s.active = false; continue; }
    if (layout && !lineOfSight(run, px, py, pz, s.x, s.y, s.z)) { s.active = false; continue; }
    for (let k = 0; k < players.length; k++) {
      const p = players[k];
      if (p.invulnT > 0 || p.hp <= 0) continue;
      const dx = s.x - p.x;
      const dy = s.y - (p.y + BODY_Y);
      const dz = s.z - p.z;
      const r = s.radius + PLAYER_RADIUS;
      if (dx * dx + dy * dy + dz * dz <= r * r) {
        if (players.length > 1) usePlayer(run, k);
        damagePlayer(run, s.dmg, null, s.variant > 0 ? ELITE_TYPES[s.variant - 1] : null);
        s.active = false;
        break;
      }
    }
  }
  if (players.length > 1) usePlayer(run, 0);
}
// @endhot
