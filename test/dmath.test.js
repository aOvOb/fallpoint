// dmath 시험(멀티플레이 설계 4.7). 알려진 값과 지금 엔진 Math와의 차이 상한을 본다.
// 100만 표본 비교는 node tools/dmath_compare.mjs가 한다. 여기서는 표본 2만 개로 줄인다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dsin, dcos, dtan, datan, datan2, dexp, dpow, dhypot } from '../src/dmath.js';
import { createRng } from '../src/rng.js';

const F = new Float64Array(1);
const B = new BigInt64Array(F.buffer);
function ulp(a, b) {
  if (Object.is(a, b) || (Number.isNaN(a) && Number.isNaN(b))) return 0;
  F[0] = a; let x = B[0]; F[0] = b; let y = B[0];
  if (x < 0n) x = -0x8000000000000000n - x;
  if (y < 0n) y = -0x8000000000000000n - y;
  return Number(x > y ? x - y : y - x);
}
function samples(seed, n, span) {
  const r = createRng(seed);
  const out = [];
  for (let i = 0; i < n; i++) out.push((r.next() * 2 - 1) * span);
  return out;
}

test('dmath: 알려진 값', () => {
  assert.equal(dsin(0), 0);
  assert.ok(Object.is(dsin(-0), -0));
  assert.equal(dcos(0), 1);
  assert.equal(dsin(Math.PI / 6), 0.49999999999999994);
  assert.equal(dcos(Math.PI), -1);
  assert.equal(dtan(Math.PI / 4), 0.9999999999999999);
  assert.equal(datan(1), Math.PI / 4);
  assert.equal(datan2(1, 0), Math.PI / 2);
  assert.equal(datan2(0, -1), Math.PI);
  assert.ok(Object.is(datan2(-0, 1), -0));
  assert.equal(dexp(0), 1);
  assert.equal(dexp(1), Math.E);
  assert.equal(dexp(1000), Infinity);
  assert.equal(dpow(2, 10), 1024);
  assert.equal(dpow(3, 20), 3486784401);
  assert.equal(dpow(1.15, 0), 1);
  assert.equal(dpow(9, 0.5), 3);
  assert.ok(Number.isNaN(dpow(-8, 1 / 3)));
  assert.ok(Number.isNaN(dpow(1, Infinity)));
  assert.equal(dhypot(3, 4), 5);
  assert.equal(dhypot(0, 0), 0);
  assert.equal(dhypot(2, 3, 6), 7);
  assert.ok(Number.isNaN(dsin(Infinity)));
});

test('dmath: sin, cos, tan, atan, atan2, exp, hypot은 지금 엔진과 비트가 같다(V8 기준)', () => {
  const xs = samples(11, 20000, 300);
  const ys = samples(12, 20000, 300);
  let bad = 0;
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i]; const y = ys[i];
    bad += ulp(dsin(x), Math.sin(x)) + ulp(dcos(x), Math.cos(x)) + ulp(dtan(x), Math.tan(x));
    bad += ulp(datan(x), Math.atan(x)) + ulp(datan2(y, x), Math.atan2(y, x));
    bad += ulp(dexp(x / 50), Math.exp(x / 50)) + ulp(dhypot(x, y), Math.hypot(x, y));
  }
  // 큰 각도(2^20 * pi/2 넘는 값은 긴 각도 줄이기를 탄다)
  for (const x of [1e6, -3e7, 1e15, 1e300, 123456789.123]) bad += ulp(dsin(x), Math.sin(x)) + ulp(dcos(x), Math.cos(x));
  assert.equal(bad, 0);
});

test('dmath: pow는 지금 엔진과 1 ulp 안이다(fdlibm은 늘 올바르게 반올림하지는 않는다)', () => {
  const xs = samples(21, 20000, 50);
  const ys = samples(22, 20000, 8);
  let worst = 0;
  for (let i = 0; i < xs.length; i++) {
    const d = ulp(dpow(Math.abs(xs[i]), ys[i]), Math.pow(Math.abs(xs[i]), ys[i]));
    if (d > worst) worst = d;
  }
  assert.ok(worst <= 1, `최대 ${worst} ulp`);
});
