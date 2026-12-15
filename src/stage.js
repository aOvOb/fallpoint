// 스테이지 진행: 시작 배치, 상자와 상호작용, 인양 비컨, 드롭 줍기, 완료, 사망 판정. 순수 모듈. 설계 4.19, 기획 2.2, 8.2, 8.3, 13.2.
// 이 파일은 깊이 숫자와 원정 방식 이름을 비교하지 않는다. 차이는 모두 run.mode가 돌려주는 값과 run.stageDef로 들어온다.
// 방식 객체를 부르는 줄만 // mode-ok 로 표시한다(lint 예외).
import {
  PHASE, BEACON, FX, INTERACT_RADIUS, PICKUP_RADIUS, BEACON_CHARGE_TIME, BOSS_SPAWN_DELAY, BOSS_SPAWN_DIST,
  COMPLETE_FADE_TIME, DEATH_DELAY, SPAWN_TICK, SEALED_ELITES, REPAIR_HEAL,
  DEBRIS_GOLD, DEBRIS_SCRAP,
} from './constants.js';
import { STAGES, CHESTS, CHEST_KINDS, ENEMY_TYPES, ELITE_TYPES, BOOST_DROP, GEAR_DROP } from './data.js';
import { dist2XZ, matan2, mcos, mhypot, msin, detMath } from './mathx.js';
import { arrangementOf, ARRANGE_COUNT } from './rng.js';
import { pushFx, resetStagePools, usePlayer } from './state.js';
import { acquire } from './pool.js';
import { buildStageLayout, heightAt, resolveCollision, steepAt } from './terrain.js';
import { addToBag } from './runlogic.js';
import { dropLoot, dropBoost, rollScanner, healPlayer } from './combat.js';
import { nearestWalkable, resetFlow, updateFlow } from './nav.js';
import { forceSpawn, fadeAllEnemies } from './enemies.js';
import { recount, countMult, beaconRate, reviveAllOnComplete, stepDowns, allDown, standing, syncChests, RESULT_COUNTDOWN } from './coop.js';
import { spawnBoss } from './bosses.js';

const TWO_PI = Math.PI * 2;
const FAST_CHARGE_TIME = 5;        // debug.fastClear일 때 충전 시간
const BEACON_FAR = 60;             // 시작 지점에서 이만큼 떨어진 비컨을 고른다(설계 4.11)
const BOSS_ANGLE_JITTER = 1.0;     // 보스 위치: 비컨에서 지도 중심 쪽 방향에서 벗어나는 각(라디안, 양쪽)
const SEAL_RING = 6;               // 봉인함 정예가 서는 반경
const SEAL_RING_SPREAD = 3;
const SEAL_BODY = 0.8;
const SEAL_FALLBACK_TRIES = 12;    // 정예를 못 세웠을 때 더 먼 반경에서 시도하는 횟수
const SEAL_FALLBACK_EXTRA = 4;     // 시도 묶음마다 늘리는 반경(m)
const BOSS_BODY = 1;
const CATEGORIES = ['weapon', 'armor', 'trinket'];

// 화면에 띄울 고정 문구(할당 없이 쓰려고 미리 만든다)
const TOAST_NEED_FLUX = '섬광이 모자랍니다';
const TOAST_LOOKOUT = '전망대: 열지 않은 상자가 모두 보입니다';
const TRAP_TIME = 3;            // 가파른 면에서 이만큼 못 움직이면 가까운 걷는 칸으로 옮긴다(절벽 면 웅덩이에 떨어진 경우)
const TRAP_MOVE = 0.6;
const TOAST_TRAP = '갇혀서 가까운 길로 옮겨졌습니다';
const LOOKOUT_DROP = 1.5;        // 탑 윗면보다 이만큼 이내로 낮으면 올라선 것으로 본다
const LABEL_BEACON_ARM = '비컨 작동';
const LABEL_BEACON_RESULT = '스테이지 결과';
const LABELS = {
  small: '소형 보급함 열기',
  large: '대형 보급함 열기',
  sealed: '봉인함 열기',
  debris: '잔해 뒤지기',
  repair: '수리 기둥 사용',
};
const TYPED_LABELS = {
  weapon: '지정 보급함(공격) 열기',
  armor: '지정 보급함(생존) 열기',
  trinket: '지정 보급함(보조) 열기',
};

// (stageIndex, 지형 변주 번호, 배치 번호)별 배치 캐시. 같은 stageDef, 변주, 배치 번호면 같은 결과이므로 한 번만 만든다.
// 변주 0과 배치 0(기본)은 테마마다 전부 남고, 그 밖의 조합은 가장 최근 4장만 남긴다(지형 설계 6.2, 테마 설계 3.7).
// 협동은 dmath로 지형을 만드므로(멀티플레이 설계 4.5) 수학 전환 값마다 캐시를 따로 둔다.
const layoutCaches = [new Map(), new Map()];
const VARIANT_KEEP = 4;
const VARIANT_KEY = 100;
const BOSS_TURN_STEP = 0.35;       // 보스 위치가 걷는 면이 아닐 때 각도를 돌리는 간격(라디안)
const BOSS_TURN_MAX = 9;
const BOSS_HEIGHT_TOL = 3.5;
const SEAL_HEIGHT_TOL = 3.5;

