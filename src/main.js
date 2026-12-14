// 진입점. 화면 상태(시작, 거점, 원정, 일시정지, 결과, 원정 종료)를 잇고 프레임 루프를 돌린다. 설계 4.30.
// URL 질의: autoplay=1, mode=normal|infinite, tier, seed, god=1, fast=1, hold=1(자동 플레이가 결과 화면에서 멈춤), screen=hub(시작 화면 건너뛰기),
// xp=숫자(원정 시작 때 경험치를 준다. 카드 화면 확인용), pick=ui(자동 플레이에서도 카드 화면을 열고 0.8초 뒤 자동으로 첫 카드를 고른다. 연결 확인용), pick=hold(열어 두기만 한다).
import { SIM_DT, MAX_STEPS_PER_FRAME, BEACON, PHASE } from './constants.js';
import { createRng } from './rng.js';
import { createInputState, clearFx } from './state.js';
import { createStorage, loadSave, writeSave, createDefaultSave } from './save.js';
import { createAccount } from './account.js';
import { MODES } from './modes.js';
import { canSortie, equipFromBag } from './inventory.js';
import { settleDepthComplete, secureStage, settleRunEnd, recoverPendingRun, flushLoot, applyPick, grantXp, syncPendingRun } from './runlogic.js';
import { CHARACTERS } from './kits.js';
import { cameraPose } from './camera.js';
import { newRun, nextDepth, stepSim, refreshRun } from './sim.js';
import { autopilotStep } from './autopilot.js';
import { createEngine } from './engine.js';
import { createStageScene, createHubScene } from './world.js';
import { createRunView } from './view.js';
import { createInput } from './input.js';
import { createHud } from './hud.js';
import { createChoiceUI } from './choice_ui.js';
import { createHub } from './hub.js';
import { createScreens } from './screens.js';
import { initInstall, registerSw } from './install.js';
import { initAudio, suspendAudio, setVolume, consumeFx as audioConsumeFx } from './audio.js';

const S = Object.freeze({ TITLE: 0, HUB: 1, RUN: 2, PAUSE: 3, RESULT: 4, RUN_END: 5 });
const STATE_NAMES = ['title', 'hub', 'run', 'pause', 'result', 'run_end'];
const LOOT_SAVE_MS = 1000; // 잔해 골드와 분해 재료를 저장 파일에 쓰는 최소 간격
const AUTO_RESULT_WAIT = 0.3;
const AUTO_RESTART_WAIT = 1;
const HUB_POSE = { x: 0, y: 11, z: 38, tx: 0, ty: 0, tz: 0 };

const params = new URLSearchParams(location.search);
const autoplay = params.get('autoplay') === '1';
const holdResult = params.get('hold') === '1';
const startAtHub = params.get('screen') === 'hub';
const paramMode = params.get('mode') === 'infinite' ? 'infinite' : 'normal';
const paramTier = Math.max(1, Math.min(6, Math.floor(Number(params.get('tier')) || 1)));
const paramSeed = params.has('seed') && Number.isFinite(Number(params.get('seed'))) ? Math.floor(Number(params.get('seed'))) : null;
const debugGod = params.get('god') === '1';
const debugFast = params.get('fast') === '1';
const debugPickUi = params.get('pick') === 'ui' || params.get('pick') === 'hold';
const debugPickHold = params.get('pick') === 'hold';   // 카드를 자동으로 고르지 않고 열어 둔다(화면 확인용)
const debugXp = Math.max(0, Math.floor(Number(params.get('xp')) || 0));
initInstall();
if (!autoplay) registerSw(params.get('sw') === '1');
const AUTO_PICK_WAIT = 0.8;   // pick=ui일 때 카드를 고르기까지 기다리는 시간(초)

