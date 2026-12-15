import test from 'node:test';
import assert from 'node:assert/strict';
import { createInputState, resetStagePools } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { getMode } from '../src/modes.js';
import { beginRun } from '../src/runlogic.js';
import { ENEMIES, WEAPONS } from '../src/data.js';
import { CHARACTERS } from '../src/kits.js';
import { DEPLOY, FX, KIND, SIM_DT } from '../src/constants.js';
import { fireWeapon, ATTACK_CAST } from '../src/player.js';
import { stepKit, placeDeploy, countDeploys, spawnSeeker, collectCone, collectSegment, facingOf } from '../src/kit_core.js';
import { damagePlayer } from '../src/combat.js';
import '../src/kit_noeul.js';

const DT = SIM_DT;

function newRun(charId = 'haram', weapon = 'rifle') {
  const run = beginRun(createDefaultSave(), getMode('normal'), 1, 11, createInputState(), charId);
  const st = run.player.stats;
  st.atk = 10; st.dr = 0; st.critChance = 0; st.critDamage = 1.5; st.skillDmgPct = 0; st.procDmgPct = 0;
  st.eliteDmgPct = 0; st.aoePct = 0; st.condDmgPct = 0; st.killHeal = 0; st.maxHp = 200;
  st.weaponType = weapon;
  for (const k of Object.keys(st.uniques)) st.uniques[k] = false;
  for (const k of Object.keys(run.player.stackN)) run.player.stackN[k] = 0;
  const ch = CHARACTERS[charId];
  st.atkDef = ch.attack ? ch.attack[weapon] : WEAPONS[weapon];
  run.player.hp = 200;
  run.camera.yaw = 0;
  return run;
}

function put(run, i, o = {}) {
  const e = i === 'boss' ? run.boss : run.enemies[i];
  const d = ENEMIES.crack;
  e.alive = true; e.type = 'crack'; e.isBoss = i === 'boss'; e.isElite = false; e.variant = null;
  e.radius = o.radius ?? d.radius; e.height = o.height ?? d.height;
  e.x = o.x ?? 0; e.y = o.y ?? 0; e.z = o.z ?? 0;
  e.hp = o.hp ?? 1000; e.maxHp = e.hp;
  e.shield = 0; e.shieldMax = 0; e.shieldRegenT = 0; e.stunT = 0; e.slowT = 0; e.burnT = 0; e.markT = 0; e.despawnT = 0;
  e.dmg = 10; e.sealRef = null;
  if (i !== 'boss') run.aliveCount++;
  return e;
}

function step(run, n = 1) {
  for (let i = 0; i < n; i++) stepKit(run, DT);
}

test('stepKit: 하람은 받는 피해 배수 1, 주는 피해 보정 0이다', () => {
  const run = newRun('haram');
  step(run);
  assert.equal(run.player.kitDmgTaken, 1);
  assert.equal(run.player.kitDmgPct, 0);
  assert.equal(run.player.kitMarkCrit, 0);
});

test('stepKit: 표식 시간이 줄고 0에서 멈춘다', () => {
  const run = newRun('haram');
  const e = put(run, 0);
  e.markT = 0.05;
  step(run, 2);
  assert.ok(e.markT > 0 && e.markT < 0.05);
  step(run, 10);
  assert.equal(e.markT, 0);
});

test('베기: 대상 쪽 부채꼴 안의 모든 적을 맞히고 뒤의 적은 맞히지 않는다', () => {
  const run = newRun('noeul');
  const p = run.player;
  const a = put(run, 0, { x: 0, z: -2 });
  const b = put(run, 1, { x: 1.5, z: -2 });     // 부채꼴 안(각 37도)
  const c = put(run, 2, { x: 0, z: 2 });        // 뒤
  const d = put(run, 3, { x: 0, z: -9 });       // 사거리 밖
  p.target = a;
  p.yaw = Math.atan2(p.x - a.x, p.z - a.z);
  fireWeapon(run, a, false);
  assert.ok(a.hp < 1000);
  assert.ok(b.hp < 1000);
  assert.equal(c.hp, 1000);
  assert.equal(d.hp, 1000);
  let slash = 0;
  for (let i = 0; i < run.fx.count; i++) if (run.fx.list[i].type === FX.SLASH) slash++;
  assert.equal(slash, 1);
});

