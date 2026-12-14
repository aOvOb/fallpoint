import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInputState } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { beginRun } from '../src/runlogic.js';
import { ENEMIES, SIDEARMS } from '../src/data.js';
import { FX, SIM_DT } from '../src/constants.js';
import { stepSidearms, sidearmCoef, sidearmTier, sidearmReady } from '../src/sidearm.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);
const IDS = ['rifle', 'shotgun', 'rail', 'arc'];

function fakeMode() {
  return {
    id: 'fakeA', name: '가짜', showDepth: false, hasClearReward: true, unlocksTier: true,
    canEnter: () => true, stageIndexFor: (d) => d - 1, isFinalDepth: () => false,
    depthQBonus: () => 0, eliteCap: () => 0.35, spawnWeights: () => null, bossEnhanced: () => false,
    bossDrops: () => 2, bossRelic: () => false, onDepthComplete: () => ({ recordUpdated: false, rewards: [] }), previewNext: () => null,
  };
}

// 쌓임은 모두 0으로 시작한다. 배치(layout)가 없어 지면 높이는 0이다.
function newRun() {
  const run = beginRun(createDefaultSave(), fakeMode(), 1, 11, createInputState());
  const st = run.player.stats;
  st.atk = 10; st.critChance = 0; st.critDamage = 1.5;
  st.skillDmgPct = 0; st.procDmgPct = 0; st.eliteDmgPct = 0; st.aoePct = 0; st.condDmgPct = 0; st.killHeal = 0;
  for (const k of Object.keys(st.uniques)) st.uniques[k] = false;
  const p = run.player;
  for (const id of IDS) p.stackN[id] = 0;
  p.sideT.fill(0);
  p.hp = 200; p.x = 0; p.y = 0; p.z = 0;
  run.camera.yaw = 0;
  return run;
}

function put(run, i, o = {}) {
  const e = run.enemies[i];
  const d = ENEMIES.crack;
  e.alive = true; e.type = 'crack'; e.isBoss = !!o.boss; e.isElite = false; e.variant = null;
  e.radius = d.radius; e.height = d.height;
  e.x = o.x ?? 0; e.y = 0; e.z = o.z ?? -10;
  e.hp = o.hp ?? 1000; e.maxHp = e.hp;
  e.shield = 0; e.shieldMax = 0; e.shieldRegenT = 0; e.stunT = 0; e.burnT = 0; e.despawnT = 0;
  e.dmg = 10; e.sealRef = null;
  run.aliveCount++;
  return e;
}

function fxCount(run, type, ref) {
  let n = 0;
  for (let i = 0; i < run.fx.count; i++) {
    const r = run.fx.list[i];
    if (r.type === type && (ref === undefined || r.ref === ref)) n++;
  }
  return n;
}

const lost = (e) => e.maxHp - e.hp;

test('계수와 단계: c1 x (1 + 0.2 x (n - 1)), 단계는 3과 6에서 오른다', () => {
  near(sidearmCoef('rifle', 1), 0.30);
  near(sidearmCoef('rifle', 3), 0.42);
  near(sidearmCoef('shotgun', 6), 1.2);
  near(sidearmCoef('rail', 10), 0.8 * 2.8);
  near(sidearmCoef('arc', 3), 0.56);
  assert.deepEqual([1, 2, 3, 5, 6, 9].map(sidearmTier), [0, 0, 1, 1, 2, 2]);
});

test('쌓임이 0이면 아무것도 쏘지 않는다', () => {
  const run = newRun();
  const t = put(run, 0);
  stepSidearms(run, SIM_DT, t);
  assert.equal(run.fx.count, 0);
  assert.equal(lost(t), 0);
});

