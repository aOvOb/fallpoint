// 노드 통합 시험. 자동 플레이로 시뮬레이션 전체를 브라우저 없이 돌린다. 설계 5.2.
// 1~4는 설계의 네 시나리오이고, 5(사망)와 6(귀환)은 원정이 끝까지 가는지 확인하려고 더했다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInputState, clearFx } from '../src/state.js';
import { createDefaultSave, getInfRecord } from '../src/save.js';
import { createRng } from '../src/rng.js';
import {
  settleDepthComplete, secureStage, settleRunEnd, threatValue, grantXp, applyPick, addToBag,
} from '../src/runlogic.js';
import {
  PHASE, BEACON, FX, SIM_DT, ENEMY_CAP, ENEMY_SHOT_CAP, BAG_SIZE, DEATH_DELAY, INF_DEPTH_Q_STEP, XP_BASE,
} from '../src/constants.js';
import { newRun, stepSim, nextDepth, isRunFinished } from '../src/sim.js';
import { autopilotStep } from '../src/autopilot.js';

const STEPS_PER_SEC = 60;
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);

function setup(modeId, tier, seed, opts = {}) {
  const save = createDefaultSave();
  const input = createInputState();
  const run = newRun(save, modeId, tier, seed, input);
  if (opts.god) run.debug.god = true;
  if (opts.fast) run.debug.fastClear = true;
  const stats = { drops: 0, rarity: [0, 0, 0, 0, 0, 0], maxAlive: 0, maxShots: 0 };
  return { save, input, run, rng: createRng(seed * 31 + 7), stats };
}

function activeShots(run) {
  let n = 0;
  for (let i = 0; i < run.enemyShots.length; i++) if (run.enemyShots[i].active) n++;
  return n;
}

// main의 RUN 프레임과 같은 순서로 한 단계. 드롭 기록과 정산을 함께 한다.
function tick(ctx) {
  const { run, input, save, rng, stats } = ctx;
  autopilotStep(run, input, SIM_DT);
  stepSim(run, SIM_DT);
  const fx = run.fx;
  for (let i = 0; i < fx.count; i++) {
    const r = fx.list[i];
    if (r.type === FX.ITEM_DROP) {
      stats.drops++;
      stats.rarity[r.a]++;
    }
  }
  clearFx(run);
  if (run.aliveCount > stats.maxAlive) stats.maxAlive = run.aliveCount;
  const shots = activeShots(run);
  if (shots > stats.maxShots) stats.maxShots = shots;
  if (run.pendingSettle) {
    settleDepthComplete(save, run, rng);
    run.pendingSettle = false;
  }
}

function assertFinite(run, where) {
  const p = run.player;
  const nums = { px: p.x, py: p.y, pz: p.z, hp: p.hp, vx: p.vx, vz: p.vz, threat: run.threat, flux: run.flux };
  for (const k of Object.keys(nums)) assert.ok(Number.isFinite(nums[k]), `${where}: player.${k} = ${nums[k]}`);
  for (let i = 0; i <= ENEMY_CAP; i++) {
    const e = i < ENEMY_CAP ? run.enemies[i] : run.boss;
    if (!e.alive) continue;
    for (const k of ['x', 'y', 'z', 'hp', 'vx', 'vz', 'dmg', 'speed']) {
      assert.ok(Number.isFinite(e[k]), `${where}: enemy ${i} ${e.type}.${k} = ${e[k]}`);
    }
  }
  for (const s of run.enemyShots) {
    if (!s.active) continue;
    for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'dmg']) assert.ok(Number.isFinite(s[k]), `${where}: shot.${k} = ${s[k]}`);
  }
}

function describe(run) {
  return `depth=${run.depth} phase=${run.phase} beacon.state=${run.beacon.state} charge=${run.beacon.charge.toFixed(2)} `
    + `boss.alive=${run.boss.alive} boss.hp=${run.boss.hp.toFixed(0)} stageTime=${run.stageTime.toFixed(1)} hp=${run.player.hp.toFixed(0)}`;
}

// 깊이 하나를 outcome이 날 때까지 돌린다. 반환은 쓴 단계 수.
function runDepth(ctx, maxSec) {
  const limit = maxSec * STEPS_PER_SEC;
  let n = 0;
  while (ctx.run.outcome === null && n < limit) {
    tick(ctx);
    n++;
  }
  return n;
}

