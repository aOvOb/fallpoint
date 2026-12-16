// 시뮬레이션 한 단계의 진행 순서, 원정 생성, 다음 깊이. 순수 모듈. 설계 4.20, ORCH_NOTES 프레임 순서.
// 깊이 숫자와 원정 방식 이름은 비교하지 않는다. 필요한 값은 run.mode와 startStage가 채운 run 필드에서 읽는다.
import { PHASE } from './constants.js';
import { usePlayer } from './state.js';
import { getMode } from './modes.js';
import {
  beginRun, beginCoopRun, refreshRun as refreshRunSaved, refreshPlayerStats, threatValue, rollChoice, applyPick, policyPick,
} from './runlogic.js';
import { setDetMath } from './mathx.js';
import { heightAt } from './terrain.js';
import { COOP_PICK_TICKS, AWAY_COUNT_T, recount } from './coop.js';
import { buildEffects } from './effects.js';
import { stepEnemyStatus } from './combat.js';
import { stepPlayer, stepPlayerShots, stepStrikes, stepZones } from './player.js';
import { stepKit } from './kit_core.js';
import './kit_noeul.js';   // 인양사 시전 함수 등록(모듈 로드 때 SKILL_CAST 등에 들어간다)
import './kit_garam.js';
import './kit_yeoul.js';
import './kit_narae.js';
import './kit_daon.js';
import './kit_move.js';
import { stepEnemies, stepEnemyShots } from './enemies.js';
import { stepSpawner } from './spawner.js';
import { stepBoss } from './bosses.js';
import { startStage, stepStage } from './stage.js';
import { updateFlow } from './nav.js';

// 원정 생성. 방식 객체를 받아 beginRun, 효과 처리기 구성, 깊이 1 시작까지 한다.
// charId를 안 주면 저장에서 고른 인양사(save.chars.selected)를 쓴다.
export function newRun(save, modeId, tier, seed, input, charId) {
  setDetMath(false);
  const run = beginRun(save, getMode(modeId), tier, seed, input, charId);
  buildEffects(run.player.stats, run.effects);
  startStage(run, 1);
  return run;
}

// 협동 원정 생성(멀티플레이 설계 4.5, 4.6). 초월 함수는 dmath로 돌린다. loadouts는 runlogic.beginCoopRun을 본다.
export function newCoopRun(modeId, tier, seed, input, loadouts) {
  setDetMath(true);
  const run = beginCoopRun(getMode(modeId), tier, seed, input, loadouts);
  for (let i = 0; i < run.players.length; i++) buildEffects(run.players[i].stats, run.players[i].effects);
  startStage(run, 1);
  return run;
}

// 결과 화면에서 장착을 바꾼 뒤 부른다. save를 주면 run.equipped를 저장에서 다시 복사한다(main은 save를 준다).
export function refreshRun(run, save) {
  if (save) refreshRunSaved(run, save);
  else refreshPlayerStats(run);
  buildEffects(run.player.stats, run.effects);
}

// 호출자는 run.mode.isFinalDepth(run.depth)가 거짓일 때만 부른다.
export function nextDepth(run) {
  startStage(run, run.depth + 1);
}

export function isRunFinished(run) {
  return run.mode.isFinalDepth(run.depth) && run.phase === PHASE.COMPLETE;
}

// @hot
// outcome이 있으면 아무것도 안 한다. 죽은 뒤에는 stepStage만 돌려 사망 연출 시간을 센다.
// 순서: 시간 갱신, stepPlayer, stepKit, stepPlayerShots, stepSpawner, stepEnemies, stepBoss, stepEnemyShots,
//       stepStrikes, stepZones, stepEnemyStatus, stepStage. (설계 4.20과 메모의 합의 순서)
// 협동(자리 2개 이상)은 stepCoop이 맡는다. 끝나면 문맥은 자리 0이다.
export function stepSim(run, dt) {
  if (run.outcome !== null) return;
  if (run.players.length > 1) { stepCoop(run, dt); return; }
  if (run.effectsDirty) {   // 주운 전설이나 세트 부위가 있으면 효과 처리기를 다시 만든다(runlogic은 effects를 import하지 못한다)
    buildEffects(run.player.stats, run.effects);
    run.effectsDirty = false;
  }
  if (run.choice.open) {   // 카드 선택 중에는 시뮬레이션이 멈춘다(시간도 흐르지 않는다)
    // 혼자 하기는 화면이 applyPick을 바로 부른다. 혼자 연 함께하기 방(자리 1개)도 이 길로 오는데, 그 화면은 선택을 턴 명령(cmd 1~3)으로만 보내므로 여기서 적용한다.
    const c = run.player.cmd;
    run.player.cmd = 0;
    if (c >= 1 && c <= 3) applyPick(run, c - 1);
    return;
  }
  if (run.phase === PHASE.DEAD) {
    stepStage(run, dt);
    return;
  }
  const p = run.player;
  if (p.pendingPicks > 0 && p.hp > 0) {
    if (run.pickPolicy === null) {
      // 사람: 카드를 열고 이번 단계는 멈춘다. 닫는 것은 applyPick(main이 화면에서 부른다).
      if (rollChoice(run) > 0) {
        run.choice.open = true;
        run.choice.level = p.level - p.pendingPicks + 1;
        return;
      }
      p.pendingPicks = 0;
    } else {
      // 봇과 도구: 같은 단계에서 바로 적용하고 멈추지 않는다. 한 번에 여러 레벨이 올랐으면 차례로 모두 받는다.
      while (p.pendingPicks > 0) {
        if (rollChoice(run) === 0) { p.pendingPicks = 0; break; }
        applyPick(run, policyPick(run));
      }
    }
  }
  run.runTime += dt;
  run.stageTime += dt;
  if (run.phase !== PHASE.COMPLETE) run.threatTime += dt;
  run.threat = threatValue(run.threatTime, run.depth);

  stepPlayer(run, dt);
  stepKit(run, dt);
  if (run.layout !== null) updateFlow(run.layout, run.nav, run.player.x, run.player.z, dt);
  stepPlayerShots(run, dt);
  stepSpawner(run, dt);
  stepEnemies(run, dt);
  stepBoss(run, dt);
  stepEnemyShots(run, dt);
  stepStrikes(run, dt);
  stepZones(run, dt);
  stepEnemyStatus(run, dt);
  stepStage(run, dt);
}

