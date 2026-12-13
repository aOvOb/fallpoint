// 스테이지 진행: 시작 배치, 상자와 상호작용, 인양 비컨, 드롭 줍기, 완료, 사망 판정. 순수 모듈. 설계 4.19, 기획 2.2, 8.2, 8.3, 13.2.
// 이 파일은 깊이 숫자와 원정 방식 이름을 비교하지 않는다. 차이는 모두 run.mode가 돌려주는 값과 run.stageDef로 들어온다.
// 방식 객체를 부르는 줄만 // mode-ok 로 표시한다(lint 예외).
import {
  PHASE, BEACON, FX, INTERACT_RADIUS, PICKUP_RADIUS, BEACON_CHARGE_TIME, BOSS_SPAWN_DELAY, BOSS_SPAWN_DIST,
  COMPLETE_FADE_TIME, DEATH_DELAY, SPAWN_TICK, LARGE_EXTRA_CHANCE, SEALED_ELITES, REPAIR_HEAL,
  DEBRIS_GOLD, DEBRIS_SCRAP,
} from './constants.js';
import { STAGES, CHESTS, CHEST_KINDS, ENEMY_TYPES, ELITE_TYPES } from './data.js';
import { dist2XZ } from './mathx.js';
import { pushFx, resetStagePools } from './state.js';
import { acquire } from './pool.js';
import { buildStageLayout, heightAt, resolveCollision } from './terrain.js';
import { rollDrop } from './items.js';
import { addToBag } from './runlogic.js';
import { dropLoot, spawnDrop, healPlayer } from './combat.js';
import { forceSpawn, fadeAllEnemies } from './enemies.js';
import { spawnBoss } from './bosses.js';

const TWO_PI = Math.PI * 2;
const FAST_CHARGE_TIME = 5;        // debug.fastClear일 때 충전 시간
const BEACON_FAR = 60;             // 시작 지점에서 이만큼 떨어진 비컨을 고른다(설계 4.11)
const BOSS_ANGLE_JITTER = 1.0;     // 보스 위치: 비컨에서 지도 중심 쪽 방향에서 벗어나는 각(라디안, 양쪽)
const SEAL_RING = 6;               // 봉인함 정예가 서는 반경
const SEAL_RING_SPREAD = 3;
const SEAL_BODY = 0.8;
const BOSS_BODY = 1;
const CATEGORIES = ['weapon', 'armor', 'trinket'];

// 화면에 띄울 고정 문구(할당 없이 쓰려고 미리 만든다)
const TOAST_NEED_FLUX = '섬광이 모자랍니다';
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
  weapon: '지정 보급함(무기) 열기',
  armor: '지정 보급함(방어구) 열기',
  trinket: '지정 보급함(장신구) 열기',
};

// stageIndex별 배치 캐시. 같은 stageDef면 같은 결과이므로 한 번만 만든다.
const layoutCache = new Map();

// 상자 배치용 순서 배열(스테이지 시작 때만 쓴다)
const ORDER = [];
// 지정 보급함 드롭 옵션(재사용)
const TYPED_OPTS = { category: null, forceRarity: null, ilvl: null };
// 봉인함 정예 종류 가중치(씨앗폭 제외, 재사용)
const SEAL_WEIGHTS = { crack: 0, spitter: 0, shell: 0, eye: 0, seed: 0 };
const SEAL_EXCLUDE = 'seed';
const OUT = { x: 0, z: 0 };

