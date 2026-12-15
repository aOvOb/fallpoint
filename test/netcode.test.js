// 입력 프레임과 턴 부호화(멀티플레이 설계 4.3, 4.7): 왕복, 양자화 경계값.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createFrame, frameFromInput, mergeFrame, encodeTurn, decodeTurn, createTurn, encodeInput, readFrame, quantYaw, yawOf,
  quantAxis, axisOf, quantPitch, pitchOf, BTN, EV, applyTurn, frameSize,
} from '../src/netcode.js';
import { createInputState, createRunState } from '../src/state.js';

test('netcode: 양자화 경계값', () => {
  assert.equal(quantAxis(1), 127);
  assert.equal(quantAxis(-1), -127);
  assert.equal(quantAxis(2), 127);
  assert.equal(quantAxis(0), 0);
  assert.equal(axisOf(127), 1);
  assert.equal(quantYaw(0), 0);
  assert.equal(quantYaw(Math.PI * 2), 0);
  assert.equal(quantYaw(-Math.PI / 2), 49152);
  assert.ok(Math.abs(yawOf(quantYaw(1.234)) - 1.234) < 1e-4);
  assert.ok(Math.abs(yawOf(quantYaw(-3)) + 3) < 1e-4);
  assert.equal(quantPitch(5), 127);
  assert.equal(pitchOf(quantPitch(0.14)), 0.14);
});

test('netcode: 프레임과 턴 왕복, 끌기 조준 칸만 붙는다', () => {
  const input = createInputState();
  input.moveX = 0.5; input.moveY = -1; input.jump = true; input.skillB = true;
  input.castModes[1] = 1; input.castUs[1] = 0.25; input.castVs[1] = -0.75;
  input.castModes[2] = 2;   // 화면 중심 조준은 싣지 않는다
  const f = frameFromInput(createFrame(), input, 1.5, 0.2, 3);
  assert.equal(f.btn, BTN.JUMP | BTN.B);
  assert.equal(f.castMask, 2);
  assert.equal(frameSize(f), 10);
  const t = createTurn(2);
  t.no = 123456;
  t.frames[0] = f;
  t.ev[1] = EV.AWAY | EV.MISSING;
  const back = decodeTurn(encodeTurn(t));
  assert.deepEqual(back, t);
  const buf = encodeInput(7, f);
  const g = createFrame();
  assert.equal(readFrame(new DataView(buf), 5, g), 10);
  assert.deepEqual(g, f);
  assert.equal(decodeTurn(new ArrayBuffer(3)), null);
});

test('netcode: 합치기는 버튼을 남기고 이동은 나중 값, 적용은 첫 단계에만 버튼을 넣는다', () => {
  const a = createFrame(); a.btn = BTN.A; a.mx = 10;
  const b = createFrame(); b.btn = BTN.DASH; b.mx = -20;
  mergeFrame(a, b);
  assert.equal(a.btn, BTN.A | BTN.DASH);
  assert.equal(a.mx, -20);
  const run = createRunState({ tier: 1, seed: 1, input: createInputState(), mode: null, playerCount: 2 });
  const t = createTurn(2);
  t.frames[1] = a;
  applyTurn(run.players, t, true);
  assert.equal(run.players[1].input.skillA, true);
  assert.equal(run.players[1].input.dash, true);
  run.players[1].input.skillA = false;
  applyTurn(run.players, t, false);
  assert.equal(run.players[1].input.skillA, false);
  assert.equal(run.players[1].input.moveX, -20 / 127);
});
