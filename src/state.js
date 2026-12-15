// 공유 상태 생성 함수와 fx 기록. 순수 모듈.
import {
  ENEMY_CAP, ENEMY_SHOT_CAP, PLAYER_SHOT_CAP, STRIKE_CAP, ZONE_CAP, DEPLOY_CAP, DROP_CAP, FX_CAP,
  PHASE, XP_BASE, BEACON_RADIUS, CAMERA_DIST, PAD_MAX, INTERACTABLE_COUNT,
} from './constants.js';
import { createRng } from './rng.js';
import { createPool, releaseAll } from './pool.js';
import { DEFAULT_CHARACTER, LEVEL_CARDS } from './kits.js';
import { BOOST_IDS, WEAPONS, LEGENDARIES, SETS } from './data.js';
import { SKILL_DEFS } from './skilldefs.js';

const NAV_CELLS = 64 * 64;
const SCRATCH_SIZE = 48;

export function createInputState() {
  return {
    moveX: 0, moveY: 0,
    lookDX: 0, lookDY: 0,
    sensitivity: 1.0,
    jump: false, dash: false, skillA: false, skillB: false, skillC: false, interact: false,
    pause: false, bag: false,
    touch: false,
    enabled: true,
    // 끌어서 시전(무기 스킬 설계 5, 6장). 버튼 칸(0 A, 1 B, 2 C)마다 하나씩이다. 칸이 달라도 서로 덮어쓰지 않는다.
    // castModes: 0 자동 조준, 1 끌기(castUs, castVs), 2 화면 중심. 스킬 입력이 켜질 때 input.js가 그 칸에 채운다.
    // 칸 3은 이동기(대시 버튼)다. 끌어서 쓰는 이동기(노을의 스침)만 채운다.
    castModes: [0, 0, 0, 0], castUs: [0, 0, 0, 0], castVs: [0, 0, 0, 0],
    // 조준 표시용. aimSlot이 -1이면 조준 중이 아니다.
    aimSlot: -1, aimU: 0, aimV: 0, aimMode: 0,
  };
}

// 표의 키마다 같은 값을 채운 새 객체(전설 id별 참거짓, 세트 id별 부위 수)
function idTable(src, v) {
  const o = {};
  const ids = Object.keys(src);
  for (let i = 0; i < ids.length; i++) o[ids[i]] = v;
  return o;
}

export function createEmptyStats() {
  return {
    atk: 0, maxHp: 0, armor: 0, dr: 0,
    critChance: 0, critDamage: 0,
    atkSpdPct: 0, moveSpdPct: 0, cdrPct: 0, dashCdrPct: 0, skillDmgPct: 0,
    eliteDmgPct: 0, procDmgPct: 0, aoePct: 0, fluxPct: 0, findPct: 0,
    killHeal: 0, regenFlat: 0, regenPct: 0, leechPct: 0, condDmgPct: 0,
    dmgTakenPct: 0, dashInvulnBonus: 0,   // 레벨 업 카드(스킬 설계 1.3)
    weaponType: 'rifle',
    atkDef: WEAPONS.rifle,   // 기본 공격 표 한 줄(인양사의 attack[틀], 없으면 WEAPONS[틀]). computeStats가 채운다
    uniques: idTable(LEGENDARIES, false),
    setCounts: idTable(SETS, 0),
    // 전용 세트(SET_SKILL_DESIGN 3장). 키는 스킬 id다. 세트가 여럿 켜져도 스킬마다 따로 더한다
    setDmg: createSkillTable(() => 0),    // 2부위: 그 스킬(과 변형)의 피해 +%
    setCdr: createSkillTable(() => 0),    // 2부위: 그 스킬(과 변형)의 대기시간 -%
    setSwap: createSkillTable(() => ''),  // 4부위: 그 스킬 칸을 바꿀 변형 스킬 id. 없으면 ''
    setAtk: createSkillTable(() => 0),    // 2부위: 그 스킬이 켜진 동안 공격 속도 +%p(버티기 자세)
    level: 1, levelMult: 1, atkLevelMult: 1, hpLevelMult: 1,
  };
}

