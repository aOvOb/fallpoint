// 가파른 면 이동 규칙(지형 설계 2.3)과 틈 건너기(2.2)를 직접 만든 높이 배치로 시험한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInputState } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { beginRun } from '../src/runlogic.js';
import { getMode } from '../src/modes.js';
import { startStage } from '../src/stage.js';
import { BASE_MOVE_SPEED, SIM_DT, SLOPE_WALK_MAX, COYOTE_TIME, FX, PAD_CAMERA_DIST, CAMERA_DIST, LAND_DIP_TIME } from '../src/constants.js';
import { heightAt, steepAt, makePad, padFlightAt } from '../src/terrain.js';
import { damagePlayer } from '../src/combat.js';
import { stepPlayer, aimPreview } from '../src/player.js';
import { CHARACTERS } from '../src/kits.js';
import '../src/kit_garam.js';
import '../src/kit_narae.js';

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
  for (const k of Object.keys(p.stackN)) p.stackN[k] = 0;   // 시작 무기의 보조 무장은 끈다. 이 파일은 이동과 내리꽂기만 잰다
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

test('부양구: 비행 중 이동, 점멸 입력은 무시하고 카메라 거리가 12 m로 향한다', () => {
  const L = padWorld(7);
  const a = newRun(L, -6, 0);
  const b = newRun(L, -6, 0);
  for (const run of [a, b]) { stepPlayer(run, DT); run.input.jump = true; stepPlayer(run, DT); }
  for (let i = 0; i < 40; i++) {
    b.input.moveX = -1; b.input.moveY = 1; b.input.dash = true;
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

// ---- 내리꽂기(스킬 설계 2장) ----
const DIVE_COEF = [[0, 3.0, 4.0, 0.45], [7, 4.75, 4.49, 0.555], [14, 6.5, 4.98, 0.66], [28, 10, 5.96, 0.87], [40, 10, 5.96, 0.87]];

// z >= 4가 높이 hi의 판이다. 판 가장자리 z = 5에 서서 앞(yaw 0은 -z)으로 내리꽂으면 z = -3의 바닥에 닿는다.
function diveWorld(hi) {
  return synth((x, z) => (z >= 4 ? hi : 0));
}

function putEnemy(run, i, x, z, hp = 1e6) {
  const e = run.enemies[i];
  e.alive = true; e.type = 'crack'; e.isBoss = false; e.isElite = false; e.variant = null;
  e.radius = 0; e.height = 1.2;
  e.x = x; e.y = 0; e.z = z;
  e.hp = hp; e.maxHp = hp;
  e.shield = 0; e.shieldMax = 0; e.shieldRegenT = 0; e.stunT = 0; e.burnT = 0; e.despawnT = 0; e.sealRef = null;
  e.dmg = 10;
  run.aliveCount++;
  return e;
}

function diveRun(L, x, z, y) {
  const run = newRun(L, x, z);
  const st = run.player.stats;
  st.atk = 10; st.critChance = 0; st.skillDmgPct = 0; st.aoePct = 0; st.dr = 0; st.cdrPct = 0; st.uniques.L10 = false;
  run.player.cdMax.dive = 9;
  run.player.fireT = 1e6;   // 자동 사격이 피해 계산에 섞이지 않게 한다
  if (y !== undefined) run.player.y = y;
  return run;
}

function runDive(run, maxSteps = 200) {
  run.input.skillC = true;
  stepPlayer(run, DT);
  for (let i = 0; i < maxSteps && run.player.diveDur > 0; i++) stepPlayer(run, DT);
}

test('내리꽂기: 낙차 0, 7, 14, 28, 40 m의 계수, 반경, 이동 시간(28 m에서 자른다)', () => {
  for (const [hi, coef, radius, dur] of DIVE_COEF) {
    const L = diveWorld(hi);
    const run = diveRun(L, 0, 5, hi);
    const c = putEnemy(run, 0, 0, -3);
    const inside = putEnemy(run, 1, radius - 0.03, -3);
    const outside = putEnemy(run, 2, radius + 0.03, -3);
    const p = run.player;
    run.input.skillC = true;
    stepPlayer(run, DT);
    near(p.diveDur, dur, 1e-9);
    near(p.cd.dive, 9, 1e-9);
    let n = 0;
    while (p.diveDur > 0 && n++ < 200) stepPlayer(run, DT);
    assert.ok(p.onGround, `${hi} m 착지`);
    near(p.x, 0, 1e-6); near(p.z, -3, 1e-6); near(p.y, 0, 1e-6);
    near((1e6 - c.hp) / 10, coef, 1e-6);
    assert.ok(c.stunT > 0.59, '기절 0.6초');
    assert.ok(inside.hp < 1e6, `${hi} m 반경 안`);
    assert.equal(outside.hp, 1e6, `${hi} m 반경 밖`);
  }
});

test('내리꽂기: 이동 시간 동안 이동, 점프, 점멸 입력은 무시한다', () => {
  const L = diveWorld(7);
  const a = diveRun(L, 0, 5, 7);
  const b = diveRun(L, 0, 5, 7);
  for (const r of [a, b]) { r.input.skillC = true; stepPlayer(r, DT); }   // 시작 프레임: 이동이 먼저 돌고 끝에서 스킬이 나간다
  for (let i = 0; i < 20; i++) {
    b.input.moveX = 1; b.input.moveY = -1; b.input.jump = true; b.input.dash = true;
    stepPlayer(a, DT);
    stepPlayer(b, DT);
    near(a.player.x, b.player.x, 1e-9);
    near(a.player.y, b.player.y, 1e-9);
    near(a.player.z, b.player.z, 1e-9);
  }
  assert.equal(b.player.dashT, 0);
  assert.equal(b.camera.wantDist, PAD_CAMERA_DIST);
});

test('내리꽂기: 이동 중과 착지 뒤 0.2초는 무적, 그 뒤에는 피해를 받는다', () => {
  const L = diveWorld(7);
  const run = diveRun(L, 0, 5, 7);
  const p = run.player;
  run.input.skillC = true;
  stepPlayer(run, DT);
  assert.ok(p.invulnT > 0.7, `무적 ${p.invulnT}`);
  assert.equal(damagePlayer(run, 10, null, null), 0);
  let n = 0;
  while (p.diveDur > 0 && n++ < 200) stepPlayer(run, DT);
  near(p.invulnT, 0.2, 0.02);
  assert.equal(damagePlayer(run, 10, null, null), 0, '착지 직후');
  for (let i = 0; i < 9; i++) stepPlayer(run, DT);
  assert.equal(damagePlayer(run, 10, null, null), 0, '착지 0.15초 뒤');
  for (let i = 0; i < 9; i++) stepPlayer(run, DT);
  assert.ok(damagePlayer(run, 10, null, null) > 0, '착지 0.3초 뒤');
});

test('내리꽂기: 대기시간 중에는 다시 나가지 않는다', () => {
  const L = diveWorld(0);
  const run = diveRun(L, 0, 0, 0);
  runDive(run);
  const cd = run.player.cd.dive;
  assert.ok(cd > 8 && cd < 9);
  run.input.skillC = true;
  stepPlayer(run, DT);
  assert.equal(run.player.diveDur, 0);
  assert.equal(run.input.skillC, false);
});

test('내리꽂기: 대상이 없으면 정면 8 m, 대상이 멀면 16 m에서 멈춘다', () => {
  const L = diveWorld(0);
  const a = diveRun(L, 0, 0, 0);
  runDive(a);
  near(a.player.x, 0, 1e-6); near(a.player.z, -8, 1e-6);
  const b = diveRun(L, 0, 0, 0);
  putEnemy(b, 0, 0, -22);
  runDive(b);
  near(b.player.z, -16, 1e-6);
  const c = diveRun(L, 0, 0, 0);
  c.camera.yaw = -Math.PI / 2;   // 정면이 +x
  runDive(c);
  near(c.player.x, 8, 1e-6); near(c.player.z, 0, 1e-6);
});

test('내리꽂기: 출발 높이 + 1.75 m보다 높은 곳과 가파른 칸에는 착지하지 않는다', () => {
  const L = synth((x) => (x >= 4 ? 7 : 0));
  const run = diveRun(L, 0, 0, 0);
  run.camera.yaw = -Math.PI / 2;   // +x 방향의 7 m 단을 향한다
  runDive(run);
  const p = run.player;
  assert.ok(p.x < 4 && p.x > 0, `x=${p.x}`);
  assert.ok(p.y <= 1.75 + 1e-9);
  assert.equal(steepAt(L, p.x, p.z), false);
  assert.ok(p.onGround);
});

test('내리꽂기: 갈 곳이 없으면 제자리에서 솟았다 내려찍는다', () => {
  const L = synth((x) => (x >= 0.5 ? 7 : 0));
  const run = diveRun(L, -0.5, 0, 0);
  run.camera.yaw = -Math.PI / 2;
  const e = putEnemy(run, 0, -0.5, 0);
  runDive(run);
  near(run.player.x, -0.5, 1e-6);
  assert.ok(e.hp < 1e6, '제자리 충격파');
});

test('내리꽂기: 부양구 비행을 끊고 정점 높이만큼 세진다', () => {
  const L = padWorld(7);
  const run = diveRun(L, -6, 0);
  run.camera.yaw = Math.PI / 2;   // 정면이 -x: 비행하던 높은 쪽에서 낮은 바닥으로 뛰어든다
  const p = run.player;
  stepPlayer(run, DT);
  run.input.jump = true;
  stepPlayer(run, DT);
  assert.ok(p.flightDur > 0);
  for (let i = 0; i < 5; i++) stepPlayer(run, DT);
  let n = 0;
  while (p.vy > 0 && n++ < 200) stepPlayer(run, DT);
  const top = p.y;
  assert.ok(top > 9.3 && top < 9.7, `정점 ${top}`);
  run.input.skillC = true;
  stepPlayer(run, DT);
  assert.equal(p.flightDur, 0, '비행이 끊겼다');
  assert.ok(p.diveDur > 0);
  assert.ok(p.diveH > 9.3 && p.diveH <= top + 1e-6, `낙차 ${p.diveH}`);
  n = 0;
  while (p.diveDur > 0 && n++ < 200) stepPlayer(run, DT);
  assert.ok(p.onGround);
  near(p.y, 0, 1e-6);
});

test('내리꽂기: 높이 차가 4 m 넘는 적은 충격파에 맞지 않는다(발밑 지면 기준)', () => {
  const L = synth((x, z) => (x >= 3 ? 7 : 0));
  const run = diveRun(L, 0, 0, 0);
  const lowEnemy = putEnemy(run, 0, 0, -2);
  const highEnemy = putEnemy(run, 1, 3.5, -2);   // 위층, 수평으로는 반경 4 m 안
  runDive(run);
  assert.ok(lowEnemy.hp < 1e6);
  assert.equal(highEnemy.hp, 1e6);
});

test('할당: 내리꽂기 반복이 실행 중 힙을 늘리지 않는다', () => {
  const L = diveWorld(7);
  const run = diveRun(L, 0, 5, 7);
  const p = run.player;
  const e = putEnemy(run, 0, 0, -3);
  const cycle = () => {
    p.x = 0; p.z = 5; p.y = 7; p.onGround = true; p.cd.dive = 0; p.diveDur = 0; p.hp = 200;
    e.hp = 1e6; e.alive = true;
    run.input.skillC = true;
    for (let i = 0; i < 60; i++) { stepPlayer(run, DT); run.fx.count = 0; }
  };
  for (let i = 0; i < 50; i++) cycle();
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 400; i++) cycle();
  const grown = process.memoryUsage().heapUsed - before;
  assert.ok(grown < 4 * 1024 * 1024, `힙 증가 ${grown} 바이트`);
});

test('끌어서 내리꽂기: 높은 단 쪽으로 끌어도 출발 높이 + 1.75 m보다 높은 곳에는 착지하지 않는다', () => {
  const L = synth((x) => (x >= 4 ? 7 : 0));
  const run = diveRun(L, 0, 0, 0);
  run.camera.yaw = 0;
  run.input.castModes[2] = 1; run.input.castUs[2] = 1; run.input.castVs[2] = 0;   // +x 쪽 끝까지 끈다
  runDive(run);
  const p = run.player;
  assert.ok(p.x < 4 && p.x > 0, `x=${p.x}`);
  assert.ok(p.y <= 1.75 + 1e-9);
  assert.ok(p.onGround);
});

test('끌어서 내리꽂기: 미리 보기의 착지점이 실제 착지점과 같다', () => {
  const L = synth((x) => (x >= 4 ? 7 : 0));
  const run = diveRun(L, 0, 0, 0);
  run.camera.yaw = 0;
  run.input.aimSlot = 2; run.input.aimMode = 1; run.input.aimU = 1; run.input.aimV = 0;
  const o = {};
  assert.equal(aimPreview(run, o), true);
  assert.equal(o.differs, true);   // 드래그한 곳(x=16)은 7 m 단 위라 착지점이 다르다
  run.input.aimSlot = -1;
  run.input.castModes[2] = 1; run.input.castUs[2] = 1; run.input.castVs[2] = 0;
  runDive(run);
  near(run.player.x, o.lx, 1e-6);
  near(run.player.z, o.lz, 1e-6);
});

// ---- 활공(스킬 설계 4장) ----
const GLIDE = { cd: 6, dur: 2.5, speedMult: 1.7, fallSpeed: 2.5, liftMin: 4 };

// 높이 h에서 떨어지는 중인 몸. 평지(높이 0) 위 공중이다.
function airRun(h = 30, x = 0, z = 0) {
  const run = newRun(synth(() => 0), x, z);
  const p = run.player;
  p.y = h; p.fallTop = h; p.onGround = false; p.vy = 0; p.coyoteT = 0;
  return run;
}

function press(run) {
  run.input.jump = true;
  stepPlayer(run, DT);
}

test('활공: 지상 점프는 그대로이고, 공중에서 한 번 더 누르면 편다(대기 6초, 지속 2.5초)', () => {
  const run = newRun(synth(() => 0), 0, 0);
  const p = run.player;
  stepPlayer(run, DT);
  press(run);
  assert.equal(p.glideT, 0, '지상 점프는 활공이 아니다');
  assert.equal(p.onGround, false);
  for (let i = 0; i < 6; i++) stepPlayer(run, DT);
  const ev = [];
  run.effects.onSkillUse.push((r, e) => ev.push(e.skill));
  press(run);
  assert.ok(p.glideT > GLIDE.dur - 0.1 && p.glideT <= GLIDE.dur, `glideT ${p.glideT}`);
  near(p.cd.glide, GLIDE.cd, 0.02);
  assert.equal(ev.length, 0, 'onSkillUse를 내지 않는다');
  let n = 0;
  for (let i = 0; i < run.fx.count; i++) if (run.fx.list[i].type === FX.GLIDE) n++;
  assert.equal(n, 1);
});

test('활공: 대기시간 중에는 다시 펴지 못한다. 활공 중 점프는 접는다', () => {
  const run = airRun();
  const p = run.player;
  press(run);
  assert.ok(p.glideT > 0);
  press(run);
  assert.equal(p.glideT, 0, '접는다');
  press(run);
  assert.equal(p.glideT, 0, '대기시간 중이라 다시 못 편다');
  p.cd.glide = 0;
  press(run);
  assert.ok(p.glideT > 0);
});

test('활공: 하강 속도 2.5 m/s 고정, 수평은 이동 속도 1.7배(11.9 m/s), 조이스틱을 놓으면 카메라 정면(-z)', () => {
  const run = airRun(40);
  const p = run.player;
  run.input.moveX = 1; run.input.moveY = 0;
  press(run);
  for (let i = 0; i < 30; i++) stepPlayer(run, DT);
  near(p.vy, -GLIDE.fallSpeed, 1e-9);
  near(p.vx, 7 * GLIDE.speedMult, 1e-9);
  near(p.vz, 0, 1e-9);
  run.input.moveX = 0;
  stepPlayer(run, DT);
  near(p.vx, 0, 1e-9);
  near(p.vz, -7 * GLIDE.speedMult, 1e-9);
  run.input.moveX = 0.3; run.input.moveY = 0;   // 약하게 밀어도 방향만 따르고 속도는 가득이다
  stepPlayer(run, DT);
  near(p.vx, 7 * GLIDE.speedMult, 1e-9);
});

test('활공: 이동 속도 증가와 서리 감속이 적용된다', () => {
  const run = airRun(40);
  const p = run.player;
  p.stats.moveSpdPct = 20;
  p.slowT = 5; p.slowPct = 0.3;
  run.input.moveX = 0; run.input.moveY = 1;
  press(run);
  stepPlayer(run, DT);
  near(p.vz, -7 * 1.2 * 0.7 * GLIDE.speedMult, 1e-9);
});

test('활공: 펴는 순간 수직 속도가 최소 4 m/s, 정점에서 펴면 약 0.32 m 더 뜬다', () => {
  const run = airRun(30);
  const p = run.player;
  p.vy = 0;
  const y0 = p.y;
  press(run);
  let top = p.y;
  for (let i = 0; i < 40; i++) { stepPlayer(run, DT); if (p.y > top) top = p.y; }
  assert.ok(top - y0 > 0.28 && top - y0 < 0.36, `lift ${top - y0}`);
  const r2 = airRun(30);
  r2.player.vy = 9;   // 이미 4보다 빠르게 오르는 중이면 그 값을 쓴다
  press(r2);
  assert.ok(r2.player.vy > 8);
});

test('활공: 2.5초가 지나면 끝나고 그 뒤는 보통 낙하다. 이동 거리는 약 30 m', () => {
  const run = airRun(100);
  const p = run.player;
  run.input.moveX = 0; run.input.moveY = 1;
  press(run);
  const z0 = p.z;
  let steps = 0;
  while (p.glideT > 0 && steps < 1000) { stepPlayer(run, DT); steps++; }
  near(steps * DT, GLIDE.dur, 0.1);
  near(z0 - p.z, 7 * GLIDE.speedMult * GLIDE.dur, 0.6);
  for (let i = 0; i < 20; i++) stepPlayer(run, DT);
  assert.ok(p.vy < -GLIDE.fallSpeed - 1, `끝난 뒤는 다시 가속 낙하 vy=${p.vy}`);
});

test('활공: 착지하면 끝난다', () => {
  const run = airRun(3);
  const p = run.player;
  press(run);
  for (let i = 0; i < 200 && !p.onGround; i++) stepPlayer(run, DT);
  assert.ok(p.onGround);
  assert.equal(p.glideT, 0);
});

test('활공: 점멸과 내리꽂기를 쓰면 끝난다', () => {
  const a = airRun(30);
  press(a);
  a.input.dash = true;
  stepPlayer(a, DT);
  assert.equal(a.player.glideT, 0);
  assert.ok(a.player.dashT > 0 || a.player.cd.dash > 0);
  const b = airRun(30);
  b.player.cdMax.dive = 9;
  press(b);
  b.input.skillC = true;
  stepPlayer(b, DT);
  assert.equal(b.player.glideT, 0);
  assert.ok(b.player.diveDur > 0);
});

test('활공: 내리꽂기 이동 중에는 점프를 눌러도 펴지지 않는다', () => {
  const run = airRun(30);
  run.player.cdMax.dive = 9;
  run.input.skillC = true;
  stepPlayer(run, DT);
  assert.ok(run.player.diveDur > 0);
  press(run);
  assert.equal(run.player.glideT, 0);
});

test('활공: fallTop이 계속 기록되어 활공으로 내려온 뒤 내리꽂기가 높이만큼 센다', () => {
  const run = airRun(30);
  const p = run.player;
  press(run);
  for (let i = 0; i < 30; i++) stepPlayer(run, DT);
  assert.ok(p.fallTop >= 30, `fallTop ${p.fallTop}`);
});

test('활공: 활공 중 카메라 거리가 12 m, 끝나면 기본으로 돌아온다', () => {
  const run = airRun(10);
  const p = run.player;
  press(run);
  stepPlayer(run, DT);
  assert.equal(run.camera.wantDist, PAD_CAMERA_DIST);
  for (let i = 0; i < 400 && !p.onGround; i++) stepPlayer(run, DT);
  stepPlayer(run, DT);
  assert.equal(run.camera.wantDist, CAMERA_DIST);
});

test('활공: 부양구 비행 중 점프를 누르면 비행을 끊고 활공한다', () => {
  const L = padWorld(7);
  const run = newRun(L, -6, 0);
  const p = run.player;
  stepPlayer(run, DT);
  press(run);
  assert.ok(p.flightDur > 0);
  for (let i = 0; i < 5; i++) stepPlayer(run, DT);
  const y = p.y;
  press(run);
  assert.equal(p.flightDur, 0);
  assert.equal(p.flightPad, -1);
  assert.ok(p.glideT > 0);
  assert.ok(Math.abs(p.y - y) < 1);
});

test('활공: 비행을 끊고 활공해도 부양구 정점보다 높이 오르지 못하고 높은 단에 못 올라선다', () => {
  for (const cut of [3, 10, 20, 30]) {
    const L = wall(10.5);
    L.pads = [makePad(-6, 0, 0, 4.5, 0, 7)];
    const run = newRun(L, -6, 0);
    const p = run.player;
    stepPlayer(run, DT);
    press(run);
    for (let i = 0; i < cut; i++) stepPlayer(run, DT);
    push(run, 1);
    press(run);
    assert.ok(p.glideT > 0, `cut ${cut}`);
    let top = p.y;
    for (let i = 0; i < 600 && (!p.onGround || p.glideT > 0 || i < 5); i++) {
      stepPlayer(run, DT);
      if (p.y > top) top = p.y;
    }
    assert.ok(top <= 7 + 2.5 + 0.05, `cut ${cut} 최고 ${top}`);
    assert.ok(!(p.onGround && p.y > 10), `cut ${cut} 10.5 m 단에 올라섬 y=${p.y}`);
  }
});

test('활공: 비행을 끊은 활공은 3.5 m 턱에도 오르지 못한다', () => {
  const L = wall(3.5);
  L.pads = [makePad(-6, 0, 0, -2, 0, 0.5)];
  const run = newRun(L, -6, 0);
  const p = run.player;
  stepPlayer(run, DT);
  press(run);
  for (let i = 0; i < 4; i++) stepPlayer(run, DT);
  push(run, 1);
  press(run);
  for (let i = 0; i < 400; i++) stepPlayer(run, DT);
  assert.ok(p.x < 0 || p.y < 3.4, `x=${p.x} y=${p.y}`);
});

test('활공: 스테이지가 바뀌면 활공 상태가 지워진다', () => {
  const run = airRun(30);
  const p = run.player;
  press(run);
  assert.ok(p.glideT > 0);
  startStage(run, 2);
  assert.equal(p.glideT, 0);
});

test('활공: 지상에서는 glideT가 남아 있어도 1.7배 이동하지 않는다', () => {
  const run = newRun(synth(() => 0), 0, 0);
  const p = run.player;
  p.glideT = 2;
  push(run, 1);
  stepPlayer(run, DT);
  assert.equal(p.onGround, true);
  near(Math.abs(p.vx), BASE_MOVE_SPEED, 1e-6);
  assert.equal(run.camera.wantDist, CAMERA_DIST);
});

test('활공: 대기시간 중에는 비행 중 점프가 무시된다', () => {
  const L = padWorld(7);
  const run = newRun(L, -6, 0);
  const p = run.player;
  p.cd.glide = 3;
  stepPlayer(run, DT);
  press(run);
  press(run);
  assert.ok(p.flightDur > 0);
  assert.equal(p.glideT, 0);
});

test('활공: 대기시간은 cdrPct를 따른다', () => {
  const run = airRun(30);
  run.player.stats.cdrPct = 20;
  run.player.cdMax.glide = 6 * 0.8;
  press(run);
  near(run.player.cd.glide, 4.8, 0.02);
});

// ---- 강화 아이템: 낙하 증폭기와 추진 연료통(무기 스킬 설계 1.2, 9장 13단계) ----
test('낙하 증폭기: 낙차에 7 m x n을 더하고 상한 28 m는 그대로다', () => {
  for (const [n, h] of [[0, 0], [2, 14], [3, 21], [4, 28], [10, 28]]) {
    const run = diveRun(diveWorld(0), 0, 5, 0);
    run.player.stackN.amp = n;
    run.input.skillC = true;
    stepPlayer(run, DT);
    assert.ok(run.player.diveDur > 0);
    near(run.player.diveH, h, 1e-9);
  }
  // 미리 보기도 같은 낙차를 쓴다
  const a = diveRun(diveWorld(0), 0, 5, 0);
  const b = diveRun(diveWorld(0), 0, 5, 0);
  b.player.stackN.amp = 3;
  const oa = {}, ob = {};
  for (const r of [a, b]) { r.input.aimSlot = 2; r.input.aimMode = 1; r.input.aimU = 0; r.input.aimV = 1; }
  assert.equal(aimPreview(a, oa), true);
  assert.equal(aimPreview(b, ob), true);
  assert.ok(ob.radius > oa.radius);
});

test('추진 연료통: 활공 지속 +0.3초 x n, 최대 +1.5초', () => {
  for (const [n, extra] of [[0, 0], [1, 0.3], [3, 0.9], [5, 1.5], [12, 1.5]]) {
    const run = airRun();
    run.player.stackN.fuel = n;
    press(run);
    near(run.player.glideT, GLIDE.dur + extra, 0.05);
  }
});

test('낙하 증폭기: 이동 시간과 무적은 실제 낙차를 따르고 계수와 반경만 늘어난다', () => {
  const mk = (n) => {
    const run = diveRun(diveWorld(0), 0, 5, 0);
    run.player.stackN.amp = n;
    run.input.skillC = true;
    stepPlayer(run, DT);
    return run.player;
  };
  const a = mk(0);
  const b = mk(3);
  assert.ok(b.diveH > a.diveH);
  near(b.diveDur, a.diveDur, 1e-9);
  near(b.invulnT, a.invulnT, 1e-9);
  near(b.diveFall, a.diveFall, 1e-9);
});

// ---- 기믹 구역(테마 설계 3.6) ----
import { STAGES } from '../src/data.js';
import { fieldAt, FIELD } from '../src/terrain.js';

// 원점에 반경 6 m 구역이 하나 있는 평지 배치와, 그 구역 종류에 맞는 스테이지 정의로 만든 런
function fieldRun(kindName, x, z) {
  const L = synth(() => 0);
  L.fields = new Float32Array([0, 0, 6, FIELD[kindName]]);
  const run = newRun(L, x, z);
  run.stageDef = STAGES.find((s) => s.gimmick && s.gimmick.kind === kindName);
  run.fieldSeen = false;
  return run;
}

test('fieldAt: 구역 안은 종류, 밖은 0', () => {
  const L = synth(() => 0);
  L.fields = new Float32Array([10, 0, 5, 1, -20, 0, 3, 2]);
  assert.equal(fieldAt(L, 12, 1), 1);
  assert.equal(fieldAt(L, -21, 1), 2);
  assert.equal(fieldAt(L, 0, 0), 0);
  assert.equal(fieldAt({}, 0, 0), 0);
});

test('순풍 물길: 구역 안 지상 이동 속도가 15% 빠르고 밖은 같다', () => {
  const inside = fieldRun('tailwind', -3, 0);
  const outside = fieldRun('tailwind', -40, 0);
  push(inside, 1); push(outside, 1);
  stepPlayer(inside, DT); stepPlayer(outside, DT);
  near(inside.player.vx, outside.player.vx * 1.15, 1e-6);
  near(outside.player.vx, BASE_MOVE_SPEED, 1e-6);
});

test('울림 수정판: 위에서 뛰면 점프 높이가 2배이고 밖은 그대로다', () => {
  const peak = (run) => {
    run.input.jump = true;
    let top = 0;
    for (let i = 0; i < 120; i++) { stepPlayer(run, DT); if (run.player.y > top) top = run.player.y; }
    return top;
  };
  const inside = peak(fieldRun('bounce', 0, 0));
  const outside = peak(fieldRun('bounce', -40, 0));
  assert.ok(Math.abs(inside / outside - 2) < 0.08, `${inside} / ${outside}`);
});

test('중력 고장: 구역 안에서 뛰면 중력 0.7배로 점프 높이가 1/0.7배다', () => {
  const peak = (run) => {
    run.input.jump = true;
    let top = 0;
    for (let i = 0; i < 120; i++) { stepPlayer(run, DT); if (run.player.y > top) top = run.player.y; }
    return top;
  };
  const inside = peak(fieldRun('lowgrav', 0, 0));
  const outside = peak(fieldRun('lowgrav', -40, 0));
  assert.ok(Math.abs(inside / outside - 1 / 0.7) < 0.08, `${inside} / ${outside}`);
});

test('구역 알림은 스테이지당 한 번만 뜬다', () => {
  const run = fieldRun('tailwind', -3, 0);
  let toasts = 0;
  for (let i = 0; i < 30; i++) {
    stepPlayer(run, DT);
    for (let k = 0; k < run.fx.count; k++) if (run.fx.list[k].type === FX.TOAST) toasts++;
    run.fx.count = 0;
  }
  assert.equal(toasts, 1);
});

test('할당: 구역 판정 프레임이 실행 중 힙을 늘리지 않는다', () => {
  const run = fieldRun('tailwind', -3, 0);
  push(run, 1);
  const cycle = () => { for (let i = 0; i < 60; i++) { stepPlayer(run, DT); run.fx.count = 0; run.player.x = -3; } };
  for (let i = 0; i < 50; i++) cycle();
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 400; i++) cycle();
  const grown = process.memoryUsage().heapUsed - before;
  assert.ok(grown < 4 * 1024 * 1024, `힙 증가 ${grown} 바이트`);
});

test('상승 기류: 구역 안에서 활공하면 초당 6 m로 뜨고 지면 + 10 m에서 멈춘다, 밖은 천천히 내려온다', () => {
  const glideRun = (x) => {
    const run = fieldRun('updraft', x, 0);
    const p = run.player;
    p.y = 3; p.onGround = false; p.vy = -1; p.glideT = 30;
    return run;
  };
  const inside = glideRun(0);
  const outside = glideRun(-40);
  let top = 0;
  for (let i = 0; i < 20; i++) { stepPlayer(inside, DT); stepPlayer(outside, DT); inside.player.x = 0; inside.player.z = 0; }
  near(inside.player.y, 3 + 6 * 20 * DT, 0.05);
  assert.ok(outside.player.y < 3, `밖 y=${outside.player.y}`);
  for (let i = 0; i < 400; i++) { stepPlayer(inside, DT); inside.player.x = 0; inside.player.z = 0; inside.player.glideT = 30; top = Math.max(top, inside.player.y); }
  assert.ok(top <= 10 + 0.5 && top >= 10 - 0.5, `상한 ${top}`);
});

test('쇳물 못: 안에 서 있으면 초당 최대 체력의 3% 화상이고, 벗어나면 1초 뒤 꺼진다', () => {
  const run = fieldRun('lava', 0, 0);
  const p = run.player;
  p.stats.maxHp = 200; p.hp = 200;
  for (let i = 0; i < Math.round(2 / DT); i++) stepPlayer(run, DT);
  const lost = 200 - p.hp;
  assert.ok(lost >= 10 && lost <= 16, `2초 피해 ${lost}`);
  p.x = -40; p.z = 0;
  for (let i = 0; i < Math.round(1.6 / DT); i++) stepPlayer(run, DT);
  const hpOff = p.hp;
  for (let i = 0; i < Math.round(2 / DT); i++) stepPlayer(run, DT);
  assert.equal(p.hp, hpOff);
  assert.equal(p.burnT, 0);
});

test('상승 기류: 위치를 고정하지 않고 활공으로 지나가면 7 m 절벽 윗면에 오른다', () => {
  const L = synth((x) => (x >= 4 ? 7 : 0));
  L.fields = new Float32Array([0, 0, 4, FIELD.updraft]);
  const run = newRun(L, -4, 0);
  run.stageDef = STAGES.find((s) => s.gimmick && s.gimmick.kind === 'updraft');
  run.fieldSeen = false;
  const p = run.player;
  p.y = 1; p.onGround = false; p.vy = 0; p.glideT = 30;
  run.input.moveX = 1;
  for (let i = 0; i < Math.round(6 / DT); i++) stepPlayer(run, DT);
  assert.ok(p.onGround, `착지 못함 y=${p.y} x=${p.x}`);
  near(p.y, 7, 0.2);
  assert.ok(p.x > 4, `x=${p.x}`);
});

test('쇳물 못: 공중(점프, 활공, 낙하)에서 위를 지나가면 타지 않고 알림도 없다', () => {
  const run = fieldRun('lava', 0, 0);
  const p = run.player;
  p.stats.maxHp = 200; p.hp = 200;
  p.y = 3; p.onGround = false; p.vy = 0;
  let toasted = false;
  for (let i = 0; i < 20; i++) {
    stepPlayer(run, DT);
    p.y = 3; p.vy = 0; p.onGround = false;
    if (run.fieldSeen) toasted = true;
  }
  assert.equal(p.hp, 200);
  assert.equal(p.lavaT, 0);
  assert.equal(toasted, false);
});

test('쇳물 못: 화상이 작열 정예 화상과 따로 세어져 큰 값이 섞이지 않는다', () => {
  const run = fieldRun('lava', 0, 0);
  const p = run.player;
  p.stats.maxHp = 200; p.hp = 200;
  p.burnT = 3; p.burnDps = 40; p.burnTickT = 0.5;
  stepPlayer(run, DT);
  assert.equal(p.burnDps, 40);
  assert.ok(p.lavaT > 0 && p.lavaT <= 1);
});

// 점프로 벽 밑 가파른 칸에 내려앉아 미끄러지는 중에 쓰는 이동기는 높이를 더하지 않는다(가람 반동 도약, 나래 솟구침).
// 3.5 m 벽(칸 1.25 m) 위로 올라서면 안 된다.
function slideCastRun(charId, L, x, y) {
  const run = beginRun(createDefaultSave(), getMode('normal'), 1, 11, createInputState(), charId);
  const p = run.player;
  run.layout = L;
  run.camera.yaw = 0;
  p.stats.maxHp = 200; p.hp = 200;
  p.fireT = 1e9;
  p.x = x; p.z = 0; p.y = y;
  p.onGround = true; p.vy = 0;
  return run;
}

for (const [charId, name] of [['garam', '가람 반동 도약'], ['narae', '나래 솟구침']]) {
  test(`3.5 m 절벽: 미끄러지는 중 ${name}은 높이를 더하지 않는다`, () => {
    const L = wall(3.5);
    for (const x0 of [-1.1, -0.9, -0.7, -0.5]) {   // 점프로 닿을 수 있는 높이(약 2.1 m)까지
      const run = slideCastRun(charId, L, x0, heightAt(L, x0, 0));
      const p = run.player;
      stepPlayer(run, DT);
      assert.ok(p.sliding, `x0=${x0} 미끄러지는 중이어야 한다`);
      const y0 = p.y;
      run.input.moveX = 1; run.input.moveY = 0;
      run.input.dash = true;
      stepPlayer(run, DT);
      assert.ok(p.cd[CHARACTERS[charId].dash] > 0, `${charId} 이동기가 나가야 한다`);
      assert.ok(p.vy <= 1e-9, `${charId} x0=${x0} 높이를 더했다 vy=${p.vy}`);
      for (let i = 0; i < 240; i++) {
        run.input.moveX = 1;
        stepPlayer(run, DT);
        assert.ok(p.y <= y0 + 1e-6 || p.x < 0, `${charId} x0=${x0} 위로 올랐다 y=${p.y}`);
      }
      assert.ok(!(p.onGround && p.y > 3), `${charId} x0=${x0} 판 위에 올라섬 x=${p.x} y=${p.y}`);
    }
  });

  test(`3.5 m 절벽: 점프 뒤 미끄러지는 중 ${name}으로 판 위에 올라서지 못한다`, () => {
    const L = wall(3.5);
    let slid = 0;
    for (let start = -6; start <= -1.5; start += 0.25) {
      for (let jumpAt = 0; jumpAt < 40; jumpAt += 3) {
        const run = slideCastRun(charId, L, start, 0);
        const p = run.player;
        let cast = false;
        for (let i = 0; i < 400; i++) {
          run.input.moveX = 1; run.input.moveY = 0;
          if (i >= jumpAt && p.onGround && !p.sliding && !cast) run.input.jump = true;
          if (p.sliding && p.y > 0.2 && !cast) { run.input.dash = true; cast = true; slid++; }
          stepPlayer(run, DT);
        }
        assert.ok(!(p.onGround && p.y > 3), `${charId} start=${start} jumpAt=${jumpAt} 판 위에 올라섬 x=${p.x} y=${p.y}`);
      }
    }
    assert.ok(slid > 0, '미끄러지는 중 시전한 경우가 있어야 한다');
  });
}
