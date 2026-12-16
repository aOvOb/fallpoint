// 협동 규칙(멀티플레이 설계 3장, 4.4, 5장 2단계): 배율 표, 표적 전환, 되살리기 시간, 비컨 충전 식, 개인 상자, 보상 계수, 결정성.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRunState, createInputState, usePlayer } from '../src/state.js';
import {
  HP_MULT, BOSS_HP_MULT, DMG_MULT, COUNT_MULT, REWARD_R, retarget, initTarget, stepDowns, beaconRate, allDown,
  countActive, syncChests, REVIVE_BASE, REVIVE_STEP, REVIVE_MAX, AWAY_COUNT_T, COOP_HALF_FOV_H,
} from '../src/coop.js';
import { coopRun, makeLoadout } from './coop_run.js';
import { newCoopRun, stepSim } from '../src/sim.js';
import { SIM_DT } from '../src/constants.js';
import { setDetMath } from '../src/mathx.js';

function run4(n) {
  const run = createRunState({ tier: 1, seed: 1, input: createInputState(), mode: null, playerCount: n });
  for (const p of run.players) { p.hp = 100; p.stats.maxHp = 100; }
  return run;
}

test('coop: 배율 표(1인은 모두 1, 보상 계수는 적 수 배율의 역수)', () => {
  assert.deepEqual(HP_MULT.slice(1), [1, 1.5, 1.8, 2.0]);
  assert.deepEqual(BOSS_HP_MULT.slice(1), [1, 1.9, 2.8, 3.6]);
  assert.deepEqual(DMG_MULT.slice(1), [1, 1.1, 1.2, 1.3]);
  assert.deepEqual(COUNT_MULT.slice(1), [1, 1.25, 1.5, 1.75]);
  for (let n = 1; n <= 4; n++) assert.equal(REWARD_R[n], 1 / COUNT_MULT[n]);
  assert.equal(3 / COUNT_MULT[1], 3);   // 1인 생성 주기는 SPAWN_TICK 그대로
  assert.ok(Math.abs(COOP_HALF_FOV_H - Math.atan(Math.tan(Math.PI / 6) * 20 / 9)) < 1e-4);
});

test('coop: 표적은 가장 가까운 서 있는 자리, 20% 넘게 가까울 때만 바꾼다', () => {
  const run = run4(2);
  const [a, b] = run.players;
  a.x = 0; a.z = 0; b.x = 10; b.z = 0;
  const e = run.enemies[0];
  e.index = 0; e.x = 4; e.z = 0;
  initTarget(run, e);
  assert.equal(e.tgt, 0);
  run.tick = 0;
  e.x = 5.5;   // b까지 4.5, a까지 5.5: 0.8 x 5.5 = 4.4보다 멀다 -> 그대로
  retarget(run, e);
  assert.equal(e.tgt, 0);
  e.x = 6;     // b까지 4, a까지 6: 4 < 4.8 -> 바꾼다
  run.tick = 1;   // 0.5초 간격이 아니면 보지 않는다
  retarget(run, e);
  assert.equal(e.tgt, 0);
  run.tick = 30;
  retarget(run, e);
  assert.equal(e.tgt, 1);
  b.hp = 0;    // 표적이 쓰러지면 간격과 관계없이 바로 바꾼다
  run.tick = 31;
  retarget(run, e);
  assert.equal(e.tgt, 0);
});

test('coop: 되살리기 4초, 쓰러질 때마다 2초씩 늘고 최대 10초, 벗어나면 같은 속도로 준다', () => {
  const run = run4(2);
  const [a, b] = run.players;
  a.x = 0; a.z = 0; b.x = 2; b.z = 0;
  a.hp = 0;
  const steps = (sec) => { for (let i = 0; i < Math.round(sec * 60); i++) stepDowns(run, SIM_DT); };
  steps(1);
  assert.equal(a.down, true);
  assert.equal(a.reviveNeed, REVIVE_BASE);
  b.x = 10;    // 벗어나면 준다
  steps(0.5);
  b.x = 2;
  steps(3.4);
  assert.equal(a.down, true);
  steps(0.7);
  assert.equal(a.down, false);
  assert.equal(a.hp, 40);
  assert.ok(a.invulnT >= 2);
  for (let k = 2; k <= 5; k++) {
    a.hp = 0; a.invulnT = 0;
    stepDowns(run, SIM_DT);
    assert.equal(a.reviveNeed, Math.min(REVIVE_MAX, REVIVE_BASE + REVIVE_STEP * (k - 1)));
    steps(REVIVE_MAX + 1);
  }
  assert.equal(a.downN, 5);
});

test('coop: 모두 쓰러지면 원정 실패, 자리 비움은 세지 않는다', () => {
  const run = run4(3);
  const [a, b, c] = run.players;
  a.hp = 0; b.hp = 0;
  assert.equal(allDown(run), false);
  c.away = true;
  assert.equal(allDown(run), true);
  assert.equal(countActive(run), 3);
  c.awayT = AWAY_COUNT_T + 1;
  assert.equal(countActive(run), 2);
});

test('coop: 비컨 충전 = 0.5 + 0.5 x 반경 안 인원 / 서 있는 인원, 아무도 없으면 0', () => {
  const run = run4(4);
  const bc = { x: 0, z: 0, radius: 10 };
  for (const p of run.players) { p.x = 50; p.z = 0; }
  assert.equal(beaconRate(run, bc), 0);
  run.players[0].x = 0;
  assert.equal(beaconRate(run, bc), 0.5 + 0.5 / 4);
  run.players[1].x = 0;
  run.players[2].hp = 0;   // 쓰러진 사람은 두 수에서 모두 뺀다
  assert.equal(beaconRate(run, bc), 0.5 + 0.5 * 2 / 3);
  const solo = run4(1);
  solo.players[0].x = 0;
  assert.equal(beaconRate(solo, bc), 1);
});

