// 변형 스킬 봇 규칙(SET_SKILL_DESIGN 4.5, 6장 8단계)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createInputState } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { DEPLOY, DEPLOY_MODE, SIM_DT } from '../src/constants.js';
import { newRun } from '../src/sim.js';
import { startStage } from '../src/stage.js';
import { autopilotStep } from '../src/autopilot.js';
import { placeDeploy } from '../src/kit_core.js';
import { ENEMIES } from '../src/data.js';
import '../src/kit_noeul.js';
import '../src/kit_yeoul.js';
import '../src/kit_daon.js';
import '../src/kit_narae.js';

function botRun(charId, slot, id) {
  const input = createInputState();
  const run = newRun(createDefaultSave(), 'normal', 1, 7, input, charId);
  startStage(run, 1);
  for (const e of run.enemies) e.alive = false;
  run.boss.alive = false;
  run.aliveCount = 0;
  const p = run.player;
  p.skills[slot] = id;
  for (const k of Object.keys(p.cd)) p.cd[k] = 1e9;   // 다른 스킬은 막는다
  for (const k of Object.keys(p.charges)) p.charges[k] = 0;
  p.cd[id] = 0;
  if (p.chargeMax[id] > 0) p.charges[id] = p.chargeMax[id];
  if (id === 'queen') { p.chargeMax.queen = 1; p.charges.queen = 1; }
  return { run, input, p };
}
function put(run, i, dx, dz, o = {}) {
  const e = run.enemies[i];
  const p = run.player;
  const d = ENEMIES.crack;
  e.alive = true; e.type = 'crack'; e.isBoss = false; e.isElite = !!o.elite; e.variant = null;
  e.radius = d.radius; e.height = d.height;
  e.x = p.x + dx; e.y = p.y; e.z = p.z + dz;
  e.hp = 1000; e.maxHp = 1000; e.shield = 0; e.shieldMax = 0; e.stunT = 0; e.slowT = 0; e.burnT = 0; e.markT = 0; e.despawnT = 0;
  e.dmg = 10; e.sealRef = null;
  run.aliveCount++;
  return e;
}
const KEY = ['skillA', 'skillB', 'skillC'];
function wants(run, input, slot) {
  input[KEY[slot]] = false;
  autopilotStep(run, input, SIM_DT);
  return input[KEY[slot]];
}

test('봇 번개 칼춤: 9 m 안에 적 3마리, 또는 정예, 또는 체력이 낮고 1마리면 쓴다', () => {
  let { run, input } = botRun('noeul', 2, 'flurry');
  put(run, 0, 3, 0); put(run, 1, -3, 0);
  assert.equal(wants(run, input, 2), false, '보통 적 2마리');
  put(run, 2, 0, 4);
  assert.equal(wants(run, input, 2), true, '3마리');
  ({ run, input } = botRun('noeul', 2, 'flurry'));
  put(run, 0, 5, 0, { elite: true });
  assert.equal(wants(run, input, 2), true, '정예');
  ({ run, input } = botRun('noeul', 2, 'flurry'));
  put(run, 0, 5, 0);
  run.player.hp = run.player.stats.maxHp * 0.3;
  assert.equal(wants(run, input, 2), true, '체력 낮음');
});

test('봇 덫 쏟아붓기: 깔린 덫 2개 이상이고 대상 주변에 3마리면 쓰고, 덫이 모자라면 쓰지 않는다. 물림 덫은 자기 발밑에 놓는다', () => {
  const { run, input, p } = botRun('yeoul', 2, 'pour');
  put(run, 0, 8, 0); put(run, 1, 9, 1); put(run, 2, 9, -1);
  const trap = () => { const d = placeDeploy(run, DEPLOY.TRAP, 5, true); d.x = p.x - 20; d.z = p.z; d.armT = 1; d.t = 30; d.range = 2; d.radius = 4; };
  trap();
  assert.equal(wants(run, input, 2), false, '덫 1개');
  trap();
  assert.equal(wants(run, input, 2), true, '덫 2개, 무리');
  p.cd.snare = 0; p.charges.snare = 1;
  input.skillA = false;
  autopilotStep(run, input, SIM_DT);
  if (input.skillA) assert.ok(input.castModes[0] === 1 && input.castUs[0] === 0 && input.castVs[0] === 0, '발밑에 놓는다');
});

