// 플레이어: 이동, 점프, 점멸, 자동 조준, 무기 발사, 스킬, 파쇄탄 이동, 지연 타격, 지대. 순수 모듈. 설계 3.6, 4.15, 기획 3장.
// effects.js를 import하지 않는다(설계 1.3). 효과는 run.player.effects 처리기를 combat.emit으로 부르기만 한다.
// 피해는 모두 combat.js 함수로 준다(playerHit, explode, flatDamage, damagePlayer).
import {
  BASE_MOVE_SPEED, JUMP_HEIGHT, GRAVITY, AIM_CONE_DEG, AIM_FALLBACK_RANGE_MULT, AIM_RETARGET_INTERVAL,
  PLAYER_RADIUS, MUZZLE_HEIGHT, ENEMY_CAP, COYOTE_TIME, BURN_TICK, ZONE_TICK, KIND, FX, DMG_STYLE, OWNER, STRIKE, ZONE,
  CAMERA_DIST, PAD_CAMERA_DIST, PAD_RADIUS, LAND_DIP_FALL, LAND_DIP_TIME, STEP_H, PLAY_HALF,
} from './constants.js';
import { SKILLS, LEGENDARIES, BOOSTS, SIDEARM_MELEE } from './data.js';
import { CHARACTERS } from './kits.js';
import { SKILL_DEFS, aimKindOf } from './skilldefs.js';
import { DEG, dist2XZ, segPointDist2, matan2, mcos, msin } from './mathx.js';
import { acquire } from './pool.js';
import { pushFx, usePlayer } from './state.js';
import { applyLook } from './camera.js';
import { heightAt, resolveCollision, moveBody, slideBody, steepAt, padIndexAt, padFlightFrom, fieldAt, FIELD } from './terrain.js';
import { attackInterval } from './stats.js';
import { stepSidearms, sidearmReady } from './sidearm.js';
import { dcos } from './dmath.js';
import {
  emit, wickSave, raycastEnemies, lineOfSight, playerHit, explode, explodeDive, flatDamage, damagePlayer, healPlayer, spawnStrike, spawnZone,
} from './combat.js';

const JUMP_SPEED = Math.sqrt(2 * GRAVITY * JUMP_HEIGHT);
const AIR_JUMP = SKILL_DEFS.double;                                // 노을의 이단 점프(WEAPON_CLASS_DESIGN 3.1)
const AIR_JUMP_SPEED = Math.sqrt(2 * GRAVITY * AIR_JUMP.height);   // 10.95 m/s(2.4 m). 약한 중력 지대에서도 같은 속도로 솟는다
const RISE_MIN = 0.5;   // 공중 적을 향한 돌진이 이보다 덜 솟으면 수평으로 간다(m)
const DASH_SPEED = SKILLS.dash.dist / SKILLS.dash.time;
const AIM_HALF_COS = dcos(AIM_CONE_DEG * DEG * 0.5);   // AIM_CONE_DEG는 원뿔 전체 각
const SKILL_FALLBACK_DIST = 20;
const SHATTER_HIT_RADIUS = 0.35;
const HUNGER_ATK_SPD = 4;         // L5 쌓임당 공격 속도 %
const TWO_PI = Math.PI * 2;
const TICK_EPS = 1e-6;            // 부동소수 오차로 마지막 틱을 놓치지 않게 한다
const LAVA_AIR_GAP = 0.3;         // 쇳물 못 위 이 높이 안이면 닿은 것으로 본다(m)
// 적 탄과 타격의 variant 번호(0 없음) -> damagePlayer가 받는 변형 이름
const VARIANT_NAME = [null, 'blaze', 'frost', 'shield'];

const COL = { x: 0, z: 0 };       // resolveCollision 출력
const MB = { x: 0, z: 0, blocked: false, fall: false }; // moveBody 출력
const SL = { x: 0, z: 0, ox: 0, oz: 0 }; // slideBody 출력과 미끄러지기 시작한 자리
const SLIDE_STUCK_FRAC = 0.6;     // 미끄러진 거리가 기대치의 이 비율보다 작으면 막혔다고 본다
const AIM = { x: 0, y: 0, z: 0 }; // 스킬 조준점
const AP = { x: 0, y: 0, z: 0 };  // aimPoint2 출력(끌어서 시전한 목표점)
const LAND = { x: 0, y: 0, z: 0 }; // diveLanding 출력
const AIM_RAY_STEP = 2;           // 화면 중심 조준 시선을 따라가는 걸음(m)
const AIM_RAY_MAX = 60;           // 화면 중심 조준 시선 최대 거리(m)
const AIM_SHATTER_LIFT = 1;       // 끌어서 쏜 파쇄탄이 향하는 지면 위 높이(m)
const FL = { x: 0, y: 0, z: 0 };  // padFlightFrom 출력
const SKILL_INPUT = ['skillA', 'skillB', 'skillC']; // 스킬 칸 순서. 칸 번호 -> 입력 이름
const CD_KEYS = Object.keys(SKILL_DEFS);            // 대기시간 표의 키(모든 스킬 id). 순서는 SKILL_DEFS와 같다
const DIVE_SAMPLES = 8;           // 착지점 후보 수(목표 쪽 끝에서 출발점 쪽으로)
const DIVE_PATH_POINTS = 4;       // 궤적 검사 점 수
const DIVE_PATH_CLEAR = 0.5;      // 궤적 점이 지면보다 높아야 하는 간격

// @hot
function groundAt(run, x, z) {
  return run.layout ? heightAt(run.layout, x, z) : 0;
}

// 근접 공격이 닿는 높이 차(m). 적이 선 지면과 플레이어 발밑의 차가 이 안이어야 한다. 뜬눈과 떠 있는 보스는 발밑 지면으로 재므로 늘 닿는다.
const MELEE_DY = 2.5;
export function meleeDyOk(run, e) {
  const d = groundAt(run, e.x, e.z) - run.player.y;
  return d <= MELEE_DY && d >= -MELEE_DY;
}

function tickTimers(p, dt) {
  if (p.invulnT > 0) p.invulnT = p.invulnT > dt ? p.invulnT - dt : 0;
  if (p.leechT > 0) p.leechT = p.leechT > dt ? p.leechT - dt : 0;
  if (p.hurtFlashT > 0) p.hurtFlashT = p.hurtFlashT > dt ? p.hurtFlashT - dt : 0;
  if (p.coyoteT > 0) p.coyoteT = p.coyoteT > dt ? p.coyoteT - dt : 0;
  if (p.thornsT > 0) p.thornsT = p.thornsT > dt ? p.thornsT - dt : 0;
  if (p.ashBuffT > 0) p.ashBuffT = p.ashBuffT > dt ? p.ashBuffT - dt : 0;
  if (p.fireT > 0) p.fireT -= dt;
  if (p.slowT > 0) {
    p.slowT -= dt;
    if (p.slowT <= 0) { p.slowT = 0; p.slowPct = 0; }
  }
  if (p.hungerT > 0) {
    p.hungerT -= dt;
    if (p.hungerT <= 0) { p.hungerT = 0; p.hungerStacks = 0; }
  }
  // 스킬 대기시간(모든 스킬 id). 충전식(chargeMax가 0보다 큼)은 충전이 가득이 아닐 때만 타이머가 돈다.
  // 외부 효과가 cd를 0으로 깎아도 충전으로 이어진다.
  const cd = p.cd;
  const chg = p.charges;
  const chgMax = p.chargeMax;
  for (let i = 0; i < CD_KEYS.length; i++) {
    const k = CD_KEYS[i];
    if (chgMax[k] > 0) {
      if (chg[k] < chgMax[k]) {
        if (cd[k] > 0) cd[k] -= dt;
        if (cd[k] <= 0) {
          chg[k]++;
          cd[k] = chg[k] < chgMax[k] ? p.cdMax[k] : 0;
        }
      } else {
        cd[k] = 0;
      }
    } else if (cd[k] > 0) {
      cd[k] = cd[k] > dt ? cd[k] - dt : 0;
    }
  }
}

// 스킬 id를 지금 쓸 수 있는가(충전식이면 충전이 1 이상, 아니면 대기시간이 0). 인양사 파일이 쓴다.
export function skillReady(p, id) {
  return p.chargeMax[id] > 0 ? p.charges[id] > 0 : p.cd[id] <= 0;
}

// 스킬을 쓴 순간 충전 하나를 쓰거나 대기시간을 시작한다. 충전이 가득이었으면 그때부터 타이머가 돈다.
export function spendSkill(p, id) {
  if (p.chargeMax[id] > 0) {
    if (p.charges[id] >= p.chargeMax[id]) p.cd[id] = p.cdMax[id];
    p.charges[id]--;
  } else {
    p.cd[id] = p.cdMax[id];
  }
}

function startDash(run, dirX, dirZ) {
  const p = run.player;
  p.dashT = SKILLS.dash.time;
  p.glideT = 0;   // 점멸은 활공을 끝낸다
  p.dashDirX = dirX; p.dashDirZ = dirZ;
  p.dashFromX = p.x; p.dashFromZ = p.z;
  p.cd.dash = p.cdMax.dash;
  const inv = SKILLS.dash.invuln + p.stats.dashInvulnBonus;   // 잔상 카드가 늘린다
  if (p.invulnT < inv) p.invulnT = inv;
  pushFx(run, FX.DASH, p.x, p.y, p.z, 0, 0, 0, null);
  const hook = DASH_START_HOOK[p.dashSkill];
  if (hook !== undefined) hook(run, dirX, dirZ, SKILLS.dash.dist, SKILLS.dash.time);   // 꼬리빛 추진(L12)
  const ev = run.ev;
  ev.target = null;
  ev.x = p.x; ev.y = p.y; ev.z = p.z;
  ev.kind = KIND.SKILL; ev.procCoef = 0; ev.isCrit = false; ev.damage = 0;
  ev.chainDepth = 0; ev.skill = 'dash'; ev.extraShot = false;
  ev.fromX = p.x; ev.fromZ = p.z;
  ev.toX = p.x + dirX * SKILLS.dash.dist; ev.toZ = p.z + dirZ * SKILLS.dash.dist;
  emit(run, 'onDash', ev);
}

