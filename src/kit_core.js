// 인양사 공통 실행기. 놓는 것 풀 갱신, 부채꼴 베기와 직선 찌르기 판정, 표식 시간, 인양사 패시브 호출. 순수 모듈. 설계 CHARACTER_DESIGN 5.2.
// 인양사 파일(kit_noeul.js 등)이 이 모듈의 함수와 표(PASSIVE_STEP)를 쓰고, 자기 시전 함수를 player.js의 SKILL_CAST, DASH_CAST에 넣는다.
// 전체가 @hot 구역이다. 판 도중에 new, 객체 리터럴, 배열 리터럴, 클로저를 만들지 않는다. 임시 목록은 모듈 범위 배열을 쓴다.
//
// 놓는 것 한 칸(state.js의 createDeploy)의 칸 뜻. 종류마다 쓰는 칸이 다르다.
//   공통: kind, x, y, z, t(남은 시간), serial(놓은 순서), coef, procCoef
//   TURRET 포대: period(쏘는 간격), tickT, range(사거리)
//   TRAP 덫: armT(켜지기까지), range(발동 반경), radius(폭발 반경), stun
//   NEST 등지: period, tickT, coef(반디 피해), radius(반디 폭발 반경), speed(반디 속도), range(반디 높이)
//   SEEKER 반디: target(쫓는 적), speed, radius, range(지면 위 높이)
//   AREA 회오리, 칼춤: follow(플레이어를 따라감), radius, period, tickT, slow
//   LINE 올무 줄: (x, z)에서 (bx, bz)까지, radius(줄에서 이 거리 안), period, tickT, slow
//   변형(mode, DEPLOY_MODE): ESCORT 뜬 포대는 follow가 참이고 side(-1 왼쪽, 1 오른쪽) 자리에 떠서 플레이어 조준 대상을 먼저 쏜다
//     CHASE 쫓는 빛기둥은 AREA지만 매 단계 플레이어 조준 대상 쪽으로 수평 speed m/s 움직인다(대상이 없으면 선다)
//     QUEEN 왕반디는 SEEKER지만 닿아도 터지지 않고 대상 곁에 붙어 period마다 문다(tickT). 지형에 막히면 넘어간다
import { KIND, FX, DEPLOY, DEPLOY_MODE, ENEMY_CAP, SLASH_STYLE } from './constants.js';
import { CHARACTERS } from './kits.js';
import { DEG, dist2XZ, segPointDist2, matan2, mcos, msin } from './mathx.js';
import { acquire } from './pool.js';
import { pushFx } from './state.js';
import { SKILL_DEFS } from './skilldefs.js';
import { heightAt } from './terrain.js';
import { ATTACK_CAST, SKILL_CAST, meleeDyOk, skillReady, spendSkill, emitSkill, aimPoint2 } from './player.js';
import { lineOfSight, playerHit, explode, healPlayer } from './combat.js';

const TICK_EPS = 1e-6;
const LIST_CAP = 48;
const NEAR_FREE = 0.8;      // 부채꼴 안에서 이 거리(적 반지름 더함)보다 가까우면 각도와 관계없이 맞는다
const SEEKER_HIT = 0.6;     // 반디가 대상 반지름에 더해 터지는 거리
const TURRET_EYE = 1.2;     // 포대 총구 높이
const ESCORT = SKILL_DEFS.escort;
const ESCORT_DIAG = Math.SQRT1_2;   // 뜬 포대는 뒤쪽과 옆쪽으로 45도 방향에 둔다
// 근접 3타 콤보(설계 CHARACTER_DESIGN 2.2). 1, 2타는 0.7배, 3타는 1.6배라 세 번 평균이 1배다.
export const COMBO = Object.freeze({ reset: 1.2, mult12: 0.7, mult3: 1.6, reach3: 1, stun3: 0.2 });

// 인양사 id -> 패시브 갱신 함수(run, dt). 인양사 파일이 모듈 로드 때 넣는다.
export const PASSIVE_STEP = {}; // alloc-ok: 모듈 로드 때 한 번

const LIST = new Array(LIST_CAP).fill(null);    // alloc-ok: 모듈 범위 목록. 베기와 스킬 판정용
const DLIST = new Array(LIST_CAP).fill(null);   // alloc-ok: 모듈 범위 목록. 놓는 것 갱신용
const FACE = { x: 0, z: 0 };                    // alloc-ok: facingOf 출력
const AIMP = { x: 0, y: 0, z: 0 };              // alloc-ok: aimPoint2 출력
const PILLAR = SKILL_DEFS.pillar;

