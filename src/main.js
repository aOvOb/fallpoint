// 진입점. 화면 상태(시작, 거점, 원정, 일시정지, 결과, 원정 종료)를 잇고 프레임 루프를 돌린다. 설계 4.30.
// URL 질의: autoplay=1, mode=normal|infinite, tier, seed, god=1, fast=1, hold=1(자동 플레이가 결과 화면에서 멈춤), screen=hub(시작 화면 건너뛰기),
// fx=high|mid|low(화려함. 없으면 설정값, 자동 플레이는 낮음), xp=숫자(원정 시작 때 경험치를 준다. 카드 화면 확인용), slow=0.25(원정 화면을 그 배율로 느리게 돌린다. 스크린숏용), pick=ui(자동 플레이에서도 카드 화면을 열고 0.8초 뒤 자동으로 첫 카드를 고른다. 연결 확인용), pick=hold(열어 두기만 한다).
import { SIM_DT, MAX_STEPS_PER_FRAME, BEACON, PHASE, FX, SLASH_STYLE } from './constants.js';
import { createRng } from './rng.js';
import { createInputState, clearFx, usePlayer, createCameraState } from './state.js';
import { createStorage, loadSave, writeSave, createDefaultSave } from './save.js';
import { createAccount } from './account.js';
import { MODES } from './modes.js';
import { canSortie, equipFromBag } from './inventory.js';
import { settleDepthComplete, secureStage, settleRunEnd, recoverPendingRun, flushLoot, applyPick, grantXp, syncPendingRun } from './runlogic.js';
import { CHARACTERS, CHARACTER_ORDER, MELEE_CHARS } from './kits.js';
import { isUnlocked } from './unlocks.js';
import { setViewChar } from './ui_item.js';
import { cameraPose, applyLook } from './camera.js';
import { newRun, nextDepth, stepSim, refreshRun } from './sim.js';
import { autopilotStep, createBotState } from './autopilot.js';
import { syncChests } from './coop.js';
import { createFrame, frameFromInput } from './netcode.js';
import { PROTO_VER } from './mproto.js';
import { relayUrl } from './net.js';
import { createCoopSession, loadoutFromSave } from './coop_client.js';
import { createLobby, inviteUrl } from './lobby.js';
import { createTeamHud } from './hud_team.js';
import { CMD_CONTINUE, RESULT_TURNS, CMD_RETURN, TURN_MS, buffered } from './lockstep.js';
import { createEngine } from './engine.js';
import { createFxWatch, lowerFxLevel } from './glow.js';
import { createStageScene, createHubScene } from './world.js';
import { createRunView, setViewLow } from './view.js';
import { createCharView } from './char_view.js';
import { createInput } from './input.js';
import { createHud } from './hud.js';
import { createChoiceUI } from './choice_ui.js';
import { createDiagOverlay, describeError } from './diag_overlay.js';
import { createHub } from './hub.js';
import { createScreens } from './screens.js';
import { initInstall, registerSw } from './install.js';
import { vp, isTouchDevice, setOrientationMode, initViewport, syncViewport, onViewportChange } from './viewport.js';
import { initAudio, suspendAudio, setVolume, consumeFx as audioConsumeFx, play } from './audio.js';

const S = Object.freeze({ TITLE: 0, HUB: 1, RUN: 2, PAUSE: 3, RESULT: 4, RUN_END: 5, COOP: 6 });
const STATE_NAMES = ['title', 'hub', 'run', 'pause', 'result', 'run_end', 'coop'];
const LOOT_SAVE_MS = 1000; // 잔해 골드와 분해 재료를 저장 파일에 쓰는 최소 간격
const AUTO_RESULT_WAIT = 0.3;
const AUTO_RESTART_WAIT = 1;
const HUB_POSE = { x: 0, y: 11, z: 38, tx: 0, ty: 0, tz: 0 };
const CREW_POSE = { x: 3.0, y: 2.8, z: 16.6, tx: 3.0, ty: 2.5, tz: 12 };   // 인양사 탭: 갑판 위 미리 보기 모델을 가까이서 본다

const params = new URLSearchParams(location.search);
const autoplay = params.get('autoplay') === '1';
const holdResult = params.get('hold') === '1';
const startAtHub = params.get('screen') === 'hub';
const paramMode = params.get('mode') === 'infinite' ? 'infinite' : 'normal';
const paramTier = Math.max(1, Math.min(6, Math.floor(Number(params.get('tier')) || 1)));
const paramSeed = params.has('seed') && Number.isFinite(Number(params.get('seed'))) ? Math.floor(Number(params.get('seed'))) : null;
const paramChar = params.get('char');   // 시험용: 해금과 상관없이 이 인양사로 출격한다(자동 플레이나 무적 시험 표시가 있을 때만 읽는다)
const debugGod = params.get('god') === '1';
const debugDiag = params.get('diag') === '1';   // 함께하기 화면 구석에 진단 값을 보인다(아이폰처럼 콘솔을 못 볼 때)
const debugFast = params.get('fast') === '1';
const debugPickUi = params.get('pick') === 'ui' || params.get('pick') === 'hold';
const debugPickHold = params.get('pick') === 'hold';   // 카드를 자동으로 고르지 않고 열어 둔다(화면 확인용)
const debugXp = Math.max(0, Math.floor(Number(params.get('xp')) || 0));
const debugSlow = Math.max(0.05, Math.min(1, Number(params.get('slow')) || 1));   // 화면 확인용 느린 재생(시간 배율)
// 협동(멀티플레이 설계 5장 3단계): mp=1&room=new 는 방을 만들고, room=코드 는 그 방에 들어간다. mpn=2 이면 방장이 그 인원이 모였을 때 바로 출격한다.
// slot=2 처럼 slot이 있으면 메모리 저장을 쓰고 탭 검사를 건너뛴다(한 브라우저에서 창 두 개로 시험). nick=닉네임
const mpRoom = params.get('mp') === '1' ? params.get('room') : null;
const mpAutoN = Math.max(0, Math.min(4, Math.floor(Number(params.get('mpn')) || 0)));
const slotParam = params.has('slot');
const mpAutoUi = autoplay && !params.has('mpui');   // 자동 플레이는 대기실과 결과 화면도 자동으로 넘긴다. mpui=1이면 화면을 그대로 두고 시험 도구가 누른다
const mpEnabled = params.get('mp') !== '0';   // 함께하기 버튼은 늘 보인다. ?mp=0이면 숨긴다
const paramFx = ['high', 'mid', 'low'].indexOf(params.get('fx')) >= 0 ? params.get('fx') : null;   // 화려함 질의. 자동 플레이(스모크, 측정)는 없으면 낮음
initInstall();
if (!autoplay) registerSw(params.get('sw') === '1');
const AUTO_PICK_WAIT = 0.8;   // pick=ui일 때 카드를 고르기까지 기다리는 시간(초)

// ---- 보이는 영역 ----
// 화면 크기와 좌표 변환은 viewport.js 한 곳에서 한다. 논리 크기는 vp.w, vp.h다.
initViewport();

// ---- 진단 ----
const errors = [];
function inCoop() { try { return state === S.COOP; } catch (e) { return false; } }   // state 선언 전에 난 예외도 안전하게
window.addEventListener('error', (e) => { errors.push(String(e.message)); if (inCoop()) showCoopError(e.error || e); });
window.addEventListener('unhandledrejection', (e) => { errors.push(String(e.reason)); if (inCoop()) showCoopError(e.reason); });

let state = S.TITLE;
let frames = 0;
let simTotal = 0;
let fpsCount = 0;
let fpsStart = performance.now();
let fps = 0;
let longFrames = 0;   // 50ms 넘게 걸린 프레임 수(진단)
// 협동 프레임 진단(화면 시간과 시뮬레이션 단계 수). 시뮬레이션은 읽지 않는다.
const diagDt = new Float32Array(4096);   // 최근 프레임 시간(ms)
const diagWork = new Float32Array(4096); // 최근 프레임에서 coop.frame(시뮬레이션 돌리기)에 쓴 시간(ms)
const diagK = [0, 0, 0, 0, 0, 0, 0, 0, 0];   // 프레임당 돌린 단계 수 칸(0~7, 8 이상)
let diagN = 0;
// 화면 움직임 고름(진단): 내가 달리는 프레임에서, 그린 위치가 실제로 움직인 거리 / (속도 x 프레임 시간). 이상적인 값은 늘 1이다.
let diagPx = 0; let diagPz = 0; let diagPok = false;
let diagMoveN = 0; let diagStillN = 0; let diagRSum = 0; let diagRSq = 0;
function diagMove(me, dt) {
  const sp = Math.hypot(me.vx, me.vz);
  if (diagPok && sp > 2 && dt > 0 && dt < 0.1) {
    const r = Math.hypot(me.x - diagPx, me.z - diagPz) / (sp * dt);
    diagMoveN++; diagRSum += r; diagRSq += r * r;
    if (r < 0.25) diagStillN++;
  }
  diagPx = me.x; diagPz = me.z; diagPok = true;
}
const diagSec = [0, 0, 0, 0, 0, 0];   // 프레임당 평균을 내려고 더하는 구간 시간(ms): 앞처리, 시뮬레이션, 그리기 준비(카메라, view), hud, 팀 hud, 그리기 제출(render)
let diagMultiMs = 0;   // 한 프레임에 4단계(두 턴) 이상 돌린 프레임이 쓴 시간 합
let diagMultiMax = 0;
function diagPct(arr, n, q) {
  const m = Math.min(n, arr.length);
  if (m === 0) return 0;
  const a = Array.from(arr.subarray(0, m)).sort((x, y) => x - y);
  return Math.round(a[Math.min(m - 1, Math.floor(m * q))] * 10) / 10;
}
let lastDepth = 0;
let engine = null;
let run = null;
let webgl = false;

