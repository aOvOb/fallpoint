// 가파른 면 이동 규칙(지형 설계 2.3)과 틈 건너기(2.2)를 직접 만든 높이 배치로 시험한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInputState } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { beginRun } from '../src/runlogic.js';
import { getMode } from '../src/modes.js';
import { SIM_DT, SLOPE_WALK_MAX, COYOTE_TIME, FX, PAD_CAMERA_DIST, CAMERA_DIST, LAND_DIP_TIME } from '../src/constants.js';
import { heightAt, steepAt, makePad, padFlightAt } from '../src/terrain.js';
import { damagePlayer } from '../src/combat.js';
import { stepPlayer } from '../src/player.js';

const DT = SIM_DT;
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);
const N = 128;
const CELL = 1.25;
const STRIDE = N + 1;

// h(x, z)로 만든 배치. 가파른 칸은 터레인 생성기와 같은 규칙(칸 가장자리 경사 최대 > SLOPE_WALK_MAX)으로 정한다.
function synth(fn) {
  const heights = new Float32Array(STRIDE * STRIDE);
  for (let iz = 0; iz <= N; iz++) {
    for (let ix = 0; ix <= N; ix++) heights[iz * STRIDE + ix] = fn(-80 + ix * CELL, -80 + iz * CELL);
  }
  const steep = new Uint8Array(N * N);
  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const i = iz * STRIDE + ix;
      const h00 = heights[i];
      const h10 = heights[i + 1];
      const h01 = heights[i + STRIDE];
      const h11 = heights[i + STRIDE + 1];
      const g = Math.max(Math.abs(h10 - h00), Math.abs(h11 - h01), Math.abs(h01 - h00), Math.abs(h11 - h10)) / CELL;
      steep[iz * N + ix] = g > SLOPE_WALK_MAX ? 1 : 0;
    }
  }
  return { res: N, cell: CELL, heights, steep, colliders: new Float32Array(3), colliderCount: 0 };
}

function newRun(layout, x, z) {
  const run = beginRun(createDefaultSave(), getMode('normal'), 1, 11, createInputState());
  const st = run.player.stats;
  st.maxHp = 200; st.moveSpdPct = 0; st.regenFlat = 0; st.regenPct = 0;
  const p = run.player;
  p.hp = 200;
  run.layout = layout;
  run.camera.yaw = 0;
  p.x = x; p.z = z; p.y = heightAt(layout, x, z);
  p.onGround = true; p.vy = 0;
  return run;
}

// yaw 0에서 moveX = +1이 +x 방향이다
function push(run, dx) {
  run.input.moveX = dx;
  run.input.moveY = 0;
}

// 높이 hi의 판이 x >= 0에서 시작하는 벽(절벽 또는 단)
const wall = (hi) => synth((x) => (x >= 0 ? hi : 0));

test('3.5 m 절벽: 걷기로 못 오른다', () => {
  const run = newRun(wall(3.5), -8, 0);
  push(run, 1);
  for (let i = 0; i < 300; i++) stepPlayer(run, DT);
  assert.ok(run.player.x < 0, `x=${run.player.x}`);
  assert.ok(run.player.y < 0.5, `y=${run.player.y}`);
});

test('3.5 m 절벽: 점프를 반복해도 못 오른다', () => {
  const run = newRun(wall(3.5), -8, 0);
  push(run, 1);
  for (let i = 0; i < 600; i++) {
    if (run.player.onGround) run.input.jump = true;
    stepPlayer(run, DT);
    assert.ok(run.player.y < 2.6, `y=${run.player.y} (프레임 ${i})`);
  }
  assert.ok(run.player.x < 0);
});

test('3.5 m 절벽: 비스듬히 걷거나 뛰어도 못 오른다', () => {
  for (const jump of [false, true]) {
    const run = newRun(wall(3.5), -8, 0);
    run.input.moveX = 0.8;
    run.input.moveY = -0.6;
    for (let i = 0; i < 600; i++) {
      if (jump && run.player.onGround) run.input.jump = true;
      stepPlayer(run, DT);
    }
    assert.ok(run.player.y < 2.6, `jump=${jump} y=${run.player.y}`);
    assert.ok(run.player.x < 0, `jump=${jump} x=${run.player.x}`);
  }
});