// @hot
function groundAt(run, x, z) {
  return run.layout ? heightAt(run.layout, x, z) : 0;
}

// 적(보스 포함)을 칸 번호 순서로 돈다. i가 ENEMY_CAP이면 보스다.
function enemyAt(run, i) {
  return i < ENEMY_CAP ? run.enemies[i] : run.boss;
}

// 적이 맞힐 수 있는 상태인가
function targetable(e) {
  return e.alive && e.despawnT <= 0;
}

// 플레이어가 바라보는 수평 방향(단위)을 FACE에 쓴다. 대상이 있으면 대상 쪽, 없으면 몸이 향한 쪽이다.
export function facingOf(run, out) {
  const p = run.player;
  const t = p.target;
  let dx = -msin(p.yaw);
  let dz = -mcos(p.yaw);
  if (t !== null) {
    const ex = t.x - p.x;
    const ez = t.z - p.z;
    const l = Math.sqrt(ex * ex + ez * ez);
    if (l > 1e-3) { dx = ex / l; dz = ez / l; }
  }
  out.x = dx; out.z = dz;
  return out;
}

// 점 (x, z) 주변 r 안의 적을 out에 담고 수를 돌려준다. 보스를 넣는다.
export function collectCircle(run, x, z, r, out) {
  let n = 0;
  for (let i = 0; i <= ENEMY_CAP && n < out.length; i++) {
    const e = enemyAt(run, i);
    if (!targetable(e)) continue;
    const rr = r + e.radius;
    if (dist2XZ(e.x, e.z, x, z) <= rr * rr) out[n++] = e;
  }
  return n;
}

// 선분 (ax, az)-(bx, bz)에서 half 안(적 반지름을 더함)의 적을 out에 담는다.
export function collectSegment(run, ax, az, bx, bz, half, out) {
  let n = 0;
  for (let i = 0; i <= ENEMY_CAP && n < out.length; i++) {
    const e = enemyAt(run, i);
    if (!targetable(e)) continue;
    const rr = half + e.radius;
    if (segPointDist2(ax, az, bx, bz, e.x, e.z) <= rr * rr) out[n++] = e;
  }
  return n;
}

// 삼각형 줄(여울의 삼각 올무) 세 변 중 하나에서 half 안(적 반지름을 더함)의 적을 out에 담는다. 두 변이 겹치는 곳의 적도 한 번만 담긴다.
export function collectTriangle(run, d, half, out) {
  let n = 0;
  for (let i = 0; i <= ENEMY_CAP && n < out.length; i++) {
    const e = enemyAt(run, i);
    if (!targetable(e)) continue;
    const rr = half + e.radius;
    const r2 = rr * rr;
    if (segPointDist2(d.x, d.z, d.bx, d.bz, e.x, e.z) <= r2 || segPointDist2(d.bx, d.bz, d.cx, d.cz, e.x, e.z) <= r2 || segPointDist2(d.cx, d.cz, d.x, d.z, e.x, e.z) <= r2) out[n++] = e;
  }
  return n;
}

// 돌진 방향 (fx, fz)(수평 단위) 둘레 원뿔 안의 공중 적(제 발밑 지면에서 minAir m 넘게 뜬 적) 하나를 고른다(WEAPON_CLASS_DESIGN 3.4).
// 수평 거리 reach 안, 수평 각이 cosHalf 안, 시야가 열린 적 중 방향에 가장 가까운 적이다. 같으면 칸 번호가 앞인 적이다(결정적).
// 찾으면 out.h에 수평 거리, out.rise에 플레이어 가슴(발 + 1 m)에서 적 몸 가운데까지 높이를 쓰고 적을 돌려준다. 없으면 null.
export function aerialTarget(run, fx, fz, reach, cosHalf, minAir, out) {
  const p = run.player;
  const py = p.y + 1;
  let best = null;
  let bestCos = -2;
  for (let i = 0; i <= ENEMY_CAP; i++) {
    const e = enemyAt(run, i);
    if (!targetable(e)) continue;
    if (e.y - groundAt(run, e.x, e.z) <= minAir) continue;
    const dx = e.x - p.x;
    const dz = e.z - p.z;
    const h = Math.sqrt(dx * dx + dz * dz);
    if (h > reach + e.radius || h < 1e-3) continue;
    const c = (dx * fx + dz * fz) / h;
    if (c < cosHalf || c <= bestCos) continue;
    const ey = e.y + e.height * 0.5;
    if (ey - py <= 0) continue;
    if (!lineOfSight(run, p.x, py, p.z, e.x, ey, e.z)) continue;
    best = e;
    bestCos = c;
    out.h = h;
    out.rise = ey - py;
  }
  return best;
}