window.__fp = {
  app: null,
  get engine() { return engine; },   // 측정 도구용(tools/perf_mobile.mjs)
  get run() { return run; },   // 진단과 자동 확인용(스크린숏 도구가 적과의 거리를 본다)
  mpHashes() { return coop && coop.hashLog ? Object.fromEntries(coop.hashLog) : null; },   // 협동 시험: 턴별 상태 해시
  // 협동 시험(5단계): ms 동안 탭을 숨긴 것처럼 프레임을 멈춘다. 끊김 대응 시험 도구가 부른다
  mpFault(on) { coopFault = !!on; },
  mpHide(ms) { if (coop) { coop.away(true); coopPausedUntil = performance.now() + ms; } },
  // 협동 시험(5단계): 내 시뮬레이션 상태를 일부러 어긋나게 한다(체력 1 깎기). 서버가 다시 맞추기를 보내야 한다
  mpCorrupt() { if (coop && coop.run) coop.run.players[coop.me].hp -= 1; },
  diagReset() { diagN = 0; diagK.fill(0); diagMultiMs = 0; diagMultiMax = 0; diagSec.fill(0); diagMoveN = 0; diagStillN = 0; diagRSum = 0; diagRSq = 0; },   // 진단 수치를 0으로(조건을 바꾼 뒤 다시 잴 때)
  report() {
    const i = engine ? engine.info() : { calls: 0, geometries: 0, textures: 0 };
    const p = run ? run.player : null;
    return {
      frames, simTime: Math.round(simTotal * 100) / 100, fps,
      calls: i.calls, geometries: i.geometries, textures: i.textures,
      alive: run ? run.aliveCount : 0, kills: run ? run.totalKills : 0,
      depth: run ? run.depth : lastDepth, phase: run ? run.phase : -1, outcome: run ? run.outcome : null,
      hp: p ? Math.round(p.hp) : 0, level: p ? p.level : 0, picks: p ? p.pickCount : 0, choiceOpen: run ? run.choice.open : false,
      state: STATE_NAMES[state], webgl, errors: errors.slice(),
      mp: coop === null ? null : {
        state: coop.state, code: coop.code, me: coop.me, chars: coop.run ? coop.run.players.map((p) => p.charId) : [], turn: coop.ls ? coop.ls.next : 0, ended: coop.ls ? coop.ls.ended : null,
        delay: coop.ls ? coop.ls.delay : 0, stalls: coop.ls ? coop.ls.stalls : 0,
        gapAvg: coop.ls && coop.ls.gapCount ? Math.round(coop.ls.gapSum / coop.ls.gapCount * 10) / 10 : 0, gapMax: coop.ls ? Math.round(coop.ls.gapMax) : 0,
        gapLate: coop.ls ? coop.ls.gapLate : 0, catchups: coop.ls ? coop.ls.catchups : 0, behind: coop.ls ? coop.ls.behind : 0, longFrames, resyncs: coop.resyncs || 0,
        frameErrors: coopFrameErrors, meChoice: coop.run ? coop.run.players[coop.me].choice.open : false, cardUi: choiceUI.isOpen(), pickCmd: coopPickCmd, pickedLevel: coopPickedLevel,
        reconnects: coop.reconnects || 0, replaying: !!coop.replaying, rejoined: !!coop.rejoined,
        diag: {
          move: { n: diagMoveN, still: diagMoveN ? Math.round(diagStillN / diagMoveN * 1000) / 10 : 0, mean: diagMoveN ? Math.round(diagRSum / diagMoveN * 100) / 100 : 0, std: diagMoveN ? Math.round(Math.sqrt(Math.max(0, diagRSq / diagMoveN - (diagRSum / diagMoveN) ** 2)) * 100) / 100 : 0 },
          sec: diagSec.map((v) => Math.round(v / Math.max(1, diagN) * 100) / 100),
          n: diagN, kHist: diagK.slice(), multiMs: Math.round(diagMultiMs), multiMax: Math.round(diagMultiMax * 10) / 10,
          dtP50: diagPct(diagDt, diagN, 0.5), dtP95: diagPct(diagDt, diagN, 0.95), dtP99: diagPct(diagDt, diagN, 0.99), dtMax: diagPct(diagDt, diagN, 0.9999),
          workP50: diagPct(diagWork, diagN, 0.5), workP95: diagPct(diagWork, diagN, 0.95), workP99: diagPct(diagWork, diagN, 0.99),
        },
      },
    };
  },
};

// ---- 저장 ----
function createMemoryStorage() {
  const mem = new Map();
  return {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => { mem.set(k, String(v)); return true; },
    removeItem: (k) => { mem.delete(k); },
  };
}

// ---- 탭 중복 방지 ----
// 같은 저장을 두 탭이 쓰면 서로 덮어쓰므로, 늦게 연 탭은 안내만 띄우고 저장하지 않는다.
const TAB_KEY = 'fallpoint-tab';
const TAB_WAIT_MS = 300;

// BroadcastChannel이 없는 브라우저에서는 탭 감지를 하지 않는다(층 규칙상 localStorage는 save.js만 쓴다).
function openTabLink(onMsg) {
  if (typeof BroadcastChannel !== 'function') return { send() {} };
  const ch = new BroadcastChannel(TAB_KEY);
  ch.onmessage = (e) => onMsg(e.data);
  return { send: (m) => ch.postMessage(m) };
}

// 먼저 연 탭이 이긴다. 동시에 열면 id가 작은 쪽이 이긴다. 결과는 { primary, onGone(fn), bye() }.
function claimTab() {
  const myId = Date.now() + Math.random();
  let active = false;
  let lost = false;
  let goneFn = null;
  const link = openTabLink((m) => {
    if (!m || typeof m !== 'object') return;
    if (m.type === 'hello' && m.id !== myId) {
      if (active) link.send({ type: 'here', to: m.id });
      else if (m.id < myId) lost = true;
    } else if (m.type === 'here' && m.to === myId) {
      lost = true;
    } else if (m.type === 'bye' && lost && goneFn) {
      goneFn();
    }
  });
  link.send({ type: 'hello', id: myId });
  return new Promise((ok) => {
    setTimeout(() => {
      if (!lost) active = true;
      ok({ primary: !lost, onGone(fn) { goneFn = fn; }, bye() { link.send({ type: 'bye' }); } });
    }, TAB_WAIT_MS);
  });
}

function showTabBlocker(claim) {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;background:#0b0f14;color:#e8eef5;font:16px sans-serif;text-align:center;padding:24px';
  const msg = document.createElement('div');
  msg.textContent = '다른 탭에서 실행 중입니다.\n이 탭에서는 저장하지 않습니다.';
  msg.style.whiteSpace = 'pre-line';
  box.appendChild(msg);
  document.body.appendChild(box);
  claim.onGone(() => {
    msg.textContent = '다른 탭이 닫혔습니다.\n새로 고침하면 이 탭에서 시작할 수 있습니다.';
    if (box.querySelector('button')) return;
    const b = document.createElement('button');
    b.textContent = '새로 고침';
    b.style.cssText = 'min-width:160px;min-height:52px;font-size:16px';
    b.addEventListener('click', () => location.reload());
    box.appendChild(b);
  });
}

const tabClaim = (autoplay || slotParam) ? null : await claimTab();
const otherTabActive = tabClaim !== null && !tabClaim.primary;
if (tabClaim && tabClaim.primary) window.addEventListener('pagehide', () => tabClaim.bye());