function burnTick(run, amount) {
  const p = run.player;
  if (run.debug.god || p.invulnT > 0) return;
  p.hp -= amount;
  wickSave(run);
  if (p.hp < 0) p.hp = 0;
  pushFx(run, FX.DMG_NUM, p.x, p.y + 1.8, p.z, amount, DMG_STYLE.PLAYER, 0, null);
}

// 스킬 조준점을 AIM에 쓴다. 대상이 있으면 몸 중심, 없으면 카메라 정면 20 m. 대상을 돌려준다(없으면 null).
function aimPoint(run) {
  const p = run.player;
  const t = p.target;
  if (t !== null) {
    AIM.x = t.x; AIM.y = t.y + t.height * 0.5; AIM.z = t.z;
    return t;
  }
  const yaw = run.player.camera.yaw;
  AIM.x = p.x - msin(yaw) * SKILL_FALLBACK_DIST;
  AIM.z = p.z - mcos(yaw) * SKILL_FALLBACK_DIST;
  AIM.y = p.y + MUZZLE_HEIGHT;
  return null;
}

// 스킬 칸 slot의 최대 조준 거리. 파쇄탄과 궤도 낙하는 aimRange, 내리꽂기는 reach.
// 조준 칸 번호(0~2 스킬, 3 이동기)의 스킬 id
export function slotSkillId(run, slot) {
  return slot < 3 ? run.player.skills[slot] : CHARACTERS[run.player.charId].dash;
}

function aimRangeOf(run, slot) {
  const d = SKILL_DEFS[slotSkillId(run, slot)];
  return d.aimRange !== undefined ? d.aimRange : d.reach !== undefined ? d.reach : d.dist;
}

// 끌어서 시전한 목표점을 out(x, y, z)에 쓴다. y는 그 자리의 지면 높이다.
// mode 1: 끈 벡터 (u, v)를 조이스틱처럼 읽는다(화면 위쪽이 카메라 정면). 길이는 1로 자르고 사거리를 곱한다.
// mode 2: 화면 중심 시선이 지면과 만나는 점. 사거리를 넘으면 그 방향 사거리 지점으로 자르고, 지면을 못 만나면 카메라 정면 사거리 지점이다.
// 어느 쪽이든 PLAY_HALF 밖이면 안쪽으로 자른다. 미리 보기와 실제 시전이 이 함수 하나를 쓴다.
export function aimPoint2(run, slot, mode, u, v, out) {
  const p = run.player;
  const range = aimRangeOf(run, slot);
  const yaw = run.player.camera.yaw;
  let dx, dz;
  if (mode === 2) {
    const pose = run.player.camera.pose;
    dx = -msin(yaw) * range;
    dz = -mcos(yaw) * range;
    for (let s = AIM_RAY_STEP; s <= AIM_RAY_MAX; s += AIM_RAY_STEP) {
      const qx = pose.x + pose.fx * s;
      const qy = pose.y + pose.fy * s;
      const qz = pose.z + pose.fz * s;
      if (qy >= groundAt(run, qx, qz)) continue;
      dx = qx - p.x; dz = qz - p.z;
      const len = Math.sqrt(dx * dx + dz * dz);
      if (len > range) { dx *= range / len; dz *= range / len; }
      break;
    }
  } else {
    const len = Math.sqrt(u * u + v * v);
    if (len > 1) { u /= len; v /= len; }
    const sy = msin(yaw);
    const cy = mcos(yaw);
    dx = range * (cy * u - sy * v);
    dz = range * (-sy * u - cy * v);
  }
  let x = p.x + dx;
  let z = p.z + dz;
  if (x > PLAY_HALF) x = PLAY_HALF; else if (x < -PLAY_HALF) x = -PLAY_HALF;
  if (z > PLAY_HALF) z = PLAY_HALF; else if (z < -PLAY_HALF) z = -PLAY_HALF;
  out.x = x; out.z = z;
  out.y = groundAt(run, x, z);
  return out;
}

export function emitSkill(run, name, target, procCoef, x, y, z) {
  const sk = run.player.skills;
  const slot = sk[0] === name ? 0 : sk[1] === name ? 1 : sk[2] === name ? 2 : -1;
  if (slot >= 0) pushFx(run, FX.CAST, run.player.x, run.player.y, run.player.z, slot, 0, 0, null);   // 그리기 쪽 스킬 자세
  const ev = run.ev;
  ev.target = target;
  ev.x = x; ev.y = y; ev.z = z;
  ev.kind = KIND.SKILL; ev.procCoef = procCoef; ev.isCrit = false; ev.damage = 0;
  ev.chainDepth = 0; ev.skill = name; ev.extraShot = false;
  emit(run, 'onSkillUse', ev);
}

// 끌어서 시전(무기 스킬 설계 5장). mode는 0 자동 조준(지금), 1 끌기(u, v), 2 화면 중심. 봇은 항상 0이다.
function useShatter(run, mode, u, v) {
  const p = run.player;
  const id = p.skills[0] === 'fork' ? 'fork' : 'shatter';   // 갈래 파쇄탄(세트 4부위)도 같은 시전을 쓴다
  if (p.charges[id] <= 0) return;
  let target = null;
  if (mode > 0) {
    aimPoint2(run, 0, mode, u, v, AP);
    AIM.x = AP.x; AIM.y = AP.y + AIM_SHATTER_LIFT; AIM.z = AP.z;
  } else {
    target = aimPoint(run);
  }
  const ax = AIM.x, ay = AIM.y, az = AIM.z;
  const sp = p.stats.setDmg.shatter;
  const mult = (id === 'fork' ? SKILL_DEFS.fork.coef / SKILLS.shatter.coef : 1) * (sp > 0 ? 1 + sp / 100 : 1);
  if (!castShatter(run, mult, mode > 0)) return;
  if (p.charges[id] >= p.chargeMax[id]) p.cd[id] = p.cdMax[id];
  p.charges[id]--;
  emitSkill(run, id, target, SKILLS.shatter.procCoef, ax, ay, az);
}

function useOrbital(run, mode, u, v) {
  const p = run.player;
  if (p.cd.orbital > 0) return;
  let target = null;
  if (mode > 0) {
    aimPoint2(run, 1, mode, u, v, AP);
    AIM.x = AP.x; AIM.y = AP.y; AIM.z = AP.z;
  } else {
    target = aimPoint(run);
  }
  const ax = AIM.x, ay = AIM.y, az = AIM.z;
  p.cd.orbital = p.cdMax.orbital;
  // 기본 타격을 먼저 만든다. L4 처리기가 onSkillUse에서 이 타격을 찾아 coef를 줄이고 추가 타격을 만든다.
  // 전용 세트 2부위(인도등)면 피해가 오른다(SET_SKILL_DESIGN 3장)
  const sp = p.stats.setDmg.orbital;
  castOrbital(run, ax, az, sp > 0 ? 1 + sp / 100 : 1, 0);
  emitSkill(run, 'orbital', target, SKILLS.orbital.procCoef, ax, ay, az);
}

// 스킬 id -> 시전 함수(run, 시전 방식, u, v). 인양사 파일(kit_*.js)이 모듈 로드 때 자기 함수를 더한다.
export const SKILL_CAST = { shatter: useShatter, fork: useShatter, orbital: useOrbital, dive: useDive, rift: useDive }; // alloc-ok: 모듈 로드 때 한 번
// 이동기 id -> 시전 함수(run, dirX, dirZ). 'dash'(점멸 추진)는 stepMovement가 직접 처리하므로 여기 없다.
export const DASH_CAST = {}; // alloc-ok: 모듈 로드 때 한 번
// 공중 변형 스킬 id -> 공중 점프를 할 때 부를 함수(run). 인양사 파일이 모듈 로드 때 더한다. 점프 높이와 횟수는 건드리지 않는다
// 이동기 변형(L12)이 이동을 시작하는 순간 부르는 함수 표(키는 p.dashSkill)와 지연 타격 처리 표(키는 strike.variant). kit_move.js가 채운다
export const DASH_START_HOOK = {}; // alloc-ok: 모듈 로드 때 한 번
export const STRIKE_HOOK = {}; // alloc-ok: 모듈 로드 때 한 번
export const AIR_JUMP_HOOK = {}; // alloc-ok: 모듈 로드 때 한 번
// 기본 공격 방식(attack 표의 mode) -> 판정 함수(run, target, atk). shot은 fireWeapon이 직접 처리한다.
export const ATTACK_CAST = {}; // alloc-ok: 모듈 로드 때 한 번

// 이동기를 점멸 추진의 이동 경로로 실행한다(`dashT`, `moveBody`). 속도는 방향 벡터의 크기로 맞춘다: stepMovement는 방향 x 40 m/s로 움직이므로
// 크기를 (dist / time) / 40으로 주면 time초 동안 dist만큼 간다. stepMovement 본문은 그대로다.
// asMove가 참이면 이동기다: 잔상 카드의 무적 보너스를 더하고 onDash를 낸다(L8 꼬리별 불길이 이 사건을 받는다). 가르기처럼 공격 스킬의 달리기는 거짓이다.
export function startDashWith(run, dirX, dirZ, dist, time, invuln, asMove = true) {
  const p = run.player;
  const k = dist / time / DASH_SPEED;
  p.dashT = time;
  p.dashUpT = 0;
  p.glideT = 0;
  p.dashDirX = dirX * k; p.dashDirZ = dirZ * k;
  p.dashFromX = p.x; p.dashFromZ = p.z;
  const inv = asMove ? invuln + p.stats.dashInvulnBonus : invuln;
  if (p.invulnT < inv) p.invulnT = inv;
  if (!asMove) return;
  const hook = DASH_START_HOOK[p.dashSkill];
  if (hook !== undefined) hook(run, dirX, dirZ, dist, time);   // 이동기 변형(L12)
  const ev = run.ev;
  ev.target = null;
  ev.x = p.x; ev.y = p.y; ev.z = p.z;
  ev.kind = KIND.SKILL; ev.procCoef = 0; ev.isCrit = false; ev.damage = 0;
  ev.chainDepth = 0; ev.skill = CHARACTERS[run.player.charId].dash; ev.extraShot = false;
  ev.fromX = p.x; ev.fromZ = p.z;
  ev.toX = p.x + dirX * dist; ev.toZ = p.z + dirZ * dist;
  emit(run, 'onDash', ev);
}

