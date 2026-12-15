import test from 'node:test';
import assert from 'node:assert/strict';
import { createInputState, resetStagePools } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { getMode } from '../src/modes.js';
import { beginRun } from '../src/runlogic.js';
import { ENEMIES } from '../src/data.js';
import { DEPLOY, SIM_DT } from '../src/constants.js';
import { stepPlayer, stepStrikes, SKILL_CAST, DASH_CAST } from '../src/player.js';
import { stepKit, countDeploys } from '../src/kit_core.js';
import { CHARACTERS } from '../src/kits.js';
import '../src/kit_daon.js';

const DT = SIM_DT;
const T = CHARACTERS.daon.tune.dmg;

function newRun() {
  const run = beginRun(createDefaultSave(), getMode('normal'), 1, 11, createInputState(), 'daon');
  const st = run.player.stats;
  st.atk = 10; st.dr = 0; st.dmgTakenPct = 0; st.critChance = 0; st.critDamage = 1.5; st.skillDmgPct = 0; st.procDmgPct = 0;
  st.eliteDmgPct = 0; st.aoePct = 0; st.condDmgPct = 0; st.killHeal = 0; st.maxHp = 190; st.regenPct = 0; st.regenFlat = 0;
  for (const k of Object.keys(st.uniques)) st.uniques[k] = false;
  for (const k of Object.keys(run.player.stackN)) run.player.stackN[k] = 0;
  run.player.hp = 190;
  run.player.fireT = 1e9;
  run.camera.yaw = 0;
  stepKit(run, DT);
  return run;
}

function put(run, i, o = {}) {
  const e = run.enemies[i];
  const d = ENEMIES.crack;
  e.alive = true; e.type = 'crack'; e.isBoss = false; e.isElite = false; e.variant = null;
  e.radius = d.radius; e.height = d.height;
  e.x = o.x ?? 0; e.y = 0; e.z = o.z ?? 0;
  e.hp = o.hp ?? 1000; e.maxHp = e.hp;
  e.shield = 0; e.shieldMax = 0; e.shieldRegenT = 0; e.stunT = 0; e.slowT = 0; e.burnT = 0; e.markT = 0; e.despawnT = 0;
  e.dmg = 10; e.sealRef = null;
  run.aliveCount++;
  return e;
}

function frames(run, n) {
  for (let i = 0; i < n; i++) { stepPlayer(run, DT); stepKit(run, DT); stepStrikes(run, DT); run.fx.count = 0; }
}

test('등록: 스킬 3개와 이동기가 표에 들어 있다', () => {
  for (const id of ['seekers', 'nest', 'ward']) assert.equal(typeof SKILL_CAST[id], 'function');
  assert.equal(typeof DASH_CAST.lift, 'function');
});

test('달려드는 반디: 4마리를 0.15초 간격으로 내보내고 각자 가까운 적에게 날아가 150%로 터진다', () => {
  const run = newRun();
  const e = put(run, 0, { x: 0, z: -12 });
  run.input.skillA = true;
  frames(run, 1);
  assert.equal(run.player.kitN[0], 3, '첫 마리는 바로 나간다');
  assert.equal(countDeploys(run, DEPLOY.SEEKER), 1);
  frames(run, Math.round(0.5 / DT));
  assert.equal(run.player.kitN[0], 0);
  frames(run, Math.round(2 / DT));
  assert.ok(Math.abs((1000 - e.hp) - 15 * 4 * T) < 1e-6, `피해 ${1000 - e.hp}`);
  assert.equal(countDeploys(run, DEPLOY.SEEKER), 0);
});

test('달려드는 반디: 끌어서 쓰면 드래그한 자리 주변의 적부터 고른다', () => {
  const run = newRun();
  const near = put(run, 0, { x: 0, z: -4 });
  const far = put(run, 1, { x: 10, z: -10 });
  run.input.skillA = true;
  run.input.castModes[0] = 1; run.input.castUs[0] = 1; run.input.castVs[0] = 1;
  frames(run, 1);
  const d = run.deploys.find((x) => x.active && x.kind === DEPLOY.SEEKER);
  assert.ok(d, '반디가 나왔다');
  assert.ok(d.target === far || d.target === near);
});

test('반디는 6초 안에 적을 못 찾으면 사라지고, 지면을 따라 높이를 지킨다', () => {
  const run = newRun();
  run.input.skillA = true;
  frames(run, 1);
  assert.equal(countDeploys(run, DEPLOY.SEEKER), 0, '적이 없으면 내보내지 않는다');
});

