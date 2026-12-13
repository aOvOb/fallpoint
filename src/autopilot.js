// 자동 플레이 봇. 사람 대신 조이스틱과 단추 입력을 만든다. 순수 모듈. 설계 4.20.
// 적과 8~12 m를 두고 옆걸음하며 사냥하고, 상자를 열고, 비컨을 작동시키고, 충전 구역에 머물고, 결과로 들어간다.
// 난수를 쓰지 않는다(시간 기반 옆걸음). 상태는 모듈 안 작은 객체 하나이고 run이 바뀌면 스스로 초기화한다.
import {
  ENEMY_CAP, INTERACT_RADIUS, PICKUP_RADIUS, PHASE, BEACON, BEACON_RADIUS,
} from './constants.js';
import { WEAPONS } from './data.js';

const KITE_NEAR = 8;              // 이보다 가까우면 물러난다
const KITE_FAR = 12;              // 이보다 멀면 다가간다
const STRAFE_PERIOD = 2.5;        // 옆걸음 방향을 바꾸는 주기(초)
const BEACON_WAIT = 90;           // 이 시간이 지나면 상자가 남아도 비컨으로 간다(초). debug.fastClear면 바로 간다
const LOW_HP = 0.4;               // 이 비율 아래면 점멸
const DASH_ENEMY_DIST = 10;       // 점멸은 적이 이 안에 있을 때만
const HUNT_RANGE = 45;            // 시점을 맞출 적의 최대 거리
const DROP_DETOUR = 14;           // 이 안의 드롭은 주우러 간다
const ARRIVE = 1.5;               // 목표 지점에 닿았다고 보는 거리
const STAY_FRAC = 0.7;            // 충전 중 비컨 반경의 이 비율 안쪽에서만 움직인다
const LOOK_PX_RAD = 0.005;        // camera.js의 픽셀당 라디안과 같은 값(시점 맞춤 속도에만 영향)
const LOOK_GAIN = 0.35;           // 한 단계에 목표 방향 오차의 이만큼을 돌린다
const STUCK_CHECK = 1.0;          // 막힘을 보는 주기(초)
const STUCK_DIST = 1.2;           // 이 주기 동안 이만큼도 못 움직이면 막힌 것
const DETOUR_TIME = 1.4;          // 막혔을 때 옆으로 도는 시간(초)
const STUCK_MAX = 4;              // 연속 막힘 횟수 상한(돌아가는 시간이 이 배수까지 늘어난다)
const TWO_PI = Math.PI * 2;

// 단계 사이에 이어지는 값. run이 바뀌었거나 깊이가 새로 시작되면 초기화한다.
const S = { run: null, depth: 0, stageTime: 0, chkT: 0, chkX: 0, chkZ: 0, detourT: 0, detourSign: 1, stuckCount: 0, wantBeacon: false };

const V = { x: 0, z: 0 };         // 이동 방향 결과(세계 좌표)

function wrap(a) {
  while (a > Math.PI) a -= TWO_PI;
  while (a < -Math.PI) a += TWO_PI;
  return a;
}

// @hot
function nearestEnemy(run, p) {
  let best = null;
  let bestD = Infinity;
  for (let i = 0; i <= ENEMY_CAP; i++) {
    const e = i < ENEMY_CAP ? run.enemies[i] : run.boss;
    if (!e.alive || e.despawnT > 0) continue;
    const dx = e.x - p.x;
    const dz = e.z - p.z;
    const d = dx * dx + dz * dz;
    if (d < bestD) { bestD = d; best = e; }
  }
  return best;
}

// 가장 가까운 열 수 있는 상자. 섬광이 모자란 것은 건너뛴다. 아직 안 연 상자 수는 chestsLeft에 센다.
let chestsLeft = 0;
function nearestChest(run, p) {
  let best = null;
  let bestD = Infinity;
  chestsLeft = 0;
  const list = run.interactables;
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (!it.active || it.used) continue;
    chestsLeft++;
    if (run.flux < it.cost) continue;
    const dx = it.x - p.x;
    const dz = it.z - p.z;
    const d = dx * dx + dz * dz;
    if (d < bestD) { bestD = d; best = it; }
  }
  return best;
}

function nearestDrop(run, p) {
  let best = null;
  let bestD = DROP_DETOUR * DROP_DETOUR;
  const drops = run.drops;
  for (let i = 0; i < drops.length; i++) {
    const d = drops[i];
    if (!d.active) continue;
    const dx = d.x - p.x;
    const dz = d.z - p.z;
    const dd = dx * dx + dz * dz;
    if (dd < bestD) { bestD = dd; best = d; }
  }
  return best;
}

