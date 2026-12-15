// 골든 해시 원정 실행기(멀티플레이 설계 6장). test/golden.test.js와 tools/golden.mjs가 같이 쓴다.
// 인양사 6명 x 시드 3개의 일반 원정(등급 1)과 심층 낙하 1판을 봇으로 끝까지 돌리고 깊이마다 기록을 남긴다.
// 결과 화면에서 장비를 갈아 끼우지 않는다. 시작 장비 그대로다.
import { createInputState, clearFx } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { createRng } from '../src/rng.js';
import { settleDepthComplete, secureStage, settleRunEnd } from '../src/runlogic.js';
import { SIM_DT } from '../src/constants.js';
import { newRun, stepSim, nextDepth } from '../src/sim.js';
import { autopilotStep } from '../src/autopilot.js';
import { settleClassWeapons } from '../src/wclass.js';
import { hashRun } from '../src/statehash.js';

export const GOLDEN_CHARS = ['haram', 'noeul', 'garam', 'narae', 'yeoul', 'daon'];
export const GOLDEN_SEEDS = [3, 11, 27];
export const GOLDEN_INF = { char: 'haram', seed: 5, maxDepth: 4 };
const DEPTH_STEP_CAP = 900 * 60;

function itemIds(run) {
  const out = [];
  for (const it of run.bagSecured) out.push(it.id);
  for (const it of run.bagStage) out.push(it.id);
  return out;
}

// 한 판을 끝까지 돌리고 깊이마다 { depth, hash, steps, kills, outcome, items }를 돌려준다.
export function goldenRun(modeId, charId, seed, maxDepth) {
  const save = createDefaultSave();
  save.chars.selected = charId;
  if (save.chars.unlocked.indexOf(charId) < 0) save.chars.unlocked.push(charId);
  settleClassWeapons(save);
  const input = createInputState();
  const run = newRun(save, modeId, 1, seed, input, charId);
  const rng = createRng(seed * 31 + 7);
  const depths = [];
  for (;;) {
    let n = 0;
    while (run.outcome === null && n < DEPTH_STEP_CAP) {
      autopilotStep(run, input, SIM_DT);
      stepSim(run, SIM_DT);
      clearFx(run);
      if (run.pendingSettle) { settleDepthComplete(save, run, rng); run.pendingSettle = false; }
      n++;
    }
    const rec = { depth: run.depth, hash: hashRun(run), steps: n, kills: run.stageKills, outcome: run.outcome || 'timeout', items: itemIds(run) };
    depths.push(rec);
    if (run.outcome !== 'stageResult') break;
    secureStage(save, run);
    if (run.mode.isFinalDepth(run.depth) || (maxDepth && run.depth >= maxDepth)) { settleRunEnd(save, run, 'clear', rng); break; }
    nextDepth(run);
  }
  return depths;
}

export function goldenAll() {
  const out = { normal: {}, infinite: null };
  for (const c of GOLDEN_CHARS) for (const s of GOLDEN_SEEDS) out.normal[`${c}:${s}`] = goldenRun('normal', c, s, 0);
  out.infinite = goldenRun('infinite', GOLDEN_INF.char, GOLDEN_INF.seed, GOLDEN_INF.maxDepth);
  return out;
}