// 상자 배치용 순서 배열(스테이지 시작 때만 쓴다)
const ORDER = [];
// 지정 보급함 표식(내부 이름)에서 강화 아이템 범주로
const BOOST_CAT_OF = { weapon: 'atk', armor: 'def', trinket: 'util' };
// 봉인함 정예 종류 가중치(씨앗폭 제외, 재사용)
const SEAL_WEIGHTS = { crack: 0, spitter: 0, shell: 0, eye: 0, seed: 0 };
const SEAL_EXCLUDE = 'seed';
// 자리 종류별 배분(지형 설계 3.3). 앞에서부터 채우고 자리가 모자라면 남은 후보에서 뽑는다.
// cliff는 평지 후보 중 절벽에 가장 가까운 것(절벽 밑 평지)이다.
const CHEST_PLAN = {
  large: ['high', 'low'],
  typed: ['ledge', 'ledge'],
  repair: ['open', 'open'],
  debris: ['low', 'low', 'cliff', 'cliff'],
  small: ['open', 'open', 'open', 'open', 'high', 'high', 'low', 'low'],
};
const PLAN_ORDER = ['large', 'typed', 'repair', 'debris', 'small'];
const ASSIGN = { small: [], large: [], typed: [], debris: [], repair: [] };
const USED = [];
const OUT = { x: 0, z: 0 };
const WALK = { x: 0, z: 0 };

function getLayout(stageIndex, variant, arrange) {
  const layoutCache = layoutCaches[detMath() ? 1 : 0];
  const extra = variant > 0 || arrange > 0;
  const key = (variant * ARRANGE_COUNT + arrange) * VARIANT_KEY + stageIndex;
  let layout = layoutCache.get(key);
  if (layout === undefined) {
    layout = buildStageLayout(STAGES[stageIndex], variant, arrange);
    if (extra) {
      let count = 0;
      for (const k of layoutCache.keys()) if (k >= VARIANT_KEY) count++;
      if (count >= VARIANT_KEEP) {
        for (const k of layoutCache.keys()) {
          if (k >= VARIANT_KEY) { layoutCache.delete(k); break; }
        }
      }
    }
    layoutCache.set(key, layout);
  } else if (extra) {
    layoutCache.delete(key);          // 가장 최근 순서로 옮긴다
    layoutCache.set(key, layout);
  }
  return layout;
}

// 상호작용 물체 문구. 종류마다 고정 문자열이다.
export function interactableLabel(it) {
  if (it.kind === 'typed') return TYPED_LABELS[it.category] || '';
  return LABELS[it.kind] || '';
}

function shuffleOrder(rng, n) {
  for (let i = 0; i < n; i++) ORDER[i] = i;
  for (let i = n - 1; i > 0; i--) {
    const j = rng.int(0, i);
    const t = ORDER[i]; ORDER[i] = ORDER[j]; ORDER[j] = t;
  }
}

// 후보 지점 중에서 시작 지점과 60 m 이상 떨어진 비컨을 고른다. 없으면 가장 먼 것.
function pickBeacon(run, layout, sx, sz) {
  const beacons = layout.beacons;
  const far2 = BEACON_FAR * BEACON_FAR;
  let count = 0;
  for (let i = 0; i < beacons.length; i++) {
    if (dist2XZ(sx, sz, beacons[i].x, beacons[i].z) >= far2) count++;
  }
  if (count > 0) {
    let k = run.rng.int(0, count - 1);
    for (let i = 0; i < beacons.length; i++) {
      if (dist2XZ(sx, sz, beacons[i].x, beacons[i].z) < far2) continue;
      if (k === 0) return beacons[i];
      k--;
    }
  }
  let best = beacons[0];
  let bestD = -1;
  for (let i = 0; i < beacons.length; i++) {
    const d = dist2XZ(sx, sz, beacons[i].x, beacons[i].z);
    if (d > bestD) { bestD = d; best = beacons[i]; }
  }
  return best;
}

function placeChest(run, kind, spot, category) {
  const it = acquire(run.interactables);
  if (it === null) return null;
  it.kind = kind;
  it.x = spot.x; it.z = spot.z;
  it.y = heightAt(run.layout, spot.x, spot.z);
  it.cost = CHESTS[kind].cost;
  it.category = category;
  it.used = false;
  it.usedMask = 0;
  it.sealAlive = 0;
  it.claimed = false;
  it.known = false;   // 봇의 본 상자만 알기(autopilot.js)가 쓴다. 풀을 다시 쓰므로 여기서 지운다
  it.label = interactableLabel(it);
  return it;
}

