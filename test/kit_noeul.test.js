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
import { dropBoost, damagePlayer } from '../src/combat.js';
import { BOOSTS } from '../src/data.js';
import { CHARACTERS } from '../src/kits.js';
import '../src/kit_noeul.js';

const DT = SIM_DT;
const TD = CHARACTERS.noeul.tune.dmg;   // 패시브 갱신 뒤에 나는 피해(칼춤)에는 인양사 피해 배수가 붙는다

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

test('가르기: 13 m를 내달리고 길 위 적에게 380%와 표식을 주며, 달리는 동안 무적이다', () => {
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
  frames(run, 40);
  assert.ok(Math.abs(Math.hypot(p.x, p.z) - 13) < 0.2, `이동 ${Math.hypot(p.x, p.z)}`);
  assert.equal(p.charges.cleave, 0);
  assert.equal(p.comboN, 2, '가르기 뒤 다음 베기는 3타다');
});

test('가르기: 끌어서 시전하면 드래그한 방향으로 간다', () => {
  const run = newRun();
  const p = run.player;
  run.input.skillA = true;
  run.input.castModes[0] = 1; run.input.castUs[0] = 1; run.input.castVs[0] = 0;   // 오른쪽
  frames(run, 40);
  assert.ok(p.x > 12 && Math.abs(p.z) < 0.5, `위치 ${p.x}, ${p.z}`);
});