function rarityText(r) {
  return r.join('/');
}

test('1. normal 등급1 시드7 120초: 예외 없음, 좌표 정상, 적 40 이하, 적 탄 60 이하, 처치 10 이상', (t) => {
  const ctx = setup('normal', 1, 7);
  const { run, stats } = ctx;
  for (let i = 0; i < 120 * STEPS_PER_SEC; i++) {
    tick(ctx);
    assert.ok(run.aliveCount <= ENEMY_CAP, `aliveCount ${run.aliveCount}`);
    assert.ok(stats.maxShots <= ENEMY_SHOT_CAP);
    if (i % 30 === 0) assertFinite(run, `step ${i}`);
  }
  assertFinite(run, 'end');
  assert.ok(run.totalKills >= 10, `kills ${run.totalKills}`);
  t.diagnostic(`runTime=${run.runTime.toFixed(1)}s kills=${run.totalKills} outcome=${run.outcome} phase=${run.phase} maxAlive=${stats.maxAlive} maxShots=${stats.maxShots} `
    + `drops=${stats.drops} rarity(일반/고급/희귀/영웅/전설/세트)=${rarityText(stats.rarity)} level=${run.player.level}`);
});

test('1b. normal 등급1 시드8 god 없음: 봇이 깊이 1을 죽지 않고 10분 안에 넘는다(stageResult)', (t) => {
  const ctx = setup('normal', 1, 8);
  const { run } = ctx;
  runDepth(ctx, 900);
  assert.equal(run.outcome, 'stageResult', `깊이 1 실패: ${describe(run)}`);
  assert.equal(run.phase, PHASE.COMPLETE);
  assert.ok(run.stageTime < 600, `stageTime ${run.stageTime}`);
  t.diagnostic(`깊이 1 ${run.stageTime.toFixed(0)}초 kills=${run.totalKills} level=${run.player.level} hp=${run.player.hp.toFixed(0)}`);
});

test('2. normal 등급1 시드11 god: 깊이 1~3 모두 stageResult, 마지막 뒤 isRunFinished, 완주 정산', (t) => {
  const ctx = setup('normal', 1, 11, { god: true });
  const { run, save, rng, stats } = ctx;
  const times = [];
  for (let d = 1; d <= 3; d++) {
    assert.equal(run.depth, d);
    runDepth(ctx, 900);
    assert.equal(run.outcome, 'stageResult', `깊이 ${d} 실패: ${describe(run)}`);
    assert.equal(run.phase, PHASE.COMPLETE);
    assert.equal(run.beacon.state, BEACON.DONE);
    times.push(run.stageTime);
    assert.ok(secureStage(save, run) >= 0);
    assert.equal(run.bagStage.length, 0);
    assert.ok(run.bagSecured.length <= BAG_SIZE);
    assert.equal(isRunFinished(run), d === 3);
    if (!run.mode.isFinalDepth(run.depth)) nextDepth(run);
  }
  assert.ok(isRunFinished(run));
  const goldBefore = save.gold;
  const summary = settleRunEnd(save, run, 'clear', rng);
  assert.equal(summary.how, 'clear');
  assert.ok(save.gold > goldBefore);
  assert.equal(save.stats.clears, 1);
  assert.ok(save.unlockedTier >= 2);
  assert.equal(save.pendingRun, null);
  t.diagnostic(`깊이별 모의 시간(초)=${times.map((x) => x.toFixed(0)).join('/')} 합계=${run.runTime.toFixed(0)} kills=${run.totalKills} `
    + `maxAlive=${stats.maxAlive} drops=${stats.drops} rarity=${rarityText(stats.rarity)} level=${run.player.level} 가방=${run.bagSecured.length}`);
});