const storage = (autoplay || slotParam) ? createMemoryStorage() : createStorage();
const loaded = (autoplay || slotParam || otherTabActive) ? { save: createDefaultSave(), status: 'new' } : loadSave(storage);
const save = loaded.save;
if (autoplay) {
  save.unlockedTier = Math.max(save.unlockedTier, paramTier);
  save.clearedTier = Math.max(save.clearedTier, paramTier);
}
const seedBase = paramSeed !== null ? paramSeed : (Math.random() * 2147483647) | 0;
// 마지막 깊이를 끝낸 원정(pendingRun.final)은 완주로 정산한다(보상 장비 추첨에 쓰는 rng를 따로 둔다)
// 새로 고침 재접속(멀티플레이 설계 1.5): 원정 중이던 방 코드와 자리 토큰을 탭 저장소(sessionStorage)에 둔다.
// 남아 있으면 끝나지 않은 원정(pendingRun)을 복구하지 않고 그 방에 다시 붙는다. 다시 붙지 못하면 그때 복구한다.
const MP_RESUME_KEY = 'fallpoint-mp';
function readMpResume() {
  try {
    const v = JSON.parse(sessionStorage.getItem(MP_RESUME_KEY) || 'null');
    return v && typeof v.code === 'string' && typeof v.token === 'string' ? v : null;
  } catch { return null; }
}
function writeMpResume(v) {
  try { if (v) sessionStorage.setItem(MP_RESUME_KEY, JSON.stringify(v)); else sessionStorage.removeItem(MP_RESUME_KEY); } catch { /* 탭 저장소를 못 쓰면 재접속만 안 된다 */ }
}
const mpResume = otherTabActive ? null : readMpResume();
const recovered = (autoplay || slotParam || otherTabActive || mpResume) ? null : recoverPendingRun(save, createRng(seedBase + 2000), save.pendingRun ? MODES[save.pendingRun.mode] : null);
if (recovered) writeSave(storage, save);
setViewChar(save.chars.selected);   // 장비 문구는 처음부터 고른 인양사를 따른다
const app = {
  save, storage,
  rng: createRng(seedBase + 1000),
  persist() {
    if (run === null) setViewChar(save.chars.selected);   // 거점에서 인양사를 바꾸면 장비 문구도 따라간다
    writeSave(storage, save);
    if (app.account) app.account.onSaved();
  },
  startRun(modeId, tier) { startRun(modeId, tier, null); },
  mpEnabled,
  openCoop() { openCoopEntry(''); },
  openSettings() { screens.showSettings(app, () => applySettings(true)); },
  get preview() { return hubScene ? hubScene.preview : null; },   // 인양사 탭의 3D 미리 보기(거점 장면이 있을 때만)
  playSound(id) { play(id); },
  setHubTab(id) { if (sceneKind === 'hub') engine.applyCameraPose(id === 'crew' ? CREW_POSE : HUB_POSE); },
};
// 계정(구글 로그인, 저장 동기화). 자동 플레이와 다른 탭이 열려 있을 때는 쓰지 않는다. 서버가 없으면 조용히 게스트다.
if (!autoplay && !slotParam && !otherTabActive) {
  app.account = createAccount({
    save,
    storage,
    isBusy: () => state !== S.TITLE && state !== S.HUB,
    onApplied: () => {
      // 서버에서 내려받은 저장을 적용한 뒤 화면을 다시 그린다
      applySettings(true);
      // 내려받은 저장에 끝나지 않은 원정(pendingRun)이 있으면 지금 복구한다. 두면 다음 출격의 beginRun이 덮어써 장비가 사라진다.
      const rec = recoverPendingRun(save, createRng((Math.random() * 2147483647) | 0), save.pendingRun ? MODES[save.pendingRun.mode] : null);
      if (rec) {
        app.persist();
        screens.showRecovered(rec, () => { if (state === S.HUB) toHub(); });
        return;
      }
      if (state === S.HUB) toHub();
    },
  });
}
// 부팅 때 복구했으면 계정이 만들어진 뒤 올리기 대상으로 표시한다
if (recovered && app.account) app.account.onSaved();
window.__fp.app = app;

// ---- 화면 요소 ----
const canvas = document.getElementById('gl');
const input = createInputState();
window.__fp.input = input;   // 진단과 자동 확인용(입력 칸 읽기)
let inputCtl = null;
let hud = null;
let choiceUI = null;
let autoPickT = 0;
let hub = null;
let screens = null;
let hubScene = null;
let blankScene = null;
let sceneKind = 'none'; // 'hub' | 'world' | 'none'
let worldScene = null;
let view = null;
let parkScene = null;
let acc = 0;
let autoWait = 0;
let autoSeedStep = 0;
let lastRunMode = paramMode;
let lastRunTier = paramTier;
let hintChest = false;
let hintBeacon = false;
let lockWasOn = false;
let lastVolume = -1;
let lootDirty = false;
let lootSavedAt = 0;
const fxWatch = createFxWatch();
let fxLastT = -1;

function applySettings(force) {
  const st = save.settings;
  input.sensitivity = st.lookSensitivity;
  setOrientationMode(st.orientation);
  engine.setFxLevel(paramFx !== null ? paramFx : (autoplay ? 'low' : st.fxLevel));   // 같은 값이면 아무것도 하지 않는다
  setViewLow(engine.fxLevel === 'low');
  if (force || st.sfxVolume !== lastVolume) {
    lastVolume = st.sfxVolume;
    setVolume(st.sfxVolume);
  }
}

// 숨겨진 객체(보스, 예고 원 등)의 지오메트리는 처음 보일 때 GPU에 올라가 깊이 도중 geometries가 늘어난다.
// 원정 시작 때 한 번 모두 보이게 해서 그려 두고, 원래 보임 상태로 되돌린다(메모리 증가 오탐 방지).
function warmUpScene(scene) {
  const saved = [];
  scene.traverse((o) => { saved.push(o, o.visible); o.visible = true; });
  engine.applyCameraPose(HUB_POSE);
  engine.renderer.render(scene, engine.camera);
  engine.warmGlow(scene);   // 번짐 패스의 재질도 미리 준비한다(처음 그릴 때의 끊김 방지)
  for (let i = 0; i < saved.length; i += 2) saved[i].visible = saved[i + 1];
}

function showHubScene() {
  if (autoplay) {
    if (!blankScene) blankScene = new THREE.Scene();
    engine.setScene(blankScene);
    sceneKind = 'none';
    return;
  }
  if (!hubScene) hubScene = createHubScene(createCharView);
  engine.setScene(hubScene.scene);
  engine.applyCameraPose(HUB_POSE);
  sceneKind = 'hub';
}

function toHub() {
  state = S.HUB;
  hud.setVisible(false);
  inputCtl.setEnabled(false);
  screens.hideAll();
  showHubScene();
  hub.show();
}

// ---- 가로 우선 ----
// 터치 기기에서 사용자가 손을 뗄 때마다(첫 동작 포함) 전체 화면과 가로 고정을 시도한다.
// 지원하지 않거나 거부되면(iOS Safari, iframe 등) 조용히 넘어간다. 이미 설치한 앱이면 매니페스트의 가로 방향에 맡긴다.
// 사용자가 전체 화면에서 나온 뒤에는 다음 동작에서 다시 시도하되, 시도 사이를 8초 비우고 연속 2번 거부되면 그만둔다.
const FS_RETRY_MS = 8000;
const FS_MAX_FAILS = 2;
let fsLastTry = -1e9;
let fsFails = 0;

function isInstalledApp() {
  if (navigator.standalone) return true;
  if (!window.matchMedia) return false;
  return window.matchMedia('(display-mode: fullscreen)').matches || window.matchMedia('(display-mode: standalone)').matches;
}

function lockLandscape() {
  if (screen.orientation && screen.orientation.lock) return screen.orientation.lock('landscape');
  return null;
}

function tryLandscape() {
  try {
    if (autoplay || save.settings.orientation === 'off' || fsFails >= FS_MAX_FAILS) return;
    if (!isTouchDevice() || isInstalledApp() || document.fullscreenElement) return;
    const now = performance.now();
    if (now - fsLastTry < FS_RETRY_MS) return;
    fsLastTry = now;
    const root = document.documentElement;
    const fs = root.requestFullscreen ? root.requestFullscreen() : null;
    Promise.resolve(fs).then(lockLandscape).then(() => { fsFails = 0; }).catch(() => { fsFails++; });
  } catch (e) { /* 무시 */ }
}

// 데스크톱(마우스 포인터이고 화면이 넓음)과 자동 플레이, 설정에서 켠 경우에는 세로 안내를 띄우지 않는다.
const finePointer = window.matchMedia ? window.matchMedia('(pointer:fine)') : null;
function needsRotate() {
  if (autoplay || save.settings.portraitPlay) return false;
  if (vp.h <= vp.w) return false;
  if (finePointer && finePointer.matches && vp.w >= 700) return false;
  return true;
}

function updateRotateGuard() {
  const inRun = state === S.RUN || state === S.PAUSE;
  const need = inRun && needsRotate();
  if (need && state === S.RUN) pauseRun();
  screens.setRotateGuard(need);
}

function setControls(on) {
  if (!on) choiceUI.hide();   // 카드 화면은 멈춘 화면(일시정지, 결과, 종료)에 겹치지 않는다. 열린 상태(run.choice.open)는 남고 돌아오면 다시 띄운다.
  inputCtl.setEnabled(on);
  if (on && autoplay) input.enabled = false; // 자동 플레이는 사람 입력을 막는다
  hud.setVisible(on);
}