test('스침: 9 m를 움직이고 지나친 적에게 표식을 붙이며 충전 2에서 시작한다', () => {
  const run = newRun();
  const p = run.player;
  assert.equal(p.chargeMax.flit, 2);
  assert.equal(p.charges.flit, 2);
  const e = put(run, 0, { x: 0.3, z: -7 });
  const miss = put(run, 1, { x: 4, z: -3 });
  run.input.moveX = 0; run.input.moveY = 1;
  run.input.dash = true;
  frames(run, 1);
  assert.equal(e.hp, 1000, '스침은 피해를 주지 않는다');
  run.input.moveY = 0;
  frames(run, 40);
  assert.ok(Math.abs(Math.hypot(p.x, p.z) - 9) < 0.2, `이동 ${Math.hypot(p.x, p.z)}`);
  assert.ok(e.markT > 4);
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

test('표식 터뜨리기: 회복은 최대 체력의 15%에서 멈추고 표식이 없으면 주변 4 m를 260%로 벤다', () => {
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

test('칼춤: 1.2초 동안 무적으로 0.2초마다 90%씩 5번, 끝에 반경 5 m를 300%로 베고 표식을 붙인다', () => {
  const run = newRun();
  const p = run.player;
  const e = put(run, 0, { x: 2, z: 0 });
  const outer = put(run, 1, { x: 5.2, z: 0 });   // 베기 4 m(적 반지름 더함) 밖, 마무리 5 m 안
  run.input.skillC = true;
  frames(run, 1);
  assert.ok(p.kitT[0] > 1.1);
  assert.ok(p.invulnT > 1.1, '지속 시간만큼 무적');
  frames(run, Math.round(1.0 / DT));
  assert.ok(Math.abs((1000 - e.hp) - 10 * 0.9 * 5 * TD) < 1e-6, `베기 피해 ${1000 - e.hp}`);
  assert.equal(outer.hp, 1000);
  frames(run, Math.round(0.3 / DT));
  assert.ok(Math.abs((1000 - e.hp) - 10 * (0.9 * 5 + 3.0) * TD) < 1e-6, `합 ${1000 - e.hp}`);
  assert.ok(Math.abs((1000 - outer.hp) - 30 * TD) < 1e-6);
  assert.ok(e.markT > 4.5 && outer.markT > 4.5);
  assert.equal(p.kitT[0], 0);
});

test('칼춤: 무적이라 피해를 받지 않고, 막은 공격 하나마다 마무리 피해가 20% 오른다(최대 60%)', () => {
  const run = newRun();
  const p = run.player;
  const e = put(run, 0, { x: 2, z: 0, hp: 1e6 });
  run.input.skillC = true;
  frames(run, 1);
  const hp0 = p.hp;
  for (let i = 0; i < 5; i++) damagePlayer(run, 50, null, null);
  p.invulnT = 0.01;   // 불사 심지 등이 무적을 짧게 덮어써도
  frames(run, 2);
  assert.ok(p.invulnT > 1, `무적 유지 ${p.invulnT}`);
  assert.equal(p.hp, hp0);
  frames(run, Math.round(1.3 / DT));
  assert.ok(Math.abs((1e6 - e.hp) - 10 * (0.9 * 5 + 3.0 * 1.6) * TD) < 1e-6, `합 ${1e6 - e.hp}`);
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
  assert.ok(Math.abs(run2.player.invulnT - (0.31 - DT)) < 0.02, `가르기 무적 ${run2.player.invulnT}`);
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

test('근접 기본 공격: 지면 높이 차가 2.5 m를 넘는 단의 적은 맞지 않고 떠 있는 적은 맞는다', () => {
  const run = newRun();
  const p = run.player;
  p.fireT = 0;
  const e = put(run, 0, { x: 0, z: -2 });
  p.y = 5; p.onGround = false;   // 배치가 없으면 지면은 0이다(공중이면 이동 단계가 지면에 붙이지 않는다)
  frames(run, 2);
  assert.equal(e.hp, 1000, '5 m 위에서는 닿지 않는다');
  assert.equal(p.target, null);
  p.y = 1; p.onGround = false; p.vy = 0; p.fireT = 0; p.retargetT = 0;
  frames(run, 2);
  assert.ok(e.hp < 1000, '1 m 차이는 닿는다');
  const f = put(run, 1, { x: 0, z: 2 });
  f.y = 4;   // 발밑 지면은 0이고 몸만 떠 있다
  p.y = 0; p.onGround = true; p.fireT = 0; p.retargetT = 0; e.alive = false;
  frames(run, 2);
  assert.ok(f.hp < 1000, '떠 있는 적은 닿는다');
});

test('낙하 증폭기는 내리꽂기가 없는 인양사에게 나오지 않는다', () => {
  const run = newRun();
  let amp = 0;
  for (let i = 0; i < 400; i++) {
    dropBoost(run, 'chest', 0, 0, 1, 'plain', null);
    for (const d of run.drops) { if (d.active) { if (d.item === BOOSTS.amp.item) amp++; d.active = false; d.item = null; } }
  }
  assert.equal(amp, 0);
});

test('근접 인양사의 보조 무장은 조준 대상이 없어도 7 m 안의 적에게 나가고, 7 m 밖이면 나가지 않는다', () => {
  const run = newRun();
  const p = run.player;
  p.stackN.rifle = 3;
  put(run, 0, { x: 0, z: -5.5, hp: 1e6 });
  const hp0 = run.enemies[0].hp;
  frames(run, 30);
  assert.ok(run.enemies[0].hp < hp0, '5.5 m라 베기는 닿지 않지만 잔베기가 나간다');
  const far = newRun();
  far.player.stackN.rifle = 3;
  put(far, 0, { x: 0, z: -12, hp: 1e6 });
  frames(far, 60);
  assert.equal(far.enemies[0].hp, 1e6, '12 m 밖이면 나가지 않는다');
  assert.equal(far.player.sideT[0], 0, '타이머는 0에서 기다린다');
});

test('근접 기본 공격: 사거리 밖 7 m 안의 대상에게는 내디뎌 벤다', () => {
  const run = newRun();
  const p = run.player;
  p.fireT = 0;
  const e = put(run, 0, { x: 0, z: -6 });
  frames(run, 1);
  assert.equal(e.hp, 1000, '내딛는 중에는 아직 베지 않는다');
  assert.ok(p.lunged && p.dashT > 0);
  frames(run, 8);
  assert.ok(e.hp < 1000, '내디딘 뒤 벤다');
  assert.ok(p.z < -1.5, `내디딘 거리 ${-p.z}`);
  assert.equal(p.invulnT, 0, '내딛기는 무적이 아니다');
});
