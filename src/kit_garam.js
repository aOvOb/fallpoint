// 가람(포수)의 스킬 4개와 패시브. 순수 모듈. 설계 CHARACTER_DESIGN 2.3.
// 모듈 로드 때 player.js의 SKILL_CAST, DASH_CAST와 kit_core.js의 PASSIVE_STEP에 자기 함수를 넣는다.
// 기본 공격(연발포, 부채포, 관통포)은 player.js의 shot 경로와 kit_core.js의 splash가 맡는다.
// 전체가 @hot 구역이다(kit_core.js 머리 글과 같은 규칙).
import { KIND, FX, DEPLOY, DEPLOY_MODE, OWNER, STRIKE, PLAY_HALF, GRAVITY } from './constants.js';
import { CHARACTERS } from './kits.js';
import { SKILL_DEFS } from './skilldefs.js';
import { pushFx } from './state.js';
import { steepAt, heightAt } from './terrain.js';
import {
  SKILL_CAST, DASH_CAST, skillReady, spendSkill, emitSkill, startDashWith, aimPoint2,
} from './player.js';
import { explode, spawnStrike, playerHit } from './combat.js';
import { PASSIVE_STEP, facingOf, placeDeploy, setDmgMult, collectSegment } from './kit_core.js';
import { mcos, msin } from './mathx.js';

const LIST = new Array(48).fill(null);          // alloc-ok: 모듈 범위 목록. 방열파 판정 대상 담기
const FACE = { x: 0, z: 0 };                    // alloc-ok: 바라보는 방향 출력
const AIMP = { x: 0, y: 0, z: 0 };              // alloc-ok: aimPoint2 출력
const SPOT = { x: 0, z: 0 };                    // alloc-ok: 포대 자리 출력
const GARAM = CHARACTERS.garam;
const SPOT_SAMPLES = 8;                         // 포대 자리가 안 되면 플레이어 쪽으로 훑는 점 수
const AUTO_SPOT_FRAC = 0.6;                     // 자동 조준 때 포대는 대상까지 거리의 이 비율 자리에 세운다
const BRACE_SLOW = 0.1;                         // 버티기 자세 중 매 단계 거는 감속 시간(초). 제자리에 서게 하는 값이다
const LEAP_STEP_H = 1.75;                       // 도약 도착점이 출발 높이보다 이만큼 넘게 높으면 제자리에서 뛴다

function groundAt(run, x, z) {
  return run.layout ? heightAt(run.layout, x, z) : 0;
}

// @hot
// 시전 방향을 FACE에 쓴다. 끌어서 시전(mode 1, 2)이면 드래그한 쪽, 아니면 조준 대상 쪽이나 몸이 향한 쪽이다.
function castDirection(run, mode, u, v) {
  const p = run.player;
  if (mode > 0) {
    aimPoint2(run, 2, mode, u, v, AIMP);
    const dx = AIMP.x - p.x;
    const dz = AIMP.z - p.z;
    const l = Math.sqrt(dx * dx + dz * dz);
    if (l > 1e-3) { FACE.x = dx / l; FACE.z = dz / l; return; }
  }
  facingOf(run, FACE);
}

// 세울 수 있는 자리인가(이동 범위 안이고 가파르지 않다)
function spotOk(run, x, z) {
  if (x > PLAY_HALF || x < -PLAY_HALF || z > PLAY_HALF || z < -PLAY_HALF) return false;
  return !(run.layout && steepAt(run.layout, x, z));
}

