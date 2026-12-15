import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/rng.js';
import { createInputState } from '../src/state.js';
import { getMode } from '../src/modes.js';
import { createDefaultSave } from '../src/save.js';
import { equipFromBag } from '../src/inventory.js';
import { BAG_SIZE, STASH_SIZE, LEVEL_CAP, XP_BASE, XP_STEP, THREAT_DMG_FACTOR } from '../src/constants.js';
import { LEVEL_CARDS } from '../src/kits.js';
import {
  threatValue, threatLabel, targetEnemyCount, eliteChance, tierHpMult, tierDmgMult, tierQ,
  enemyHpScale, enemyDmgScale, beginRun, refreshPlayerStats, addToBag, grantXp,
  settleDepthComplete, settleRunEnd, flushTally, recoverPendingRun, secureStage, refreshRun, flushLoot,
  rollChoice, applyPick, policyPick,
} from '../src/runlogic.js';

const near = (a, b, e = 0.005) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);

// RunMode 모양의 가짜 객체. modes.js를 쓰지 않는다.
function fakeMode(over) {
  const calls = { depthComplete: 0 };
  const mode = {
    id: 'fakeA', name: '가짜 A', showDepth: false, hasClearReward: true, unlocksTier: true,
    canEnter: () => true,
    stageIndexFor: (d) => d - 1,
    isFinalDepth: (d) => d >= 2,
    depthQBonus: () => 0, eliteCap: () => 0.35,
    spawnWeights: () => null, bossEnhanced: () => false, bossDrops: () => 2, bossRelic: () => false,
    onDepthComplete(save, run) {
      calls.depthComplete++;
      return { recordUpdated: true, rewards: [] };
    },
    previewNext: () => null,
    ...over,
  };
  mode.calls = calls;
  return mode;
}

function item(id, rarity, ilvl, extra) {
  return {
    id, slot: 'head', weaponType: null, rarity, ilvl, affixes: [], uniqueId: null, setId: null,
    enh: 0, rerollIndex: null, rerollCount: 0, locked: false, ...extra,
  };
}

function newRun(mode, tier = 1, saveIn) {
  const save = saveIn || createDefaultSave();
  const run = beginRun(save, mode || fakeMode(), tier, 7, createInputState());
  return { save, run };
}

test('위협도: 기획 13.3 표 값', () => {
  near(threatValue(3.5 * 60, 1), 1.28);
  near(threatValue(14 * 60, 3), 2.62);
  near(threatValue(27 * 60, 6), 4.41);
  assert.equal(threatValue(0, 1), 1);
});

test('위협도 단계 이름', () => {
  assert.equal(threatLabel(1.0), '잔잔함');
  assert.equal(threatLabel(1.5), '거셈');
  assert.equal(threatLabel(2.2), '사나움');
  assert.equal(threatLabel(9), '붕괴');
});

test('적 목표 수: C=1 T=1은 15, 충전 중은 1.5배와 상한 40', () => {
  assert.equal(targetEnemyCount(1, 1, false), 15);
  assert.equal(targetEnemyCount(1, 1, true), 22.5);
  assert.equal(targetEnemyCount(6, 6, false), 40);
  assert.equal(targetEnemyCount(3, 3, true), 40);
});

test('정예 확률: 0.02와 상한 인자', () => {
  near(eliteChance(1, 1, 0.35), 0.02, 1e-9);
  near(eliteChance(8, 6, 0.35), 0.35, 1e-9);
  near(eliteChance(8, 6, 0.5), 0.47, 1e-9);
  near(eliteChance(30, 6, 0.5), 0.5, 1e-9);
});

test('등급 배수와 최종 배율', () => {
  near(tierHpMult(3), 3.24, 1e-9);
  near(tierDmgMult(3), 2.25, 1e-9);
  assert.equal(tierQ(1), 0);
  assert.equal(tierQ(6), 2.5);
  near(enemyHpScale(2, 2), 3.6, 1e-9);
  near(enemyDmgScale(2, 3), 1.5 * (1 + THREAT_DMG_FACTOR * 2), 1e-9);
});

test('beginRun: 시작 장비 복사, 레벨 1, 체력 가득', () => {
  const { save, run } = newRun();
  assert.equal(run.equipped.weapon, save.stash[0]);
  assert.equal(run.equipped.legs, null);
  assert.equal(run.player.level, 1);
  near(run.player.stats.maxHp, 226, 1e-6);
  assert.equal(run.player.hp, run.player.stats.maxHp);
  assert.equal(run.autoSalvage, 'off');
  assert.equal(run.mode.id, 'fakeA');
});

test('refreshPlayerStats: 체력 비율 유지', () => {
  const { run } = newRun();
  run.player.hp = run.player.stats.maxHp / 2;
  run.player.level = 5;
  refreshPlayerStats(run);
  near(run.player.hp / run.player.stats.maxHp, 0.5, 1e-9);
  assert.ok(run.player.stats.maxHp > 226);
});

test('grantXp: 레벨업과 회복, 레벨 상한', () => {
  const { run } = newRun();
  run.player.hp = 1;
  assert.equal(grantXp(run, XP_BASE - 1), 0);
  assert.equal(grantXp(run, 1), 1);
  assert.equal(run.player.level, 2);
  assert.equal(run.player.xpNext, XP_BASE + XP_STEP);
  assert.ok(run.player.hp > 1);
  assert.equal(run.fx.count, 1);
  grantXp(run, 1e7);
  assert.equal(run.player.level, LEVEL_CAP);
  assert.equal(grantXp(run, 1000), 0);
});