test('coop: 상자는 사람마다 한 번씩 연다(연 자리 비트)', () => {
  const run = run4(2);
  const it = run.interactables[0];
  it.active = true; it.kind = 'small'; it.usedMask = 0b10;
  syncChests(run, 0);
  assert.equal(it.used, false);
  syncChests(run, 1);
  assert.equal(it.used, true);
});

test('coop: 2인 봇 원정 깊이 1, 같은 입력 두 번이면 해시가 같고 자리마다 섬광과 가방이 섞이지 않는다', () => {
  const a = coopRun(5, ['haram', 'yeoul'], { maxDepth: 1 });
  const b = coopRun(5, ['haram', 'yeoul'], { maxDepth: 1 });
  assert.deepEqual(a.depths, b.depths);
  assert.equal(a.depths[0].outcome, 'stageResult');
  assert.notDeepEqual(a.seats[0], a.seats[1]);
  setDetMath(false);
});

test('coop: 카드가 열려도 시뮬레이션은 멈추지 않고, 고르는 자리만 무적으로 서 있는다(설계 3.4)', () => {
  const L = [makeLoadout('haram', false).loadout, makeLoadout('noeul', true).loadout];
  const run = newCoopRun('normal', 1, 9, createInputState(), L);
  usePlayer(run, 0);
  run.players[0].pendingPicks = 1;
  run.players[1].pendingPicks = 1;
  stepSim(run, SIM_DT);
  assert.equal(run.players[0].choice.open, true);   // 사람은 열린 채
  assert.equal(run.players[1].choice.open, false);  // 봇은 바로 골랐다
  const t = run.runTime;
  const tick = run.tick;
  const x0 = run.players[0].x;
  const z0 = run.players[0].z;
  run.players[0].input.moveY = 1;                    // 밀어도 고르는 동안은 움직이지 않는다
  for (let i = 0; i < 30; i++) stepSim(run, SIM_DT);
  assert.ok(run.runTime > t + 0.4, '시간은 계속 흐른다');
  assert.equal(run.tick, tick + 30);
  assert.equal(run.players[0].x, x0);
  assert.equal(run.players[0].z, z0);
  assert.ok(run.players[0].invulnT > 0, '고르는 동안 무적');
  assert.equal(run.players[0].choice.open, true);
  run.players[0].cmd = 2;
  stepSim(run, SIM_DT);
  assert.equal(run.players[0].choice.open, false);
  assert.equal(run.players[0].pickCount, 1);
  assert.ok(run.players[0].invulnT > 0.45, '고른 직후 잠깐 무적');
  setDetMath(false);
});

test('coop: 혼자 연 방(자리 1개)도 턴 명령으로 고른 카드가 적용되고 시뮬레이션이 다시 돈다', () => {
  const L = [makeLoadout('haram', false).loadout];
  const run = newCoopRun('normal', 1, 9, createInputState(), L);
  usePlayer(run, 0);
  run.players[0].pendingPicks = 1;
  stepSim(run, SIM_DT);
  assert.equal(run.players[0].choice.open, true);
  const t = run.runTime;
  for (let i = 0; i < 10; i++) stepSim(run, SIM_DT);
  assert.equal(run.runTime, t, '혼자일 때는 고르는 동안 멈춘다');
  run.players[0].cmd = 2;
  stepSim(run, SIM_DT);
  assert.equal(run.players[0].choice.open, false);
  assert.equal(run.players[0].pickCount, 1);
  assert.equal(run.players[0].cmd, 0);
  stepSim(run, SIM_DT);
  assert.ok(run.runTime > t, '고른 뒤 시간이 다시 흐른다');
  setDetMath(false);
});

test('coop: 제한 시간은 자리마다 따로 센다. 지나면 균형 정책으로 고르고, 한 번에 여러 레벨이면 다음 카드를 바로 연다', () => {
  const L = [makeLoadout('haram', false).loadout, makeLoadout('noeul', false).loadout];
  const run = newCoopRun('normal', 1, 9, createInputState(), L);
  usePlayer(run, 0);
  run.players[0].pendingPicks = 2;
  stepSim(run, SIM_DT);
  assert.equal(run.players[0].choice.open, true);
  for (let i = 0; i < 300; i++) stepSim(run, SIM_DT);
  run.players[1].pendingPicks = 1;                   // 둘째 자리는 300단계 늦게 열린다
  for (let i = 0; i < 400; i++) stepSim(run, SIM_DT);
  assert.equal(run.players[0].pickCount, 0, '첫째 자리는 아직 900단계가 안 됐다');
  assert.equal(run.players[1].choice.open, true);
  for (let i = 0; i < 205; i++) stepSim(run, SIM_DT);
  // 첫째 자리: 900단계에 한 장, 이어서 열린 두 번째 카드는 이미 지난 제한 시간이라 다음 단계에 골랐다
  assert.equal(run.players[0].pickCount, 2);
  assert.equal(run.players[0].choice.open, false);
  assert.equal(run.players[1].pickCount, 0, '둘째 자리는 300단계 늦게 열려서 아직 안 지났다');
  assert.equal(run.players[1].choice.open, true);
  for (let i = 0; i < 300; i++) stepSim(run, SIM_DT);
  assert.equal(run.players[1].pickCount, 1, '둘째 자리도 자기 900단계에 골랐다');
  assert.equal(run.players[1].choice.open, false);
  setDetMath(false);
});
