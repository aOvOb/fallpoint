import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInputState } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { beginRun } from '../src/runlogic.js';
import { getMode } from '../src/modes.js';
import { STAGES, CHESTS, CHEST_KINDS, BOOSTS } from '../src/data.js';
import {
  PHASE, BEACON, FX, ENEMY_CAP, BOSS_SPAWN_DELAY, BOSS_SPAWN_DIST, COMPLETE_FADE_TIME, DEATH_DELAY,
  BEACON_CHARGE_TIME, SEALED_ELITES, REPAIR_HEAL, SPAWN_TICK, PICKUP_RADIUS, INTERACT_RADIUS,
} from '../src/constants.js';
import { killEnemy } from '../src/combat.js';
import { startStage, stepStage, interactableLabel } from '../src/stage.js';
import { heightAt, steepAt, buildStageLayout } from '../src/terrain.js';
import { arrangementOf } from '../src/rng.js';

const DT = 1 / 60;
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);

function newRun(modeId = 'normal', tier = 1, seed = 11) {
  const run = beginRun(createDefaultSave(), getMode(modeId), tier, seed, createInputState());
  run.player.stats.dr = 0;
  run.player.hp = run.player.stats.maxHp;
  startStage(run, 1);
  return run;
}

// 주어진 깊이들에서 배치 번호가 모두 a인 시드(캐시 시험이 배치 번호에 흔들리지 않게 고른다)
function seedWithArrange(depths, a) {
  for (let s = 1; s < 400000; s++) if (depths.every((d) => arrangementOf(s, d) === a)) return s;
  throw new Error('시드를 못 찾음');
}

function steps(run, sec) {
  const n = Math.round(sec / DT);
  for (let i = 0; i < n; i++) stepStage(run, DT);
}

function fxCount(run, type) {
  let n = 0;
  for (let i = 0; i < run.fx.count; i++) if (run.fx.list[i].type === type) n++;
  return n;
}

function chestsOf(run, kind) {
  const out = [];
  for (let i = 0; i < run.interactables.length; i++) {
    const it = run.interactables[i];
    if (it.active && it.kind === kind) out.push(it);
  }
  return out;
}

function standAt(run, x, z) {
  run.player.x = x; run.player.z = z;
}

// 플레이어를 상호작용 반경 안, 줍기 반경 밖에 세우고 interact를 한 번 누른다.
function press(run, it) {
  standAt(run, it.x + (INTERACT_RADIUS + PICKUP_RADIUS) / 2, it.z);
  run.input.interact = true;
  stepStage(run, DT);
}

function dropsActive(run) {
  let n = 0;
  for (let i = 0; i < run.drops.length; i++) if (run.drops[i].active) n++;
  return n;
}

function bagTotal(run) {
  return run.bagStage.length + run.bagSecured.length;
}

// 비컨을 작동시키고 보스가 나올 때까지 진행한다.
function armBeacon(run) {
  standAt(run, run.beacon.x + 1, run.beacon.z);
  run.input.interact = true;
  stepStage(run, DT);
  steps(run, BOSS_SPAWN_DELAY + 0.1);
}

test('startStage: 일반 원정 깊이마다 스테이지와 값이 mode에서 온다', () => {
  const run = newRun('normal');
  assert.equal(run.depth, 1);
  assert.equal(run.stageDef.slot, 0);
  assert.equal(run.stageDef, STAGES[run.stageIndex]);
  assert.equal(run.qBonus, 0);
  assert.equal(run.eliteCap, 0.35);
  assert.equal(run.spawnWeights, run.stageDef.weights);
  assert.equal(run.bossEnhanced, false);
  startStage(run, 2);
  assert.equal(run.stageDef.slot, 1);
  assert.equal(run.bossEnhanced, true);
  assert.equal(run.spawnWeights, run.stageDef.weights);
  startStage(run, 3);
  assert.equal(run.stageDef.slot, 2);
  assert.equal(run.stageDef.boss, 'eiron');
  assert.equal(run.beacon.radius, 40);
});

test('startStage: 심층 낙하 깊이 4는 첫 스테이지 배치에 정거장 가중치와 강화 보스', () => {
  const run = newRun('infinite');
  startStage(run, 4);
  assert.equal(run.stageDef.slot, 0);
  assert.equal(run.qBonus, 0.25);
  assert.equal(run.eliteCap, 0.5);
  assert.equal(run.spawnWeights, STAGES[2].weights);
  assert.equal(run.bossEnhanced, true);
  assert.equal(run.stageDef.boss, 'ormun');
});