test('가방: 30칸까지 쌓고 가득이면 가장 낮은 장비를 분해', () => {
  const { run } = newRun();
  for (let i = 0; i < BAG_SIZE; i++) {
    const r = addToBag(run, item('a' + i, 2, 10 + i));
    assert.equal(r.kept, true);
  }
  assert.equal(run.bagSecured.length, BAG_SIZE);
  // 새 장비가 더 높으면 가장 낮은 기존 장비(ilvl 10)가 분해된다
  const r = addToBag(run, item('hi', 3, 5));
  assert.equal(r.kept, true);
  assert.equal(r.salvaged.id, 'a0');
  assert.equal(run.bagSecured.length, BAG_SIZE);
  assert.ok(run.loot.scrap > 0);
  // 새 장비가 가장 낮으면 새 장비가 분해된다
  const r2 = addToBag(run, item('low', 0, 1));
  assert.equal(r2.kept, false);
  assert.equal(r2.salvaged.id, 'low');
  assert.equal(run.bagSecured.length, BAG_SIZE);
});

test('가방: 잠금 장비는 분해하지 않고 가방 30칸은 잠금 장비를 포함해 센다', () => {
  const { run } = newRun();
  for (let i = 0; i < 10; i++) run.bagSecured.push(item('s' + i, 0, 1, { locked: true }));
  for (let i = 0; i < 20; i++) run.bagSecured.push(item('t' + i, 2, 5));
  const r = addToBag(run, item('n', 3, 5));
  assert.equal(r.kept, true);
  assert.equal(r.salvaged.rarity, 2);
  assert.equal(run.bagSecured.length, 30);
  assert.equal(run.bagSecured.filter((x) => x.locked).length, 10);
});

test('자동 분해: 일반만, 고급 이하', () => {
  const { run } = newRun();
  run.autoSalvage = 'common';
  assert.equal(addToBag(run, item('c', 0, 5)).kept, false);
  assert.equal(addToBag(run, item('u', 1, 5)).kept, true);
  run.autoSalvage = 'uncommon';
  assert.equal(addToBag(run, item('u2', 1, 5)).kept, false);
  assert.equal(addToBag(run, item('r', 2, 5)).kept, true);
  assert.equal(run.loot.scrap, 1 + 3);
});

test('settleDepthComplete: 골드, 자원 이동, 확보, pendingRun, 보고', () => {
  const mode = fakeMode();
  const { save, run } = newRun(mode, 2);
  run.loot.gold = 50; run.loot.scrap = 7; run.loot.glow = 1;
  run.bagStage.push(item('x', 2, 8));
  run.flux = 120; run.runTime = 99; run.depth = 1;
  const rep = settleDepthComplete(save, run, createRng(1));
  assert.equal(save.gold, 300 + 50);
  assert.equal(save.materials.scrap, 7);
  assert.equal(save.materials.glow, 1);
  assert.equal(run.loot.gold, 0);
  assert.equal(run.bagStage.length, 0);
  assert.equal(run.bagSecured.length, 1);
  assert.equal(mode.calls.depthComplete, 1);
  assert.equal(run.lastReport, rep);
  assert.deepEqual(
    { mode: save.pendingRun.mode, tier: save.pendingRun.tier, depth: save.pendingRun.depth, timeSec: save.pendingRun.timeSec, gold: save.pendingRun.gold },
    { mode: 'fakeA', tier: 2, depth: 1, timeSec: 99, gold: 120 },
  );
  assert.equal(save.pendingRun.securedItems[0].id, 'x');
});

test('정산 완주: 가방 전부, 섬광 1:1, 보상, 해금, clearedTier, 안내', () => {
  const { save, run } = newRun(fakeMode(), 1);
  const base = save.stash.length;
  run.depth = 2;
  run.bagSecured.push(item('a', 2, 3));
  run.bagStage.push(item('b', 2, 3));
  run.flux = 80;
  run.loot.gold = 10;
  save.pendingRun = { mode: 'fakeA', tier: 1, depth: 1, timeSec: 1, securedItems: [], gold: 0 };
  const s = settleRunEnd(save, run, 'clear', createRng(3));
  assert.equal(s.how, 'clear');
  assert.equal(s.items.length, 2);
  assert.equal(s.fluxConverted, 80);
  assert.equal(s.gold, 10 + 80 + 500);
  assert.equal(save.gold, 590);
  assert.ok(s.rewardItem);
  assert.equal(save.stash.length, base + 3);
  assert.equal(save.unlockedTier, 2);
  assert.equal(s.unlockedTier, 2);
  assert.equal(save.clearedTier, 1);
  assert.equal(save.stats.clears, 1);
  assert.equal(s.infiniteHint, true);
  assert.equal(save.hints.infiniteUnlocked, true);
  assert.equal(save.pendingRun, null);
  assert.equal(s.depth, 2);
  // 두 번째 완주에서는 안내가 없다
  const again = newRun(fakeMode(), 1, save);
  again.run.depth = 2;
  assert.equal(settleRunEnd(save, again.run, 'clear', createRng(4)).infiniteHint, false);
});

test('정산 완주 아님: 마지막 깊이가 아니면 귀환으로 처리', () => {
  const { save, run } = newRun(fakeMode(), 1);
  run.depth = 1;
  const s = settleRunEnd(save, run, 'clear', createRng(3));
  assert.equal(s.how, 'return');
  assert.equal(save.unlockedTier, 1);
  assert.equal(s.rewardItem, null);
});

test('정산 귀환: 장비와 섬광, 해금 없음', () => {
  const { save, run } = newRun(fakeMode(), 1);
  run.depth = 1;
  run.bagSecured.push(item('a', 2, 3));
  run.flux = 40;
  const g = save.gold;
  const s = settleRunEnd(save, run, 'return', createRng(3));
  assert.equal(s.items.length, 1);
  assert.equal(save.gold, g + 40);
  assert.equal(save.unlockedTier, 1);
  assert.equal(save.stats.clears, 0);
});

