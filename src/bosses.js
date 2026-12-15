// 보스 오르문과 에이론. 순수 모듈. 설계 4.18, 기획 7.3, 13.2.
// 보스는 run.boss 레코드 하나를 쓴다. stepEnemies는 보스를 건드리지 않으므로 여기서 움직이고 공격한다.
// 피해는 모두 combat.damagePlayer, 지연 타격은 combat.spawnStrike, 탄은 enemyShots, 졸개는 enemies.forceSpawn.
//
// 레코드 필드 쓰임(보스 전용 규약)
//   dmg        피해 배수(등급 x 위협도). 공격 피해 = 데이터 기본 피해 x dmg
//   y          중심 높이(지면 + hover). height는 0이라 몸 중심이 y다
//   pattern    현재 패턴(P_*), ai는 패턴 안의 단계, patternT는 단계 남은 시간
//   burstLeft  직전 패턴(같은 패턴이 연속하지 않게)
//   aimX       탄막 고리의 기준 각도, aimY 지금까지 소환한 졸개 수
//   tele       예고 진행 0..1, teleKind는 예고 종류(4 소환, 5 탄막 고리). view가 읽는다
//   beams      광선. angle은 xz 평면 Math.atan2(dz, dx), speed는 초당 라디안
import { PHASE, FX, OWNER, STRIKE, PLAY_HALF, BEAM_HEIGHT_TOL, BOSS_DMG_MULT } from './constants.js';
import { BOSSES, ENEMY_TYPES, ELITE_TYPES } from './data.js';
import { pushFx, usePlayer } from './state.js';
import { acquire } from './pool.js';
import { angleDiff, matan2, mcos, msin } from './mathx.js';
import { heightAt, resolveCollision } from './terrain.js';
import { nearestWalkable } from './nav.js';
import { enemyHpScale, enemyDmgScale } from './runlogic.js';
import { damagePlayer, spawnStrike } from './combat.js';
import { bossHpMult, dmgMult, initTarget, nearestStanding, allDown } from './coop.js';
import { forceSpawn } from './enemies.js';

const TWO_PI = Math.PI * 2;
const DEG = Math.PI / 180;

// 패턴 번호
const P_IDLE = 0;
const P_BEAM = 1;
const P_SHARDS = 2;
const P_SUMMON = 3;
const P_RING = 4;
const P_BOMB = 5;

// 광선 판정: 각도 차 <= BEAM_WIDTH / 거리. 같은 광선은 BEAM_REHIT 동안 다시 맞지 않는다.
const BEAM_WIDTH = 0.6;
const BEAM_REHIT = 0.5;
// 광선 예고선이 처음 가리키는 방향은 플레이어에게서 이만큼(라디안) 비껴 있다. 그 뒤 플레이어 쪽으로 돈다.
const BEAM_LEAD = 0.9;
const MIN_BEAM_DIST = 0.6;

const START_GRACE = 0.5;       // 등장 뒤 첫 패턴까지 gap에 더하는 시간
const SUMMON_WINDUP_ORMUN = 1.0;
const SUMMON_WINDUP_EIRON = 1.5;
const RING_WINDUP = 1.0;
const SHARD_RING_DIST = 7;     // 파편 낙하: 플레이어 주변 고리 반경
const SHARD_JITTER = 1;
const SUMMON_RING_ORMUN = 6;
const SUMMON_RING_EIRON = 8;
const ORB_RADIUS = 0.5;
const ORB_LIFE = 4.5;
const ORB_MUZZLE = 3.5;        // 탄이 나가는 반경(몸 가장자리)
const ORB_HEIGHT = 1.0;        // 탄 높이(지면 위). 플레이어 몸 높이와 같다
const MOVE_NEAR = 9;
const MOVE_FAR = 16;
const ORB_SPIN = 1.2;
const HALF_HP = 0.5;
const FAST_CLEAR_HP = 0.01;

const OUT = { x: 0, z: 0 };
const WALK = { x: 0, z: 0 };
const FOLLOW = 10;               // 보스가 지면 높이를 따라가는 속도(m/s). 28 m 탑 앞에서도 늦지 않게 올린다(수직 설계 3장)

function groundY(run, x, z) {
  return run.layout ? heightAt(run.layout, x, z) : 0;
}

// 점 (x, z)를 지형 충돌과 이동 범위 안으로 맞춘다. 결과는 OUT.
function fitPoint(run, x, z) {
  if (run.layout) {
    resolveCollision(run.layout, x, z, 0.6, OUT);
  } else {
    const lim = PLAY_HALF - 0.6;
    OUT.x = x < -lim ? -lim : x > lim ? lim : x;
    OUT.z = z < -lim ? -lim : z > lim ? lim : z;
  }
}