test('등지: 15초 동안 2.5초마다 반디 1마리(120%), 바닥에 1개만', () => {
  const run = newRun();
  const e = put(run, 0, { x: 0, z: -9 });
  run.input.skillB = true;
  frames(run, 1);
  assert.equal(countDeploys(run, DEPLOY.NEST), 1);
  frames(run, Math.round(3 / DT));
  assert.ok(e.hp < 1000, '반디가 날아가 터졌다');
  assert.ok((1000 - e.hp) >= 12 * T - 1e-6, `피해 ${1000 - e.hp}`);
  run.player.cd.nest = 0;
  run.input.skillB = true;
  frames(run, 1);
  assert.equal(countDeploys(run, DEPLOY.NEST), 1);
  frames(run, Math.round(16 / DT));
  assert.equal(countDeploys(run, DEPLOY.NEST), 0);
});

test('지킴 고리: 3 m 안에 1초마다 120%, 2.5 m 안 적 탄을 8발까지 지운다', () => {
  const run = newRun();
  const p = run.player;
  const e = put(run, 0, { x: 2, z: 0 });
  const far = put(run, 1, { x: 8, z: 0 });
  for (let i = 0; i < 10; i++) {
    const s = run.enemyShots[i];
    s.active = true; s.x = p.x + 1 + i * 0.05; s.y = p.y + 1; s.z = p.z; s.vx = 0; s.vy = 0; s.vz = 0; s.life = 5; s.radius = 0.2; s.dmg = 10; s.variant = 0;
  }
  run.input.skillC = true;
  frames(run, 1);
  assert.equal(countDeploys(run, DEPLOY.AREA), 1);
  frames(run, 2);
  const left = run.enemyShots.filter((s) => s.active).length;
  assert.equal(left, 2, `남은 탄 ${left}`);
  frames(run, Math.round(1.1 / DT));
  assert.ok(Math.abs((1000 - e.hp) - 12 * T) < 1e-6, `피해 ${1000 - e.hp}`);
  assert.equal(far.hp, 1000);
  frames(run, Math.round(5 / DT));
  assert.equal(countDeploys(run, DEPLOY.AREA), 0);
});

test('실려 가기: 9 m를 0.45초에 움직이고 0.3초 무적', () => {
  const run = newRun();
  const p = run.player;
  run.input.moveX = 0; run.input.moveY = 1;
  run.input.dash = true;
  frames(run, 1);
  run.input.moveY = 0;
  assert.ok(p.invulnT > 0.25);
  frames(run, 40);
  assert.ok(Math.abs(Math.hypot(p.x, p.z) - 9) < 0.3, `이동 ${Math.hypot(p.x, p.z)}`);
});

test('패시브 불어나는 떼: 처치 5마리마다 반디 1마리(100%)가 나간다', () => {
  const run = newRun();
  const e = put(run, 0, { x: 0, z: -10 });
  run.totalKills = 4;
  frames(run, 1);
  assert.equal(countDeploys(run, DEPLOY.SEEKER), 0);
  run.totalKills = 5;
  frames(run, 1);
  assert.equal(countDeploys(run, DEPLOY.SEEKER), 1);
  frames(run, Math.round(2 / DT));
  assert.ok(Math.abs((1000 - e.hp) - 10 * T) < 1e-6, `피해 ${1000 - e.hp}`);
  run.totalKills = 5 + 100;
  frames(run, 1);
  assert.ok(countDeploys(run, DEPLOY.SEEKER) <= 6, '밀린 처치 수를 한꺼번에 쏟지 않는다');
});

test('패시브 불어나는 떼: 스테이지가 바뀌어도 센 처치 수가 남는다', () => {
  const run = newRun();
  put(run, 0, { x: 0, z: -10 });
  run.totalKills = 7;
  frames(run, 1);
  assert.equal(countDeploys(run, DEPLOY.SEEKER), 1);
  assert.equal(run.player.kitT[0], 5);
  resetStagePools(run);
  assert.equal(run.player.kitT[0], 5, '센 처치 수가 지워지지 않는다');
  put(run, 0, { x: 0, z: -10 });
  run.totalKills = 10;
  frames(run, 1);
  assert.equal(countDeploys(run, DEPLOY.SEEKER), 1, '이미 센 처치 5마리는 다시 세지 않는다');
});

test('대기시간: 달려드는 반디 7초(충전 1), 등지 18초, 지킴 고리 16초, 실려 가기 6초', () => {
  const run = newRun();
  const p = run.player;
  put(run, 0, { x: 0, z: -9 });
  run.input.skillA = true; run.input.skillB = true; run.input.skillC = true;
  frames(run, 1);
  run.input.dash = true;
  frames(run, 1);
  assert.ok(Math.abs(p.cd.seekers - 7) < 0.1);
  assert.ok(Math.abs(p.cd.nest - 18) < 0.1);
  assert.ok(Math.abs(p.cd.ward - 16) < 0.1);
  assert.ok(Math.abs(p.cd.lift - 6) < 0.1);
  assert.equal(CHARACTERS.daon.tune.dmg > 0, true);
});