test('정산 사망: 주운 장비는 전부 보관함으로 가고 섬광만 잃는다, 자원은 남음', () => {
  const { save, run } = newRun(fakeMode(), 1);
  run.depth = 2;
  run.bagSecured.push(item('a', 2, 3));
  run.bagStage.push(item('b', 2, 3));
  run.flux = 500;
  run.loot.scrap = 9;
  const g = save.gold;
  const s = settleRunEnd(save, run, 'death', createRng(3));
  assert.deepEqual(s.items.map((i) => i.id), ['a', 'b']);
  assert.deepEqual(s.lostItems, []);
  assert.equal(save.gold, g);
  assert.equal(save.materials.scrap, 9);
  assert.equal(save.stats.deaths, 1);
  assert.equal(s.depth, 1);
  assert.ok(save.stash.some((i) => i.id === 'b'));
});

test('정산 포기: 섬광은 pendingRun.gold만 환전', () => {
  const { save, run } = newRun(fakeMode(), 1);
  run.depth = 2;
  run.flux = 500;
  save.pendingRun = { mode: 'fakeA', tier: 1, depth: 1, timeSec: 5, securedItems: [], gold: 60 };
  const g = save.gold;
  const s = settleRunEnd(save, run, 'abandon', createRng(3));
  assert.equal(s.fluxConverted, 60);
  assert.equal(save.gold, g + 60);
  assert.equal(save.stats.deaths, 0);
});

test('방식 플래그: 보상과 해금이 꺼진 방식은 해금과 pity를 바꾸지 않음', () => {
  const mode = fakeMode({ id: 'fakeB', hasClearReward: false, unlocksTier: false, isFinalDepth: () => false });
  const { save, run } = newRun(mode, 1);
  run.depth = 5;
  save.pity = 2;
  run.flux = 30;
  const g = save.gold;
  const s = settleRunEnd(save, run, 'clear', createRng(3));
  assert.equal(s.how, 'return');
  assert.equal(save.pity, 2);
  assert.equal(save.unlockedTier, 1);
  assert.equal(save.clearedTier, 0);
  assert.equal(save.gold, g + 30);
  // 보상 있고 해금 없는 방식의 완주도 해금을 바꾸지 않음
  const m2 = fakeMode({ unlocksTier: false });
  const r2 = newRun(m2, 1);
  r2.run.depth = 2;
  settleRunEnd(r2.save, r2.run, 'clear', createRng(3));
  assert.equal(r2.save.unlockedTier, 1);
});

test('보관함이 가득이면 임시 수령함으로', () => {
  const { save, run } = newRun(fakeMode(), 1);
  while (save.stash.length < STASH_SIZE - 1) save.stash.push(item('f' + save.stash.length, 0, 1));
  run.depth = 1;
  run.bagSecured.push(item('a', 2, 3), item('b', 2, 3), item('c', 2, 3));
  const s = settleRunEnd(save, run, 'return', createRng(3));
  assert.equal(save.stash.length, STASH_SIZE);
  assert.equal(save.overflow.length, 2);
  assert.equal(s.toOverflow, 2);
});

test('recoverPendingRun: 없으면 null, 있으면 귀환 처리하고 기록은 건드리지 않음', () => {
  const save = createDefaultSave();
  assert.equal(recoverPendingRun(save), null);
  save.infinite['1'] = { bestDepth: 4, bestTimeSec: 100, bestKills: 50, claimed: [4] };
  const before = JSON.stringify(save.infinite);
  save.pendingRun = {
    mode: 'fakeA', tier: 1, depth: 4, timeSec: 100, gold: 70,
    securedItems: [item('r1', 3, 5)],
  };
  const g = save.gold;
  const s = recoverPendingRun(save);
  assert.equal(s.how, 'return');
  assert.equal(s.modeId, 'fakeA');
  assert.equal(s.depth, 4);
  assert.equal(save.gold, g + 70);
  assert.ok(save.stash.some((i) => i.id === 'r1'));
  assert.equal(save.pendingRun, null);
  assert.equal(JSON.stringify(save.infinite), before);
  assert.equal(s.recordUpdated, false);
  assert.equal(recoverPendingRun(save), null);
});

test('recoverPendingRun: 복구한 완주가 완주 횟수를 올려 인양사가 열리면 newChars에 담는다', () => {
  const save = createDefaultSave();
  assert.equal(save.stats.clears, 0);
  save.pendingRun = { mode: 'fakeA', tier: 1, depth: 2, timeSec: 100, gold: 0, final: true, securedItems: [] };
  const s = recoverPendingRun(save, createRng(5), fakeMode());
  assert.equal(s.how, 'clear');
  assert.ok(s.newChars.includes('garam'), JSON.stringify(s.newChars));
  assert.ok(save.chars.unlocked.includes('garam'));
});

function dropAt(run, i, it) {
  run.drops[i].active = true;
  run.drops[i].item = it;
}

test('grantXp: 체력 0이면 레벨업 회복 없음', () => {
  const { run } = newRun();
  run.player.hp = 0;
  assert.equal(grantXp(run, XP_BASE), 1);
  assert.equal(run.player.hp, 0);
});

test('secureStage: 완료 뒤 바닥 드롭을 확보하고 귀환 뒤 보관함에 있음', () => {
  const mode = fakeMode();
  const { save, run } = newRun(mode, 1);
  run.depth = 1;
  run.bagStage.push(item('s1', 2, 5));
  settleDepthComplete(save, run, createRng(1));
  assert.equal(save.pendingRun.securedItems.length, 1);
  dropAt(run, 0, item('late1', 3, 6));
  dropAt(run, 3, item('boss1', 4, 9));
  run.loot.scrap = 4;
  const kept = secureStage(save, run);
  assert.equal(kept, 2);
  assert.equal(run.drops[0].active, false);
  assert.equal(run.drops[3].item, null);
  assert.equal(run.bagStage.length, 0);
  assert.deepEqual(run.bagSecured.map((i) => i.id), ['s1', 'late1', 'boss1']);
  assert.equal(save.materials.scrap, 4);
  assert.equal(run.loot.scrap, 0);
  assert.deepEqual(save.pendingRun.securedItems.map((i) => i.id), ['s1', 'late1', 'boss1']);
  const g = save.gold;
  const s = settleRunEnd(save, run, 'return', createRng(2));
  assert.equal(s.how, 'return');
  assert.equal(save.gold, g + run.flux);
  for (const id of ['s1', 'late1', 'boss1']) assert.ok(save.stash.some((i) => i.id === id), id);
});