function getLayout(stageIndex) {
  let layout = layoutCache.get(stageIndex);
  if (layout === undefined) {
    layout = buildStageLayout(STAGES[stageIndex]);
    layoutCache.set(stageIndex, layout);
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
  it.sealAlive = 0;
  it.claimed = false;
  it.label = interactableLabel(it);
  return it;
}

function placeChests(run, layout) {
  const spots = layout.spots;
  shuffleOrder(run.rng, spots.length);
  let next = 0;
  // 지정 보급함 두 개의 분류는 서로 다르게 고른다
  const firstCat = run.rng.int(0, CATEGORIES.length - 1);
  const secondCat = (firstCat + run.rng.int(1, CATEGORIES.length - 1)) % CATEGORIES.length;
  for (let k = 0; k < CHEST_KINDS.length; k++) {
    const kind = CHEST_KINDS[k];
    const count = CHESTS[kind].count;
    for (let n = 0; n < count && next < spots.length; n++) {
      let category = null;
      if (kind === 'typed') category = CATEGORIES[n === 0 ? firstCat : secondCat];
      if (placeChest(run, kind, spots[ORDER[next]], category) === null) return;
      next++;
    }
  }
}

// 스테이지 시작. 설계 4.19, ORCH_NOTES 체크리스트 2.
// 매개변수 n이 설계의 depth다. 원정 방식 객체에만 넘기고 비교하지 않는다.
export function startStage(run, n) {
  const mode = run.mode;
  run.depth = n; // mode-ok
  const stageIndex = mode.stageIndexFor(n); // mode-ok
  run.stageIndex = stageIndex;
  run.stageDef = STAGES[stageIndex];
  run.layout = getLayout(stageIndex);
  run.qBonus = mode.depthQBonus(n); // mode-ok
  run.eliteCap = mode.eliteCap(n); // mode-ok
  run.spawnWeights = mode.spawnWeights(n, stageIndex); // mode-ok
  run.bossEnhanced = mode.bossEnhanced(n, stageIndex); // mode-ok

  resetStagePools(run);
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
  const p = run.player;
  p.x = start.x; p.z = start.z;
  p.y = heightAt(layout, start.x, start.z);
  p.vx = 0; p.vy = 0; p.vz = 0;
  p.onGround = true;
  p.dashT = 0;
  p.burnT = 0; p.burnDps = 0;
  p.slowT = 0; p.slowPct = 0;
  p.target = null;
  // 시작 때 지도 중심을 본다(카메라 정면은 (-sin yaw, -cos yaw))
  const yaw = Math.atan2(start.x - layout.center.x, start.z - layout.center.z);
  p.yaw = yaw;
  run.camera.yaw = yaw;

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
  run.input.interact = false;
}

// 보스 위치. 비컨이 고정인 스테이지는 비컨 자리(분화구 중앙), 아니면 비컨에서 BOSS_SPAWN_DIST 떨어진 곳.
function spawnBossAtBeacon(run) {
  const bc = run.beacon;
  let x = bc.x;
  let z = bc.z;
  if (!run.stageDef.fixedBeacon) {
    const a = Math.atan2(-bc.z, -bc.x) + run.rng.range(-BOSS_ANGLE_JITTER, BOSS_ANGLE_JITTER);
    resolveCollision(run.layout, bc.x + Math.cos(a) * BOSS_SPAWN_DIST, bc.z + Math.sin(a) * BOSS_SPAWN_DIST, BOSS_BODY, OUT);
    x = OUT.x;
    z = OUT.z;
  }
  bc.bossSpawned = true;
  // run.bossEnhanced는 startStage가 이미 채웠고, spawnBoss가 지금의 run.threat를 보스 위협도로 고정한다
  spawnBoss(run, run.stageDef.boss, x, z);
}

function completeStage(run) {
  const bc = run.beacon;
  const p = run.player;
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
    if (dist2XZ(p.x, p.z, bc.x, bc.z) <= bc.radius * bc.radius) {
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
    dropLoot(run, 'sealed', it.x, it.z, 1);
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
    pr.affordable = run.flux >= best.cost;
    pr.target = best;
  } else {
    pr.active = false;
    pr.target = null;
  }
}
// @endhot

// 봉인함: 정예 SEALED_ELITES마리를 둘레에 세우고 sealRef로 잇는다. 씨앗폭은 뺀다.
function openSealed(run, it) {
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
    resolveCollision(run.layout, it.x + Math.cos(a) * r, it.z + Math.sin(a) * r, SEAL_BODY, OUT);
    const type = rng.weightedKeys(SEAL_WEIGHTS, ENEMY_TYPES) || 'crack';
    const variant = ELITE_TYPES[rng.int(0, ELITE_TYPES.length - 1)];
    const e = forceSpawn(run, type, OUT.x, OUT.z, variant);
    if (e === null) continue;
    e.sealRef = it;
    alive++;
  }
  it.sealAlive = alive;
}

// 비용을 내고 상자를 연다. 섬광이 모자라면 아무것도 하지 않고 안내만 띄운다.
function openChest(run, it) {
  if (run.flux < it.cost) {
    pushFx(run, FX.TOAST, 0, 0, 0, 0, 0, 0, TOAST_NEED_FLUX);
    return;
  }
  run.flux -= it.cost;
  it.used = true;
  pushFx(run, FX.CHEST_OPEN, it.x, it.y, it.z, 0, 0, 0, null);
  const kind = it.kind;
  const rng = run.rng;
  if (kind === 'small') {
    dropLoot(run, 'small', it.x, it.z, 1);
  } else if (kind === 'large') {
    dropLoot(run, 'large', it.x, it.z, 1);
    // 추가분은 소형 보급함 규칙
    if (rng.chance(LARGE_EXTRA_CHANCE)) dropLoot(run, 'small', it.x, it.z, 1);
  } else if (kind === 'typed') {
    TYPED_OPTS.category = it.category;
    const item = rollDrop(rng, 'typed', run.tier, run.player.stats.findPct, run.qBonus, TYPED_OPTS); // alloc-ok: 드롭
    spawnDrop(run, item, it.x, it.z);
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
  const input = run.input;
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
      run.outcome = 'stageResult';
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

// 한 프레임. 순서: 사망, 비컨, 봉인함 보상, prompt와 상호작용, 드롭 줍기.
export function stepStage(run, dt) {
  if (run.outcome !== null) return;
  const p = run.player;
  const pr = run.prompt;
  if (run.phase === PHASE.DEAD) {
    pr.active = false;
    pr.target = null;
    run.input.interact = false;
    run.deadT += dt;
    if (run.deadT >= DEATH_DELAY) run.outcome = 'dead';
    return;
  }
  if (p.hp <= 0) {
    run.phase = PHASE.DEAD;
    run.deadT = 0;
    pr.active = false;
    pr.target = null;
    run.input.interact = false;
    return;
  }
  stepBeacon(run, dt);
  stepSeals(run);
  updatePrompt(run);
  if (handleInteract(run)) {
    updatePrompt(run);
  }
  pickupDrops(run, dt);
}