// 포대 자리를 SPOT에 쓴다. 끌어서 시전이면 드래그한 자리, 아니면 대상 쪽으로 거리의 60%(없으면 몸이 향한 쪽 9 m)다.
// 자리가 안 되면 플레이어 쪽으로 8점을 훑어 처음 되는 자리를, 없으면 발밑을 쓴다.
function turretSpot(run, mode, u, v) {
  const p = run.player;
  const D = SKILL_DEFS.turret;
  let tx;
  let tz;
  if (mode > 0) {
    aimPoint2(run, 0, mode, u, v, AIMP);
    tx = AIMP.x; tz = AIMP.z;
  } else {
    facingOf(run, FACE);
    let d = D.aimRange * 0.5;
    const t = p.target;
    if (t !== null) {
      const dx = t.x - p.x;
      const dz = t.z - p.z;
      d = Math.sqrt(dx * dx + dz * dz) * AUTO_SPOT_FRAC;
      if (d > D.aimRange) d = D.aimRange;
    }
    tx = p.x + FACE.x * d;
    tz = p.z + FACE.z * d;
  }
  for (let i = 0; i <= SPOT_SAMPLES; i++) {
    const f = 1 - i / (SPOT_SAMPLES + 1);
    const x = p.x + (tx - p.x) * f;
    const z = p.z + (tz - p.z) * f;
    if (spotOk(run, x, z)) { SPOT.x = x; SPOT.z = z; return; }
  }
  SPOT.x = p.x; SPOT.z = p.z;
}

// 포대 세우기: 드래그한 자리에 포대를 세운다. 2대까지이고 3대째를 세우면 가장 오래된 것이 사라진다.
function useTurret(run, mode, u, v) {
  const p = run.player;
  if (!skillReady(p, 'turret')) return;
  const D = SKILL_DEFS.turret;
  turretSpot(run, mode, u, v);
  spendSkill(p, 'turret');
  const d = placeDeploy(run, DEPLOY.TURRET, D.max, false);
  d.x = SPOT.x; d.z = SPOT.z; d.y = groundAt(run, SPOT.x, SPOT.z);
  d.t = D.life; d.period = D.period; d.tickT = D.period;
  d.coef = D.coef * setDmgMult(p, 'turret'); d.range = D.range; d.procCoef = D.procCoef;
  pushFx(run, FX.KIT_RING, d.x, d.y + 0.2, d.z, 1.6, 1, 0, null);
  emitSkill(run, 'turret', null, D.procCoef, d.x, d.y, d.z);
}

// 뜬 포대(SET_SKILL_DESIGN 2.5): 누르면 바로 가람 곁에 포대 하나를 띄운다. 2대까지이고 3대째면 가장 오래된 것이 사라진다.
// 비어 있는 쪽(왼쪽 뒤 먼저, 다음 오른쪽 뒤)에 띄운다. 따라다니기와 쏘기는 kit_core.js의 놓는 것 갱신이 한다
function useEscort(run, mode, u, v) {
  const p = run.player;
  if (!skillReady(p, 'escort')) return;
  const D = SKILL_DEFS.escort;
  spendSkill(p, 'escort');
  const d = placeDeploy(run, DEPLOY.TURRET, D.max, false, DEPLOY_MODE.ESCORT);
  let left = false;
  const dl = run.deploys;
  for (let i = 0; i < dl.length; i++) {
    const o = dl[i];
    if (o !== d && o.active && o.kind === DEPLOY.TURRET && o.mode === DEPLOY_MODE.ESCORT && o.side < 0 && o.seat === p.seat) left = true;
  }
  d.follow = true;
  d.side = left ? 1 : -1;
  d.t = D.life; d.period = D.period; d.tickT = D.period;
  d.coef = D.coef * setDmgMult(p, 'escort'); d.range = D.range; d.procCoef = D.procCoef;
  const bx = msin(p.yaw), bz = mcos(p.yaw);
  const off = D.side * Math.SQRT1_2;
  d.x = p.x + (bx + bz * d.side) * off;
  d.z = p.z + (bz - bx * d.side) * off;
  d.y = p.y + D.lift;
  pushFx(run, FX.KIT_RING, d.x, d.y, d.z, 0.8, 1, 0, null);
  emitSkill(run, 'escort', null, D.procCoef, d.x, d.y, d.z);
}