test('startStage: 배치는 (stageIndex, 지형 변주, 배치 번호)별로 캐시하고 기본이 아닌 조합은 최근 4장만 남긴다', () => {
  // 비교는 assert.ok로 한다(배치 객체가 커서 assert.equal 실패 출력이 매우 느리다)
  const seed = seedWithArrange([1, 2, 4, 5, 6, 7, 8], 0);
  const run = newRun('infinite', 1, seed);
  const first = run.layout;                          // 깊이 1: 스테이지 0, 변주 0
  startStage(run, 2);
  const second = run.layout;                         // 깊이 2: 스테이지 1, 변주 0
  assert.ok(first !== second);
  startStage(run, 4);                                // 깊이 4: 스테이지 0, 변주 1
  const v1 = run.layout;
  assert.equal(v1.variant, 1);
  assert.ok(v1 !== first, '변주 1은 변주 0과 다른 배치');
  startStage(run, 4);
  assert.ok(run.layout === v1, '같은 열쇠는 캐시');
  startStage(run, 5);
  startStage(run, 6);                                // 변주 1 배치 3장
  startStage(run, 7);                                // 깊이 7: 변주 2 (4장째)
  startStage(run, 8);                                // 깊이 8: 변주 2. 5장째라 가장 오래된 변주 1 배치(스테이지 0)가 밀려난다
  assert.equal(run.layout.variant, 2);
  startStage(run, 4);
  assert.ok(run.layout !== v1, '밀려난 배치는 새로 만든다');
  assert.deepEqual(Array.from(run.layout.heights), Array.from(v1.heights), '새로 만들어도 같은 결과');
  startStage(run, 1);
  assert.ok(run.layout === first, '변주 0은 남는다');
  startStage(run, 2);
  assert.ok(run.layout === second);
  const other = newRun('normal', 1, seed);
  assert.ok(other.layout === first);
});

test('startStage: 배치 번호는 판 시드와 깊이로 정해지고 같은 번호는 같은 배치, 번호 0은 기본 배치', () => {
  const s0 = seedWithArrange([1], 0);
  let s2 = 1;
  while (arrangementOf(s2, 1) !== 2) s2++;
  const base = newRun('normal', 1, s0);
  assert.equal(base.arrange, 0);
  assert.equal(base.layout.arrange, 0);
  assert.deepEqual(Array.from(base.layout.heights), Array.from(buildStageLayout(STAGES[0]).heights), '번호 0은 기본 배치');
  const a = newRun('normal', 1, s2);
  assert.equal(a.arrange, 2);
  assert.equal(a.layout.arrange, 2);
  let diff = 0;
  for (let i = 0; i < a.layout.heights.length; i++) if (a.layout.heights[i] !== base.layout.heights[i]) diff++;
  assert.ok(diff > 200, `달라진 정점 ${diff}`);
  const again = newRun('normal', 1, s2);
  assert.ok(again.layout === a.layout, '같은 열쇠는 캐시');
});

test('terrainVariantFor: 일반 원정은 0, 심층 낙하는 floor((n - 1) / 3)', () => {
  const normal = getMode('normal');
  const inf = getMode('infinite');
  for (let n = 1; n <= 12; n++) {
    assert.equal(normal.terrainVariantFor(n), 0);
    assert.equal(inf.terrainVariantFor(n), Math.floor((n - 1) / 3));
  }
});

test('startStage: 상자 개수, 위치, 지정 보급함 분류', () => {
  const run = newRun('normal');
  let total = 0;
  for (let i = 0; i < CHEST_KINDS.length; i++) {
    const k = CHEST_KINDS[i];
    const list = chestsOf(run, k);
    assert.equal(list.length, CHESTS[k].count, k);
    total += list.length;
    for (let j = 0; j < list.length; j++) {
      assert.equal(list[j].cost, CHESTS[k].cost);
      assert.equal(list[j].used, false);
      assert.equal(list[j].claimed, false);
      assert.equal(list[j].sealAlive, 0);
      assert.equal(list[j].label, interactableLabel(list[j]));
      assert.ok(list[j].label.length > 0);
    }
  }
  assert.equal(total, run.interactables.length);
  const spots = run.layout.spots;
  const seen = new Set();
  for (let i = 0; i < run.interactables.length; i++) {
    const it = run.interactables[i];
    let idx = -1;
    for (let k = 0; k < spots.length; k++) if (spots[k].x === it.x && spots[k].z === it.z) idx = k;
    if (it.kind === 'sealed') {
      // 봉인함은 봉인 터 전용 후보에서 나온다
      assert.ok(run.layout.sealSpots.some((s) => s.x === it.x && s.z === it.z), '봉인 터 위에 있다');
      continue;
    }
    assert.ok(idx >= 0, '후보 지점 위에 있다');
    assert.ok(!seen.has(idx), '같은 지점을 두 번 쓰지 않는다');
    seen.add(idx);
  }
  const typed = chestsOf(run, 'typed');
  assert.notEqual(typed[0].category, typed[1].category);
  for (let i = 0; i < typed.length; i++) assert.ok(['weapon', 'armor', 'trinket'].includes(typed[i].category));
  for (const k of ['small', 'large', 'sealed', 'debris', 'repair']) {
    for (const it of chestsOf(run, k)) assert.equal(it.category, null);
  }
});

