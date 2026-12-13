import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyLook, cameraPose } from '../src/camera.js';

function flatLayout(h = 0) {
  return { res: 64, cell: 2.5, heights: new Float32Array(65 * 65).fill(h) };
}
function newPose() {
  return { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0, tx: 0, ty: 0, tz: 0 };
}
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);

test('pitch 0, yaw 0: 플레이어 뒤 10 m, 위 3 m, 시선 목표는 발 위 2.6 m', () => {
  const p = cameraPose({ yaw: 0, pitch: 0 }, flatLayout(), 10, 0, 20, newPose());
  near(p.x, 10);
  near(p.z, 30);
  near(p.y, 3);
  near(Math.hypot(p.fx, p.fy, p.fz), 1);
  assert.ok(p.fz < 0 && p.fy < 0);
  // 시선선이 플레이어 바로 위(발 + 2.6 m)를 지난다
  const t = (p.z - 20) / -p.fz;
  near(p.y + p.fy * t, 2.6, 1e-6);
  near(p.x + p.fx * t, 10, 1e-6);
});

test('기본 자세(pitch 0.14): 눈 높이 4.4 m, 내려보는 각 약 10도', () => {
  const p = cameraPose({ yaw: 0, pitch: 0.14 }, flatLayout(), 0, 0, 0, newPose());
  assert.ok(Math.abs(p.y - 4.4) < 0.05, `y=${p.y}`);
  const deg = -Math.asin(p.fy) * 180 / Math.PI;
  assert.ok(deg > 9 && deg < 11, `deg=${deg}`);
});

test('yaw가 바뀌면 뒤쪽이 돈다', () => {
  const p = cameraPose({ yaw: Math.PI / 2, pitch: 0 }, flatLayout(), 0, 0, 0, newPose());
  near(p.x, 10);
  near(p.z, 0, 1e-9);
});

test('카메라는 지면 + 0.5 아래로 내려가지 않는다', () => {
  const p = cameraPose({ yaw: 0, pitch: -20 * Math.PI / 180 }, flatLayout(6), 0, 0, 0, newPose());
  assert.ok(p.y >= 6.5 - 1e-9);
});

test('음수 pitch: 카메라 위치는 pitch 0과 같고 시선만 위로 기울어진다', () => {
  const a = cameraPose({ yaw: 0, pitch: 0 }, flatLayout(), 0, 0, 0, newPose());
  const b = cameraPose({ yaw: 0, pitch: -0.2 }, flatLayout(), 0, 0, 0, newPose());
  near(b.x, a.x);
  near(b.y, a.y);
  near(b.z, a.z);
  assert.ok(b.fy > a.fy + 0.15, `fy ${a.fy} -> ${b.fy}`);
  near(Math.hypot(b.fx, b.fy, b.fz), 1);
});

test('시선 기울임 상한은 세로 반시야각 - 12도(가로 18도, 세로 28도)', () => {
  const lim = (half) => {
    const p = cameraPose({ yaw: 0, pitch: -30 * Math.PI / 180, halfFovV: half }, flatLayout(), 0, 0, 0, newPose());
    const base = cameraPose({ yaw: 0, pitch: 0, halfFovV: half }, flatLayout(), 0, 0, 0, newPose());
    return (Math.asin(p.fy) - Math.asin(base.fy)) * 180 / Math.PI;
  };
  near(lim(30 * Math.PI / 180), 18, 1e-6);
  near(lim(40 * Math.PI / 180), 28, 1e-6);
});

// 플레이어 앞(-z) 20 m 지점부터 높이 h인 벽
function wallAhead(h) {
  const n = 128;
  const heights = new Float32Array((n + 1) * (n + 1));
  for (let iz = 0; iz <= n; iz++) {
    for (let ix = 0; ix <= n; ix++) heights[iz * (n + 1) + ix] = -80 + iz * 1.25 <= -20 ? h : 0;
  }
  return { res: n, cell: 1.25, heights };
}

test('자동 올려보기: 앞에 높은 벽이 있으면 시선이 위로 기울고 12도를 넘지 않는다', () => {
  const L = wallAhead(30);
  const cam = { yaw: 0, pitch: 0.14, halfFovV: 40 * Math.PI / 180 };
  const base = cameraPose({ yaw: 0, pitch: 0.14, autoLook: false }, L, 0, 0, 0, newPose());
  const p = cameraPose(cam, L, 0, 0, 0, newPose());
  const up = (Math.asin(p.fy) - Math.asin(base.fy)) * 180 / Math.PI;
  assert.ok(up > 5 && up <= 12 + 1e-6, `up=${up}`);
});

test('자동 올려보기: 초당 45도로 움직이고 평지에서는 0', () => {
  const L = wallAhead(30);
  const cam = { yaw: 0, pitch: 0.14, halfFovV: 0.7 };
  cameraPose(cam, L, 0, 0, 0, newPose(), 0.1);
  near(cam.autoTilt, 4.5 * Math.PI / 180, 1e-9);
  const flat = { yaw: 0, pitch: 0.14 };
  cameraPose(flat, flatLayout(), 0, 0, 0, newPose(), 0.1);
  near(flat.autoTilt, 0);
});

