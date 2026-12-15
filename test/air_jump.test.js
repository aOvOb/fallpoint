// 노을의 이단 점프(WEAPON_CLASS_DESIGN 3.1, 3.2)와 쓸 수 없는 강화 아이템 다시 굴림(2.4)을 직접 만든 높이 배치로 시험한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInputState } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { beginRun } from '../src/runlogic.js';
import { getMode } from '../src/modes.js';
import { SIM_DT, SLOPE_WALK_MAX, FX, AIR_LEDGE } from '../src/constants.js';
import { heightAt, FIELD } from '../src/terrain.js';
import { stepPlayer, SKILL_CAST, DASH_CAST, airJumpCount, refillAirJump } from '../src/player.js';
import { dropBoost, boostUsable } from '../src/combat.js';
import { BOOSTS, BOOST_IDS } from '../src/data.js';
import { CHARACTERS, CHARACTER_ORDER, KIT_SKILLS } from '../src/kits.js';
import '../src/kit_noeul.js';

const DT = SIM_DT;
const N = 128;
const CELL = 1.25;
const STRIDE = N + 1;
const D = KIT_SKILLS.double;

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

// 기믹 구역 하나(중심 cx, cz, 반경 r)를 깐다. gimmick은 스테이지 표의 기믹 칸과 같은 꼴이다
function withField(L, kind, gimmick, cx = 0, cz = 0, r = 40) {
  L.fields = new Float32Array([cx, cz, r, FIELD[kind]]);
  return { L, gimmick: { kind, ...gimmick } };
}

function newRun(L, x, z, charId = 'noeul', gimmick = null) {
  const run = beginRun(createDefaultSave(), getMode('normal'), 1, 11, createInputState(), charId);
  const p = run.player;
  const st = p.stats;
  st.maxHp = 240; st.moveSpdPct = 0; st.regenFlat = 0; st.regenPct = 0;
  p.hp = 240;
  p.fireT = 1e9;
  for (const k of Object.keys(p.stackN)) p.stackN[k] = 0;
  run.layout = L;
  if (gimmick) { run.stageDef = { ...run.stageDef, gimmick }; run.fieldSeen = true; }
  run.camera.yaw = 0;
  p.x = x; p.z = z; p.y = heightAt(L, x, z);
  p.onGround = true; p.vy = 0;
  return run;
}

function press(run) {
  run.input.jump = true;
  stepPlayer(run, DT);
}

// 땅 점프 뒤 정점에서 이단 점프하고 내려올 때까지의 최고 발 높이
function jumpTwice(run) {
  const p = run.player;
  stepPlayer(run, DT);
  press(run);
  for (let i = 0; i < 200 && p.vy > 0; i++) stepPlayer(run, DT);
  press(run);
  let top = p.y;
  for (let i = 0; i < 400 && !p.onGround; i++) {
    stepPlayer(run, DT);
    if (p.y > top) top = p.y;
  }
  return top;
}

test('표: 노을의 공중 기술은 이단 점프이고 대기시간이 없다. 활공은 다른 인양사에게 그대로다', () => {
  assert.equal(CHARACTERS.noeul.air, 'double');
  assert.equal(D.cd, 0);
  assert.deepEqual([D.height, D.cap], [2.4, 6.2]);
  assert.deepEqual([CHARACTERS.noeul.jumpMult, CHARACTERS.noeul.airJumps], [1.25, 1]);
  for (const id of ['haram', 'garam', 'yeoul', 'daon']) assert.equal(CHARACTERS[id].jumpMult, undefined, id);
  for (const id of ['haram', 'garam', 'yeoul', 'daon']) assert.equal(CHARACTERS[id].air, 'glide', id);
  const run = newRun(flat(), 0, 0);
  assert.equal(run.player.cdMax.double, 0);
  assert.equal(run.player.cd.double, 0);
});

// 계산 값은 2.2 x 1.25 + 2.4 = 5.15 m다. 시뮬레이션은 1/60초 단위로 적분해 땅 점프와 이단 점프가 각각 조금 낮게 솟는다
test('평지: 노을의 점프와 이단 점프로 발 높이 약 5.15 m에 닿고, 솟는 속도는 10.95 m/s다', () => {
  const run = newRun(flat(), 0, 0);
  const p = run.player;
  stepPlayer(run, DT);
  press(run);
  for (let i = 0; i < 200 && p.vy > 0; i++) stepPlayer(run, DT);
  press(run);
  const v = Math.sqrt(2 * 25 * 2.4);
  assert.ok(Math.abs(p.vy - (v - 25 * DT)) < 0.02, `vy ${p.vy}`);
  let n = 0;
  for (let i = 0; i < run.fx.count; i++) if (run.fx.list[i].type === FX.AIR_JUMP) n++;
  assert.equal(n, 1);
  let top = p.y;
  for (let i = 0; i < 400 && !p.onGround; i++) { stepPlayer(run, DT); if (p.y > top) top = p.y; }
  assert.ok(top > 4.85 && top < 5.15, `top ${top}`);
});