test('3. infinite 등급1 시드5 god fast: 깊이 1~10, 기록 보상 4/6/8/10, 풀 길이 유지', (t) => {
  const ctx = setup('infinite', 1, 5, { god: true, fast: true });
  const { run, save } = ctx;
  const lens = {
    enemies: run.enemies.length, shots: run.enemyShots.length, drops: run.drops.length,
    inter: run.interactables.length, strikes: run.strikes.length, zones: run.zones.length,
  };
  const stageSeq = [];
  const rewardDepths = [];
  const times = [];
  for (let d = 1; d <= 10; d++) {
    assert.equal(run.depth, d);
    stageSeq.push(run.stageDef.slot);
    runDepth(ctx, 900);
    assert.equal(run.outcome, 'stageResult', `깊이 ${d} 실패: ${describe(run)}`);
    times.push(run.stageTime);
    const rewards = run.lastReport.rewards;
    for (let i = 0; i < rewards.length; i++) rewardDepths.push(rewards[i].depth);
    secureStage(save, run);
    assert.ok(run.bagSecured.length <= BAG_SIZE, `가방 ${run.bagSecured.length}`);
    assert.equal(run.enemies.length, lens.enemies);
    assert.equal(run.enemyShots.length, lens.shots);
    assert.equal(run.drops.length, lens.drops);
    assert.equal(run.interactables.length, lens.inter);
    assert.equal(run.strikes.length, lens.strikes);
    assert.equal(run.zones.length, lens.zones);
    assert.ok(run.aliveCount <= ENEMY_CAP);
    if (d < 10) nextDepth(run);
  }
  assert.deepEqual(stageSeq, [0, 1, 2, 0, 1, 2, 0, 1, 2, 0]);
  assert.deepEqual(rewardDepths, [4, 6, 8, 10]);
  const rec = getInfRecord(save, 1);
  assert.equal(rec.bestDepth, 10);
  assert.deepEqual(rec.claimed, [4, 6, 8, 10]);
  assert.ok(run.threat >= 1 + INF_DEPTH_Q_STEP * 9 - 1e-9, `threat ${run.threat}`);
  assert.ok(run.threat >= threatValue(0, 10) - 1e-9);
  assert.ok(!run.mode.isFinalDepth(run.depth));
  assert.ok(!isRunFinished(run));
  t.diagnostic(`깊이별 모의 시간(초)=${times.map((x) => x.toFixed(0)).join('/')} 합계=${run.runTime.toFixed(0)} kills=${run.totalKills} `
    + `C(깊이10)=${run.threat.toFixed(2)} drops=${dropText(ctx)} 가방=${run.bagSecured.length} 기록 보상 깊이=${rewardDepths.join(',')}`);
});

function dropText(ctx) {
  return `${ctx.stats.drops} rarity=${rarityText(ctx.stats.rarity)}`;
}

test('4. normal 등급6 시드3 60초: 예외 없음, Infinity와 NaN 없음', (t) => {
  const ctx = setup('normal', 6, 3);
  const { run } = ctx;
  for (let i = 0; i < 60 * STEPS_PER_SEC; i++) {
    tick(ctx);
    assert.ok(run.aliveCount <= ENEMY_CAP);
    if (i % 30 === 0) assertFinite(run, `step ${i}`);
  }
  assertFinite(run, 'end');
  t.diagnostic(`runTime=${run.runTime.toFixed(1)}s outcome=${run.outcome} kills=${run.totalKills} hp=${run.player.hp.toFixed(0)}`);
});

test('5. 사망: 등급6 일반 원정에서 죽으면 DEAD 뒤 outcome dead, 이후 단계는 아무것도 안 하고, 사망 정산', (t) => {
  const ctx = setup('normal', 6, 3);
  const { run, save, rng } = ctx;
  let deadStep = -1;
  const limit = 600 * STEPS_PER_SEC;
  let n = 0;
  while (run.outcome === null && n < limit) {
    tick(ctx);
    n++;
    if (deadStep < 0 && run.phase === PHASE.DEAD) deadStep = n;
  }
  assert.equal(run.outcome, 'dead', describe(run));
  assert.equal(run.phase, PHASE.DEAD);
  assert.ok(deadStep > 0);
  assert.ok(run.deadT >= DEATH_DELAY - 1e-9);
  const rt = run.runTime;
  const kills = run.totalKills;
  for (let i = 0; i < 120; i++) tick(ctx);
  assert.equal(run.runTime, rt);
  assert.equal(run.totalKills, kills);
  const summary = settleRunEnd(save, run, 'death', rng);
  assert.equal(summary.how, 'death');
  assert.equal(save.stats.deaths, 1);
  assert.equal(save.pendingRun, null);
  assert.equal(settleRunEnd(save, run, 'death', rng), summary);
  t.diagnostic(`사망 시점 모의 시간=${(deadStep / STEPS_PER_SEC).toFixed(1)}s 깊이=${run.depth} kills=${run.totalKills} 잃은 장비=${summary.lostItems.length}`);
});

