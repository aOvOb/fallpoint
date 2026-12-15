// 락스텝 재생(멀티플레이 설계 1.3~1.6, 3.7). 순수 모듈. 시계는 부른 쪽이 넘긴다(밀리초).
// 받은 턴을 번호 순서로 쌓아 두고, 재생 버퍼(처음 2턴, 도착 간격의 흔들림에 따라 1~6턴)만큼 모이면 꺼내 시뮬레이션을 2단계씩 돌린다.
// 버퍼가 비면 멈추고, 다시 차면 프레임당 최대 8단계(4턴)로 따라잡는다. 30턴마다 상태 해시를 보낼 목록에 넣는다.
// 스테이지 결과와 원정 종료는 턴의 명령으로 정한다(계속, 귀환, 60초 지나면 계속). 그래서 모든 기기에서 같은 턴에 다음 깊이로 간다.
import { SIM_DT, PHASE } from './constants.js';
import { STEPS_PER_TURN, EV, applyTurn } from './netcode.js';
import { stepSim, nextDepth } from './sim.js';
import { hashRun } from './statehash.js';
import { clearFx, usePlayer } from './state.js';
import { recount } from './coop.js';
import { settleDepthComplete } from './runlogic.js';
import { createRng } from './rng.js';

export const TURN_MS = 1000 / 30;
export const STEP_MS = TURN_MS / STEPS_PER_TURN;   // 시뮬레이션 한 단계(1/60초)
export const HASH_EVERY = 30;          // 해시를 보내는 턴 간격(1초)
export const DELAY_MIN = 1;
export const DELAY_MAX = 6;
export const DELAY_START = 2;
export const CATCHUP_TURNS = 4;        // 프레임당 최대 턴 수(8단계)
export const RESULT_TURNS = 1800;      // 결과 화면에서 고르지 않으면 60초 뒤 계속
export const CMD_CONTINUE = 10;
export const CMD_RETURN = 11;
const JITTER_WINDOW = 60;              // 도착 간격을 보는 턴 수(약 2초)

// startTurn은 첫 턴 번호(begin 메시지). me는 내 자리.
// save는 내 저장(없으면 null), scratchSave()는 다른 자리 정산에 쓸 빈 저장을 만드는 함수다(설명은 settleAll).
export function createLockstep(run, me, startTurn, save, scratchSave) {
  return {
    run, me, save: save || null, scratchSave: scratchSave || null,
    next: startTurn | 0,               // 다음에 돌릴 턴 번호
    turns: new Map(),                  // 턴 번호 -> 턴(아직 안 돌린 것)
    maxRecv: (startTurn | 0) - 1,      // 받은 가장 큰 턴 번호
    delay: DELAY_START,
    started: false,                    // 버퍼가 처음 찰 때까지 기다린다
    half: 0,                           // 지금 돌리는 턴에서 이미 돌린 단계 수(0이면 턴 경계). 한 턴의 두 단계를 프레임에 나눠 돌려 화면이 60Hz로 움직인다
    acc: 0,                            // 재생 시계(밀리초)
    lastArrive: -1,
    gaps: new Float64Array(JITTER_WINDOW), gapN: 0, gapI: 0,
    hashes: [],                        // 보낼 해시 [턴, 해시] 목록(부른 쪽이 비운다)
    resultT: 0,                        // 결과 화면에서 지난 턴 수
    choice: [0, 0, 0, 0],              // 결과 화면의 자리별 선택(0 아직, 10 계속, 11 귀환)
    ended: null,                       // 원정이 끝났으면 'clear', 'dead', 'return'
    settled: false,                    // 이번 프레임에 깊이 정산을 했다(부른 쪽이 저장하고 끈다)
    stalls: 0,                         // 버퍼가 비어 멈춘 프레임 수(진단)
    behind: 0,                         // 받은 마지막 턴과 돌린 턴의 차(진단)
    gapSum: 0, gapCount: 0, gapMax: 0, gapLate: 0,   // 턴 도착 간격 통계(진단): 합, 수, 최대, 66ms 넘은 횟수
    catchups: 0,                       // 한 프레임에 3턴 이상 돌린 횟수(진단)
  };
}

// 턴을 받는다. 이미 돌린 턴과 겹치는 턴은 버린다. 순서가 뒤바뀌어 와도 번호로 맞춘다.
export function receiveTurn(ls, turn, nowMs) {
  if (turn.no < ls.next || ls.turns.has(turn.no)) return;
  ls.turns.set(turn.no, turn);
  if (turn.no > ls.maxRecv) ls.maxRecv = turn.no;
  if (ls.lastArrive >= 0) {
    const gap = nowMs - ls.lastArrive;
    ls.gapSum += gap; ls.gapCount++;
    if (gap > ls.gapMax) ls.gapMax = gap;
    if (gap > TURN_MS * 2) ls.gapLate++;
    ls.gaps[ls.gapI] = gap;
    ls.gapI = (ls.gapI + 1) % JITTER_WINDOW;
    if (ls.gapN < JITTER_WINDOW) ls.gapN++;
  }
  ls.lastArrive = nowMs;
}

