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

test('pitch 0, yaw 0: 플레이어 뒤 9 m, 위 4 m', () => {
  const p = cameraPose({ yaw: 0, pitch: 0 }, flatLayout(), 10, 0, 20, newPose());
  near(p.x, 10);
  near(p.z, 29);
  near(p.y, 4);
  near(p.tx, 10);
  near(p.ty, 1.6);
  near(p.tz, 20);
  near(Math.hypot(p.fx, p.fy, p.fz), 1);
  assert.ok(p.fz < 0 && p.fy < 0);
});

test('yaw가 바뀌면 뒤쪽이 돈다', () => {
  const p = cameraPose({ yaw: Math.PI / 2, pitch: 0 }, flatLayout(), 0, 0, 0, newPose());
  near(p.x, 9);
  near(p.z, 0, 1e-9);
});

test('카메라는 지면 + 0.5 아래로 내려가지 않는다', () => {
  const p = cameraPose({ yaw: 0, pitch: -20 * Math.PI / 180 }, flatLayout(6), 0, 0, 0, newPose());
  assert.ok(p.y >= 6.5 - 1e-9);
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

test('pitch 상하한 -20도, 60도', () => {
  const cam = { yaw: 0, pitch: 0 };
  applyLook(cam, { lookDX: 0, lookDY: 100000, sensitivity: 1 });
  near(cam.pitch, 60 * Math.PI / 180);
  applyLook(cam, { lookDX: 0, lookDY: -100000, sensitivity: 1 });
  near(cam.pitch, -20 * Math.PI / 180);
});