// (tx, tz) 쪽으로 가는 단위 방향을 V에 쓴다. 이미 ARRIVE 안이면 0.
function toward(p, tx, tz) {
  const dx = tx - p.x;
  const dz = tz - p.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d < 1e-4) { V.x = 0; V.z = 0; return d; }
  V.x = dx / d;
  V.z = dz / d;
  return d;
}

// 세계 방향(wx, wz)을 조이스틱 값으로 바꿔 쓴다(stepPlayer의 변환의 역).
function setMove(input, yaw, wx, wz) {
  const sy = Math.sin(yaw);
  const cy = Math.cos(yaw);
  let mx = cy * wx - sy * wz;
  let my = -sy * wx - cy * wz;
  const l = Math.sqrt(mx * mx + my * my);
  if (l > 1) { mx /= l; my /= l; }
  input.moveX = mx;
  input.moveY = my;
}

// 카메라를 (fx, fz) 쪽으로 돌린다.
function lookAt(run, input, fx, fz) {
  const p = run.player;
  const dx = fx - p.x;
  const dz = fz - p.z;
  if (dx * dx + dz * dz < 1e-4) return;
  const want = Math.atan2(-dx, -dz);
  const diff = wrap(want - run.camera.yaw);
  const sens = input.sensitivity > 0.01 ? input.sensitivity : 1;
  input.lookDX = (-diff * LOOK_GAIN) / (LOOK_PX_RAD * sens);
}

function resetState(run) {
  S.run = run;
  S.depth = run.depth;
  S.stageTime = 0;
  S.chkT = 0;
  S.chkX = run.player.x;
  S.chkZ = run.player.z;
  S.detourT = 0;
  S.detourSign = 1;
  S.stuckCount = 0;
  S.wantBeacon = false;
}