// ---- 레벨 업 카드 ----
// 고른 순간 눌려 있던 버튼 입력과 쌓인 시점 이동을 지운다(멈춘 동안 쌓인 값이 다음 단계에 한꺼번에 먹지 않게).
function clearPickInput() {
  input.jump = false; input.dash = false; input.skillA = false; input.skillB = false; input.skillC = false;
  input.interact = false;
  input.lookDX = 0; input.lookDY = 0;
}

function pickCard(slot) {
  if (!run || !run.choice.open) return;
  applyPick(run, slot);
  clearPickInput();
  acc = 0;
  autoPickT = 0;
}

function showChoice() {
  const p = run.player;
  inputCtl.cancelAim();   // 끌어서 조준 중이던 손가락은 시전하지 않고 취소한다(무기 스킬 설계 5.2)
  choiceUI.show(run.choice, p.cards, run.choice.level, p.pendingPicks - 1, pickCard);
}

// ---- 원정 시작과 끝 ----
function startRun(modeId, tier, seedOverride) {
  if (!canSortie(save)) {
    screens.showNotice('넘친 장비가 있습니다.\n보관함에서 정리해야 출격할 수 있습니다.');
    return;
  }
  const mode = MODES[modeId];
  if (!mode || !mode.canEnter(save, tier)) return;
  if (modeId === 'infinite') save.stats.infiniteRuns += 1;
  else save.stats.runs += 1;
  save.selectedTier = tier;
  save.selectedMode = modeId;
  app.persist();
  lastRunMode = modeId;
  lastRunTier = tier;

  hub.hide();
  screens.hideAll();
  const seed = seedOverride !== null ? seedOverride : (paramSeed !== null ? paramSeed : (Math.random() * 2147483647) | 0);
  run = newRun(save, modeId, tier, seed, input, (autoplay || debugGod) && paramChar && CHARACTERS[paramChar] ? paramChar : undefined);
  app.persist();   // beginRun이 쓴 빈 pendingRun을 저장한다(창을 닫아도 이후 주운 장비가 남는다)
  run.debug.god = debugGod;
  run.debug.fastClear = debugFast;
  if (!autoplay || debugPickUi) run.pickPolicy = null;   // 사람이 직접 고른다. 자동 플레이는 기본 정책('balanced')으로 멈추지 않는다.
  inputCtl.setKit(CHARACTERS[run.charId]);
  inputCtl.setKit(run.player.skills);   // 스킬 칸은 지금 쓰는 스킬(전용 세트 4부위면 변형 스킬)로 덮는다
  inputCtl.setKitMove(run.player.dashSkill, run.player.airSkill);
  setViewChar(run.charId);
  if (debugXp > 0) grantXp(run, debugXp);
  autoPickT = 0;
  worldScene = createStageScene(run.stageDef, run.layout);
  // RunView는 한 번만 만들고 원정마다 새 장면에 붙여 쓴다(원정을 반복해도 GPU 자원이 늘지 않게)
  if (view) view.attach(worldScene.scene);
  else view = createRunView(worldScene.scene);
  warmUpScene(worldScene.scene);
  engine.setScene(worldScene.scene);
  sceneKind = 'world';
  lastDepth = run.depth;
  acc = 0;
  hintChest = false;
  hintBeacon = false;
  fxWatch.reset();
  state = S.RUN;
  applySettings(false);
  setControls(true);
  if (!save.tutorial.controls) {
    save.tutorial.controls = true;
    app.persist();
    hud.showHint('controls', run.charId, run.player.skills, run.player.stats.uniques.L11, run.player.dashSkill, run.player.airSkill);
  }
}

// 원정이 끝나면 RunView와 world 장면을 모두 해제하고 종료 화면을 띄운다.
function endRun(summary) {
  state = S.RUN_END;
  setControls(false);
  screens.hideAll();
  if (view) {
    // world 장면을 해제하면 안에 있는 객체의 지오메트리도 해제되므로, 먼저 RunView를 빈 장면으로 옮겨 둔다
    if (!parkScene) parkScene = new THREE.Scene();
    view.attach(parkScene);
  }
  if (worldScene) { worldScene.dispose(); worldScene = null; }
  run = null;
  autoWait = 0;
  showHubScene();
  screens.showRunEnd(summary, () => toHub());
}

function finishReturn() {
  const how = run.mode.isFinalDepth(run.depth) ? 'clear' : 'return';
  const summary = settleRunEnd(save, run, how, app.rng);
  app.persist();
  endRun(summary);
}

function continueRun() {
  screens.hideAll();
  nextDepth(run);
  const next = createStageScene(run.stageDef, run.layout);
  view.attach(next.scene);
  engine.setScene(next.scene);
  worldScene.dispose();
  worldScene = next;
  lastDepth = run.depth;
  clearFx(run);
  acc = 0;
  hintChest = false;
  hintBeacon = false;
  state = S.RUN;
  setControls(true);
}

function enterStageResult() {
  secureStage(save, run);
  if (run.mode.isFinalDepth(run.depth)) {
    // 마지막 깊이: 결과 화면 없이 바로 정산하고 원정 종료 화면으로 간다(완주 보상은 이 시점에 저장).
    const summary = settleRunEnd(save, run, 'clear', app.rng);
    app.persist();
    endRun(summary);
    return;
  }
  app.persist();
  state = S.RESULT;
  autoWait = 0;
  setControls(false);
  screens.showStageResult(run, {
    onEquip(bagIndex) {
      const r = equipFromBag(save, run.bagSecured, bagIndex, run.charId);
      if (!r.ok) return r; // 보관함이 가득 차면 장착하지 않는다. 화면이 이유를 띄운다.
      refreshRun(run, save); // sim.refreshRun이 장착 복사, 능력치, buildEffects까지 한다
      inputCtl.setKit(run.player.skills);   // 세트 4부위가 켜지거나 꺼지면 스킬 버튼이 바뀐다
      inputCtl.setKitMove(run.player.dashSkill, run.player.airSkill);
      app.persist();
      return r;
    },
    onContinue: continueRun,
    onReturn: finishReturn,
  });
}

function enterDeath() {
  const summary = settleRunEnd(save, run, 'death', app.rng);
  app.persist();
  endRun(summary);
}

function pauseRun() {
  if (state !== S.RUN || !run || run.outcome || run.phase === PHASE.DEAD) return;
  state = S.PAUSE;
  setControls(false);
  screens.showPause(run, {
    onResume: resumeRun,
    onSettings: () => screens.showSettings(app, () => applySettings(true)),
    onAbandon: () => {
      const summary = settleRunEnd(save, run, 'abandon', app.rng);
      app.persist();
      endRun(summary);
    },
    // 깊이 완료 단계에서는 포기 대신 결과 화면으로 간다(마지막 깊이면 완주 정산)
    onResult: run.phase === PHASE.COMPLETE ? () => {
      if (run.pendingSettle) {
        settleDepthComplete(save, run, app.rng);
        run.pendingSettle = false;
      }
      run.outcome = 'stageResult';
      screens.hideAll();
      state = S.RUN;
      enterStageResult();
    } : null,
  });
}

function resumeRun() {
  if (state !== S.PAUSE) return;
  screens.hideAll();
  run.autoSalvage = save.settings.autoSalvage;
  acc = 0;
  state = S.RUN;
  setControls(true);
}

function persistLoot() {
  if (!lootDirty) return;
  lootDirty = false;
  lootSavedAt = performance.now();
  app.persist();
}

// ---- 타격감(그림과 시간 흐름만. 시뮬레이션 결과는 같다) ----
// 근접 베기가 적을 맞힌 프레임 뒤에 시뮬레이션 시간을 잠깐 멈춘다(히트스톱). 3타와 치명타는 더 길다. 0.25초에 한 번까지.
// 화면 흔들림은 사건마다 진폭과 시간이 다르다(미술 방향 3장 9번). 플레이어에서 25 m 넘게 떨어진 사건은 흔들지 않고,
// 움직임 줄이기 설정이면 흔들지 않는다. 자동 플레이(측정, 스모크)에서는 하지 않는다. 히트스톱 대상은 근접만이다.
const HITSTOP = 0.045, HITSTOP_BIG = 0.08, HITSTOP_GAP = 0.25;
const SHAKE_FAR2 = 25 * 25;
const reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
let hitstopT = 0;
let hitstopGap = 0;
let shakeT = 0;
// 번개 칼춤 마무리로 몸이 옮겨지면 카메라가 시전한 자리에서 끝 위치로 이 시간(초) 동안 옮겨 간다(SET_SKILL_DESIGN 2.3)
const CAM_EASE_TIME = 0.2;
let camEaseT = 0;
let camFromX = 0, camFromY = 0, camFromZ = 0;
let shakeDur = 0.1;
let shakeAmp = 0;
const shakePose = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0 };