test('1.75 m 단: 걷기로 못 오르고 점프로 오른다', () => {
  const walk = newRun(wall(1.75), -8, 0);
  push(walk, 1);
  for (let i = 0; i < 300; i++) stepPlayer(walk, DT);
  assert.ok(walk.player.x < 0, `걷기 x=${walk.player.x}`);

  const hop = newRun(wall(1.75), -8, 0);
  push(hop, 1);
  let jumped = false;
  for (let i = 0; i < 300; i++) {
    if (!jumped && hop.player.x >= -3.2) { hop.input.jump = true; jumped = true; }
    stepPlayer(hop, DT);
  }
  assert.ok(hop.player.x > 1, `점프 x=${hop.player.x}`);
  assert.ok(Math.abs(hop.player.y - 1.75) < 0.05 && hop.player.onGround, `y=${hop.player.y}`);
});

test('절벽 끝에서 걸어 나가면 떨어지고, 낙하 중에는 지면에서 떨어져 있다가 아래 지면에 선다', () => {
  const run = newRun(wall(3.5), 6, 0);
  push(run, -1);
  let airborne = false;
  let peakAbove = 0;
  for (let i = 0; i < 240; i++) {
    stepPlayer(run, DT);
    if (!run.player.onGround && run.player.y > 0.5) airborne = true;
    if (run.player.y > peakAbove) peakAbove = run.player.y;
  }
  assert.ok(airborne, '떨어지는 동안 onGround가 거짓');
  assert.ok(peakAbove <= 3.5 + 1e-6);
  assert.ok(run.player.onGround && Math.abs(run.player.y) < 1e-6, `y=${run.player.y}`);
  assert.ok(run.player.x < 0);
});

test('가장자리에서 걸어 나간 뒤 COYOTE_TIME 안에는 점프가 된다', () => {
  const run = newRun(wall(3.5), 3, 0);
  push(run, -1);
  let left = false;
  for (let i = 0; i < 120 && !left; i++) {
    stepPlayer(run, DT);
    if (!run.player.onGround) left = true;
  }
  assert.ok(left, '가장자리에서 나갔다');
  assert.ok(run.player.coyoteT > 0 && run.player.coyoteT <= COYOTE_TIME + 1e-9, `coyoteT=${run.player.coyoteT}`);
  run.input.jump = true;
  stepPlayer(run, DT);
  assert.ok(run.player.vy > 5, `vy=${run.player.vy}`);
});

test('가파른 면 위에서는 점프가 안 되고 내리막으로 미끄러진다', () => {
  const L = wall(3.5);
  const x0 = -0.6;                        // 가파른 칸(-1.25 ~ 0) 안
  assert.ok(steepAt(L, x0, 0));
  const run = newRun(L, x0, 0);
  run.player.y = heightAt(L, x0, 0);
  let sliding = false;
  for (let i = 0; i < 30 && steepAt(L, run.player.x, run.player.z); i++) {
    run.input.jump = true;
    stepPlayer(run, DT);
    if (run.player.sliding) sliding = true;
    assert.ok(run.player.vy <= 1e-9, `점프가 시작됐다 vy=${run.player.vy}`);
  }
  run.input.jump = false;
  for (let i = 0; i < 30; i++) stepPlayer(run, DT);
  assert.ok(sliding, '미끄러짐 상태가 켜졌다');
  assert.ok(run.player.x < -1.25, `x=${run.player.x}`);
  assert.ok(Math.abs(run.player.y) < 1e-6 && run.player.onGround, `y=${run.player.y}`);
});

// 폭 gapW의 틈: x < 0과 x >= gapW는 높이 3.5, 사이는 0
const gap = (gapW) => synth((x) => (x <= 0 || x >= gapW ? 3.5 : 0));