test('secureStage: 자동 분해는 재료로, 가방이 가득이면 기획 9.5 규칙', () => {
  const { save, run } = newRun(fakeMode(), 1);
  run.autoSalvage = 'common';
  dropAt(run, 0, item('c', 0, 3));
  assert.equal(secureStage(save, run), 0);
  assert.equal(run.bagSecured.length, 0);
  assert.ok(save.materials.scrap > 0);
  run.autoSalvage = 'off';
  for (let i = 0; i < BAG_SIZE; i++) run.bagSecured.push(item('b' + i, 2, 5));
  dropAt(run, 1, item('top', 5, 20));
  secureStage(save, run);
  assert.equal(run.bagSecured.length, BAG_SIZE);
  assert.ok(run.bagSecured.some((i) => i.id === 'top'));
});

test('settleRunEnd 귀환: 남은 bagStage도 장비에 합친다', () => {
  const { save, run } = newRun(fakeMode(), 1);
  run.depth = 1;
  run.bagSecured.push(item('a', 2, 3));
  run.bagStage.push(item('b', 2, 3));
  const s = settleRunEnd(save, run, 'return', createRng(3));
  assert.equal(s.items.length, 2);
  assert.ok(save.stash.some((i) => i.id === 'b'));
});

test('refreshRun: 결과 화면 장착 뒤 무기가 바뀌고 복구에서 장비가 중복되거나 사라지지 않음', () => {
  const { save, run } = newRun(fakeMode(), 1);
  run.depth = 2;
  const w = item('w2', 3, 10, { slot: 'weapon', weaponType: 'cannon' });
  run.bagStage.push(w);
  settleDepthComplete(save, run, createRng(1));
  assert.equal(run.player.stats.weaponType, 'rifle');
  assert.equal(equipFromBag(save, run.bagSecured, 0).ok, true);
  refreshRun(run, save);
  assert.equal(run.equipped.weapon.id, 'w2');
  assert.equal(run.player.stats.weaponType, 'cannon');
  assert.deepEqual(save.pendingRun.securedItems.map((i) => i.id), ['start-weapon']);
  const ids = (list) => list.map((i) => i.id);
  const recovered = JSON.parse(JSON.stringify(save));
  const s = recoverPendingRun(recovered);
  assert.equal(s.how, 'return');
  const all = ids(recovered.stash).concat(ids(recovered.overflow));
  assert.equal(new Set(all).size, all.length);
  assert.ok(all.includes('w2'));
  assert.ok(all.includes('start-weapon'));
  assert.equal(all.filter((id) => id === 'w2').length, 1);
});

test('settleRunEnd: 완주 정산 뒤 귀환이 와도 두 번 지급하지 않음', () => {
  const { save, run } = newRun(fakeMode(), 1);
  run.depth = 2;
  run.bagSecured.push(item('a', 2, 3));
  run.flux = 100;
  const first = settleRunEnd(save, run, 'clear', createRng(3));
  assert.equal(first.how, 'clear');
  const snap = JSON.stringify(save);
  const second = settleRunEnd(save, run, 'return', createRng(3));
  assert.equal(second, first);
  assert.equal(JSON.stringify(save), snap);
  assert.equal(save.stash.filter((i) => i.id === 'a').length, 1);
  assert.equal(recoverPendingRun(save), null);
});

test('pendingRun.final: 마지막 깊이 완료 때만 켜지고 secureStage가 유지', () => {
  const mode = fakeMode();
  const { save, run } = newRun(mode, 1);
  run.depth = 1;
  settleDepthComplete(save, run, createRng(1));
  assert.equal(save.pendingRun.final, false);
  run.depth = 2;
  settleDepthComplete(save, run, createRng(1));
  assert.equal(save.pendingRun.final, true);
  secureStage(save, run);
  assert.equal(save.pendingRun.final, true);
});

test('recoverPendingRun: final이면 완주로 정산(보상, 해금, 골드), 두 번 지급 없음', () => {
  const save = createDefaultSave();
  const mode = fakeMode();
  save.pendingRun = {
    mode: 'fakeA', tier: 1, depth: 2, timeSec: 100, gold: 70, final: true,
    securedItems: [item('r1', 3, 5)],
  };
  const g = save.gold;
  const base = save.stash.length;
  const s = recoverPendingRun(save, createRng(5), mode);
  assert.equal(s.how, 'clear');
  assert.equal(s.gold, 70 + 500);
  assert.equal(save.gold, g + 70 + 500);
  assert.ok(s.rewardItem);
  assert.equal(save.stash.length, base + 2);
  assert.equal(save.unlockedTier, 2);
  assert.equal(save.stats.clears, 1);
  assert.equal(save.pendingRun, null);
  assert.equal(recoverPendingRun(save, createRng(5), mode), null);
});

test('recoverPendingRun: final이 아니거나 mode를 못 받으면 귀환 처리', () => {
  const mode = fakeMode();
  const a = createDefaultSave();
  a.pendingRun = { mode: 'fakeA', tier: 1, depth: 2, timeSec: 1, gold: 5, final: false, securedItems: [] };
  assert.equal(recoverPendingRun(a, createRng(1), mode).how, 'return');
  const b = createDefaultSave();
  b.pendingRun = { mode: 'fakeA', tier: 1, depth: 2, timeSec: 1, gold: 5, final: true, securedItems: [] };
  assert.equal(recoverPendingRun(b, createRng(1), null).how, 'return');
  assert.equal(b.unlockedTier, 1);
});

