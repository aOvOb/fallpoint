// dmath와 지금 엔진의 Math를 표본으로 비교한다(멀티플레이 설계 4.5, 0단계).
// 사용: node tools/dmath_compare.mjs [표본 수, 기본 1000000]
// 함수마다 표본을 같은 수만큼 뽑는다. 비트가 다른 표본 수와 최대 ulp 차이를 찍는다.
import * as DM from '../src/dmath.js';
import { createRng } from '../src/rng.js';

const N = parseInt(process.argv[2] || '1000000', 10);
const F = new Float64Array(1);
const B = new BigInt64Array(F.buffer);
function ulpDiff(a, b) {
  if (Object.is(a, b)) return 0n;
  if (Number.isNaN(a) && Number.isNaN(b)) return 0n;
  F[0] = a; let x = B[0]; F[0] = b; let y = B[0];
  if (x < 0n) x = -0x8000000000000000n - x;
  if (y < 0n) y = -0x8000000000000000n - y;
  const d = x - y;
  return d < 0n ? -d : d;
}
// 표본: 4분의 1씩 [-4, 4], [-200, 200], [-1e5, 1e5], 지수 고르게(2^-40 ~ 2^40, 부호 무작위)
function sampler(seed) {
  const r = createRng(seed);
  return (i) => {
    const q = i & 3;
    const u = r.next() * 2 - 1;
    if (q === 0) return u * 4;
    if (q === 1) return u * 200;
    if (q === 2) return u * 1e5;
    return (u < 0 ? -1 : 1) * 2 ** (r.next() * 80 - 40);
  };
}
const CASES = [
  ['sin', (s) => [s()], (a) => Math.sin(a), (a) => DM.dsin(a)],
  ['cos', (s) => [s()], (a) => Math.cos(a), (a) => DM.dcos(a)],
  ['tan', (s) => [s()], (a) => Math.tan(a), (a) => DM.dtan(a)],
  ['atan', (s) => [s()], (a) => Math.atan(a), (a) => DM.datan(a)],
  ['atan2', (s) => [s(), s()], (a, b) => Math.atan2(a, b), (a, b) => DM.datan2(a, b)],
  ['exp', (s) => [s() / 100], (a) => Math.exp(a), (a) => DM.dexp(a)],
  ['pow', (s) => [Math.abs(s()), s() / 1000], (a, b) => Math.pow(a, b), (a, b) => DM.dpow(a, b)],
  ['pow 음수 밑, 정수 지수', (s) => [-Math.abs(s()) / 10, Math.round(s() / 20)], (a, b) => Math.pow(a, b), (a, b) => DM.dpow(a, b)],
  ['hypot 2', (s) => [s(), s()], (a, b) => Math.hypot(a, b), (a, b) => DM.dhypot(a, b)],
  ['hypot 3', (s) => [s(), s(), s()], (a, b, c) => Math.hypot(a, b, c), (a, b, c) => DM.dhypot(a, b, c)],
];
const SPECIAL = [0, -0, 1, -1, 0.5, Math.PI, -Math.PI, Math.PI / 2, Math.PI / 4, 1e-300, 5e-324, 1e300, 1e10, 2 ** 30, 709.78, 710, -745.2, Infinity, -Infinity, NaN];
console.log(`엔진 ${process.version}, 함수마다 표본 ${N}개`);
let allSame = true;
for (const [name, gen, ref, mine] of CASES) {
  const smp = sampler(name.length * 7919 + 17);
  let k = 0;
  const s = () => smp(k++);
  let bad = 0; let maxU = 0n; let ex = null;
  for (let i = 0; i < N; i++) {
    const args = gen(s);
    const a = ref(...args); const b = mine(...args);
    const d = ulpDiff(a, b);
    if (d !== 0n) { bad++; if (d > maxU) { maxU = d; ex = args; } }
  }
  for (const a of SPECIAL) for (const b of SPECIAL) {
    const args = name.startsWith('hypot 3') ? [a, b, 1] : (gen.length && ref.length === 1 ? [a] : [a, b]);
    const d = ulpDiff(ref(...args), mine(...args));
    if (d !== 0n) { bad++; if (d > maxU) { maxU = d; ex = args; } }
  }
  if (bad) allSame = false;
  console.log(`${name}: 다른 표본 ${bad}개, 최대 ${maxU} ulp${ex ? ` (예: ${ex.join(', ')})` : ''}`);
}
console.log(allSame ? '결과: 모두 비트 일치' : '결과: 다른 값이 있다');
