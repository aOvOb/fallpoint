// 협동 봇 원정 실행기(멀티플레이 설계 4.7, 5장 2단계). test/coop.test.js와 tools/coop_check.mjs가 같이 쓴다.
// 자리마다 봇 하나가 시작 장비로 일반 원정을 끝까지 돈다. 결과 화면에서 장비를 갈아 끼우지 않는다.
import { createInputState, clearFx, usePlayer } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { createRng } from '../src/rng.js';
import { settleDepthComplete, secureStage, settleRunEnd } from '../src/runlogic.js';
import { SIM_DT, PHASE } from '../src/constants.js';
import { SLOTS } from '../src/data.js';
import { newCoopRun, stepSim, nextDepth } from '../src/sim.js';
import { autopilotStep, createBotState } from '../src/autopilot.js';
import { settleClassWeapons } from '../src/wclass.js';
import { hashRun } from '../src/statehash.js';
import { syncChests } from '../src/coop.js';

const DEPTH_STEP_CAP = 900 * 60;

// 인양사 id로 시작 장비 loadout과 그 저장을 만든다
export function makeLoadout(charId, bot) {
  const save = createDefaultSave();
  save.chars.selected = charId;
  if (save.chars.unlocked.indexOf(charId) < 0) save.chars.unlocked.push(charId);
  settleClassWeapons(save);
  const equipped = {};
  for (const slot of SLOTS) {
    const id = save.equipped[slot];
    equipped[slot] = id ? save.stash.find((it) => it.id === id) || null : null;
  }
  return { save, loadout: { charId, equipped, autoSalvage: 'off', bot: bot !== false } };
}

// 협동 한 판. chars는 자리별 인양사 id. 깊이마다 { depth, hash, steps, kills, outcome }와 자리별 통계를 돌려준다.
// opts.onStep(run, n)이 있으면 단계마다 부른다(입력 조작 시험용). opts.maxDepth로 깊이를 자른다.
export function coopRun(seed, chars, opts = {}) {
  const made = chars.map((c) => makeLoadout(c, true));
  const input = createInputState();
  const run = newCoopRun(opts.mode || 'normal', opts.tier || 1, seed, input, made.map((m) => m.loadout));
  const bots = chars.map(() => createBotState());
  const rngs = chars.map((_, i) => createRng(seed * 31 + 7 + i));
  const depths = [];
  let total = 0;
  for (;;) {
    let n = 0;
    while (run.outcome === null && n < DEPTH_STEP_CAP) {
      for (let i = 0; i < run.players.length; i++) {
        usePlayer(run, i);
        const q = run.player;
        if (q.left) continue;
        syncChests(run, i);
        if (!q.choice.open) autopilotStep(run, q.input, SIM_DT, bots[i]);
      }
      usePlayer(run, 0);
      if (opts.onStep) opts.onStep(run, total);
      stepSim(run, SIM_DT);
      clearFx(run);
      if (run.pendingSettle) {
        for (let i = 0; i < run.players.length; i++) { usePlayer(run, i); settleDepthComplete(made[i].save, run, rngs[i]); }
        usePlayer(run, 0);
        run.pendingSettle = false;
      }
      n++;
      total++;
    }
    depths.push({ depth: run.depth, hash: hashRun(run), steps: n, kills: run.stageKills, outcome: run.outcome || 'timeout' });
    if (run.outcome !== 'stageResult') break;
    for (let i = 0; i < run.players.length; i++) { usePlayer(run, i); secureStage(made[i].save, run); }
    usePlayer(run, 0);
    if (run.mode.isFinalDepth(run.depth) || (opts.maxDepth && run.depth >= opts.maxDepth)) break;
    nextDepth(run);
  }
  const seats = run.players.map((p) => ({
    charId: p.charId, level: p.level, hp: Math.round(p.hp), flux: p.flux, downs: p.downN, revives: p.revives,
    bag: p.bagSecured.length, stacks: Object.values(p.stackN).reduce((a, b) => a + b, 0),
  }));
  const cleared = depths.length > 0 && depths[depths.length - 1].outcome === 'stageResult' && run.mode.isFinalDepth(run.depth);
  for (let i = 0; i < run.players.length; i++) { usePlayer(run, i); settleRunEnd(made[i].save, run, cleared ? 'clear' : 'death', rngs[i]); }
  usePlayer(run, 0);
  return { depths, seats, cleared, phase: run.phase === PHASE.DEAD ? 'dead' : 'ok', runTime: run.runTime };
}