test('flushLoot: 즉시 저장에 옮기고 사망 정산에서 중복 지급하지 않으며 요약 골드에 포함', () => {
  const { save, run } = newRun(fakeMode(), 1);
  assert.equal(flushLoot(save, run), false);
  run.loot.gold = 30; run.loot.scrap = 4;
  assert.equal(flushLoot(save, run), true);
  assert.equal(save.gold, 30);
  assert.equal(save.materials.scrap, 4);
  assert.equal(run.loot.gold, 0);
  run.loot.gold = 5;
  flushLoot(save, run);
  run.depth = 1;
  const s = settleRunEnd(save, run, 'death', createRng(1));
  assert.equal(save.gold, 35);
  assert.equal(save.materials.scrap, 4);
  assert.equal(s.gold, 35);
});

test('flushLoot: 탭을 닫아도(정산 없이) 얻은 값이 저장에 남고 깊이 완료 정산에서 다시 더하지 않음', () => {
  const { save, run } = newRun(fakeMode(), 1);
  run.loot.gold = 12; run.loot.dust = 2;
  flushLoot(save, run);
  const snap = JSON.stringify({ g: save.gold, m: save.materials });
  assert.equal(save.gold, 12);
  run.depth = 1;
  settleDepthComplete(save, run, createRng(1));
  assert.equal(save.gold, 12 + 150);
  assert.equal(save.materials.dust, 2);
  assert.ok(snap.length > 0);
});

// ---- 레벨 업 카드(스킬 설계 1.3, 1.5) ----
const CAT = (id) => LEVEL_CARDS[id].cat;

test('카드: grantXp가 오른 레벨 수만큼 pendingPicks를 올린다', () => {
  const { run } = newRun();
  const p = run.player;
  assert.equal(p.pendingPicks, 0);
  assert.equal(grantXp(run, XP_BASE), 1);
  assert.equal(p.pendingPicks, 1);
  const gained = grantXp(run, 1e7);
  assert.equal(p.pendingPicks, 1 + gained);
  assert.equal(p.level, LEVEL_CAP);
  assert.equal(p.pendingPicks, LEVEL_CAP - 1);
  assert.equal(grantXp(run, 100), 0);
  assert.equal(p.pendingPicks, LEVEL_CAP - 1);
});

test('카드: rollChoice는 범주마다 한 장씩 보여 주고 상한에 닿은 카드는 내지 않는다', () => {
  const { run } = newRun();
  const ch = run.choice;
  for (let t = 0; t < 200; t++) {
    assert.equal(rollChoice(run), 3);
    assert.deepEqual([CAT(ch.ids[0]), CAT(ch.ids[1]), CAT(ch.ids[2])], ['attack', 'survival', 'mobility']);
  }
  const p = run.player;
  p.cards.overload = 5; p.cards.rapid = 5;   // 공격 중 상한 없는 edge만 남는다
  p.cards.buffer = 5; p.cards.mend = 4;      // 생존 중 plating만 남는다
  for (let t = 0; t < 50; t++) {
    rollChoice(run);
    assert.equal(ch.ids[0], 'edge');
    assert.equal(ch.ids[1], 'plating');
  }
});

test('카드: 기동 카드를 11장 다 고르면 기동 칸 없이 2장만 보여 준다', () => {
  const { run } = newRun();
  const p = run.player;
  p.cards.stride = 4; p.cards.thruster = 4; p.cards.afterimage = 3;
  for (let t = 0; t < 50; t++) {
    assert.equal(rollChoice(run), 2);
    assert.equal(run.choice.n, 2);
    assert.equal(run.choice.ids[2], null);
    assert.deepEqual([CAT(run.choice.ids[0]), CAT(run.choice.ids[1])], ['attack', 'survival']);
  }
});

test('카드: 같은 시드면 같은 카드가 나오고 카드 굴림은 전투 난수 run.rng를 쓰지 않는다', () => {
  const a = newRun().run;
  const b = newRun().run;
  const seqA = [];
  const seqB = [];
  for (let i = 0; i < 20; i++) {
    rollChoice(a); seqA.push(a.choice.ids.join());
    rollChoice(b); seqB.push(b.choice.ids.join());
  }
  assert.deepEqual(seqA, seqB);
  assert.ok(new Set(seqA).size > 1, '굴릴 때마다 달라진다');
  const c = newRun().run;
  const d = newRun().run;
  for (let i = 0; i < 30; i++) rollChoice(c);
  for (let i = 0; i < 10; i++) assert.equal(c.rng.next(), d.rng.next());
});

test('카드: applyPick은 장수, 남은 선택, 능력치, 점멸 대기시간을 갱신하고 체력 비율을 지킨다', () => {
  const { run } = newRun();
  const p = run.player;
  p.pendingPicks = 2;
  p.hp = p.stats.maxHp * 0.5;
  const atk0 = p.stats.atk;
  const hp0 = p.stats.maxHp;
  const dash0 = p.cdMax.dash;
  run.choice.ids[0] = 'edge'; run.choice.ids[1] = 'plating'; run.choice.ids[2] = 'thruster'; run.choice.n = 3; run.choice.open = true;
  assert.equal(applyPick(run, 0), true);
  assert.equal(p.cards.edge, 1);
  assert.equal(p.pendingPicks, 1);
  assert.equal(p.pickCount, 1);
  assert.equal(run.choice.open, false);
  assert.equal(run.choice.n, 0);
  near(p.stats.atk, atk0 * (1 + 0.08) , 0.5);   // 레벨 1: 배수 1 + 0.08
  run.choice.ids[0] = 'edge'; run.choice.ids[1] = 'plating'; run.choice.ids[2] = 'thruster'; run.choice.n = 3;
  assert.equal(applyPick(run, 1), true);
  near(p.stats.maxHp, hp0 * 1.08, 1e-6);
  near(p.hp / p.stats.maxHp, 0.5, 1e-9);
  run.choice.ids[2] = 'thruster'; run.choice.n = 3;
  applyPick(run, 2);
  near(p.cdMax.dash, dash0 * 0.9, 1e-9);
  assert.equal(applyPick(run, 7), false);
  assert.equal(applyPick(run, -1), false);
});