// 버티기 자세: 4초 동안 제자리에 선다. 공격 속도, 피해 감소는 패시브 갱신이 건다. 점프나 이동기를 누르면 풀린다.
// 과열 진지(변형, id 'overheat')는 같은 자세에 공격 속도 오름과 끝의 방열파를 더한다. 칸 뜻: kitT[0] 남은 시간, kitT[2] 유지한 시간
function useBrace(run, mode, u, v) {
  braceCast(run, 'brace');
}

function useOverheat(run, mode, u, v) {
  braceCast(run, 'overheat');
}

function braceCast(run, id) {
  const p = run.player;
  if (!skillReady(p, id)) return;
  const D = SKILL_DEFS[id];
  spendSkill(p, id);
  p.kitT[0] = D.dur;
  p.kitT[2] = 0;
  pushFx(run, FX.KIT_RING, p.x, p.y + 0.2, p.z, 2.4, 1, 0, null);
  emitSkill(run, id, null, 0, p.x, p.y, p.z);
}

// 방열파: 조준한 방향(대상 쪽, 없으면 몸이 향한 쪽)으로 길이 waveLen, 폭 waveWidth. 유지한 완전한 1초마다 waveCoef, 한 번에 맞는다
function heatWave(run, secs) {
  const p = run.player;
  const D = SKILL_DEFS.overheat;
  facingOf(run, FACE);
  const ex = p.x + FACE.x * D.waveLen;
  const ez = p.z + FACE.z * D.waveLen;
  const coef = D.waveCoef * secs * setDmgMult(p, 'overheat');
  const n = collectSegment(run, p.x, p.z, ex, ez, D.waveWidth * 0.5 * (1 + p.stats.aoePct / 100), LIST);
  for (let i = 0; i < n; i++) {
    const e = LIST[i];
    LIST[i] = null;
    if (!e.alive) continue;
    playerHit(run, e, coef, KIND.SKILL, D.procCoef, 0);
  }
  pushFx(run, FX.KIT_BEAM, p.x, p.y + 1, p.z, ex, p.y + 1, ez, null);
  pushFx(run, FX.KIT_RING, p.x, p.y + 0.2, p.z, 2.4, 1, 0, null);
}

// 줄포격: 드래그한 방향으로 발밑 앞 6 m부터 4 m 간격 5곳에 0.25초 간격으로 차례로 떨어진다.
function useBarrage(run, mode, u, v) {
  const p = run.player;
  if (!skillReady(p, 'barrage')) return;
  const D = SKILL_DEFS.barrage;
  castDirection(run, mode, u, v);
  const fx = FACE.x;
  const fz = FACE.z;
  spendSkill(p, 'barrage');
  const m = setDmgMult(p, 'barrage');
  for (let i = 0; i < D.count; i++) {
    const dist = D.start + D.step * i;
    let x = p.x + fx * dist;
    let z = p.z + fz * dist;
    if (x > PLAY_HALF) x = PLAY_HALF; else if (x < -PLAY_HALF) x = -PLAY_HALF;
    if (z > PLAY_HALF) z = PLAY_HALF; else if (z < -PLAY_HALF) z = -PLAY_HALF;
    spawnStrike(run, OWNER.PLAYER, STRIKE.ORBITAL, x, z, D.radius, D.delay + D.gap * i, D.coef * m, 0, D.procCoef, D.stun);
  }
  const last = D.start + D.step * (D.count - 1);
  pushFx(run, FX.KIT_BEAM, p.x, p.y + 1, p.z, p.x + fx * last, p.y + 1, p.z + fz * last, null);
  emitSkill(run, 'barrage', null, D.procCoef, p.x + fx * last, p.y, p.z + fz * last);
}