// 부채꼴(원점 (ox, oz), 방향 (fx, fz) 단위, 사거리 range, 반각의 코사인 cosHalf) 안의 적을 out에 담는다.
export function collectCone(run, ox, oz, fx, fz, range, cosHalf, out) {
  let n = 0;
  for (let i = 0; i <= ENEMY_CAP && n < out.length; i++) {
    const e = enemyAt(run, i);
    if (!targetable(e)) continue;
    const dx = e.x - ox;
    const dz = e.z - oz;
    const d2 = dx * dx + dz * dz;
    const reach = range + e.radius;
    if (d2 > reach * reach) continue;
    const near = NEAR_FREE + e.radius;
    if (d2 <= near * near) { out[n++] = e; continue; }
    const d = Math.sqrt(d2);
    if ((dx * fx + dz * fz) / d >= cosHalf) out[n++] = e;
  }
  return n;
}

// 이 인양사의 패시브 값(없으면 null)
function passiveOf(run) {
  return CHARACTERS[run.player.charId].passive;
}

// 근접 기본 공격이 죽인 적마다 최대 체력의 일부를 되찾는다(패시브의 healPct)
function healOnKill(run) {
  const ps = passiveOf(run);
  if (ps !== null && ps.p.healPct > 0) healPlayer(run, run.player.stats.maxHp * ps.p.healPct / 100);
}

// 근접 기본 공격(mode 'melee'). 대상 쪽 부채꼴 안의 모든 적을 맞힌다. 칼바람이 위로도 뻗어 뜬 적은 맞지만, 다른 단(지면 높이 차 2.5 m 초과)의 적은 맞지 않는다.
// 3타 콤보: 오른쪽 가로 베기, 왼쪽 가로 베기, 내려 베기 순서다. 3타는 피해가 크고 1 m 더 닿으며 보스 아닌 적을 잠깐 멈춘다.
// 마지막 베기 뒤 COMBO.reset초가 지나면 1타부터 다시 센다.
function attackMelee(run, target, weapon, dx, dz) {
  const p = run.player;
  if (p.comboT > COMBO.reset) p.comboN = 0;
  const combo = p.comboN;
  const third = combo === 2;
  const coef = weapon.coef * (third ? COMBO.mult3 : COMBO.mult12);
  const range = weapon.range + (third ? COMBO.reach3 : 0);
  facingOf(run, FACE);
  const fx = FACE.x;
  const fz = FACE.z;
  const n = collectCone(run, p.x, p.z, fx, fz, range, mcos(weapon.arcDeg * 0.5 * DEG), LIST);
  let hits = 0;
  for (let i = 0; i < n; i++) {
    const e = LIST[i];
    LIST[i] = null;
    if (!e.alive || !meleeDyOk(run, e)) continue;
    hits++;
    playerHit(run, e, coef, KIND.BASIC, weapon.procCoef, 0);
    if (third) stunEnemy(e, COMBO.stun3);
    if (!e.alive) healOnKill(run);
  }
  const style = third ? SLASH_STYLE.DOWN : combo === 1 ? SLASH_STYLE.LEFT : SLASH_STYLE.RIGHT;
  pushFx(run, FX.SLASH, p.x, p.y + 0.9, p.z, matan2(fx, fz), range, weapon.arcDeg * DEG, style + 8 * (hits > 15 ? 15 : hits));
  p.comboN = third ? 0 : combo + 1;
  p.comboT = 0;
}

// 직선 찌르기(mode 'thrust'). 정면 range, 폭 width의 직선 위 모든 적을 맞힌다.
function attackThrust(run, target, weapon, dx, dz) {
  const p = run.player;
  facingOf(run, FACE);
  const fx = FACE.x;
  const fz = FACE.z;
  const n = collectSegment(run, p.x, p.z, p.x + fx * weapon.range, p.z + fz * weapon.range, weapon.width * 0.5, LIST);
  pushFx(run, FX.THRUST, p.x, p.y + 0.9, p.z, matan2(fx, fz), weapon.range, weapon.width, null);
  for (let i = 0; i < n; i++) {
    const e = LIST[i];
    LIST[i] = null;
    if (!e.alive || !meleeDyOk(run, e)) continue;
    playerHit(run, e, weapon.coef, KIND.BASIC, weapon.procCoef, 0);
    if (!e.alive) healOnKill(run);
  }
}