// 막 시작한 돌진을 공중 적 쪽으로 기울인다(WEAPON_CLASS_DESIGN 3.4). rise m를 upT초 동안 솟고, 남은 돌진은 그 높이에서 수평으로 간다.
// 높이는 마지막으로 디딘 높이 + 이단 점프 상한(AIR_JUMP.cap)을 넘지 않는다(stepMovement의 상한 자르기와 같다). 상한에 닿으면 rise를 줄인다.
export function riseDash(run, rise, upT) {
  const p = run.player;
  const base = p.onGround ? p.y : p.airBaseY;
  const room = base + AIR_JUMP.cap - p.y;
  if (rise > room) rise = room;
  if (!(rise > RISE_MIN) || !(upT > 0)) return 0;
  if (p.onGround) { p.airBaseY = p.y; p.airJumps = airJumpCount(run); }
  p.onGround = false;
  p.coyoteT = 0;
  p.dashVY = rise / upT;
  p.dashUpT = upT;
  return rise;
}

// 이동 입력(없으면 카메라 정면)이 가리키는 수평 단위 방향을 DIR에 쓴다. 이동기 시전 함수가 쓴다.
const DIR = { x: 0, z: 0 }; // alloc-ok: 모듈 로드 때 한 번. 이동 방향 출력
export function moveDirOf(run, out) {
  const input = run.player.input;
  const sy = msin(run.player.camera.yaw);
  const cy = mcos(run.player.camera.yaw);
  const mx = input.moveX;
  const my = input.moveY;
  const ml = Math.sqrt(mx * mx + my * my);
  if (ml > 0.05) {
    out.x = (cy * mx - sy * my) / ml;
    out.z = (-sy * mx - cy * my) / ml;
  } else {
    out.x = -sy;
    out.z = -cy;
  }
  return out;
}

// 이동기 방향을 out에 쓴다. 끌어서 쓰는 이동기(aim 'dir', 노을의 스침)는 드래그한 쪽이고,
// 탭이면 조이스틱 방향, 조이스틱도 밀지 않았으면 조준 대상 쪽, 대상도 없으면 카메라 정면이다. 다른 이동기는 moveDirOf와 같다.
function dashDirOf(run, out) {
  const input = run.player.input;
  const p = run.player;
  if (aimKindOf(CHARACTERS[run.player.charId].dash) === 'dir') {
    if (input.castModes[3] > 0) {
      aimPoint2(run, 3, input.castModes[3], input.castUs[3], input.castVs[3], AP);
      const dx = AP.x - p.x;
      const dz = AP.z - p.z;
      const l = Math.sqrt(dx * dx + dz * dz);
      if (l > 1e-3) { out.x = dx / l; out.z = dz / l; return out; }
    }
    const mx = input.moveX;
    const my = input.moveY;
    if (mx * mx + my * my <= 0.0025 && p.target !== null) {
      const dx = p.target.x - p.x;
      const dz = p.target.z - p.z;
      const l = Math.sqrt(dx * dx + dz * dz);
      if (l > 1e-3) { out.x = dx / l; out.z = dz / l; return out; }
    }
  }
  return moveDirOf(run, out);
}

// 이동, 점멸, 점프(부양구 위면 비행), 중력, 충돌, 지면 붙이기.
function stepMovement(run, dt) {
  const p = run.player;
  const input = run.player.input;
  const st = p.stats;
  const cam = run.player.camera;
  cam.wantDist = CAMERA_DIST;
  // 이동은 카메라 기준. 카메라 앞은 yaw 0에서 -z.
  const sy = msin(cam.yaw);
  const cy = mcos(cam.yaw);
  let mx = input.moveX;
  let my = input.moveY;
  const ml = Math.sqrt(mx * mx + my * my);
  if (ml > 1) { mx /= ml; my /= ml; }
  const wx = cy * mx - sy * my;     // 이동 방향(세계 좌표)
  const wz = -sy * mx - cy * my;

  // 기믹 구역(테마 설계 3.6): 서 있는 자리의 종류. 처음 들어서면 스테이지당 한 번 알림을 띄운다
  const fk = run.layout && run.stageDef && run.layout.fields !== undefined ? fieldAt(run.layout, p.x, p.z) : 0;
  // 쇳물 못은 땅에 닿아 있을 때만 해당한다(점프, 활공, 낙하 중 위를 지나가면 안 탄다)
  const onLava = fk === FIELD.lava && (p.onGround || p.y - heightAt(run.layout, p.x, p.z) <= LAVA_AIR_GAP);
  if (fk !== 0 && !run.fieldSeen && (fk !== FIELD.lava || onLava)) {
    run.fieldSeen = true;
    const gm = run.stageDef.gimmick;
    pushFx(run, FX.TOAST, 0, 0, 0, 0, 0, 0, gm.toastAirJump !== undefined && CHARACTERS[run.player.charId].air === 'double' ? gm.toastAirJump : gm.toast);
  }

  // 쇳물 못: 닿아 있는 동안 초당 최대 체력의 일부가 들어가고, 벗어나도 1초 더 탄다. 작열 화상과 따로 센다.
  if (onLava) {
    if (p.lavaT <= 0) p.lavaTickT = BURN_TICK;
    p.lavaT = 1;
  }

  if (input.dash) {
    input.dash = false;
    if (p.cd.dash <= 0 && p.dashT <= 0) {
      if (ml > 0.05) startDash(run, wx / ml, wz / ml);
      else startDash(run, -sy, -cy);
    }
  }

  if (p.dashT > 0) {
    // 마지막 프레임은 남은 시간만큼만 움직여 이동 거리를 정확히 맞춘다
    const step = p.dashT < dt ? p.dashT : dt;
    p.vx = p.dashDirX * DASH_SPEED * step / dt;
    p.vz = p.dashDirZ * DASH_SPEED * step / dt;
    p.dashT -= step;
  } else {
    let speed = BASE_MOVE_SPEED * (1 + st.moveSpdPct / 100);
    if (p.slowT > 0) speed *= 1 - p.slowPct;
    if (p.onGround && (fk === FIELD.tailwind || fk === FIELD.drift)) speed *= 1 + run.stageDef.gimmick.movePct / 100; // 순풍 물길, 깊은 눈
    if (p.glideT > 0 && !p.onGround) {
      // 활공(스킬 설계 4.2): 이동 속도의 배수. 조이스틱 방향으로 가고, 놓으면 카메라 정면으로 간다.
      speed *= SKILL_DEFS[CHARACTERS[run.player.charId].air].speedMult;
      if (fk === FIELD.updraft) speed *= run.stageDef.gimmick.glideMult; // 상승 기류 안에서는 천천히 날아 구역을 벗어나기 전에 뜬다
      if (ml > 0.05) { p.vx = wx / ml * speed; p.vz = wz / ml * speed; }
      else { p.vx = -sy * speed; p.vz = -cy * speed; }
    } else {
      p.vx = wx * speed;
      p.vz = wz * speed;
    }
  }

  const layout = run.layout;
  // 가파른 면 위에 서 있으면 서지 못하고 내리막으로 미끄러진다(지형 설계 2.3의 4번). 점프도 안 된다.
  p.sliding = false;
  if (layout && p.onGround && p.dashT <= 0 && steepAt(layout, p.x, p.z)) p.sliding = true;

  // 지금 서 있는 부양구(HUD의 점프 버튼 강조도 이 값을 읽는다)
  p.padIdx = layout && p.onGround && !p.sliding && p.dashT <= 0 ? padIndexAt(layout, p.x, p.y, p.z, PAD_RADIUS) : -1;
  if (p.onGround) {
    p.hoverUsed = false;
    p.airJumps = airJumpCount(run);
    p.airJumped = false;
    p.noeulT[5] = 0;
    p.airBaseY = p.y;
    p.riding = false;
  }
  const airId = CHARACTERS[run.player.charId].air;
  if (input.jump) {
    input.jump = false;
    if (p.padIdx >= 0) {
      startFlight(run, p.padIdx);
      return;
    }
    if ((p.onGround || p.coyoteT > 0) && !p.sliding) {
      const jm = CHARACTERS[run.player.charId].jumpMult;   // 인양사별 점프 높이 배수(노을 1.25). 없으면 1
      const v0 = jm === undefined ? JUMP_SPEED : JUMP_SPEED * Math.sqrt(jm);
      p.vy = fk === FIELD.bounce ? v0 * Math.sqrt(run.stageDef.gimmick.jumpMult) : v0; // 울림 수정판 위에서는 점프 높이가 배(속도는 높이의 제곱근 비)
      p.onGround = false; p.coyoteT = 0;
    } else if (p.glideT > 0) {
      p.glideT = 0;   // 한 번 더 누르면 접고 떨어진다
    } else if (airId === 'double') {
      if (p.riding) p.riding = false;   // 기류를 타는 중에 다시 누르면 내린다
      else if (!p.onGround && p.diveDur <= 0) airJump(run, fk);
    } else if (!p.onGround && p.airJumps > 0 && p.diveDur <= 0 && fk !== FIELD.updraft) {
      airJump(run, fk);   // 허공 발판(SET_SKILL_DESIGN 1.2): 공중 점프가 남았으면 활공보다 먼저 쓴다. 상승 기류 안에서는 건너뛰고 바로 활공한다
    } else if (!p.onGround && p.cd[airId] <= 0 && !(p.hoverUsed && airId === 'hover')) {
      startGlide(run);
    }
  }
  if (p.glideT > 0) {
    p.glideT -= dt;
    if (p.glideT < 0) p.glideT = 0;
    if (!p.onGround) cam.wantDist = PAD_CAMERA_DIST;
  }
  if (p.dashUpT > 0) {
    // 공중 적을 향한 돌진의 솟는 구간: 중력 없이 정한 속도로 오른다. 마지막 프레임은 남은 시간만큼만 오른다
    const s = p.dashUpT < dt ? p.dashUpT : dt;
    p.vy = p.dashVY * s / dt;
    p.dashUpT -= s;
    p.y += p.vy * dt;
    if (p.dashUpT <= 0) p.vy = 0;   // 다 솟으면 그 자리에서 떨어지기 시작한다
    if (p.y > p.airBaseY + AIR_JUMP.cap) { p.y = p.airBaseY + AIR_JUMP.cap; p.vy = 0; p.dashUpT = 0; }
    if (p.y > p.fallTop) p.fallTop = p.y;
  } else if (!p.onGround) {
    p.vy -= (fk === FIELD.lowgrav ? GRAVITY * run.stageDef.gimmick.gravMult : GRAVITY) * dt;
    if (p.glideT > 0) {
      const fs = SKILL_DEFS[CHARACTERS[run.player.charId].air].fallSpeed;
      if (p.vy < -fs) p.vy = -fs;
    }
    // 상승 기류(테마 설계 3.6): 구역 안에서 활공하면 위로 뜬다. 상한은 그 자리 지면 + 절벽 한 단(7 m) + 3 m
    if (p.glideT > 0 && fk === FIELD.updraft) {
      const cap = heightAt(layout, p.x, p.z) + run.stageDef.gimmick.capAbove;
      if (p.y < cap) p.vy = run.stageDef.gimmick.rise;
      else if (p.vy > 0) p.vy = 0;
    }
    // 이단 점프로 기류를 타는 중(노을): 구역 안에서는 활공과 같은 속도와 상한으로 뜨고, 구역을 벗어나면 끝난다
    if (p.riding) {
      if (fk !== FIELD.updraft) p.riding = false;
      else {
        const cap = heightAt(layout, p.x, p.z) + run.stageDef.gimmick.capAbove;
        if (p.y < cap) p.vy = run.stageDef.gimmick.rise;
        else if (p.vy > 0) p.vy = 0;
      }
    }
    p.y += p.vy * dt;
    // 공중 점프의 높이 상한: 마지막으로 디딘 높이 + cap. 중력이 다른 구역으로 넘어가도 넘지 않는다. 노을은 늘, 다른 인양사는 공중 점프를 쓴 공중에서만 건다.
    // 기류를 탈 때와 상승 기류 안에서 활공할 때는 기류 상한을 따른다(SET_SKILL_DESIGN 1.3)
    if ((airId === 'double' || p.airJumped) && !p.riding && !(p.glideT > 0 && fk === FIELD.updraft) && p.y > p.airBaseY + AIR_JUMP.cap) {
      p.y = p.airBaseY + AIR_JUMP.cap;
      if (p.vy > 0) p.vy = 0;
    }
    if (p.y > p.fallTop) p.fallTop = p.y;
  }

  if (p.sliding) {
    SL.ox = p.x;
    SL.oz = p.z;
    slideBody(layout, p.x, p.z, dt, SL);
    p.x = SL.x;
    p.z = SL.z;
  } else if (layout) {
    // 같은 이동 함수를 적도 쓴다. 오르막 가파른 면은 막히고, 내리막 가파른 면으로 나가면 떨어진다.
    // 소품에 밀려 가파른 면으로 들어가지 않게, 소품 충돌을 목표 지점에 먼저 적용한 뒤 지형 규칙을 건다.
    resolveCollision(layout, p.x + p.vx * dt, p.z + p.vz * dt, PLAYER_RADIUS, COL);
    moveBody(layout, p.x, p.z, p.y, COL.x, COL.z, p.onGround, MB);
    p.x = MB.x;
    p.z = MB.z;
    if (MB.fall && p.onGround) { p.onGround = false; p.coyoteT = COYOTE_TIME; p.vy = 0; }
  } else {
    p.x += p.vx * dt;
    p.z += p.vz * dt;
  }
  if (layout) {
    resolveCollision(layout, p.x, p.z, PLAYER_RADIUS, COL);
    p.x = COL.x;
    p.z = COL.z;
    if (p.sliding) {
      // 내리막 쪽 소품에 막혀 제자리에 갇히면 소품 주변을 따라 옆으로 비껴 미끄러진다
      const sx = SL.x - SL.ox;
      const sz = SL.z - SL.oz;
      const sl = Math.sqrt(sx * sx + sz * sz);
      const mx = p.x - SL.ox;
      const mz = p.z - SL.oz;
      if (sl > 1e-9 && mx * mx + mz * mz < sl * sl * SLIDE_STUCK_FRAC * SLIDE_STUCK_FRAC) {
        resolveCollision(layout, p.x - (sz / sl) * sl, p.z + (sx / sl) * sl, PLAYER_RADIUS, COL);
        p.x = COL.x;
        p.z = COL.z;
      }
    }
  }
  const gy = groundAt(run, p.x, p.z);
  if (p.onGround) {
    p.y = gy;
    p.vy = 0;
    p.fallTop = gy;
  } else if (p.y <= gy) {
    // 낙하 피해는 없다. 14 m 이상 떨어져 닿으면 먼지와 카메라 눌림만 준다(수직 설계 2장)
    if (p.fallTop - gy >= LAND_DIP_FALL) {
      pushFx(run, FX.LAND, p.x, gy, p.z, p.fallTop - gy, 0, 0, null);
      cam.dipT = LAND_DIP_TIME;
    }
    p.y = gy;
    p.vy = 0;
    p.fallTop = gy;
    p.onGround = true;
    p.glideT = 0;
    p.dashUpT = 0;
    // 돌진 중 벽 가장자리의 가파른 칸에 내려앉으면 돌진을 끝낸다. 남은 돌진이 미끄러짐 없이 윗면으로 들어가 층을 오르는 것을 막는다(노을)
    if (airId === 'double' && p.dashT > 0 && layout && steepAt(layout, p.x, p.z)) p.dashT = 0;
    // 가파른 면에 내려앉으면 다음 프레임부터 미끄러진다
  }
}