// 남은 흔들림보다 세면 새 흔들림으로 바꾼다
function shake(run, x, z, amp, dur) {
  const p = run.player;
  if ((x - p.x) * (x - p.x) + (z - p.z) * (z - p.z) > SHAKE_FAR2) return;
  const now = shakeT > 0 ? shakeAmp * shakeT / shakeDur : 0;
  if (amp < now) return;
  shakeAmp = reducedMotion ? 0 : amp;
  shakeDur = dur;
  shakeT = dur;
}

function readImpact(run) {
  const list = run.fx.list;
  const cnt = run.fx.count;
  const melee = MELEE_CHARS[run.charId] === true;
  let stop = 0;
  let crit = false;
  for (let i = 0; i < cnt; i++) {
    const f = list[i];
    if (f.type === FX.CRIT) {
      crit = true;
      if (!melee) shake(run, f.x, f.z, 0.03, 0.06);
    } else if (f.type === FX.SLASH && f.ref >= 8) {
      const style = f.ref % 8;
      const big = style === SLASH_STYLE.DOWN || style === SLASH_STYLE.WHIRL_END;
      if (big) shake(run, f.x, f.z, 0.09, 0.1);
      const want = big ? HITSTOP_BIG : HITSTOP;
      if (want > stop) stop = want;
    } else if (f.type === FX.SLASH && f.ref % 8 === SLASH_STYLE.WHIRL_END) shake(run, f.x, f.z, 0.09, 0.1);
    else if ((f.type === FX.EXPLODE && f.a >= 4) || f.type === FX.ORBITAL) shake(run, f.x, f.z, 0.08, 0.15);
    else if (f.type === FX.DIVE && f.a >= 0.5) shake(run, f.x, f.z, 0.1, 0.15);
    else if (f.type === FX.PLAYER_HURT) shake(run, f.x, f.z, 0.1, 0.12);
    else if (f.type === FX.BOSS_SPAWN) shake(run, run.player.x, run.player.z, 0.15, 0.3);
  }
  if (stop > 0 && crit) stop = HITSTOP_BIG;
  if (stop > 0 && hitstopGap <= 0) {
    hitstopT = stop;
    hitstopGap = HITSTOP_GAP;
  }
}

function shaken(pose, dt) {
  if (shakeT <= 0) return pose;
  shakeT -= dt;
  const k = shakeT > 0 ? shakeT / shakeDur : 0;
  const a = shakeAmp * k;
  const ph = shakeT * 190;
  shakePose.x = pose.x + Math.sin(ph) * a; shakePose.y = pose.y + Math.cos(ph * 1.3) * a; shakePose.z = pose.z;
  shakePose.tx = pose.tx; shakePose.ty = pose.ty; shakePose.tz = pose.tz;
  return shakePose;
}

// ---- 프레임 ----
function runFrame(dt) {
  dt *= debugSlow;   // slow 질의가 있으면 시뮬레이션과 그림을 함께 느리게 돌린다
  if (input.pause || input.bag) {
    input.pause = false;
    input.bag = false;
    if (!autoplay) { pauseRun(); if (state !== S.RUN) return; }
  }
  run.camera.halfFovH = engine.halfFovH;
  run.camera.halfFovV = engine.halfFovV;
  run.camera.autoLook = save.settings.autoLook !== false;
  // 자동 플레이 + fast는 메모리 스모크용 가속: 실시간의 4배, 한 프레임 최대 24단계
  const boost = autoplay && debugFast;
  const maxSteps = boost ? 24 : MAX_STEPS_PER_FRAME;
  if (hitstopGap > 0) hitstopGap -= dt;
  if (hitstopT > 0) hitstopT -= dt;   // 히트스톱 동안은 시간을 쌓지 않는다
  else acc += boost ? dt * 4 : dt;
  let steps = 0;
  while (acc >= SIM_DT && steps < maxSteps) {
    if (autoplay && !run.choice.open) autopilotStep(run, input, SIM_DT);
    stepSim(run, SIM_DT);
    if (!run.choice.open) simTotal += SIM_DT;   // 카드 선택으로 멈춘 단계는 진행 시간에 세지 않는다
    if (run.choice.open) { acc = 0; break; }
    acc -= SIM_DT;
    steps++;
  }
  if (steps === maxSteps) acc = 0;

  // 카드 화면: sim이 열면 띄우고, 고르면 닫힌다. 자동 플레이(pick=ui)는 기다린 뒤 첫 카드를 고른다.
  if (run.choice.open) {
    if (!choiceUI.isOpen()) {
      // 카드를 누르려면 포인터 잠금을 풀어야 한다. lockWasOn을 먼저 꺼서 잠금 해제가 일시정지로 이어지지 않게 한다.
      lockWasOn = false;
      if (document.exitPointerLock) document.exitPointerLock();
      showChoice();
    }
    if (autoplay && !debugPickHold) {
      autoPickT += dt;
      if (autoPickT >= AUTO_PICK_WAIT) { choiceUI.hide(); pickCard(0); }
    }
  }

  if (run.phase === PHASE.DEAD) inputCtl.cancelAim();   // 사망 중에는 조준을 취소한다

  if (run.pendingSettle) {
    settleDepthComplete(save, run, app.rng);
    app.persist();
    run.pendingSettle = false;
  }
  if (run.saveDirty) {   // 장비를 주웠다. pendingRun에 복사해 저장한다
    syncPendingRun(save, run);
    app.persist();
    run.saveDirty = false;
    lootDirty = false;
  }
  // 잔해 골드와 자동 분해 재료는 얻는 즉시 저장 객체로 옮기고, 파일에는 간격을 두고 쓴다(기획 9.5)
  if (flushLoot(save, run)) lootDirty = true;
  if (lootDirty && performance.now() - lootSavedAt >= LOOT_SAVE_MS) persistLoot();

  const p = run.player;
  for (let i = 0; i < run.fx.count; i++) {
    const f = run.fx.list[i];
    if (f.type === FX.FLURRY && f.ref >= 8) { camEaseT = CAM_EASE_TIME; camFromX = f.a; camFromY = f.b; camFromZ = f.c; }
  }
  if (camEaseT > 0) {
    camEaseT = camEaseT > dt ? camEaseT - dt : 0;
    const u = camEaseT / CAM_EASE_TIME;
    const k = u * u * (3 - 2 * u);   // 남은 비율. 처음과 끝이 느리다
    cameraPose(run.camera, run.layout, p.x + (camFromX - p.x) * k, p.y + (camFromY - p.y) * k, p.z + (camFromZ - p.z) * k, run.camera.pose, dt);
  } else cameraPose(run.camera, run.layout, p.x, p.y, p.z, run.camera.pose, dt);
  if (!autoplay) readImpact(run);
  engine.applyCameraPose(shaken(run.camera.pose, dt));
  view.sync(run, dt);
  view.consumeFx(run);
  hud.update(run, save);
  hud.consumeFx(run);
  audioConsumeFx(run);
  clearFx(run);

  if (!hintChest && !save.tutorial.chest && run.prompt.active) {
    hintChest = true;
    save.tutorial.chest = true;
    app.persist();
    hud.showHint('chest');
  }
  if (!hintBeacon && !save.tutorial.beacon && run.beacon.state >= BEACON.ARMING) {
    hintBeacon = true;
    save.tutorial.beacon = true;
    app.persist();
    hud.showHint('beacon');
  }

  if (run.outcome === 'stageResult') enterStageResult();
  else if (run.outcome === 'dead') enterDeath();
}

// ---- 협동(멀티플레이 설계 4.2, 5장 3단계) ----
// 시뮬레이션은 coop_client의 락스텝이 턴 단위로 돌린다. 여기서는 내 입력을 프레임으로 만들고, 내 자리 문맥으로 그린다.
// 화면 카메라(coopCam)는 내 손으로 바로 돌고, 시뮬레이션 쪽 카메라는 턴에 실린 시점으로 따라온다.
let coop = null;
let coopCam = null;
let coopBot = null;
let coopCharId = '';          // 대기실에서 고른 인양사(방에 들어올 때마다 허브에서 고른 인양사로 시작한다)
let coopPickCmd = 0;
let coopPickedLevel = -1;    // 이미 골라서 보낸 카드의 레벨. 턴으로 돌아와 다음 카드나 닫힘이 되기 전까지 같은 화면을 다시 띄우지 않는다
let coopPickedAt = 0;
const COOP_PICK_WAIT_MS = 2500;   // 이만큼(에 내 화면이 받은 턴보다 늦은 시간의 두 배를 더해) 지나도 안 바뀌면 보낸 선택이 사라진 것으로 보고 카드를 다시 띄운다. 느린 기기는 선택이 돌아오는 데 1~2초 걸린다
let coopChoice = 0;          // 결과 화면에서 고른 명령(계속, 귀환). 락스텝이 받을 때까지 보낸다
let coopResultOpen = false;
let coopBagMark = 0;         // 이번 깊이가 시작될 때 내 가방 장비 수(결과 화면에 새로 얻은 장비만 보인다)
let coopCountedRun = null;
let coopPausedUntil = 0;
let lobby = null;
let teamHud = null;
const coopFrameBuf = createFrame();
const coopScratch = () => createDefaultSave();