test('베기: 피해는 공격력 x 계수이고 떠 있는 보스도 맞힌다', () => {
  const run = newRun('noeul');
  const p = run.player;
  const boss = put(run, 'boss', { x: 0, z: -2.5, y: 8, radius: 1.2, height: 3 });
  p.target = boss;
  p.yaw = Math.atan2(p.x - boss.x, p.z - boss.z);
  fireWeapon(run, boss, false);
  assert.ok(Math.abs((1000 - boss.hp) - 10 * 2.0 * 0.7) < 1e-6, `피해 ${1000 - boss.hp}`);
});

test('베기 3타 콤보: 1, 2타는 0.7배, 3타는 1.6배에 1 m 더 닿고 졸개를 잠깐 멈춘다. 1.2초 쉬면 1타부터다', () => {
  const run = newRun('noeul');
  const p = run.player;
  const a = put(run, 0, { x: 0, z: -2 });
  const far = put(run, 1, { x: 0.2, z: -4.5 });   // 3.8 m 밖, 4.8 m 안
  const styles = [];
  const dmg = [];
  for (let k = 0; k < 4; k++) {
    const before = a.hp;
    p.target = a;
    p.yaw = Math.atan2(p.x - a.x, p.z - a.z);
    run.fx.count = 0;
    fireWeapon(run, a, false);
    dmg.push(before - a.hp);
    for (let i = 0; i < run.fx.count; i++) if (run.fx.list[i].type === FX.SLASH) styles.push(run.fx.list[i].ref % 8);
    if (k === 2) { assert.ok(far.hp < 1000, '3타는 4.8 m까지 닿는다'); assert.ok(a.stunT > 0.15); }
    if (k < 2) assert.equal(far.hp, 1000);
  }
  assert.deepEqual(styles, [0, 1, 2, 0]);
  assert.ok(Math.abs(dmg[0] - 14) < 1e-6 && Math.abs(dmg[1] - 14) < 1e-6 && Math.abs(dmg[2] - 32) < 1e-6, `${dmg}`);
  p.comboT = 1.3;
  run.fx.count = 0;
  fireWeapon(run, a, false);
  assert.equal(run.fx.list[0].ref % 8, 0, '쉬었으면 1타');
});

test('베기: 넓은 베기는 170도, 빠른 베기는 110도 부채꼴이다', () => {
  const run = newRun('noeul', 'shotgun');
  const p = run.player;
  const a = put(run, 0, { x: 0, z: -2 });
  const side = put(run, 1, { x: 3.4, z: -0.4 });   // 정면에서 약 83도
  p.target = a;
  p.yaw = Math.atan2(p.x - a.x, p.z - a.z);
  fireWeapon(run, a, false);
  assert.ok(side.hp < 1000, '넓은 베기는 옆 83도를 맞힌다');
  const run2 = newRun('noeul', 'rifle');
  const a2 = put(run2, 0, { x: 0, z: -2 });
  const side2 = put(run2, 1, { x: 3.0, z: -0.4 });
  run2.player.target = a2;
  run2.player.yaw = Math.atan2(0 - a2.x, 0 - a2.z);
  fireWeapon(run2, a2, false);
  assert.equal(side2.hp, 1000, '빠른 베기는 옆 80도를 맞히지 않는다');
});

test('찌르기: 정면 6 m, 폭 1.2 m 직선 위의 모든 적을 맞힌다', () => {
  const run = newRun('noeul', 'rail');
  const p = run.player;
  const a = put(run, 0, { x: 0, z: -2 });
  const far = put(run, 1, { x: 0.2, z: -5.5 });
  const off = put(run, 2, { x: 2.5, z: -3 });
  const beyond = put(run, 3, { x: 0, z: -8 });
  p.target = a;
  p.yaw = Math.atan2(p.x - a.x, p.z - a.z);
  fireWeapon(run, a, false);
  assert.ok(a.hp < 1000 && far.hp < 1000);
  assert.equal(off.hp, 1000);
  assert.equal(beyond.hp, 1000);
  assert.ok(ATTACK_CAST.thrust !== undefined);
});