// 강화 아이템 쌓임 id별 정수 표(전부 0). 키는 BOOST_IDS 20개다(무기 스킬 설계 1장).
function createStackCounts() {
  const o = {};
  for (let i = 0; i < BOOST_IDS.length; i++) o[BOOST_IDS[i]] = 0;
  return o;
}

// 스킬 id별 표(키는 SKILL_DEFS 전체). 처음 값은 fn(id)가 정한다.
function createSkillTable(fn) {
  const o = {};
  const ids = Object.keys(SKILL_DEFS);
  for (let i = 0; i < ids.length; i++) o[ids[i]] = fn(ids[i]);
  return o;
}

// 카드 id별 장수 표(전부 0). 키는 LEVEL_CARDS에서 만든다.
function createCardCounts() {
  const o = {};
  const ids = Object.keys(LEVEL_CARDS);
  for (let i = 0; i < ids.length; i++) o[ids[i]] = 0;
  return o;
}

// 객체 리터럴의 속성이 128개 이상이면 V8이 느린 딕셔너리 모드로 만든다(솔로 실행 시간이 약 20% 늘었다).
// 리터럴은 127개 이하로 두고, 새 칸은 아래처럼 리터럴 뒤에 대입으로 더한다. test/players.test.js가 확인한다.
export function createPlayer() {
  const p = {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, onGround: true,
    hp: 0, stats: createEmptyStats(),
    level: 1, xp: 0, xpNext: XP_BASE,
    cards: createCardCounts(), pendingPicks: 0, pickCount: 0,   // 레벨 업 카드: 고른 장수, 남은 선택, 지금까지 고른 횟수
    target: null, retargetT: 0, fireT: 0,
    cd: createSkillTable(() => 0),
    cdMax: createSkillTable((id) => (id === 'shatter' ? 5 : id === 'orbital' ? 14 : id === 'dash' ? 4 : id === 'dive' ? 9 : SKILL_DEFS[id].cd)),
    // 충전식 스킬(설계 CHARACTER_DESIGN 5.2). chargeMax가 0이면 충전식이 아니다. 파쇄탄은 하나 들고 시작한다. 인양사별 값은 refreshPlayerStats가 채운다
    charges: createSkillTable((id) => (id === 'shatter' ? 1 : 0)),
    chargeMax: createSkillTable((id) => (id === 'shatter' ? 1 : 0)),
    // 원정 중 강화 아이템(무기 스킬 설계 1, 6장). stackN은 쌓임 id별 정수, wickLeft는 불사 심지가 이번 스테이지에 더 막을 수 있는 횟수.
    // sideT는 보조 무장 4종 타이머(SIDEARMS 칸 순서, 0이면 발사 가능), sideDmg는 보조 무장 누적 피해(측정용), glideT는 활공 남은 시간.
    stackN: createStackCounts(),
    wickLeft: 0, leechT: 0, leechGot: 0,   // 흡혈 송곳: 0.1초 창의 남은 시간과 그 창에서 이미 되찾은 체력
    sideT: new Float32Array(4), sideDmg: 0, glideT: 0,
    dashT: 0, dashDirX: 0, dashDirZ: 0, dashFromX: 0, dashFromZ: 0, invulnT: 0,
    // 공중 적을 향한 돌진(노을의 가르기, 스침): dashUpT초 동안 dashVY m/s로 솟는다(WEAPON_CLASS_DESIGN 3.4)
    dashVY: 0, dashUpT: 0,
    slowT: 0, slowPct: 0, burnT: 0, burnDps: 0, burnTickT: 0, lavaT: 0, lavaTickT: 0, regenAcc: 0,
    railStacks: 0, railShotCrit: false, hungerStacks: 0, hungerT: 0, stormHits: 0, ashBuffT: 0, thornsT: 0,
    fireShotCount: 0, hurtFlashT: 0,
    // 근접 기본 공격(설계 CHARACTER_DESIGN 2.2). comboN은 다음 베기의 타수(0, 1, 2), comboT는 마지막 베기 뒤 지난 시간(1.2초를 넘으면 1타부터),
    // lunged는 사거리 밖 대상에게 내디딘 뒤 다음 공격을 기다리는 중인지, blockN은 무적으로 막은 공격 수(칼춤이 시전 때 0으로 되돌린다)
    comboN: 0, comboT: 0, lunged: false, blockN: 0,
    coyoteT: 0, sliding: false, hoverUsed: false,   // hoverUsed: 이번 공중에서 체공을 이미 폈다(땅에 닿으면 풀린다)
    // 이단 점프(노을, WEAPON_CLASS_DESIGN 3.1). airJumps는 이번 공중에 남은 횟수, airBaseY는 마지막으로 디딘 높이, riding은 이단 점프로 상승 기류를 타는 중인지
    airJumps: 1, airBaseY: 0, riding: false,
    // 허공 발판(SET_SKILL_DESIGN 1.2). airJumpMax는 한 공중의 최대 공중 점프 횟수(refreshPlayerStats가 채운다), airJumped는 이번 공중에서 공중 점프를 썼는지
    airJumpMax: 0, airJumped: false,
    // 지금 쓰는 스킬 칸 3개(버튼 A, B, C). 전용 세트 4부위면 대상 칸이 변형 스킬 id다. refreshPlayerStats가 채운다(SET_SKILL_DESIGN 3장)
    skills: ['', '', ''],
    // 번개 칼춤이 이번 시전에서 적 칸마다 벤 횟수(적 칸 수 + 보스 1)
    kitHit: new Uint8Array(ENEMY_CAP + 1),
    // 몸이 그 자리에 묶인 남은 시간(번개 칼춤). 0보다 크면 이동, 중력, 점프, 이동기, 기본 공격, 스킬 입력을 받지 않는다
    holdT: 0,
    // 부양구 비행(수직 설계 2장). flightDur가 0보다 크면 비행 중이다. padIdx는 지금 서 있는 부양구(없으면 -1).
    flightT: 0, flightDur: 0, flightPad: -1, flightX0: 0, flightY0: 0, flightZ0: 0, padIdx: -1, fallTop: 0,
    // 내리꽂기(스킬 설계 2.3). diveDur가 0보다 크면 이동 중이다. diveH는 계수와 반경에 쓰는 낙차(m, 낙하 증폭기 포함), diveFall은 실제 낙차(m), diveEcho는 L10 되풀이 예약
    // 인양사 실행기(설계 CHARACTER_DESIGN 5.2). kitT는 지속 시전과 패시브 타이머 6칸, kitN은 세는 값 6칸(인양사 파일이 칸 뜻을 정한다).
    // kitDmgTaken은 받는 피해 배수(1이 기본), kitDmgPct는 주는 피해 보정(퍼센트 수), kitMarkCrit는 표식 붙은 적에게 기본 공격 치명타 확률 보너스(0.15는 15%), kitAtkSpdPct는 인양사 스킬이 더하는 공격 속도 퍼센트, kitQuarryPct는 묶였거나 느려진 적에게 주는 피해 퍼센트(여울)다. stepKit이 매 단계 채운다.
    kitT: new Float32Array(6), kitN: new Int16Array(6), kitDmgTaken: 1, kitDmgPct: 0, kitMarkCrit: 0, kitAtkSpdPct: 0, kitQuarryPct: 0,
    diveT: 0, diveDur: 0, diveX0: 0, diveY0: 0, diveZ0: 0, diveX1: 0, diveY1: 0, diveZ1: 0, diveHop: 0, diveH: 0, diveFall: 0, diveEcho: false, diveLayout: null, diveStageT: 0,
    // ---- 자리마다 따로 두는 칸(멀티플레이 설계 4.1). run에 같은 이름의 전달 접근자가 있어 run.flux는 run.player.flux다 ----
    seat: 0,                            // 방 안의 자리 번호(0~3). 솔로는 0
    input: null,                        // 이 자리의 입력(솔로는 main의 입력 객체 그대로)
    camera: createCameraState(),        // 시뮬레이션이 읽는 조준 값(yaw, pitch, wantDist). 솔로는 화면 카메라와 같은 객체
    charId: DEFAULT_CHARACTER,
    equipped: { weapon: null, head: null, body: null, legs: null, core: null, module: null },
    flux: 0,
    bagStage: [], bagSecured: [],
    // 레벨 업 카드(스킬 설계 1.5). pickPolicy가 null이면 사람이 고른다(카드 화면). 기본값은 봇과 도구가 멈추지 않는 'balanced'.
    // cardRng는 전투 난수(rng)와 분리한 카드 전용 난수다. choice.ids는 길이 3 고정, n은 보이는 카드 수.
    choice: { open: false, n: 0, ids: [null, null, null], level: 0, lowHpPick: false },
    pickPolicy: 'balanced', cardRng: null,
    prompt: { active: false, label: '', cost: 0, affordable: true, target: null },
    loot: { gold: 0, scrap: 0, dust: 0, shard: 0, glow: 0 },
    autoSalvage: 'off',
    startSidearm: '',                   // 출격 때 장착 무기가 준 쌓임 id. 원정 끝 환산에서 뺀다
    effects: { onFire: [], onHit: [], onCrit: [], onKill: [], onSkillUse: [], onDamaged: [], onDash: [] },
    effectsDirty: false,                // 주운 전설 등으로 효과 처리기를 다시 만들어야 하면 켠다(sim이 처리)
    saveDirty: false,                   // 장비를 주워 저장해야 한다는 표시(main이 pendingRun을 다시 쓰고 저장한다)
    nav: createFlowState(),             // 이 자리를 향하는 흐름장(적은 자기 표적의 흐름장을 따른다)
    trapT: 0, trapX: 0, trapZ: 0,       // 가파른 면에 갇힌 시간과 그때 기준 위치(stage.stepTrap)
  };
  // ---- 협동(멀티플레이 설계 3.5, 3.8). 솔로에서는 바뀌지 않는다 ----
  p.down = false; p.downN = 0; p.reviveT = 0; p.reviveNeed = 0; p.revives = 0;   // 쓰러짐, 쓰러진 횟수, 되살리기 게이지(초), 필요한 시간, 되살아난 횟수
  p.away = false; p.awayT = 0; p.left = false;   // 자리 비움, 자리 비움이 이어진 시간(초), 방을 떠남
  // 지금 쓰는 이동기와 공중 기술 id(SF_CYBER_DIRECTION 11.6). 모듈 전설 L12, L13이면 변형 스킬 id, 아니면 인양사 표의 dash, air. refreshPlayerStats가 채운다.
  // 대기시간과 충전은 원래 스킬 id(인양사 표의 dash, air) 칸에서 센다. 변형은 모양과 추가 타격만 바꾼다
  p.dashSkill = ''; p.airSkill = '';
  // 노을 변형 스킬의 상태(SF_CYBER_DIRECTION 11.4, 11.5). 0 되베기 칼빛까지 남은 시간, 1~4 되베기 선(시작 x, z, 끝 x, z), 5 이번 공중에서 허공 베기를 한 횟수,
  // 6~15 실금 절단선 2개(선마다 x0, z0, x1, z1, 남은 시간). seamHit는 선마다 이미 맞은 적(적 칸 수 + 보스 1)이다. 놓는 것 칸을 쓰지 않는다
  p.noeulT = new Float32Array(16); p.seamHit = new Uint8Array(2 * (ENEMY_CAP + 1));
  // 교차 포격 둘레 폭발: 적 칸마다 마지막으로 맞은 단계의 스테이지 시간과 그 단계의 횟수. 한 단계 안의 중복을 막는 임시 값이라 해시에 넣지 않는다
  p.crossT = new Float64Array(ENEMY_CAP + 1); p.crossN = new Uint8Array(ENEMY_CAP + 1);
  // 이동기와 공중 기술 변형(kit_move.js)의 값. 칸 뜻은 그 파일 머리 글에 있다. 0이 아니면 해시에 섞는다(statehash.js)
  p.moveT = new Float32Array(16); p.moveHit = new Uint8Array(ENEMY_CAP + 1);
  p.pickT = 0;                                    // 협동: 이 자리의 카드 화면이 열린 뒤 지난 단계 수
  p.cmd = 0;                                      // 이번 단계에 받은 명령(협동 카드 고르기 등). 0이면 없음
  return p;
}