function coopStatus(text) {
  if (screens) screens.showNotice(text);
}

// 함께하기 첫 화면(멀티플레이 설계 2.2). code를 주면(초대 링크) 코드 칸을 채워 둔다.
function openCoopEntry(code, errText) {
  state = S.COOP;
  hub.hide();
  screens.hideAll();
  showHubScene();
  lobby.showEntry({
    nick: save.settings.nick,
    code: code || '',
    onCreate(nick) { keepNick(nick); connectCoop('new'); },
    onJoin(c, nick) { keepNick(nick); connectCoop(c); },
    onBack() { lobby.hide(); coop = null; toHub(); },
  });
  if (errText) lobby.error(errText);
}

function keepNick(nick) {
  if (nick && nick !== save.settings.nick) { save.settings.nick = nick; app.persist(); }
}

// 대기실에서 고를 수 있는 인양사(열렸고 구현이 끝난 것)와 지금 고른 인양사
function coopChars() {
  return CHARACTER_ORDER.filter((id) => isUnlocked(save, id) && CHARACTERS[id].ready);
}

function coopMyChar() {
  if ((autoplay || debugGod) && paramChar && CHARACTERS[paramChar]) return paramChar;   // 시험용: char=질의로 인양사를 정한다(해금과 상관없이)
  const list = coopChars();
  if (list.indexOf(coopCharId) >= 0) return coopCharId;
  coopCharId = list.indexOf(save.chars.selected) >= 0 ? save.chars.selected : list[0] || save.chars.selected;
  return coopCharId;
}

function coopTiers() {
  const out = [];
  for (let t = 1; t <= 6; t++) if (MODES.normal.canEnter(save, t)) out.push(t);
  return out;
}

// 버전 검사(멀티플레이 설계 1.8): 통신 규칙 판과 배포 판 이름(sw.js의 VERSION, 배포 때 바뀐다)이 같아야 같은 방에서 논다.
// 방에 붙기 전에 판 이름을 다 읽을 때까지 기다린다(먼저 붙으면 판 이름 없이 비교된다).
let buildVer = 'dev';
const buildVerReady = fetch('sw.js', { cache: 'no-store' }).then((r) => r.text()).then((t) => {
  const m = /const VERSION = '([^']+)'/.exec(t);
  if (m) buildVer = m[1];
}).catch(() => {});

// 중계 서버에 붙는다. room은 'new'(방 만들기) 또는 방 코드. token을 주면 그 자리로 다시 붙는다(새로 고침 재접속)
function connectCoop(room, token) {
  coopCharId = '';
  state = S.COOP;
  hub.hide();
  screens.hideAll();
  if (!mpAutoUi) lobby.showWait(room === 'new' ? '방을 만드는 중입니다' : '방에 들어가는 중입니다', () => { if (coop) coop.leave(); openCoopEntry(room === 'new' ? '' : room); });
  coop = createCoopSession({
    url: relayUrl(params),
    get ver() { return PROTO_VER + ':' + buildVer; },
    nick: params.get('nick') || save.settings.nick || '',
    save,
    scratchSave: coopScratch,
    onRoom(r) {
      window.__fp.room = r.code;
      if (r.state !== 'lobby') return;
      const me = r.seats[r.me];
      if (me && !me.char) coop.setLoadout(loadoutFromSave(save, autoplay && !debugPickUi, coopMyChar()));
      if (mpAutoUi) {
        if (r.me !== r.host && me && me.char && !me.ready) coop.ready(true);
        if (r.me === r.host && mpAutoN > 0 && r.seats.length >= mpAutoN && r.seats.every((x, i) => x.char && (i === r.host || x.ready))) coop.start();
        return;
      }
      lobby.showRoom(r, {
        tiers: coopTiers(),
        chars: coopChars().map((id) => ({ id })),
        myChar: coopMyChar(),
        onChar: (id) => { coopCharId = id; coop.setLoadout(loadoutFromSave(save, autoplay && !debugPickUi, id)); },
        onTier: (t) => coop.config(t),
        onReady: (on) => coop.ready(on),
        onStart: () => coop.start(),
        onLeave: () => { coop.leave(); openCoopEntry(''); },
        onCopy: () => shareInvite(r.code),
      });
    },
    setupRun(r) { r.debug.god = debugGod; },   // 모든 창이 같은 질의로 열어야 한다(시험용)
    onBegin: coopBegin,
    onJoined(code, tok) { writeMpResume({ code, token: tok }); },
    onError(text) {
      if (token) { coopResumeFailed(text); return; }
      if (lobby.open) lobby.error(text); else coopStatus(text);
    },
    onClosed(text) {
      writeMpResume(null);
      if (run !== null && coop && coop.run === run) { coopEnd(coop.ls.ended || 'return'); coopStatus(text); return; }
      if (token) { coopResumeFailed(text); return; }
      openCoopEntry('', text);
    },
    onResync() { lobby.showWait('화면이 동료와 어긋나 원정을 다시 맞추는 중입니다'); setControls(false); },
    onReplay(done, total) { if (lobby.open) lobby.error(Math.floor(done / Math.max(1, total) * 100) + '%'); },
    onReconnecting() {
      setControls(false);
      lobby.showWait('연결이 끊겨 다시 붙는 중입니다', () => { coop.leave(); writeMpResume(null); coopEnd('return'); });
    },
  });
  if (token) lobby.showWait('원정에 다시 들어가는 중입니다');
  const sess = coop;
  buildVerReady.then(() => {
    if (coop !== sess) return;
    if (token) sess.join(room, token);
    else if (room === 'new') sess.create();
    else sess.join(room);
  });
}

// 새로 고침 뒤 방에 다시 붙지 못했다. 그때 끝나지 않은 원정을 복구해 장비를 보관함으로 옮긴다
function coopResumeFailed(text) {
  writeMpResume(null);
  if (coop) coop.leave();
  coop = null;
  lobby.hide();
  const rec = recoverPendingRun(save, createRng((Math.random() * 2147483647) | 0), save.pendingRun ? MODES[save.pendingRun.mode] : null);
  if (rec) { app.persist(); toHub(); screens.showRecovered(rec, () => {}); return; }
  toHub();
  coopStatus(text);
}

// 초대 링크를 보낸다. 공유 창이 있으면 그것을, 없으면 복사한다
function shareInvite(code) {
  const url = inviteUrl(code);
  if (navigator.share) {
    navigator.share({ title: '낙하점 함께하기', text: '방 코드 ' + code, url }).catch(() => {});
    return;
  }
  const done = () => lobby.error('초대 링크를 복사했습니다.');
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, () => lobby.error(url));
  else lobby.error(url);
}

function coopBegin(sess) {
  lobby.hide();
  coopResultOpen = false;
  coopChoice = 0;
  if (!sess.rejoined && coopCountedRun !== sess.run) {   // 다시 맞추기나 새로 고침으로 다시 만든 원정은 세지 않는다
    coopCountedRun = sess.run;
    save.stats.runs += 1;
    save.stats.coopRuns += 1;
    app.persist();
  }
  run = sess.run;
  coopCam = createCameraState();
  const me = run.players[sess.me];
  coopCam.yaw = me.camera.yaw;
  coopCam.pitch = me.camera.pitch;
  coopBot = autoplay ? createBotState() : null;
  usePlayer(run, sess.me);
  inputCtl.setKit(run.player.skills);
  inputCtl.setKitMove(run.player.dashSkill, run.player.airSkill);
  setViewChar(run.charId);
  if (sess.rejoined) {   // 다시 돌린 원정: 가방을 끝나지 않은 원정 기록에 맞춘다
    syncPendingRun(save, run);
    app.persist();
  }
  usePlayer(run, 0);
  const old = worldScene;
  worldScene = createStageScene(run.stageDef, run.layout);
  if (view) view.attach(worldScene.scene);
  else view = createRunView(worldScene.scene);
  if (old) old.dispose();
  warmUpScene(worldScene.scene);
  engine.setScene(worldScene.scene);
  sceneKind = 'world';
  lastDepth = run.depth;
  fxWatch.reset();
  screens.hideAll();
  applySettings(false);
  setControls(true);
  if (autoplay) input.enabled = true;   // 협동 자동 플레이는 봇이 입력 칸을 채운다
  if (!teamHud) teamHud = createTeamHud(document.getElementById('hud'), engine);
  teamHud.setVisible(true);
  coopBagMark = me.bagSecured.length;
}