test('카드: 균형 정책은 공격, 생존, 공격, 생존, 기동 순서이고 체력이 40% 미만이면 생존을 고른다', () => {
  const { run } = newRun();
  const cats = [];
  for (let i = 0; i < 10; i++) {
    run.player.pendingPicks = 1;
    rollChoice(run);
    const slot = policyPick(run);
    cats.push(CAT(run.choice.ids[slot]));
    applyPick(run, slot);
  }
  assert.deepEqual(cats, ['attack', 'survival', 'attack', 'survival', 'mobility', 'attack', 'survival', 'attack', 'survival', 'mobility']);
  const p = run.player;
  p.hp = p.stats.maxHp * 0.39;
  p.pickCount = 0;   // 순서상 공격 차례
  rollChoice(run);
  assert.equal(CAT(run.choice.ids[policyPick(run)]), 'survival');
  p.hp = p.stats.maxHp * 0.4;
  assert.equal(CAT(run.choice.ids[policyPick(run)]), 'attack');
});

test('카드: 한쪽 정책은 그 범주만 고르고 비었으면 균형 순서를 따른다', () => {
  const { run } = newRun();
  for (const cat of ['attack', 'survival', 'mobility']) {
    run.pickPolicy = cat;
    rollChoice(run);
    assert.equal(CAT(run.choice.ids[policyPick(run)]), cat);
  }
  run.pickPolicy = 'mobility';
  const p = run.player;
  p.cards.stride = 4; p.cards.thruster = 4; p.cards.afterimage = 3;
  rollChoice(run);
  const slot = policyPick(run);
  assert.equal(CAT(run.choice.ids[slot]), 'attack');   // pickCount 0이라 균형 순서의 첫 범주
});

test('할당: 카드 굴림과 선택 적용이 실행 중 힙을 늘리지 않는다', () => {
  const { run } = newRun();
  const p = run.player;
  const cycle = () => {
    for (let i = 0; i < 20; i++) {
      p.cards.edge = 0; p.cards.plating = 0; p.cards.overload = 0; p.cards.buffer = 0;
      p.pendingPicks = 1;
      rollChoice(run);
      applyPick(run, policyPick(run));
    }
  };
  for (let i = 0; i < 50; i++) cycle();
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 400; i++) cycle();
  const grown = process.memoryUsage().heapUsed - before;
  assert.ok(grown < 4 * 1024 * 1024, `힙 증가 ${grown} 바이트`);
});

test('카드: 체력이 낮아 생존을 고른 경우는 균형 순서 칸을 올리지 않는다', () => {
  const { run } = newRun();
  const p = run.player;
  p.hp = p.stats.maxHp * 0.3;
  p.pickCount = 0;   // 순서상 공격 차례
  p.pendingPicks = 1;
  rollChoice(run);
  const slot = policyPick(run);
  assert.equal(CAT(run.choice.ids[slot]), 'survival');
  applyPick(run, slot);
  assert.equal(p.pickCount, 0);
  p.hp = p.stats.maxHp;
  p.pendingPicks = 1;
  rollChoice(run);
  const s2 = policyPick(run);
  assert.equal(CAT(run.choice.ids[s2]), 'attack');
  applyPick(run, s2);
  assert.equal(p.pickCount, 1);
});

// ---- 원정 중 쌓임(무기 스킬 설계 1.1, 1.2, 9장 3단계) ----
import { gainStack } from '../src/runlogic.js';
import { SIDEARMS, BOOSTS } from '../src/data.js';
import { FX } from '../src/constants.js';

function gear(slot, rarity, extra) {
  return item('g-' + slot + '-' + rarity, rarity, 1, { slot, weaponType: slot === 'weapon' ? 'rifle' : null, ...extra });
}
const boostItem = (id) => BOOSTS[id].item;

test('쌓임: 강화 아이템은 등급과 무관하게 한 개가 쌓임 1이다', () => {
  for (const id of ['core', 'eye', 'wick', 'scanner']) {
    const { run } = newRun();
    const before = run.player.stackN[id];
    assert.equal(gainStack(run, boostItem(id)), 1);
    assert.equal(run.player.stackN[id] - before, 1);
  }
});

test('쌓임: 장비를 주워도 쌓임이 오르지 않고 가방에 들어간다', () => {
  const { run } = newRun();
  const snap = JSON.stringify(run.player.stackN);
  for (let r = 0; r < 6; r++) {
    assert.equal(gainStack(run, gear('core', r)), 0);
    addToBag(run, gear('weapon', r, { weaponType: 'shotgun' }));
  }
  assert.equal(JSON.stringify(run.player.stackN), snap);
});

test('쌓임: 강화 아이템 21종 모두 쌓임 칸이 있고 stackN 키가 21개다', () => {
  const { run } = newRun();
  assert.equal(Object.keys(run.player.stackN).length, 21);
  for (const id of Object.keys(BOOSTS)) {
    const before = run.player.stackN[id];
    addToBag(run, boostItem(id));
    assert.equal(run.player.stackN[id], before + 1, id);
  }
  assert.equal(run.bagStage.length, 0);
});

test('쌓임: beginRun은 장착 무기 종류의 쌓임 1을 주고 타이머를 어긋나게 시작한다', () => {
  const save = createDefaultSave();
  const w = item('w1', 0, 1, { slot: 'weapon', weaponType: 'shotgun' });
  save.stash.push(w);
  save.equipped.weapon = 'w1';
  const { run } = newRun(null, 1, save);
  assert.equal(run.player.stackN.shotgun, 1);
  assert.equal(run.player.stackN.rifle, 0);
  near(run.player.sideT[1], SIDEARMS.shotgun.period * 0.25, 1e-6);
  assert.equal(run.effectsDirty, false);
});