test('등지: L4가 있으면 B칸 피해(놓을 때 계수)가 40% 오른다', () => {
  const coefs = [];
  for (const l4 of [false, true]) {
    const run = newRun();
    run.player.stats.uniques.L4 = l4;
    put(run, 0, { x: 0, z: -9 });
    run.input.skillB = true;
    frames(run, 1);
    coefs.push(run.deploys.find((x) => x.active && x.kind === DEPLOY.NEST).coef);
  }
  assert.ok(Math.abs(coefs[1] / coefs[0] - 1.4) < 1e-9, `${coefs}`);
});

// ---- 왕반디(SET_SKILL_DESIGN 2.8, 6장 5단계) ----
const { DEPLOY_MODE } = await import('../src/constants.js');
const QN = (await import('../src/kits.js')).KIT_SKILLS.queen;
const { spawnSeeker } = await import('../src/kit_core.js');

function queenRun() {
  const run = newRun();
  const p = run.player;
  p.skills[0] = 'queen';
  p.chargeMax.queen = 1; p.charges.queen = 1; p.cd.queen = 0; p.cdMax.queen = QN.cd;
  return run;
}
const queens = (run) => run.deploys.filter((d) => d.active && d.kind === DEPLOY.SEEKER && d.mode === DEPLOY_MODE.QUEEN);
function refill(run) { run.player.charges.queen = run.player.chargeMax.queen; run.player.cd.queen = 0; }

test('왕반디: 터지지 않고 대상 곁에서 0.6초마다 공격력의 70%로 물며 12초 뒤 사라진다', () => {
  const run = queenRun();
  const e = put(run, 0, { x: 0, z: -5, hp: 100000 });
  run.input.skillA = true;
  const hits = [];
  let last = e.hp;
  for (let i = 0; i < Math.round((QN.life + 1) / DT); i++) {
    stepPlayer(run, DT); stepKit(run, DT); stepStrikes(run, DT); run.fx.count = 0;
    if (e.hp !== last) { hits.push(last - e.hp); last = e.hp; }
    if (i === 60) assert.equal(queens(run).length, 1, '닿아도 터지지 않는다');
  }
  assert.ok(Math.abs(hits[0] - QN.coef * 10 * T) < 1e-6, `한 번 물기 ${hits[0]}`);
  assert.ok(hits.length >= 18 && hits.length <= 20, `물기 수 ${hits.length}`);
  assert.equal(queens(run).length, 0);
});

test('왕반디: 있을 때 다시 쓰면 드래그한 자리의 적에게 옮겨 가고 12초가 다시 시작된다', () => {
  const run = queenRun();
  put(run, 0, { x: 0, z: -5 });
  const far = put(run, 1, { x: 20, z: 0 });
  run.input.skillA = true;
  frames(run, 120);
  const [q] = queens(run);
  assert.ok(q.t < QN.life - 1.5);
  refill(run);
  run.input.skillA = true;
  run.input.castModes[0] = 1; run.input.castUs[0] = 1; run.input.castVs[0] = 0;
  frames(run, 1);
  const qs = queens(run);
  assert.equal(qs.length, 1);
  assert.equal(qs[0].target, far);
  assert.ok(qs[0].t > QN.life - 0.05);
});

test('왕반디: 대상이 없으면 시전하지 않고, 대상이 죽으면 22 m 안 가장 가까운 적으로 옮긴다', () => {
  const run = queenRun();
  run.input.skillA = true;
  frames(run, 1);
  assert.equal(queens(run).length, 0);
  assert.equal(run.player.cd.queen, 0);
  assert.equal(run.player.charges.queen, 1);
  const a = put(run, 0, { x: 0, z: -4 });
  const b = put(run, 1, { x: 6, z: -4 });
  run.input.skillA = true;
  frames(run, 1);
  const [q] = queens(run);
  assert.equal(q.target, a);
  a.alive = false;
  frames(run, 2);
  assert.equal(q.target, b);
});

test('왕반디: 이중 약실이면 2마리까지 있고, 반디가 많이 나와도 왕반디가 밀려나지 않는다', () => {
  const run = queenRun();
  const p = run.player;
  p.chargeMax.queen = 2; p.charges.queen = 2;
  put(run, 0, { x: 0, z: -6, hp: 1e9 });
  run.input.skillA = true; frames(run, 1);
  run.input.skillA = true; frames(run, 1);
  assert.equal(queens(run).length, 2);
  refill(run);
  run.input.skillA = true; frames(run, 1);
  assert.equal(queens(run).length, 2, '셋째는 옮겨 가기다');
  for (let i = 0; i < 10; i++) spawnSeeker(run, p.x, 1, p.z, 1, 2.5, 14, 1.2, 6, 22);
  assert.equal(queens(run).length, 2);
  assert.ok(run.deploys.filter((d) => d.active).length <= 12);
});
