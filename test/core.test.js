import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/rng.js';
import { clamp, lerp, approach, wrapAngle, angleDiff, distXZ, dist2XZ, segPointDist2, raySphere, DEG } from '../src/mathx.js';
import { createPool, acquire, releaseAll, countActive } from '../src/pool.js';
import {
  createInputState, createEmptyStats, createPlayer, createEnemy, createRunState,
  pushFx, clearFx, resetStagePools,
} from '../src/state.js';
import {
  ENEMY_CAP, ENEMY_SHOT_CAP, PLAYER_SHOT_CAP, STRIKE_CAP, ZONE_CAP, DROP_CAP, FX_CAP, FX,
} from '../src/constants.js';

test('rng: 같은 시드는 같은 수열, 다른 시드는 다른 수열', () => {
  const a = createRng(42);
  const b = createRng(42);
  const c = createRng(43);
  let diff = false;
  for (let i = 0; i < 100; i++) {
    const x = a.next();
    assert.equal(x, b.next());
    assert.ok(x >= 0 && x < 1);
    if (x !== c.next()) diff = true;
  }
  assert.ok(diff);
});

test('rng: int는 양끝을 포함하고 범위를 벗어나지 않는다', () => {
  const r = createRng(1);
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const v = r.int(3, 6);
    assert.ok(v >= 3 && v <= 6);
    seen.add(v);
  }
  assert.deepEqual([...seen].sort(), [3, 4, 5, 6]);
});

test('rng: range, chance, pick', () => {
  const r = createRng(9);
  for (let i = 0; i < 500; i++) {
    const v = r.range(2, 5);
    assert.ok(v >= 2 && v < 5);
  }
  assert.equal(r.chance(0), false);
  assert.equal(r.chance(1), true);
  assert.equal(r.pick(['x']), 'x');
});

test('rng: weighted 비율 오차 1% 이내(10만 번)', () => {
  const r = createRng(7);
  const w = new Float64Array([1, 2, 3, 4]);
  const n = 100000;
  const counts = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) counts[r.weighted(w)]++;
  for (let i = 0; i < 4; i++) {
    assert.ok(Math.abs(counts[i] / n - w[i] / 10) < 0.01, `index ${i}: ${counts[i] / n}`);
  }
});

test('rng: weighted는 합 0이면 -1, 0 가중치는 안 나옴', () => {
  const r = createRng(3);
  assert.equal(r.weighted([0, 0]), -1);
  for (let i = 0; i < 1000; i++) assert.notEqual(r.weighted([0, 1, 0]), 0);
  for (let i = 0; i < 1000; i++) assert.equal(r.weighted([0, 1, 0]), 1);
});

test('rng: weightedKeys', () => {
  const r = createRng(5);
  assert.equal(r.weightedKeys({ a: 0, b: 0 }, ['a', 'b']), null);
  for (let i = 0; i < 500; i++) {
    assert.equal(r.weightedKeys({ a: 0, b: 2, c: 5 }, ['a', 'b']), 'b');
  }
  const n = 20000;
  let a = 0;
  for (let i = 0; i < n; i++) if (r.weightedKeys({ a: 1, b: 3 }, ['a', 'b']) === 'a') a++;
  assert.ok(Math.abs(a / n - 0.25) < 0.02);
});

test('mathx: 기본 함수', () => {
  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(clamp(-1, 0, 3), 0);
  assert.equal(clamp(2, 0, 3), 2);
  assert.equal(lerp(0, 10, 0.25), 2.5);
  assert.equal(approach(0, 10, 3), 3);
  assert.equal(approach(9, 10, 3), 10);
  assert.equal(approach(5, 0, 2), 3);
  assert.equal(approach(1, 0, 2), 0);
  assert.ok(Math.abs(DEG - Math.PI / 180) < 1e-15);
});

test('mathx: 각도', () => {
  assert.ok(Math.abs(wrapAngle(3 * Math.PI) - Math.PI) < 1e-9 || Math.abs(wrapAngle(3 * Math.PI) + Math.PI) < 1e-9);
  assert.ok(Math.abs(wrapAngle(Math.PI * 2 + 0.5) - 0.5) < 1e-9);
  assert.ok(Math.abs(wrapAngle(-Math.PI * 2 - 0.5) + 0.5) < 1e-9);
  assert.ok(Math.abs(angleDiff(0.1, Math.PI * 2 - 0.1) - 0.2) < 1e-9);
  assert.ok(Math.abs(angleDiff(Math.PI * 2 - 0.1, 0.1) + 0.2) < 1e-9);
});

test('mathx: 거리', () => {
  assert.equal(dist2XZ(0, 0, 3, 4), 25);
  assert.equal(distXZ(0, 0, 3, 4), 5);
  assert.equal(segPointDist2(0, 0, 10, 0, 5, 3), 9);
  assert.equal(segPointDist2(0, 0, 10, 0, -3, 4), 25);
  assert.equal(segPointDist2(0, 0, 10, 0, 13, 4), 25);
  assert.equal(segPointDist2(2, 2, 2, 2, 5, 6), 25);
});