test('쌓임: 신호기는 가방에 안 들어가고 쌓임만 오른다', () => {
  const { run } = newRun();
  const r = addToBag(run, { relic: 'scanner', rarity: 3, slot: null, name: '탐사 신호기' });
  assert.equal(r.kept, false);
  assert.equal(r.salvaged, null);
  assert.equal(run.player.stackN.scanner, 1);
  assert.equal(run.bagStage.length, 0);
});

test('쌓임: 주운 뒤 체력 비율을 유지하고, 쌓임 연출 신호를 낸다', () => {
  const { run } = newRun();
  const p = run.player;
  p.hp = p.stats.maxHp / 2;
  run.fx.count = 0;
  gainStack(run, boostItem('module'));
  gainStack(run, boostItem('module'));
  run.fx.count = 0;
  gainStack(run, boostItem('module'));
  near(p.hp / p.stats.maxHp, 0.5, 1e-9);
  assert.ok(p.stats.maxHp > 0);
  const r = run.fx.list[run.fx.count - 1];
  assert.equal(r.type, FX.STACK_GAIN);
  assert.equal(r.a, 3);
  assert.equal(r.b, 1);
  assert.equal(r.c, 2);   // 2에서 3으로 단계 3을 넘었다
  assert.equal(r.ref, 'module');
});

// ---- 12단계: 사망해도 남는 장비와 강화 아이템 환산(무기 스킬 설계 1.6, 1.7) ----
import { syncPendingRun } from '../src/runlogic.js';

test('장비를 주우면 곧바로 확보되고 saveDirty가 켜진다, 강화 아이템은 켜지 않는다', () => {
  const { run } = newRun();
  run.saveDirty = false;
  addToBag(run, BOOSTS.core.item);
  assert.equal(run.saveDirty, false);
  addToBag(run, item('g', 2, 5));
  assert.equal(run.saveDirty, true);
  assert.deepEqual(run.bagSecured.map((i) => i.id), ['g']);
  assert.equal(run.bagStage.length, 0);
});

test('pendingRun: 원정 시작 때 빈 칸이 쓰이고 syncPendingRun이 주운 장비를 복사한다', () => {
  const { save, run } = newRun();
  assert.ok(save.pendingRun);
  assert.equal(save.pendingRun.securedItems.length, 0);
  assert.equal(save.pendingRun.final, false);
  addToBag(run, item('g1', 3, 5));
  addToBag(run, item('g2', 3, 5));
  syncPendingRun(save, run);
  assert.deepEqual(save.pendingRun.securedItems.map((i) => i.id), ['g1', 'g2']);
  const s = recoverPendingRun(save);
  assert.deepEqual(s.items.map((i) => i.id), ['g1', 'g2']);
  assert.equal(save.stash.filter((i) => i.id === 'g1').length, 1);
});

function giveBoosts(run, map) { for (const id of Object.keys(map)) run.player.stackN[id] = map[id]; }

test('환산: 흔함 2 x T, 드묾 3 x T와 3개마다 별가루 1, 전설 10 x T와 별가루 2와 2개마다 핵편 1, 신호기 5 x T와 별가루 1', () => {
  const { save, run } = newRun(null, 2);
  const m0 = { ...save.materials };
  giveBoosts(run, { core: 4, eye: 4, wick: 3, scanner: 1 });
  const s = settleRunEnd(save, run, 'clear', createRng(3));
  // 고철: 흔함 4 x 2 x 2, 드묾 4 x 3 x 2, 전설 3 x 10 x 2, 신호기 1 x 5 x 2
  assert.equal(s.boostMaterials.scrap, 16 + 24 + 60 + 10);
  assert.equal(s.boostMaterials.dust, 1 + 6 + 1);
  assert.equal(s.boostMaterials.shard, 1);
  assert.equal(s.boostCount, 12);
  assert.equal(save.materials.scrap - m0.scrap, 110);
  assert.equal(save.materials.dust - m0.dust, 8);
  assert.equal(save.materials.shard - m0.shard, 1);
});

test('환산: 사망과 포기는 절반(내림), 장착 무기가 준 첫 쌓임은 뺀다', () => {
  for (const how of ['death', 'abandon']) {
    const { save, run } = newRun(null, 1);
    giveBoosts(run, { core: 5, wick: 3 });   // 고철 10 + 30, 별가루 6, 핵편 1
    const m0 = { ...save.materials };
    const s = settleRunEnd(save, run, how, createRng(3));
    assert.equal(s.boostMaterials.scrap, 20);
    assert.equal(s.boostMaterials.dust, 3);
    assert.equal(s.boostMaterials.shard, 0);
    assert.equal(save.materials.scrap - m0.scrap, 20);
  }
  const save = createDefaultSave();
  const w = item('w1', 0, 1, { slot: 'weapon', weaponType: 'shotgun' });
  save.stash.push(w);
  save.equipped.weapon = 'w1';
  const { run } = newRun(null, 1, save);
  assert.equal(run.player.stackN.shotgun, 1);
  const s = settleRunEnd(save, run, 'return', createRng(3));
  assert.equal(s.boostCount, 0);
  assert.equal(s.boostMaterials.scrap, 0);
});

test('환산: 창을 닫아 복구할 때는 환산이 없다', () => {
  const { save, run } = newRun();
  giveBoosts(run, { core: 9 });
  addToBag(run, item('g1', 3, 5));
  syncPendingRun(save, run);
  const m0 = { ...save.materials };
  const s = recoverPendingRun(save);
  assert.equal(s.boostCount, 0);
  assert.deepEqual(save.materials, m0);
});