test('한 공중에 한 번만 뛰고, 땅에 닿으면 되찾는다', () => {
  const run = newRun(flat(), 0, 0);
  const p = run.player;
  stepPlayer(run, DT);
  press(run);
  for (let i = 0; i < 10; i++) stepPlayer(run, DT);
  press(run);
  assert.equal(p.airJumps, 0);
  for (let i = 0; i < 30; i++) stepPlayer(run, DT);
  const vy = p.vy;
  press(run);
  assert.ok(p.vy < vy, '두 번째 이단 점프는 나가지 않는다');
  for (let i = 0; i < 400 && !p.onGround; i++) stepPlayer(run, DT);
  stepPlayer(run, DT);
  assert.equal(p.airJumps, 1);
});

test('가장자리에서 걸어 나온 직후의 점프는 땅 점프이고 이단 점프는 남는다', () => {
  const run = newRun(wall(3.5), 3, 0);
  const p = run.player;
  run.input.moveX = -1;
  for (let i = 0; i < 200 && p.onGround; i++) stepPlayer(run, DT);
  assert.ok(!p.onGround && p.coyoteT > 0);
  press(run);
  assert.ok(p.vy > 10, `땅 점프 vy ${p.vy}`);
  assert.equal(p.airJumps, 1);
});

test('가르기와 스침은 이단 점프를 되찾게 하지만 사슬로 이어도 디딘 높이 + 6.2 m를 넘지 못한다', () => {
  const run = newRun(flat(), 0, 0);
  const p = run.player;
  stepPlayer(run, DT);
  press(run);
  let top = p.y;
  const step = (n) => { for (let i = 0; i < n; i++) { stepPlayer(run, DT); if (p.y > top) top = p.y; } };
  const refill = (id) => { p.cd[id] = 0; p.charges[id] = p.chargeMax[id] > 0 ? p.chargeMax[id] : 0; };
  step(20);
  for (let k = 0; k < 4; k++) {
    press(run);
    if (p.y > top) top = p.y;
    step(20);
    if (k % 2 === 0) { refill('flit'); DASH_CAST.flit(run, 1, 0); }
    else { refill('cleave'); SKILL_CAST.cleave(run, 0, 0, 0); }
    assert.equal(p.airJumps, 1, `되찾기 ${k}`);
    step(15);
  }
  press(run);
  step(400);
  assert.ok(top <= D.cap + 1e-6, `top ${top}`);
  assert.ok(top > D.cap - 0.3, `상한 근처까지는 오른다 top ${top}`);
});

// 턱 가장자리 칸은 가파른 면이라 너무 가까이서 뛰면 면에 닿아 미끄러진다. 사람처럼 조금 떨어져서 뛰면 오른다
test('3.5 m 턱은 점프와 이단 점프로 오른다', () => {
  let ok = 0;
  for (const x0 of [-4, -5, -6, -7]) {
    const run = newRun(wall(3.5), x0, 0);
    const p = run.player;
    run.input.moveX = 1;
    jumpTwice(run);
    for (let i = 0; i < 60; i++) stepPlayer(run, DT);
    if (p.onGround && p.y > 3.4) ok++;
  }
  assert.ok(ok >= 2, `오른 출발점 ${ok}/4`);
});

test('7 m 층은 평지, 약한 중력, 울림 수정판 어디서도 못 오른다', () => {
  const cases = [
    ['평지', null],
    ['약한 중력', { kind: 'lowgrav', gimmick: { gravMult: 0.7 } }],
    ['울림 수정판', { kind: 'bounce', gimmick: { jumpMult: 2 } }],
  ];
  for (const [name, f] of cases) {
    for (const x0 of [-1.5, -2.5, -4, -5, -6, -7]) {
      let L = wall(7);
      let g = null;
      if (f) { const w = withField(L, f.kind, f.gimmick, -6, 0, 6); L = w.L; g = w.gimmick; }
      const run = newRun(L, x0, 0, 'noeul', g);
      const p = run.player;
      run.input.moveX = 1;
      const top = jumpTwice(run);
      for (let i = 0; i < 120; i++) stepPlayer(run, DT);
      assert.ok(!(p.onGround && p.y > 6.5), `${name} x0=${x0} 7 m 층에 올라섬 y=${p.y}`);
      assert.ok(top <= D.cap + AIR_LEDGE + 1e-6, `${name} 최고 ${top}`);   // 벽면(가파른 칸)에 닿아 미끄러질 때는 공중 턱 높이만큼 더 올라 보인다
    }
  }
});