const PICK_GRACE = 0.5;   // 협동에서 사람이 카드를 고른 직후 무적 시간(초)

// 협동 카드(멀티플레이 설계 3.4). 경험치를 함께 받으므로 모두 같은 단계에 레벨이 오른다. 오른 자리마다 자기 카드를 연다.
// 시뮬레이션은 멈추지 않는다. 카드가 열린 자리만 고르는 동안 무적이고 움직이지 않으며(stepCoop), 다른 자리와 적과 시간은 계속 간다.
// 사람은 명령(p.cmd 1~3)으로 고르고, 봇과 떠난 자리는 바로 고른다. 자리마다 카드가 열린 뒤 지난 단계 수(p.pickT)를 세고,
// 제한 시간(COOP_PICK_TICKS 단계)이 지나면 그 자리는 균형 정책으로 고른다.
function coopCards(run) {
  const ps = run.players;
  for (let i = 0; i < ps.length; i++) {
    const q = ps[i];
    const cmd = q.cmd;
    q.cmd = 0;
    if (!q.choice.open) {
      if (q.pendingPicks <= 0) continue;
      usePlayer(run, i);
      if (rollChoice(run) > 0) {
        q.choice.open = true;
        q.choice.level = q.level - q.pendingPicks + 1;
        q.pickT = 0;
      } else { q.pendingPicks = 0; continue; }
    } else q.pickT++;
    usePlayer(run, i);
    let slot = -1;
    if (run.pickPolicy !== null || q.left || q.pickT >= COOP_PICK_TICKS) slot = policyPick(run);
    else if (cmd >= 1 && cmd <= 3) slot = cmd - 1;
    if (slot >= 0 && applyPick(run, slot) && q.pendingPicks > 0) {
      // 한 번에 여러 레벨이 올랐으면 다음 카드를 바로 연다(제한 시간은 그대로 센다)
      if (rollChoice(run) > 0) { q.choice.open = true; q.choice.level = q.level - q.pendingPicks + 1; }
      else q.pendingPicks = 0;
    }
    // 사람이 고른 직후 잠깐 무적(고르는 동안 몰린 적에게 바로 맞지 않게). 봇은 열자마자 고르므로 주지 않는다.
    if (!q.choice.open && run.pickPolicy === null && !q.left && q.invulnT < PICK_GRACE) q.invulnT = PICK_GRACE;
  }
  usePlayer(run, 0);
}

// 협동 한 단계(멀티플레이 설계 4.1). 자리 순서로 stepPlayer, stepKit, 흐름장을 돌고 나머지는 솔로와 같은 순서다.
// 쓰러진 자리와 자리 비움은 움직이지 않는다. 자리 비움은 무적이다(3.8).
function stepCoop(run, dt) {
  const ps = run.players;
  const n = ps.length;
  for (let i = 0; i < n; i++) {
    const q = ps[i];
    if (q.effectsDirty) {
      buildEffects(q.stats, q.effects);
      q.effectsDirty = false;
    }
  }
  run.tick++;
  coopCards(run);
  if (run.phase === PHASE.DEAD) {
    stepStage(run, dt);
    usePlayer(run, 0);
    return;
  }
  run.runTime += dt;
  run.stageTime += dt;
  if (run.phase !== PHASE.COMPLETE) run.threatTime += dt;
  run.threat = threatValue(run.threatTime, run.depth);

  for (let i = 0; i < n; i++) {
    usePlayer(run, i);
    const q = run.player;
    if (q.left) continue;
    if (q.choice.open) {
      // 카드를 고르는 자리: 무적이고 움직이거나 공격하지 않는다(자리 비움과 같다). 시간은 모두에게 계속 간다.
      if (q.invulnT < 0.2) q.invulnT = 0.2;
      q.input.interact = false;
    } else if (q.away) {
      const before = q.awayT;
      q.awayT += dt;
      if (before <= AWAY_COUNT_T && q.awayT > AWAY_COUNT_T) recount(run);   // 자리 비움 30초가 넘으면 적 강화 인원수에서 뺀다
      if (q.invulnT < 0.2) q.invulnT = 0.2;
      q.input.interact = false;
    } else if (q.hp > 0) {
      stepPlayer(run, dt);
    } else if (run.layout !== null) {
      // 쓰러짐: 그 자리 지면에 눕는다
      q.vx = 0; q.vy = 0; q.vz = 0;
      q.y = heightAt(run.layout, q.x, q.z);
      q.onGround = true;
    }
    stepKit(run, dt);
    if (run.layout !== null) updateFlow(run.layout, run.nav, q.x, q.z, dt);
  }
  usePlayer(run, 0);
  stepPlayerShots(run, dt);
  stepSpawner(run, dt);
  stepEnemies(run, dt);
  stepBoss(run, dt);
  stepEnemyShots(run, dt);
  stepStrikes(run, dt);
  stepZones(run, dt);
  stepEnemyStatus(run, dt);
  stepStage(run, dt);
  usePlayer(run, 0);
}
// @endhot