// 활공 시작(스킬 설계 4.2). 대기시간은 펴는 순간부터 돈다. 위로 솟는 속도는 최소 liftMin이라 정점에서 펴면 조금 더 뜬다.
// 활공이나 체공(나래)의 지속 시간. 추진 연료통은 지속 +0.3초씩 최대 +1.5초, 긴 날개 카드는 장당 +0.5초다.
export function glideDuration(run) {
  const p = run.player;
  const fuel = p.stackN.fuel * BOOSTS.fuel.per;
  return SKILL_DEFS[CHARACTERS[run.player.charId].air].dur + (fuel > BOOSTS.fuel.max ? BOOSTS.fuel.max : fuel) + 0.5 * p.cards.loft;
}

function startGlide(run) {
  const p = run.player;
  const air = CHARACTERS[run.player.charId].air;
  const G = SKILL_DEFS[air];
  p.glideT = glideDuration(run);
  p.hoverUsed = true;
  p.cd[air] = p.cdMax[air];
  let lift = G.liftMin;
  if (p.airJumped) {
    // 공중 점프를 쓴 공중에서는 펴는 순간의 솟는 속도도 상한까지 남은 높이로 자른다(SET_SKILL_DESIGN 1.3)
    const room = p.airBaseY + AIR_JUMP.cap - p.y;
    const v = room > 0 ? Math.sqrt(2 * GRAVITY * room) : 0;
    if (v < lift) lift = v;
  }
  if (p.vy < lift) p.vy = lift;
  pushFx(run, FX.GLIDE, p.x, p.y, p.z, 0, 0, 0, null);
}

// 이단 점프(WEAPON_CLASS_DESIGN 3.1). 상승 기류 안이면 횟수를 쓰지 않고 기류를 탄다.
// 솟는 속도는 9.49 m/s와 상한까지 남은 높이로 닿는 속도 중 작은 쪽이다. 지금 더 빨리 솟는 중이면 그대로 둔다.
function airJump(run, fk) {
  const p = run.player;
  if (fk === FIELD.updraft) {
    p.riding = true;
    pushFx(run, FX.AIR_JUMP, p.x, p.y, p.z, 0, 0, 0, null);
    return;
  }
  if (p.airJumps <= 0) return;
  const nth = p.airJumpMax - p.airJumps;   // 이번 공중의 몇 번째 공중 점프인가(0부터). 1 이상이면 고리를 두 겹으로 그린다
  p.airJumps--;
  p.airJumped = true;
  const hook = AIR_JUMP_HOOK[p.airSkill];
  if (hook !== undefined) hook(run);   // 공중 변형(L13)이 공중 점프에 공격을 더한다
  const g = fk === FIELD.lowgrav ? GRAVITY * run.stageDef.gimmick.gravMult : GRAVITY;
  const room = p.airBaseY + AIR_JUMP.cap - p.y;
  let v = room > 0 ? Math.sqrt(2 * g * room) : 0;
  if (v > AIR_JUMP_SPEED) v = AIR_JUMP_SPEED;
  if (p.vy < v) p.vy = v;
  p.coyoteT = 0;
  pushFx(run, FX.AIR_JUMP, p.x, p.y, p.z, nth > 0 ? 1 : 0, 0, 0, null);
}

// 한 공중의 공중 점프 횟수. 인양사 표의 airJumps(노을 1, 다른 인양사 0)에 허공 발판(L11)이면 1을 더한 값이다. refreshPlayerStats가 채운다
export function airJumpCount(run) {
  return run.player.airJumpMax;
}

// 이단 점프 횟수를 되찾는다(노을의 가르기와 스침이 부른다)
export function refillAirJump(run) {
  run.player.airJumps = airJumpCount(run);
}

// 부양구 비행 시작(수직 설계 2장). 현재 위치에서 착지점까지 고정 포물선을 탄다.
function startFlight(run, idx) {
  const p = run.player;
  const pad = run.layout.pads[idx];
  p.flightPad = idx;
  p.flightT = 0;
  p.flightDur = pad.time;
  p.flightX0 = p.x; p.flightY0 = p.y; p.flightZ0 = p.z;
  p.onGround = false;
  p.vx = 0; p.vy = 0; p.vz = 0;
  p.coyoteT = 0;
  p.padIdx = -1;
  pushFx(run, FX.PAD_LAUNCH, pad.x, pad.y, pad.z, pad.h, 0, 0, null);
}