function cross(gapW, { dash, speedPct }) {
  const run = newRun(gap(gapW), -8, 0);
  run.player.stats.moveSpdPct = speedPct;
  push(run, 1);
  let jumped = false;
  let t = 0;
  let dashed = false;
  for (let i = 0; i < 240; i++) {
    const p = run.player;
    if (!jumped && p.x >= -0.3) { run.input.jump = true; jumped = true; }
    if (jumped) t += DT;
    if (dash && jumped && !dashed && t >= 0.1) { run.input.dash = true; dashed = true; }
    stepPlayer(run, DT);
  }
  return run.player;
}

test('틈: 폭 5 m는 점프로, 폭 10 m는 점프 중 점멸로 건넌다', () => {
  const a = cross(5, { dash: false, speedPct: 0 });
  assert.ok(a.x > 5 && Math.abs(a.y - 3.5) < 0.05, `5 m: x=${a.x} y=${a.y}`);
  const b = cross(10, { dash: true, speedPct: 0 });
  assert.ok(b.x > 10 && Math.abs(b.y - 3.5) < 0.05, `10 m: x=${b.x} y=${b.y}`);
  // 점멸 없이는 10 m를 못 건넌다
  const c = cross(10, { dash: false, speedPct: 0 });
  assert.ok(c.x < 10 || c.y < 3, `점멸 없이 10 m: x=${c.x} y=${c.y}`);
});

test('틈: 폭 17.5 m는 이동 속도 +40%에 점멸을 써도 못 건넌다', () => {
  const p = cross(17.5, { dash: true, speedPct: 40 });
  assert.ok(p.x < 17.5 || p.y < 3, `x=${p.x} y=${p.y}`);
});

// ---------- 부양구 비행(수직 설계 2장) ----------

// 높이 hi의 판이 x >= 0에서 시작하는 배치에 부양구 하나를 얹는다. 부양구는 (-6, 0), 착지점은 (4.5, 0).
function padWorld(hi) {
  const L = wall(hi);
  L.pads = [makePad(-6, 0, 0, 4.5, 0, hi)];
  return L;
}

test('부양구: 비행 시간은 0.9 + 0.04 x 높이이고 정점은 도착 높이 + 2.5 m', () => {
  for (const [hi, time] of [[7, 1.18], [14, 1.46], [28, 2.02]]) {
    const pad = padWorld(hi).pads[0];
    near(pad.time, time, 1e-9);
    let top = -Infinity;
    const o = { x: 0, y: 0, z: 0 };
    for (let t = 0; t <= pad.time; t += 0.001) top = Math.max(top, padFlightAt(pad, t, o).y);
    assert.ok(Math.abs(top - (hi + 2.5)) < 0.02, `${hi} m 정점 ${top}`);
    padFlightAt(pad, pad.time, o);
    near(o.y, hi, 1e-6);
    near(o.x, 4.5, 1e-9);
  }
});

test('부양구: 위에서 점프하면 비행하고 시간이 지나면 착지점에 선다', () => {
  const L = padWorld(7);
  const run = newRun(L, -6, 0);
  const p = run.player;
  stepPlayer(run, DT);
  assert.equal(p.padIdx, 0, '부양구 위');
  run.input.jump = true;
  stepPlayer(run, DT);
  assert.ok(p.flightDur > 0 && !p.onGround, '비행 시작');
  let top = 0;
  const n = Math.round(1.18 / DT);
  for (let i = 0; i < n + 3; i++) {
    stepPlayer(run, DT);
    if (p.y > top) top = p.y;
  }
  assert.equal(p.flightDur, 0, '비행 끝');
  assert.ok(p.onGround);
  near(p.x, 4.5, 1e-6);
  near(p.y, 7, 1e-6);
  assert.ok(top > 9.3 && top < 9.7, `정점 ${top}`);
});

