// 노을의 가르기와 스침이 공중 적을 향해 비스듬히 날아가는 돌진(WEAPON_CLASS_DESIGN 3.4)과 스침 조준을 직접 만든 높이 배치로 시험한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInputState } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { beginRun } from '../src/runlogic.js';
import { getMode } from '../src/modes.js';
import { SIM_DT, SLOPE_WALK_MAX } from '../src/constants.js';
import { heightAt } from '../src/terrain.js';
import { stepPlayer, SKILL_CAST } from '../src/player.js';
import { autopilotStep } from '../src/autopilot.js';
import { ENEMIES } from '../src/data.js';
import { KIT_SKILLS, CHARACTERS } from '../src/kits.js';
import '../src/kit_noeul.js';

const DT = SIM_DT;
const N = 128;
const CELL = 1.25;
const STRIDE = N + 1;
const CAP = KIT_SKILLS.double.cap;
const TAN60 = Math.tan(Math.PI / 3);

function synth(fn) {
  const heights = new Float32Array(STRIDE * STRIDE);
  for (let iz = 0; iz <= N; iz++) {
    for (let ix = 0; ix <= N; ix++) heights[iz * STRIDE + ix] = fn(-80 + ix * CELL, -80 + iz * CELL);
  }
  const steep = new Uint8Array(N * N);
  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const i = iz * STRIDE + ix;
      const g = Math.max(Math.abs(heights[i + 1] - heights[i]), Math.abs(heights[i + STRIDE + 1] - heights[i + STRIDE]),
        Math.abs(heights[i + STRIDE] - heights[i]), Math.abs(heights[i + STRIDE + 1] - heights[i + 1])) / CELL;
      steep[iz * N + ix] = g > SLOPE_WALK_MAX ? 1 : 0;
    }
  }
  return { res: N, cell: CELL, heights, steep, colliders: new Float32Array(3), colliderCount: 0 };
}
const flat = () => synth(() => 0);
const wall = (hi) => synth((x) => (x >= 0 ? hi : 0));

function newRun(L, x, z) {
  const run = beginRun(createDefaultSave(), getMode('normal'), 1, 11, createInputState(), 'noeul');
  const p = run.player;
  p.stats.maxHp = 240; p.stats.moveSpdPct = 0; p.stats.regenFlat = 0; p.stats.regenPct = 0;
  p.hp = 240;
  p.fireT = 1e9;
  for (const k of Object.keys(p.stackN)) p.stackN[k] = 0;
  run.layout = L;
  run.camera.yaw = 0;
  p.x = x; p.z = z; p.y = heightAt(L, x, z); p.yaw = 0;
  p.onGround = true; p.vy = 0;
  return run;
}

// 적 하나를 (x, z)의 지면 위 air m에 둔다(air 0이면 땅의 적)
function put(run, i, x, z, air, type = 'eye') {
  const e = run.enemies[i];
  const d = ENEMIES[type];
  e.alive = true; e.type = type; e.isBoss = false; e.isElite = false; e.variant = null;
  e.radius = d.radius; e.height = d.height;
  e.x = x; e.z = z; e.y = heightAt(run.layout, x, z) + air;
  e.hp = 1e6; e.maxHp = e.hp;
  e.shield = 0; e.shieldMax = 0; e.shieldRegenT = 0; e.stunT = 0; e.burnT = 0; e.despawnT = 0; e.markT = 0;
  e.dmg = 0; e.sealRef = null;
  run.aliveCount++;
  return e;
}

// 시전 뒤 착지할 때까지 돌며 최고 높이, 솟기가 끝난 자리, 마지막 자리를 잰다
function fly(run, frames = 240) {
  const p = run.player;
  const x0 = p.x, z0 = p.z, y0 = p.y;
  let top = p.y;
  let upEnd = null;
  for (let i = 0; i < frames; i++) {
    const rising = p.dashUpT > 0;
    stepPlayer(run, DT);
    if (p.y > top) top = p.y;
    if (rising && p.dashUpT <= 0 && upEnd === null) upEnd = { h: Math.hypot(p.x - x0, p.z - z0), rise: p.y - y0 };
  }
  return { top, upEnd };
}

function cleave(run, target) {
  run.player.target = target;
  SKILL_CAST.cleave(run, 0, 0, 0);
}