// 맞은 자리 주변 폭발(mode 'shot'의 splash). 맞은 대상은 이미 맞았으므로 빼고 주변의 다른 적에게 weapon.splash.coef를 준다.
function attackSplash(run, target, weapon) {
  const sp = weapon.splash;
  const r = sp.radius * (1 + run.player.stats.aoePct / 100);
  const n = collectCircle(run, target.x, target.z, r, LIST);
  pushFx(run, FX.KIT_RING, target.x, target.y + 0.2, target.z, r, 0, 0, null);
  for (let i = 0; i < n; i++) {
    const e = LIST[i];
    LIST[i] = null;
    if (e === target || !e.alive) continue;
    playerHit(run, e, sp.coef, KIND.BASIC, weapon.procCoef * 0.5, 0);
  }
}

// 전용 세트 2부위의 스킬 피해 배수(SET_SKILL_DESIGN 3장). 변형 스킬은 원래 스킬(표의 base)의 수치를 받는다. 세트가 없으면 1
export function setDmgMult(p, id) {
  const d = SKILL_DEFS[id];
  const base = d !== undefined && d.base !== undefined ? d.base : id;
  const pct = p.stats.setDmg[base];
  return pct > 0 ? 1 + pct / 100 : 1;
}

// 피해를 주고 표식을 붙인다. 이미 죽었으면 붙이지 않는다.
export function markEnemy(e, seconds) {
  if (e.alive && e.markT < seconds) e.markT = seconds;
}

// 감속을 건다(보스는 걸리지 않는다).
export function slowEnemy(e, seconds) {
  if (seconds > 0 && e.alive && !e.isBoss && e.slowT < seconds) e.slowT = seconds;
}

// 묶는다(보스는 걸리지 않는다). 지금 있는 기절(stunT)과 같다.
export function stunEnemy(e, seconds) {
  if (seconds > 0 && e.alive && !e.isBoss && e.stunT < seconds) e.stunT = seconds;
}

// ---- 놓는 것 풀 ----

function clearDeploy(d) {
  d.kind = 0; d.x = 0; d.y = 0; d.z = 0; d.bx = 0; d.bz = 0; d.t = 0; d.tickT = 0; d.armT = 0; d.n = 0;
  d.coef = 0; d.radius = 0; d.range = 0; d.period = 0; d.procCoef = 0; d.stun = 0; d.slow = 0; d.speed = 0;
  d.follow = false; d.target = null; d.mode = 0; d.side = 0; d.cx = 0; d.cz = 0;
}

// 덫이 터진다. 켜지기 전에도 가장 오래된 덫을 터뜨릴 때 부른다.
// auto가 참이고 겹덫(mode TWIN)이면 첫 폭발 뒤 덫이 남아 0.8초 뒤 둘째 폭발을 기다린다(d.n 1, d.armT 남은 시간).
// 그 밖의 호출(손으로 터뜨리기, 오래된 덫 밀어내기)은 덫을 지우므로 남은 폭발이 없어진다.
export function popTrap(run, d, auto) {
  if (d.mode === DEPLOY_MODE.TWIN && d.n === 1) { d.active = false; d.target = null; return; }
  const x = d.x, y = d.y, z = d.z;
  const radius = d.radius, coef = d.coef, procCoef = d.procCoef, stun = d.stun;
  if (auto === true && d.mode === DEPLOY_MODE.TWIN) {
    d.n = 1; d.armT = SKILL_DEFS.twin.gap; d.t = d.armT + 1;
  } else {
    d.active = false;
    d.target = null;
  }
  pushFx(run, FX.KIT_RING, x, y + 0.2, z, radius * (1 + run.player.stats.aoePct / 100), 1, 0, null);
  explode(run, x, y + 0.5, z, radius, coef, KIND.SKILL, procCoef, stun, 0);
}