// 아직 안 쓴 후보 중 tag 자리를 하나 뽑는다(섞인 순서대로). tag가 모자라면 아무 남은 후보.
function takeSpot(spots, tag, preferTop) {
  const n = spots.length;
  let pick = -1;
  if (tag === 'cliff') {
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      const s = spots[ORDER[i]];
      if (USED[ORDER[i]] === 1 || s.tag !== 'open') continue;
      if (s.cliff < best) { best = s.cliff; pick = i; }
    }
  } else {
    if (preferTop) {
      for (let i = 0; i < n && pick < 0; i++) {
        if (USED[ORDER[i]] === 0 && spots[ORDER[i]].tag === tag && spots[ORDER[i]].top) pick = i;
      }
    }
    for (let i = 0; i < n && pick < 0; i++) {
      if (USED[ORDER[i]] === 0 && spots[ORDER[i]].tag === tag) pick = i;
    }
  }
  for (let i = 0; i < n && pick < 0; i++) if (USED[ORDER[i]] === 0) pick = i;
  if (pick < 0) return null;
  USED[ORDER[pick]] = 1;
  return spots[ORDER[pick]];
}

function placeChests(run, layout) {
  const spots = layout.spots;
  const rng = run.rng;
  shuffleOrder(rng, spots.length);
  for (let i = 0; i < spots.length; i++) USED[i] = 0;
  for (let k = 0; k < PLAN_ORDER.length; k++) {
    const kind = PLAN_ORDER[k];
    const plan = CHEST_PLAN[kind];
    const list = ASSIGN[kind];
    list.length = 0;
    const count = CHESTS[kind].count;
    for (let n = 0; n < count; n++) {
      const tag = n < plan.length ? plan[n] : 'any';
      const s = takeSpot(spots, tag, kind === 'large' && n === 0);
      if (s === null) break;
      list.push(s);
    }
  }
  // 지정 보급함 두 개의 분류는 서로 다르게 고른다
  const firstCat = rng.int(0, CATEGORIES.length - 1);
  const secondCat = (firstCat + rng.int(1, CATEGORIES.length - 1)) % CATEGORIES.length;
  for (let k = 0; k < CHEST_KINDS.length; k++) {
    const kind = CHEST_KINDS[k];
    if (kind === 'sealed') {
      // 봉인함은 봉인 터 전용 후보에서 뽑는다
      const seals = layout.sealSpots;
      const count = CHESTS.sealed.count;
      for (let n = 0; n < count && seals.length > 0; n++) {
        if (placeChest(run, kind, seals[rng.int(0, seals.length - 1)], null) === null) return;
      }
      continue;
    }
    const list = ASSIGN[kind];
    for (let n = 0; n < list.length; n++) {
      let category = null;
      if (kind === 'typed') category = CATEGORIES[n === 0 ? firstCat : secondCat];
      if (placeChest(run, kind, list[n], category) === null) return;
    }
  }
}

// 스테이지 시작. 설계 4.19, ORCH_NOTES 체크리스트 2.
// 매개변수 n이 설계의 depth다. 원정 방식 객체에만 넘기고 비교하지 않는다.
export function startStage(run, n) {
  const mode = run.mode;
  run.depth = n; // mode-ok
  const stageIndex = mode.stageIndexFor(n, run.seed); // mode-ok
  run.stageIndex = stageIndex;
  run.stageDef = STAGES[stageIndex];
  run.arrange = arrangementOf(run.seed, n);
  run.fieldSeen = false;
  run.layout = getLayout(stageIndex, mode.terrainVariantFor(n), run.arrange); // mode-ok
  run.qBonus = mode.depthQBonus(n); // mode-ok
  run.eliteCap = mode.eliteCap(n); // mode-ok
  run.spawnWeights = mode.spawnWeights(n, stageIndex); // mode-ok
  run.bossEnhanced = mode.bossEnhanced(n, stageIndex); // mode-ok

  resetStagePools(run);
  run.lookoutOn = false;
  const layout = run.layout;
  const def = run.stageDef;
  const rng = run.rng;

  // 시작 지점과 비컨
  const start = layout.starts[rng.int(0, layout.starts.length - 1)];
  const spot = pickBeacon(run, layout, start.x, start.z);
  const bc = run.beacon;
  bc.x = spot.x; bc.z = spot.z;
  bc.y = heightAt(layout, spot.x, spot.z);
  bc.state = BEACON.IDLE;
  bc.t = 0;
  bc.charge = 0;
  bc.radius = def.beaconRadius;
  bc.bossSpawned = false;
  bc.bossDead = false;
  bc.fadeT = 0;

  // 플레이어는 체력과 스킬 쿨다운을 유지하고 위치와 상태 이상만 되돌린다
  if (run.players.length > 1) { startSeats(run, layout, start); placeChests(run, layout); return; }
  const p = run.player;
  p.x = start.x; p.z = start.z;
  p.y = heightAt(layout, start.x, start.z);
  p.vx = 0; p.vy = 0; p.vz = 0;
  p.onGround = true;
  p.dashT = 0; p.dashUpT = 0; p.glideT = 0; p.riding = false; p.airBaseY = p.y;
  p.wickLeft = p.stackN.wick;   // 불사 심지는 스테이지마다 쌓임 수만큼 쓴다
  p.coyoteT = 0; p.sliding = false;
  p.flightT = 0; p.flightDur = 0; p.flightPad = -1; p.padIdx = -1; p.fallTop = p.y;
  run.padCd.fill(0);
  p.burnT = 0; p.burnDps = 0;
  p.slowT = 0; p.slowPct = 0;
  p.target = null;
  resetFlow(run.player.nav);
  updateFlow(layout, run.player.nav, p.x, p.z, 0);
  // 시작 때 올려본각이 가장 큰 탑을 본다. 탑이 없으면 지도 중심을 본다(카메라 정면은 (-sin yaw, -cos yaw))
  let lookX = layout.center.x;
  let lookZ = layout.center.z;
  const towers = layout.towers;
  if (towers !== undefined && towers.length > 0) {
    let best = -Infinity;
    for (let i = 0; i < towers.length; i++) {
      const t = towers[i];
      const slope = (t.top - p.y - 2) / Math.max(1, mhypot(t.x - start.x, t.z - start.z) - t.r);
      if (slope > best) { best = slope; lookX = t.x; lookZ = t.z; }
    }
  }
  const yaw = matan2(start.x - lookX, start.z - lookZ);
  p.yaw = yaw;
  run.player.camera.yaw = yaw;

  placeChests(run, layout);

  run.spawn.timer = SPAWN_TICK;
  const pr = run.prompt;
  pr.active = false; pr.label = ''; pr.cost = 0; pr.affordable = true; pr.target = null;
  run.phase = PHASE.EXPLORE;
  run.outcome = null;
  run.stageTime = 0;
  run.stageKills = 0;
  run.pendingSettle = false;
  run.deadT = 0;
  run.player.input.interact = false;
}