test('pendingRun: 출격 직후는 완료한 깊이 0이고, 빈 채로 닫으면 복구 화면 없이 지워진다', () => {
  const { save, run } = newRun();
  assert.equal(save.pendingRun.depth, 0);
  assert.equal(recoverPendingRun(save), null);
  assert.equal(save.pendingRun, null);
  // 장비를 주웠으면 깊이 0이어도 되돌려 준다
  const b = newRun();
  addToBag(b.run, item('g1', 3, 5));
  syncPendingRun(b.save, b.run);
  const s = recoverPendingRun(b.save);
  assert.equal(s.depth, 0);
  assert.deepEqual(s.items.map((i) => i.id), ['g1']);
  assert.ok(run);
});

// ---- 인양사 해금 값 정산(설계 CHARACTER_DESIGN 3.1, 3.4) ----
test('flushTally: 세는 값을 저장에 더하고 0으로 되돌린다. 두 번 불러도 두 번 더하지 않는다', () => {
  const { save, run } = newRun(fakeMode(), 1);
  run.tally.bossKills = 2; run.tally.lookouts = 1; run.tally.seals = 3;
  flushTally(save, run);
  assert.deepEqual(save.chars.tally, { bossKills: 2, lookouts: 1, seals: 3 });
  assert.deepEqual(run.tally, { bossKills: 0, lookouts: 0, seals: 0 });
  assert.ok(!save.chars.unlocked.includes('noeul'));
  flushTally(save, run);
  assert.deepEqual(save.chars.tally, { bossKills: 2, lookouts: 1, seals: 3 });
});

test('깊이 완료에서 보스 3번째 처치가 쌓이면 노을이 열리고, 같은 값은 다시 열리지 않는다', () => {
  const { save, run } = newRun(fakeMode(), 1);
  save.chars.tally.bossKills = 2;
  run.tally.bossKills = 1;
  settleDepthComplete(save, run, createRng(1));
  assert.ok(save.chars.unlocked.includes('noeul'));
  assert.deepEqual(flushTally(save, run), []);
});

test('죽은 판과 포기한 판의 세는 값도 저장에 남고, 요약에 새 인양사가 들어간다', () => {
  for (const how of ['death', 'abandon']) {
    const { save, run } = newRun(fakeMode(), 1);
    run.tally.bossKills = 3;
    const sum = settleRunEnd(save, run, how, createRng(2));
    assert.equal(save.chars.tally.bossKills, 3, how);
    assert.ok(save.chars.unlocked.includes('noeul'), how);
    assert.deepEqual(sum.newChars, ['noeul'], how);
    assert.ok(!save.chars.seen.includes('noeul'), '연출은 거점에서 본다');
  }
});

test('깊이 완료에서 열린 인양사도 원정 종료 요약에 모인다', () => {
  const { save, run } = newRun(fakeMode(), 1);
  run.tally.bossKills = 3;
  settleDepthComplete(save, run, createRng(1));
  const sum = settleRunEnd(save, run, 'death', createRng(2));
  assert.deepEqual(sum.newChars, ['noeul']);
});

test('심층 낙하 깊이 5를 마치면 정산 직후 다온이 열린다(flushTally가 방식 기록 뒤에 불린다)', () => {
  const save = createDefaultSave();
  assert.ok(!save.chars.unlocked.includes('daon'));
  const run = beginRun(save, getMode('infinite'), 1, 7, createInputState());
  run.depth = 5;
  settleDepthComplete(save, run, createRng(1));
  assert.ok(save.chars.unlocked.includes('daon'), JSON.stringify(save.chars.unlocked));
});

// 세트 장비 4부위를 만들어 저장에 넣고 장착한다(SET_SKILL_DESIGN 시험용)
function equipSetPieces(save, setId, n = 4) {
  const slots = ['head', 'body', 'legs', 'core'].slice(0, n);
  for (const slot of slots) {
    const it = { id: 'set-' + setId + '-' + slot, slot, weaponType: null, weaponClass: null, rarity: 5, ilvl: 5, affixes: [], uniqueId: null, setId, enh: 0, rerollIndex: null, rerollCount: 0, locked: false, copy: false };
    save.stash.push(it);
    save.equipped[slot] = it.id;
  }
}

test('p.skills: 원정을 만들면 인양사의 스킬 칸 3개가 들어간다(SET_SKILL_DESIGN 6장 2단계)', async () => {
  const { CHARACTERS, CHARACTER_ORDER } = await import('../src/kits.js');
  const { beginRun: br } = await import('../src/runlogic.js');
  for (const cid of CHARACTER_ORDER) {
    const run = br(createDefaultSave(), getMode('normal'), 1, 3, createInputState(), cid);
    assert.deepEqual(run.player.skills, CHARACTERS[cid].skills.slice(), cid);
  }
});

test('전용 세트 2부위: 대상 스킬의 대기시간이 20% 줄고 다른 스킬은 그대로다', async () => {
  const { beginRun: br } = await import('../src/runlogic.js');
  const base = br(createDefaultSave(), getMode('normal'), 1, 3, createInputState(), 'noeul');
  const save = createDefaultSave();
  equipSetPieces(save, 'flash', 2);
  const run = br(save, getMode('normal'), 1, 3, createInputState(), 'noeul');
  assert.ok(Math.abs(run.player.cdMax.whirl - base.player.cdMax.whirl * 0.8) < 1e-9);
  assert.equal(run.player.cdMax.flurry, base.player.cdMax.flurry, '칸에 없는 변형 스킬은 줄이지 않는다(4부위면 칸에 들어가 줄어든다)');
  assert.equal(run.player.cdMax.burst, base.player.cdMax.burst);
  // 주인이 아니면 대기시간도 그대로다
  const save2 = createDefaultSave();
  equipSetPieces(save2, 'flash', 2);
  const h = br(save2, getMode('normal'), 1, 3, createInputState(), 'haram');
  const h0 = br(createDefaultSave(), getMode('normal'), 1, 3, createInputState(), 'haram');
  assert.equal(h.player.cdMax.orbital, h0.player.cdMax.orbital);
});
