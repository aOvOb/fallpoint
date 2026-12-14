// 봇의 새 규칙: 본 상자만 알기(설계 3.5), 활공(설계 4.4), 강화 아이템 우선 줍기.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createInputState, clearFx } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { SIM_DT } from '../src/constants.js';
import { newRun, stepSim } from '../src/sim.js';
import { startStage } from '../src/stage.js';
import { autopilotStep, AUTOPILOT_CONFIG, AUTOPILOT_STATE } from '../src/autopilot.js';
import { heightAt } from '../src/terrain.js';
import { BOOSTS } from '../src/data.js';
import { spawnDrop } from '../src/combat.js';

afterEach(() => { AUTOPILOT_CONFIG.know = 'seen'; });

function stageRun(seed = 7, idx = 1) {
  const input = createInputState();
  const run = newRun(createDefaultSave(), 'normal', 1, seed, input);
  startStage(run, idx);
  return { run, input };
}

function closed(run) {
  return run.interactables.filter((it) => it.active && !it.used);
}

function dist(a, p) { return Math.hypot(a.x - p.x, a.z - p.z); }

test('본 상자만 알기: 25 m 안에 들어온 상자만 알고, 한 번 알면 멀어져도 유지한다', () => {
  const { run, input } = stageRun();
  const p = run.player;
  autopilotStep(run, input, SIM_DT);
  for (const it of closed(run)) assert.equal(it.known, dist(it, p) <= 25, `${it.kind} ${dist(it, p).toFixed(0)} m`);
  const far = closed(run).find((it) => dist(it, p) > 40);
  assert.ok(far, '먼 상자가 있어야 시험이 된다');
  p.x = far.x + 10; p.z = far.z;
  autopilotStep(run, input, SIM_DT);
  assert.equal(far.known, true);
  p.x = -p.x; p.z = -p.z;
  autopilotStep(run, input, SIM_DT);
  assert.equal(far.known, true);
});

test('본 상자만 알기: 탐사 신호기 1은 80 m, 2는 지도 전체, 조망 표지는 상자 전부, all은 처음부터 전부', () => {
  const check = (setup, pred) => {
    const { run, input } = stageRun();
    setup(run);
    autopilotStep(run, input, SIM_DT);
    for (const it of closed(run)) assert.equal(it.known, pred(it, run.player), `${it.kind} ${dist(it, run.player).toFixed(0)} m`);
  };
  const chestKind = (it) => it.kind === 'small' || it.kind === 'large' || it.kind === 'typed';
  check((r) => { r.player.stackN.scanner = 1; }, (it, p) => dist(it, p) <= 25 || (chestKind(it) && dist(it, p) <= 80));
  check((r) => { r.player.stackN.scanner = 2; }, (it, p) => it.kind !== 'debris' || dist(it, p) <= 25);
  check((r) => { r.lookoutOn = true; }, (it, p) => dist(it, p) <= 25 || chestKind(it));
  AUTOPILOT_CONFIG.know = 'all';
  check(() => {}, () => true);
});

test('본 상자만 알기: 모르는 상자만 남았으면 탐색하러 걸어 25 m 안에 닿는 상자가 생긴다', () => {
  const { run, input } = stageRun(7, 1);
  run.debug.god = true;
  const total = closed(run).length;
  let knownMax = 0;
  for (let i = 0; i < 60 * 60 && !run.pendingSettle; i++) {
    autopilotStep(run, input, SIM_DT);
    stepSim(run, SIM_DT);
    clearFx(run);
    const k = closed(run).filter((it) => it.known).length;
    if (k > knownMax) knownMax = k;
  }
  assert.ok(total > 0);
  assert.ok(knownMax >= 3, `1분 안에 안 상자 ${knownMax}개`);
});

function airRun(rise) {
  const { run, input } = stageRun();
  const p = run.player;
  const gy = heightAt(run.layout, p.x, p.z);
  p.onGround = false;
  p.y = gy + rise;
  p.fallTop = p.y;
  p.vy = 0;
  return { run, input, p };
}

test('활공: 공중에서 낙차가 7 m 이상이면 점프(활공) 입력을 낸다', () => {
  const a = airRun(9);
  autopilotStep(a.run, a.input, SIM_DT);
  assert.equal(a.input.jump, true);
  const b = airRun(5);
  autopilotStep(b.run, b.input, SIM_DT);
  assert.equal(b.input.jump, false);
});

test('활공: 대기시간 중, 이미 편 뒤, 부양구 비행과 내리꽂기 중에는 안 낸다', () => {
  const a = airRun(9);
  a.p.cd.glide = 3;
  autopilotStep(a.run, a.input, SIM_DT);
  assert.equal(a.input.jump, false, '대기시간');
  const b = airRun(9);
  b.p.glideT = 1;
  autopilotStep(b.run, b.input, SIM_DT);
  assert.equal(b.input.jump, false, '활공 중에는 다시 누르면 접히므로 안 누른다');
  const c = airRun(9);
  c.p.flightDur = 1;
  autopilotStep(c.run, c.input, SIM_DT);
  assert.equal(c.input.jump, false, '비행');
  const d = airRun(9);
  d.p.diveDur = 1;
  autopilotStep(d.run, d.input, SIM_DT);
  assert.equal(d.input.jump, false, '내리꽂기');
});

test('활공: 체력이 낮고 점멸이 대기 중인데 근접 적 3마리가 붙으면 땅에서 점프하고 공중에서 편다', () => {
  const { run, input } = stageRun();
  const p = run.player;
  p.hp = p.stats.maxHp * 0.2;
  p.cd.dash = 3;
  for (let i = 0; i < 3; i++) {
    const e = run.enemies[i];
    e.alive = true; e.despawnT = 0; e.type = 'crack';
    e.x = p.x + 1 + i * 0.3; e.z = p.z + 1; e.y = p.y;
  }
  autopilotStep(run, input, SIM_DT);
  assert.equal(input.jump, true, '땅에서 점프');
  p.onGround = false; p.y += 1; p.fallTop = p.y;
  p.vy = 2;
  autopilotStep(run, input, SIM_DT);
  assert.equal(input.jump, true, '공중에서 활공');
});

test('강화 아이템 우선: 장비 드롭이 더 가까워도 14 m 안의 강화 아이템으로 먼저 간다', () => {
  const { run, input } = stageRun();
  const p = run.player;
  const gear = { relic: null, rarity: 2, slot: 'head', name: '투구', ilvl: 1, weaponType: null };
  spawnDrop(run, gear, p.x + 4, p.z);
  spawnDrop(run, BOOSTS.core.item, p.x, p.z + 10);
  autopilotStep(run, input, SIM_DT);
  near2(AUTOPILOT_STATE.goalX, p.x);
  near2(AUTOPILOT_STATE.goalZ, p.z + 10);
});

test('강화 아이템 우선: 14 m 밖의 강화 아이템은 쫓지 않고 가까운 장비 드롭으로 간다', () => {
  const { run, input } = stageRun();
  const p = run.player;
  const gear = { relic: null, rarity: 2, slot: 'head', name: '투구', ilvl: 1, weaponType: null };
  spawnDrop(run, gear, p.x + 4, p.z);
  spawnDrop(run, BOOSTS.core.item, p.x, p.z + 20);
  autopilotStep(run, input, SIM_DT);
  near2(AUTOPILOT_STATE.goalX, p.x + 4);
});

function near2(a, b) { assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`); }