// 시작 지점에서 처음 볼 방향(탑 중 올려본각이 가장 큰 것, 없으면 지도 중심). 카메라 정면은 (-sin yaw, -cos yaw)
function startYaw(layout, start, py) {
  let lookX = layout.center.x;
  let lookZ = layout.center.z;
  const towers = layout.towers;
  if (towers !== undefined && towers.length > 0) {
    let best = -Infinity;
    for (let i = 0; i < towers.length; i++) {
      const t = towers[i];
      const slope = (t.top - py - 2) / Math.max(1, mhypot(t.x - start.x, t.z - start.z) - t.r);
      if (slope > best) { best = slope; lookX = t.x; lookZ = t.z; }
    }
  }
  return matan2(start.x - lookX, start.z - lookZ);
}

// 협동 스테이지 시작(멀티플레이 설계 3.1, 4.4). 자리 0은 시작 지점, 나머지는 2.5 m 고리 위 걷는 칸에 벌려 세운다. 난수를 쓰지 않는다.
const SEAT_SPREAD = 2.5;
function startSeats(run, layout, start) {
  const ps = run.players;
  run.padCd.fill(0);
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    let x = start.x;
    let z = start.z;
    if (i > 0) {
      const a = (i - 1) * TWO_PI / 3;
      resolveCollision(layout, start.x + mcos(a) * SEAT_SPREAD, start.z + msin(a) * SEAT_SPREAD, 0.5, OUT);
      if (nearestWalkable(layout, OUT.x, OUT.z, WALK) && Math.abs(heightAt(layout, WALK.x, WALK.z) - heightAt(layout, start.x, start.z)) < 2) { x = WALK.x; z = WALK.z; }
    }
    p.x = x; p.z = z;
    p.y = heightAt(layout, x, z);
    p.vx = 0; p.vy = 0; p.vz = 0;
    p.onGround = true;
    p.dashT = 0; p.dashUpT = 0; p.glideT = 0; p.riding = false; p.airBaseY = p.y;
    p.wickLeft = p.stackN.wick;
    p.coyoteT = 0; p.sliding = false;
    p.flightT = 0; p.flightDur = 0; p.flightPad = -1; p.padIdx = -1; p.fallTop = p.y;
    p.burnT = 0; p.burnDps = 0;
    p.slowT = 0; p.slowPct = 0;
    p.target = null;
    resetFlow(p.nav);
    updateFlow(layout, p.nav, p.x, p.z, 0);
    const yaw = startYaw(layout, { x, z }, p.y);
    p.yaw = yaw;
    p.camera.yaw = yaw;
    const pr = p.prompt;
    pr.active = false; pr.label = ''; pr.cost = 0; pr.affordable = true; pr.target = null;
    p.input.interact = false;
    p.cmd = 0;
  }
  recount(run);
  run.spawn.timer = SPAWN_TICK / countMult(run);
  run.spawnSeat = 0;
  run.resultT = -1;
  run.phase = PHASE.EXPLORE;
  run.outcome = null;
  run.stageTime = 0;
  run.stageKills = 0;
  run.pendingSettle = false;
  run.deadT = 0;
}

