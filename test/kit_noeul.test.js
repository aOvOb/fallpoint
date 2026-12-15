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

// ---- 번개 칼춤(SET_SKILL_DESIGN 2.3, 6장 4단계) ----
const FL = (await import('../src/kits.js')).KIT_SKILLS.flurry;
const { FX: FXC, SLOPE_WALK_MAX } = await import('../src/constants.js');

function flurryRun(layout) {
  const run = newRun();
  run.player.skills[2] = 'flurry';
  if (layout) run.layout = layout;
  return run;
}
// C칸을 누르고 n단계 동안의 번개 칼춤 기록(벤 적 칸 번호 차례)을 모은다
function castFlurry(run, n = 60) {
  const order = [];
  run.input.skillC = true;
  for (let i = 0; i < n; i++) {
    if (i > 0 && run.player.kitT[0] <= 0) break;   // 마무리 뒤의 기본 공격(내려 베기)은 세지 않는다
    stepPlayer(run, DT); stepKit(run, DT);
    for (let k = 0; k < run.fx.count; k++) {
      const f = run.fx.list[k];
      if (f.type !== FXC.FLURRY || f.ref >= FL.hits) continue;
      let idx = -1;
      for (let j = 0; j < run.enemies.length; j++) {
        const e = run.enemies[j];
        if (e.alive && Math.abs(e.x - f.x) < 1e-6 && Math.abs(e.z - f.z) < 1e-6) idx = j;
      }
      if (run.boss.alive && Math.abs(run.boss.x - f.x) < 1e-6 && Math.abs(run.boss.z - f.z) < 1e-6) idx = 'boss';
      order.push(idx);
    }
    run.fx.count = 0;
  }
  return order;
}
// 높이 배치(air_jump.test.js와 같은 꼴). fn(x, z)가 지면 높이
function synthL(fn) {
  const N = 128, CELL = 1.25, STRIDE = N + 1;
  const heights = new Float32Array(STRIDE * STRIDE);
  for (let iz = 0; iz <= N; iz++) for (let ix = 0; ix <= N; ix++) heights[iz * STRIDE + ix] = fn(-80 + ix * CELL, -80 + iz * CELL);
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

test('번개 칼춤: 대상 순서는 벤 횟수, 직전 자리에서의 거리, 칸 번호 순이고 연달아 같은 적을 베지 않는다', () => {
  const run = flurryRun();
  put(run, 0, { x: 0, z: -6 });
  put(run, 1, { x: 0, z: -2 });
  put(run, 2, { x: 4, z: 0 });
  assert.deepEqual(castFlurry(run), [1, 2, 0, 1, 2, 0, 1, 2]);
  const tie = flurryRun();
  put(tie, 5, { x: -3, z: 0 });
  put(tie, 3, { x: 3, z: 0 });
  assert.deepEqual(castFlurry(tie).slice(0, 2), [3, 5], '거리가 같으면 칸 번호가 작은 쪽');
});

test('번개 칼춤: 적이 하나면 그 적을 8번 베고 마무리까지 공격력의 1,336%다. 보스도 후보다', () => {
  for (const who of [0, 'boss']) {
    const run = flurryRun();
    const e = put(run, who, { x: 0, z: -4, hp: 100000 });
    const order = castFlurry(run);
    assert.equal(order.length, 8);
    const want = (FL.coef + 7 * FL.coef * FL.repeatMult + FL.endCoef) * 10 * TD;
    assert.ok(Math.abs((100000 - e.hp) - want) < 1e-6, `${who} 피해 ${100000 - e.hp} != ${want}`);
    assert.ok(Math.abs(want / (10 * TD) - 13.36) < 1e-9);
    assert.ok(e.markT > 4.5, '표식');
  }
});

test('번개 칼춤: 후보가 없으면 시전되지 않고 대기시간도 쓰지 않으며 알림을 0.8초 보인다', () => {
  const run = flurryRun();
  put(run, 0, { x: 0, z: -12 });   // 9 m 밖
  run.input.skillC = true;
  stepPlayer(run, DT);
  let toast = null;
  for (let k = 0; k < run.fx.count; k++) if (run.fx.list[k].type === FXC.TOAST) toast = run.fx.list[k];
  assert.equal(run.player.cd.flurry, 0);
  assert.equal(run.player.kitT[0], 0);
  assert.equal(run.player.holdT, 0);
  assert.ok(toast && toast.ref === '가까운 적이 없습니다' && toast.b === 0.8);
});

test('번개 칼춤: 발밑 지면 높이 차가 2.5 m를 넘는 단의 적은 후보가 아니다', () => {
  const L = synthL((x) => (x >= 3 ? 3.5 : 0));
  const run = flurryRun(L);
  const hi = put(run, 0, { x: 6, z: 0 });
  hi.y = 3.5;
  const lo = put(run, 1, { x: -4, z: 0 });
  const order = castFlurry(run);
  assert.ok(order.length === 8 && order.every((i) => i === 1), `순서 ${order}`);
  assert.equal(hi.hp, 1000);
  assert.ok(lo.hp < 1000);
});

test('번개 칼춤: 끝 위치 후보가 가파른 면이면 앞서 쓸 수 있던 자리에 서고, 한 번도 없으면 제자리에 선다', () => {
  // (3.75, 0) 꼭짓점만 1.5 m 솟은 혹. 둘레 칸이 가파르다. 적 B(6, 0)의 끝 위치 후보(3.9, 0)가 그 칸이다
  const bump = (x, z) => (Math.abs(x - 3.75) < 0.01 && Math.abs(z) < 0.01 ? 1.5 : 0);
  const run = flurryRun(synthL(bump));
  put(run, 0, { x: 0, z: -4 });
  put(run, 1, { x: 6, z: 0, height: 5 });
  const order = castFlurry(run);
  assert.deepEqual(order, [0, 1, 0, 1, 0, 1, 0, 1]);
  const p = run.player;
  assert.ok(Math.abs(p.x) < 1e-4 && Math.abs(p.z - (-4 + 0.6 + 1.5)) < 1e-4, `끝 위치 ${p.x}, ${p.z}`);
  assert.ok(p.onGround && p.holdT === 0);
  const solo = flurryRun(synthL(bump));
  put(solo, 1, { x: 6, z: 0, height: 5 });
  solo.player.x = 0; solo.player.z = 0;
  castFlurry(solo);
  assert.ok(Math.abs(solo.player.x) < 1e-9 && Math.abs(solo.player.z) < 1e-9, '쓸 수 있던 자리가 없으면 제자리');
});

test('번개 칼춤: 0.8초 동안 몸은 시전한 자리에 그대로 있고 피해를 받지 않으며, 끝나면 땅에 서고 다음 베기가 내려 베기다', () => {
  const run = flurryRun();
  const p = run.player;
  put(run, 0, { x: 0, z: -5, hp: 100000 });
  p.y = 3; p.onGround = false;   // 공중에서 시전
  run.input.skillC = true;
  stepPlayer(run, DT); stepKit(run, DT);   // 시전 단계는 스킬 입력보다 이동과 중력이 먼저다
  const hx = p.x, hy = p.y;
  assert.ok(p.kitT[0] > 0 && hy > 2.9);
  for (let i = 0; i < 55; i++) {
    run.input.moveX = 1;
    run.input.jump = true;
    assert.equal(damagePlayer(run, 50, null, 0), 0, `단계 ${i} 피해`);
    stepPlayer(run, DT); stepKit(run, DT);
    run.fx.count = 0;
    if (p.kitT[0] <= 0) break;
    if (p.kitT[0] > 0) assert.ok(p.x === hx && p.y === hy, `몸이 움직였다 ${p.x} ${p.y}`);
  }
  assert.equal(p.hp, 240);
  assert.equal(p.kitT[0], 0);
  assert.ok(p.onGround && p.y === 0, '끝 위치 지면에 선다');
  assert.ok(Math.abs(p.z - (-5 + 0.6 + 1.5)) < 1e-4, `끝 위치 ${p.z}`);
  assert.equal(p.comboN, 2);
  assert.ok(p.invulnT > 0 && p.invulnT <= FL.tail + 1e-6, '마무리 뒤 0.3초까지 무적');
});

test('번개 칼춤: 같은 입력 두 번의 결과가 같다(난수를 쓰지 않는다)', () => {
  const once = () => {
    const run = flurryRun();
    for (let i = 0; i < 6; i++) put(run, i, { x: Math.cos(i * 1.3) * (2 + i), z: Math.sin(i * 1.3) * (2 + i), hp: 50 + i * 30 });
    const order = castFlurry(run);
    return JSON.stringify([order, run.player.x, run.player.z, run.enemies.slice(0, 6).map((e) => [e.alive, e.hp])]);
  };
  assert.equal(once(), once());
});

test('번개 걸음 세트: 4부위면 칼춤 칸이 번개 칼춤으로 바뀌고, 2부위면 칼춤 그대로 피해 +40%다', async () => {
  const save = createDefaultSave();
  for (const slot of ['head', 'body', 'legs', 'core']) {
    const it = { id: 'fl-' + slot, slot, weaponType: null, weaponClass: null, rarity: 5, ilvl: 5, affixes: [], uniqueId: null, setId: 'flash', enh: 0, rerollIndex: null, rerollCount: 0, locked: false, copy: false };
    save.stash.push(it);
    save.equipped[slot] = it.id;
  }
  const r4 = beginRun(save, getMode('normal'), 1, 11, createInputState(), 'noeul');
  assert.deepEqual(r4.player.skills, ['cleave', 'burst', 'flurry']);
  assert.ok(Math.abs(r4.player.cdMax.flurry - 12 * 0.8) < 1e-9);
  save.equipped.legs = null; save.equipped.core = null;
  const r2 = beginRun(save, getMode('normal'), 1, 11, createInputState(), 'noeul');
  assert.deepEqual(r2.player.skills, ['cleave', 'burst', 'whirl']);
  // 2부위 칼춤 피해: 0.2초 한 번 베기가 90% x 1.4
  const st = r2.player.stats;
  st.atk = 10; st.critChance = 0; st.skillDmgPct = 0; st.condDmgPct = 0; st.eliteDmgPct = 0; st.aoePct = 0;
  r2.player.fireT = 1e9;
  for (const k of Object.keys(r2.player.stackN)) r2.player.stackN[k] = 0;
  const e = put(r2, 0, { x: 0, z: -2, hp: 100000 });
  r2.input.skillC = true;
  frames(r2, 13);
  assert.ok(Math.abs((100000 - e.hp) - 0.9 * 1.4 * 10 * TD) < 1e-6, `피해 ${100000 - e.hp}`);
});