// 보스 레코드의 모든 필드를 다시 쓴다. 체력 = 기본 x 등급 배수 x 고정 C.
export function spawnBoss(run, key, x, z) {
  const def = BOSSES[key];
  const e = run.boss;
  const p = run.player;
  const fixedC = run.threat;
  const hpMax = def.hp * enemyHpScale(run.tier, fixedC);
  e.alive = true;
  e.serial++;
  e.type = key;
  e.isBoss = true;
  e.isElite = false;
  e.variant = null;
  e.x = x; e.z = z;
  e.y = groundY(run, x, z) + def.hover;
  e.vx = 0; e.vz = 0;
  e.yaw = matan2(p.x - x, p.z - z);
  e.radius = def.ringRadius !== undefined ? def.ringRadius : def.size * 0.5;
  e.height = 0;
  e.scale = 1;
  e.maxHp = run.debug.fastClear ? hpMax * FAST_CLEAR_HP : hpMax;
  e.shield = 0; e.shieldMax = 0; e.shieldRegenT = 0;
  e.dmg = enemyDmgScale(run.tier, fixedC) * BOSS_DMG_MULT;
  if (run.players.length > 1) { e.maxHp *= bossHpMult(run); e.dmg *= dmgMult(run); initTarget(run, e); }   // 인원수 배율(멀티플레이 설계 3.1)
  e.hp = e.maxHp;
  e.speed = def.speed;
  e.ai = 0; e.aiT = 0; e.attackT = 0; e.burstLeft = 0;
  e.tele = 0; e.teleKind = 0;
  e.aimX = 0; e.aimY = 0; e.aimZ = 0;
  e.stunT = 0; e.slowT = 0; e.burnT = 0; e.burnDps = 0; e.burnTickT = 0;
  e.hitFlashT = 0; e.despawnT = 0;
  e.sealRef = null;
  e.orbitDir = 1;
  e.pattern = P_IDLE;
  e.patternT = def.gap + START_GRACE;
  e.patternStep = 0;
  e.phase2 = false;
  e.summoned = false;
  e.fixedC = fixedC;
  e.enhanced = run.bossEnhanced === true;
  for (let i = 0; i < e.beams.length; i++) {
    const b = e.beams[i];
    b.active = false; b.warn = false; b.angle = 0; b.speed = 0; b.hitT = 0;
  }
  e.orbAngle = 0;
  pushFx(run, FX.BOSS_SPAWN, e.x, e.y, e.z, 0, 0, 0, null);
  return e;
}

// @hot
// 패턴을 끝내고 gap 만큼 쉰다.
function endPattern(e, def) {
  e.burstLeft = e.pattern;
  e.pattern = P_IDLE;
  e.ai = 0;
  e.patternStep = 0;
  e.patternT = def.gap;
  e.tele = 0;
  e.teleKind = 0;
}

function bearingToPlayer(run, e) {
  return matan2(run.player.z - e.z, run.player.x - e.x);
}

// 광선 예고를 시작한다. 오르문은 강화면 2줄(반대 방향), 에이론은 1줄.
function beginBeam(run, e, def) {
  const rng = run.rng;
  const count = e.type === 'ormun' && e.enhanced ? def.beamCountEnhanced : 1;
  const sign = rng.chance(0.5) ? 1 : -1;
  const speed = -sign * (TWO_PI / def.beamTime);
  const a0 = bearingToPlayer(run, e) + sign * BEAM_LEAD;
  for (let i = 0; i < e.beams.length; i++) {
    const b = e.beams[i];
    b.active = false; b.hitT = 0;
    if (i < count) {
      b.warn = true;
      b.angle = a0 + i * Math.PI;
      b.speed = i === 0 ? speed : -speed;
    } else {
      b.warn = false; b.angle = 0; b.speed = 0;
    }
  }
  e.pattern = P_BEAM;
  e.ai = 0;
  e.patternT = def.beamWarn;
}

function endBeam(e, def) {
  for (let i = 0; i < e.beams.length; i++) {
    const b = e.beams[i];
    b.active = false; b.warn = false;
  }
  endPattern(e, def);
}