// 도착 간격의 흔들림으로 재생 버퍼 길이를 정한다. 가장 긴 간격이 턴 길이를 넘는 만큼 늘린다.
function updateDelay(ls) {
  if (ls.gapN < 10) return;
  let mx = 0;
  for (let i = 0; i < ls.gapN; i++) if (ls.gaps[i] > mx) mx = ls.gaps[i];
  let d = Math.ceil(mx / TURN_MS);
  if (d < DELAY_MIN) d = DELAY_MIN;
  if (d > DELAY_MAX) d = DELAY_MAX;
  ls.delay = d;
}

// 쌓여 있는 연속 턴 수
export function buffered(ls) {
  let n = 0;
  while (ls.turns.has(ls.next + n)) n++;
  return n;
}

// 이번 프레임에 돌릴 턴 수를 정한다. dtMs는 지난 프레임 시간.
export function turnsThisFrame(ls, dtMs) {
  updateDelay(ls);
  const have = buffered(ls);
  ls.behind = ls.maxRecv - ls.next + 1;
  if (!ls.started) {
    if (have < ls.delay) return 0;
    ls.started = true;
    ls.acc = 0;
  }
  ls.acc += dtMs;
  let want = Math.floor(ls.acc / TURN_MS);
  // 버퍼가 목표보다 많이 쌓였으면 더 돌려 따라잡는다
  if (have > ls.delay + 1) want += have - ls.delay;
  if (want > CATCHUP_TURNS) want = CATCHUP_TURNS;
  if (want > have) {
    if (have === 0) { ls.stalls++; ls.acc = 0; ls.started = false; return 0; }
    want = have;
  }
  if (want > 2) ls.catchups++;
  ls.acc -= want * TURN_MS;
  if (ls.acc < 0) ls.acc = 0;
  if (ls.acc > TURN_MS * 2) ls.acc = TURN_MS * 2;
  return want;
}

// 이번 프레임에 돌릴 시뮬레이션 단계 수를 정한다(턴 하나가 두 단계). 규칙은 turnsThisFrame과 같고 단위만 단계다.
// 턴을 통째로 돌리면 화면이 30Hz로 움직이므로, 프레임마다 시간이 된 만큼의 단계만 돌려 60Hz로 부드럽게 한다.
// 돌린 단계 수는 같은 턴 입력에 같은 순서라서 시뮬레이션 결과는 턴 단위로 돌릴 때와 같다.
export function stepsThisFrame(ls, dtMs) {
  updateDelay(ls);
  const have = buffered(ls);   // 지금 돌리는 턴도 센다(끝나기 전에는 턴 목록에 남아 있다)
  ls.behind = ls.maxRecv - ls.next + 1;
  if (!ls.started) {
    if (have < ls.delay) return 0;
    ls.started = true;
    ls.acc = 0;
  }
  ls.acc += dtMs;
  let want = Math.floor(ls.acc / STEP_MS);
  if (have > ls.delay + 1) want += (have - ls.delay) * STEPS_PER_TURN;
  if (want > CATCHUP_TURNS * STEPS_PER_TURN) want = CATCHUP_TURNS * STEPS_PER_TURN;
  const haveSteps = have * STEPS_PER_TURN - ls.half;
  if (want > haveSteps) {
    if (haveSteps === 0) { ls.stalls++; ls.acc = 0; ls.started = false; return 0; }
    want = haveSteps;
  }
  if (want > 4) ls.catchups++;
  ls.acc -= want * STEP_MS;
  if (ls.acc < 0) ls.acc = 0;
  if (ls.acc > TURN_MS * 2) ls.acc = TURN_MS * 2;
  return want;
}

// 턴의 사건 비트(자리 비움, 떠남)를 자리 상태에 적용한다. 바뀌었으면 인원수를 다시 센다.
function applyEvents(run, turn) {
  let changed = false;
  for (let i = 0; i < turn.n && i < run.players.length; i++) {
    const p = run.players[i];
    const ev = turn.ev[i];
    const away = (ev & EV.AWAY) !== 0;
    const left = (ev & EV.LEFT) !== 0;
    if (away !== p.away) { p.away = away; p.awayT = 0; changed = true; }
    if (left && !p.left) { p.left = true; changed = true; }
  }
  if (changed) recount(run);
}