test('startStage: 시작 시선은 올려본각이 가장 큰 탑 방향과 1도 안, 탑이 없으면 지도 중심', () => {
  for (let seed = 1; seed <= 8; seed++) {
    for (let d = 1; d <= 3; d++) {
      const run = newRun('normal', 1, seed);
      startStage(run, d);
      const p = run.player;
      const L = run.layout;
      let tx = L.center.x;
      let tz = L.center.z;
      let best = -Infinity;
      for (const t of L.towers || []) {
        const slope = (t.top - p.y - 2) / Math.max(1, Math.hypot(t.x - p.x, t.z - p.z) - t.r);
        if (slope > best) { best = slope; tx = t.x; tz = t.z; }
      }
      const want = Math.atan2(p.x - tx, p.z - tz);
      let diff = Math.abs(p.yaw - want) % (Math.PI * 2);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      assert.ok(diff < Math.PI / 180, `seed ${seed} 깊이 ${d} 시선 오차 ${(diff * 180 / Math.PI).toFixed(2)}도`);
      near(run.camera.yaw, p.yaw);
    }
  }
});

test('startStage: 시작 지점, 비컨 거리, 고정 비컨', () => {
  for (let d = 1; d <= 3; d++) {
    const run = newRun('normal');
    startStage(run, d);
    const p = run.player;
    const starts = run.layout.starts;
    assert.ok(starts.some((s) => s.x === p.x && s.z === p.z));
    assert.ok(Math.hypot(p.x - run.beacon.x, p.z - run.beacon.z) >= 60 - 1e-9);
    if (run.stageDef.fixedBeacon) {
      assert.equal(run.beacon.x, run.layout.center.x);
      assert.equal(run.beacon.z, run.layout.center.z);
    }
  }
});

test('startStage: 이전 스테이지의 흔적을 모두 초기화하고 체력과 쿨다운은 유지한다', () => {
  const run = newRun('normal');
  const p = run.player;
  run.phase = PHASE.COMPLETE;
  run.outcome = 'stageResult';
  run.pendingSettle = true;
  run.stageTime = 99; run.stageKills = 12; run.deadT = 1;
  run.spawn.timer = -5;
  run.beacon.state = BEACON.DONE; run.beacon.charge = 1; run.beacon.bossDead = true;
  run.beacon.bossSpawned = true; run.beacon.fadeT = 2; run.beacon.t = 5;
  run.prompt.active = true; run.prompt.target = run.beacon;
  run.input.interact = true;
  p.hp = 77; p.cd.shatter = 3; p.cd.orbital = 9;
  p.vy = 5; p.onGround = false; p.dashT = 0.1;
  p.burnT = 2; p.burnDps = 4; p.slowT = 1; p.slowPct = 0.3;
  p.target = run.enemies[0];
  run.enemies[0].alive = true; run.aliveCount = 1;
  run.boss.alive = true;
  startStage(run, 2);
  assert.equal(run.phase, PHASE.EXPLORE);
  assert.equal(run.outcome, null);
  assert.equal(run.pendingSettle, false);
  assert.equal(run.stageTime, 0);
  assert.equal(run.stageKills, 0);
  assert.equal(run.deadT, 0);
  assert.equal(run.spawn.timer, SPAWN_TICK);
  assert.equal(run.input.interact, false);
  assert.equal(run.prompt.active, false);
  assert.equal(run.prompt.target, null);
  const bc = run.beacon;
  assert.equal(bc.state, BEACON.IDLE);
  assert.equal(bc.charge, 0);
  assert.equal(bc.t, 0);
  assert.equal(bc.fadeT, 0);
  assert.equal(bc.bossSpawned, false);
  assert.equal(bc.bossDead, false);
  assert.equal(bc.radius, STAGES[1].beaconRadius);
  assert.equal(run.aliveCount, 0);
  assert.equal(run.enemies[0].alive, false);
  assert.equal(run.boss.alive, false);
  assert.equal(p.hp, 77);
  assert.equal(p.cd.shatter, 3);
  assert.equal(p.cd.orbital, 9);
  assert.equal(p.vy, 0);
  assert.equal(p.onGround, true);
  assert.equal(p.dashT, 0);
  assert.equal(p.burnT, 0);
  assert.equal(p.burnDps, 0);
  assert.equal(p.slowT, 0);
  assert.equal(p.slowPct, 0);
  assert.equal(p.target, null);
});

test('interactableLabel: 종류마다 같은 문자열을 돌려준다', () => {
  const run = newRun('normal');
  const small = chestsOf(run, 'small')[0];
  assert.equal(interactableLabel(small), interactableLabel(small));
  assert.equal(interactableLabel(chestsOf(run, 'sealed')[0]), interactableLabel(chestsOf(run, 'sealed')[0]));
  const typed = chestsOf(run, 'typed');
  assert.notEqual(interactableLabel(typed[0]), interactableLabel(typed[1]));
});