// 광선 하나의 판정. 보스 중심 기준 각도 차가 0.6 / 거리 이내, 거리 beamLen 이하, 발이 지면 + beamHeight 아래,
// 그리고 플레이어 발밑 지면과 보스 발밑 지면의 높이 차가 BEAM_HEIGHT_TOL 이하다(점프 높이와 무관). 한 단 위나 아래에 있으면 맞지 않는다.
function beamHit(run, e, def, b) {
  const p = run.player;
  const dx = p.x - e.x;
  const dz = p.z - e.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d > def.beamLen) return;
  const half = BEAM_WIDTH / (d > MIN_BEAM_DIST ? d : MIN_BEAM_DIST);
  if (Math.abs(angleDiff(matan2(dz, dx), b.angle)) > half) return;
  if (p.y - groundY(run, p.x, p.z) >= def.beamHeight) return;
  const dy = groundY(run, p.x, p.z) - groundY(run, e.x, e.z);
  if (dy > BEAM_HEIGHT_TOL || dy < -BEAM_HEIGHT_TOL) return;
  if (damagePlayer(run, def.beamDmg * e.dmg, e, null) > 0) b.hitT = BEAM_REHIT;
}

// 협동이면 모든 자리를 판정한다(멀티플레이 설계 4.4). 문맥은 표적 자리로 되돌린다.
function beamHitAll(run, e, def, b) {
  const ps = run.players;
  if (ps.length === 1) { beamHit(run, e, def, b); return; }
  for (let k = 0; k < ps.length; k++) {
    usePlayer(run, k);
    beamHit(run, e, def, b);
  }
  usePlayer(run, e.tgt);
}

function stepBeam(run, e, def, dt) {
  e.patternT -= dt;
  if (e.ai === 0) {
    e.tele = 1 - (e.patternT > 0 ? e.patternT / def.beamWarn : 0);
    if (e.patternT > 0) return;
    for (let i = 0; i < e.beams.length; i++) {
      const b = e.beams[i];
      if (!b.warn) continue;
      b.warn = false;
      b.active = true;
      b.hitT = 0;
    }
    e.ai = 1;
    e.patternT = def.beamTime;
    e.tele = 0;
    return;
  }
  for (let i = 0; i < e.beams.length; i++) {
    const b = e.beams[i];
    if (!b.active) continue;
    b.angle += b.speed * dt;
    if (b.hitT > 0) { b.hitT -= dt; continue; }
    beamHitAll(run, e, def, b);
  }
  if (e.patternT <= 0) endBeam(e, def);
}

// 오르문 파편 낙하: 플레이어 위치 1개와 주변 고리에 나머지. 경고 원이 shardDelay 동안 보인다.
function beginShards(run, e, def) {
  const p = run.player;
  const rng = run.rng;
  const count = e.enhanced ? def.shardCountEnhanced : def.shardCount;
  const dmg = def.shardDmg * e.dmg;
  fitPoint(run, p.x, p.z);
  spawnStrike(run, OWNER.ENEMY, STRIKE.ENEMY_AREA, OUT.x, OUT.z, def.shardRadius, def.shardDelay, 0, dmg, 0, 0);
  const n = count - 1;
  const a0 = rng.next() * TWO_PI;
  for (let i = 0; i < n; i++) {
    const a = a0 + (i * TWO_PI) / n;
    const r = SHARD_RING_DIST + rng.range(-SHARD_JITTER, SHARD_JITTER);
    fitPoint(run, p.x + mcos(a) * r, p.z + msin(a) * r);
    spawnStrike(run, OWNER.ENEMY, STRIKE.ENEMY_AREA, OUT.x, OUT.z, def.shardRadius, def.shardDelay, 0, dmg, 0, 0);
  }
  e.pattern = P_SHARDS;
  e.ai = 0;
  e.patternT = def.shardDelay + 0.3;
}

// 졸개 소환 예고를 시작한다.
function beginSummon(e, windup) {
  e.pattern = P_SUMMON;
  e.teleKind = 4;
  e.ai = 0;
  e.patternT = windup;
}

// 보스 주변 고리 위에 졸개를 만든다. 기획 7.3대로 소환은 한 번이다.
// 적이 가득 차면 forceSpawn이 먼 일반 적을 밀어낸다(봉인 적은 제외). 못 만들어도 다시 시도하지 않는다.
function summonRing(run, e, type, count, ringDist, elite) {
  const rng = run.rng;
  const a0 = rng.next() * TWO_PI;
  for (let i = 0; i < count; i++) {
    const a = a0 + (i * TWO_PI) / count;
    fitPoint(run, e.x + mcos(a) * ringDist, e.z + msin(a) * ringDist);
    // 졸개는 걷는 면에 세운다
    if (run.layout && nearestWalkable(run.layout, OUT.x, OUT.z, WALK)) { OUT.x = WALK.x; OUT.z = WALK.z; }
    let t = type;
    let variant = null;
    if (elite) {
      t = run.spawnWeights === null ? 'crack' : rng.weightedKeys(run.spawnWeights, ENEMY_TYPES);
      if (t === null) t = 'crack';
      variant = ELITE_TYPES[rng.int(0, ELITE_TYPES.length - 1)];
    }
    if (forceSpawn(run, t, OUT.x, OUT.z, variant) !== null) e.aimY++;
  }
  e.summoned = true;
}

