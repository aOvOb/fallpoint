// 적 무리 생성과 이탈한 적 재배치. 순수 모듈. 설계 4.17, 기획 6.1, 7.1.
// 무리 구성원은 enemies.js의 spawnEnemy로 만든다(spawner는 enemies 위 층, 설계 1.3).
import {
  ENEMY_CAP, SPAWN_TICK, SPAWN_DIST_MIN, SPAWN_DIST_MAX, SPAWN_TRIES, LEASH_DIST,
  PLAY_HALF, PHASE, FX, NAV_SPAWN_MAX, NAV_LEASH, EYE_CAP_BOSS,
} from './constants.js';
import { ENEMIES, ENEMY_TYPES, ELITE_TYPES } from './data.js';
import { pushFx, usePlayer } from './state.js';
import { heightAt, resolveCollision } from './terrain.js';
import { flowDist, nearestWalkable } from './nav.js';
import { targetEnemyCount, eliteChance } from './runlogic.js';
import { spawnEnemy } from './enemies.js';
import { COOP_HALF_FOV_H, countMult, nearestStanding, standing } from './coop.js';
import { mcos, msin } from './mathx.js';

const PACK_SPREAD = 2.5;
const EYE_REROLLS = 4;
const FOV_PAD = 0.2;
const OUT = { x: 0, z: 0 };
const POINT = { x: 0, z: 0 };
const WALK = { x: 0, z: 0 };

// 탑 윗면(수직 설계 3장)에는 적을 만들지 않는다
function onTower(layout, x, z) {
  const towers = layout.towers;
  if (towers === undefined) return false;
  for (let i = 0; i < towers.length; i++) {
    const t = towers[i];
    const dx = x - t.x;
    const dz = z - t.z;
    if (dx * dx + dz * dz <= t.r * t.r) return true;
  }
  return false;
}

function groundY(run, x, z) {
  return run.layout ? heightAt(run.layout, x, z) : 0;
}

// 후보 점 (x, z)를 지형 충돌과 이동 범위에 맞춘다. 결과는 OUT.
function fitPoint(run, x, z) {
  if (run.layout) {
    resolveCollision(run.layout, x, z, 0.6, OUT);
  } else {
    const lim = PLAY_HALF - 0.6;
    OUT.x = x < -lim ? -lim : x > lim ? lim : x;
    OUT.z = z < -lim ? -lim : z > lim ? lim : z;
  }
}

// 플레이어에게서 25~40 m. 카메라 시야(halfFovH + 0.2) 밖을 5번 먼저 시도하고, 그다음 아무 방향.
// 시도한 점이 이동 범위 밖이거나 걷는 면이 아니거나 플레이어까지 걷는 길이가 NAV_SPAWN_MAX를 넘으면 버린다.
// 끝까지 못 찾으면 마지막 점을 범위 안으로 맞춰 쓴다.
// @hot
export function findSpawnPoint(run, out) {
  const p = run.player;
  const cam = run.player.camera;
  const rng = run.rng;
  const fx = -msin(cam.yaw);
  const fz = -mcos(cam.yaw);
  const cosLimit = mcos((run.players.length > 1 ? COOP_HALF_FOV_H : cam.halfFovH) + FOV_PAD);   // 협동은 고정 시야각(멀티플레이 설계 4.3)
  const lim = PLAY_HALF - 1;
  let tx = p.x;
  let tz = p.z;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < SPAWN_TRIES; i++) {
      const a = rng.next() * Math.PI * 2;
      const ca = mcos(a);
      const sa = msin(a);
      if (pass === 0 && ca * fx + sa * fz >= cosLimit) continue;
      const dist = rng.range(SPAWN_DIST_MIN, SPAWN_DIST_MAX);
      tx = p.x + ca * dist;
      tz = p.z + sa * dist;
      if (tx < -lim || tx > lim || tz < -lim || tz > lim) continue;
      fitPoint(run, tx, tz);
      if (run.layout) {
        if (!nearestWalkable(run.layout, OUT.x, OUT.z, WALK)) continue;
        if (onTower(run.layout, WALK.x, WALK.z)) continue;
        if (flowDist(run.layout, run.player.nav, WALK.x, WALK.z) > NAV_SPAWN_MAX) continue;
        OUT.x = WALK.x;
        OUT.z = WALK.z;
      }
      out.x = OUT.x;
      out.z = OUT.z;
      return true;
    }
  }
  fitPoint(run, tx, tz);
  out.x = OUT.x;
  out.z = OUT.z;
  return true;
}
// @endhot

// 빈 칸에 적을 만든다. 빈 칸이 없으면 null.
function placeMember(run, type, x, z, variant) {
  return spawnEnemy(run, type, x, z, variant);
}

// 중심점 주변에 무리를 만든다.
// 보스가 살아 있는 동안 뜬눈 동시 수를 EYE_CAP_BOSS로 묶는다(정예와 소환된 뜬눈도 센다).
// 뜬눈이 뽑혔는데 남은 자리가 없으면 최대 EYE_REROLLS번 다시 뽑고, 그래도 뜬눈이면 깨진이로 바꾼다.
// 남은 자리가 무리 크기보다 적으면 무리 크기를 남은 자리로 줄인다.
function countEyes(run) {
  const enemies = run.enemies;
  let n = 0;
  for (let i = 0; i < ENEMY_CAP; i++) {
    const e = enemies[i];
    if (e.alive && e.type === 'eye') n++;
  }
  return n;
}

