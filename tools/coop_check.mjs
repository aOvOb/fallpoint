// 협동 봇 원정 점검(멀티플레이 설계 5장 2단계 완료 기준). node만 쓴다.
// 사용: node tools/coop_check.mjs                  4인 봇 원정 20시드가 예외 없이 끝나는지, 첫 시드를 두 번 돌려 해시가 같은지 본다
//       node tools/coop_check.mjs --seeds 5 --players 3
import { coopRun } from '../test/coop_run.js';

const args = process.argv.slice(2);
const argOf = (name, def) => { const i = args.indexOf(name); return i >= 0 && i + 1 < args.length ? args[i + 1] : def; };
const SEEDS = parseInt(argOf('--seeds', '20'), 10);
const N = parseInt(argOf('--players', '4'), 10);
const CHARS = ['haram', 'noeul', 'garam', 'narae', 'yeoul', 'daon'];

const t0 = Date.now();
let fail = 0;
let cleared = 0;
for (let s = 1; s <= SEEDS; s++) {
  const chars = [];
  for (let i = 0; i < N; i++) chars.push(CHARS[(s + i) % CHARS.length]);
  try {
    const r = coopRun(s, chars);
    if (r.cleared) cleared++;
    const last = r.depths[r.depths.length - 1];
    console.log(`시드 ${s} ${chars.join(',')}: 깊이 ${last.depth} ${last.outcome}, 모의 ${(r.runTime / 60).toFixed(1)}분, 쓰러짐 ${r.seats.reduce((a, x) => a + x.downs, 0)}, 되살리기 ${r.seats.reduce((a, x) => a + x.revives, 0)}`);
  } catch (e) {
    fail++;
    console.log(`시드 ${s} 예외: ${e && e.stack ? e.stack : e}`);
  }
}
const chars0 = [];
for (let i = 0; i < N; i++) chars0.push(CHARS[(1 + i) % CHARS.length]);
const a = coopRun(1, chars0);
const b = coopRun(1, chars0);
const same = JSON.stringify(a.depths) === JSON.stringify(b.depths);
console.log(`${N}인 ${SEEDS}시드: 예외 ${fail}개, 완주 ${cleared}판. 같은 입력 두 번 해시 ${same ? '같음' : '다름'} (${a.depths.map((d) => d.hash).join(', ')})`);
console.log(`${((Date.now() - t0) / 1000).toFixed(0)}초`);
process.exit(fail === 0 && same ? 0 : 1);