function stepSummon(run, e, def, dt) {
  e.patternT -= dt;
  const windup = e.type === 'ormun' ? SUMMON_WINDUP_ORMUN : SUMMON_WINDUP_EIRON;
  e.tele = 1 - (e.patternT > 0 ? e.patternT / windup : 0);
  if (e.patternT > 0) return;
  if (e.type === 'ormun') summonRing(run, e, def.summonType, def.summonCount, SUMMON_RING_ORMUN, false);
  else summonRing(run, e, 'crack', def.summonElites, SUMMON_RING_EIRON, true);
  endPattern(e, def);
}

function stepShards(e, def, dt) {
  e.patternT -= dt;
  e.tele = 1 - (e.patternT > 0 ? e.patternT / (def.shardDelay + 0.3) : 0);
  if (e.patternT <= 0) endPattern(e, def);
}

// 탄막 고리 한 번. 보스 가장자리에서 dirs 방향으로 느린 탄을 쏜다.
function fireRing(run, e, def, dirs, base) {
  const gy = groundY(run, e.x, e.z) + ORB_HEIGHT;
  const dmg = def.orbDmg * e.dmg;
  for (let i = 0; i < dirs; i++) {
    const s = acquire(run.enemyShots);
    if (s === null) return;
    const a = base + (i * TWO_PI) / dirs;
    const ca = mcos(a);
    const sa = msin(a);
    s.x = e.x + ca * ORB_MUZZLE; s.y = gy; s.z = e.z + sa * ORB_MUZZLE;
    s.vx = ca * def.orbSpeed; s.vy = 0; s.vz = sa * def.orbSpeed;
    s.life = ORB_LIFE;
    s.dmg = dmg;
    s.radius = ORB_RADIUS;
    s.variant = 0;
  }
  pushFx(run, FX.ENEMY_SHOT, e.x, e.y, e.z, 0, 0, 0, null);
}

// 탄막 고리: RING_WINDUP 예고 뒤 orbVolleys번, orbGap 간격, 매번 orbTurnDeg씩 돌린다. 2단계는 16방향.
function stepRing(run, e, def, dt) {
  e.patternT -= dt;
  if (e.ai === 0) {
    e.tele = 1 - (e.patternT > 0 ? e.patternT / RING_WINDUP : 0);
    if (e.patternT > 0) return;
    e.tele = 0;
    e.teleKind = 0;
    e.aimX = run.rng.next() * TWO_PI;
    e.ai = 1;
    e.patternStep = 0;
    e.patternT = 0;
  }
  if (e.patternT > 0) return;
  const dirs = e.phase2 ? def.orbDirsPhase2 : def.orbDirs;
  fireRing(run, e, def, dirs, e.aimX + e.patternStep * def.orbTurnDeg * DEG);
  e.patternStep++;
  if (e.patternStep >= def.orbVolleys) endPattern(e, def);
  else e.patternT = def.orbGap;
}

// 궤도 포격: 플레이어 위치에 경고 원을 bombGap 간격으로 bombCount번. 각 원은 bombDelay 뒤 폭발.
function stepBomb(run, e, def, dt) {
  e.patternT -= dt;
  if (e.ai === 0) {
    if (e.patternT > 0) return;
    const p = run.player;
    fitPoint(run, p.x, p.z);
    spawnStrike(run, OWNER.ENEMY, STRIKE.ENEMY_AREA, OUT.x, OUT.z, def.bombRadius, def.bombDelay, 0, def.bombDmg * e.dmg, 0, 0);
    e.patternStep++;
    if (e.patternStep >= def.bombCount) {
      e.ai = 1;
      e.patternT = def.bombDelay + 0.2;
    } else {
      e.patternT = def.bombGap;
    }
    return;
  }
  if (e.patternT <= 0) endPattern(e, def);
}

