// 시뮬레이션 한 단계의 진행 순서, 원정 생성, 다음 깊이. 순수 모듈. 설계 4.20, ORCH_NOTES 프레임 순서.
// 깊이 숫자와 원정 방식 이름은 비교하지 않는다. 필요한 값은 run.mode와 startStage가 채운 run 필드에서 읽는다.
import { PHASE } from './constants.js';
import { getMode } from './modes.js';
import { beginRun, refreshRun as refreshRunSaved, refreshPlayerStats, threatValue } from './runlogic.js';
import { buildEffects } from './effects.js';
import { stepEnemyStatus } from './combat.js';
import { stepPlayer, stepPlayerShots, stepStrikes, stepZones } from './player.js';
import { stepEnemies, stepEnemyShots } from './enemies.js';
import { stepSpawner } from './spawner.js';
import { stepBoss } from './bosses.js';
import { startStage, stepStage } from './stage.js';
import { updateFlow } from './nav.js';

// 원정 생성. 방식 객체를 받아 beginRun, 효과 처리기 구성, 깊이 1 시작까지 한다.
export function newRun(save, modeId, tier, seed, input) {
  const run = beginRun(save, getMode(modeId), tier, seed, input);
  buildEffects(run.player.stats, run.effects);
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
// 순서: 시간 갱신, stepPlayer, stepPlayerShots, stepSpawner, stepEnemies, stepBoss, stepEnemyShots,
//       stepStrikes, stepZones, stepEnemyStatus, stepStage. (설계 4.20과 메모의 합의 순서)
export function stepSim(run, dt) {
  if (run.outcome !== null) return;
  if (run.phase === PHASE.DEAD) {
    stepStage(run, dt);
    return;
  }
  run.runTime += dt;
  run.stageTime += dt;
  if (run.phase !== PHASE.COMPLETE) run.threatTime += dt;
  run.threat = threatValue(run.threatTime, run.depth);

  stepPlayer(run, dt);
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
// @endhot
