import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vp, toLogical, toLogicalRect, adaptCss, swapMedia } from '../src/viewport.js';

// 390 x 844 보이는 영역. 돌리면 #app의 왼쪽 위 모서리(논리 원점)가 화면 오른쪽 위 (390, 0)에 온다.
function setView(rot) {
  vp.realW = 390;
  vp.realH = 844;
  vp.rot = rot;
  vp.w = rot ? 844 : 390;
  vp.h = rot ? 390 : 844;
  vp.ox = rot ? 390 : 0;
  vp.oy = 0;
}

test('toLogical: 돌리지 않으면 화면 좌표 그대로', () => {
  setView(false);
  toLogical(100, 200);
  assert.equal(vp.lx, 100);
  assert.equal(vp.ly, 200);
});

test('toLogical: 돌리면 화면 아래쪽이 논리 오른쪽, 화면 왼쪽이 논리 아래쪽', () => {
  setView(true);
  toLogical(390, 0);          // 화면 오른쪽 위 = 논리 왼쪽 위
  assert.equal(vp.lx, 0);
  assert.equal(vp.ly, 0);
  toLogical(0, 844);          // 화면 왼쪽 아래 = 논리 오른쪽 아래
  assert.equal(vp.lx, 844);
  assert.equal(vp.ly, 390);
  toLogical(390, 422);        // 화면 오른쪽 변의 가운데 = 논리 위쪽 변의 가운데
  assert.equal(vp.lx, 422);
  assert.equal(vp.ly, 0);
});

test('toLogical: 화면에서 아래로 끌면 논리 오른쪽, 화면 오른쪽으로 끌면 논리 위쪽', () => {
  setView(true);
  toLogical(200, 300);
  const x0 = vp.lx;
  const y0 = vp.ly;
  toLogical(200, 350);        // 아래로 50
  assert.equal(vp.lx - x0, 50);
  assert.equal(vp.ly - y0, 0);
  toLogical(230, 300);        // 오른쪽으로 30
  assert.equal(vp.lx - x0, 0);
  assert.equal(vp.ly - y0, -30);
});

test('toLogicalRect: 돌린 화면의 사각형을 논리 사각형으로', () => {
  setView(true);
  // 논리 (100, 50)-(200, 90) 사각형은 화면에서 x 300~340, y 100~200
  const node = { getBoundingClientRect: () => ({ left: 300, right: 340, top: 100, bottom: 200 }) };
  toLogicalRect(node);
  assert.deepEqual([vp.rl, vp.rt, vp.rr, vp.rb], [100, 50, 200, 90]);
  setView(false);
  toLogicalRect(node);
  assert.deepEqual([vp.rl, vp.rt, vp.rr, vp.rb], [300, 100, 340, 200]);
});

test('adaptCss: 안전 영역과 vw, vh를 논리 크기 변수로 바꾼다', () => {
  assert.equal(adaptCss('top:calc(8px + env(safe-area-inset-top))'), 'top:calc(8px + var(--fp-sat))');
  assert.equal(adaptCss('padding:env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'), 'padding:var(--fp-sar) var(--fp-sab) var(--fp-sal)');
  assert.equal(adaptCss('width:min(46vw,210px)'), 'width:min(calc(var(--fp-vw,100vw)*0.46),210px)');
  assert.equal(adaptCss('max-height:calc(100dvh - 262px)'), 'max-height:calc(calc(var(--fp-vh,100vh)*1) - 262px)');
  assert.equal(adaptCss('.fp-vw{color:#1b1d24;flex:.7fr}'), '.fp-vw{color:#1b1d24;flex:.7fr}');
});

test('swapMedia: 가로와 세로를 맞바꾼다', () => {
  assert.equal(swapMedia('(orientation: landscape) and (max-height: 560px)'), '(orientation:portrait) and (max-width: 560px)');
  assert.equal(swapMedia('(orientation:landscape) and (min-width:700px)'), '(orientation:portrait) and (min-height:700px)');
  assert.equal(swapMedia('(hover:hover) and (pointer:fine)'), '(hover:hover) and (pointer:fine)');
});