// 비행 한 프레임. 이동, 점프, 점멸 입력은 버리고 위치를 포물선으로 정한다. moveBody와 소품 충돌을 거치지 않는다.
// 무적은 없다. 사격과 스킬은 stepPlayer가 이어서 처리한다.
function stepFlight(run, dt) {
  const p = run.player;
  const input = run.player.input;
  input.jump = false;
  input.dash = false;
  const pad = run.layout.pads[p.flightPad];
  p.flightT += dt;
  run.player.camera.wantDist = PAD_CAMERA_DIST;
  if (p.flightT >= p.flightDur) {
    p.x = pad.lx;
    p.z = pad.lz;
    p.y = groundAt(run, p.x, p.z);
    p.vx = 0; p.vy = 0; p.vz = 0;
    p.onGround = true;
    p.flightDur = 0;
    p.flightPad = -1;
    p.fallTop = p.y;
    run.player.camera.wantDist = CAMERA_DIST;
    pushFx(run, FX.LAND, p.x, p.y, p.z, 0, 0, 0, null);
    return;
  }
  padFlightFrom(pad, p.flightX0, p.flightY0, p.flightZ0, p.flightT, FL);
  p.x = FL.x; p.y = FL.y; p.z = FL.z;
  p.vy = pad.g * (pad.ts - p.flightT);
  p.vx = 0; p.vz = 0;
  if (p.y > p.fallTop) p.fallTop = p.y;   // 비행 중 내리꽂기의 낙차가 정점 높이를 쓰게 한다
}

// 내리꽂기(스킬 설계 2.3). 대상이 있으면 그 발밑, 없으면 카메라 정면을 목표로 하고, 수평 reach 안에서 먼 쪽부터 착지점을 고른다.
// 맞는 점이 없으면 제자리에서 솟았다 내려찍는다. 스킬은 항상 나간다.
// 착지점 고르기. (dx, dz)는 목표까지 수평 벡터(사거리 안으로 잘린 것)다. 목표 쪽 끝에서 출발점 쪽으로 DIVE_SAMPLES개를 훑어
// 첫 번째로 맞는 점을 out(x, y, z)에 쓴다. 맞는 점이 없으면 제자리다. 미리 보기와 실제 시전이 같은 함수를 쓴다.
export function diveLanding(run, dx, dz, out) {
  const p = run.player;
  const layout = run.layout;
  const D = SKILLS.dive;
  const y0 = p.y;
  const hop = p.onGround ? D.hop : 0;
  let lx = p.x, lz = p.z, ly = groundAt(run, lx, lz);
  for (let i = DIVE_SAMPLES; i >= 1; i--) {
    const f = i / DIVE_SAMPLES;
    let qx = p.x + dx * f;
    let qz = p.z + dz * f;
    if (layout) {   // 착지 때 소품에서 밀려나므로 검사도 밀어낸 뒤의 점에 건다
      resolveCollision(layout, qx, qz, PLAYER_RADIUS, COL);
      qx = COL.x; qz = COL.z;
    }
    if (qx > PLAY_HALF || qx < -PLAY_HALF || qz > PLAY_HALF || qz < -PLAY_HALF) continue;
    const qy = groundAt(run, qx, qz);
    if (qy > y0 + STEP_H) continue;
    if (layout && steepAt(layout, qx, qz)) continue;
    let clear = true;
    for (let k = 1; k <= DIVE_PATH_POINTS; k++) {
      const s = k / (DIVE_PATH_POINTS + 1);
      const sx = p.x + (qx - p.x) * s;
      const sz = p.z + (qz - p.z) * s;
      const sy = y0 + (qy - y0) * s * s + hop * 4 * s * (1 - s);
      if (sy <= groundAt(run, sx, sz) + DIVE_PATH_CLEAR) { clear = false; break; }
    }
    if (!clear) continue;
    lx = qx; lz = qz; ly = qy;
    break;
  }
  out.x = lx; out.y = ly; out.z = lz;
  return out;
}

function useDive(run, mode, u, v) {
  const p = run.player;
  const id = p.skills[2] === 'rift' ? 'rift' : 'dive';   // 균열 낙하(세트 4부위)도 같은 이동과 낙차 계산을 쓴다
  if (p.cd[id] > 0 || p.diveDur > 0) return;
  const D = SKILLS.dive;
  const layout = run.layout;
  const target = mode > 0 ? null : p.target;
  let dx, dz;
  if (mode > 0) {
    aimPoint2(run, 2, mode, u, v, AP);
    dx = AP.x - p.x; dz = AP.z - p.z;
  } else if (target !== null) {
    dx = target.x - p.x; dz = target.z - p.z;
    const len = Math.sqrt(dx * dx + dz * dz);
    if (len > D.reach) { dx *= D.reach / len; dz *= D.reach / len; }
  } else {
    dx = -msin(run.player.camera.yaw) * D.fallbackReach;
    dz = -mcos(run.player.camera.yaw) * D.fallbackReach;
  }
  const grounded = p.onGround;
  const y0 = p.y;
  const hop = grounded ? D.hop : 0;
  const top = grounded ? y0 : (p.fallTop > y0 ? p.fallTop : y0);   // 이번 공중 최고점
  diveLanding(run, dx, dz, LAND);
  const lx = LAND.x, ly = LAND.y, lz = LAND.z;
  let fall = top - ly;   // 실제 낙차. 이동 시간, 무적, 착지 연출은 이 값을 쓴다
  if (fall < 0) fall = 0;
  if (fall > D.hMax) fall = D.hMax;
  let h = (top - ly > 0 ? top - ly : 0) + p.stackN.amp * BOOSTS.amp.per;   // 낙하 증폭기: 계수와 반경만 낙차를 더 높게 쳐 준다
  if (h > D.hMax) h = D.hMax;
  const dur = D.timeBase + D.timePerM * fall;
  // 부양구 비행과 점멸은 끊고 그 자리에서 시작한다
  p.flightDur = 0; p.flightT = 0; p.flightPad = -1; p.padIdx = -1;
  p.dashT = 0; p.sliding = false; p.glideT = 0;
  p.diveT = 0; p.diveDur = dur; p.diveH = h; p.diveFall = fall; p.diveHop = hop; p.diveEcho = false;
  p.diveLayout = layout;
  p.diveStageT = run.stageTime;
  p.diveX0 = p.x; p.diveY0 = y0; p.diveZ0 = p.z;
  p.diveX1 = lx; p.diveY1 = ly; p.diveZ1 = lz;
  p.onGround = false; p.coyoteT = 0;
  p.vx = 0; p.vy = 0; p.vz = 0;
  p.cd[id] = p.cdMax[id];
  if (p.invulnT < dur + D.tail) p.invulnT = dur + D.tail;
  pushFx(run, FX.DIVE, p.x, y0, p.z, 0, dur, fall, null);
  emitSkill(run, id, target, D.procCoef, lx, ly, lz);
}

// 내리꽂기 이동 한 프레임. 이동, 점프, 점멸 입력은 버리고 위치를 곡선으로 정한다. moveBody와 소품 충돌은 거치지 않는다.
function stepDive(run, dt) {
  const p = run.player;
  const input = run.player.input;
  const cam = run.player.camera;
  input.jump = false;
  input.dash = false;
  if (p.diveLayout !== run.layout || run.stageTime < p.diveStageT) {   // 이동 중 스테이지가 바뀌면 그대로 끊는다(배치 객체가 같아도 스테이지 시간은 0으로 돌아간다)
    p.diveDur = 0; p.diveEcho = false; p.fallTop = p.y;
    return;
  }
  p.diveStageT = run.stageTime;
  p.diveT += dt;
  cam.wantDist = PAD_CAMERA_DIST;
  p.vx = 0; p.vy = 0; p.vz = 0;
  if (p.diveT < p.diveDur) {
    const s = p.diveT / p.diveDur;
    p.x = p.diveX0 + (p.diveX1 - p.diveX0) * s;
    p.z = p.diveZ0 + (p.diveZ1 - p.diveZ0) * s;
    p.y = p.diveY0 + (p.diveY1 - p.diveY0) * s * s + p.diveHop * 4 * s * (1 - s);
    p.fallTop = p.y;
    return;
  }
  // 착지. 소품 충돌을 한 번 걸고 지면에 붙인다.
  p.x = p.diveX1; p.z = p.diveZ1;
  if (run.layout) {
    resolveCollision(run.layout, p.x, p.z, PLAYER_RADIUS, COL);
    p.x = COL.x;
    p.z = COL.z;
  }
  const gy = groundAt(run, p.x, p.z);
  p.y = gy;
  p.onGround = true;
  p.fallTop = gy;
  p.diveDur = 0;
  cam.wantDist = CAMERA_DIST;
  const rift = p.skills[2] === 'rift';
  const D = rift ? SKILL_DEFS.rift : SKILLS.dive;
  const h = p.diveH;
  const sp = p.stats.setDmg.dive;
  const sm = sp > 0 ? 1 + sp / 100 : 1;
  const coef = (D.coef + D.coefPerM * h) * sm;
  const radius = D.radius + (rift ? 0 : D.radiusPerM * h);
  const fall = p.diveFall;
  if (fall >= LAND_DIP_FALL) {
    pushFx(run, FX.LAND, p.x, gy, p.z, fall, 0, 0, null);
    cam.dipT = LAND_DIP_TIME;
  }
  pushFx(run, FX.DIVE, p.x, gy, p.z, 1, radius * (1 + p.stats.aoePct / 100), fall, null);
  explodeDive(run, p.x, gy, p.z, radius, coef, D.procCoef, D.stun, SKILLS.dive.hitDy);
  if (rift) riftCrack(run, h, sm);
  if (p.diveEcho) {
    // L10: 착지 뒤 같은 자리에 충격파가 한 번 더 난다
    p.diveEcho = false;
    const E = LEGENDARIES.L10.p;
    spawnStrike(run, OWNER.PLAYER, STRIKE.DIVE, p.x, p.z, radius, E.delay, coef * E.dmgMult, 0, D.procCoef, D.stun);
  }
}

// 균열 낙하: 착지점에서 뛰어든 방향으로 구간 4개가 0.15초 간격으로 차례로 터진다. 구간마다 피해 = 150% + 낙차 1 m당 7%.
// 균열은 수평으로만 뻗는다. 뛰어든 거리가 0.5 m보다 짧으면 카메라 방향이다.
function riftCrack(run, h, sm) {
  const p = run.player;
  const R = SKILL_DEFS.rift;
  let dx = p.diveX1 - p.diveX0;
  let dz = p.diveZ1 - p.diveZ0;
  let len = Math.sqrt(dx * dx + dz * dz);
  if (len < 0.5) { dx = -msin(p.camera.yaw); dz = -mcos(p.camera.yaw); len = 1; }
  dx /= len; dz /= len;
  const c = (R.crackCoef + R.crackPerM * h) * sm;
  for (let k = 0; k < R.segments; k++) {
    const d = R.segLen * (k + 0.5);
    spawnStrike(run, OWNER.PLAYER, STRIKE.ORBITAL, p.x + dx * d, p.z + dz * d, R.segRadius, R.segGap * (k + 1), c, 0, R.procCoef, 0);
  }
}