test('가르기: 앞쪽 공중 적을 향하면 그 높이 쪽으로 비스듬히 솟고, 끝나면 떨어져 땅에 선다', () => {
  const run = newRun(flat(), 0, 0);
  const e = put(run, 0, 0, -8, 4);
  cleave(run, e);
  assert.ok(run.player.dashUpT > 0, '솟는 돌진이 시작된다');
  const r = fly(run);
  assert.ok(r.top > 3.5 && r.top <= CAP + 1e-6, `최고 ${r.top}`);
  assert.ok(r.upEnd.rise <= r.upEnd.h * TAN60 + 0.05, `오른 각 ${r.upEnd.rise} / ${r.upEnd.h}`);
  assert.ok(run.player.onGround && run.player.y === 0, '떨어져 땅에 선다');
  assert.ok(e.hp < e.maxHp, '길 위의 공중 적을 벤다');
});

test('가르기: 공중 적이 없으면 지금처럼 수평이다. 땅의 적, 원뿔 밖 공중 적도 마찬가지다', () => {
  for (const [x, z, air] of [[null], [0, -8, 0], [8, 0, 4]]) {
    const run = newRun(flat(), 0, 0);
    let e = null;
    if (x !== null) e = put(run, 0, x, z, air, air > 0 ? 'eye' : 'crack');
    run.player.target = e;
    if (x === 8) run.player.target = null;   // 정면(-z)으로 가르고 공중 적은 옆(+x)에 있다
    SKILL_CAST.cleave(run, 0, 0, 0);
    const r = fly(run);
    assert.equal(r.top, 0, `${x},${z},${air}: 솟지 않는다`);
  }
});

test('가르기: 오르는 각은 60도까지다. 거의 머리 위의 높은 적이면 덜 솟는다', () => {
  const run = newRun(flat(), 0, 0);
  const e = put(run, 0, 0, -2, 8);   // 수평 2 m, 높이 8 m(약 76도)
  cleave(run, e);
  const r = fly(run);
  assert.ok(r.upEnd !== null);
  assert.ok(r.upEnd.rise <= r.upEnd.h * TAN60 + 0.05, `오른 각 ${r.upEnd.rise} / ${r.upEnd.h}`);
  assert.ok(r.top < 2 * TAN60 + 0.1, `최고 ${r.top}`);
});

test('높이 꼼수 없음: 3.5 m 턱 위의 땅의 적을 향하면 솟지 않고 턱에 막힌다', () => {
  const run = newRun(wall(3.5), -6, 0);
  const e = put(run, 0, 5, 0, 0, 'crack');
  cleave(run, e);
  assert.equal(run.player.dashUpT, 0);
  fly(run);
  assert.ok(run.player.x < 0.5 && run.player.y < 0.5, `자리 ${run.player.x}, ${run.player.y}`);
});

test('높이 꼼수 없음: 7 m 층 위의 공중 적을 향해도 상한(디딘 높이 + cap)에서 막혀 층에 오르지 못하고, 끼이지 않는다', () => {
  const run = newRun(wall(7), -6, 0);
  const e = put(run, 0, 6, 0, 8);   // 벽 끝 너머로 보이는 높이
  cleave(run, e);
  assert.ok(run.player.dashUpT > 0);
  const r = fly(run, 360);
  const p = run.player;
  assert.ok(r.top <= CAP + 1e-6, `최고 ${r.top}`);
  assert.ok(p.x < 0.5 && p.y < 0.5, `자리 ${p.x}, ${p.y}`);
  assert.ok(p.onGround && p.y === heightAt(run.layout, p.x, p.z), '땅에 제대로 선다');
  // 끼임 없음: 걸어서 벽 반대로 빠져나온다
  run.input.moveX = -1;
  for (let i = 0; i < 60; i++) stepPlayer(run, DT);
  assert.ok(p.x < -3, `빠져나옴 ${p.x}`);
});

test('공중 가르기 뒤에도 이단 점프를 되찾고, 높이는 처음 디딘 높이 + cap을 넘지 않는다', () => {
  const run = newRun(flat(), 0, 0);
  const p = run.player;
  const e = put(run, 0, 0, -8, 7);
  cleave(run, e);
  for (let i = 0; i < 12; i++) stepPlayer(run, DT);
  assert.equal(p.airJumps, CHARACTERS.noeul.airJumps);
  run.input.jump = true;
  let top = p.y;
  for (let i = 0; i < 200; i++) { stepPlayer(run, DT); if (p.y > top) top = p.y; }
  assert.ok(top <= CAP + 1e-6, `최고 ${top}`);
});

