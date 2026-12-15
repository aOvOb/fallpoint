// 원정 방식 객체(설계 3.4, 4.8, 기획 13). 순수 모듈. 상태는 갖지 않는다.
import {
  BAG_SIZE, NORMAL_DEPTHS, ELITE_CHANCE_CAP, INF_STAGE_CYCLE, INF_DEPTH_Q_START, INF_DEPTH_Q_STEP,
  INF_DEPTH_Q_CAP, INF_ELITE_CAP, INF_UNIFIED_WEIGHTS_DEPTH, INF_UNIFIED_WEIGHTS_STAGE,
  INF_ENHANCED_BOSS_DEPTH,
} from './constants.js';
import { STAGES, STAGE_SLOTS, BOSSES, MODE_NAMES, INF_RECORD_REWARDS } from './data.js';
import { themePick } from './rng.js';
import { rollLegendaryOrSet } from './items.js';
import { getInfRecord } from './save.js';
import { charClassOf } from './wclass.js';

function infDepthQ(depth) {
  const q = INF_DEPTH_Q_STEP * Math.max(0, depth - INF_DEPTH_Q_START);
  return q < INF_DEPTH_Q_CAP ? q : INF_DEPTH_Q_CAP;
}

function infWeights(depth, stageIndex) {
  if (depth >= INF_UNIFIED_WEIGHTS_DEPTH) return STAGES[INF_UNIFIED_WEIGHTS_STAGE].weights;
  return STAGES[stageIndex].weights;
}

// 자리(slot)와 순환 번호(cycle)에서 테마 번호를 고른다. 자리마다 두 테마 중 하나를 판 시드로 정하고 순환마다 번갈아 나온다.
function themeIndex(slot, cycle, seed) {
  const list = STAGE_SLOTS[slot];
  if (list === undefined) return slot;
  return list[(themePick(seed, slot) + cycle) % list.length];
}

function bagCount(run) {
  return run.bagStage.length + run.bagSecured.length;
}

// 기록 갱신과 기록 보상(기획 13.6). 깊이를 완료한 순간 한 번 부른다.
function infOnDepthComplete(save, run, rng) {
  const tier = run.tier;
  const rec = getInfRecord(save, tier);
  const timeSec = Math.floor(run.runTime);
  let recordUpdated = false;
  if (run.depth > rec.bestDepth) {
    rec.bestDepth = run.depth;
    rec.bestTimeSec = timeSec;
    rec.bestKills = run.totalKills;
    recordUpdated = true;
  } else if (run.depth === rec.bestDepth && timeSec < rec.bestTimeSec) {
    rec.bestTimeSec = timeSec;
    rec.bestKills = run.totalKills;
    recordUpdated = true;
  }

  const rewards = []; // alloc-ok: 깊이 완료 때 한 번
  for (let i = 0; i < INF_RECORD_REWARDS.length; i++) {
    const r = INF_RECORD_REWARDS[i];
    if (r.depth !== run.depth || rec.claimed.indexOf(r.depth) >= 0) continue;
    const gold = r.gold * tier;
    save.gold += gold;
    save.materials.glow += r.glow;
    let item = null;
    if (r.item) {
      item = rollLegendaryOrSet(rng, 5 * tier, charClassOf(run.charId), run.charId);
      if (bagCount(run) < BAG_SIZE) run.bagSecured.push(item);
      else save.overflow.push(item);
    }
    rec.claimed.push(r.depth);
    rewards.push({ depth: r.depth, gold, glow: r.glow, item });
  }
  return { recordUpdated, rewards };
}

// 완료한 깊이보다 깊고 아직 받지 않은 첫 보상 깊이
function nextRewardOf(rec, depth) {
  for (let i = 0; i < INF_RECORD_REWARDS.length; i++) {
    const d = INF_RECORD_REWARDS[i].depth;
    if (d > depth && rec.claimed.indexOf(d) < 0) return d;
  }
  return null;
}

const normal = Object.freeze({
  id: 'normal',
  name: MODE_NAMES.normal,
  showDepth: false,
  hasClearReward: true,
  unlocksTier: true,
  canEnter(save, tier) { return tier >= 1 && tier <= save.unlockedTier; },
  stageIndexFor(depth, seed) { return themeIndex(depth - 1, 0, seed === undefined ? 0 : seed); },
  terrainVariantFor() { return 0; },
  isFinalDepth(depth) { return depth >= NORMAL_DEPTHS; },
  depthQBonus() { return 0; },
  eliteCap() { return ELITE_CHANCE_CAP; },
  spawnWeights(depth, stageIndex) { return STAGES[stageIndex].weights; },
  bossEnhanced(depth, stageIndex) { return STAGES[stageIndex].slot === 1; },
  bossDrops(bossKey) { return BOSSES[bossKey].drops; },
  bossRelic(run) { return !this.isFinalDepth(run.depth); },   // 마지막 보스는 탐사 신호기를 떨구지 않는다
  onDepthComplete() {
    return { recordUpdated: false, rewards: [] }; // alloc-ok: 깊이 완료 때 한 번
  },
  previewNext(save, run) {
    const depth = run.depth + 1;
    const stage = STAGES[this.stageIndexFor(depth, run.seed)];
    return { // alloc-ok: 결과 화면이 열릴 때 한 번
      depth, stageName: stage ? stage.name : '', qBonus: 0, bestDepth: 0, nextRewardDepth: null, remaining: null,
    };
  },
});

const infinite = Object.freeze({
  id: 'infinite',
  name: MODE_NAMES.infinite,
  showDepth: true,
  hasClearReward: false,
  unlocksTier: false,
  canEnter(save, tier) { return tier >= 1 && tier <= save.clearedTier; },
  stageIndexFor(depth, seed) {
    const n = INF_STAGE_CYCLE.length;
    return themeIndex(INF_STAGE_CYCLE[(depth - 1) % n], Math.floor((depth - 1) / n), seed === undefined ? 0 : seed);
  },
  terrainVariantFor(depth) { return Math.floor((depth - 1) / INF_STAGE_CYCLE.length); },
  isFinalDepth() { return false; },
  depthQBonus: infDepthQ,
  eliteCap() { return INF_ELITE_CAP; },
  spawnWeights: infWeights,
  bossEnhanced(depth, stageIndex) { return STAGES[stageIndex].slot === 1 || depth >= INF_ENHANCED_BOSS_DEPTH; },
  bossDrops(bossKey) { return BOSSES[bossKey].drops; },
  bossRelic() { return true; },
  onDepthComplete: infOnDepthComplete,
  previewNext(save, run) {
    const depth = run.depth + 1;
    const rec = getInfRecord(save, run.tier);
    const next = nextRewardOf(rec, run.depth);
    return { // alloc-ok: 결과 화면이 열릴 때 한 번
      depth,
      stageName: STAGES[this.stageIndexFor(depth, run.seed)].name,
      qBonus: infDepthQ(depth),
      bestDepth: rec.bestDepth,
      nextRewardDepth: next,
      remaining: next === null ? null : next - run.depth,
    };
  },
});

export const MODES = Object.freeze({ normal, infinite });

export function getMode(id) {
  return MODES[id] || MODES.normal;
}