test('mathx: raySphere', () => {
  assert.ok(Math.abs(raySphere(0, 0, 0, 0, 0, -1, 0, 0, -10, 1) - 9) < 1e-9);
  assert.equal(raySphere(0, 0, 0, 0, 0, -1, 5, 0, -10, 1), -1);
  assert.equal(raySphere(0, 0, 0, 0, 0, -1, 0, 0, 10, 1), -1);
  assert.equal(raySphere(0, 0, 0, 0, 0, -1, 0, 0, 0, 1), 0);
});

test('pool: 가득 차면 null, 해제 후 다시 얻음', () => {
  const pool = createPool(3, (i) => ({ active: true, i }));
  assert.equal(pool.length, 3);
  assert.equal(countActive(pool), 0);
  const a = acquire(pool);
  const b = acquire(pool);
  const c = acquire(pool);
  assert.equal(a.i, 0);
  assert.equal(b.i, 1);
  assert.equal(c.i, 2);
  assert.equal(countActive(pool), 3);
  assert.equal(acquire(pool), null);
  releaseAll(pool);
  assert.equal(countActive(pool), 0);
  assert.equal(acquire(pool).i, 0);
  assert.equal(pool.length, 3);
});

test('state: 입력, 능력치, 플레이어, 적 기본값', () => {
  const input = createInputState();
  assert.equal(input.sensitivity, 1.0);
  assert.equal(input.enabled, true);
  assert.equal(createEmptyStats().weaponType, 'rifle');
  const p = createPlayer();
  assert.equal(p.xpNext, 60);
  assert.equal(p.cdMax.orbital, 14);
  const e = createEnemy(7);
  assert.equal(e.index, 7);
  assert.equal(e.alive, false);
  assert.equal(e.beams.length, 2);
});

test('state: createRunState 풀 길이', () => {
  const run = createRunState({ tier: 1, seed: 7, input: createInputState(), mode: null });
  assert.equal(run.enemies.length, ENEMY_CAP);
  assert.equal(run.enemyShots.length, ENEMY_SHOT_CAP);
  assert.equal(run.playerShots.length, PLAYER_SHOT_CAP);
  assert.equal(run.strikes.length, STRIKE_CAP);
  assert.equal(run.zones.length, ZONE_CAP);
  assert.equal(run.drops.length, DROP_CAP);
  assert.equal(run.interactables.length, 19);
  assert.equal(run.fx.list.length, FX_CAP);
  assert.equal(run.shieldElites.length, ENEMY_CAP);
  assert.equal(run.scratch.aim.length, 48);
  assert.equal(run.scratch.rayDist.length, 48);
  assert.equal(run.depth, 1);
  assert.equal(run.eliteCap, 0.35);
  assert.equal(run.enemies[5].index, 5);
});

test('state: Object.seal 적용(없는 필드 쓰기는 엄격 모드 오류)', () => {
  const run = createRunState({ tier: 1, seed: 1, input: createInputState(), mode: null });
  assert.ok(Object.isSealed(run));
  assert.ok(Object.isSealed(run.player));
  assert.ok(Object.isSealed(run.enemies[0]));
  assert.ok(Object.isSealed(run.boss));
  assert.throws(() => { run.nope = 1; }, TypeError);
  assert.throws(() => { run.player.nope = 1; }, TypeError);
  assert.throws(() => { run.enemies[0].nope = 1; }, TypeError);
});

test('state: pushFx, clearFx, 가득 차면 버림', () => {
  const run = createRunState({ tier: 1, seed: 1, input: createInputState(), mode: null });
  const ref = { id: 1 };
  pushFx(run, FX.HIT, 1, 2, 3, 4, 5, 6, ref);
  assert.equal(run.fx.count, 1);
  const r = run.fx.list[0];
  assert.deepEqual([r.type, r.x, r.y, r.z, r.a, r.b, r.c, r.ref], [FX.HIT, 1, 2, 3, 4, 5, 6, ref]);
  for (let i = 0; i < FX_CAP + 10; i++) pushFx(run, FX.FLUX, 0, 0, 0, 0, 0, 0, null);
  assert.equal(run.fx.count, FX_CAP);
  clearFx(run);
  assert.equal(run.fx.count, 0);
});

test('state: resetStagePools', () => {
  const run = createRunState({ tier: 1, seed: 1, input: createInputState(), mode: null });
  run.enemies[0].alive = true;
  run.enemies[3].alive = true;
  run.aliveCount = 2;
  run.boss.alive = true;
  acquire(run.enemyShots);
  acquire(run.playerShots);
  acquire(run.strikes);
  acquire(run.zones);
  const d = acquire(run.drops);
  d.item = { id: 'x' };
  acquire(run.interactables);
  run.shieldEliteCount = 2;
  resetStagePools(run);
  assert.equal(run.aliveCount, 0);
  assert.equal(run.shieldEliteCount, 0);
  assert.equal(run.boss.alive, false);
  assert.ok(run.enemies.every((e) => !e.alive));
  for (const k of ['enemyShots', 'playerShots', 'strikes', 'zones', 'drops', 'interactables']) {
    assert.equal(countActive(run[k]), 0, k);
  }
  assert.equal(run.drops[0].item, null);
});