test('prompt: 가까운 물체를 고르고 멀면 끈다. 섬광이 모자라면 affordable이 false', () => {
  const run = newRun('normal');
  const small = chestsOf(run, 'small')[0];
  // 다른 상자와 비컨이 INTERACT_RADIUS 안에 들지 않는 방위를 고른다
  let far = null;
  for (let k = 0; k < 16 && far === null; k++) {
    const a = (k * Math.PI) / 8;
    const x = small.x + Math.cos(a) * (INTERACT_RADIUS + 1);
    const z = small.z + Math.sin(a) * (INTERACT_RADIUS + 1);
    let clear = Math.hypot(run.beacon.x - x, run.beacon.z - z) > INTERACT_RADIUS;
    for (const it of run.interactables) {
      if (it.active && it !== small && Math.hypot(it.x - x, it.z - z) <= INTERACT_RADIUS) clear = false;
    }
    if (clear) far = { x, z };
  }
  assert.ok(far !== null, '멀리 설 자리');
  standAt(run, far.x, far.z);
  stepStage(run, DT);
  assert.equal(run.prompt.active, false);
  standAt(run, small.x + 1, small.z);
  run.flux = 0;
  stepStage(run, DT);
  assert.equal(run.prompt.active, true);
  assert.equal(run.prompt.target, small);
  assert.equal(run.prompt.label, small.label);
  assert.equal(run.prompt.cost, CHESTS.small.cost);
  assert.equal(run.prompt.affordable, false);
  run.flux = CHESTS.small.cost;
  stepStage(run, DT);
  assert.equal(run.prompt.affordable, true);
});

test('prompt: 비컨과 상자가 겹치면 더 가까운 쪽', () => {
  const run = newRun('normal');
  const small = chestsOf(run, 'small')[0];
  run.beacon.x = small.x + 3; run.beacon.z = small.z;
  standAt(run, small.x + 0.5, small.z);
  stepStage(run, DT);
  assert.equal(run.prompt.target, small);
  standAt(run, small.x + 2.5, small.z);
  stepStage(run, DT);
  assert.equal(run.prompt.target, run.beacon);
});

test('상자: 섬광이 모자라면 열리지 않고 TOAST만 남기며 interact는 소비된다', () => {
  const run = newRun('normal');
  const small = chestsOf(run, 'small')[0];
  run.flux = CHESTS.small.cost - 1;
  press(run, small);
  assert.equal(small.used, false);
  assert.equal(run.flux, CHESTS.small.cost - 1);
  assert.equal(dropsActive(run), 0);
  assert.equal(fxCount(run, FX.TOAST), 1);
  assert.equal(run.input.interact, false);
});

test('소형 보급함: 섬광을 내고 강화 아이템 하나가 떨어지며 3 m 안이면 줍고 쌓임이 오른다', () => {
  const run = newRun('normal');
  const small = chestsOf(run, 'small')[0];
  const sumStacks = () => Object.keys(run.player.stackN).reduce((a, id) => a + run.player.stackN[id], 0);
  const stacks0 = sumStacks();
  run.flux = CHESTS.small.cost + 40;
  press(run, small);
  assert.equal(small.used, true);
  assert.equal(run.flux, 40);
  assert.equal(fxCount(run, FX.CHEST_OPEN), 1);
  assert.equal(bagTotal(run) + dropsActive(run), 1);
  // 다시 눌러도 열리지 않는다
  run.input.interact = true;
  stepStage(run, DT);
  assert.equal(run.flux, 40);
  // 3 m 안에서 줍는다
  standAt(run, small.x + PICKUP_RADIUS - 0.5, small.z);
  stepStage(run, DT);
  assert.equal(dropsActive(run), 0);
  assert.equal(sumStacks() - stacks0, 1);
  assert.equal(run.bagStage.length, 0);
  assert.equal(fxCount(run, FX.ITEM_PICKUP), 1);
});

test('드롭 줍기: 3 m 밖이면 줍지 않고 age만 오른다', () => {
  const run = newRun('normal');
  const small = chestsOf(run, 'small')[0];
  run.flux = CHESTS.small.cost;
  press(run, small);
  standAt(run, small.x + PICKUP_RADIUS + 2, small.z);
  const before = bagTotal(run);
  stepStage(run, DT);
  stepStage(run, DT);
  if (dropsActive(run) === 1) {
    for (let i = 0; i < run.drops.length; i++) if (run.drops[i].active) assert.ok(run.drops[i].age > 0);
    assert.equal(bagTotal(run), before);
  }
});