// ---- 보이는 영역 ----
// #app을 visualViewport 크기에 고정한다. 레이아웃 뷰포트가 보이는 영역보다 넓어도 버튼이 화면 밖으로 나가지 않는다.
// --fp-k는 짧은 변 400 px을 기준으로 한 단추 크기 배율(0.85~1)이다.
let vpW = 0;
let vpH = 0;
let vpX = 0;
let vpY = 0;
function readViewport() {
  const vv = window.visualViewport;
  // 설치한 앱(전체 화면)에서는 visualViewport가 실제보다 크게 남는 때가 있다. innerWidth, innerHeight보다 크면 작은 쪽을 따른다.
  let w = vv ? vv.width : window.innerWidth;
  let h = vv ? vv.height : window.innerHeight;
  if (window.innerWidth > 0 && window.innerWidth < w) w = window.innerWidth;
  if (window.innerHeight > 0 && window.innerHeight < h) h = window.innerHeight;
  w = Math.max(1, w);
  h = Math.max(1, h);
  const x = vv ? vv.offsetLeft : 0;
  const y = vv ? vv.offsetTop : 0;
  if (w === vpW && h === vpH && x === vpX && y === vpY) return false;
  vpW = w; vpH = h; vpX = x; vpY = y;
  const st = document.documentElement.style;
  st.setProperty('--fp-vw', w + 'px');
  st.setProperty('--fp-vh', h + 'px');
  st.setProperty('--fp-vx', x + 'px');
  st.setProperty('--fp-vy', y + 'px');
  st.setProperty('--fp-k', String(Math.round(Math.max(0.85, Math.min(1, Math.min(w, h) / 400)) * 100) / 100));
  return true;
}
let onViewportChange = null;
function syncViewport() {
  if (readViewport() && onViewportChange) onViewportChange();
}
readViewport();
window.addEventListener('resize', syncViewport);
window.addEventListener('orientationchange', () => { syncViewport(); setTimeout(syncViewport, 300); });
// 전체 화면 전환, 주소창과 시스템 막대 변화는 resize가 늦거나 빠지기도 한다. 몇 번 더 읽고, 이후에도 1초마다 확인한다.
function syncViewportLater() { syncViewport(); setTimeout(syncViewport, 150); setTimeout(syncViewport, 600); setTimeout(syncViewport, 1500); }
document.addEventListener('fullscreenchange', syncViewportLater);
window.addEventListener('pageshow', syncViewportLater);
window.addEventListener('focus', syncViewportLater);
setInterval(syncViewport, 1000);
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', syncViewport);
  window.visualViewport.addEventListener('scroll', syncViewport);
}

// ---- 진단 ----
const errors = [];
window.addEventListener('error', (e) => { errors.push(String(e.message)); });
window.addEventListener('unhandledrejection', (e) => { errors.push(String(e.reason)); });

let state = S.TITLE;
let frames = 0;
let simTotal = 0;
let fpsCount = 0;
let fpsStart = performance.now();
let fps = 0;
let lastDepth = 0;
let engine = null;
let run = null;
let webgl = false;