export function createCameraState() {
  return {
    yaw: 0, pitch: 0.14, halfFovH: 0.8, halfFovV: 0.52, reach: 1,
    autoLook: true, autoTilt: 0, manualT: 0,
    dist: CAMERA_DIST, wantDist: CAMERA_DIST, dipT: 0,
    pose: { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0, tx: 0, ty: 0, tz: 0 },
  };
}

function createBeam() {
  return { active: false, warn: false, angle: 0, speed: 0, hitT: 0 };
}

export function createEnemy(index) {
  return {
    index, alive: false, serial: 0,
    type: 'crack',
    isBoss: false, isElite: false, variant: null,
    x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, radius: 0.5, height: 1.8, scale: 1,
    hp: 0, maxHp: 0, shield: 0, shieldMax: 0, shieldRegenT: 0,
    dmg: 0, speed: 0,
    ai: 0, aiT: 0, attackT: 0, burstLeft: 0,
    tele: 0, teleKind: 0,
    aimX: 0, aimY: 0, aimZ: 0,
    stunT: 0, slowT: 0, burnT: 0, burnDps: 0, burnTickT: 0, burnSeat: 0,   // burnSeat: 화상을 건 자리(화상 처치의 보상과 효과는 그 자리 문맥이다)
    tgt: 0,     // 표적 자리(멀티플레이 설계 4.4). 솔로는 늘 0
    markT: 0,   // 노을의 표식 남은 시간(초)
    hitFlashT: 0, despawnT: 0,
    sealRef: null, orbitDir: 1,
    pattern: 0, patternT: 0, patternStep: 0, phase2: false, summoned: false, fixedC: 1, enhanced: false,
    beams: [createBeam(), createBeam()],
    orbAngle: 0,
    stuckT: 0, stuckX: 0, stuckZ: 0, stuckN: 0, fallV: 0, losT: 0,
    flightT: 0, flightPad: -1, flightX0: 0, flightY0: 0, flightZ0: 0,
  };
}