test('대형 보급함: 강화 아이템 2개(첫째는 드묾 이상), 30%로 1개 더, 10%로 장비 1개', () => {
  const run = newRun('normal');
  const large = chestsOf(run, 'large');
  run.flux = CHESTS.large.cost + 400;
  run.relicRng.chance = () => false;
  run.rng.chance = () => false;
  press(run, large[0]);
  assert.equal(run.flux, 400);
  assert.equal(dropsActive(run), 2);
  let minRarity = 9;
  for (let i = 0; i < run.drops.length; i++) {
    if (!run.drops[i].active) continue;
    assert.ok(run.drops[i].item.relic);
    minRarity = Math.min(minRarity, run.drops[i].item.rarity);
  }
  let high = 0;
  for (let i = 0; i < run.drops.length; i++) if (run.drops[i].active && run.drops[i].item.rarity >= 2) high++;
  assert.ok(high >= 1, '첫째는 드묾 이상');
  run.relicRng.chance = (p) => p === 0.30;   // 추가분만 켠다(신호기는 끈다)
  run.rng.chance = (p) => p === 0.10;        // 장비만 켠다
  press(run, large[1]);
  assert.equal(dropsActive(run), 2 + 2 + 1 + 1);
  let gearN = 0;
  for (let i = 0; i < run.drops.length; i++) if (run.drops[i].active && !run.drops[i].item.relic) gearN++;
  assert.equal(gearN, 1);
});

test('지정 보급함: 표식 범주(공격, 생존, 보조)의 강화 아이템이 나온다', () => {
  const run = newRun('normal');
  const typed = chestsOf(run, 'typed');
  for (let t = 0; t < typed.length; t++) {
    for (let k = 0; k < 20; k++) {
      const it = typed[t];
      it.used = false;
      run.flux = CHESTS.typed.cost;
      for (let i = 0; i < run.drops.length; i++) { run.drops[i].active = false; run.drops[i].item = null; }
      press(run, it);
      let item = null;
      for (let i = 0; i < run.drops.length; i++) if (run.drops[i].active) item = run.drops[i].item;
      assert.ok(item !== null);
      assert.ok(item.relic);
      assert.equal(BOOSTS[item.relic].cat, { weapon: 'atk', armor: 'def', trinket: 'util' }[it.category]);
      assert.equal(run.flux, 0);
    }
  }
});

test('잔해 더미: 무료, 골드와 고철이 run.loot에 쌓인다(등급 곱)', () => {
  const run = newRun('normal', 3);
  const debris = chestsOf(run, 'debris')[0];
  run.flux = 0;
  press(run, debris);
  assert.equal(debris.used, true);
  assert.ok(run.loot.gold >= 20 * 3 && run.loot.gold <= 40 * 3);
  assert.ok(run.loot.scrap >= 3 * 3 && run.loot.scrap <= 6 * 3);
  assert.equal(dropsActive(run), 0);
});

test('수리 기둥: 섬광을 내고 최대 체력의 50%를 회복한다', () => {
  const run = newRun('normal');
  const repair = chestsOf(run, 'repair')[0];
  const p = run.player;
  p.hp = 10;
  run.flux = CHESTS.repair.cost + 5;
  press(run, repair);
  assert.equal(run.flux, 5);
  assert.equal(repair.used, true);
  near(p.hp, Math.min(p.stats.maxHp, 10 + p.stats.maxHp * REPAIR_HEAL));
  // 꺼진 기둥은 prompt 후보가 아니다
  stepStage(run, DT);
  assert.notEqual(run.prompt.target, repair);
});

test('봉인함: 정예 3마리(씨앗폭 제외)가 sealRef로 이어지고 모두 잡으면 드롭이 한 번만 나온다', () => {
  const run = newRun('normal');
  startStage(run, 2); // 씨앗폭 가중치가 있는 스테이지
  const sealed = chestsOf(run, 'sealed')[0];
  run.flux = 0;
  press(run, sealed);
  assert.equal(sealed.used, true);
  assert.equal(run.tally.seals, 1, '봉인함을 열면 해금 값이 오른다');
  assert.equal(sealed.sealAlive, SEALED_ELITES);
  const mine = [];
  for (let i = 0; i < ENEMY_CAP; i++) {
    const e = run.enemies[i];
    if (e.alive && e.sealRef === sealed) mine.push(e);
  }
  assert.equal(mine.length, SEALED_ELITES);
  for (const e of mine) {
    assert.equal(e.isElite, true);
    assert.notEqual(e.type, 'seed');
  }
  assert.equal(dropsActive(run), 0);
  run.rng.chance = () => false; // 정예 처치 드롭을 막아 봉인함 보상만 센다
  run.relicRng.chance = () => false;
  killEnemy(run, mine[0], 0);
  killEnemy(run, mine[1], 0);
  stepStage(run, DT);
  assert.equal(sealed.sealAlive, 1);
  assert.equal(sealed.claimed, false);
  assert.equal(fxCount(run, FX.ITEM_DROP), 0);
  killEnemy(run, mine[2], 0);
  assert.equal(sealed.sealAlive, 0);
  stepStage(run, DT);
  assert.equal(sealed.claimed, true);
  assert.equal(fxCount(run, FX.ITEM_DROP), 2, '강화 아이템 1개와 장비 1개');
  let relic = null, gearItem = null;
  for (let i = 0; i < run.drops.length; i++) {
    if (!run.drops[i].active) continue;
    if (run.drops[i].item.relic) relic = run.drops[i].item; else gearItem = run.drops[i].item;
  }
  assert.ok(relic !== null && relic.rarity >= 2, '강화 아이템은 드묾 이상');
  assert.ok(gearItem !== null && gearItem.rarity >= 2, '장비는 희귀 이상');
  steps(run, 1);
  assert.equal(fxCount(run, FX.ITEM_DROP), 2, '다시 드롭하지 않는다');
});