// 시뮬레이션 한 단계를 돌린다. 턴의 첫 단계에서 사건 비트를 적용하고, 결과 화면이면 그 턴을 한 번에 처리한다.
// 턴의 마지막 단계에서 정산, 해시, 다음 턴으로 넘어가기를 한다. 돌릴 턴이 없으면 거짓.
export function runStep(ls) {
  const run = ls.run;
  const turn = ls.turns.get(ls.next);
  if (turn === undefined) return false;
  usePlayer(run, 0);   // 그리기 쪽이 문맥을 내 자리로 바꿔 두었을 수 있다
  if (ls.half === 0) {
    applyEvents(run, turn);
    if (run.outcome === 'stageResult') { betweenDepths(ls, turn); finishTurn(ls); return true; }
    if (run.outcome !== null) { finishTurn(ls); return true; }
  }
  applyTurn(run.players, turn, ls.half === 0);
  stepSim(run, SIM_DT);
  ls.half++;
  if (ls.half < STEPS_PER_TURN) return true;
  ls.half = 0;
  if (run.pendingSettle) settleAll(ls);
  if (run.outcome === 'dead') ls.ended = 'dead';
  finishTurn(ls);
  return true;
}

function finishTurn(ls) {
  ls.turns.delete(ls.next);
  if ((ls.next + 1) % HASH_EVERY === 0) ls.hashes.push(ls.next, hashRun(ls.run));
  ls.next++;
}

// 턴 하나를 통째로 돌린다(다시 돌리기와 시험용). 턴 경계에서 불러야 한다.
export function runTurn(ls) {
  const n = ls.next;
  while (ls.next === n) if (!runStep(ls)) return false;
  return true;
}

// 깊이 완료 정산. 가방 확보(secureBag)는 시뮬레이션이 읽는 상태라서 모든 기기가 같은 턴에 모든 자리를 정산한다.
// 내 자리는 내 저장에, 다른 자리는 빈 저장에 쓴다(저장 쪽 결과는 버린다). 협동은 일반 원정만이라 방식의 정산은 저장만 바꾼다.
function settleAll(ls) {
  const run = ls.run;
  run.pendingSettle = false;
  if (ls.scratchSave === null) return;
  for (let i = 0; i < run.players.length; i++) {
    usePlayer(run, i);
    const save = i === ls.me && ls.save !== null ? ls.save : ls.scratchSave();
    settleDepthComplete(save, run, createRng(run.seed + run.depth));
  }
  usePlayer(run, 0);
  ls.settled = true;   // 부른 쪽이 저장을 쓴다
}

// 스테이지 결과(설계 3.7). 자리마다 계속(10) 또는 귀환(11)을 명령으로 받는다. 귀환한 자리는 떠난다.
// 남은 사람이 모두 고르거나 60초가 지나면 다음 깊이를 시작한다. 마지막 깊이면 원정이 끝난다.
function betweenDepths(ls, turn) {
  const run = ls.run;
  if (run.mode.isFinalDepth(run.depth)) { ls.ended = 'clear'; return; }
  ls.resultT++;
  const ps = run.players;
  for (let i = 0; i < turn.n && i < ps.length; i++) {
    const c = turn.frames[i].cmd;
    if ((c === CMD_CONTINUE || c === CMD_RETURN) && ls.choice[i] === 0) ls.choice[i] = c;
  }
  let waiting = false;
  for (let i = 0; i < ps.length; i++) if (!ps[i].left && !ps[i].away && ls.choice[i] === 0) waiting = true;
  if (waiting && ls.resultT < RESULT_TURNS) return;
  let anyLeft = false;
  for (let i = 0; i < ps.length; i++) {
    if (ls.choice[i] === CMD_RETURN) { ps[i].left = true; anyLeft = true; }
  }
  if (ls.choice[ls.me] === CMD_RETURN) ls.ended = 'return';
  if (anyLeft) recount(run);
  let stay = 0;
  for (let i = 0; i < ps.length; i++) if (!ps[i].left) stay++;
  if (stay === 0) { if (ls.ended === null) ls.ended = 'return'; return; }
  ls.resultT = 0;
  ls.choice.fill(0);
  nextDepth(run);
  usePlayer(run, 0);
  clearFx(run);
}

// 다시 돌리기(설계 1.5): 원정 시작부터의 턴 목록을 차례로 돌린다. 진행 막대용으로 onProgress(i, n)를 부른다.
export function replayTurns(ls, turns) {
  for (let i = 0; i < turns.length; i++) {
    receiveTurn(ls, turns[i], 0);
    while (runTurn(ls)) { /* 연속 턴을 모두 돌린다 */ }
    clearFx(ls.run);
  }
  ls.hashes.length = 0;
}

// 결과 화면이 떠 있는가(부른 쪽이 화면을 띄운다)
export function inResult(ls) {
  return ls.run.outcome === 'stageResult' && ls.ended === null;
}

export function isDead(run) {
  return run.phase === PHASE.DEAD;
}
