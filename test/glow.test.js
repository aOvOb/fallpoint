import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFxWatch, lowerFxLevel, FX_AUTO_WINDOW } from '../src/glow.js';

function run(w, fps, seconds) {
  let hit = 0;
  const n = Math.round(fps * seconds);
  for (let i = 0; i < n; i++) if (w.step(1 / fps)) hit++;
  return hit;
}

test('화려함 자동 낮춤: 10초 평균이 40fps 아래면 한 번만 알린다', () => {
  const w = createFxWatch();
  assert.equal(run(w, 30, FX_AUTO_WINDOW + 1), 1);
  assert.equal(run(w, 20, FX_AUTO_WINDOW * 3), 0);   // 한 판에 한 번
  assert.equal(w.fired, true);
  w.reset();
  assert.equal(run(w, 30, FX_AUTO_WINDOW + 1), 1);
});

test('화려함 자동 낮춤: 40fps 이상이거나 구간을 다 채우지 못하면 낮추지 않는다', () => {
  const w = createFxWatch();
  assert.equal(run(w, 45, FX_AUTO_WINDOW * 3), 0);
  assert.equal(run(w, 30, FX_AUTO_WINDOW * 0.6), 0);
  w.pause();
  assert.equal(run(w, 30, FX_AUTO_WINDOW * 0.6), 0);   // 멈춘 동안 모은 구간은 버린다
  assert.equal(w.step(2), false);                       // 긴 끊김도 구간을 버린다
  assert.equal(run(w, 30, FX_AUTO_WINDOW * 0.6), 0);
});

test('lowerFxLevel: 높음, 보통, 낮음 순서로 한 단계씩', () => {
  assert.equal(lowerFxLevel('high'), 'mid');
  assert.equal(lowerFxLevel('mid'), 'low');
  assert.equal(lowerFxLevel('low'), null);
});