test('비컨: interact로 ARMING, 2초 뒤 보스가 비컨에서 25 m 떨어진 곳에 나오고 충전이 시작된다', () => {
  const run = newRun('normal');
  const bc = run.beacon;
  standAt(run, bc.x + 1, bc.z);
  run.input.interact = true;
  stepStage(run, DT);
  assert.equal(bc.state, BEACON.ARMING);
  assert.equal(fxCount(run, FX.BEACON_ON), 1);
  assert.equal(run.boss.alive, false);
  assert.equal(run.prompt.active, false);
  steps(run, BOSS_SPAWN_DELAY - 0.2);
  assert.equal(run.boss.alive, false);
  assert.equal(bc.bossSpawned, false);
  steps(run, 0.3);
  assert.equal(bc.state, BEACON.ACTIVE);
  assert.equal(bc.bossSpawned, true);
  assert.equal(run.phase, PHASE.CHARGING);
  assert.equal(run.boss.alive, true);
  assert.equal(run.boss.type, run.stageDef.boss);
  assert.equal(run.boss.enhanced, run.bossEnhanced);
  assert.equal(run.boss.fixedC, run.threat);
  const d = Math.hypot(run.boss.x - bc.x, run.boss.z - bc.z);
  assert.ok(d > BOSS_SPAWN_DIST - 6 && d < BOSS_SPAWN_DIST + 1e-6, `거리 ${d}`);
  assert.equal(fxCount(run, FX.BOSS_SPAWN), 1);
});

test('비컨: 강화 여부는 보스가 나오기 전에 정해진 run.bossEnhanced를 쓴다', () => {
  const run = newRun('normal');
  startStage(run, 2);
  armBeacon(run);
  assert.equal(run.boss.enhanced, true);
  assert.equal(run.boss.type, 'ormun');
});

test('비컨: 에이론 스테이지는 비컨(분화구 중앙) 자리에 보스가 선다', () => {
  const run = newRun('normal');
  startStage(run, 3);
  armBeacon(run);
  assert.equal(run.boss.alive, true);
  assert.equal(run.boss.type, 'eiron');
  near(run.boss.x, run.layout.center.x);
  near(run.boss.z, run.layout.center.z);
});

test('비컨: 반경 안에서만 충전이 오르고 60초에 가득 찬다', () => {
  const run = newRun('normal');
  armBeacon(run);
  const bc = run.beacon;
  const c0 = bc.charge;
  standAt(run, bc.x + bc.radius + 5, bc.z);
  steps(run, 5);
  assert.equal(bc.charge, c0);
  standAt(run, bc.x + bc.radius - 1, bc.z);
  steps(run, 6);
  near(bc.charge, 6 / BEACON_CHARGE_TIME, 0.01);
  steps(run, BEACON_CHARGE_TIME);
  assert.equal(bc.charge, 1);
});

test('비컨: debug.fastClear면 충전 5초', () => {
  const run = newRun('normal');
  run.debug.fastClear = true;
  armBeacon(run);
  standAt(run, run.beacon.x, run.beacon.z);
  steps(run, 5.1);
  assert.equal(run.beacon.charge, 1);
});

test('비컨: 충전만 끝나고 보스가 살아 있으면 완료하지 않는다', () => {
  const run = newRun('normal');
  run.debug.fastClear = true;
  armBeacon(run);
  standAt(run, run.beacon.x, run.beacon.z);
  steps(run, 6);
  assert.equal(run.beacon.charge, 1);
  assert.equal(run.phase, PHASE.CHARGING);
  assert.equal(run.pendingSettle, false);
  assert.equal(run.beacon.state, BEACON.ACTIVE);
});

test('비컨: 보스만 죽고 충전이 모자라면 완료하지 않는다', () => {
  const run = newRun('normal');
  armBeacon(run);
  run.boss.hp = 1;
  killEnemy(run, run.boss, 0);
  assert.equal(run.beacon.bossDead, true);
  steps(run, 1);
  assert.equal(run.phase, PHASE.CHARGING);
  assert.equal(run.pendingSettle, false);
});