const SIDE_MELEE_RANGE = SIDEARM_MELEE.range;   // 근접 인양사의 보조 무장 발동 거리(수평 m, WEAPON_CLASS_DESIGN 2.2)
const MELEE_SEEK = 7;             // 근접 인양사가 조준 대상을 찾는 거리(m). 사거리보다 멀면 공격 때 내디딘다
const LUNGE_MAX = 2.5;            // 내딛는 최대 거리(m)
const LUNGE_TIME = 0.08;          // 내딛는 시간(초)
const LUNGE_IN = 0.5;             // 사거리 안으로 이만큼 더 들어간다(m)

// 수평 거리 r 안에서 가장 가까운 맞힐 수 있는 적(보스 포함). 거리가 같으면 칸 번호가 작은 쪽이다. 없으면 null.
function nearestWithin(run, r) {
  const p = run.player;
  let best = null;
  let bd = r * r;
  for (let i = 0; i <= ENEMY_CAP; i++) {
    const e = i < ENEMY_CAP ? run.enemies[i] : run.boss;
    if (!e.alive || e.despawnT > 0) continue;
    const d2 = dist2XZ(e.x, e.z, p.x, p.z);
    if (d2 < bd && lineOfSight(run, p.x, p.y + MUZZLE_HEIGHT, p.z, e.x, e.y + e.height * 0.5, e.z)) { bd = d2; best = e; }
  }
  return best;
}

// 순서: 상태 시간 감소, 시점, 이동과 점멸, 점프와 중력, 충돌, 재생과 화상, 조준, 발사, 스킬 입력.
export function stepPlayer(run, dt) {
  const p = run.player;
  const input = run.player.input;
  const st = p.stats;
  const cam = run.player.camera;

  tickTimers(p, dt);
  applyLook(cam, input);

  if (p.hp <= 0) {
    p.vx = 0; p.vz = 0;
    input.jump = false; input.dash = false; input.skillA = false; input.skillB = false; input.skillC = false;
    input.castModes[0] = 0; input.castModes[1] = 0; input.castModes[2] = 0; input.castModes[3] = 0;
    return;
  }
  if (p.holdT > 0) {
    // 몸이 그 자리에 묶여 있다(번개 칼춤, SET_SKILL_DESIGN 2.3). 끝내는 것은 인양사 실행기다. 여기서는 안전장치로만 줄인다
    p.holdT = p.holdT > dt ? p.holdT - dt : 0;
    p.vx = 0; p.vy = 0; p.vz = 0;
    input.jump = false; input.dash = false; input.skillA = false; input.skillB = false; input.skillC = false;
    input.castModes[0] = 0; input.castModes[1] = 0; input.castModes[2] = 0; input.castModes[3] = 0;
    return;
  }

  // 이동기가 점멸 추진이 아닌 인양사는 대시 입력을 여기서 받아 자기 시전 함수로 보낸다(stepMovement는 'dash'만 안다).
  if (input.dash && CHARACTERS[run.player.charId].dash !== 'dash') {
    input.dash = false;
    const dashFn = DASH_CAST[CHARACTERS[run.player.charId].dash];
    if (dashFn !== undefined && p.diveDur <= 0 && p.flightDur <= 0 && p.dashT <= 0) {
      dashDirOf(run, DIR);
      dashFn(run, DIR.x, DIR.z);
    }
  }
  input.castModes[3] = 0;

  if (p.diveDur > 0) stepDive(run, dt);
  else if (p.flightDur > 0) {
    if (input.jump && CHARACTERS[run.player.charId].air !== 'double' && p.cd[CHARACTERS[run.player.charId].air] <= 0) {
      // 비행 중 점프 입력은 비행을 끊고 활공을 편다
      p.flightDur = 0; p.flightT = 0; p.flightPad = -1; p.padIdx = -1;
      p.coyoteT = 0;
      p.onGround = false;
      p.vy = Math.min(p.vy, SKILL_DEFS[CHARACTERS[run.player.charId].air].liftMin);   // 비행 중 상승 속도를 들고 나가면 정점보다 높이 오른다
      stepMovement(run, dt);
    } else stepFlight(run, dt);
  } else stepMovement(run, dt);

  // 재생, 화상
  const regen = st.maxHp * st.regenPct + st.regenFlat;
  if (p.hp < st.maxHp && regen > 0) {
    p.regenAcc += regen * dt;
    if (p.regenAcc >= 1) {
      healPlayer(run, p.regenAcc);
      p.regenAcc = 0;
    }
  } else {
    p.regenAcc = 0;
  }
  if (p.burnT > 0) {
    p.burnT -= dt;
    p.burnTickT -= dt;
    if (p.burnTickT <= TICK_EPS) {
      p.burnTickT += BURN_TICK;
      burnTick(run, p.burnDps * BURN_TICK);
    }
    if (p.burnT <= 0) { p.burnT = 0; p.burnDps = 0; p.burnTickT = BURN_TICK; }
  }

  if (p.lavaT > 0) {
    p.lavaT -= dt;
    p.lavaTickT -= dt;
    if (p.lavaTickT <= TICK_EPS) {
      p.lavaTickT += BURN_TICK;
      burnTick(run, st.maxHp * run.stageDef.gimmick.burnPct * BURN_TICK);
    }
    if (p.lavaT <= 0) p.lavaT = 0;
  }

  // 조준: 현재 대상이 살아 있고 사거리 안이면 0.2초마다만 다시 고른다
  const weapon = st.atkDef;
  const melee = weapon.mode === 'melee' || weapon.mode === 'thrust';   // 근접은 높이 차를 보지 않고 수평 거리로 잰다
  if (p.retargetT > 0) p.retargetT -= dt;
  let target = p.target;
  if (target !== null) {
    const reach = (melee && weapon.range < MELEE_SEEK ? MELEE_SEEK : weapon.range) + target.radius;
    const ty = target.y + target.height * 0.5 - (p.y + MUZZLE_HEIGHT);
    if (!target.alive || target.despawnT > 0 || dist2XZ(target.x, target.z, p.x, p.z) + (melee ? 0 : ty * ty) > reach * reach || (melee && !meleeDyOk(run, target))) target = null;
  }
  if (target === null || p.retargetT <= 0) {
    target = selectTarget(run);
    p.retargetT = AIM_RETARGET_INTERVAL;
  }
  p.target = target;
  if (target !== null) p.yaw = matan2(p.x - target.x, p.z - target.z);
  else p.yaw = cam.yaw;

  // 발사. 근접은 대상이 사거리 밖이면 먼저 대상 쪽으로 내딛고(LUNGE_TIME 뒤에 벤다), 내디딜 수 없으면 기다린다.
  if (target !== null && p.fireT <= 0) {
    let fire = true;
    if (melee && !p.lunged) {
      const ldx = target.x - p.x;
      const ldz = target.z - p.z;
      const ld = Math.sqrt(ldx * ldx + ldz * ldz);
      const reach = weapon.range + target.radius;
      if (ld > reach) {
        fire = false;
        let step = ld - reach + LUNGE_IN;
        if (step > LUNGE_MAX) step = LUNGE_MAX;
        if (ld <= reach + LUNGE_MAX && p.onGround && !p.sliding && p.dashT <= 0 && p.diveDur <= 0 && p.flightDur <= 0) {
          startDashWith(run, ldx / ld, ldz / ld, step, LUNGE_TIME, 0, false);
          p.lunged = true;
          p.fireT = LUNGE_TIME;
        }
      }
    }
    if (fire) {
      p.lunged = false;
      fireWeapon(run, target, false);
      p.fireT += attackInterval(st, p.hungerStacks * HUNGER_ATK_SPD + p.kitAtkSpdPct);
    }
  }
  // 근접 인양사는 조준 대상(3 m 안)이 드물어 보조 무장이 놀므로, 7 m 안 가장 가까운 적을 보조 무장의 대상으로 쓴다. 없으면 타이머는 0에서 기다린다
  stepSidearms(run, dt, melee ? (sidearmReady(p, dt) ? nearestWithin(run, SIDE_MELEE_RANGE) : null) : target);   // 보조 무장(무기 스킬 설계 2장). 기본 사격과 따로 자동으로 나간다

  // 스킬 입력. 버튼 칸 순서대로 지금 쓰는 스킬 id(p.skills, 변형 스킬 포함)를 찾아 시전 함수를 부른다.
  // 끌어서 시전이면 input.castModes, castUs, castVs의 그 버튼 칸 값을 쓴다. 칸마다 따로라서 다른 칸의 요청을 덮지 않는다.
  const ids = p.skills;
  for (let i = 0; i < SKILL_INPUT.length; i++) {
    const key = SKILL_INPUT[i];
    if (input[key]) {
      input[key] = false;
      const cast = SKILL_CAST[ids[i]];
      if (cast !== undefined) cast(run, input.castModes[i], input.castUs[i], input.castVs[i]);
    }
  }
  input.castModes[0] = 0; input.castModes[1] = 0; input.castModes[2] = 0;
}