test('약한 중력 지대에서는 상한(디딘 높이 + 6.2 m) 바로 아래까지 닿는다', () => {
  const w = withField(flat(), 'lowgrav', { gravMult: 0.7 });
  const run = newRun(w.L, 0, 0, 'noeul', w.gimmick);
  const top = jumpTwice(run);
  assert.ok(top > 5.9 && top <= D.cap + 1e-6, `top ${top}`);
});

test('상승 기류 위에서 이단 점프를 쓰면 횟수를 쓰지 않고 기류를 타며, 다시 누르면 내린다', () => {
  const w = withField(flat(), 'updraft', { rise: 6, capAbove: 10, glideMult: 0.3 });
  const run = newRun(w.L, 0, 0, 'noeul', w.gimmick);
  const p = run.player;
  stepPlayer(run, DT);
  press(run);
  for (let i = 0; i < 10; i++) stepPlayer(run, DT);
  press(run);
  assert.equal(p.riding, true);
  assert.equal(p.airJumps, 1);
  for (let i = 0; i < 180; i++) stepPlayer(run, DT);
  assert.ok(p.y > 9 && p.y <= 10 + 0.2, `y ${p.y}`);
  press(run);
  assert.equal(p.riding, false);
  for (let i = 0; i < 30; i++) stepPlayer(run, DT);
  assert.ok(p.vy < 0, '내리면 떨어진다');
});

test('부양구 비행 중 점프는 이단 점프가 아니다(비행을 끊지 않는다)', () => {
  const run = newRun(flat(), 0, 0);
  const p = run.player;
  p.flightDur = 1; p.flightT = 0; p.flightPad = 0;
  run.layout.pads = [{ x: 0, y: 0, z: 0, lx: 10, lz: 0, time: 1, g: 25, ts: 0.5, h: 3 }];
  p.onGround = false;
  run.input.jump = true;
  stepPlayer(run, DT);
  assert.ok(p.flightDur > 0, '비행이 이어진다');
  assert.equal(run.input.jump, false, '입력은 비행이 버린다');
  assert.equal(p.airJumps, 1);
});

test('하람의 활공은 그대로다(공중에서 누르면 편다)', () => {
  const run = newRun(flat(), 0, 0, 'haram');
  const p = run.player;
  stepPlayer(run, DT);
  press(run);
  for (let i = 0; i < 6; i++) stepPlayer(run, DT);
  press(run);
  assert.ok(p.glideT > 0);
});

test('추진 연료통과 낙하 증폭기는 쓸 수 없는 인양사에게 나오지 않는다', () => {
  for (const cid of CHARACTER_ORDER) {
    const ch = CHARACTERS[cid];
    assert.equal(boostUsable('fuel', cid), ch.air === 'glide' || ch.air === 'hover', cid);
    assert.equal(boostUsable('amp', cid), ch.skills.includes('dive'), cid);
  }
  for (const id of BOOST_IDS) assert.equal(boostUsable(id, 'haram'), id !== 'leech', '하람은 다시 굴리지 않는다 ' + id);
  const run = newRun(flat(), 0, 0);
  let bad = 0;
  let coolant = 0;
  for (let i = 0; i < 1000; i++) {
    dropBoost(run, 'chest', 0, 0, 1, 'plain', i % 2 === 0 ? null : 'util');
    for (const d of run.drops) {
      if (!d.active) continue;
      if (d.item === BOOSTS.fuel.item || d.item === BOOSTS.amp.item) bad++;
      if (d.item === BOOSTS.coolant.item) coolant++;
      d.active = false; d.item = null;
    }
  }
  assert.equal(bad, 0);
  assert.ok(coolant > 0);
});

test('이단 점프 횟수는 인양사 표의 airJumps다(노을 1, 다른 인양사 0). 한 공중에 그 횟수만큼만 뛴다', () => {
  const run = newRun(flat(), 0, 0);
  const p = run.player;
  assert.equal(airJumpCount(run), 1);
  assert.equal(airJumpCount(newRun(flat(), 0, 0, 'haram')), 0);
  stepPlayer(run, DT);
  press(run);
  for (let i = 0; i < 200 && p.vy > 0; i++) stepPlayer(run, DT);
  press(run);
  assert.equal(p.airJumps, 0);
  for (let i = 0; i < 200 && p.vy > 0; i++) stepPlayer(run, DT);
  const vy = p.vy;
  press(run);
  assert.ok(p.vy <= vy, '횟수를 다 쓰면 더 뛰지 않는다');
  refillAirJump(run);
  assert.equal(p.airJumps, CHARACTERS.noeul.airJumps);
});
