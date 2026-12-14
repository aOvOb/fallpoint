import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRng, themePick, arrangementOf, ARRANGE_COUNT } from '../src/rng.js';
import { createDefaultSave, getInfRecord } from '../src/save.js';
import { STAGES, STAGE_SLOTS, RARITIES } from '../src/data.js';
import { MODES, getMode } from '../src/modes.js';
import { NORMAL_DEPTHS } from '../src/constants.js';

const { normal, infinite } = MODES;

function fakeRun(tier, depth, runTime, kills, bagStage, bagSecured) {
  return { tier, depth, runTime, totalKills: kills, bagStage: bagStage || [], bagSecured: bagSecured || [] };
}

test('getMode와 이름', () => {
  assert.equal(getMode('normal'), normal);
  assert.equal(getMode('infinite'), infinite);
  assert.equal(normal.showDepth, false);
  assert.equal(infinite.showDepth, true);
  assert.equal(normal.hasClearReward, true);
  assert.equal(infinite.unlocksTier, false);
});

test('normal: 스테이지와 끝 판정', () => {
  assert.deepEqual([1, 2, 3].map((d) => STAGES[normal.stageIndexFor(d)].slot), [0, 1, 2]);
  assert.equal(normal.isFinalDepth(2), false);
  assert.equal(normal.isFinalDepth(3), true);
  assert.equal(normal.depthQBonus(3), 0);
  assert.equal(normal.eliteCap(1), 0.35);
  assert.equal(normal.spawnWeights(1, 0), STAGES[0].weights);
  assert.equal(normal.bossEnhanced(2, 1), true);
  assert.equal(normal.bossEnhanced(1, 0), false);
  assert.equal(normal.bossEnhanced(3, 2), false);
  assert.equal(normal.bossDrops('ormun'), 2);
  assert.equal(normal.bossDrops('eiron'), 2);
});

test('테마 뽑기: 자리마다 STAGE_SLOTS 안에서 판 시드로 고르고 같은 시드는 같은 결과', () => {
  for (const seed of [0, 1, 11, 123456, 0x7fffffff, -5]) {
    for (let d = 1; d <= 3; d++) {
      const idx = normal.stageIndexFor(d, seed);
      assert.ok(STAGE_SLOTS[d - 1].includes(idx));
      assert.equal(STAGES[idx].slot, d - 1);
      assert.equal(normal.stageIndexFor(d, seed), idx);
    }
    for (let d = 1; d <= 12; d++) assert.equal(STAGES[infinite.stageIndexFor(d, seed)].slot, (d - 1) % 3);
  }
  const bits = new Set();
  for (let seed = 0; seed < 64; seed++) for (let slot = 0; slot < 3; slot++) bits.add(themePick(seed, slot));
  assert.deepEqual([...bits].sort(), [0, 1], '뽑기 비트가 0과 1 모두 나온다');
});

test('배치 번호: 0~3이 모두 나오고 같은 시드와 깊이는 같은 값', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 200; seed++) {
    for (let d = 1; d <= 3; d++) {
      const a = arrangementOf(seed, d);
      assert.ok(a >= 0 && a < ARRANGE_COUNT);
      assert.equal(arrangementOf(seed, d), a);
      seen.add(a);
    }
  }
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3]);
});

test('normal: 깊이 완료는 빈 보고, 기록 불변', () => {
  const save = createDefaultSave();
  const rep = normal.onDepthComplete(save, fakeRun(1, 3, 100, 5), createRng(1));
  assert.deepEqual(rep, { recordUpdated: false, rewards: [] });
  assert.deepEqual(save.infinite, {});
});

test('infinite: 스테이지 순환과 끝 판정', () => {
  const slotOf = (d) => STAGES[infinite.stageIndexFor(d)].slot;
  assert.deepEqual([1, 4, 5, 6].map(slotOf), [0, 0, 1, 2]);
  assert.notEqual(infinite.stageIndexFor(1), infinite.stageIndexFor(4)); // 한 바퀴 돌면 같은 자리의 다른 테마
  assert.equal(infinite.stageIndexFor(1), infinite.stageIndexFor(7));
  assert.equal(infinite.isFinalDepth(100), false);
  assert.equal(infinite.eliteCap(5), 0.5);
});