// 겹덫의 둘째 폭발: 반경 5 m, 220%, 감속 1.5초(질긴 매듭 적용). 첫 폭발과 같은 피해 배수를 받는다.
const TWIN_LIST = new Array(64).fill(null); // alloc-ok: 모듈 로드 때 한 번
function twinSecond(run, d) {
  const T = SKILL_DEFS.twin;
  const p = run.player;
  const coef = T.coef2 * d.coef / T.coef;
  const slow = T.slow2 * (1 + 0.15 * p.cards.knot);
  const x = d.x, z = d.z, y = d.y;
  d.active = false;
  d.target = null;
  pushFx(run, FX.KIT_RING, x, y + 0.2, z, T.radius2 * (1 + p.stats.aoePct / 100), 1, 0, null);
  const n = collectCircle(run, x, z, T.radius2 * (1 + p.stats.aoePct / 100), TWIN_LIST);
  for (let i = 0; i < n; i++) {
    const e = TWIN_LIST[i];
    TWIN_LIST[i] = null;
    if (!e.alive) continue;
    playerHit(run, e, coef, KIND.SKILL, d.procCoef, 0);
    slowEnemy(e, slow);
  }
}

// 같은 종류, 같은 변형 동작(mode, 주지 않으면 0)이 max개 이상이면 가장 오래된 것을 지운다(popOld가 참이고 덫이면 터뜨린다). 풀이 가득이면 가장 오래된 것을 쓴다.
// 새 칸을 비워 종류, 변형 동작, 순서만 채워 돌려준다. 나머지 칸은 부른 쪽이 채운다.
export function placeDeploy(run, kind, max, popOld, mode) {
  const list = run.deploys;
  const m = mode === undefined ? 0 : mode;
  const seat = run.player.seat;
  let n = 0;
  let oldest = null;
  for (let i = 0; i < list.length; i++) {
    const d = list[i];
    if (!d.active || d.kind !== kind || d.mode !== m || d.seat !== seat) continue;   // 놓는 것 수는 자리마다 센다
    n++;
    if (oldest === null || d.serial < oldest.serial) oldest = d;
  }
  if (n >= max && oldest !== null) {
    if (popOld && kind === DEPLOY.TRAP) popTrap(run, oldest);
    else { oldest.active = false; oldest.target = null; }
  }
  let d = acquire(list);
  if (d === null) {
    d = list[0];
    for (let i = 1; i < list.length; i++) if (list[i].serial < d.serial) d = list[i];
    d.active = true;
  }
  clearDeploy(d);
  d.seat = seat;
  d.kind = kind;
  d.mode = m;
  d.serial = ++run.deploySerial;
  return d;
}

// 종류별 놓은 수
export function countDeploys(run, kind) {
  const list = run.deploys;
  let n = 0;
  const seat = run.player.seat;
  for (let i = 0; i < list.length; i++) if (list[i].active && list[i].kind === kind && list[i].seat === seat) n++;
  return n;
}

// 가장 가까운 맞힐 수 있는 적(수평 거리). sight가 참이면 시야가 열린 적만. 거리가 같으면 칸 번호가 작은 쪽이다.
let avoidEnemy = null;   // 참조가 null이 아니면 nearestEnemy가 그 적을 건너뛴다(쌍둥지의 둘째 등지가 잠깐 쓴다)
function nearestEnemy(run, x, y, z, range, sight) {
  let best = null;
  let bestD = Infinity;
  for (let i = 0; i <= ENEMY_CAP; i++) {
    const e = enemyAt(run, i);
    if (!targetable(e) || e === avoidEnemy) continue;
    const r = range + e.radius;
    const d2 = dist2XZ(e.x, e.z, x, z);
    if (d2 > r * r || d2 >= bestD) continue;
    if (sight && !lineOfSight(run, x, y, z, e.x, e.y + e.height * 0.5, e.z)) continue;
    best = e;
    bestD = d2;
  }
  return best;
}

// 포대가 쏜다. 뜬 포대는 플레이어 조준 대상이 사거리 안이면 그 적을, 아니면 가장 가까운 적을 쏜다. 뜬 포대는 몸이 총구 높이다
function tickTurret(run, d) {
  const escort = d.mode === DEPLOY_MODE.ESCORT;
  const eye = escort ? 0 : TURRET_EYE;
  let e = null;
  const t = run.player.target;
  if (escort && t !== null && targetable(t)) {
    const r = d.range + t.radius;
    if (dist2XZ(t.x, t.z, d.x, d.z) <= r * r) e = t;
  }
  if (e === null) e = nearestEnemy(run, d.x, d.y + eye, d.z, d.range, true);
  if (e === null) return;
  const ey = e.y + e.height * 0.5;
  pushFx(run, FX.KIT_BEAM, d.x, d.y + eye, d.z, e.x, ey, e.z, null);
  playerHit(run, e, d.coef, KIND.SKILL, d.procCoef, 0);
}