// 교차 포격(변형, id 'cross'): 가운데 한 곳과 그 둘레 네 곳. 가운데는 두 번 터진다.
function useCross(run, mode, u, v) {
  const p = run.player;
  if (!skillReady(p, 'cross')) return;
  const D = SKILL_DEFS.cross;
  let cx, cz;
  if (mode > 0) {
    aimPoint2(run, 2, mode, u, v, AIMP);
    cx = AIMP.x; cz = AIMP.z;
  } else {
    const t = p.target;
    if (t !== null) { cx = t.x; cz = t.z; } else { facingOf(run, FACE); cx = p.x + FACE.x * 10; cz = p.z + FACE.z * 10; }
  }
  let dx = cx - p.x;
  let dz = cz - p.z;
  const len = Math.sqrt(dx * dx + dz * dz);
  if (len > D.aimRange) { cx = p.x + dx / len * D.aimRange; cz = p.z + dz / len * D.aimRange; }
  if (len > 1e-3) { dx /= len; dz /= len; } else { facingOf(run, FACE); dx = FACE.x; dz = FACE.z; }
  if (cx > PLAY_HALF) cx = PLAY_HALF; else if (cx < -PLAY_HALF) cx = -PLAY_HALF;
  if (cz > PLAY_HALF) cz = PLAY_HALF; else if (cz < -PLAY_HALF) cz = -PLAY_HALF;
  spendSkill(p, 'cross');
  const m = setDmgMult(p, 'barrage');
  const ox = dx * D.dist;
  const oz = dz * D.dist;
  spawnStrike(run, OWNER.PLAYER, STRIKE.CROSS, cx + ox, cz + oz, D.radius, D.delay, D.coef * m, 0, D.procCoef, 0);
  spawnStrike(run, OWNER.PLAYER, STRIKE.CROSS, cx - ox, cz - oz, D.radius, D.delay, D.coef * m, 0, D.procCoef, 0);
  spawnStrike(run, OWNER.PLAYER, STRIKE.CROSS, cx - oz, cz + ox, D.radius, D.delay, D.coef * m, 0, D.procCoef, 0);
  spawnStrike(run, OWNER.PLAYER, STRIKE.CROSS, cx + oz, cz - ox, D.radius, D.delay, D.coef * m, 0, D.procCoef, 0);
  spawnStrike(run, OWNER.PLAYER, STRIKE.ORBITAL, cx, cz, D.midRadius, D.midDelay, D.midCoef * m, 0, D.procCoef, 0);
  spawnStrike(run, OWNER.PLAYER, STRIKE.ORBITAL, cx, cz, D.midRadius, D.mid2Delay, D.mid2Coef * m, 0, D.procCoef, D.stun);
  pushFx(run, FX.KIT_BEAM, cx - ox, p.y + 1, cz - oz, cx + ox, p.y + 1, cz + oz, null);
  pushFx(run, FX.KIT_BEAM, cx - oz, p.y + 1, cz + ox, cx + oz, p.y + 1, cz - ox, null);
  emitSkill(run, 'cross', null, D.procCoef, cx, p.y, cz);
}

// 반동 도약: 포를 바닥에 쏘고 조이스틱 방향으로 멀리 뛰어넘는다. 떠난 자리 주변의 적이 잠깐 멈춘다. 무적은 없다.
// 땅에서 쓰면 점프와 같은 높이(2.2 m)로 솟고, 공중에서 쓰면 높이를 더하지 않는다. 이동은 점멸 추진의 경로(벽에 막히고 절벽에서 떨어진다)다.
// 도착점이 출발 높이보다 1.75 m 넘게 높거나 가파른 면이면 제자리에서 뛴다(공중 이동이 높은 턱 위로 올려 주지 못한다).
function useRecoil(run, dirX, dirZ) {
  const p = run.player;
  if (!skillReady(p, 'recoil')) return;
  const D = SKILL_DEFS.recoil;
  spendSkill(p, 'recoil');
  if (p.kitT[0] > 0) { p.kitT[0] = 0; p.slowT = 0; p.slowPct = 0; }   // 버티기 자세가 풀린다
  explode(run, p.x, p.y + 0.3, p.z, D.radius, D.coef, KIND.SKILL, D.procCoef, D.stun, 0);
  pushFx(run, FX.KIT_RING, p.x, p.y + 0.2, p.z, D.radius * (1 + p.stats.aoePct / 100), 1, 0, null);
  const grounded = p.onGround && !p.sliding;   // 가파른 면에서 미끄러지는 중이면 공중처럼 높이를 더하지 않는다
  let time = D.time;
  let dist = D.dist;
  if (grounded) {
    const v0 = Math.sqrt(2 * GRAVITY * D.peak);
    time = 2 * v0 / GRAVITY;
    const ax = p.x + dirX * dist;
    const az = p.z + dirZ * dist;
    if (groundAt(run, ax, az) > p.y + LEAP_STEP_H || (run.layout && steepAt(run.layout, ax, az))) dist = 0;
    p.vy = v0;
    p.onGround = false;
    p.coyoteT = 0;
  }
  if (dist > 0) startDashWith(run, dirX, dirZ, dist, time, 0);
}