test('6. 귀환: 심층 낙하 깊이 3 완료 뒤 귀환 정산, 장비가 저장으로 이동하고 중복 정산 없음', (t) => {
  const ctx = setup('infinite', 1, 5, { god: true, fast: true });
  const { run, save, rng } = ctx;
  for (let d = 1; d <= 3; d++) {
    runDepth(ctx, 900);
    assert.equal(run.outcome, 'stageResult', `깊이 ${d} 실패: ${describe(run)}`);
    secureStage(save, run);
    if (d < 3) nextDepth(run);
  }
  assert.ok(save.pendingRun !== null);
  assert.equal(save.pendingRun.depth, 3);
  const secured = run.bagSecured.length;
  const stashBefore = save.stash.length;
  const overflowBefore = save.overflow.length;
  const summary = settleRunEnd(save, run, 'return', rng);
  assert.equal(summary.how, 'return');
  assert.equal(summary.depth, 3);
  assert.equal(save.pendingRun, null);
  assert.equal(save.stash.length + save.overflow.length - stashBefore - overflowBefore, secured);
  const goldAfter = save.gold;
  assert.equal(settleRunEnd(save, run, 'return', rng), summary);
  assert.equal(save.gold, goldAfter);
  t.diagnostic(`귀환 깊이=${summary.depth} 모의 시간=${run.runTime.toFixed(0)}s 가져온 장비=${secured} 골드=${summary.gold}`);
});

// ---- 레벨 업 카드와 시뮬레이션 정지(스킬 설계 1.1, 1.5) ----
test('카드: pickPolicy가 null이면 카드가 열리고 runTime이 멈추며, 고르면 다음 단계부터 흐른다', () => {
  const { run } = setup('normal', 1, 5);
  run.pickPolicy = null;
  stepSim(run, SIM_DT);
  grantXp(run, XP_BASE);
  assert.equal(run.player.pendingPicks, 1);
  const t0 = run.runTime;
  stepSim(run, SIM_DT);
  assert.equal(run.choice.open, true);
  assert.equal(run.choice.n, 3);
  assert.equal(run.choice.level, 2);
  assert.equal(run.runTime, t0, '열린 단계도 시간이 흐르지 않는다');
  const x = run.player.x;
  run.input.moveX = 1;
  for (let i = 0; i < 120; i++) stepSim(run, SIM_DT);
  assert.equal(run.runTime, t0);
  assert.equal(run.player.x, x);
  assert.equal(applyPick(run, 1), true);
  assert.equal(run.choice.open, false);
  assert.equal(run.player.pendingPicks, 0);
  stepSim(run, SIM_DT);
  near(run.runTime, t0 + SIM_DT, 1e-9);
  assert.equal(run.choice.open, false, '남은 선택이 없으면 다시 열리지 않는다');
});

test('카드: 여러 레벨이 한꺼번에 오르면 차례로 연다', () => {
  const { run } = setup('normal', 1, 5);
  run.pickPolicy = null;
  const gained = grantXp(run, 60 + 120 + 180);   // 레벨 2, 3, 4
  assert.equal(gained, 3);
  stepSim(run, SIM_DT);
  assert.equal(run.choice.level, 2);
  applyPick(run, 0);
  stepSim(run, SIM_DT);
  assert.equal(run.choice.open, true);
  assert.equal(run.choice.level, 3);
  applyPick(run, 0);
  stepSim(run, SIM_DT);
  assert.equal(run.choice.level, 4);
  applyPick(run, 2);
  const t0 = run.runTime;
  stepSim(run, SIM_DT);
  assert.equal(run.choice.open, false);
  assert.ok(run.runTime > t0);
  assert.equal(run.player.pickCount, 3);
});

test('카드: 정책이 있으면 같은 단계에서 바로 적용하고 멈추지 않는다', () => {
  const { run } = setup('normal', 1, 5);
  assert.equal(run.pickPolicy, 'balanced');
  stepSim(run, SIM_DT);
  grantXp(run, 60 + 120 + 180);
  const t0 = run.runTime;
  stepSim(run, SIM_DT);
  assert.equal(run.choice.open, false);
  assert.equal(run.player.pendingPicks, 0);
  assert.equal(run.player.pickCount, 3);
  near(run.runTime, t0 + SIM_DT, 1e-9);
  const total = Object.values(run.player.cards).reduce((a, b) => a + b, 0);
  assert.equal(total, 3);
});