function createEnemyShot() {
  return { active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, dmg: 0, radius: 0, variant: 0 };
}

function createPlayerShot() {
  return { active: false, seat: 0, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, travel: 0, maxTravel: 0, coef: 0, radius: 0, kind: 0, procCoef: 0, echo: false };
}

function createStrike() {
  return { active: false, owner: 0, seat: 0, kind: 0, x: 0, y: 0, z: 0, radius: 0, delay: 0, total: 0, coef: 0, dmg: 0, procCoef: 0, stun: 0, variant: 0, chainIndex: 0 };
}

function createZone() {
  return { active: false, owner: 0, seat: 0, kind: 0, ax: 0, az: 0, bx: 0, bz: 0, radius: 0, t: 0, dps: 0, tickT: 0 };
}

// 놓는 것 한 칸(포대, 덫, 등지, 반디, 회오리, 올무 줄). 종류는 constants.DEPLOY. 칸 뜻은 kit_core.js 머리 글을 본다.
function createDeploy() {
  return {
    active: false, seat: 0, kind: 0, x: 0, y: 0, z: 0, bx: 0, bz: 0, t: 0, tickT: 0, armT: 0, n: 0,
    coef: 0, radius: 0, range: 0, period: 0, procCoef: 0, stun: 0, slow: 0, speed: 0, follow: false, target: null, serial: 0,
    mode: 0, side: 0,   // mode는 변형 동작(DEPLOY_MODE), side는 뜬 포대의 왼쪽(-1), 오른쪽(1)
    cx: 0, cz: 0,       // 삼각 올무의 셋째 꼭짓점
  };
}