test('비컨: 충전과 보스 처치가 모두 끝나면 COMPLETE, 적이 사라지고 정산 대기', () => {
  const run = newRun('normal');
  run.debug.fastClear = true;
  armBeacon(run);
  const bc = run.beacon;
  standAt(run, bc.x, bc.z);
  // 적 하나와 적 탄, 적 타격이 남아 있다
  run.enemies[0].alive = true; run.enemies[0].despawnT = 0; run.aliveCount = 1;
  run.enemyShots[0].active = true;
  steps(run, 5.5);
  assert.equal(bc.charge, 1);
  killEnemy(run, run.boss, 0);
  stepStage(run, DT);
  assert.equal(bc.state, BEACON.DONE);
  assert.equal(run.phase, PHASE.COMPLETE);
  assert.equal(run.pendingSettle, true);
  assert.equal(run.outcome, null);
  assert.equal(run.enemies[0].despawnT, COMPLETE_FADE_TIME);
  assert.equal(run.enemyShots[0].active, false);
  assert.equal(fxCount(run, FX.BEACON_DONE), 1);
  // 비컨 prompt는 결과 진입용이고, 여러 프레임이 지나도 완료 처리는 한 번뿐이다
  stepStage(run, DT);
  assert.equal(fxCount(run, FX.BEACON_DONE), 1);
  assert.equal(run.prompt.active, true);
  assert.equal(run.prompt.target, bc);
  assert.equal(run.outcome, null);
});

test('비컨: 완료 뒤 비컨에 다시 interact하면 stageResult', () => {
  const run = newRun('normal');
  run.debug.fastClear = true;
  armBeacon(run);
  standAt(run, run.beacon.x, run.beacon.z);
  steps(run, 5.5);
  killEnemy(run, run.boss, 0);
  stepStage(run, DT);
  assert.equal(run.phase, PHASE.COMPLETE);
  standAt(run, run.beacon.x + 50, run.beacon.z);
  run.input.interact = true;
  stepStage(run, DT);
  assert.equal(run.outcome, null);
  standAt(run, run.beacon.x + 1, run.beacon.z);
  run.input.interact = true;
  stepStage(run, DT);
  assert.equal(run.outcome, 'stageResult');
  // 결과가 나온 뒤에는 아무것도 하지 않는다
  const flux = run.flux;
  run.input.interact = true;
  stepStage(run, DT);
  assert.equal(run.flux, flux);
  assert.equal(run.input.interact, true);
});

test('완료 뒤에도 남은 섬광으로 일반 상자는 열 수 있고 봉인함은 열 수 없다', () => {
  const run = newRun('normal');
  run.debug.fastClear = true;
  armBeacon(run);
  standAt(run, run.beacon.x, run.beacon.z);
  steps(run, 5.5);
  killEnemy(run, run.boss, 0);
  stepStage(run, DT);
  assert.equal(run.phase, PHASE.COMPLETE);
  run.flux = 100;
  const small = chestsOf(run, 'small')[0];
  press(run, small);
  assert.equal(small.used, true);
  const sealed = chestsOf(run, 'sealed')[0];
  press(run, sealed);
  assert.equal(sealed.used, false);
  assert.equal(run.prompt.target === sealed, false);
});

test('사망: hp 0이면 DEAD, deadT가 0부터 오르고 DEATH_DELAY 뒤 outcome dead', () => {
  const run = newRun('normal');
  run.player.hp = 0;
  stepStage(run, DT);
  assert.equal(run.phase, PHASE.DEAD);
  assert.equal(run.deadT, 0);
  assert.equal(run.outcome, null);
  steps(run, DEATH_DELAY - 0.1);
  assert.equal(run.phase, PHASE.DEAD);
  assert.equal(run.outcome, null);
  near(run.deadT, DEATH_DELAY - 0.1, 0.05);
  steps(run, 0.2);
  assert.equal(run.outcome, 'dead');
});

test('사망 중에는 상호작용과 줍기를 하지 않는다', () => {
  const run = newRun('normal');
  const small = chestsOf(run, 'small')[0];
  run.flux = 100;
  run.player.hp = 0;
  standAt(run, small.x + 1, small.z);
  run.input.interact = true;
  stepStage(run, DT);
  stepStage(run, DT);
  assert.equal(small.used, false);
  assert.equal(run.flux, 100);
  assert.equal(run.input.interact, false);
  assert.equal(run.prompt.active, false);
});

test('비컨 작동 중 사망해도 outcome은 dead', () => {
  const run = newRun('normal');
  armBeacon(run);
  run.player.hp = 0;
  steps(run, DEATH_DELAY + 0.1);
  assert.equal(run.outcome, 'dead');
  assert.equal(run.beacon.state, BEACON.ACTIVE);
});

test('초기 ARMING 상태에서도 spawn.timer는 stage가 건드리지 않는다', () => {
  const run = newRun('normal');
  const t = run.spawn.timer;
  steps(run, 1);
  assert.equal(run.spawn.timer, t);
});