// 패시브 자리 잡기: 1.5초 넘게 움직이지 않으면 공격력 +15%, 받는 피해 10% 감소. 버티기 자세 중에는 늘 켜진다.
// kitT[0] 버티기 자세 남은 시간, kitT[1] 움직이지 않은 시간.
function passiveGaram(run, dt) {
  const p = run.player;
  const P = GARAM.passive.p;
  const B = SKILL_DEFS.brace;
  const hot = p.skills[1] === 'overheat';
  let braced = p.kitT[0] > 0;
  if (hot && !braced && p.kitT[2] > 0) {   // 점프나 이동기로 풀려도 쌓인 만큼 쏜다
    const secs = Math.floor(p.kitT[2] + 1e-3);
    p.kitT[2] = 0;
    if (secs > 0) heatWave(run, secs > 4 ? 4 : secs);
  }
  if (braced) {
    if (hot) p.kitT[2] += dt;
    p.kitT[0] = p.kitT[0] > dt ? p.kitT[0] - dt : 0;
    if (p.kitT[0] <= 0 && hot) { p.kitT[2] = 0; heatWave(run, 4); }   // 끝까지 버텼다. 해제는 아래에서 한 번만 처리한다
    if (!p.onGround || p.dashT > 0 || p.diveDur > 0 || p.flightDur > 0) {   // 점프나 이동기로 풀린다
      p.kitT[0] = 0;
      p.slowT = 0; p.slowPct = 0;
    }
    braced = p.kitT[0] > 0;
  }
  if (braced) {
    p.slowT = BRACE_SLOW;   // 감속에 걸리지 않고 제자리에 선다(속도 0)
    p.slowPct = 1;
    p.kitDmgTaken *= 1 - B.dmgTakenPct / 100;
    if (hot) {
      const O = SKILL_DEFS.overheat;
      const step = Math.floor(p.kitT[2] + 1e-3);
      p.kitAtkSpdPct += O.atkStart + O.atkStep * (step > 3 ? 3 : step) + p.stats.setAtk.brace;
    } else p.kitAtkSpdPct += B.atkSpdPct + p.stats.setAtk.brace;
  }
  const moving = p.vx * p.vx + p.vz * p.vz > 0.04 || !p.onGround || p.dashT > 0;
  if (moving) p.kitT[1] = 0;
  else p.kitT[1] += dt;
  let need = P.still - 0.3 * p.cards.anchorfoot;
  if (need < 0.3) need = 0.3;
  if (braced || p.kitT[1] >= need) {
    p.kitDmgPct += P.atkPct;
    p.kitDmgTaken *= 1 - P.dmgTakenPct / 100;
  }
}
// @endhot

SKILL_CAST.turret = useTurret; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.brace = useBrace; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.overheat = useOverheat; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.barrage = useBarrage; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.cross = useCross; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.escort = useEscort; // alloc-ok: 모듈 로드 때 한 번
DASH_CAST.recoil = useRecoil; // alloc-ok: 모듈 로드 때 한 번
PASSIVE_STEP.garam = passiveGaram; // alloc-ok: 모듈 로드 때 한 번