function createDrop() {
  return { active: false, seat: 0, item: null, x: 0, y: 0, z: 0, age: 0 };
}

function createInteractable() {
  return { active: false, kind: '', x: 0, y: 0, z: 0, cost: 0, category: null, used: false, usedMask: 0, claimed: false, sealAlive: 0, label: '', known: false };
}

function createFxRecord() {
  return { type: 0, x: 0, y: 0, z: 0, a: 0, b: 0, c: 0, ref: null, seat: 0 };   // seat: 만든 문맥 자리(협동 HUD가 내 것만 고른다)
}

function createBeacon() {
  return { x: 0, y: 0, z: 0, state: 0, t: 0, charge: 0, radius: BEACON_RADIUS, bossSpawned: false, bossDead: false, fadeT: 0 };
}

function fillNull(n) {
  const arr = new Array(n);
  for (let i = 0; i < n; i++) arr[i] = null;
  return arr;
}

function createEnemyArray(n) {
  const arr = new Array(n);
  for (let i = 0; i < n; i++) arr[i] = createEnemy(i);
  return arr;
}

// 흐름장 한 벌의 모양(nav.js의 createFlow와 같다). state는 nav 아래 층이라 직접 만든다.
export function createFlowState() {
  return {
    dist: new Uint16Array(NAV_CELLS), queue: new Uint16Array(NAV_CELLS), inq: new Uint8Array(NAV_CELLS),
    cell: -1, t: 0, edges: null,
  };
}