test('근접 처치: 기본 공격으로 죽이면 최대 체력의 1.0%를 되찾고 스킬 처치는 되찾지 않는다', () => {
  const run = newRun('noeul');
  const p = run.player;
  p.hp = 100;
  const a = put(run, 0, { x: 0, z: -2, hp: 5 });
  p.target = a;
  p.yaw = Math.atan2(p.x - a.x, p.z - a.z);
  fireWeapon(run, a, false);
  assert.ok(!a.alive);
  assert.ok(Math.abs(p.hp - (100 + p.stats.maxHp * 0.010)) < 1e-6, `체력 ${p.hp}`);
});

test('표식: 표식 붙은 적에게 기본 공격 치명타 확률이 15% 오른다', () => {
  const run = newRun('noeul');
  const p = run.player;
  const a = put(run, 0, { x: 0, z: -2 });
  step(run);
  assert.equal(p.kitMarkCrit, 0.15);
  p.stats.critChance = 0;
  a.markT = 3;
  let crits = 0;
  for (let i = 0; i < 400; i++) {
    a.hp = 1000;
    p.target = a;
    p.yaw = Math.atan2(p.x - a.x, p.z - a.z);
    const before = a.hp;
    p.comboN = 0; p.comboT = 0;
    fireWeapon(run, a, false);
    if (before - a.hp > 10 * 2.0 * 0.7 + 1e-6) crits++;
    run.fx.count = 0;
  }
  assert.ok(crits > 400 * 0.15 * 0.6 && crits < 400 * 0.15 * 1.5, `치명타 ${crits}`);
});

test('패시브 맞붙기: 5 m 안에 적이 있으면 받는 피해가 20% 줄어든다', () => {
  const run = newRun('noeul');
  const p = run.player;
  step(run);
  assert.equal(p.kitDmgTaken, 1);
  const hp0 = p.hp;
  damagePlayer(run, 100, null, null);
  assert.ok(Math.abs((hp0 - p.hp) - 100) < 1e-6);
  p.hp = hp0;
  p.invulnT = 0;
  put(run, 0, { x: 3, z: 0 });
  step(run);
  assert.ok(Math.abs(p.kitDmgTaken - 0.8) < 1e-9);
  damagePlayer(run, 100, null, null);
  assert.ok(Math.abs((hp0 - p.hp) - 80) < 1e-6);
});

test('놓는 것: 풀이 차면 가장 오래된 것이 빠지고 종류별 상한을 지킨다', () => {
  const run = newRun('haram');
  const first = placeDeploy(run, DEPLOY.TURRET, 2, false);
  first.t = 99;
  const second = placeDeploy(run, DEPLOY.TURRET, 2, false);
  second.t = 99;
  assert.equal(countDeploys(run, DEPLOY.TURRET), 2);
  const third = placeDeploy(run, DEPLOY.TURRET, 2, false);
  third.t = 99;
  assert.equal(countDeploys(run, DEPLOY.TURRET), 2);
  assert.ok(!first.active || first === third, '가장 오래된 것이 지워진다');
  // 풀 12칸을 넘기면 전체에서 가장 오래된 것이 밀려난다
  for (let i = 0; i < 20; i++) { const d = placeDeploy(run, DEPLOY.LINE, 99, false); d.t = 99; }
  let n = 0;
  for (const d of run.deploys) if (d.active) n++;
  assert.equal(n, run.deploys.length);
});