// 조준 표시용. 지금 조준 중이면(input.aimSlot 0 이상) 참을 돌려주고 out에 목표와 반경을 쓴다.
// out.slot, out.x, out.y, out.z는 드래그한 곳이고 out.radius는 그 스킬의 반경(A10 적용)이다.
// 내리꽂기는 착지 검사를 통과한 실제 착지점을 out.lx, ly, lz에 쓰고 반경은 예상 낙차의 반경이다. out.differs는 드래그한 곳과 착지점이 다른지다.
export function aimPreview(run, out) {
  const input = run.player.input;
  const slot = input.aimSlot;
  if (!(slot >= 0) || run.player.hp <= 0) return false;
  const p = run.player;
  const id = slotSkillId(run, slot);
  aimPoint2(run, slot, input.aimMode, input.aimU, input.aimV, AP);
  const aoe = 1 + p.stats.aoePct / 100;
  out.slot = slot;
  out.x = AP.x; out.y = AP.y; out.z = AP.z;
  out.lx = AP.x; out.ly = AP.y; out.lz = AP.z;
  out.differs = false;
  out.kind = aimKindOf(id);
  out.dirX = 0; out.dirZ = 0; out.width = 0;
  if (out.kind === 'dir') {
    // 방향 띠: 발밑에서 드래그한 방향으로 reach만큼. 드래그한 곳이 발밑이면 카메라 정면이다
    const D = SKILL_DEFS[id];
    let dx = AP.x - p.x;
    let dz = AP.z - p.z;
    const len = Math.sqrt(dx * dx + dz * dz);
    if (len > 1e-4) { dx /= len; dz /= len; } else { dx = -msin(run.player.camera.yaw); dz = -mcos(run.player.camera.yaw); }
    out.dirX = dx; out.dirZ = dz;
    out.width = D.width !== undefined ? D.width : 1.2;
    out.radius = D.reach !== undefined ? D.reach : D.dist !== undefined ? D.dist : D.aimRange;
  } else if (id === 'dive' || id === 'rift') {
    const D = SKILLS.dive;
    diveLanding(run, AP.x - p.x, AP.z - p.z, LAND);
    out.lx = LAND.x; out.ly = LAND.y; out.lz = LAND.z;
    const dd = dist2XZ(LAND.x, LAND.z, AP.x, AP.z);
    out.differs = dd > 1;
    const top = p.onGround ? p.y : (p.fallTop > p.y ? p.fallTop : p.y);
    let h = top - LAND.y;
    if (h < 0) h = 0;
    h += p.stackN.amp * BOOSTS.amp.per;
    if (h > D.hMax) h = D.hMax;
    out.radius = (id === 'rift' ? SKILL_DEFS.rift.radius : D.radius + D.radiusPerM * h) * aoe;
  } else {
    out.radius = SKILL_DEFS[id].radius * aoe;
  }
  return true;
}

// 기획 3.2. 사거리 안, 시야가 열린 적 중 카메라 정면 원뿔(전체 각 AIM_CONE_DEG, 수평면 기준) 안에서 화면 중심에 가장 가까운 적.
// 원뿔 안에 없으면 사거리의 60% 안에서 가장 가까운 적. 없으면 null.
export function selectTarget(run) {
  const p = run.player;
  const atk = p.stats.atkDef;
  const melee = atk.mode === 'melee' || atk.mode === 'thrust';
  const range = melee && atk.range < MELEE_SEEK ? MELEE_SEEK : atk.range;   // 근접은 내디딜 거리까지 대상을 찾는다
  const fbRange = melee ? range : range * AIM_FALLBACK_RANGE_MULT;   // 근접은 예비 규칙도 사거리 전체로 본다(설계 8장 확인 필요 항목)
  const fx = -msin(run.player.camera.yaw);
  const fz = -mcos(run.player.camera.yaw);
  const eyeY = p.y + MUZZLE_HEIGHT;
  let best = null;
  let bestCos = -2;
  let near = null;
  let nearD2 = Infinity;
  for (let i = 0; i <= ENEMY_CAP; i++) {
    const e = i < ENEMY_CAP ? run.enemies[i] : run.boss;
    if (!e.alive || e.despawnT > 0) continue;
    const dx = e.x - p.x;
    const dz = e.z - p.z;
    const dy = e.y + e.height * 0.5 - eyeY;
    const d2 = dx * dx + dz * dz;
    const r3 = melee ? d2 : d2 + dy * dy;   // 사거리는 3차원 거리로 잰다(수직 설계 3장). 근접은 수평 거리다. 원뿔 판정은 수평 방향만 본다.
    const reach = range + e.radius;
    if (r3 > reach * reach) continue;
    if (melee && !meleeDyOk(run, e)) continue;   // 다른 단의 적은 근접으로 닿지 않는다
    const d = Math.sqrt(d2);
    const c = d < 1e-4 ? 1 : (dx * fx + dz * fz) / d;
    if (c >= AIM_HALF_COS) {
      if (c > bestCos && lineOfSight(run, p.x, eyeY, p.z, e.x, e.y + e.height * 0.5, e.z)) {
        best = e;
        bestCos = c;
      }
    } else {
      const fr = fbRange + e.radius;
      if (r3 <= fr * fr && r3 < nearD2 && lineOfSight(run, p.x, eyeY, p.z, e.x, e.y + e.height * 0.5, e.z)) {
        near = e;
        nearD2 = r3;
      }
    }
  }
  return best !== null ? best : near;
}

// onFire를 먼저 알린 뒤 무기별로 판정한다. 연사총은 대상에 바로, 산탄포는 반각 안 무작위 8발의 첫 적, 레일건은 직선 위 모두.
export function fireWeapon(run, target, extraShot) {
  const p = run.player;
  const st = p.stats;
  const weapon = st.atkDef;
  const kind = st.weaponType;
  const hook = ATTACK_CAST[weapon.mode];   // 근접과 찌르기는 kit_core가 등록한 판정 함수를 쓴다
  const ox = p.x;
  const oy = p.y + MUZZLE_HEIGHT;
  const oz = p.z;
  const tx = target.x;
  const ty = target.y + target.height * 0.5;
  const tz = target.z;
  let dx = tx - ox;
  let dy = ty - oy;
  let dz = tz - oz;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (len < 1e-4) {
    dx = -msin(p.yaw); dy = 0; dz = -mcos(p.yaw);
  } else {
    dx /= len; dy /= len; dz /= len;
  }
  p.fireShotCount++;
  // L3: 쌓임은 발사 하나에 한 번만 갱신한다. 추가 발사(L9)의 치명도 바깥 발사에 합친다.
  if (!extraShot) p.railShotCrit = false;
  if (hook === undefined) pushFx(run, FX.FIRE, ox, oy, oz, 0, 0, 0, kind);

  const ev = run.ev;
  ev.target = target;
  ev.x = tx; ev.y = ty; ev.z = tz;
  ev.kind = KIND.BASIC; ev.procCoef = weapon.procCoef; ev.isCrit = false; ev.damage = 0;
  ev.chainDepth = 0; ev.skill = ''; ev.extraShot = extraShot;
  emit(run, 'onFire', ev);

  const buf = run.scratch.ray;
  const dist = run.scratch.rayDist;
  if (hook !== undefined) {
    hook(run, target, weapon, dx, dz);
  } else if (weapon.pierce) {
    const n = raycastEnemies(run, ox, oy, oz, dx, dy, dz, weapon.range, buf, dist);
    for (let i = 0; i < n; i++) playerHit(run, buf[i], weapon.coef, KIND.BASIC, weapon.procCoef, 0);
    for (let i = 0; i < n; i++) buf[i] = null;
    pushFx(run, FX.BEAM, ox, oy, oz, ox + dx * weapon.range, oy + dy * weapon.range, oz + dz * weapon.range, kind);
  } else if (weapon.pellets > 1) {
    // d에 수직인 두 축 u, v
    let ux = 1, uy = 0, uz = 0;
    let vx = 0, vy = 0, vz = 1;
    const hl = Math.sqrt(dx * dx + dz * dz);
    if (hl > 1e-3) {
      ux = -dz / hl; uz = dx / hl;
      vx = dy * uz; vy = dz * ux - dx * uz; vz = -dy * ux;
    }
    const cosH = mcos(weapon.spreadDeg * 0.5 * DEG);
    const rng = run.rng;
    for (let k = 0; k < weapon.pellets; k++) {
      const cosT = 1 - rng.next() * (1 - cosH);
      const sinT = Math.sqrt(1 - cosT * cosT);
      const phi = rng.next() * TWO_PI;
      const a = mcos(phi) * sinT;
      const b = msin(phi) * sinT;
      const pdx = dx * cosT + ux * a + vx * b;
      const pdy = dy * cosT + uy * a + vy * b;
      const pdz = dz * cosT + uz * a + vz * b;
      const n = raycastEnemies(run, ox, oy, oz, pdx, pdy, pdz, weapon.range, buf, dist);
      let t = weapon.range;
      if (n > 0) {
        t = dist[0];
        const hit = buf[0];
        for (let i = 0; i < n; i++) buf[i] = null;
        playerHit(run, hit, weapon.coef, KIND.BASIC, weapon.procCoef, 0);
      }
      pushFx(run, FX.BEAM, ox, oy, oz, ox + pdx * t, oy + pdy * t, oz + pdz * t, kind);
    }
  } else {
    playerHit(run, target, weapon.coef, KIND.BASIC, weapon.procCoef, 0);
    pushFx(run, FX.BEAM, ox, oy, oz, tx, ty, tz, kind);
    if (weapon.splash !== undefined && ATTACK_CAST.splash !== undefined) ATTACK_CAST.splash(run, target, weapon, dx, dz);   // 맞은 자리 주변(가람 연발포)
  }
  if (!extraShot && st.uniques.L3) {
    if (p.railShotCrit) p.railStacks = 0;
    else p.railStacks++;
  }
}

// 파쇄탄 하나를 조준점 방향으로 쏜다. 충전과 대기시간은 부른 쪽이 다룬다. 탄 풀이 가득이면 false.
// keepAim이 참이면 AIM에 이미 들어 있는 점(끌어서 시전한 목표)을 쓰고 다시 조준하지 않는다.
export function castShatter(run, coefMult, keepAim) {
  const s = acquire(run.playerShots);
  if (s === null) return false;
  const p = run.player;
  if (!keepAim) aimPoint(run);
  const ox = p.x;
  const oy = p.y + MUZZLE_HEIGHT;
  const oz = p.z;
  let dx = AIM.x - ox;
  let dy = AIM.y - oy;
  let dz = AIM.z - oz;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (len < 1e-4) {
    dx = -msin(run.player.camera.yaw); dy = 0; dz = -mcos(run.player.camera.yaw);
  } else {
    dx /= len; dy /= len; dz /= len;
  }
  s.seat = p.seat;
  s.x = ox; s.y = oy; s.z = oz;
  s.dx = dx; s.dy = dy; s.dz = dz;
  s.travel = 0;
  s.maxTravel = len;
  s.coef = SKILLS.shatter.coef * coefMult;
  s.radius = SHATTER_HIT_RADIUS;
  s.kind = KIND.SKILL;
  s.procCoef = SKILLS.shatter.procCoef;
  s.echo = false;
  return true;
}