test('상자 자리 배분: 지정 보급함은 선반, 수리 기둥은 평지, 대형은 고지와 저지, 잔해는 저지와 절벽 밑', () => {
  for (let d = 1; d <= 3; d++) {
    const run = newRun('normal');
    startStage(run, d);
    const spots = run.layout.spots;
    const tagOf = (it) => spots.find((s) => s.x === it.x && s.z === it.z).tag;
    const count = (kind, tag) => chestsOf(run, kind).filter((it) => tagOf(it) === tag).length;
    // 자리가 모자라면 남은 후보에서 뽑으므로 후보가 충분한 종류만 엄격히 본다
    const have = (tag) => spots.filter((s) => s.tag === tag).length;
    assert.ok(count('typed', 'ledge') >= Math.min(2, have('ledge')), `깊이 ${d} 지정 보급함 선반`);
    assert.ok(count('repair', 'open') >= Math.min(2, have('open')), `깊이 ${d} 수리 기둥 평지`);
    assert.ok(count('large', 'high') >= 1 && count('large', 'low') >= 1, `깊이 ${d} 대형 고지와 저지`);
    assert.ok(count('debris', 'low') >= Math.min(2, have('low')), `깊이 ${d} 잔해 저지`);
  }
});

test('봉인함: 높이 제한에 모두 걸려도 정예를 최소 1마리 세워 sealAlive가 0이 아니다', () => {
  const run = newRun('normal');
  startStage(run, 2);
  const sealed = chestsOf(run, 'sealed')[0];
  run.flux = 0;
  sealed.y += 1000; // 주변 칸이 모두 높이 제한(SEAL_HEIGHT_TOL)에 걸리게 한다
  press(run, sealed);
  assert.ok(sealed.sealAlive >= 1, `sealAlive=${sealed.sealAlive}`);
  let linked = 0;
  for (let i = 0; i < ENEMY_CAP; i++) if (run.enemies[i].alive && run.enemies[i].sealRef === sealed) linked++;
  assert.equal(linked, sealed.sealAlive);
});

test('전망대: 탑 꼭대기에 오르면 켜지고 TOAST가 한 번 나오며, 스테이지를 새로 시작하면 꺼진다', () => {
  const run = newRun('normal');
  assert.equal(run.lookoutOn, false);
  const towers = run.layout.towers.filter((t) => t.top >= 21);
  if (towers.length === 0) return;
  const t = towers[0];
  standAt(run, t.x, t.z);
  run.player.y = t.top - 8;
  stepStage(run, DT);
  assert.equal(run.lookoutOn, false, '탑 중턱에서는 꺼져 있다');
  run.player.y = t.top;
  stepStage(run, DT);
  assert.equal(run.lookoutOn, true);
  assert.equal(run.tally.lookouts, 1);
  const before = fxCount(run, FX.TOAST);
  stepStage(run, DT);
  assert.equal(fxCount(run, FX.TOAST), before, 'TOAST는 한 번만');
  assert.equal(run.tally.lookouts, 1, '스테이지당 한 번만 센다');
  startStage(run, 2);
  assert.equal(run.lookoutOn, false);
});

test('갇힘: 가파른 면에서 3초 넘게 못 움직이면 가까운 걷는 칸으로 옮겨진다', () => {
  const run = newRun('normal');
  const L = run.layout;
  // 가파른 칸 하나를 찾는다
  let sx = null;
  let sz = null;
  for (let iz = 4; iz < 124 && sx === null; iz++) {
    for (let ix = 4; ix < 124; ix++) {
      const x = -80 + (ix + 0.5) * L.cell;
      const z = -80 + (iz + 0.5) * L.cell;
      if (steepAt(L, x, z) && Math.abs(x) < 50 && Math.abs(z) < 50) { sx = x; sz = z; break; }
    }
  }
  assert.ok(sx !== null, '가파른 칸');
  standAt(run, sx, sz);
  run.player.onGround = true;
  run.player.y = heightAt(L, sx, sz);
  stepStage(run, 1);
  stepStage(run, 1);
  assert.equal(steepAt(L, run.player.x, run.player.z), true, '아직 옮겨지지 않았다');
  stepStage(run, 1.2);
  assert.equal(steepAt(L, run.player.x, run.player.z), false, '걷는 칸으로 옮겨졌다');
  assert.ok(fxCount(run, FX.TOAST) >= 1);
});

test('대형 보급함과 봉인함: 신호기를 따로 굴려 떨군다(전용 난수)', () => {
  const run = newRun('normal');
  const seen = [];
  run.relicRng.chance = (p) => { seen.push(p); return true; };
  run.rng.chance = () => false;
  const large = chestsOf(run, 'large');
  run.flux = CHESTS.large.cost;
  press(run, large[0]);
  assert.deepEqual(seen, [0.30, 0.05]);   // 추가분, 신호기 순서
  let relics = 0;
  for (let i = 0; i < run.drops.length; i++) if (run.drops[i].active && run.drops[i].item.relic === 'scanner') relics++;
  assert.equal(relics, 1);
});

test('소형 보급함은 신호기를 굴리지 않는다', () => {
  const run = newRun('normal');
  let called = 0;
  run.relicRng.chance = () => { called++; return true; };
  const small = chestsOf(run, 'small');
  run.flux = CHESTS.small.cost;
  press(run, small[0]);
  assert.equal(called, 0);
});