// 협동 결과 화면(설계 3.7). 시뮬레이션이 멈춘 동안 띄우고, 다음 깊이가 시작되면 닫는다.
function coopResultInfo() {
  const ls = coop.ls;
  const mates = [];
  for (let i = 0; i < run.players.length; i++) {
    if (i === coop.me) continue;
    const p = run.players[i];
    const c = ls.choice[i];
    mates.push({ nick: coop.nicks[i] || '동료', state: p.left ? '떠남' : c === CMD_CONTINUE ? '계속' : c === CMD_RETURN ? '귀환' : p.away ? '자리 비움' : '고르는 중' });
  }
  const left = Math.max(0, Math.ceil((RESULT_TURNS - ls.resultT) / 30));
  const me = run.players[coop.me];
  return { depth: run.depth, items: me.bagSecured.slice(coopBagMark), mates, left, chosen: coopChoice !== 0 || ls.choice[coop.me] !== 0 };
}

function coopResultScreen() {
  if (!coopResultOpen) {
    coopResultOpen = true;
    setControls(false);
    teamHud.setVisible(false);
    lockWasOn = false;
    if (document.exitPointerLock) document.exitPointerLock();
    if (mpAutoUi) coopChoice = CMD_CONTINUE;
    else lobby.showResult(coopResultInfo(), { onContinue: () => { coopChoice = CMD_CONTINUE; }, onReturn: () => { coopChoice = CMD_RETURN; } });
  } else if (!mpAutoUi) lobby.updateResult(coopResultInfo());
}

function coopResultClose() {
  coopResultOpen = false;
  coopChoice = 0;
  lobby.hide();
  setControls(true);
  if (autoplay) input.enabled = true;
  teamHud.setVisible(true);
  coopBagMark = run.players[coop.me].bagSecured.length;
}

function coopEnd(how) {
  if (diagOv !== null) diagOv.hide();
  writeMpResume(null);
  const r = coop.run;
  usePlayer(r, coop.me);
  const summary = settleRunEnd(save, r, how === 'dead' ? 'death' : how, app.rng);
  usePlayer(r, 0);
  app.persist();
  if (coop.state !== 'closed') coop.leave();
  if (teamHud) teamHud.setVisible(false);
  lobby.hide();
  coopResultOpen = false;
  endRun(summary);
}

function coopNewDepth() {
  const next = createStageScene(run.stageDef, run.layout);
  view.attach(next.scene);
  engine.setScene(next.scene);
  worldScene.dispose();
  worldScene = next;
  lastDepth = run.depth;
}

// 협동 프레임에서 예외가 나도 화면이 통째로 멈추지 않게 한다. 예외는 한 번만 기록하고(console.error) 다음 프레임은 계속 돈다.
// 시뮬레이션 문맥(usePlayer)은 자리 0으로 돌려 둔다.
let coopFault = false;   // 시험용(window.__fp.mpFault): 켜면 협동 프레임의 글자 쪽에서 매 프레임 예외를 낸다
let coopFrameErrors = 0;
let coopSimCamRef = null;
// 함께하기 중 예외는 화면 위쪽에 빨간 글로 계속 보인다(아이폰은 콘솔을 볼 수 없다)
let diagOv = null;
function ensureDiag() {
  if (diagOv === null) diagOv = createDiagOverlay(document.getElementById('hud'), debugDiag);
  return diagOv;
}
function showCoopError(e) {
  try { ensureDiag().error(describeError(e)); } catch (e2) { /* 표시가 실패해도 게임은 계속 */ }
}
function noteCoopError(e) {
  coopFrameErrors++;
  showCoopError(e);
  if (coopFrameErrors === 1) console.error('협동 프레임 예외(한 번만 기록)', e && e.stack ? e.stack : e);
}
function coopFrameSafe(dt) {
  try {
    coopFrame(dt);
  } catch (e) {
    noteCoopError(e);
    if (run !== null) usePlayer(run, 0);
    if (coop !== null && coop.run !== null && coopSimCamRef !== null) {   // 화면 카메라를 끼운 채로 끝났으면 시뮬레이션 카메라로 되돌린다
      const m = coop.run.players[coop.me];
      if (m.camera === coopCam) m.camera = coopSimCamRef;
    }
  }
}

function coopFrame(dt) {
  const coopT0 = performance.now();
  if (coop === null || coop.run === null) return;
  if (coop.replaying) { coop.frame(dt * 1000, coopFrameBuf); return; }   // 다시 돌리는 중: 시간 예산만큼 돌리고 그리지 않는다
  if (performance.now() < coopPausedUntil) return;   // 시험용 탭 숨김 흉내(window.__fp.mpHide)
  if (coopPausedUntil > 0) { coopPausedUntil = 0; coop.away(false); }
  if (coop.state !== 'run' || run === null || coop.run !== run) return;
  const meIdx = coop.me;
  const me = run.players[meIdx];
  const simCam = me.camera;
  coopSimCamRef = simCam;
  coopCam.halfFovH = engine.halfFovH;
  coopCam.halfFovV = engine.halfFovV;
  coopCam.autoLook = save.settings.autoLook !== false;
  coopCam.wantDist = simCam.wantDist;
  // 내 자리 문맥에서 화면 카메라를 끼워 봇과 시점 조작을 처리한다(시뮬레이션 상태는 바꾸지 않는다)
  usePlayer(run, meIdx);
  me.camera = coopCam;
  if (coopBot !== null && run.outcome === null && !me.choice.open && !me.down) {
    syncChests(run, meIdx);
    autopilotStep(run, input, SIM_DT, coopBot);
  }
  applyLook(coopCam, input);
  me.camera = simCam;
  usePlayer(run, 0);
  let cmd = 0;
  // 카드는 시뮬레이션이 멈추지 않는 채로 고른다(설계 3.4). 스테이지 결과나 사망 화면과는 겹치지 않는다(끝나면 다시 뜬다).
  if (me.choice.open && run.outcome === null) {
    if (coopBot !== null && !debugPickUi) cmd = 1;   // 봇은 바로 고른다. pick=ui면 봇도 카드 화면을 눌러 고른다(시험 도구가 누른다)
    else if (coopPickCmd > 0) { cmd = coopPickCmd; coopPickCmd = 0; }
    else if (coopPickedLevel === me.choice.level && performance.now() - coopPickedAt < COOP_PICK_WAIT_MS + (coop.ls !== null ? coop.ls.behind * TURN_MS * 2 : 0)) { /* 보낸 선택이 턴으로 돌아올 때까지 기다린다 */ }
    else if (!choiceUI.isOpen()) try {
      lockWasOn = false;
      if (document.exitPointerLock) document.exitPointerLock();
      inputCtl.cancelAim();
      usePlayer(run, meIdx);
      choiceUI.show(run.choice, me.cards, run.choice.level, me.pendingPicks - 1, (slot) => { coopPickCmd = slot + 1; coopPickedLevel = me.choice.level; coopPickedAt = performance.now(); choiceUI.hide(); clearPickInput(); });
      usePlayer(run, 0);
    } catch (e) {   // 카드 화면을 못 띄우면 매 프레임 예외로 시뮬레이션이 멈추지 않게 첫 카드를 고른다
      noteCoopError(e);
      usePlayer(run, 0);
      choiceUI.hide();
      cmd = 1;
    }
  } else { coopPickedLevel = -1; if (choiceUI.isOpen()) choiceUI.hide(); }
  if (run.outcome === 'stageResult') {
    coopResultScreen();
    if (coopChoice !== 0 && coop.ls.choice[meIdx] === 0) cmd = coopChoice;
  } else if (coopResultOpen) coopResultClose();
  frameFromInput(coopFrameBuf, input, coopCam.yaw, coopCam.pitch, cmd);
  input.jump = false; input.dash = false; input.skillA = false; input.skillB = false; input.skillC = false; input.interact = false;
  input.castModes.fill(0);
  const depth0 = run.depth;
  const w0 = performance.now();
  const k = coop.frame(dt * 1000, coopFrameBuf);
  const w1 = performance.now();
  const work = w1 - w0;
  if (coop.ls !== null && coop.ls.started) {   // 진단: 시작 전 대기는 세지 않는다
    const di = diagN++ & 4095;
    diagDt[di] = dt * 1000; diagWork[di] = work;
    diagK[k < 8 ? k : 8]++;
    if (k >= 4) { diagMultiMs += work; if (work > diagMultiMax) diagMultiMax = work; }
  }
  if (k > 0) simTotal += k * SIM_DT;
  if (run.depth !== depth0) coopNewDepth();
  const ls = coop.ls;
  usePlayer(run, meIdx);
  if (ls.settled) { ls.settled = false; app.persist(); }
  if (run.saveDirty) { syncPendingRun(save, run); run.saveDirty = false; app.persist(); }
  if (flushLoot(save, run)) lootDirty = true;
  if (lootDirty && performance.now() - lootSavedAt >= LOOT_SAVE_MS) persistLoot();
  // 그리기: 내 자리 문맥, 화면 카메라
  me.camera = coopCam;
  // 내 위치를 마지막 두 단계 사이로 보간해 그린다(설명은 coop_client의 interpAlpha). 그린 뒤 시뮬레이션 값으로 되돌린다.
  const al = coop.interpAlpha();
  const ex = me.x;
  const ey = me.y;
  const ez = me.z;
  if (al >= 0) { me.x = coop.prevX + (ex - coop.prevX) * al; me.y = coop.prevY + (ey - coop.prevY) * al; me.z = coop.prevZ + (ez - coop.prevZ) * al; }
  try {
    cameraPose(coopCam, run.layout, me.x, me.y, me.z, coopCam.pose, dt);
    engine.applyCameraPose(coopCam.pose);
    view.sync(run, dt);
    view.consumeFx(run);
    diagMove(me, dt);
  } catch (e) { noteCoopError(e); } finally { me.x = ex; me.y = ey; me.z = ez; }   // 그리기가 실패해도 시뮬레이션 위치는 꼭 되돌린다
  const w2 = performance.now();
  let w3 = w2;
  let w4 = w2;
  try {   // 화면 위 글자 쪽이 실패해도 효과 비우기와 다음 프레임은 계속 돈다
    if (coopFault) throw new Error('시험용 예외');
    hud.update(run, save);
    hud.consumeFx(run);
    w3 = performance.now();
    teamHud.update(run, coop.nicks);
    w4 = performance.now();
    audioConsumeFx(run);
  } catch (e) { noteCoopError(e); }
  clearFx(run);
  me.camera = simCam;
  usePlayer(run, 0);
  if (coop.ls !== null && coop.ls.started) { diagSec[0] += w0 - coopT0; diagSec[1] += work; diagSec[2] += w2 - w1; diagSec[3] += w3 - w2; diagSec[4] += w4 - w3; diagSec[5] += engine.lastRenderMs; }
  if (debugDiag) {
    const now = performance.now();
    const since = coopPickedLevel >= 0 ? Math.round(now - coopPickedAt) + 'ms' : '-';
    ensureDiag().setText(
      '턴 받음 ' + ls.maxRecv + ' 돌림 ' + ls.next + ' 버퍼 ' + buffered(ls) + ' 지연 ' + ls.delay + ' 멈춤 ' + ls.stalls + '\n'
      + '카드 내것 ' + (me.choice.open ? 1 : 0) + ' 화면 ' + (choiceUI.isOpen() ? 1 : 0) + ' cmd ' + coopPickCmd + ' 보낸레벨 ' + coopPickedLevel + ' 경과 ' + since + '\n'
      + 'fps ' + fps + ' 연결 ' + coop.state + '/' + (coop.net.open ? '열림' : '닫힘') + ' 예외 ' + coopFrameErrors, now);
  }
  if (ls.ended !== null) coopEnd(ls.ended);
}