function spawnPack(run, cx, cz) {
  const rng = run.rng;
  let type = rng.weightedKeys(run.spawnWeights, ENEMY_TYPES);
  if (type === null) return;
  let eyeRoom = ENEMY_CAP;
  if (run.boss.alive) {
    eyeRoom = EYE_CAP_BOSS - countEyes(run);
    if (type === 'eye' && eyeRoom <= 0) {
      for (let i = 0; i < EYE_REROLLS && type === 'eye'; i++) type = rng.weightedKeys(run.spawnWeights, ENEMY_TYPES);
      if (type === 'eye') type = 'crack';
    }
  }
  let size = Math.min(ENEMIES[type].pack, ENEMY_CAP - run.aliveCount);
  if (type === 'eye' && size > eyeRoom) size = eyeRoom;
  const chance = eliteChance(run.threat, run.tier, run.eliteCap);
  for (let i = 0; i < size; i++) {
    const a = rng.next() * Math.PI * 2;
    const r = rng.range(0, PACK_SPREAD);
    fitPoint(run, cx + mcos(a) * r, cz + msin(a) * r);
    const variant = rng.chance(chance) ? ELITE_TYPES[rng.int(0, ELITE_TYPES.length - 1)] : null;
    placeMember(run, type, OUT.x, OUT.z, variant);
  }
}

// 플레이어에게서 LEASH_DIST를 넘은 적을 새 위치로 옮긴다. 체력과 상태 이상은 유지하고 행동만 처음으로 돌린다.
// 봉인함을 지키는 적과 사라지는 중인 적은 옮기지 않는다.
// 협동이면 적마다 가장 가까운 서 있는 자리를 기준으로 본다(그 자리 문맥으로 바꾼다). 끝나면 문맥은 자리 0이다.
function releashEnemies(run) {
  const multi = run.players.length > 1;
  let p = run.player;
  const enemies = run.enemies;
  const limit = LEASH_DIST * LEASH_DIST;
  for (let i = 0; i < ENEMY_CAP; i++) {
    const e = enemies[i];
    if (!e.alive || e.despawnT > 0 || e.sealRef !== null) continue;
    if (multi) {
      const s = nearestStanding(run, e.x, e.z);
      if (s < 0) continue;
      usePlayer(run, s);
      p = run.player;
    }
    const dx = e.x - p.x;
    const dz = e.z - p.z;
    // 직선 LEASH_DIST, 걷는 길이 NAV_LEASH를 넘었거나 끼임 처리로도 못 풀린 적(stuckN 2 이상)을 옮긴다
    let far = dx * dx + dz * dz > limit;
    if (!far && e.type !== 'eye' && run.layout) {
      far = e.stuckN >= 2 || flowDist(run.layout, run.player.nav, e.x, e.z) > NAV_LEASH;
    }
    if (!far) continue;
    findSpawnPoint(run, POINT);
    e.x = POINT.x; e.z = POINT.z;
    e.y = groundY(run, e.x, e.z) + (e.type === 'eye' ? ENEMIES.eye.hover : 0);
    e.vx = 0; e.vz = 0;
    e.stuckT = 0; e.stuckX = e.x; e.stuckZ = e.z; e.stuckN = 0; e.fallV = 0; e.losT = 0;
    e.flightT = 0; e.flightPad = -1;
    e.ai = 0; e.aiT = 0; e.burstLeft = 0;
    e.tele = 0; e.teleKind = 0;
    pushFx(run, FX.SPAWN, e.x, e.y, e.z, 0, 0, 0, null);
  }
  if (multi) usePlayer(run, 0);
}

// 협동: 다음 무리의 기준 자리. 서 있는 자리를 차례로 돈다. 없으면 -1.
function nextSpawnSeat(run) {
  const ps = run.players;
  for (let k = 0; k < ps.length; k++) {
    const s = (run.spawnSeat + k) % ps.length;
    if (standing(ps[s])) { run.spawnSeat = (s + 1) % ps.length; return s; }
  }
  return -1;
}

// SPAWN_TICK마다 이탈한 적을 옮기고, 살아 있는 적이 목표 수보다 적으면 무리 하나를 만든다.
// 목표 수는 비컨 충전 중에 늘어난다. spawnWeights가 비어 있으면 만들지 않는다.
// 협동은 생성 주기를 적 수 배율로 나누고 목표 수에 곱한다(상한 ENEMY_CAP). 무리마다 기준 자리를 차례로 바꾼다(멀티플레이 설계 3.1).
export function stepSpawner(run, dt) {
  if (run.phase !== PHASE.EXPLORE && run.phase !== PHASE.CHARGING) return;
  run.spawn.timer -= dt;
  if (run.spawn.timer > 0) return;
  if (run.players.length > 1) { stepSpawnerCoop(run); return; }
  run.spawn.timer = SPAWN_TICK;
  releashEnemies(run);
  const target = targetEnemyCount(run.threat, run.tier, run.phase === PHASE.CHARGING);
  if (run.aliveCount >= target || run.spawnWeights === null) return;
  findSpawnPoint(run, POINT);
  spawnPack(run, POINT.x, POINT.z);
}

function stepSpawnerCoop(run) {
  const k = countMult(run);
  run.spawn.timer = SPAWN_TICK / k;
  releashEnemies(run);
  let target = targetEnemyCount(run.threat, run.tier, run.phase === PHASE.CHARGING) * k;
  if (target > ENEMY_CAP) target = ENEMY_CAP;
  if (run.aliveCount >= target || run.spawnWeights === null) return;
  const s = nextSpawnSeat(run);
  if (s < 0) return;
  usePlayer(run, s);
  findSpawnPoint(run, POINT);
  spawnPack(run, POINT.x, POINT.z);
  usePlayer(run, 0);
}