test('sidearmReady: 쏠 칸이 있을 때만 참이다(쌓임 0이거나 타이머가 남았으면 거짓)', () => {
  const run = newRun();
  const p = run.player;
  assert.equal(sidearmReady(p, SIM_DT), false, '쌓임 0');
  p.stackN.rail = 1;
  p.sideT[2] = 1;
  assert.equal(sidearmReady(p, SIM_DT), false, '타이머가 남았다');
  p.sideT[2] = SIM_DT * 0.5;
  assert.equal(sidearmReady(p, SIM_DT), true, '이번 프레임에 0이 된다');
  p.sideT[2] = 0;
  assert.equal(sidearmReady(p, SIM_DT), true);
});

test('대상이 없으면 안 쏘고 타이머는 0에서 기다렸다가 대상이 생기면 바로 쏜다', () => {
  const run = newRun();
  const p = run.player;
  p.stackN.shotgun = 1;
  p.sideT[1] = 0.5;
  for (let i = 0; i < 90; i++) stepSidearms(run, SIM_DT, null);
  assert.equal(run.fx.count, 0);
  assert.equal(p.sideT[1], 0);
  const t = put(run, 0);
  stepSidearms(run, SIM_DT, t);
  assert.equal(fxCount(run, FX.SIDE_BURST), 1);
  near(p.sideT[1], SIDEARMS.shotgun.period);
});

test('종류별 주기: 10초 동안 갈래탄 9번(1.2초), 파편 작렬 5번(2.4초), 관통 섬광 4번(3.0초), 연쇄 방전 5번(2.0초)', () => {
  const counts = [];
  for (const id of IDS) {
    const run = newRun();
    run.player.stackN[id] = 1;
    const t = put(run, 0, { hp: 1e9 });
    let n = 0;
    for (let i = 0; i < 600; i++) {
      stepSidearms(run, SIM_DT, t);
      n += fxCount(run, FX.SIDE_HIT, id);
      run.fx.count = 0;
    }
    counts.push(n);
  }
  assert.deepEqual(counts, [9, 5, 4, 5]);
});

test('한 단계에 1종만 쏜다. 나머지는 다음 단계로 밀린다', () => {
  const run = newRun();
  const p = run.player;
  for (const id of IDS) p.stackN[id] = 1;
  const t = put(run, 0, { hp: 1e9 });
  stepSidearms(run, SIM_DT, t);
  let kinds = 0;
  for (const id of IDS) if (fxCount(run, FX.SIDE_HIT, id) > 0) kinds++;
  assert.equal(kinds, 1);
  run.fx.count = 0;
  stepSidearms(run, SIM_DT, t);
  kinds = 0;
  for (const id of IDS) if (fxCount(run, FX.SIDE_HIT, id) > 0) kinds++;
  assert.equal(kinds, 1);
});

test('갈래탄: 둘레 8 m 안 다른 적 2, 3, 4명에게 한 발씩. 주 대상은 맞히지 않는다', () => {
  for (const [n, want] of [[1, 2], [3, 3], [6, 4]]) {
    const run = newRun();
    run.player.stackN.rifle = n;
    const main = put(run, 0, { x: 0, z: -10 });
    const others = [];
    for (let i = 1; i <= 6; i++) others.push(put(run, i, { x: i, z: -10 }));
    const far = put(run, 7, { x: 9.5, z: -10 });   // 8 m 밖
    stepSidearms(run, SIM_DT, main);
    const hit = others.filter((e) => lost(e) > 0);
    assert.equal(hit.length, want);
    for (let k = 0; k < want; k++) assert.ok(lost(others[k]) > 0, '가까운 순으로 맞는다');
    assert.equal(lost(main), 0);
    assert.equal(lost(far), 0);
    near(lost(others[0]), 10 * sidearmCoef('rifle', n), 1e-6);
    assert.equal(fxCount(run, FX.SIDE_BEAM, 'rifle'), want);
  }
});

test('갈래탄: 다른 적이 없으면 주 대상에게 한 발', () => {
  const run = newRun();
  run.player.stackN.rifle = 6;
  const main = put(run, 0);
  stepSidearms(run, SIM_DT, main);
  near(lost(main), 10 * sidearmCoef('rifle', 6));
  assert.equal(fxCount(run, FX.SIDE_BEAM, 'rifle'), 1);
});