test('카드: 체력이 0이면 열지 않고 남은 선택은 유지한다', () => {
  const { run } = setup('normal', 1, 5);
  run.pickPolicy = null;
  stepSim(run, SIM_DT);
  grantXp(run, XP_BASE);
  run.player.hp = 0;
  stepSim(run, SIM_DT);
  assert.equal(run.choice.open, false);
  assert.equal(run.player.pendingPicks, 1);
});

test('카드: 열린 동안 입력이 쌓여도 시뮬레이션은 아무것도 하지 않는다(적과 탄도 멈춘다)', () => {
  const { run } = setup('normal', 1, 5);
  run.pickPolicy = null;
  for (let i = 0; i < 300; i++) stepSim(run, SIM_DT);
  grantXp(run, XP_BASE);
  stepSim(run, SIM_DT);
  assert.equal(run.choice.open, true);
  const snap = JSON.stringify([run.stageTime, run.threatTime, run.player.x, run.player.z, run.enemies.map((e) => [e.x, e.z, e.hp])]);
  for (let i = 0; i < 200; i++) stepSim(run, SIM_DT);
  assert.equal(JSON.stringify([run.stageTime, run.threatTime, run.player.x, run.player.z, run.enemies.map((e) => [e.x, e.z, e.hp])]), snap);
});

// 봇의 내리꽂기(스킬 설계 2.7). 시작 순간(diveDur가 0에서 올라가는 단계)을 센다.
function countDives(ctx, seconds, beforeTick) {
  const p = ctx.run.player;
  let n = 0;
  let was = false;
  for (let i = 0; i < seconds * STEPS_PER_SEC; i++) {
    if (beforeTick) beforeTick(ctx.run);
    tick(ctx);
    const now = p.diveDur > 0;
    if (now && !was) n++;
    was = now;
  }
  return n;
}

test('봇 내리꽂기: god 120초 동안 여러 번 쓰고 좌표가 정상이다', () => {
  const ctx = setup('normal', 1, 7, { god: true });
  const n = countDives(ctx, 120);
  assert.ok(n >= 5, `내리꽂기 ${n}회`);
  assertFinite(ctx.run, 'end');
});

test('봇 내리꽂기: 체력이 60% 미만이면 쓰지 않는다', () => {
  const ctx = setup('normal', 1, 7, { god: true });
  const n = countDives(ctx, 60, (run) => { run.player.hp = Math.min(run.player.hp, run.player.stats.maxHp * 0.55); });
  assert.equal(n, 0);
});

test('봇 내리꽂기: 대기시간 동안은 다시 쓰지 않는다', () => {
  const ctx = setup('normal', 1, 7, { god: true });
  const p = ctx.run.player;
  const starts = [];
  let was = false;
  for (let i = 0; i < 90 * STEPS_PER_SEC; i++) {
    tick(ctx);
    const now = p.diveDur > 0;
    if (now && !was) starts.push(ctx.run.runTime);
    was = now;
  }
  assert.ok(starts.length >= 2, `내리꽂기 ${starts.length}회`);
  for (let i = 1; i < starts.length; i++) assert.ok(starts[i] - starts[i - 1] >= p.cdMax.dive - 0.05, `간격 ${starts[i] - starts[i - 1]}`);
});

test('쌓임: 강화 아이템을 주우면 다음 단계에 효과 표시가 꺼지고, 주운 전설 장비는 처리기를 등록하지 않는다', () => {
  const { run } = setup('normal', 1, 7);
  assert.equal(run.effects.onKill.length, 0);
  addToBag(run, { id: 'l5', slot: 'head', weaponType: null, rarity: 4, ilvl: 1, affixes: [], uniqueId: 'L5', setId: null, enh: 0, locked: false });
  assert.equal(run.effectsDirty, false);
  stepSim(run, SIM_DT);
  assert.equal(run.effects.onKill.length, 0);
  addToBag(run, { relic: 'core', rarity: 0, slot: null, name: '과급 코어' });
  assert.equal(run.effectsDirty, true);
  stepSim(run, SIM_DT);
  assert.equal(run.effectsDirty, false);
});