test('infinite: 깊이 보정', () => {
  for (const d of [1, 2, 3]) assert.equal(infinite.depthQBonus(d), 0);
  assert.equal(infinite.depthQBonus(4), 0.25);
  assert.equal(infinite.depthQBonus(9), 1.5);
  assert.equal(infinite.depthQBonus(20), 1.5);
});

test('infinite: 깊이 4부터 정거장 가중치', () => {
  assert.equal(infinite.spawnWeights(3, 2), STAGES[2].weights);
  assert.equal(infinite.spawnWeights(1, 0), STAGES[0].weights);
  assert.equal(infinite.spawnWeights(2, 1), STAGES[1].weights);
  assert.equal(infinite.spawnWeights(4, 0), STAGES[2].weights);
  assert.equal(infinite.spawnWeights(5, 1), STAGES[2].weights);
});

test('infinite: 오르문 강화', () => {
  assert.equal(infinite.bossEnhanced(2, 1), true);
  assert.equal(infinite.bossEnhanced(4, 0), true);
  assert.equal(infinite.bossEnhanced(5, 1), true);
  assert.equal(infinite.bossEnhanced(1, 0), false);
});

test('canEnter', () => {
  const save = createDefaultSave();
  save.unlockedTier = 3;
  save.clearedTier = 2;
  assert.equal(normal.canEnter(save, 3), true);
  assert.equal(normal.canEnter(save, 4), false);
  assert.equal(infinite.canEnter(save, 2), true);
  assert.equal(infinite.canEnter(save, 3), false);
  save.clearedTier = 0;
  assert.equal(infinite.canEnter(save, 1), false);
});

test('기록 보상: 깊이 4', () => {
  const save = createDefaultSave();
  const rng = createRng(5);
  const T = 2;
  const rep = infinite.onDepthComplete(save, fakeRun(T, 4, 300.7, 40), rng);
  assert.equal(rep.recordUpdated, true);
  assert.equal(rep.rewards.length, 1);
  assert.equal(rep.rewards[0].gold, 400 * T);
  assert.equal(save.gold, 400 * T);
  assert.equal(save.materials.glow, 1);
  const rec = getInfRecord(save, T);
  assert.deepEqual(rec.claimed, [4]);
  assert.equal(rec.bestDepth, 4);
  assert.equal(rec.bestTimeSec, 300);
  assert.equal(rec.bestKills, 40);
  // 같은 깊이 두 번째는 보상 없음, 더 느리면 기록 불변
  const rep2 = infinite.onDepthComplete(save, fakeRun(T, 4, 400, 50), rng);
  assert.equal(rep2.recordUpdated, false);
  assert.deepEqual(rep2.rewards, []);
  assert.equal(save.gold, 400 * T);
  assert.equal(rec.bestTimeSec, 300);
  // 더 빠르면 시간과 처치 수만 갱신
  const rep3 = infinite.onDepthComplete(save, fakeRun(T, 4, 200, 30), rng);
  assert.equal(rep3.recordUpdated, true);
  assert.deepEqual(rep3.rewards, []);
  assert.equal(rec.bestTimeSec, 200);
  assert.equal(rec.bestKills, 30);
});

test('기록 보상: 깊이 1~3과 5는 보상 없음, 기록은 갱신', () => {
  const save = createDefaultSave();
  const rng = createRng(2);
  for (const d of [1, 2, 3, 5]) {
    const rep = infinite.onDepthComplete(save, fakeRun(1, d, 10 * d, d), rng);
    assert.equal(rep.recordUpdated, true);
    assert.equal(rep.rewards.length, 0);
  }
  assert.equal(save.gold, 0);
  assert.equal(getInfRecord(save, 1).bestDepth, 5);
});