test('봇 왕반디: 왕반디가 없으면 쓰고, 있으면 정예가 대상인데 다른 적을 물 때만 쓴다', () => {
  const { run, input } = botRun('daon', 0, 'queen');
  const a = put(run, 0, 6, 0);
  assert.equal(wants(run, input, 0), true);
  const d = placeDeploy(run, DEPLOY.SEEKER, 1, false, DEPLOY_MODE.QUEEN);
  d.t = 10; d.target = a;
  assert.equal(wants(run, input, 0), false, '왕반디가 대상을 물고 있다');
  a.alive = false;
  const b = put(run, 1, 6, 0, { elite: true });
  d.target = run.enemies[2];
  assert.equal(wants(run, input, 0), true, '정예가 대상이고 왕반디는 다른 적');
  d.target = b;
  assert.equal(wants(run, input, 0), false);
});

test('봇 하람: 쫓는 빛기둥이면 조준 대상이 24 m 안일 때 B칸을 쓴다', () => {
  const { run, input, p } = botRun('haram', 1, 'pillar');
  const e = put(run, 0, 10, 0);
  p.target = e; p.retargetT = 1e9;
  assert.equal(wants(run, input, 1), true);
});

// ---- 나래 회오리 기둥과 솟구침 ----

test('봇 회오리: 12 m 안에 적이 있고 내 기둥이 없으면 쓴다. 기둥이 서 있으면 다시 쓰지 않는다', () => {
  const { run, input } = botRun('narae', 1, 'twister');
  assert.equal(wants(run, input, 1), false, '적이 없다');
  put(run, 0, 20, 0);
  assert.equal(wants(run, input, 1), false, '12 m 밖');
  run.enemies[0].x = run.player.x + 8;
  assert.equal(wants(run, input, 1), true, '8 m 안');
  const d = placeDeploy(run, DEPLOY.AREA, 1, false, DEPLOY_MODE.COLUMN);
  d.x = run.player.x; d.z = run.player.z; d.t = 8; d.radius = 3.5;
  assert.equal(wants(run, input, 1), false, '내 기둥이 이미 있다');
});

test('봇 솟구침: 지상에서 대상이 12 m 안이고 체공이 준비됐으면 쓰고, 공중에서는 체공이 거의 끝난 낮은 높이에서만 쓴다', () => {
  const { run, input, p } = botRun('narae', 0, 'quill');
  p.cd.gust = 0;
  p.cd.hover = 0;
  put(run, 0, 8, 0);
  input.dash = false;
  autopilotStep(run, input, SIM_DT);
  assert.equal(input.dash, true, '지상');
  p.onGround = false; p.hoverUsed = true; p.glideT = 3;
  input.dash = false;
  autopilotStep(run, input, SIM_DT);
  assert.equal(input.dash, false, '체공이 남았다');
  p.glideT = 0.5;
  input.dash = false;
  autopilotStep(run, input, SIM_DT);
  assert.equal(input.dash, true, '체공이 거의 끝났다');
  p.y += 20;
  input.dash = false;
  autopilotStep(run, input, SIM_DT);
  assert.equal(input.dash, false, '높이가 충분하다');
});

test('봇 나래: 내 기둥 안에서 적이 가까우면 제자리에서 올라가며 싸운다(이동 입력 0, 활공 안 폄)', () => {
  const { run, input, p } = botRun('narae', 1, 'twister');
  put(run, 0, 8, 0);
  input.skillB = false;
  autopilotStep(run, input, SIM_DT);
  assert.equal(input.skillB, true);
  const d = placeDeploy(run, DEPLOY.AREA, 1, false, DEPLOY_MODE.COLUMN);
  d.x = p.x; d.z = p.z; d.t = 8; d.radius = 3.5;
  input.jump = false;
  autopilotStep(run, input, SIM_DT);
  assert.equal(input.moveX, 0);
  assert.equal(input.moveY, 0);
  assert.equal(input.jump, false);
  d.t = 2;   // 기둥이 3초 안에 사라지면 머물지 않고 나간다
  autopilotStep(run, input, SIM_DT);
  assert.ok(input.moveX !== 0 || input.moveY !== 0 || input.jump, '기둥이 곧 사라지면 움직인다');
});
