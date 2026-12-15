// 골든 해시 파일(test/fixtures/golden.json)을 다시 만든다(멀티플레이 설계 6장).
// 사용: node tools/golden.mjs          다시 만들어 쓴다
//       node tools/golden.mjs --diff   쓰지 않고 지금 파일과 다른 칸만 찍는다
// 일부러 결과를 바꾸는 작업에서만 다시 만든다. 다시 만들기 전에 --diff로 무엇이 바뀌는지 확인한다.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { goldenAll } from '../test/golden_run.js';

const FILE = fileURLToPath(new URL('../test/fixtures/golden.json', import.meta.url));
const t0 = Date.now();
const now = goldenAll();
if (process.argv.includes('--diff')) {
  const old = JSON.parse(readFileSync(FILE, 'utf8'));
  let n = 0;
  const cmp = (key, a, b) => {
    const len = Math.max(a ? a.length : 0, b ? b.length : 0);
    for (let i = 0; i < len; i++) {
      const x = a && a[i];
      const y = b && b[i];
      if (JSON.stringify(x) === JSON.stringify(y)) continue;
      n++;
      console.log(`${key} 깊이 ${i + 1}: 전 ${x ? `${x.hash} 단계 ${x.steps} 처치 ${x.kills} 장비 ${x.items.length}` : '없음'} / 지금 ${y ? `${y.hash} 단계 ${y.steps} 처치 ${y.kills} 장비 ${y.items.length}` : '없음'}`);
    }
  };
  for (const k of Object.keys(now.normal)) cmp(k, old.normal[k], now.normal[k]);
  cmp('infinite', old.infinite, now.infinite);
  console.log(n === 0 ? '모두 같다' : `다른 깊이 ${n}개`);
} else {
  writeFileSync(FILE, JSON.stringify(now, null, 1) + '\n');
  console.log(`썼다: ${FILE}`);
}
console.log(`${((Date.now() - t0) / 1000).toFixed(1)}초`);