test('파편 작렬: 주 대상 자리 반경 3, 3.5, 4 m. 폭발 반경 옵션(A10)이 곱해진다', () => {
  const edge = (r) => r;
  for (const [n, r] of [[1, 3], [3, 3.5], [6, 4]]) {
    const run = newRun();
    run.player.stackN.shotgun = n;
    const main = put(run, 0, { x: 0, z: -10 });
    const inside = put(run, 1, { x: edge(r) - 0.5, z: -10 });   // 반경 안(적 반지름이 더해진다)
    const outside = put(run, 2, { x: r + 1.5, z: -10 });
    stepSidearms(run, SIM_DT, main);
    assert.ok(lost(inside) > 0, `n ${n} 안쪽`);
    assert.equal(lost(outside), 0, `n ${n} 바깥쪽`);
    near(lost(main), 10 * sidearmCoef('shotgun', n));
    const burst = run.fx.list.find((f) => f.type === FX.SIDE_BURST);
    near(burst.a, r);
  }
  const run = newRun();
  run.player.stackN.shotgun = 1;
  run.player.stats.aoePct = 50;
  const main = put(run, 0);
  const wide = put(run, 1, { x: 4, z: -10 });   // 기본 반경 3 + 0.6이면 밖, 4.5 + 0.6이면 안
  stepSidearms(run, SIM_DT, main);
  assert.ok(lost(wide) > 0);
});

test('관통 섬광: 직선 위 모든 적을 맞히고, 쌓임 3부터 경직(보스 제외), 옆의 적은 안 맞는다', () => {
  for (const [n, stun] of [[1, 0], [3, 0.3], [6, 0.5]]) {
    const run = newRun();
    run.player.stackN.rail = n;
    // 총구가 높아 가까운 적은 광선 위쪽을 지난다. 대상을 멀리 두어 기울기를 줄인다.
    const a = put(run, 0, { z: -30 });
    const b = put(run, 1, { z: -10 });
    const boss = put(run, 2, { z: -38, boss: true });
    const side = put(run, 3, { x: 6, z: -12 });
    stepSidearms(run, SIM_DT, a);
    for (const e of [a, b, boss]) near(lost(e), 10 * sidearmCoef('rail', n));
    assert.equal(lost(side), 0);
    near(a.stunT, stun);
    near(b.stunT, stun);
    assert.equal(boss.stunT, 0);
    assert.equal(fxCount(run, FX.SIDE_BEAM, 'rail'), 1);
  }
});

test('연쇄 방전: 주 대상을 맞히고 8 m 안 안 맞은 가까운 적으로 2, 3, 4번 튄다. 같은 적을 두 번 맞히지 않는다', () => {
  for (const [n, jumps] of [[1, 2], [3, 3], [6, 4]]) {
    const run = newRun();
    run.player.stackN.arc = n;
    const chain = [];
    for (let i = 0; i < 7; i++) chain.push(put(run, i, { x: 0, z: -10 - i * 5 }));
    stepSidearms(run, SIM_DT, chain[0]);
    const hit = chain.filter((e) => lost(e) > 0);
    assert.equal(hit.length, 1 + jumps);
    for (let i = 0; i <= jumps; i++) near(lost(chain[i]), 10 * sidearmCoef('arc', n));
    assert.equal(fxCount(run, FX.SIDE_BEAM, 'arc'), jumps + 1);   // 총구에서 주 대상까지 한 줄과 튄 줄
  }
  const run = newRun();
  run.player.stackN.arc = 6;
  const a = put(run, 0, { z: -10 });
  const far = put(run, 1, { z: -30 });
  stepSidearms(run, SIM_DT, a);
  assert.equal(lost(a) > 0, true);
  assert.equal(lost(far), 0);
});