test('부양구: 부양구 밖에서는 점프가 보통 점프이고 반경 2 m 밖이면 padIdx가 -1이다', () => {
  const L = padWorld(7);
  const run = newRun(L, -3, 0);
  stepPlayer(run, DT);
  assert.equal(run.player.padIdx, -1);
  run.input.jump = true;
  stepPlayer(run, DT);
  assert.equal(run.player.flightDur, 0);
  assert.ok(run.player.vy > 5, '보통 점프');
});

test('부양구: 비행 중 이동, 점프, 점멸 입력은 무시하고 카메라 거리가 12 m로 향한다', () => {
  const L = padWorld(7);
  const a = newRun(L, -6, 0);
  const b = newRun(L, -6, 0);
  for (const run of [a, b]) { stepPlayer(run, DT); run.input.jump = true; stepPlayer(run, DT); }
  for (let i = 0; i < 40; i++) {
    b.input.moveX = -1; b.input.moveY = 1; b.input.jump = true; b.input.dash = true;
    stepPlayer(a, DT);
    stepPlayer(b, DT);
    near(a.player.x, b.player.x, 1e-9);
    near(a.player.y, b.player.y, 1e-9);
    near(a.player.z, b.player.z, 1e-9);
  }
  assert.equal(b.player.dashT, 0, '점멸이 시작되지 않았다');
  assert.equal(b.camera.wantDist, PAD_CAMERA_DIST);
  for (let i = 0; i < 80; i++) stepPlayer(b, DT);
  assert.equal(b.camera.wantDist, CAMERA_DIST, '착지하면 기본 거리로');
});

test('부양구: 비행 중에는 무적이 없다', () => {
  const L = padWorld(7);
  const run = newRun(L, -6, 0);
  stepPlayer(run, DT);
  run.input.jump = true;
  stepPlayer(run, DT);
  assert.equal(run.player.invulnT, 0);
  const hp = run.player.hp;
  damagePlayer(run, 10, null, null);
  assert.ok(run.player.hp < hp, '비행 중에도 피해를 받는다');
});

test('낙하 피해 없음: 28 m 높이에서 걸어 나가 떨어져도 체력이 그대로이고 먼지와 카메라 눌림이 생긴다', () => {
  const L = synth((x) => (x >= 0 ? 28 : 0));
  const run = newRun(L, 6, 0);
  run.player.y = 28;
  push(run, -1);
  let dust = 0;
  for (let i = 0; i < 360; i++) {
    stepPlayer(run, DT);
    for (let k = 0; k < run.fx.count; k++) if (run.fx.list[k].type === FX.LAND) dust++;
    run.fx.count = 0;
  }
  assert.ok(run.player.onGround && Math.abs(run.player.y) < 1e-6, `y=${run.player.y}`);
  assert.equal(run.player.hp, 200);
  assert.equal(dust, 1, '착지 먼지 1회');
  near(run.camera.dipT, LAND_DIP_TIME, 1e-9);
});

test('낙하 먼지: 7 m 낙하는 먼지도 눌림도 없다', () => {
  const L = wall(7);
  const run = newRun(L, 6, 0);
  run.player.y = 7;
  push(run, -1);
  for (let i = 0; i < 240; i++) stepPlayer(run, DT);
  assert.ok(run.player.onGround && Math.abs(run.player.y) < 1e-6);
  assert.equal(run.camera.dipT, 0);
});

test('할당: 비행과 부양구 판정 프레임이 실행 중 힙을 늘리지 않는다', () => {
  const L = padWorld(7);
  const run = newRun(L, -6, 0);
  const cycle = () => {
    const p = run.player;
    p.x = -6; p.z = 0; p.y = 0; p.onGround = true; p.flightDur = 0;
    stepPlayer(run, DT);
    run.input.jump = true;
    for (let i = 0; i < 90; i++) { stepPlayer(run, DT); run.fx.count = 0; }
  };
  for (let i = 0; i < 50; i++) cycle();
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 400; i++) cycle();
  const grown = process.memoryUsage().heapUsed - before;
  assert.ok(grown < 4 * 1024 * 1024, `힙 증가 ${grown} 바이트`);
});