// 반디 하나를 (x, z)에서 내보낸다. 대상은 range 안 가장 가까운 적이다. 풀이 가득이면 가장 오래된 반디가 밀려난다. 없으면 null.
export function spawnSeeker(run, x, y, z, coef, radius, speed, hover, life, findRange) {
  const e = nearestEnemy(run, x, y, z, findRange, false);
  if (e === null) return null;
  const d = placeDeploy(run, DEPLOY.SEEKER, 8, false);
  d.x = x; d.y = y; d.z = z;
  d.coef = coef; d.radius = radius; d.speed = speed; d.range = hover; d.t = life;
  d.procCoef = 0.3;
  d.target = e;
  return d;
}

function stepSeeker(run, d, dt) {
  let e = d.target;
  if (e === null || !targetable(e)) {
    e = nearestEnemy(run, d.x, d.y, d.z, 22, false);
    d.target = e;
    if (e === null) return;
  }
  const tx = e.x;
  const ty = e.y + e.height * 0.5;
  const tz = e.z;
  const dx = tx - d.x;
  const dz = tz - d.z;
  const dist = Math.sqrt(dx * dx + dz * dz);   // 반디는 지면 위 hover에 묶여 있으니 닿음은 수평 거리로 잰다(설계 2.1)
  const reach = e.radius + SEEKER_HIT;
  let step = d.speed * dt;
  if (d.mode === DEPLOY_MODE.QUEEN) { stepQueen(run, d, e, dx, dz, dist, reach, step, dt); return; }
  if (dist <= reach + step) {
    // 닿았다. 터진다.
    d.active = false;
    d.target = null;
    pushFx(run, FX.KIT_RING, d.x, d.y, d.z, d.radius * (1 + run.player.stats.aoePct / 100), 1, 0, null);
    explode(run, tx, ty, tz, d.radius, d.coef, KIND.SKILL, d.procCoef, 0, 0);
    return;
  }
  if (step > dist) step = dist;
  const nx = d.x + dx / dist * step;
  const nz = d.z + dz / dist * step;
  // 지면보다 hover 위를 유지한다. 앞 지면이 반디 높이보다 높으면 그 자리에서 터진다.
  const g = groundAt(run, nx, nz);
  if (g > d.y) {
    d.active = false;
    d.target = null;
    pushFx(run, FX.KIT_RING, d.x, d.y, d.z, d.radius * (1 + run.player.stats.aoePct / 100), 1, 0, null);
    explode(run, d.x, d.y, d.z, d.radius, d.coef, KIND.SKILL, d.procCoef, 0, 0);
    return;
  }
  d.x = nx;
  d.z = nz;
  d.y = g + d.range;
}

// 왕반디(SET_SKILL_DESIGN 2.8): 대상 곁(닿는 거리)까지 날아가 붙고, period마다 대상을 문다. 터지지 않는다.
// 앞 지면이 높으면 넘어간다(지면 위 range 높이를 지킨다). 물기 간격은 붙어 있지 않아도 센다
function stepQueen(run, d, e, dx, dz, dist, reach, step, dt) {
  if (dist > reach) {
    let s = dist - reach;
    if (s > step) s = step;
    d.x += dx / dist * s;
    d.z += dz / dist * s;
    d.y = groundAt(run, d.x, d.z) + d.range;
  }
  d.tickT -= dt;
  if (d.tickT > TICK_EPS) return;
  d.tickT += d.period;
  if (dist > reach + step) return;   // 아직 닿지 않았으면 물지 않는다
  pushFx(run, FX.KIT_RING, e.x, e.y + e.height + 0.2, e.z, 0.6, 0, 0, null);
  playerHit(run, e, d.coef, KIND.SKILL, d.procCoef, 0);
}

// 범위형(회오리, 칼춤): 반경 안 모든 적에게 피해와 감속
function tickArea(run, d) {
  const r = d.radius * (1 + run.player.stats.aoePct / 100);
  const n = collectCircle(run, d.x, d.z, r, DLIST);
  for (let i = 0; i < n; i++) {
    const e = DLIST[i];
    DLIST[i] = null;
    if (!e.alive) continue;
    playerHit(run, e, d.coef, KIND.SKILL, d.procCoef, 0);
    slowEnemy(e, d.slow);
  }
}

