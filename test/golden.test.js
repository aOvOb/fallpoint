// 솔로 골든 해시 시험(멀티플레이 설계 6장). 같은 시드의 봇 원정 결과가 골든 파일과 한 값도 다르지 않아야 한다.
// 일부러 결과를 바꾸는 작업이면 node tools/golden.mjs --diff로 차이를 확인한 뒤 node tools/golden.mjs로 다시 만든다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { goldenRun, GOLDEN_CHARS, GOLDEN_SEEDS, GOLDEN_INF } from './golden_run.js';

const GOLD = JSON.parse(readFileSync(new URL('./fixtures/golden.json', import.meta.url), 'utf8'));

for (const c of GOLDEN_CHARS) {
  test(`골든: 일반 원정 ${c}, 시드 ${GOLDEN_SEEDS.join(', ')}`, () => {
    for (const s of GOLDEN_SEEDS) assert.deepEqual(goldenRun('normal', c, s, 0), GOLD.normal[`${c}:${s}`], `${c}:${s}`);
  });
}

test(`골든: 심층 낙하 ${GOLDEN_INF.char} 시드 ${GOLDEN_INF.seed} 깊이 ${GOLDEN_INF.maxDepth}까지`, () => {
  assert.deepEqual(goldenRun('infinite', GOLDEN_INF.char, GOLDEN_INF.seed, GOLDEN_INF.maxDepth), GOLD.infinite);
});