test('포대: 주기마다 사거리 안 가장 가까운 적을 쏘고 수명이 끝나면 사라진다', () => {
  const run = newRun('haram');
  const near = put(run, 0, { x: 5, z: 0 });
  const far = put(run, 1, { x: 15, z: 0 });
  const out = put(run, 2, { x: 40, z: 0 });
  const d = placeDeploy(run, DEPLOY.TURRET, 2, false);
  d.x = 0; d.z = 0; d.t = 1.0; d.period = 0.5; d.tickT = 0.5; d.range = 22; d.coef = 0.6; d.procCoef = 0.3;
  step(run, Math.round(0.5 / DT) + 1);
  assert.ok(near.hp < 1000, '가장 가까운 적을 쏜다');
  assert.equal(far.hp, 1000);
  assert.equal(out.hp, 1000);
  step(run, Math.round(1 / DT));
  assert.ok(!d.active);
});

test('덫: 켜지기 전에는 터지지 않고, 켜진 뒤 가까운 적이 있으면 터져 묶는다', () => {
  const run = newRun('haram');
  const e = put(run, 0, { x: 1, z: 0 });
  const d = placeDeploy(run, DEPLOY.TRAP, 5, false);
  d.x = 0; d.z = 0; d.t = 30; d.armT = 0.5; d.range = 2; d.radius = 4; d.coef = 3.2; d.stun = 1.5; d.procCoef = 0.5;
  step(run, 20);
  assert.ok(d.active && e.hp === 1000, '켜지기 전');
  step(run, 20);
  assert.ok(!d.active);
  assert.ok(e.hp < 1000);
  assert.ok(e.stunT > 1);
});

test('덫: 가장 오래된 덫을 터뜨리며 새 덫을 놓는다', () => {
  const run = newRun('haram');
  const e = put(run, 0, { x: 1, z: 0 });
  const old = placeDeploy(run, DEPLOY.TRAP, 1, true);
  old.x = 0; old.z = 0; old.t = 30; old.armT = 0.5; old.range = 2; old.radius = 4; old.coef = 3.2; old.stun = 1.5;
  const fresh = placeDeploy(run, DEPLOY.TRAP, 1, true);
  fresh.x = 20; fresh.z = 20; fresh.t = 30;
  assert.ok(e.hp < 1000, '오래된 덫이 터졌다');
  assert.ok(fresh.active);
});

test('반디: 대상에 닿으면 터지고, 대상이 죽으면 다시 고르고, 시간이 지나면 사라진다', () => {
  const run = newRun('haram');
  const a = put(run, 0, { x: 7, z: 0 });
  const b = put(run, 1, { x: 12, z: 0 });
  const s = spawnSeeker(run, 0, 1.2, 0, 1.5, 2.5, 14, 1.2, 6, 22);
  assert.ok(s !== null && s.target === a);
  a.alive = false; run.aliveCount--;
  step(run, 5);
  assert.equal(s.target, b, '대상이 죽으면 다시 고른다');
  step(run, 60);
  assert.ok(!s.active);
  assert.ok(b.hp < 1000);
  const lone = spawnSeeker(run, 0, 1.2, 0, 1.5, 2.5, 14, 1.2, 0.2, 22);
  b.alive = false; run.aliveCount--;
  put(run, 5, { x: 100, z: 0 });
  step(run, 30);
  assert.ok(lone === null || !lone.active);
});

test('반디: 지면 위 1.2 m에 묶여도 떠 있는 적(8 m, 10 m)을 수평 거리로 맞힌다', () => {
  for (const h of [8, 10]) {
    const run = newRun('haram');
    const e = put(run, 0, { x: 7, y: h, z: 0 });
    const s = spawnSeeker(run, 0, 1.2, 0, 1.5, 2.5, 14, 1.2, 6, 22);
    assert.ok(s !== null && s.target === e);
    step(run, Math.round(2 / DT));
    assert.ok(!s.active, `높이 ${h} m 적 앞에서 터져야 한다`);
    assert.ok(e.hp < 1000, `높이 ${h} m 적이 맞아야 한다 hp=${e.hp}`);
  }
});

test('등지: 주기마다 반디 한 마리를 내보낸다', () => {
  const run = newRun('haram');
  put(run, 0, { x: 15, z: 0, hp: 1e9 });
  const d = placeDeploy(run, DEPLOY.NEST, 1, false);
  d.x = 0; d.z = 0; d.t = 15; d.period = 2.5; d.tickT = 2.5; d.coef = 1.2; d.radius = 2.5; d.speed = 14; d.range = 1.2;
  step(run, Math.round(2.5 / DT) + 2);
  assert.equal(countDeploys(run, DEPLOY.SEEKER), 1);
});