// 줄형(올무 줄): 선분에서 radius 안의 적에게 피해와 감속
function tickLine(run, d) {
  const n = d.mode === DEPLOY_MODE.DELTA ? collectTriangle(run, d, d.radius, DLIST) : collectSegment(run, d.x, d.z, d.bx, d.bz, d.radius, DLIST);
  for (let i = 0; i < n; i++) {
    const e = DLIST[i];
    DLIST[i] = null;
    if (!e.alive) continue;
    playerHit(run, e, d.coef, KIND.SKILL, d.procCoef, 0);
    slowEnemy(e, d.slow);
  }
}

// 놓는 것 12칸을 칸 번호 순서로 갱신한다.
function stepDeploys(run, dt) {
  const list = run.deploys;
  const p = run.player;
  for (let i = 0; i < list.length; i++) {
    const d = list[i];
    if (!d.active || d.seat !== p.seat) continue;   // 자기 자리의 놓는 것만(stepKit은 자리마다 불린다)
    const kind = d.kind;
    if (kind === DEPLOY.SEEKER) {
      d.t -= dt;
      if (d.t <= 0) { d.active = false; d.target = null; continue; }
      stepSeeker(run, d, dt);
      continue;
    }
    if (d.mode === DEPLOY_MODE.CHASE) chaseStep(run, d, dt);
    else if (d.follow && d.mode === DEPLOY_MODE.ESCORT) escortSpot(p, d);
    else if (d.follow) { d.x = p.x; d.y = p.y; d.z = p.z; }
    d.t -= dt;
    if (kind === DEPLOY.TRAP) {
      if (d.n === 1) { d.armT -= dt; if (d.armT <= TICK_EPS) twinSecond(run, d); continue; }   // 겹덫 둘째 폭발 기다리는 중
      if (d.armT > 0) { d.armT -= dt; }
      else if (nearestEnemy(run, d.x, d.y, d.z, d.range, false) !== null) { popTrap(run, d, true); continue; }
    } else {
      d.tickT -= dt;
      while (d.tickT <= TICK_EPS && d.active) {
        d.tickT += d.period > 0 ? d.period : 1;
        if (kind === DEPLOY.TURRET) tickTurret(run, d);
        else if (kind === DEPLOY.NEST) {
          if (d.mode === DEPLOY_MODE.PAIR) pairTick(run, d);
          else spawnSeeker(run, d.x, d.y + d.range, d.z, d.coef, d.radius, d.speed, d.range, 6, 22);
        }
        else if (kind === DEPLOY.AREA) tickArea(run, d);
        else if (kind === DEPLOY.LINE) tickLine(run, d);
      }
    }
    if (d.t <= TICK_EPS) { d.active = false; d.target = null; }
  }
}

// 쌍둥지의 등지 하나가 반디를 내보낸다. 오른쪽 등지(side 1)는 왼쪽 등지가 마지막으로 노린 적을 피해 다른 가까운 적을 노리고,
// 다른 적이 없으면 같은 적을 함께 노린다. 노린 적은 d.target에 남긴다(등지는 d.target을 다른 데 쓰지 않는다).
function pairTick(run, d) {
  let s = null;
  if (d.side > 0) {
    const list = run.deploys;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o.active && o.kind === DEPLOY.NEST && o.mode === DEPLOY_MODE.PAIR && o.seat === d.seat && o.side < 0) { avoidEnemy = o.target; break; }
    }
    if (avoidEnemy !== null) {
      s = spawnSeeker(run, d.x, d.y + d.range, d.z, d.coef, d.radius, d.speed, d.range, 6, 22);
      avoidEnemy = null;
    }
  }
  if (s === null) s = spawnSeeker(run, d.x, d.y + d.range, d.z, d.coef, d.radius, d.speed, d.range, 6, 22);
  if (s !== null) d.target = s.target;
}

// 쫓는 빛기둥: 플레이어 조준 대상 쪽으로 수평 speed m/s(지형과 관계없이). 높이는 그 자리 지면이다
function chaseStep(run, d, dt) {
  const t = run.player.target;
  if (t === null || !targetable(t)) return;
  const dx = t.x - d.x;
  const dz = t.z - d.z;
  const l = Math.sqrt(dx * dx + dz * dz);
  if (l < 1e-4) return;
  const s = d.speed * dt < l ? d.speed * dt : l;
  d.x += dx / l * s;
  d.z += dz / l * s;
  d.y = groundAt(run, d.x, d.z);
}