test('자동 올려보기: 설정으로 끄면 기울지 않는다', () => {
  const L = wallAhead(30);
  const cam = { yaw: 0, pitch: 0.14, autoLook: false, halfFovV: 0.7 };
  cameraPose(cam, L, 0, 0, 0, newPose());
  near(cam.autoTilt, 0);
});

test('세로로 시점을 끌면 2초 동안 자동 보정을 멈춘다', () => {
  const L = wallAhead(30);
  const cam = { yaw: 0, pitch: 0.14, halfFovV: 0.7 };
  applyLook(cam, { lookDX: 0, lookDY: 10, sensitivity: 1 });
  cameraPose(cam, L, 0, 0, 0, newPose(), 1);
  near(cam.autoTilt || 0, 0);
  cameraPose(cam, L, 0, 0, 0, newPose(), 1.1);
  near(cam.autoTilt || 0, 0);
  cameraPose(cam, L, 0, 0, 0, newPose(), 0.1);
  assert.ok(cam.autoTilt > 0);
});

test('높은 곳 가장자리: 앞이 7 m 이상 낮으면 8도 내려본다', () => {
  const n = 128;
  const heights = new Float32Array((n + 1) * (n + 1));
  for (let iz = 0; iz <= n; iz++) {
    for (let ix = 0; ix <= n; ix++) heights[iz * (n + 1) + ix] = -80 + iz * 1.25 >= -3 ? 14 : 0;
  }
  const L = { res: n, cell: 1.25, heights };
  const cam = { yaw: 0, pitch: 0.14, halfFovV: 0.7 };
  cameraPose(cam, L, 0, 14, 0, newPose());
  near(cam.autoTilt, -8 * Math.PI / 180, 1e-9);
});

test('applyLook: 픽셀당 0.005 rad x 감도, 입력을 0으로', () => {
  const cam = { yaw: 0, pitch: 0 };
  const input = { lookDX: 100, lookDY: 40, sensitivity: 2 };
  applyLook(cam, input);
  near(cam.yaw, -1);
  near(cam.pitch, 0.4);
  assert.equal(input.lookDX, 0);
  assert.equal(input.lookDY, 0);
});

test('pitch 상하한 -30도, 55도', () => {
  const cam = { yaw: 0, pitch: 0 };
  applyLook(cam, { lookDX: 0, lookDY: 100000, sensitivity: 1 });
  near(cam.pitch, 55 * Math.PI / 180);
  applyLook(cam, { lookDX: 0, lookDY: -100000, sensitivity: 1 });
  near(cam.pitch, -30 * Math.PI / 180);
});

// 플레이어 뒤(+z) z >= 5부터 8 m 높이 절벽이 있는 배치
function cliffBehind() {
  const n = 128;
  const heights = new Float32Array((n + 1) * (n + 1));
  for (let iz = 0; iz <= n; iz++) {
    for (let ix = 0; ix <= n; ix++) heights[iz * (n + 1) + ix] = -80 + iz * 1.25 >= 5 ? 8 : 0;
  }
  return { res: n, cell: 1.25, heights };
}

test('절벽 뒤: 카메라가 벽에 묻히지 않게 거리가 줄고, 벽에서 벗어나면 dt에 따라 되돌아온다', () => {
  const L = cliffBehind();
  const cam = { yaw: 0, pitch: 0, reach: 1 };
  const p = cameraPose(cam, L, 0, 0, 0, newPose(), 1 / 60);
  assert.ok(cam.reach < 1 && cam.reach >= 0.1 - 1e-9, `reach=${cam.reach}`);
  assert.ok(p.z < 5, `z=${p.z}`);
  assert.ok(p.y >= 0.5 - 1e-9);
  // 벽에서 멀어지면 한 틱에 전부 되돌아오지 않고 서서히 늘어난다
  const r0 = cam.reach;
  cameraPose(cam, L, 0, 0, -30, newPose(), 1 / 60);
  assert.ok(cam.reach > r0 && cam.reach < 1, `reach=${cam.reach}`);
  for (let i = 0; i < 120; i++) cameraPose(cam, L, 0, 0, -30, newPose(), 1 / 60);
  near(cam.reach, 1);
});

test('절벽이 가까우면 첫 묻힌 표본 바로 앞까지만 줄고 0.3 아래로도 내려간다', () => {
  // 플레이어 뒤 2 m 지점부터 8 m 절벽. 카메라는 벽 앞에 서야 한다.
  const n = 128;
  const heights = new Float32Array((n + 1) * (n + 1));
  for (let iz = 0; iz <= n; iz++) {
    for (let ix = 0; ix <= n; ix++) heights[iz * (n + 1) + ix] = -80 + iz * 1.25 >= 2 ? 8 : 0;
  }
  const L = { res: n, cell: 1.25, heights };
  const cam = { yaw: 0, pitch: 0, reach: 1 };
  const p = cameraPose(cam, L, 0, 0, 0, newPose(), 1 / 60);
  assert.ok(cam.reach < 0.3, `reach=${cam.reach}`);
  assert.ok(p.z < 2, `z=${p.z}`);
});