test('기록 보상: 깊이 6 장비', () => {
  const save = createDefaultSave();
  const rng = createRng(9);
  const T = 3;
  const run = fakeRun(T, 6, 900, 100);
  const rep = infinite.onDepthComplete(save, run, rng);
  const item = rep.rewards[0].item;
  assert.ok(item);
  assert.ok(item.rarity === RARITIES.findIndex((r) => r.id === 'legendary') || item.setId !== null || item.uniqueId !== null);
  assert.ok(item.ilvl >= 1 && item.ilvl <= 30);
  assert.equal(item.ilvl, 5 * T);
  assert.equal(run.bagSecured.length, 1);
  assert.equal(run.bagSecured[0], item);
  assert.equal(save.overflow.length, 0);
  assert.equal(rep.rewards[0].gold, 800 * T);
  assert.equal(save.materials.glow, 1);
});

test('기록 보상: 가방이 차면 overflow', () => {
  const save = createDefaultSave();
  const stage = new Array(20).fill({});
  const secured = new Array(10).fill({});
  const run = fakeRun(1, 10, 1000, 200, stage, secured);
  const rep = infinite.onDepthComplete(save, run, createRng(4));
  assert.ok(rep.rewards[0].item);
  assert.equal(run.bagSecured.length, 10);
  assert.equal(save.overflow.length, 1);
  assert.equal(save.overflow[0], rep.rewards[0].item);
  assert.equal(save.materials.glow, 2);
});

test('기록은 등급마다 따로', () => {
  const save = createDefaultSave();
  infinite.onDepthComplete(save, fakeRun(1, 4, 100, 10), createRng(1));
  infinite.onDepthComplete(save, fakeRun(2, 4, 100, 10), createRng(1));
  assert.equal(save.gold, 400 + 800);
  assert.deepEqual(getInfRecord(save, 1).claimed, [4]);
  assert.deepEqual(getInfRecord(save, 2).claimed, [4]);
});

test('previewNext', () => {
  const save = createDefaultSave();
  const run = fakeRun(1, 3, 100, 10);
  infinite.onDepthComplete(save, run, createRng(1));
  let p = infinite.previewNext(save, run);
  assert.equal(p.depth, 4);
  assert.equal(p.stageName, STAGES[infinite.stageIndexFor(4, run.seed)].name);
  assert.equal(p.qBonus, 0.25);
  assert.equal(p.bestDepth, 3);
  assert.equal(p.nextRewardDepth, 4);
  assert.equal(p.remaining, 1);
  const run4 = fakeRun(1, 4, 120, 12);
  infinite.onDepthComplete(save, run4, createRng(1));
  p = infinite.previewNext(save, run4);
  assert.equal(p.nextRewardDepth, 6);
  assert.equal(p.remaining, 2);
  const run12 = fakeRun(1, 12, 120, 12);
  infinite.onDepthComplete(save, run12, createRng(1));
  p = infinite.previewNext(save, run12);
  assert.equal(p.nextRewardDepth, null);
  assert.equal(p.remaining, null);

  const n = normal.previewNext(save, fakeRun(1, 1, 10, 0));
  assert.equal(n.depth, 2);
  assert.equal(n.stageName, STAGES[normal.stageIndexFor(2, 0)].name);
  assert.equal(n.qBonus, 0);
  assert.equal(n.nextRewardDepth, null);
});

test('bossRelic: 보통 모드는 마지막 깊이의 보스만 신호기를 떨구지 않고, 무한 모드는 늘 떨군다', () => {
  assert.equal(normal.bossRelic({ depth: 1 }), true);
  assert.equal(normal.bossRelic({ depth: NORMAL_DEPTHS - 1 }), true);
  assert.equal(normal.bossRelic({ depth: NORMAL_DEPTHS }), false);
  assert.equal(infinite.bossRelic({ depth: 99 }), true);
});