// 보스 위치. 비컨이 고정인 스테이지는 비컨 자리(분화구 중앙), 아니면 비컨에서 BOSS_SPAWN_DIST 떨어진 곳.
function spawnBossAtBeacon(run) {
  const bc = run.beacon;
  let x = bc.x;
  let z = bc.z;
  if (!run.stageDef.fixedBeacon) {
    const a0 = matan2(-bc.z, -bc.x) + run.rng.range(-BOSS_ANGLE_JITTER, BOSS_ANGLE_JITTER);
    // 걷는 면이고 비컨과 높이 차가 3.5 m 이하인 점을 찾는다. 아니면 각도를 번갈아 돌린다(지형 설계 3.4의 5번).
    let found = false;
    for (let k = 0; k <= BOSS_TURN_MAX && !found; k++) {
      const a = a0 + (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * BOSS_TURN_STEP;
      resolveCollision(run.layout, bc.x + mcos(a) * BOSS_SPAWN_DIST, bc.z + msin(a) * BOSS_SPAWN_DIST, BOSS_BODY, OUT);
      if (!nearestWalkable(run.layout, OUT.x, OUT.z, WALK)) continue;
      if (Math.abs(heightAt(run.layout, WALK.x, WALK.z) - bc.y) > BOSS_HEIGHT_TOL) continue;
      x = WALK.x;
      z = WALK.z;
      found = true;
    }
    if (!found) {
      resolveCollision(run.layout, bc.x + mcos(a0) * BOSS_SPAWN_DIST, bc.z + msin(a0) * BOSS_SPAWN_DIST, BOSS_BODY, OUT);
      x = OUT.x;
      z = OUT.z;
    }
  }
  bc.bossSpawned = true;
  // run.bossEnhanced는 startStage가 이미 채웠고, spawnBoss가 지금의 run.threat를 보스 위협도로 고정한다
  spawnBoss(run, run.stageDef.boss, x, z);
}

function completeStage(run) {
  const bc = run.beacon;
  const p = run.player;
  if (run.players.length > 1) {
    reviveAllOnComplete(run);
    for (let i = 0; i < run.players.length; i++) { run.players[i].burnT = 0; run.players[i].burnDps = 0; }
  }
  bc.state = BEACON.DONE;
  bc.fadeT = COMPLETE_FADE_TIME;
  run.phase = PHASE.COMPLETE;
  fadeAllEnemies(run);
  run.pendingSettle = true;
  p.burnT = 0; p.burnDps = 0;
  pushFx(run, FX.BEACON_DONE, bc.x, bc.y, bc.z, 0, 0, 0, null);
}

// @hot
function stepBeacon(run, dt) {
  const bc = run.beacon;
  const st = bc.state;
  if (st === BEACON.ARMING) {
    bc.t += dt;
    if (bc.t >= BOSS_SPAWN_DELAY) {
      bc.state = BEACON.ACTIVE;
      bc.t = 0;
      run.phase = PHASE.CHARGING;
      spawnBossAtBeacon(run);
    }
  } else if (st === BEACON.ACTIVE) {
    const p = run.player;
    if (run.players.length > 1) {
      // 협동: 기본 속도 x (0.5 + 0.5 x 반경 안 인원 / 서 있는 인원)(멀티플레이 설계 3.6)
      bc.charge += dt * beaconRate(run, bc) / (run.debug.fastClear ? FAST_CHARGE_TIME : BEACON_CHARGE_TIME);
      if (bc.charge > 1) bc.charge = 1;
    } else if (dist2XZ(p.x, p.z, bc.x, bc.z) <= bc.radius * bc.radius) {
      bc.charge += dt / (run.debug.fastClear ? FAST_CHARGE_TIME : BEACON_CHARGE_TIME);
      if (bc.charge > 1) bc.charge = 1;
    }
    if (bc.charge >= 1 && bc.bossDead) completeStage(run);
  } else if (st === BEACON.DONE && bc.fadeT > 0) {
    bc.fadeT -= dt;
    if (bc.fadeT < 0) bc.fadeT = 0;
  }
}

// 봉인함 정예를 모두 잡았으면 그 자리에 보상을 한 번만 준다.
function stepSeals(run) {
  const list = run.interactables;
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (!it.active || it.kind !== 'sealed' || !it.used || it.claimed || it.sealAlive > 0) continue;
    it.claimed = true;
    dropBoost(run, 'sealed', it.x, it.z, BOOST_DROP.sealed.count, 'high', null);
    dropLoot(run, 'sealed', it.x, it.z, GEAR_DROP.sealed.count);
    rollScanner(run, 'sealed', it.x, it.z);
  }
}