// 쫓는 빛기둥(SET_SKILL_DESIGN 2.4, 하람 궤도 낙하의 변형): 드래그한 자리(자동이면 조준 대상 발밑, 없으면 정면 12 m)에 6초 동안 빛기둥을 세운다.
// 0.5초마다 3.5 m(A10 적용) 안 적에게 130%. 기절은 없다. 1개만이고 다시 쓰면 앞의 것이 사라진다.
// 하람은 인양사 파일이 없어 시전 함수를 여기 둔다(player.js가 kit_core.js를 부르면 순환 의존이 된다)
function usePillar(run, mode, u, v) {
  const p = run.player;
  if (!skillReady(p, 'pillar')) return;
  let x;
  let z;
  const t = p.target;
  if (mode > 0) {
    aimPoint2(run, 1, mode, u, v, AIMP);
    x = AIMP.x; z = AIMP.z;
  } else if (t !== null && targetable(t)) {
    x = t.x; z = t.z;
  } else {
    facingOf(run, FACE);
    x = p.x + FACE.x * 12; z = p.z + FACE.z * 12;
  }
  spendSkill(p, 'pillar');
  const d = placeDeploy(run, DEPLOY.AREA, 1, false, DEPLOY_MODE.CHASE);
  d.x = x; d.z = z; d.y = groundAt(run, x, z);
  d.t = PILLAR.life; d.period = PILLAR.period; d.tickT = PILLAR.period;
  d.coef = PILLAR.coef * setDmgMult(p, 'pillar'); d.radius = PILLAR.radius; d.procCoef = PILLAR.procCoef; d.speed = PILLAR.speed;
  pushFx(run, FX.KIT_RING, d.x, d.y + 0.2, d.z, PILLAR.radius * (1 + p.stats.aoePct / 100), 1, 0, null);
  emitSkill(run, 'pillar', t, PILLAR.procCoef, d.x, d.y, d.z);
}

// 뜬 포대 자리: 플레이어가 바라보는 쪽의 뒤 왼쪽(side -1)이나 뒤 오른쪽(side 1)으로 side m, 발 위 lift m
function escortSpot(p, d) {
  const bx = msin(p.yaw), bz = mcos(p.yaw);   // 뒤쪽(p.yaw는 대상에서 플레이어로 가는 방향의 각)
  const off = ESCORT.side * ESCORT_DIAG;
  d.x = p.x + (bx + bz * d.side) * off;
  d.z = p.z + (bz - bx * d.side) * off;
  d.y = p.y + ESCORT.lift;
}

// 표식 시간을 줄인다.
function stepMarks(run, dt) {
  for (let i = 0; i <= ENEMY_CAP; i++) {
    const e = enemyAt(run, i);
    if (e.markT > 0) e.markT = e.markT > dt ? e.markT - dt : 0;
  }
}

// 한 단계. stepPlayer 다음에 부른다. 순서: 표식, 패시브 배수 초기화와 인양사 패시브, 놓는 것.
// 인양사 파일이 아닌 곳(kit_move.js)이 한 단계마다 부를 함수들. 모듈 로드 때 채운다
export const STEP_HOOKS = []; // alloc-ok: 모듈 로드 때 한 번

export function stepKit(run, dt) {
  const p = run.player;
  const ch = CHARACTERS[run.player.charId];
  if (p.seat === 0) stepMarks(run, dt);   // 표식은 적의 것이라 한 단계에 한 번만 줄인다
  if (p.comboT <= COMBO.reset) p.comboT += dt;
  p.kitDmgTaken = 1;
  p.kitDmgPct = ch.tune.dmg === 1 ? 0 : (ch.tune.dmg - 1) * 100;
  p.kitMarkCrit = 0;
  p.kitAtkSpdPct = 0;
  p.kitQuarryPct = 0;
  const fn = PASSIVE_STEP[run.player.charId];
  if (fn !== undefined) fn(run, dt);
  for (let i = 0; i < STEP_HOOKS.length; i++) STEP_HOOKS[i](run, dt);
  stepDeploys(run, dt);
}
// @endhot

// 근접 기본 공격 판정 함수를 player.js의 표에 넣는다.
ATTACK_CAST.melee = attackMelee; // alloc-ok: 모듈 로드 때 한 번
ATTACK_CAST.thrust = attackThrust; // alloc-ok: 모듈 로드 때 한 번
ATTACK_CAST.splash = attackSplash; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.pillar = usePillar; // alloc-ok: 모듈 로드 때 한 번
