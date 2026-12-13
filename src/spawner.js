// 적 무리 생성과 이탈한 적 재배치. 순수 모듈. 설계 4.17, 기획 6.1, 7.1.
// enemies.js와 같은 층이라 import할 수 없다(설계 1.3). 그래서 무리 구성원은 placeMember가 enemies.js의
// 생성 규칙과 같은 필드 값으로 직접 채운다. test/enemies.test.js가 두 결과가 같은지 비교한다.
import {
  ENEMY_CAP, ELITE_SCALE, SPAWN_TICK, SPAWN_DIST_MIN, SPAWN_DIST_MAX, SPAWN_TRIES, LEASH_DIST,
  PLAY_HALF, PHASE, FX,
} from './constants.js';
import { ENEMIES, ENEMY_TYPES, ELITES, ELITE_TYPES } from './data.js';
import { pushFx } from './state.js';
import { heightAt, resolveCollision } from './terrain.js';
import { enemyHpScale, enemyDmgScale, targetEnemyCount, eliteChance } from './runlogic.js';

const PACK_SPREAD = 2.5;
const FOV_PAD = 0.2;
const OUT = { x: 0, z: 0 };
const POINT = { x: 0, z: 0 };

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
// 시도한 점이 이동 범위 밖이면 버린다. 끝까지 못 찾으면 마지막 점을 범위 안으로 맞춰 쓴다.
// @hot
export function findSpawnPoint(run, out) {
  const p = run.player;
  const cam = run.camera;
  const rng = run.rng;
  const fx = -Math.sin(cam.yaw);
  const fz = -Math.cos(cam.yaw);
  const cosLimit = Math.cos(cam.halfFovH + FOV_PAD);
  const lim = PLAY_HALF - 1;
  let tx = p.x;
  let tz = p.z;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < SPAWN_TRIES; i++) {
      const a = rng.next() * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      if (pass === 0 && ca * fx + sa * fz >= cosLimit) continue;
      const dist = rng.range(SPAWN_DIST_MIN, SPAWN_DIST_MAX);
      tx = p.x + ca * dist;
      tz = p.z + sa * dist;
      if (tx < -lim || tx > lim || tz < -lim || tz > lim) continue;
      fitPoint(run, tx, tz);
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

// enemies.js의 initEnemy와 같은 값을 쓴다. 빈 칸 번호를 돌려주고 없으면 null.
function placeMember(run, type, x, z, variant) {
  const enemies = run.enemies;
  let e = null;
  for (let i = 0; i < ENEMY_CAP; i++) {
    if (!enemies[i].alive) { e = enemies[i]; break; }
  }
  if (e === null) return null;
  const def = ENEMIES[type];
  const p = run.player;
  const rng = run.rng;
  const elite = variant !== null;
  const ed = elite ? ELITES[variant] : null;
  const scale = elite ? ELITE_SCALE : 1;
  const hpScale = enemyHpScale(run.tier, run.threat) * (elite ? ed.hpMult : 1);
  const dmgScale = enemyDmgScale(run.tier, run.threat) * (elite ? ed.dmgMult : 1);
  e.alive = true;
  e.serial++;
  e.type = type;
  e.isBoss = false;
  e.isElite = elite;
  e.variant = elite ? variant : null;
  e.x = x; e.z = z;
  e.y = groundY(run, x, z) + (type === 'eye' ? def.hover : 0);
  e.vx = 0; e.vz = 0;
  e.yaw = Math.atan2(p.x - x, p.z - z);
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
  e.stunT = 0; e.slowT = 0; e.burnT = 0; e.burnDps = 0; e.burnTickT = 0;
  e.hitFlashT = 0; e.despawnT = 0;
  e.sealRef = null;
  e.orbitDir = rng.chance(0.5) ? 1 : -1;
  e.pattern = 0;
  e.patternT = type === 'shell' ? rng.range(1, def.chargeCd) : 0;
  e.patternStep = 0;
  e.phase2 = false; e.summoned = false; e.fixedC = 1; e.enhanced = false;
  for (let i = 0; i < e.beams.length; i++) {
    const b = e.beams[i];
    b.active = false; b.warn = false; b.angle = 0; b.speed = 0; b.hitT = 0;
  }
  e.orbAngle = 0;
  run.aliveCount++;
  if (elite && variant === 'shield' && run.shieldEliteCount < ENEMY_CAP) {
    run.shieldElites[run.shieldEliteCount++] = e;
  }
  pushFx(run, FX.SPAWN, x, e.y, z, 0, 0, 0, null);
  return e;
}

// 중심점 둘레에 무리를 만든다.
function spawnPack(run, cx, cz) {
  const rng = run.rng;
  const type = rng.weightedKeys(run.spawnWeights, ENEMY_TYPES);
  if (type === null) return;
  const size = Math.min(ENEMIES[type].pack, ENEMY_CAP - run.aliveCount);
  const chance = eliteChance(run.threat, run.tier, run.eliteCap);
  for (let i = 0; i < size; i++) {
    const a = rng.next() * Math.PI * 2;
    const r = rng.range(0, PACK_SPREAD);
    fitPoint(run, cx + Math.cos(a) * r, cz + Math.sin(a) * r);
    const variant = rng.chance(chance) ? ELITE_TYPES[rng.int(0, ELITE_TYPES.length - 1)] : null;
    placeMember(run, type, OUT.x, OUT.z, variant);
  }
}

// 플레이어에게서 LEASH_DIST를 넘은 적을 새 위치로 옮긴다. 체력과 상태 이상은 유지하고 행동만 처음으로 돌린다.
// 봉인함을 지키는 적과 사라지는 중인 적은 옮기지 않는다.
function releashEnemies(run) {
  const p = run.player;
  const enemies = run.enemies;
  const limit = LEASH_DIST * LEASH_DIST;
  for (let i = 0; i < ENEMY_CAP; i++) {
    const e = enemies[i];
    if (!e.alive || e.despawnT > 0 || e.sealRef !== null) continue;
    const dx = e.x - p.x;
    const dz = e.z - p.z;
    if (dx * dx + dz * dz <= limit) continue;
    findSpawnPoint(run, POINT);
    e.x = POINT.x; e.z = POINT.z;
    e.y = groundY(run, e.x, e.z) + (e.type === 'eye' ? ENEMIES.eye.hover : 0);
    e.vx = 0; e.vz = 0;
    e.ai = 0; e.aiT = 0; e.burstLeft = 0;
    e.tele = 0; e.teleKind = 0;
    pushFx(run, FX.SPAWN, e.x, e.y, e.z, 0, 0, 0, null);
  }
}

// SPAWN_TICK마다 이탈한 적을 옮기고, 살아 있는 적이 목표 수보다 적으면 무리 하나를 만든다.
// 목표 수는 비컨 충전 중에 늘어난다. spawnWeights가 비어 있으면 만들지 않는다.
export function stepSpawner(run, dt) {
  if (run.phase !== PHASE.EXPLORE && run.phase !== PHASE.CHARGING) return;
  run.spawn.timer -= dt;
  if (run.spawn.timer > 0) return;
  run.spawn.timer = SPAWN_TICK;
  releashEnemies(run);
  const target = targetEnemyCount(run.threat, run.tier, run.phase === PHASE.CHARGING);
  if (run.aliveCount >= target || run.spawnWeights === null) return;
  findSpawnPoint(run, POINT);
  spawnPack(run, POINT.x, POINT.z);
}