// 상호작용 후보 중 가장 가까운 것을 prompt에 쓴다. 후보가 없으면 prompt를 끈다.
function updatePrompt(run) {
  const p = run.player;
  const pr = run.prompt;
  const bc = run.beacon;
  const r2 = INTERACT_RADIUS * INTERACT_RADIUS;
  let bestD = r2 + 1;
  let best = null;
  let isBeacon = false;
  if (bc.state === BEACON.IDLE || (bc.state === BEACON.DONE && run.phase === PHASE.COMPLETE)) {
    const d = dist2XZ(p.x, p.z, bc.x, bc.z);
    if (d <= r2 && d < bestD) { bestD = d; isBeacon = true; }
  }
  const list = run.interactables;
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (!it.active || it.used) continue;
    if (it.kind === 'sealed' && run.phase === PHASE.COMPLETE) continue;
    const d = dist2XZ(p.x, p.z, it.x, it.z);
    if (d <= r2 && d < bestD) { bestD = d; best = it; isBeacon = false; }
  }
  if (isBeacon) {
    pr.active = true;
    pr.label = bc.state === BEACON.IDLE ? LABEL_BEACON_ARM : LABEL_BEACON_RESULT;
    pr.cost = 0;
    pr.affordable = true;
    pr.target = bc;
  } else if (best !== null) {
    pr.active = true;
    pr.label = best.label;
    pr.cost = best.cost;
    pr.affordable = run.player.flux >= best.cost;
    pr.target = best;
  } else {
    pr.active = false;
    pr.target = null;
  }
}
// @endhot

// 봉인함: 정예 SEALED_ELITES마리를 주변에 세우고 sealRef로 잇는다. 씨앗폭은 뺀다.
function openSealed(run, it) {
  run.tally.seals++;   // 인양사 해금 조건(봉인함 연 수)
  const rng = run.rng;
  const w = run.spawnWeights;
  for (let i = 0; i < ENEMY_TYPES.length; i++) {
    const t = ENEMY_TYPES[i];
    SEAL_WEIGHTS[t] = w !== null && t !== SEAL_EXCLUDE ? w[t] : 0;
  }
  const first = rng.range(0, TWO_PI);
  let alive = 0;
  for (let i = 0; i < SEALED_ELITES; i++) {
    const a = first + (TWO_PI * i) / SEALED_ELITES + rng.range(-0.3, 0.3);
    const r = SEAL_RING + rng.range(0, SEAL_RING_SPREAD);
    resolveCollision(run.layout, it.x + mcos(a) * r, it.z + msin(a) * r, SEAL_BODY, OUT);
    // 걷는 면이고 봉인함과 높이 차가 작은 자리에만 세운다
    if (!nearestWalkable(run.layout, OUT.x, OUT.z, WALK)) continue;
    if (Math.abs(heightAt(run.layout, WALK.x, WALK.z) - it.y) > SEAL_HEIGHT_TOL) continue;
    OUT.x = WALK.x;
    OUT.z = WALK.z;
    const type = rng.weightedKeys(SEAL_WEIGHTS, ENEMY_TYPES) || 'crack';
    const variant = ELITE_TYPES[rng.int(0, ELITE_TYPES.length - 1)];
    const e = forceSpawn(run, type, OUT.x, OUT.z, variant);
    if (e === null) continue;
    e.sealRef = it;
    alive++;
  }
  // 한 마리도 못 세웠으면 더 먼 반경에서 높이 제한 없이 세워 sealAlive가 바로 0이 되지 않게 한다
  for (let k = 0; alive === 0 && k < SEAL_FALLBACK_TRIES; k++) {
    const a = first + (TWO_PI * k) / SEAL_FALLBACK_TRIES;
    const r = SEAL_RING + SEAL_FALLBACK_EXTRA * (1 + (k % 3));
    resolveCollision(run.layout, it.x + mcos(a) * r, it.z + msin(a) * r, SEAL_BODY, OUT);
    if (!nearestWalkable(run.layout, OUT.x, OUT.z, WALK)) continue;
    const type = rng.weightedKeys(SEAL_WEIGHTS, ENEMY_TYPES) || 'crack';
    const variant = ELITE_TYPES[rng.int(0, ELITE_TYPES.length - 1)];
    const e = forceSpawn(run, type, WALK.x, WALK.z, variant);
    if (e === null) continue;
    e.sealRef = it;
    alive++;
  }
  if (alive === 0) {
    const e = forceSpawn(run, 'crack', it.x, it.z, ELITE_TYPES[rng.int(0, ELITE_TYPES.length - 1)]);
    if (e !== null) { e.sealRef = it; alive++; }
  }
  it.sealAlive = alive;
}