test('스침 조준: 드래그한 쪽, 탭이면 조이스틱 쪽, 조이스틱도 안 밀면 조준 대상 쪽으로 간다', () => {
  const dirOf = (setup) => {
    const run = newRun(flat(), 0, 0);
    setup(run);
    run.input.dash = true;
    stepPlayer(run, DT);
    run.input.moveX = 0; run.input.moveY = 0;
    for (let i = 0; i < 20; i++) stepPlayer(run, DT);
    const p = run.player;
    const l = Math.hypot(p.x, p.z);
    return [p.x / l, p.z / l, l];
  };
  const drag = dirOf((run) => { run.input.castModes[3] = 1; run.input.castUs[3] = 1; run.input.castVs[3] = 0; });
  assert.ok(drag[0] > 0.99, `드래그 오른쪽 ${drag}`);
  assert.ok(Math.abs(drag[2] - 9) < 0.3, `거리 ${drag[2]}`);
  const stick = dirOf((run) => { run.input.moveX = -1; run.player.target = put(run, 0, 6, 0, 0, 'crack'); });
  assert.ok(stick[0] < -0.99, `조이스틱 왼쪽 ${stick}`);
  const auto = dirOf((run) => { run.player.target = put(run, 0, 0, 6, 0, 'crack'); });
  assert.ok(auto[1] > 0.99, `조준 대상 쪽(+z) ${auto}`);
  const none = dirOf(() => {});
  assert.ok(none[1] < -0.99, `대상이 없으면 카메라 정면(-z) ${none}`);
  assert.equal(KIT_SKILLS.flit.aim, 'dir');
  assert.equal(KIT_SKILLS.flit.charges, 2);
});

test('스침: 드래그한 쪽 공중 적을 향하면 비스듬히 솟는다', () => {
  const run = newRun(flat(), 0, 0);
  put(run, 0, 6, 0, 4);
  run.input.castModes[3] = 1; run.input.castUs[3] = 1; run.input.castVs[3] = 0;
  run.input.dash = true;
  const r = fly(run);
  assert.ok(r.top > 3, `최고 ${r.top}`);
  assert.ok(r.upEnd.rise <= r.upEnd.h * TAN60 + 0.05);
});

test('봇: 스침 거리 안의 뜬눈에게는 그쪽으로 드래그해 스친다', () => {
  const run = newRun(flat(), 0, 0);
  put(run, 0, 5, 0, 8);
  run.player.cd.cleave = 99; run.player.cd.burst = 99; run.player.cd.whirl = 99;
  run.player.charges.cleave = 0;
  autopilotStep(run, run.input, DT);
  assert.equal(run.input.dash, true);
  assert.equal(run.input.castModes[3], 1);
  const yaw = run.camera.yaw;
  const u = run.input.castUs[3], v = run.input.castVs[3];
  const dx = Math.cos(yaw) * u - Math.sin(yaw) * v;
  const dz = -Math.sin(yaw) * u - Math.cos(yaw) * v;
  assert.ok(dx > 0.99 && Math.abs(dz) < 0.05, `봇 드래그 방향 ${dx}, ${dz}`);
});

test('높이 꼼수 없음: 점프, 이단 점프 정점에서 7 m 벽으로 스쳐도 가장자리에서 미끄러져 층에 오르지 못한다', () => {
  for (const x0 of [-2, -3, -4, -6]) {
    const run = newRun(wall(7), x0, 0);
    const p = run.player;
    stepPlayer(run, DT);
    run.input.jump = true; stepPlayer(run, DT);
    for (let i = 0; i < 200 && p.vy > 0; i++) stepPlayer(run, DT);
    run.input.jump = true; stepPlayer(run, DT);
    for (let i = 0; i < 200 && p.vy > 0; i++) stepPlayer(run, DT);
    run.input.moveX = 1;
    run.input.dash = true;
    for (let i = 0; i < 300; i++) stepPlayer(run, DT);
    assert.ok(p.y < 0.5, `${x0}: 발 높이 ${p.y}`);
  }
});