// 다음 패턴을 고른다. 2단계 소환은 한 번 우선한다. 같은 패턴이 연달아 나오지 않게 한다.
function chooseNext(run, e, def) {
  if (e.phase2 && !e.summoned) {
    beginSummon(e, e.type === 'ormun' ? SUMMON_WINDUP_ORMUN : SUMMON_WINDUP_EIRON);
    return;
  }
  const rng = run.rng;
  let pick;
  if (e.type === 'ormun') {
    pick = rng.int(0, 1) === 0 ? P_BEAM : P_SHARDS;
    if (pick === e.burstLeft) pick = pick === P_BEAM ? P_SHARDS : P_BEAM;
  } else {
    const n = e.phase2 ? 3 : 2;
    let k = rng.int(0, n - 1);
    pick = k === 0 ? P_RING : k === 1 ? P_BOMB : P_BEAM;
    if (pick === e.burstLeft) {
      k = (k + 1) % n;
      pick = k === 0 ? P_RING : k === 1 ? P_BOMB : P_BEAM;
    }
  }
  if (pick === P_BEAM) beginBeam(run, e, def);
  else if (pick === P_SHARDS) beginShards(run, e, def);
  else if (pick === P_RING) { e.pattern = P_RING; e.teleKind = 5; e.ai = 0; e.patternT = RING_WINDUP; }
  else { e.pattern = P_BOMB; e.ai = 0; e.patternT = 0; e.patternStep = 0; }
}

// 오르문은 플레이어와 9~16 m를 유지하며 떠다닌다. 광선과 소환 중에는 멈춘다. 에이론은 속도 0이라 제자리.
function stepMove(run, e, dt) {
  const p = run.player;
  const dx = p.x - e.x;
  const dz = p.z - e.z;
  const d = Math.sqrt(dx * dx + dz * dz) || 1;
  e.yaw = matan2(-dx, -dz);
  if (e.speed <= 0) { e.vx = 0; e.vz = 0; return; }
  if (e.pattern === P_BEAM || e.pattern === P_SUMMON) { e.vx = 0; e.vz = 0; return; }
  let dir = 0;
  if (d > MOVE_FAR) dir = 1;
  else if (d < MOVE_NEAR) dir = -1;
  e.vx = (dx / d) * e.speed * dir;
  e.vz = (dz / d) * e.speed * dir;
  const lim = PLAY_HALF - 2;
  const nx = e.x + e.vx * dt;
  const nz = e.z + e.vz * dt;
  e.x = nx < -lim ? -lim : nx > lim ? lim : nx;
  e.z = nz < -lim ? -lim : nz > lim ? lim : nz;
}

// 한 프레임. 기절과 감속은 무시한다. 플레이어가 쓰러지면 멈춘다.
export function stepBoss(run, dt) {
  const e = run.boss;
  if (!e.alive) return;
  if (run.phase === PHASE.DEAD || run.phase === PHASE.COMPLETE) return;
  if (run.players.length > 1) {
    if (allDown(run)) return;
    // 협동: 쉬는 동안 가장 가까운 서 있는 자리를 표적으로 삼는다(패턴을 시작할 때의 표적이 그 패턴의 표적이다)
    if (e.pattern === P_IDLE) { const s = nearestStanding(run, e.x, e.z); if (s >= 0) e.tgt = s; }
    usePlayer(run, e.tgt);
    stepBossBody(run, e, dt);
    usePlayer(run, 0);
    return;
  }
  if (run.player.hp <= 0) return;
  stepBossBody(run, e, dt);
}

function stepBossBody(run, e, dt) {
  const def = BOSSES[e.type];
  e.stunT = 0;
  e.slowT = 0;
  if (!e.phase2 && e.hp <= e.maxHp * HALF_HP) e.phase2 = true;
  e.orbAngle += ORB_SPIN * dt;
  stepMove(run, e, dt);
  // 지면 높이를 부드럽게 따라간다
  const want = groundY(run, e.x, e.z) + def.hover;
  const step = FOLLOW * dt;
  e.y = e.y < want - step ? e.y + step : e.y > want + step ? e.y - step : want;
  const pat = e.pattern;
  if (pat === P_IDLE) {
    e.patternT -= dt;
    if (e.patternT <= 0) chooseNext(run, e, def);
  } else if (pat === P_BEAM) stepBeam(run, e, def, dt);
  else if (pat === P_SHARDS) stepShards(e, def, dt);
  else if (pat === P_SUMMON) stepSummon(run, e, def, dt);
  else if (pat === P_RING) stepRing(run, e, def, dt);
  else if (pat === P_BOMB) stepBomb(run, e, def, dt);
}
// @endhot