// 비용을 내고 상자를 연다. 섬광이 모자라면 아무것도 하지 않고 안내만 띄운다.
function openChest(run, it) {
  if (run.player.flux < it.cost) {
    pushFx(run, FX.TOAST, 0, 0, 0, 0, 0, 0, TOAST_NEED_FLUX);
    return;
  }
  run.player.flux -= it.cost;
  it.used = true;
  it.usedMask |= it.kind === 'sealed' ? 0xF : 1 << run.player.seat;   // 협동: 상자는 사람마다 한 번씩 연다. 봉인함은 한 번 열면 모두에게 열린다
  pushFx(run, FX.CHEST_OPEN, it.x, it.y, it.z, 0, 0, 0, null);
  const kind = it.kind;
  const rng = run.rng;
  if (kind === 'small') {
    dropBoost(run, 'small', it.x, it.z, BOOST_DROP.small.count, 'plain', null);
  } else if (kind === 'large') {
    // 첫째는 드묾 이상, 추가분은 보통 굴림. 장비는 낮은 확률로 한 개
    dropBoost(run, 'large', it.x, it.z, BOOST_DROP.large.count, 'high', null);
    if (run.relicRng.chance(BOOST_DROP.large.extraChance)) dropBoost(run, 'large', it.x, it.z, 1, 'plain', null);
    if (rng.chance(GEAR_DROP.large.chance)) dropLoot(run, 'large', it.x, it.z, 1);
    rollScanner(run, 'large', it.x, it.z);
  } else if (kind === 'typed') {
    dropBoost(run, 'typed', it.x, it.z, BOOST_DROP.typed.count, 'plain', BOOST_CAT_OF[it.category]);
  } else if (kind === 'sealed') {
    openSealed(run, it);
  } else if (kind === 'debris') {
    run.loot.gold += rng.int(DEBRIS_GOLD[0], DEBRIS_GOLD[1]) * run.tier;
    run.loot.scrap += rng.int(DEBRIS_SCRAP[0], DEBRIS_SCRAP[1]) * run.tier;
  } else if (kind === 'repair') {
    healPlayer(run, run.player.stats.maxHp * REPAIR_HEAL);
  }
}

// interact 입력을 소비하고 prompt 대상에 작용한다. 처리했으면 참.
function handleInteract(run) {
  const input = run.player.input;
  if (!input.interact) return false;
  input.interact = false;
  const pr = run.prompt;
  if (!pr.active) return false;
  const target = pr.target;
  const bc = run.beacon;
  if (target === bc) {
    if (bc.state === BEACON.IDLE) {
      bc.state = BEACON.ARMING;
      bc.t = 0;
      pushFx(run, FX.BEACON_ON, bc.x, bc.y, bc.z, 0, 0, 0, null);
    } else if (bc.state === BEACON.DONE) {
      if (run.players.length === 1) run.outcome = 'stageResult';
      else if (run.resultT < 0) run.resultT = RESULT_COUNTDOWN;   // 협동: 모두의 화면에 10초를 센 뒤 결과 화면으로 간다
    }
    return true;
  }
  openChest(run, target);
  return true;
}

// @hot
// 드롭을 PICKUP_RADIUS 안에서 자동으로 줍는다. age는 view의 솟아오름 연출에 쓴다.
function pickupDrops(run, dt) {
  const drops = run.drops;
  const p = run.player;
  const r2 = PICKUP_RADIUS * PICKUP_RADIUS;
  for (let i = 0; i < drops.length; i++) {
    const d = drops[i];
    if (!d.active) continue;
    d.age += dt;
    if (dist2XZ(p.x, p.z, d.x, d.z) > r2) continue;
    const item = d.item;
    d.active = false;
    d.item = null;
    pushFx(run, FX.ITEM_PICKUP, d.x, d.y, d.z, item.rarity, 0, 0, item);
    addToBag(run, item);
  }
}
// @endhot

// 절벽 면의 좁은 홈에 떨어져 사방이 더 높은 가파른 면이면 걸어 나올 수 없다. 3초 넘게 갇히면 가까운 걷는 칸으로 옮긴다.
function stepTrap(run, dt) {
  const p = run.player;
  if (p.flightPad >= 0 || !p.onGround || !steepAt(run.layout, p.x, p.z)) { run.trapT = 0; return; }
  if (run.trapT === 0) { run.trapX = p.x; run.trapZ = p.z; }
  if (dist2XZ(p.x, p.z, run.trapX, run.trapZ) > TRAP_MOVE * TRAP_MOVE) { run.trapT = 0; return; }
  run.trapT += dt;
  if (run.trapT < TRAP_TIME) return;
  run.trapT = 0;
  if (!nearestWalkable(run.layout, p.x, p.z, WALK)) return;
  p.x = WALK.x; p.z = WALK.z;
  p.y = heightAt(run.layout, p.x, p.z);
  p.vx = 0; p.vy = 0; p.vz = 0;
  pushFx(run, FX.TOAST, 0, 0, 0, 0, 0, 0, TOAST_TRAP);
}

// 탑 꼭대기(21 m 이상)에 올라서면 전망대가 켜진다. 한 번 켜면 스테이지가 끝날 때까지 유지된다.
function stepLookout(run) {
  if (run.lookoutOn) return;
  const towers = run.layout.towers;
  if (towers === undefined) return;
  const p = run.player;
  for (let i = 0; i < towers.length; i++) {
    const t = towers[i];
    if (t.top < 21 || p.y < t.top - LOOKOUT_DROP) continue;
    if (dist2XZ(p.x, p.z, t.x, t.z) > t.r * t.r) continue;
    run.lookoutOn = true;
    run.tally.lookouts++;   // 인양사 해금 조건(전망대, 스테이지당 한 번)
    pushFx(run, FX.TOAST, 0, 0, 0, 0, 0, 0, TOAST_LOOKOUT);
    return;
  }
}