test('범위형과 줄형: 틱마다 피해와 감속을 주고, 따라가는 범위는 플레이어를 따라간다', () => {
  const run = newRun('haram');
  const a = put(run, 0, { x: 2, z: 0 });
  const d = placeDeploy(run, DEPLOY.AREA, 1, false);
  d.follow = true; d.t = 1.6; d.period = 0.2; d.tickT = 0.2; d.radius = 3.5; d.coef = 0.9; d.slow = 2; d.procCoef = 0.3;
  step(run, Math.round(1.7 / DT));
  assert.ok(Math.abs((1000 - a.hp) - 8 * 10 * 0.9) < 1e-6, `피해 ${1000 - a.hp}`);
  assert.ok(a.slowT > 0);
  assert.ok(!d.active);
  const b = put(run, 1, { x: 10, z: 0.5 });
  const line = placeDeploy(run, DEPLOY.LINE, 1, false);
  line.x = 0; line.z = 0; line.bx = 14; line.bz = 0; line.t = 8; line.period = 1; line.tickT = 1; line.radius = 1.2; line.coef = 0.8; line.slow = 2;
  step(run, Math.round(1 / DT) + 1);
  assert.ok(b.hp < 1000 && b.slowT > 0);
});

test('스테이지가 바뀌면 놓는 것과 표식이 비워진다', () => {
  const run = newRun('haram');
  placeDeploy(run, DEPLOY.TURRET, 2, false);
  run.boss.markT = 3;
  run.player.kitT[0] = 2;
  resetStagePools(run);
  assert.equal(countDeploys(run, DEPLOY.TURRET), 0);
  assert.equal(run.boss.markT, 0);
  assert.equal(run.player.kitT[0], 0);
});

test('수집 함수: 부채꼴, 선분, 방향', () => {
  const run = newRun('haram');
  const a = put(run, 0, { x: 0, z: -3 });
  const b = put(run, 1, { x: 3, z: 0 });
  const list = new Array(8).fill(null);
  assert.equal(collectCone(run, 0, 0, 0, -1, 4, Math.cos(0.5), list), 1);
  assert.equal(list[0], a);
  assert.equal(collectSegment(run, 0, 0, 5, 0, 0.5, list), 1);
  assert.equal(list[0], b);
  const f = { x: 0, z: 0 };
  facingOf(run, f);
  assert.ok(Math.abs(f.z - -1) < 1e-9);
  run.player.target = b;
  facingOf(run, f);
  assert.ok(Math.abs(f.x - 1) < 1e-9);
});

test('할당 시험: 노을이 스킬 4개와 놓는 것 갱신을 오래 돌려도 힙이 늘지 않는다', () => {
  const run = newRun('noeul');
  const p = run.player;
  for (let i = 0; i < 12; i++) put(run, i, { x: (i % 4) * 1.2 - 2, z: -2 - Math.floor(i / 4) * 1.5, hp: 1e12 });
  p.target = run.enemies[0];
  const doStep = () => {
    run.input.skillA = true; run.input.skillB = true; run.input.skillC = true; run.input.dash = true;
    run.player.cd.cleave = 0; run.player.cd.burst = 0; run.player.cd.whirl = 0; run.player.charges.flit = 2;
    p.dashT = 0; p.invulnT = 0;
    stepKit(run, DT);
    run.fx.count = 0;
  };
  for (let i = 0; i < 100; i++) doStep();
  let least = Infinity;
  for (let k = 0; k < 5; k++) {
    if (global.gc) global.gc();
    const before = process.memoryUsage().heapUsed;
    for (let i = 0; i < 6000; i++) { stepKit(run, DT); fireWeapon(run, run.enemies[0], false); run.fx.count = 0; }
    least = Math.min(least, process.memoryUsage().heapUsed - before);
  }
  assert.ok(least < 2e6, `힙 증가 ${least} 바이트`);
  void KIND;
});