// (x, z)에 궤도 낙하 타격을 만든다. 대기시간과 입력은 다루지 않는다. delay가 0 이하면 기본 지연(0.8초)을 쓴다.
export function castOrbital(run, x, z, coefMult, delay) {
  const d = delay > 0 ? delay : SKILLS.orbital.delay;
  spawnStrike(run, OWNER.PLAYER, STRIKE.ORBITAL, x, z, SKILLS.orbital.radius, d,
    SKILLS.orbital.coef * coefMult, 0, SKILLS.orbital.procCoef, SKILLS.orbital.stun);
}

// 파쇄탄 폭발. L7이면 그 자리에 불길 지대를 남긴다(반경에 aoePct 적용).
function shatterBlast(run, x, y, z, coef, procCoef, radius) {
  const st = run.player.stats;
  pushFx(run, FX.SHATTER, x, y, z, 0, 0, 0, null);
  explode(run, x, y, z, radius, coef, KIND.SKILL, procCoef, 0, 0);
  if (st.uniques.L7) {
    const f = LEGENDARIES.L7.p;
    spawnZone(run, OWNER.PLAYER, ZONE.PLAYER_FIRE, x, z, x, z, f.fireRadius * (1 + st.aoePct / 100), f.fireTime, st.atk * f.fireCoef);
  }
}

// 갈래 파쇄탄: 중앙 폭발 뒤 FORK.delay초에 쏜 방향 기준 앞, 뒤, 양옆 FORK.dist m 자리에 작은 폭발이 난다.
// 파편 피해는 중앙 피해와 같은 배수(세트 2부위, 아이템)를 받는다.
function forkBlast(run, x, y, z, dx, dz, coef, procCoef) {
  const F = SKILL_DEFS.fork;
  shatterBlast(run, x, y, z, coef, procCoef, F.radius);
  let len = Math.sqrt(dx * dx + dz * dz);
  if (len < 1e-4) { dx = 0; dz = -1; len = 1; }
  dx = dx / len * F.dist; dz = dz / len * F.dist;
  const c = F.shardCoef * coef / F.coef;
  spawnStrike(run, OWNER.PLAYER, STRIKE.ORBITAL, x + dx, z + dz, F.shardRadius, F.delay, c, 0, F.procCoef, 0);
  spawnStrike(run, OWNER.PLAYER, STRIKE.ORBITAL, x - dx, z - dz, F.shardRadius, F.delay, c, 0, F.procCoef, 0);
  spawnStrike(run, OWNER.PLAYER, STRIKE.ORBITAL, x - dz, z + dx, F.shardRadius, F.delay, c, 0, F.procCoef, 0);
  spawnStrike(run, OWNER.PLAYER, STRIKE.ORBITAL, x + dz, z - dx, F.shardRadius, F.delay, c, 0, F.procCoef, 0);
}

// 파쇄탄 이동. 적, 지형, 목표 거리 중 먼저 닿는 곳에서 터진다. 탄마다 쏜 자리로 문맥을 바꾼다(끝나면 자리 0).
export function stepPlayerShots(run, dt) {
  const shots = run.playerShots;
  const buf = run.scratch.ray;
  const dist = run.scratch.rayDist;
  const multi = run.players.length > 1;
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i];
    if (!s.active) continue;
    if (multi) usePlayer(run, s.seat);
    const remain = s.maxTravel - s.travel;
    let move = SKILLS.shatter.speed * dt;
    if (move > remain) move = remain;
    const n = raycastEnemies(run, s.x, s.y, s.z, s.dx, s.dy, s.dz, move, buf, dist);
    let hit = false;
    if (n > 0) {
      move = dist[0];
      hit = true;
      for (let k = 0; k < n; k++) buf[k] = null;
    }
    const nx = s.x + s.dx * move;
    const ny = s.y + s.dy * move;
    const nz = s.z + s.dz * move;
    let blocked = false;
    if (!hit && run.layout) {
      blocked = ny < groundAt(run, nx, nz) || !lineOfSight(run, s.x, s.y, s.z, nx, ny, nz);
    }
    s.travel += move;
    if (hit || blocked || s.travel >= s.maxTravel - 1e-6) {
      const coef = s.coef;
      const proc = s.procCoef;
      s.active = false;
      if (run.player.skills[0] === 'fork') forkBlast(run, nx, ny, nz, s.dx, s.dz, coef, proc);
      else shatterBlast(run, nx, ny, nz, coef, proc, SKILLS.shatter.radius);
    } else {
      s.x = nx; s.y = ny; s.z = nz;
    }
  }
  if (multi) usePlayer(run, 0);
}

// 교차 포격의 둘레 폭발 한 곳. 같은 단계에 터지는 네 곳 사이에서 한 적은 최대 두 번만 맞는다(SF_CYBER_DIRECTION 11.4).
// 적 칸마다 마지막으로 맞은 단계의 스테이지 시간(crossT)과 그 단계의 횟수(crossN)를 둔다.
function crossRim(run, x, y, z, radius, coef, procCoef) {
  const p = run.player;
  const r0 = radius * (1 + p.stats.aoePct / 100);
  const stamp = run.stageTime;
  pushFx(run, FX.ORBITAL, x, y, z, radius, 0, 0, null);
  for (let i = 0; i <= ENEMY_CAP; i++) {
    const e = i < ENEMY_CAP ? run.enemies[i] : run.boss;
    if (!e.alive || e.despawnT > 0) continue;
    const rr = r0 + e.radius;
    if (dist2XZ(e.x, e.z, x, z) > rr * rr) continue;
    if (p.crossT[i] !== stamp) { p.crossT[i] = stamp; p.crossN[i] = 0; }
    if (p.crossN[i] >= 2) continue;
    p.crossN[i]++;
    playerHit(run, e, coef, KIND.SKILL, procCoef, 0);
  }
}

// 지연 타격. 아군은 도착 때 폭발(만든 자리 문맥), 적은 도착 때 반경 안의 모든 자리에 피해. 끝나면 문맥은 자리 0이다.
export function stepStrikes(run, dt) {
  const list = run.strikes;
  const players = run.players;
  const multi = players.length > 1;
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (!s.active) continue;
    s.delay -= dt;
    if (s.delay > 0) continue;
    const owner = s.owner;
    const kind = s.kind;
    const x = s.x, y = s.y, z = s.z;
    const radius = s.radius;
    const coef = s.coef, dmg = s.dmg, procCoef = s.procCoef, stun = s.stun;
    const variant = s.variant;
    s.active = false;
    if (owner === OWNER.PLAYER) {
      if (multi) usePlayer(run, s.seat);
      const p = run.player;
      // strike.radius는 aoePct 적용 전 기본 반경이다. explode가 aoePct를 곱한다.
      if (kind === STRIKE.SHATTER_LAUNCH) {
        shatterBlast(run, x, y + 0.5, z, coef, procCoef, SKILLS.shatter.radius);
      } else if (kind === STRIKE.HOOK) {
        const h = STRIKE_HOOK[variant];
        if (h !== undefined) h(run, x, y, z, radius, coef, procCoef, dmg, stun);
      } else if (kind === STRIKE.CROSS) {
        crossRim(run, x, y, z, radius, coef, procCoef);
      } else if (kind === STRIKE.DIVE) {
        pushFx(run, FX.DIVE, x, y, z, 1, radius * (1 + p.stats.aoePct / 100), 0, null);
        explodeDive(run, x, y, z, radius, coef, procCoef, stun, SKILLS.dive.hitDy);
      } else {
        pushFx(run, FX.ORBITAL, x, y, z, radius, 0, 0, null);
        explode(run, x, y + 0.5, z, radius, coef, KIND.SKILL, procCoef, stun, 0);
      }
    } else {
      pushFx(run, FX.EXPLODE, x, y + 0.3, z, radius, 1, 0, null);
      const reach = radius + PLAYER_RADIUS;
      for (let k = 0; k < players.length; k++) {
        if (multi) usePlayer(run, k);
        const p = run.player;
        if (dist2XZ(p.x, p.z, x, z) <= reach * reach) damagePlayer(run, dmg, null, VARIANT_NAME[variant]);
      }
    }
  }
  if (multi) usePlayer(run, 0);
}

function zoneTickPlayerOwned(run, ax, az, bx, bz, radius, amount) {
  const enemies = run.enemies;
  for (let i = 0; i <= ENEMY_CAP; i++) {
    const e = i < ENEMY_CAP ? enemies[i] : run.boss;
    if (!e.alive || e.despawnT > 0) continue;
    const r = radius + e.radius;
    if (segPointDist2(ax, az, bx, bz, e.x, e.z) <= r * r) flatDamage(run, e, amount, KIND.PROC);
  }
}

// 지대. ZONE_TICK마다 dps x ZONE_TICK. 아군 지대는 적에게(만든 자리 문맥), 적 지대는 모든 자리에. 끝나면 문맥은 자리 0이다.
export function stepZones(run, dt) {
  const zones = run.zones;
  const players = run.players;
  const multi = players.length > 1;
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    if (!z.active) continue;
    z.t -= dt;
    z.tickT -= dt;
    let tick = false;
    if (z.tickT <= TICK_EPS) {
      z.tickT += ZONE_TICK;
      tick = true;
    }
    const ended = z.t <= 0;
    if (tick) {
      // 피해 중에 지대 풀이 바뀔 수 있어 값을 먼저 복사한다
      const owner = z.owner;
      const ax = z.ax, az = z.az, bx = z.bx, bz = z.bz;
      const radius = z.radius;
      const amount = z.dps * ZONE_TICK;
      if (ended) z.active = false;
      if (owner === OWNER.PLAYER) {
        if (multi) usePlayer(run, z.seat);
        zoneTickPlayerOwned(run, ax, az, bx, bz, radius, amount);
      } else {
        const reach = radius + PLAYER_RADIUS;
        for (let k = 0; k < players.length; k++) {
          if (multi) usePlayer(run, k);
          const p = run.player;
          if (segPointDist2(ax, az, bx, bz, p.x, p.z) <= reach * reach) damagePlayer(run, amount, null, null);
        }
      }
    } else if (ended) {
      z.active = false;
    }
  }
  if (multi) usePlayer(run, 0);
}
// @endhot