// 한 프레임. 순서: 사망, 비컨, 봉인함 보상, prompt와 상호작용, 드롭 줍기.
export function stepStage(run, dt) {
  if (run.outcome !== null) return;
  if (run.players.length > 1) { stepStageCoop(run, dt); return; }
  const p = run.player;
  const pr = run.prompt;
  if (run.phase === PHASE.DEAD) {
    pr.active = false;
    pr.target = null;
    run.player.input.interact = false;
    run.deadT += dt;
    if (run.deadT >= DEATH_DELAY) run.outcome = 'dead';
    return;
  }
  if (p.hp <= 0) {
    run.phase = PHASE.DEAD;
    run.deadT = 0;
    pr.active = false;
    pr.target = null;
    run.player.input.interact = false;
    return;
  }
  stepBeacon(run, dt);
  stepLookout(run);
  stepTrap(run, dt);
  stepSeals(run);
  updatePrompt(run);
  if (handleInteract(run)) {
    updatePrompt(run);
  }
  pickupDrops(run, dt);
}

// ---- 협동(멀티플레이 설계 3.2, 3.5, 3.6) ----

// 봉인함 정예를 모두 잡았으면 참가자마다 보상을 준다(드롭 주인은 각 자리).
function stepSealsCoop(run) {
  const list = run.interactables;
  const ps = run.players;
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (!it.active || it.kind !== 'sealed' || it.usedMask === 0 || it.claimed || it.sealAlive > 0) continue;
    it.claimed = true;
    for (let k = 0; k < ps.length; k++) {
      if (ps[k].left || ps[k].away) continue;
      usePlayer(run, k);
      dropBoost(run, 'sealed', it.x, it.z, BOOST_DROP.sealed.count, 'high', null);
      dropLoot(run, 'sealed', it.x, it.z, GEAR_DROP.sealed.count);
      rollScanner(run, 'sealed', it.x, it.z);
    }
  }
}

// 자기 드롭만 줍는다(주인 자리만)
function pickupOwn(run, p) {
  const drops = run.drops;
  const r2 = PICKUP_RADIUS * PICKUP_RADIUS;
  for (let i = 0; i < drops.length; i++) {
    const d = drops[i];
    if (!d.active || d.seat !== p.seat) continue;
    if (dist2XZ(p.x, p.z, d.x, d.z) > r2) continue;
    const item = d.item;
    d.active = false;
    d.item = null;
    pushFx(run, FX.ITEM_PICKUP, d.x, d.y, d.z, item.rarity, 0, p.seat, item);
    addToBag(run, item);
  }
}

// 결과 화면으로 넘어갈 때 바닥에 남은 드롭을 주인 가방에 넣는다(멀티플레이 설계 3.3). 강화 아이템의 쌓임은 시뮬레이션 상태라
// 정산(secureStage)이 아니라 여기서 모든 클라이언트가 같은 단계에 처리한다. 끝나면 문맥은 자리 0이다.
function collectDrops(run) {
  const drops = run.drops;
  for (let i = 0; i < drops.length; i++) {
    const d = drops[i];
    if (!d.active) continue;
    const item = d.item;
    d.active = false;
    d.item = null;
    if (item === null || run.players[d.seat].left) continue;
    usePlayer(run, d.seat);
    addToBag(run, item);
  }
  usePlayer(run, 0);
}

function promptsOff(run) {
  const ps = run.players;
  for (let i = 0; i < ps.length; i++) {
    const pr = ps[i].prompt;
    pr.active = false;
    pr.target = null;
    ps[i].input.interact = false;
  }
}

// 협동 한 단계. 순서: 사망, 쓰러짐과 되살리기, 전원 쓰러짐, 결과 세기, 비컨, 자리마다(전망대, 갇힘, 안내와 상호작용, 줍기), 봉인함 보상.
// 끝나면 문맥은 자리 0이다.
function stepStageCoop(run, dt) {
  if (run.phase === PHASE.DEAD) {
    promptsOff(run);
    run.deadT += dt;
    if (run.deadT >= DEATH_DELAY) run.outcome = 'dead';
    return;
  }
  stepDowns(run, dt);
  if (allDown(run)) {
    run.phase = PHASE.DEAD;
    run.deadT = 0;
    promptsOff(run);
    return;
  }
  if (run.resultT >= 0) {
    run.resultT -= dt;
    if (run.resultT <= 0) { run.resultT = 0; collectDrops(run); run.outcome = 'stageResult'; return; }
  }
  stepBeacon(run, dt);
  const drops = run.drops;
  for (let i = 0; i < drops.length; i++) if (drops[i].active) drops[i].age += dt;
  const ps = run.players;
  for (let i = 0; i < ps.length; i++) {
    usePlayer(run, i);
    const p = run.player;
    syncChests(run, i);
    if (!standing(p)) {
      p.prompt.active = false;
      p.prompt.target = null;
      p.input.interact = false;
      continue;
    }
    stepLookout(run);
    stepTrap(run, dt);
    updatePrompt(run);
    if (handleInteract(run)) updatePrompt(run);
    pickupOwn(run, p);
  }
  stepSealsCoop(run);
  usePlayer(run, 0);
}