export function autopilotStep(run, input, dt) {
  input.enabled = false;
  input.moveX = 0;
  input.moveY = 0;
  const p = run.player;
  if (run.outcome !== null || run.phase === PHASE.DEAD || p.hp <= 0) return;
  if (S.run !== run || S.depth !== run.depth || run.stageTime < S.stageTime) resetState(run);
  S.stageTime = run.stageTime;

  const bc = run.beacon;
  const st = p.stats;
  const weapon = WEAPONS[st.weaponType];
  let enemy = nearestEnemy(run, p);
  let ed = Infinity;
  if (enemy !== null) {
    const ex = enemy.x - p.x;
    const ez = enemy.z - p.z;
    ed = Math.sqrt(ex * ex + ez * ez);
  }

  // 스킬. 대상이 있고 사거리 안일 때만 쓴다
  if (p.target !== null) {
    if (p.shatterCharges > 0) input.skillA = true;
    if (p.cd.orbital <= 0) input.skillB = true;
  }
  // 체력이 낮고 적이 가까우면 점멸
  const lowHp = p.hp < st.maxHp * LOW_HP;
  if (lowHp && enemy !== null && ed < DASH_ENEMY_DIST && p.cd.dash <= 0) input.dash = true;

  // 목표 정하기
  let goalX = 0;
  let goalZ = 0;
  let hasGoal = false;
  let interactable = false;          // 목표에서 interact를 눌러야 하는지
  let stay = false;                  // 비컨 반경 안에 머물러야 하는지
  let chase = false;                 // 적을 향해 다가가는 것을 허용하는지
  const phase = run.phase;
  const bState = bc.state;
  const dBeacon = Math.sqrt((bc.x - p.x) * (bc.x - p.x) + (bc.z - p.z) * (bc.z - p.z));

  if (phase === PHASE.COMPLETE) {
    hasGoal = true; goalX = bc.x; goalZ = bc.z; interactable = true;
  } else if (bState === BEACON.ARMING || bState === BEACON.ACTIVE) {
    stay = true;
    // 충전이 끝났는데 보스가 남았으면 보스를 쫓는다
    chase = bc.charge >= 1 && !bc.bossDead;
  } else {
    const chest = nearestChest(run, p);
    if (!S.wantBeacon && (run.stageTime >= BEACON_WAIT || chestsLeft === 0 || run.debug.fastClear)) S.wantBeacon = true;
    if (S.wantBeacon) {
      hasGoal = true; goalX = bc.x; goalZ = bc.z; interactable = true;
    } else if (chest !== null) {
      hasGoal = true; goalX = chest.x; goalZ = chest.z; interactable = true;
    }
    if (!S.wantBeacon || !hasGoal) {
      // 상자를 열 수 없는 동안에는 가까운 드롭을 줍는다
      const drop = nearestDrop(run, p);
      if (drop !== null && (enemy === null || ed > KITE_NEAR)) {
        hasGoal = true; goalX = drop.x; goalZ = drop.z; interactable = false;
      }
    }
  }

  // 충전 중에는 보스가 살아 있으면 보스를 상대한다
  if (stay && run.boss.alive) {
    enemy = run.boss;
    const bx = enemy.x - p.x;
    const bz = enemy.z - p.z;
    ed = Math.sqrt(bx * bx + bz * bz);
  }

  // 이동 방향 합성
  let wx = 0;
  let wz = 0;
  const strafeSign = Math.floor(run.stageTime / STRAFE_PERIOD) % 2 === 0 ? 1 : -1;
  if (hasGoal) {
    const d = toward(p, goalX, goalZ);
    const reach = interactable ? INTERACT_RADIUS * 0.5 : PICKUP_RADIUS * 0.5;
    if (d > reach) { wx = V.x; wz = V.z; }
    // 가는 길에 적이 너무 가까우면 물러나는 성분을 섞는다
    if (enemy !== null && ed < KITE_NEAR) {
      toward(p, enemy.x, enemy.z);
      const k = (KITE_NEAR - ed) / KITE_NEAR;
      wx -= V.x * k;
      wz -= V.z * k;
    }
  } else if (enemy !== null && ed < HUNT_RANGE) {
    toward(p, enemy.x, enemy.z);
    if (ed > KITE_FAR) { wx = V.x; wz = V.z; }
    else if (ed < KITE_NEAR) { wx = -V.x; wz = -V.z; }
    else { wx = -V.z * strafeSign; wz = V.x * strafeSign; }
    if (lowHp && ed < KITE_FAR) { wx = -V.x; wz = -V.z; }
  } else if (stay && dBeacon > bc.radius * 0.25) {
    toward(p, bc.x, bc.z);
    wx = V.x; wz = V.z;
  } else if (enemy !== null) {
    // 먼 적이라도 가까이 다가가 사냥한다
    toward(p, enemy.x, enemy.z);
    wx = V.x; wz = V.z;
  }

  // 충전 중에는 비컨 반경 안쪽에 머문다(보스를 쫓는 경우 제외)
  if (stay && !chase) {
    const lim = (bc.radius > 0 ? bc.radius : BEACON_RADIUS) * STAY_FRAC;
    if (dBeacon > lim) {
      toward(p, bc.x, bc.z);
      wx = V.x; wz = V.z;
    }
  }

  // 막힘 처리: 주기마다 움직인 거리를 본다. 못 움직였으면 잠깐 옆으로 돌고, 거듭 막히면 방향을 바꾸고 더 오래 돈다.
  S.chkT += dt;
  if (S.chkT >= STUCK_CHECK && S.detourT <= 0) {
    const mx = p.x - S.chkX;
    const mz = p.z - S.chkZ;
    if ((wx !== 0 || wz !== 0) && mx * mx + mz * mz < STUCK_DIST * STUCK_DIST && p.dashT <= 0) {
      if (S.stuckCount < STUCK_MAX) S.stuckCount++;
      if (S.stuckCount >= 2) S.detourSign = -S.detourSign;
      S.detourT = DETOUR_TIME * S.stuckCount;
      input.jump = true;
    } else {
      S.stuckCount = 0;
    }
    S.chkT = 0;
    S.chkX = p.x;
    S.chkZ = p.z;
  }
  if (S.detourT > 0) {
    S.detourT -= dt;
    const nx = -wz * S.detourSign;
    const nz = wx * S.detourSign;
    wx = nx + wx * 0.3;
    wz = nz + wz * 0.3;
  }

  // 시점: 사냥할 적이 있으면 적을, 아니면 목표를 본다
  if (enemy !== null && ed < HUNT_RANGE && (p.target !== null || !hasGoal || ed < weapon.range)) {
    lookAt(run, input, enemy.x, enemy.z);
  } else if (hasGoal) {
    lookAt(run, input, goalX, goalZ);
  } else if (stay) {
    lookAt(run, input, bc.x, bc.z);
  }
  setMove(input, run.camera.yaw, wx, wz);

  // 상호작용. 상자는 탐색 중에만, 비컨은 작동 때와 완료 뒤에만 누른다
  const pr = run.prompt;
  if (pr.active && pr.affordable) {
    if (pr.target === bc) {
      if (phase === PHASE.COMPLETE || (S.wantBeacon && bState === BEACON.IDLE)) input.interact = true;
    } else if (phase === PHASE.EXPLORE) {
      input.interact = true;
    }
  }
}
// @endhot
