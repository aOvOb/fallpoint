// 적 생성과 행동, 적 탄환. 순수 모듈. 설계 3.7, 4.16, 기획 6.1, 7.1, 7.2.
// 피해는 combat.js의 damagePlayer로 처리한다. 보스는 bosses.js가 맡고 여기서는 건드리지 않는다.
import {
  ENEMY_CAP, ELITE_SCALE, COMPLETE_FADE_TIME, PLAYER_RADIUS, PLAY_HALF, FX, OWNER,
} from './constants.js';
import { ENEMIES, ELITES, ELITE_TYPES } from './data.js';
import { pushFx } from './state.js';
import { acquire, releaseAll } from './pool.js';
import { heightAt, resolveCollision } from './terrain.js';
import { enemyHpScale, enemyDmgScale } from './runlogic.js';
import { damagePlayer, lineOfSight } from './combat.js';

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
  if (run.player.target === e) run.player.target = null;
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
  e.yaw = Math.atan2(-dx, -dz);
}

function moveDir(e, ux, uz, speed, dt) {
  const s = e.slowT > 0 ? speed * SLOW_MULT : speed;
  e.vx = ux * s;
  e.vz = uz * s;
  e.x += e.vx * dt;
  e.z += e.vz * dt;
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
  if (d > def.range * 0.8) moveDir(e, ux, uz, e.speed, dt); else halt(e);
  if (d <= def.range + PLAYER_RADIUS && e.attackT <= 0) {
    damagePlayer(run, e.dmg, e, e.variant);
    e.attackT = def.interval;
  }
}

function stepSpitter(run, e, def, dt, d, ux, uz) {
  if (d < def.keepMin) moveDir(e, -ux, -uz, e.speed, dt);
  else if (d > def.keepMax) moveDir(e, ux, uz, e.speed, dt);
  else moveDir(e, -uz * e.orbitDir, ux * e.orbitDir, e.speed * 0.5, dt);
  if (e.attackT <= 0 && d <= def.keepMax + 4) {
    if (fireShot(run, e, def.shotSpeed)) e.attackT = def.interval; else e.attackT = 0.2;
  }
}

function stepShell(run, e, def, dt, d, ux, uz) {
  const p = run.player;
  if (e.ai === SHELL_WALK) {
    if (e.patternT > 0) e.patternT -= dt;
    if (e.patternT <= 0 && d >= def.chargeMin && d <= def.chargeMax) {
      e.ai = SHELL_WINDUP;
      e.aiT = def.windup;
      e.tele = 0; e.teleKind = 1;
      halt(e);
      return;
    }
    if (d > def.range * 0.8) moveDir(e, ux, uz, e.speed, dt); else halt(e);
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
    e.x += e.vx * dt;
    e.z += e.vz * dt;
    e.aiT -= dt;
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
  // 반경 orbit을 유지하며 플레이어 둘레를 돈다
  let radial = (d - def.orbit) / 4;
  radial = radial < -1 ? -1 : radial > 1 ? 1 : radial;
  let vx = ux * radial - uz * e.orbitDir;
  let vz = uz * radial + ux * e.orbitDir;
  const vl = Math.sqrt(vx * vx + vz * vz) || 1;
  vx /= vl; vz /= vl;
  moveDir(e, vx, vz, e.speed, dt);
  if (e.ai === EYE_ORBIT) {
    e.aimX = p.x; e.aimY = p.y + BODY_Y; e.aimZ = p.z;
    if (e.attackT <= def.aimTime) {
      e.teleKind = 2;
      e.tele = 1 - (e.attackT > 0 ? e.attackT : 0) / def.aimTime;
    }
    if (e.attackT <= 0) {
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
    moveDir(e, ux, uz, e.speed, dt);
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
  if (dx * dx + dz * dz <= r * r) damagePlayer(run, e.dmg, e, e.variant);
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
}

// 같은 층(지상끼리, 공중끼리)의 겹친 적을 서로 민다. O(n²).
function separate(run, dt) {
  const enemies = run.enemies;
  const k = Math.min(1, SEPARATE_RATE * dt) * 0.5;
  for (let i = 0; i < ENEMY_CAP; i++) {
    const a = enemies[i];
    if (!a.alive || a.despawnT > 0) continue;
    for (let j = i + 1; j < ENEMY_CAP; j++) {
      const b = enemies[j];
      if (!b.alive || b.despawnT > 0) continue;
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
      a.x -= nx * push; a.z -= nz * push;
      b.x += nx * push; b.z += nz * push;
    }
  }
}

// 지형 충돌, 높이, 차폐 목록을 정리한다.
function settle(run) {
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
      e.y = groundY(run, e.x, e.z) + ENEMIES.eye.hover;
    } else if (layout) {
      resolveCollision(layout, e.x, e.z, e.radius, OUT);
      e.x = OUT.x; e.z = OUT.z;
      e.y = heightAt(layout, e.x, e.z);
    }
    if (e.isElite && e.variant === 'shield' && e.despawnT <= 0) run.shieldElites[shields++] = e;
  }
  const old = run.shieldEliteCount;
  for (let i = shields; i < old; i++) run.shieldElites[i] = null;
  run.shieldEliteCount = shields;
}

export function stepEnemies(run, dt) {
  const enemies = run.enemies;
  for (let i = 0; i < ENEMY_CAP; i++) {
    if (enemies[i].alive) stepOne(run, enemies[i], dt);
  }
  separate(run, dt);
  settle(run);
}

export function stepEnemyShots(run, dt) {
  const shots = run.enemyShots;
  const p = run.player;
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
    if (p.invulnT > 0 || p.hp <= 0) continue;
    const dx = s.x - p.x;
    const dy = s.y - (p.y + BODY_Y);
    const dz = s.z - p.z;
    const r = s.radius + PLAYER_RADIUS;
    if (dx * dx + dy * dy + dz * dz <= r * r) {
      damagePlayer(run, s.dmg, null, s.variant > 0 ? ELITE_TYPES[s.variant - 1] : null);
      s.active = false;
    }
  }
}
// @endhot