window.__fp = {
  app: null,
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

const tabClaim = autoplay ? null : await claimTab();
const otherTabActive = tabClaim !== null && !tabClaim.primary;
if (tabClaim && tabClaim.primary) window.addEventListener('pagehide', () => tabClaim.bye());

const storage = autoplay ? createMemoryStorage() : createStorage();
const loaded = (autoplay || otherTabActive) ? { save: createDefaultSave(), status: 'new' } : loadSave(storage);
const save = loaded.save;
if (autoplay) {
  save.unlockedTier = Math.max(save.unlockedTier, paramTier);
  save.clearedTier = Math.max(save.clearedTier, paramTier);
}
const seedBase = paramSeed !== null ? paramSeed : (Math.random() * 2147483647) | 0;
// 마지막 깊이를 끝낸 원정(pendingRun.final)은 완주로 정산한다(보상 장비 추첨에 쓰는 rng를 따로 둔다)
const recovered = (autoplay || otherTabActive) ? null : recoverPendingRun(save, createRng(seedBase + 2000), save.pendingRun ? MODES[save.pendingRun.mode] : null);
if (recovered) writeSave(storage, save);
const app = {
  save, storage,
  rng: createRng(seedBase + 1000),
  persist() { writeSave(storage, save); if (app.account) app.account.onSaved(); },
  startRun(modeId, tier) { startRun(modeId, tier, null); },
  openSettings() { screens.showSettings(app, () => applySettings(true)); },
};
// 계정(구글 로그인, 저장 동기화). 자동 플레이와 다른 탭이 열려 있을 때는 쓰지 않는다. 서버가 없으면 조용히 게스트다.
if (!autoplay && !otherTabActive) {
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

function applySettings(force) {
  const st = save.settings;
  input.sensitivity = st.lookSensitivity;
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
  for (let i = 0; i < saved.length; i += 2) saved[i].visible = saved[i + 1];
}

function showHubScene() {
  if (autoplay) {
    if (!blankScene) blankScene = new THREE.Scene();
    engine.setScene(blankScene);
    sceneKind = 'none';
    return;
  }
  if (!hubScene) hubScene = createHubScene();
  engine.setScene(hubScene.scene);
  engine.applyCameraPose(HUB_POSE);
  sceneKind = 'hub';
}

function toHub() {
  if (!autoplay) releaseLandscape();
  state = S.HUB;
  hud.setVisible(false);
  inputCtl.setEnabled(false);
  screens.hideAll();
  showHubScene();
  hub.show();
}

// ---- 가로 우선 ----
// 출격 때 전체 화면과 가로 고정을 시도한다. 지원하지 않거나 거부되면(iframe 등) 조용히 넘어간다.
function tryLandscape() {
  try {
    const root = document.documentElement;
    const fs = root.requestFullscreen ? root.requestFullscreen() : null;
    const lock = () => {
      if (screen.orientation && screen.orientation.lock) return screen.orientation.lock('landscape');
      return null;
    };
    Promise.resolve(fs).then(lock).catch(() => {});
  } catch (e) { /* 무시 */ }
}

function releaseLandscape() {
  try {
    if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
    if (document.fullscreenElement && document.exitFullscreen) {
      const r = document.exitFullscreen();
      if (r && r.catch) r.catch(() => {});
    }
  } catch (e) { /* 무시 */ }
}

// 데스크톱(마우스 포인터이고 화면이 넓음)과 자동 플레이, 설정에서 켠 경우에는 세로 안내를 띄우지 않는다.
const finePointer = window.matchMedia ? window.matchMedia('(pointer:fine)') : null;
function needsRotate() {
  if (autoplay || save.settings.portraitPlay) return false;
  if (vpH <= vpW) return false;
  if (finePointer && finePointer.matches && vpW >= 700) return false;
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
// 고른 순간 눌려 있던 단추 입력과 쌓인 시점 이동을 지운다(멈춘 동안 쌓인 값이 다음 단계에 한꺼번에 먹지 않게).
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
  if (!autoplay) tryLandscape(); // 사용자 누름 안에서 불려야 전체 화면이 허용된다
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
  run = newRun(save, modeId, tier, seed, input);
  app.persist();   // beginRun이 쓴 빈 pendingRun을 저장한다(창을 닫아도 이후 주운 장비가 남는다)
  run.debug.god = debugGod;
  run.debug.fastClear = debugFast;
  if (!autoplay || debugPickUi) run.pickPolicy = null;   // 사람이 직접 고른다. 자동 플레이는 기본 정책('balanced')으로 멈추지 않는다.
  inputCtl.setKit(CHARACTERS[run.charId].skills);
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
  state = S.RUN;
  applySettings(false);
  setControls(true);
  if (!save.tutorial.controls) {
    save.tutorial.controls = true;
    app.persist();
    hud.showHint('controls');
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
      const r = equipFromBag(save, run.bagSecured, bagIndex);
      if (!r.ok) return r; // 보관함이 가득 차면 장착하지 않는다. 화면이 이유를 띄운다.
      refreshRun(run, save); // sim.refreshRun이 장착 복사, 능력치, buildEffects까지 한다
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

// ---- 프레임 ----
function runFrame(dt) {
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
  acc += boost ? dt * 4 : dt;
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
  cameraPose(run.camera, run.layout, p.x, p.y, p.z, run.camera.pose, dt);
  engine.applyCameraPose(run.camera.pose);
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

function onFrame(dt) {
  frames++;
  fpsCount++;
  const now = performance.now();
  if (now - fpsStart >= 1000) {
    fps = Math.round(fpsCount * 1000 / (now - fpsStart));
    fpsCount = 0;
    fpsStart = now;
  }
  applySettings(false);
  syncViewport(); // 일부 브라우저는 회전 직후 값이 늦게 바뀐다
  if (run) lastDepth = run.depth;

  updateRotateGuard();
  if (state === S.RUN) runFrame(dt);
  else if (state === S.RESULT && autoplay && !holdResult) {
    autoWait += dt;
    if (autoWait >= AUTO_RESULT_WAIT) continueRun();
  } else if (state === S.RUN_END && autoplay && !holdResult) {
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
  inputCtl.setEnabled(false);
  hud.setVisible(false);

  const applyLayout = () => {
    inputCtl.setLayout(engine.orientation);
    hud.setLayout(engine.orientation);
  };
  engine.onResize(applyLayout);
  onViewportChange = applyLayout;
  applyLayout();
  applySettings(true);

  if (!autoplay) {
    // 사용자 입력 안에서 오디오를 만들고, 멈춘 문맥은 다시 깨운다.
    const wake = () => initAudio();
    window.addEventListener('pointerdown', wake, true);
    window.addEventListener('keydown', wake, true);
    document.addEventListener('visibilitychange', () => {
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