// 자리 i의 카드 난수 시드. 자리 0은 지금 식 그대로다(멀티플레이 설계 3.4, 6장 3번).
export function cardSeed(seed, i) {
  return i === 0 ? (seed ^ 0x5bd1e995) | 0 : (seed ^ 0x5bd1e995 ^ Math.imul(i, 0x9e3779b1)) | 0;
}

// 자리마다 따로 두는 칸. run에 같은 이름의 전달 접근자를 둔다(멀티플레이 설계 4.1).
export const SEAT_FIELDS = Object.freeze([
  'input', 'camera', 'charId', 'equipped', 'flux', 'bagStage', 'bagSecured', 'choice', 'pickPolicy', 'cardRng', 'prompt', 'loot',
  'autoSalvage', 'startSidearm', 'effects', 'effectsDirty', 'saveDirty', 'nav', 'trapT', 'trapX', 'trapZ',
]);

// playerCount는 자리 수(1~4, 기본 1). 자리 0의 입력은 input, 나머지 자리는 새 입력 객체다.
// charIds를 주면 자리마다 그 인양사, 없으면 모두 charId다.
export function createRunState({ tier, seed, input, mode, charId, playerCount, charIds }) {
  const n = playerCount > 1 ? playerCount : 1;
  const enemies = createEnemyArray(ENEMY_CAP);
  const players = [];
  for (let i = 0; i < n; i++) {
    const p = createPlayer();
    p.seat = i;
    p.input = i === 0 ? input : createInputState();
    p.charId = (charIds && charIds[i]) || charId || DEFAULT_CHARACTER;
    p.cardRng = createRng(cardSeed(seed, i));
    Object.seal(p);
    players.push(p);
  }
  const run = {
    tier, seed, rng: createRng(seed), mode: mode || null,
    players, playerCount: n,
    me: 0,                              // 내 자리(그리기용). 순수 모듈은 읽지 않는다
    tick: 0,                            // 협동 단계 번호(표적 다시 보기 시점, 카드 제한 시간). 솔로는 세지 않는다
    coopN: n,                           // 적 강화 인원수(멀티플레이 설계 3.1). coop.recount가 다시 센다
    spawnSeat: 0,                       // 다음 무리의 기준 자리(차례로 돈다)
    resultT: -1,                        // 협동: 완료 뒤 결과 화면까지 남은 시간(초). -1이면 세지 않는다
    debug: { god: false, fastClear: false },
    depth: 1,
    stageIndex: 0, arrange: 0,
    stageDef: null, layout: null,
    qBonus: 0, eliteCap: 0.35, spawnWeights: null, bossEnhanced: false,
    phase: PHASE.EXPLORE,
    outcome: null,
    pendingSettle: false,
    lastReport: null,
    runTime: 0, threatTime: 0, stageTime: 0, threat: 1, deadT: 0,
    fieldSeen: false,                     // 이번 스테이지에서 기믹 구역 알림을 띄웠는가
    lookoutOn: false,                   // 탑 꼭대기 전망대를 밟으면 이번 스테이지 동안 켜진다(상자가 멀리서도 표시된다)
    stageKills: 0, totalKills: 0,
    player: players[0],                 // 지금 처리 중인 플레이어(문맥). usePlayer가 바꾼다
    padCd: new Float32Array(PAD_MAX),   // 부양구마다 적이 다시 솟을 수 있게 되기까지 남은 시간(배치는 공유되므로 run에 둔다)
    enemies, aliveCount: 0,
    boss: createEnemy(ENEMY_CAP),
    enemyShots: createPool(ENEMY_SHOT_CAP, createEnemyShot),
    playerShots: createPool(PLAYER_SHOT_CAP * n, createPlayerShot),
    strikes: createPool(STRIKE_CAP * n, createStrike),
    zones: createPool(ZONE_CAP * n, createZone),
    deploys: createPool(DEPLOY_CAP * n, createDeploy), deploySerial: 0,
    tally: { bossKills: 0, lookouts: 0, seals: 0 },   // 해금 조건 세는 값(이번 원정에서 오른 만큼). 깊이 완료와 원정 종료 때 저장으로 옮긴다
    drops: createPool(DROP_CAP + 16 * (n - 1), createDrop),
    interactables: createPool(INTERACTABLE_COUNT, createInteractable),
    beacon: createBeacon(),
    spawn: { timer: 0 },
    shieldElites: fillNull(ENEMY_CAP), shieldEliteCount: 0,
    relicRng: createRng((seed ^ 0x2c1b3c6d) | 0),   // 탐사 신호기 굴림 전용 난수(전투 난수 순서를 바꾸지 않는다)
    ev: {
      target: null, x: 0, y: 0, z: 0, kind: 0, procCoef: 0, isCrit: false, damage: 0,
      chainDepth: 0, skill: '', fromX: 0, fromZ: 0, toX: 0, toZ: 0, extraShot: false,
    },
    fx: { list: createEnemyFxList(), count: 0 },
    scratch: {
      aim: fillNull(SCRATCH_SIZE), combat: fillNull(SCRATCH_SIZE),
      effect: fillNull(SCRATCH_SIZE), ray: fillNull(SCRATCH_SIZE),
      rayDist: new Float32Array(SCRATCH_SIZE),
    },
  };
  for (let i = 0; i < SEAT_FIELDS.length; i++) Object.defineProperty(run, SEAT_FIELDS[i], SEAT_ACCESSORS[i]);
  Object.seal(run);
  for (let i = 0; i < enemies.length; i++) Object.seal(enemies[i]);
  Object.seal(run.boss);
  return run;
}

