import test from 'node:test';
import assert from 'node:assert/strict';
import { createInputState } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { getMode } from '../src/modes.js';
import { beginRun } from '../src/runlogic.js';
import { ENEMIES } from '../src/data.js';
import { SIM_DT } from '../src/constants.js';
import { stepPlayer, SKILL_CAST, DASH_CAST } from '../src/player.js';
import { stepKit } from '../src/kit_core.js';
import '../src/kit_noeul.js';

const DT = SIM_DT;

function newRun() {
  const run = beginRun(createDefaultSave(), getMode('normal'), 1, 11, createInputState(), 'noeul');
  const st = run.player.stats;
  st.atk = 10; st.dr = 0; st.critChance = 0; st.critDamage = 1.5; st.skillDmgPct = 0; st.procDmgPct = 0;
  st.eliteDmgPct = 0; st.aoePct = 0; st.condDmgPct = 0; st.killHeal = 0; st.maxHp = 240; st.regenPct = 0; st.regenFlat = 0;
  for (const k of Object.keys(st.uniques)) st.uniques[k] = false;
  for (const k of Object.keys(run.player.stackN)) run.player.stackN[k] = 0;
  run.player.hp = 240;
  run.player.fireT = 1e9;   // 기본 공격은 끈다(스킬만 잰다)
  run.camera.yaw = 0;
  return run;
}

function put(run, i, o = {}) {
  const e = i === 'boss' ? run.boss : run.enemies[i];
  const d = ENEMIES.crack;
  e.alive = true; e.type = 'crack'; e.isBoss = i === 'boss'; e.isElite = false; e.variant = null;
  e.radius = o.radius ?? d.radius; e.height = o.height ?? d.height;
  e.x = o.x ?? 0; e.y = 0; e.z = o.z ?? 0;
  e.hp = o.hp ?? 1000; e.maxHp = e.hp;
  e.shield = 0; e.shieldMax = 0; e.shieldRegenT = 0; e.stunT = 0; e.slowT = 0; e.burnT = 0; e.markT = 0; e.despawnT = 0;
  e.dmg = 10; e.sealRef = null;
  if (i !== 'boss') run.aliveCount++;
  return e;
}

// 입력을 누르고 단계를 n번 돈다(stepPlayer, stepKit)
function frames(run, n) {
  for (let i = 0; i < n; i++) { stepPlayer(run, DT); stepKit(run, DT); run.fx.count = 0; }
}

test('등록: 스킬 3개와 이동기가 표에 들어 있다', () => {
  for (const id of ['cleave', 'burst', 'whirl']) assert.equal(typeof SKILL_CAST[id], 'function');
  assert.equal(typeof DASH_CAST.flit, 'function');
});

test('가르기: 9 m를 내달리고 길 위 적에게 380%와 표식을 주며, 달리는 동안 무적이다', () => {
  const run = newRun();
  const p = run.player;
  const on = put(run, 0, { x: 0.5, z: -4 });
  const off = put(run, 1, { x: 3, z: -4 });
  run.input.skillA = true;
  frames(run, 1);
  assert.ok(Math.abs((1000 - on.hp) - 10 * 3.8) < 1e-6, `피해 ${1000 - on.hp}`);
  assert.ok(on.markT > 4.9);
  assert.equal(off.hp, 1000);
  assert.equal(off.markT, 0);
  assert.ok(p.invulnT > 0);
  frames(run, 20);
  assert.ok(Math.abs(Math.hypot(p.x, p.z) - 9) < 0.2, `이동 ${Math.hypot(p.x, p.z)}`);
  assert.equal(p.charges.cleave, 0);
});

test('가르기: 끌어서 시전하면 끈 방향으로 간다', () => {
  const run = newRun();
  const p = run.player;
  run.input.skillA = true;
  run.input.castModes[0] = 1; run.input.castUs[0] = 1; run.input.castVs[0] = 0;   // 오른쪽
  frames(run, 20);
  assert.ok(p.x > 8 && Math.abs(p.z) < 0.5, `위치 ${p.x}, ${p.z}`);
});

test('스침: 6 m를 움직이고 지나친 적에게 표식을 붙이며 충전 2에서 시작한다', () => {
  const run = newRun();
  const p = run.player;
  assert.equal(p.chargeMax.flit, 2);
  assert.equal(p.charges.flit, 2);
  const e = put(run, 0, { x: 0.3, z: -3 });
  const miss = put(run, 1, { x: 4, z: -3 });
  run.input.moveX = 0; run.input.moveY = 1;
  run.input.dash = true;
  frames(run, 1);
  run.input.moveY = 0;
  frames(run, 14);
  assert.ok(Math.abs(Math.hypot(p.x, p.z) - 6) < 0.2, `이동 ${Math.hypot(p.x, p.z)}`);
  assert.ok(e.markT > 4.5);
  assert.equal(e.hp, 1000, '스침은 피해를 주지 않는다');
  assert.equal(miss.markT, 0);
  assert.equal(p.charges.flit, 1);
});