test('onHit은 부르지 않고, 처치하면 onKill을 부른다', () => {
  const run = newRun();
  let hits = 0, kills = 0;
  run.effects.onHit.push(() => { hits++; });
  run.effects.onKill.push(() => { kills++; });
  run.player.stackN.shotgun = 1;
  const t = put(run, 0, { hp: 1000 });
  stepSidearms(run, SIM_DT, t);
  assert.equal(hits, 0);
  assert.equal(kills, 0);
  run.player.sideT[1] = 0;
  t.hp = 1;
  stepSidearms(run, SIM_DT, t);
  assert.equal(t.alive, false);
  assert.equal(kills, 1);
  assert.equal(hits, 0);
});

test('발동 효과 피해(A9)와 정예 피해(A8)가 적용되고 스킬 피해(A6)는 적용되지 않는다. 누적 피해가 sideDmg에 쌓인다', () => {
  const run = newRun();
  const st = run.player.stats;
  st.procDmgPct = 50; st.skillDmgPct = 100;
  run.player.stackN.rifle = 1;
  const t = put(run, 0);
  stepSidearms(run, SIM_DT, t);
  near(lost(t), 10 * 0.3 * 1.5);
  near(run.player.sideDmg, lost(t));
  const run2 = newRun();
  run2.player.stats.eliteDmgPct = 100;
  run2.player.stackN.rifle = 1;
  const boss = put(run2, 0, { boss: true });
  run2.boss.alive = false;
  boss.isElite = true;
  stepSidearms(run2, SIM_DT, boss);
  near(lost(boss), 10 * 0.3 * 2);
});

test('적중 입자는 FX.SIDE_HIT만 낸다(FX.HIT과 FX.CRIT은 없다)', () => {
  const run = newRun();
  run.player.stackN.rifle = 1;
  const t = put(run, 0);
  stepSidearms(run, SIM_DT, t);
  assert.equal(fxCount(run, FX.HIT), 0);
  assert.equal(fxCount(run, FX.CRIT), 0);
  assert.equal(fxCount(run, FX.SIDE_HIT, 'rifle'), 1);
});

test('죽었거나 사라지는 중인 대상에게는 쏘지 않는다', () => {
  const run = newRun();
  run.player.stackN.rail = 1;
  const t = put(run, 0);
  t.alive = false;
  stepSidearms(run, SIM_DT, t);
  assert.equal(run.fx.count, 0);
});

test('할당 시험: 4종이 쌓임 6으로 몇 판 돌아도 FX 풀 밖에 새 객체를 만들지 않는다(메모리 증가 없음)', () => {
  const run = newRun();
  for (const id of IDS) run.player.stackN[id] = 6;
  const t = put(run, 0, { hp: 1e12 });
  for (let i = 1; i < 12; i++) put(run, i, { x: i * 0.8, z: -10 - i, hp: 1e12 });
  for (let i = 0; i < 600; i++) { stepSidearms(run, SIM_DT, t); run.fx.count = 0; }   // 예열
  // 힙 측정은 수거 시점에 흔들리므로 다섯 번 재서 가장 작은 증가를 본다(새는 코드는 매번 늘어난다)
  let least = Infinity;
  for (let k = 0; k < 5; k++) {
    if (global.gc) global.gc();
    const before = process.memoryUsage().heapUsed;
    for (let i = 0; i < 6000; i++) { stepSidearms(run, SIM_DT, t); run.fx.count = 0; }
    least = Math.min(least, process.memoryUsage().heapUsed - before);
  }
  assert.ok(least < 2e6, `힙 증가 ${least} 바이트`);
});

test('쌍발 장전기: 모든 보조 무장 주기가 1 / (1 + 0.18 x n)배가 된다', () => {
  for (const n of [0, 1, 4]) {
    const run = newRun();
    run.player.stackN.rifle = 1;
    run.player.stackN.loader = n;
    const t = put(run, 0);
    stepSidearms(run, SIM_DT, t);
    near(run.player.sideT[0], SIDEARMS.rifle.period / (1 + 0.18 * n), 1e-5);
  }
});