// 전달 접근자 묶음. 모듈을 읽을 때 한 번 만든다. 이름마다 따로 쓴 함수라 엔진이 인라인하기 쉽다.
const SEAT_ACCESSORS = [
  { get() { return this.player.input; }, set(v) { this.player.input = v; } },
  { get() { return this.player.camera; }, set(v) { this.player.camera = v; } },
  { get() { return this.player.charId; }, set(v) { this.player.charId = v; } },
  { get() { return this.player.equipped; }, set(v) { this.player.equipped = v; } },
  { get() { return this.player.flux; }, set(v) { this.player.flux = v; } },
  { get() { return this.player.bagStage; }, set(v) { this.player.bagStage = v; } },
  { get() { return this.player.bagSecured; }, set(v) { this.player.bagSecured = v; } },
  { get() { return this.player.choice; }, set(v) { this.player.choice = v; } },
  { get() { return this.player.pickPolicy; }, set(v) { this.player.pickPolicy = v; } },
  { get() { return this.player.cardRng; }, set(v) { this.player.cardRng = v; } },
  { get() { return this.player.prompt; }, set(v) { this.player.prompt = v; } },
  { get() { return this.player.loot; }, set(v) { this.player.loot = v; } },
  { get() { return this.player.autoSalvage; }, set(v) { this.player.autoSalvage = v; } },
  { get() { return this.player.startSidearm; }, set(v) { this.player.startSidearm = v; } },
  { get() { return this.player.effects; }, set(v) { this.player.effects = v; } },
  { get() { return this.player.effectsDirty; }, set(v) { this.player.effectsDirty = v; } },
  { get() { return this.player.saveDirty; }, set(v) { this.player.saveDirty = v; } },
  { get() { return this.player.nav; }, set(v) { this.player.nav = v; } },
  { get() { return this.player.trapT; }, set(v) { this.player.trapT = v; } },
  { get() { return this.player.trapX; }, set(v) { this.player.trapX = v; } },
  { get() { return this.player.trapZ; }, set(v) { this.player.trapZ = v; } },
].map((d) => Object.freeze({ get: d.get, set: d.set, enumerable: true, configurable: false }));