test('표식 터뜨리기: 표식 붙은 적에게만 520%, 한 마리당 3%(최대 15%) 회복, 표식이 사라진다', () => {
  const run = newRun();
  const p = run.player;
  p.hp = 100;
  const a = put(run, 0, { x: 5, z: 0 }); a.markT = 3;
  const b = put(run, 1, { x: -8, z: 8 }); b.markT = 3;
  const c = put(run, 2, { x: 2, z: 2 });
  const far = put(run, 3, { x: 40, z: 0 }); far.markT = 3;
  run.input.skillB = true;
  frames(run, 1);
  assert.ok(Math.abs((1000 - a.hp) - 52) < 1e-6);
  assert.ok(Math.abs((1000 - b.hp) - 52) < 1e-6);
  assert.equal(c.hp, 1000);
  assert.equal(far.hp, 1000);
  assert.equal(a.markT, 0);
  assert.ok(Math.abs(p.hp - (100 + p.stats.maxHp * 0.06)) < 1e-6, `체력 ${p.hp}`);
});

test('표식 터뜨리기: 회복은 최대 체력의 15%에서 멈추고 표식이 없으면 둘레 4 m를 260%로 벤다', () => {
  const run = newRun();
  const p = run.player;
  p.hp = 10;
  for (let i = 0; i < 8; i++) { const e = put(run, i, { x: i * 2 - 7, z: 3 }); e.markT = 3; }
  run.input.skillB = true;
  frames(run, 1);
  assert.ok(Math.abs(p.hp - (10 + p.stats.maxHp * 0.15)) < 1e-6, `체력 ${p.hp}`);
  const run2 = newRun();
  const near = put(run2, 0, { x: 3, z: 0 });
  const away = put(run2, 1, { x: 6, z: 0 });
  run2.input.skillB = true;
  frames(run2, 1);
  assert.ok(Math.abs((1000 - near.hp) - 26) < 1e-6);
  assert.equal(away.hp, 1000);
});

test('표식 터뜨리기: L4가 있으면 B칸 피해가 40% 오른다', () => {
  const run = newRun();
  run.player.stats.uniques.L4 = true;
  const a = put(run, 0, { x: 5, z: 0 }); a.markT = 3;
  run.input.skillB = true;
  frames(run, 1);
  assert.ok(Math.abs((1000 - a.hp) - 52 * 1.4) < 1e-6);
});

test('칼춤: 1.6초 동안 0.2초마다 90%씩 모두 8번, 받는 피해 40% 감소, 끝나면 풀린다', () => {
  const run = newRun();
  const p = run.player;
  const e = put(run, 0, { x: 2, z: 0 });
  run.input.skillC = true;
  frames(run, 1);
  assert.ok(p.kitT[0] > 1.5);
  frames(run, Math.round(1.7 / DT));
  assert.ok(Math.abs((1000 - e.hp) - 10 * 0.9 * 8) < 1e-6, `피해 ${1000 - e.hp}`);
  assert.equal(p.kitT[0], 0);
  frames(run, 1);
  assert.equal(p.kitDmgTaken, 0.8, '맞붙기만 남는다');
  put(run, 1, { x: 40, z: 0 });
  run.input.skillC = false;
});

test('칼춤 중에는 받는 피해가 맞붙기와 겹쳐 줄어든다', () => {
  const run = newRun();
  const p = run.player;
  put(run, 0, { x: 2, z: 0, hp: 1e9 });
  p.cd.whirl = 0;
  run.input.skillC = true;
  frames(run, 2);
  assert.ok(Math.abs(p.kitDmgTaken - 0.8 * 0.6) < 1e-9, `${p.kitDmgTaken}`);
});

test('대기시간: 가르기는 충전 1이고 5초, 표식 터뜨리기는 10초, 칼춤은 12초다', () => {
  const run = newRun();
  const p = run.player;
  assert.equal(p.chargeMax.cleave, 1);
  run.input.skillA = true; run.input.skillB = true; run.input.skillC = true;
  frames(run, 1);
  assert.ok(Math.abs(p.cd.cleave - 5) < 0.05);
  assert.ok(Math.abs(p.cd.burst - 10) < 0.05);
  assert.ok(Math.abs(p.cd.whirl - 12) < 0.05);
});

test('잔상 카드: 스침의 무적이 늘고, 가르기는 늘지 않는다', () => {
  const run = newRun();
  const p = run.player;
  p.stats.dashInvulnBonus = 0.2;
  run.input.moveX = 0; run.input.moveY = 1;
  run.input.dash = true;
  frames(run, 1);
  assert.ok(Math.abs(p.invulnT - (0.25 + 0.2 - DT)) < 0.02, `스침 무적 ${p.invulnT}`);
  const run2 = newRun();
  run2.player.stats.dashInvulnBonus = 0.2;
  run2.input.skillA = true;
  frames(run2, 1);
  assert.ok(Math.abs(run2.player.invulnT - (0.25 - DT)) < 0.02, `가르기 무적 ${run2.player.invulnT}`);
});

test('가르기는 이동기가 아니므로 onDash를 내지 않고 스침은 낸다', () => {
  const run = newRun();
  let n = 0;
  run.effects.onDash.push(() => { n++; });
  run.input.skillA = true;
  frames(run, 1);
  assert.equal(n, 0);
  frames(run, 20);
  run.input.moveX = 0; run.input.moveY = 1;
  run.input.dash = true;
  frames(run, 1);
  assert.equal(n, 1);
});