// 화려함 자동 낮춤(미술 방향 5.2). 사용자가 직접 고르지 않았고 질의(fx=)나 자동 플레이로 정하지도 않았으면,
// 원정 중 10초 평균이 40fps 아래일 때 한 판에 한 번 한 단계 낮추고 저장한다. 설정 화면은 저장된 값을 보여 준다.
// 실제 시간(performance.now)으로 재고 시뮬레이션에는 넘기지 않는다.
function watchFx(now) {
  const dtSec = fxLastT < 0 ? 0 : (now - fxLastT) / 1000;
  fxLastT = now;
  const st = save.settings;
  // 솔로는 카드 화면이 아닐 때, 함께하기는 원정이 돌아가는 중(결과 화면과 다시 돌리기 제외)에 잰다
  const playing = (state === S.RUN && run !== null && !run.choice.open)
    || (state === S.COOP && run !== null && coop !== null && coop.state === 'run' && !coop.replaying && !coopResultOpen);
  const on = playing && !autoplay && paramFx === null
    && !st.fxChosen && st.fxLevel !== 'low' && !document.hidden;
  if (!on) { fxWatch.pause(); return; }
  if (!fxWatch.step(dtSec)) return;
  const next = lowerFxLevel(st.fxLevel);
  if (next === null) return;
  st.fxLevel = next;
  app.persist();
  hud.showHint('fxDown');
  fxWatch.reset();   // 아직 느리면 같은 판에서 한 단계 더 낮춘다
}

function onFrame(dt) {
  frames++;
  fpsCount++;
  if (dt > 0.05) longFrames++;
  const now = performance.now();
  if (now - fpsStart >= 1000) {
    fps = Math.round(fpsCount * 1000 / (now - fpsStart));
    fpsCount = 0;
    fpsStart = now;
  }
  watchFx(now);
  applySettings(false);
  syncViewport(); // 일부 브라우저는 회전 직후 값이 늦게 바뀐다
  if (run) lastDepth = run.depth;

  updateRotateGuard();
  if (state === S.RUN) runFrame(dt);
  else if (state === S.COOP) coopFrameSafe(dt);
  else if (state === S.RESULT && autoplay && !holdResult) {
    autoWait += dt;
    if (autoWait >= AUTO_RESULT_WAIT) continueRun();
  } else if (state === S.RUN_END && autoplay && !holdResult && !mpRoom) {
    autoWait += dt;
    if (autoWait >= AUTO_RESTART_WAIT) {
      autoSeedStep += 1;
      screens.hideAll();
      state = S.HUB;
      startRun(lastRunMode, lastRunTier, (paramSeed !== null ? paramSeed : seedBase) + autoSeedStep);
    }
  }
  if (sceneKind === 'hub' && hubScene) hubScene.update(dt);
  // 결과, 일시정지, 원정 종료는 화면이 멈춰 있으므로 한 번 그린 뒤 그리기를 건너뛴다
  engine.setIdle(state === S.PAUSE || state === S.RESULT || state === S.RUN_END);
}

// ---- 부팅 ----
function boot() {
  engine = createEngine(canvas);
  webgl = true;
  const hudRoot = document.getElementById('hud');
  const controlsRoot = document.getElementById('controls');
  const screensRoot = document.getElementById('screens');
  inputCtl = createInput(controlsRoot, input, canvas);
  hud = createHud(hudRoot, inputCtl, engine);
  choiceUI = createChoiceUI(hudRoot);
  screens = createScreens(screensRoot, app);
  hub = createHub(screensRoot, app);
  lobby = createLobby(screensRoot);
  inputCtl.setEnabled(false);
  hud.setVisible(false);

  const applyLayout = () => {
    inputCtl.setLayout(engine.orientation);
    hud.setLayout(engine.orientation);
  };
  engine.onResize(applyLayout);
  onViewportChange(applyLayout);
  applyLayout();
  applySettings(true);

  if (!autoplay) {
    // 사용자 입력 안에서 오디오를 만들고, 멈춘 문맥은 다시 깨운다.
    const wake = () => initAudio();
    window.addEventListener('pointerdown', wake, true);
    window.addEventListener('pointerup', tryLandscape, true);   // 전체 화면 요청은 손을 뗀 사용자 동작 안에서만 허용된다
    window.addEventListener('keydown', wake, true);
    document.addEventListener('visibilitychange', () => {
      if (coop !== null && coop.state === 'run') coop.away(document.hidden);
      if (document.hidden) { pauseRun(); persistLoot(); suspendAudio(); if (app.account) app.account.flush(); }
      else initAudio();
    });
    window.addEventListener('pagehide', () => { persistLoot(); if (app.account) app.account.flush(); });
    document.addEventListener('pointerlockchange', () => {
      const on = !!document.pointerLockElement;
      if (lockWasOn && !on && state === S.RUN) pauseRun();
      lockWasOn = on;
    });
  }

  engine.start(onFrame);

  if (app.account) {
    const acct = app.account;
    window.addEventListener('online', acct.onOnline);
    window.addEventListener('offline', acct.onOffline);
    acct.init().then(() => {
      const n = acct.takeNotice();
      if (n) screens.showNotice(n);
    });
  }

  if (mpResume) { connectCoop(mpResume.code, mpResume.token); return; }
  if (mpRoom) {
    if (mpAutoUi) connectCoop(mpRoom);
    else openCoopEntry(mpRoom === 'new' ? '' : mpRoom);
    return;
  }
  if (autoplay) {
    state = S.HUB;
    startRun(paramMode, paramTier, null);
    return;
  }
  if (startAtHub) { toHub(); return; }

  const toTitle = () => {
    state = S.TITLE;
    showHubScene();
    screens.showTitle(() => {
      initAudio();
      screens.hideTitle();
      toHub();
    });
  };
  const afterNotice = () => {
    if (recovered) screens.showRecovered(recovered, toTitle);
    else toTitle();
  };
  if (loaded.status === 'corrupt') screens.showNotice('저장 데이터를 읽지 못해 새로 시작합니다.', afterNotice);
  else afterNotice();
}

try {
  if (otherTabActive) showTabBlocker(tabClaim);
  else boot();
} catch (e) {
  errors.push(String(e && e.stack ? e.stack : e));
}