// 문맥 플레이어를 자리 i로 바꾼다(멀티플레이 설계 4.1). run.flux 등 자리 칸은 이 플레이어의 것을 읽고 쓴다.
// @hot
export function usePlayer(run, i) {
  run.player = run.players[i];
}
// @endhot

function createEnemyFxList() {
  const list = new Array(FX_CAP);
  for (let i = 0; i < FX_CAP; i++) list[i] = createFxRecord();
  return list;
}

// @hot
export function pushFx(run, type, x, y, z, a, b, c, ref) {
  const fx = run.fx;
  if (fx.count >= FX_CAP) return;
  const r = fx.list[fx.count];
  r.type = type; r.x = x; r.y = y; r.z = z; r.a = a; r.b = b; r.c = c; r.ref = ref;
  r.seat = run.player.seat;
  fx.count++;
}
// @endhot

export function clearFx(run) {
  const list = run.fx.list;
  for (let i = 0; i < run.fx.count; i++) list[i].ref = null;
  run.fx.count = 0;
}

export function resetStagePools(run) {
  const enemies = run.enemies;
  for (let i = 0; i < enemies.length; i++) enemies[i].alive = false;
  run.boss.alive = false;
  releaseAll(run.enemyShots);
  releaseAll(run.playerShots);
  releaseAll(run.strikes);
  releaseAll(run.zones);
  releaseAll(run.deploys);
  for (let i = 0; i < run.players.length; i++) {
    const p = run.players[i];
    const brood = p.charId === 'daon' ? p.kitT[0] : 0;   // 다온 패시브가 센 처치 수는 스테이지가 바뀌어도 남긴다
    p.kitT.fill(0);
    p.kitT[0] = brood;
    p.holdT = 0;
    p.noeulT.fill(0);
    p.moveT.fill(0);
  }
  run.boss.markT = 0;
  releaseAll(run.drops);
  releaseAll(run.interactables);
  for (let i = 0; i < run.drops.length; i++) { run.drops[i].item = null; run.drops[i].seat = 0; }
  run.aliveCount = 0;
  run.shieldEliteCount = 0;
}
