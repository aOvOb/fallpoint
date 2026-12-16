// 자동 플레이 봇. 사람 대신 조이스틱과 버튼 입력을 만든다. 순수 모듈. 설계 4.20.
// 적과 8~12 m를 두고 옆걸음하며 사냥하고, 상자를 열고, 비컨을 작동시키고, 충전 구역에 머물고, 결과로 들어간다.
// 난수를 쓰지 않는다(시간 기반 옆걸음). 상태는 모듈 안 작은 객체 하나이고 run이 바뀌면 스스로 초기화한다.
import {
  ENEMY_CAP, INTERACT_RADIUS, PICKUP_RADIUS, PHASE, BEACON, BEACON_RADIUS, PLAY_HALF, PLAYER_RADIUS, OWNER, PAD_ENEMY_RADIUS,
  BASE_MOVE_SPEED, SCANNER_RANGE, DEPLOY, DEPLOY_MODE,
} from './constants.js';
import { SKILLS, BOOSTS } from './data.js';
import { CHARACTERS } from './kits.js';
import { SKILL_DEFS } from './skilldefs.js';
import { skillReady, glideDuration } from './player.js';
import { segPointDist2, matan2, mcos, msin } from './mathx.js';
import { steepAt, slopeAt, heightAt, fieldAt, FIELD } from './terrain.js';
import { createFlow, resetFlow, updateFlow, flowDir, flowDist, straightWalkable, nearestWalkable } from './nav.js';

const STILL_SECONDS = 3;          // 이만큼 한 자리에 있으면 "자리를 잡은 것"으로 본다(버티기 자세 같은 스킬 조건)
const DEPLOY_OF = { turret: DEPLOY.TURRET, nest: DEPLOY.NEST, snare: DEPLOY.TRAP, escort: DEPLOY.TURRET };   // 놓는 것 스킬 id -> 종류
const SLOT_KEY = ['skillA', 'skillB', 'skillC'];   // 스킬 칸 번호 -> 입력 이름
// 근접형(brawl) 움직임(설계 4.3): 대상에게 keep까지 다가가 싸운다. 체력이 KITE_IN 아래면 거리 두기로 바꾸고 KITE_OUT을 넘으면 돌아온다.
const BRAWL_KITE_IN = 0.35;
const BRAWL_KITE_OUT = 0.6;
const BRAWL_RANGED_MAX = 26;      // 이 안의 침꾼과 뜬눈은 가까운 졸개보다 먼저 쫓는다
const BRAWL_HUNT = 20;            // 이 안에 침꾼이나 뜬눈이 있으면 상자와 드롭보다 먼저 쫓아 벤다
const BRAWL_BOSS_RANGED = 9;      // 보스전에서 이 안의 침꾼은 보스보다 먼저 벤다(체력이 BRAWL_KITE_OUT 아래면 BRAWL_BOSS_RANGED_LOW까지)
const BRAWL_BOSS_RANGED_LOW = 16;
const BRAWL_SHOT_LOOK = 0.7;      // 탄 피하기: 이 시간 안에 닿는 탄만 본다(초)
const BRAWL_SHOT_MARGIN = 0.9;    // 탄 피하기: 탄 길에서 이만큼 더 벗어난다(m)
const BRAWL_EYE_MARGIN = 1.6;     // 탄 피하기: 뜬눈 조준선에서 이만큼 벗어난다(m)
const BRAWL_SLACK = 0.6;          // keep보다 이만큼 멀어지면 다시 다가간다
const KITE_NEAR = 8;              // 이보다 가까우면 물러난다
const KITE_FAR = 12;              // 이보다 멀면 다가간다
const STRAFE_PERIOD = 2.5;        // 옆걸음 방향을 바꾸는 주기(초)
const BEACON_WAIT = 240;          // 이 시간이 지나면 상자가 남아도 비컨으로 간다(초). 그 전에는 상자를 다 열면 간다. debug.fastClear면 바로 간다
const LOW_HP = 0.4;               // 이 비율 아래면 점멸
const DASH_ENEMY_DIST = 10;       // 점멸은 적이 이 안에 있을 때만
const HUNT_RANGE = 45;            // 시점을 맞출 적의 최대 거리
const DROP_DETOUR = 14;           // 이 안의 드롭은 주우러 간다
const DROP_WALK_MAX = 36;         // 드롭까지 걷는 길이 이보다 길거나 없으면(절벽 위, 탑 꼭대기) 줍기를 포기한다(m)
const DROP_KEEP = 4;              // 고른 드롭은 DROP_DETOUR보다 이만큼 더 멀어져도 계속 쫓는다(경계에서 상자와 번갈아 고르다 제자리에 서는 것을 막는다)
const SKIP_MAX = 8;               // 포기한 드롭을 기억하는 수
const REVIVE_SEEK = 25;           // 협동: 이 거리 안의 쓰러진 동료를 되살리러 간다(m)
const REVIVE_SAFE_R = 8;          // 그 동료 주변 이 반경의 적 수를 본다
const REVIVE_SAFE_N = 3;          // 이 수 이하일 때만 간다
const ARRIVE = 1.5;               // 목표 지점에 닿았다고 보는 거리
const STAY_FRAC = 0.7;            // 충전 중 비컨 반경의 이 비율 안쪽에서만 움직인다
const LOOK_PX_RAD = 0.005;        // camera.js의 픽셀당 라디안과 같은 값(시점 맞춤 속도에만 영향)
const LOOK_GAIN = 0.35;           // 한 단계에 목표 방향 오차의 이만큼을 돌린다
const STUCK_CHECK = 1.0;          // 막힘을 보는 주기(초)
const STUCK_DIST = 1.2;           // 이 주기 동안 이만큼도 못 움직이면 막힌 것
const DETOUR_TIME = 1.4;          // 막혔을 때 옆으로 도는 시간(초)
const STUCK_MAX = 4;              // 연속 막힘 횟수 상한(돌아가는 시간이 이 배수까지 늘어난다)
// 내리꽂기(스킬 설계 2.7). 거리 두기와 반대 방향 행동이라 조건을 좁게 잡는다.
const DIVE_HP = 0.6;              // 체력이 이 비율 이상일 때만
const DIVE_REACH = 16;            // 대상이 수평 이 거리 안일 때만(SKILLS.dive.reach와 같다)
const DIVE_CLUSTER_R = 4;         // 대상 주변 이 안의 적 수를 센다(대상 포함)
const DIVE_CLUSTER_N = 3;         // 정예와 보스가 아니면 이만큼 모여 있을 때만
// 활공(설계 4.4)
const GLIDE_FALL = 7;             // 공중에서 낙차(이번 공중 최고점 - 발밑 지면)가 이 이상이면 활공을 편다(m)
const GLIDE_SWARM_N = 3;          // 체력이 낮고 점멸이 대기 중일 때 3 m 안 근접 적이 이만큼이면 점프해 활공으로 빠진다
const HOP_WINDOW = 1.5;            // 막혀서 뛴 뒤 이단 점프를 노리는 시간(초). 노을만 쓴다
const AIR_RANGE = 12;             // 나래: 공중에서 깃 항로를 쓸 때 적을 세는 거리(깃 폭격은 스킬 표의 airRange)
const COLUMN_HOLD = 20;           // 나래: 내 회오리 기둥 안에서 이 거리 안에 적이 있으면 기둥에 머물며 싸운다
const COLUMN_LEAVE = 3;           // 나래: 기둥이 이 시간(초) 안에 사라지면 머물지 않고 체공으로 나간다(탐색이 오래 멈추지 않게)
const GUST_AIR_H = 8;             // 나래: 체공이 거의 끝났을 때 지면 위 이 높이 아래면 공중 솟구침으로 높이를 되찾는다
const HOVER_RANGE = 12;           // 나래: 이 거리 안에 적이 있으면 뛰어올라 체공한다
const GLIDE_CHARGE_FRAC = 0.8;    // 비컨 충전 중에는 예상 착지점이 충전 반경의 이 비율 안일 때만 편다
// 본 상자만 알기(설계 3.5)
const SEE_R = 25;                 // 이 수평 거리 안에 들어온 상자는 안다(한 번 알면 유지)
const SEE_R2 = SEE_R * SEE_R;
const SCAN_R2 = SCANNER_RANGE * SCANNER_RANGE;
// 탐색은 지도를 3 x 3 구역으로 나누고, 다 돌고도 모르는 상자가 남으면 5 x 5, 9 x 9로 촘촘히 다시 돈다(구역 중심 반경은 12, 6, 4 m).
const ZONE_PASS_N = [3, 5, 9];
const ZONE_PASS_ARRIVE = [12, 6, 4];   // 구역 중심 이 안에 들면 간 것으로 본다(m)
const ZONE_TIMEOUT = 40;          // 한 구역을 이 시간 안에 못 가면 간 것으로 친다(걷는 길이 없는 구역 포함)
const TWO_PI = Math.PI * 2;
// 거리 두기: 졸개에게서 멀어지는 방향을 이동에 섞는다
const KITE_MELEE_R = 9;           // 근접형 적(깨진이, 돌등, 씨앗폭)을 의식하는 거리
const KITE_OTHER_R = 3;           // 그 밖의 적을 의식하는 거리
const KITE_MIN_W = 0.15;          // 위협 합이 이보다 작으면 원래 이동 그대로
const KITE_GOAL_MIX = 0.5;        // 원래 가려던 방향을 섞는 비율
const KITE_LOOK_R = 7;            // 이 안에 근접형 적이 있으면 그 적을 본다
const KITE_CLOSE_R = 5;           // 이 안의 근접형 적은 원거리 적보다 먼저 본다
const KITE_DASH_COUNT = 3;        // 3 m 안에 이만큼 붙으면 점멸
const KITE_STAY = 0.8;            // 충전 중 비컨 반경의 이 비율 안에 머문다
const KITE_EDGE = PLAY_HALF - 6;  // 지도 가장자리에서 안쪽으로 미는 경계
// 예고 공격 피하기
const BEAM_WIDTH = 0.6;           // bosses.js 광선 판정과 같은 값(각도 차 <= 폭 / 거리)
const BEAM_JUMP_NEAR = 0.3;       // 광선 앞 가장자리가 이 시간 안에 닿으면 점프
const BEAM_JUMP_LEN = 35;         // 이보다 먼 곳은 광선이 닿지 않는다
const STRIKE_MARGIN = 1.2;        // 지연 타격 원에서 이만큼 더 벗어난다
const CHARGE_SPEED2 = 100;        // 이 제곱 속도를 넘는 돌등은 돌진 중
// 지형: 벽 앞에서 등고선 방향으로 꺾기
const WALL_LOOK_NEAR = 0.9;        // 이동 방향 앞 이 거리에 가파른 면이 있으면 벽으로 본다
const WALL_LOOK_FAR = 1.8;
const DETOUR_RATIO = 1.4;         // 걷는 거리가 직선의 이 배수(+DETOUR_PAD m)를 넘으면 직진 대신 흐름장을 따른다
const DETOUR_PAD = 4;
const STRAIGHT_NEAR = 12;         // 직선 검사(straightWalkable)가 보는 거리. 이보다 먼 목표는 직진을 믿지 않고 흐름장을 따른다
const TURN_PROBE = 0.9;           // 흐름장 방향 앞 이 거리에 오르막 벽이 있으면 방향을 비튼다
const TURN_COS = [0.825, 0.825, 0.362, 0.362];   // 비트는 각도 0.6 rad, 1.2 rad의 코사인과 사인(부호는 아래 순서)
const TURN_SIN = [0.565, -0.565, 0.932, -0.932];
const WALL_MIN_SLIDE = 0.2;       // 벽을 빼고 남은 이동이 이 크기보다 작으면 등고선 방향으로 간다(제곱 아님)

// 단계 사이에 이어지는 값. run이 바뀌었거나 깊이가 새로 시작되면 초기화한다.
function newBotS() {
  return { zone: -1, zoneT: 0, zonePass: 0, run: null, depth: 0, stageTime: 0, chkT: 0, chkX: 0, chkZ: 0, detourT: 0, detourSign: 1, stuckCount: 0, kite: false, wantBeacon: false, flowX: NaN, flowZ: NaN, goalX: NaN, goalZ: NaN, skipN: 0, lock: null, still: 0, hopT: 0 };
}
const S = newBotS();
// 측정 도구가 --know로 바꾼다. 'seen'은 본 상자만 안다(새 기본), 'all'은 모든 상자를 처음부터 안다(옛 방식).
export const AUTOPILOT_CONFIG = { know: 'seen' };
const ZONE_MAX = 81;
const ZV = new Uint8Array(ZONE_MAX);           // 구역별 간 여부
const ZX = new Float64Array(ZONE_MAX);         // 구역 중심(걷는 칸으로 맞춘 값)
const ZZ = new Float64Array(ZONE_MAX);
const ZW = { x: 0, z: 0 };
let unknownLeft = 0;                             // 아직 모르는 닫힌 상자 수(nearestChest가 센다)
const SKIP = new Array(SKIP_MAX).fill(null); // 포기한 드롭 객체(풀 재사용에 대비해 포기 때의 age를 함께 둔다)
const SKIP_AGE = new Float64Array(SKIP_MAX);
export const AUTOPILOT_STATE = S; // 측정 도구가 끼임 위치의 목표를 찍을 때 읽는다(솔로 봇의 상태)

const V = { x: 0, z: 0 };         // 이동 방향 결과(세계 좌표)
const K = { ax: 0, az: 0, w: 0, close: 0, look: null };  // scanThreats 결과
const CNT = { n: 0, big: false };   // countAround 결과
const H = { move: false, x: 0, z: 0, jump: false };      // scanHazards 결과
const SH = { x: 0, z: 0, n: 0 };  // scanShots 결과(탄 길에서 비키는 방향의 합)
const GF = createFlow();          // 목표 지점까지 걷는 거리 지도(봇 전용, 지형 설계 6.5)
const FD = { x: 0, z: 0, link: -1 }; // flowDir 결과(link는 부양구 연결 번호, 없으면 -1)
const GRAD = { gx: 0, gz: 0 };    // slopeAt 결과
let usedFlow = false;             // 이번 단계에 흐름장 방향을 썼는가

function wrap(a) {
  while (a > Math.PI) a -= TWO_PI;
  while (a < -Math.PI) a += TWO_PI;
  return a;
}

// @hot
function nearestEnemy(run, p) {
  let best = null;
  let bestD = Infinity;
  for (let i = 0; i <= ENEMY_CAP; i++) {
    const e = i < ENEMY_CAP ? run.enemies[i] : run.boss;
    if (!e.alive || e.despawnT > 0) continue;
    const dx = e.x - p.x;
    const dz = e.z - p.z;
    const d = dx * dx + dz * dz;
    if (d < bestD) { bestD = d; best = e; }
  }
  return best;
}

// 붙어서 싸우는 인양사가 먼저 쫓을 먼 거리 적(침꾼)의 가장 가까운 하나. 없으면 null.
function nearestRanged(run, p) {
  let best = null;
  let bestD = BRAWL_RANGED_MAX * BRAWL_RANGED_MAX;
  for (let i = 0; i < ENEMY_CAP; i++) {
    const e = run.enemies[i];
    if (!e.alive || e.despawnT > 0 || (e.type !== 'spitter' && e.type !== 'eye')) continue;
    const dx = e.x - p.x;
    const dz = e.z - p.z;
    const d = dx * dx + dz * dz;
    if (d < bestD) { bestD = d; best = e; }
  }
  return best;
}

// 닫힌 상자의 known 표시를 갱신한다(설계 3.5). 25 m 안에 들어오면 켜진다. 탐사 신호기 1은 80 m 안의 상자,
// 2 이상은 지도 전체(봉인함과 수리 기둥 포함), 조망 표지는 상자 전부다(hud.js의 표식 규칙과 같다). 'all'이면 처음부터 전부 안다.
function updateKnown(run, p) {
  const all = AUTOPILOT_CONFIG.know === 'all';
  const scan = p.stackN.scanner;
  const list = run.interactables;
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (!it.active || it.used || it.known) continue;
    if (all) { it.known = true; continue; }
    const dx = it.x - p.x;
    const dz = it.z - p.z;
    const d2 = dx * dx + dz * dz;
    const k = it.kind;
    const chest = k === 'small' || k === 'large' || k === 'typed';
    if (d2 <= SEE_R2 || (chest && (run.lookoutOn || scan >= 2 || (scan === 1 && d2 <= SCAN_R2)))
      || ((k === 'sealed' || k === 'repair') && scan >= 2)) it.known = true;
  }
}

// 가장 가까운, 아는, 열 수 있는 상자. 섬광이 모자란 것은 건너뛴다. 안 연 상자 수는 chestsLeft, 그중 모르는 것은 unknownLeft에 센다.
let chestsLeft = 0;
function nearestChest(run, p) {
  let best = null;
  let bestD = Infinity;
  chestsLeft = 0;
  unknownLeft = 0;
  const list = run.interactables;
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (!it.active || it.used) continue;
    chestsLeft++;
    if (!it.known) { unknownLeft++; continue; }
    if (run.flux < it.cost) continue;
    const dx = it.x - p.x;
    const dz = it.z - p.z;
    const d = dx * dx + dz * dz;
    if (d < bestD) { bestD = d; best = it; }
  }
  return best;
}

// 내리꽂기를 쓸 때인가. 대상이 정예나 보스이거나 주변 4 m 안에 적이 3마리 이상일 때만 쓴다.
// 비컨 충전 중에는 착지점(대상 발밑)이 충전 반경 안일 때만 쓴다. 대기시간과 체력은 부른 쪽이 본다.
function diveWanted(run, p, stay) {
  const t = p.target;
  if (t === null || !t.alive || t.despawnT > 0) return false;
  const dx = t.x - p.x;
  const dz = t.z - p.z;
  if (dx * dx + dz * dz > DIVE_REACH * DIVE_REACH) return false;
  if (stay) {
    const bc = run.beacon;
    const r = bc.radius > 0 ? bc.radius : BEACON_RADIUS;
    const bx = t.x - bc.x;
    const bz = t.z - bc.z;
    if (bx * bx + bz * bz > r * r) return false;
  }
  if (t.isElite || t.isBoss) return true;
  let n = 0;
  for (let i = 0; i < ENEMY_CAP; i++) {
    const e = run.enemies[i];
    if (!e.alive || e.despawnT > 0) continue;
    const ex = e.x - t.x;
    const ez = e.z - t.z;
    if (ex * ex + ez * ez <= DIVE_CLUSTER_R * DIVE_CLUSTER_R && ++n >= DIVE_CLUSTER_N) return true;
  }
  return false;
}

function isSkipped(d) {
  for (let i = 0; i < S.skipN; i++) if (SKIP[i] === d && d.age >= SKIP_AGE[i]) return true;
  return false;
}

function skipDrop(d) {
  const i = S.skipN < SKIP_MAX ? S.skipN++ : 0;
  SKIP[i] = d;
  SKIP_AGE[i] = d.age;
}

function isRelic(d) {
  return d !== null && d.item !== null && d.item.relic !== undefined && d.item.relic !== null;
}

// 가까운 드롭. 강화 아이템(relic)이 있으면 장비보다 먼저 고른다. 고른 드롭은 DROP_KEEP만큼 더 멀어져도 계속 쫓는다.
function nearestDrop(run, p) {
  const lock = S.lock;
  const keep = DROP_DETOUR + DROP_KEEP;
  let lockOk = false;
  if (lock !== null && lock.active && !isSkipped(lock)) {
    const lx = lock.x - p.x;
    const lz = lock.z - p.z;
    lockOk = lx * lx + lz * lz < keep * keep;
    if (lockOk && isRelic(lock)) return lock;
  }
  let best = null;
  let bestD = DROP_DETOUR * DROP_DETOUR;
  let bestR = null;
  let bestRD = DROP_DETOUR * DROP_DETOUR;
  const drops = run.drops;
  for (let i = 0; i < drops.length; i++) {
    const d = drops[i];
    if (!d.active || d.seat !== p.seat || isSkipped(d)) continue;   // 협동: 자기 드롭만 줍는다
    if (run.layout !== null && run.layout.fields !== undefined && fieldAt(run.layout, d.x, d.z) === FIELD.lava) continue; // 쇳물 위 드롭은 쫓지 않는다
    const dx = d.x - p.x;
    const dz = d.z - p.z;
    const dd = dx * dx + dz * dz;
    if (dd < bestD) { bestD = dd; best = d; }
    if (dd < bestRD && isRelic(d)) { bestRD = dd; bestR = d; }
  }
  if (bestR !== null) { S.lock = bestR; return bestR; }
  if (lockOk) return lock;
  S.lock = best;
  return best;
}

// ---- 탐색(설계 3.5): 아는 상자가 없고 모르는 상자가 남아 있으면 아직 안 간 구역 중 가장 가까운 구역 중심으로 간다 ----
function zoneInit(run, pass) {
  const zn = ZONE_PASS_N[pass];
  const step = (PLAY_HALF * 2) / zn;
  S.zonePass = pass;
  for (let i = 0; i < zn * zn; i++) {
    const cx = -PLAY_HALF + ((i % zn) + 0.5) * step;
    const cz = -PLAY_HALF + (((i / zn) | 0) + 0.5) * step;
    ZX[i] = cx; ZZ[i] = cz; ZV[i] = 0;
    // 걷는 칸으로 맞춘다. 걷는 칸이 없는 구역은 간 것으로 친다
    if (run.layout) {
      if (nearestWalkable(run.layout, cx, cz, ZW)) { ZX[i] = ZW.x; ZZ[i] = ZW.z; } else ZV[i] = 1;
    }
  }
  S.zone = -1;
  S.zoneT = 0;
}

// 갈 구역 중심을 ZW에 쓰고 true. 갈 구역이 없으면 false.
function exploreGoal(run, p, dt) {
  let n = ZONE_PASS_N[S.zonePass] * ZONE_PASS_N[S.zonePass];
  const arrive = ZONE_PASS_ARRIVE[S.zonePass];
  for (let i = 0; i < n; i++) {
    if (ZV[i] === 1) continue;
    const dx = ZX[i] - p.x;
    const dz = ZZ[i] - p.z;
    if (dx * dx + dz * dz <= arrive * arrive) ZV[i] = 1;   // 지나가며 닿은 구역도 간 것으로 본다
  }
  if (S.zone >= 0) {
    S.zoneT += dt;
    if (ZV[S.zone] === 1) S.zone = -1;
    else if (S.zoneT > ZONE_TIMEOUT) { ZV[S.zone] = 1; S.zone = -1; }
  }
  if (S.zone < 0) {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      if (ZV[i] === 1) continue;
      const dx = ZX[i] - p.x;
      const dz = ZZ[i] - p.z;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best < 0) {
      // 구역을 다 돌았는데 모르는 상자가 남았으면 더 촘촘한 격자로 다시 돈다
      if (S.zonePass + 1 >= ZONE_PASS_N.length) return false;
      zoneInit(run, S.zonePass + 1);
      return exploreGoal(run, p, dt);
    }
    S.zone = best;
    S.zoneT = 0;
  }
  ZW.x = ZX[S.zone];
  ZW.z = ZZ[S.zone];
  return true;
}

// (tx, tz) 쪽으로 가는 단위 방향을 V에 쓴다. 이미 ARRIVE 안이면 0.
function toward(p, tx, tz) {
  const dx = tx - p.x;
  const dz = tz - p.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d < 1e-4) { V.x = 0; V.z = 0; return d; }
  V.x = dx / d;
  V.z = dz / d;
  return d;
}

// 목표(tx, tz)로 가는 방향을 V에 쓴다. 직진은 목표가 12 m 안이고 길이 막히지 않았고 걷는 거리가 직선보다 많이 길지 않을 때만 쓴다.
// 그 밖에는 흐름장의 다음 칸 쪽으로 간다. 직선 검사가 12 m까지만 보므로 먼 목표에 직진을 허용하면, 그 너머 절벽 앞에서
// 직진과 흐름장 방향이 번갈아 바뀌며 제자리를 도는 문제가 있었다(유리 숲 깊이 2, 시드 26 등).
// 직선 거리를 돌려준다. GF는 같은 목표로 갱신돼 있어야 한다.
function towardGoal(run, p, tx, tz) {
  const d = toward(p, tx, tz);
  const layout = run.layout;
  if (layout && (d > STRAIGHT_NEAR || !straightWalkable(layout, p.x, p.z, tx, tz) || flowDist(layout, GF, p.x, p.z) > d * DETOUR_RATIO + DETOUR_PAD)
    && flowDir(layout, GF, p.x, p.z, FD)) {
    V.x = FD.x;
    V.z = FD.z;
    usedFlow = true;
  }
  return d;
}

// 이동 방향 (wx, wz) 앞에 가파른 면이 있으면 벽을 따라 등고선 방향으로 꺾어 V에 쓴다.
// 오르막 벽에는 못 올라가고, 내리막 벽에서는 떨어지므로 둘 다 피한다.
function wallAdjust(run, p, wx, wz, sign) {
  V.x = wx;
  V.z = wz;
  const layout = run.layout;
  if (!layout) return;
  const l = Math.sqrt(wx * wx + wz * wz);
  if (l < 1e-4) return;
  const ux = wx / l;
  const uz = wz / l;
  let px = p.x + ux * WALL_LOOK_NEAR;
  let pz = p.z + uz * WALL_LOOK_NEAR;
  if (!steepAt(layout, px, pz)) {
    px = p.x + ux * WALL_LOOK_FAR;
    pz = p.z + uz * WALL_LOOK_FAR;
    if (!steepAt(layout, px, pz)) return;
  }
  const mag = slopeAt(layout, px, pz, GRAD);
  if (mag < 1e-3) return;
  const gx = GRAD.gx / mag;
  const gz = GRAD.gz / mag;
  const dot = wx * gx + wz * gz;
  V.x = wx - dot * gx;
  V.z = wz - dot * gz;
  if (V.x * V.x + V.z * V.z < WALL_MIN_SLIDE) {
    V.x = -gz * sign;
    V.z = gx * sign;
  }
}

// 흐름장 방향 (wx, wz) 앞이 오르막 가파른 면이면 V에 좌우로 비튼 방향을 쓰고 true. 벽이 없거나 비틀 길이 없으면 false.
// 칸 중심이 절벽 모서리에 붙어 있으면 방향이 벽을 향한 채 몸이 모서리에 걸린다. 접선 미끄러짐은 거꾸로 밀릴 수 있어
// 벽이 없는 쪽 중 원래 방향과 가장 가까운 쪽을 직접 고른다.
function turnFromWall(run, p, wx, wz) {
  const layout = run.layout;
  if (!layout) return false;
  const l = Math.sqrt(wx * wx + wz * wz);
  if (l < 1e-4) return false;
  const ux = wx / l;
  const uz = wz / l;
  if (!steepAt(layout, p.x + ux * TURN_PROBE, p.z + uz * TURN_PROBE)) return false;
  // 내리막 벽(뛰어내리는 길)은 흐름장이 일부러 고른 것이므로 그대로 둔다
  if (heightAt(layout, p.x + ux * TURN_PROBE, p.z + uz * TURN_PROBE) < p.y - 0.5) return false;
  // 같은 각도 두 쪽이 다 비어 있으면 목표가 있는 쪽을 고른다
  let gx = S.goalX - p.x;
  let gz = S.goalZ - p.z;
  const gl = Math.sqrt(gx * gx + gz * gz);
  if (gl > 1e-4) { gx /= gl; gz /= gl; } else { gx = 0; gz = 0; }
  let best = -1;
  let bestScore = -Infinity;
  for (let i = 0; i < 4; i++) {
    const rx = ux * TURN_COS[i] - uz * TURN_SIN[i];
    const rz = ux * TURN_SIN[i] + uz * TURN_COS[i];
    if (steepAt(layout, p.x + rx * TURN_PROBE, p.z + rz * TURN_PROBE)) continue;
    const score = (i < 2 ? 2 : 0) + rx * gx + rz * gz;
    if (score > bestScore) { bestScore = score; best = i; V.x = rx; V.z = rz; }
  }
  return best >= 0;
}

// 세계 방향(wx, wz)을 조이스틱 값으로 바꿔 쓴다(stepPlayer의 변환의 역).
function setMove(input, yaw, wx, wz) {
  const sy = msin(yaw);
  const cy = mcos(yaw);
  let mx = cy * wx - sy * wz;
  let my = -sy * wx - cy * wz;
  const l = Math.sqrt(mx * mx + my * my);
  if (l > 1) { mx /= l; my /= l; }
  input.moveX = mx;
  input.moveY = my;
}

// 카메라를 (fx, fz) 쪽으로 돌린다.
function lookAt(run, input, fx, fz) {
  const p = run.player;
  const dx = fx - p.x;
  const dz = fz - p.z;
  if (dx * dx + dz * dz < 1e-4) return;
  const want = matan2(-dx, -dz);
  const diff = wrap(want - run.camera.yaw);
  const sens = input.sensitivity > 0.01 ? input.sensitivity : 1;
  input.lookDX = (-diff * LOOK_GAIN) / (LOOK_PX_RAD * sens);
}

// 가장 가까운 적들에게서 멀어지는 방향을 K에 쓴다. 위협 합은 K.w, 3 m 안 적 수는 K.close.
// 시점으로 볼 대상 K.look도 함께 고른다: 바로 붙은 근접 적, 뜬눈, 침꾼, 조금 떨어진 근접 적 순서.
// 보스를 잡는 중(bossFight)에는 바로 붙은 근접 적만 먼저 보고 나머지는 보스를 본다.
function scanThreats(run, p, range, bossFight) {
  let near = null;
  let nearD = KITE_LOOK_R;
  let eye = null;
  let eyeD = range - 1;
  let spit = null;
  let spitD = eyeD;
  K.ax = 0; K.az = 0; K.w = 0; K.close = 0;
  for (let i = 0; i < ENEMY_CAP; i++) {
    const e = run.enemies[i];
    if (!e.alive || e.despawnT > 0) continue;
    const melee = e.type === 'crack' || e.type === 'shell' || e.type === 'seed';
    const R = melee ? KITE_MELEE_R : KITE_OTHER_R;
    const dx = e.x - p.x;
    const dz = e.z - p.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (e.type === 'eye' && d < eyeD) { eyeD = d; eye = e; }
    else if (e.type === 'spitter' && d < spitD) { spitD = d; spit = e; }
    if (d >= R || d < 1e-4) continue;
    const k = (R - d) / R;
    K.ax -= (dx / d) * k;
    K.az -= (dz / d) * k;
    K.w += k;
    if (d < 3) K.close++;
    if (melee && d < nearD) { nearD = d; near = e; }
  }
  if (near !== null && nearD < KITE_CLOSE_R) K.look = near;
  else if (bossFight) K.look = null;
  else if (eye !== null) K.look = eye;
  else if (spit !== null) K.look = spit;
  else K.look = near;
}

// 예고 공격을 피하는 이동을 H에 쓴다. H.move가 true면 wx, wz를 이것으로 바꾼다. 광선이 닿기 직전이면 H.jump.
function scanHazards(run, p) {
  H.move = false;
  H.jump = false;
  H.x = 0;
  H.z = 0;
  // 지연 타격(궤도 포격, 파편 낙하, 서리 폭발): 원 밖으로 나간다
  const strikes = run.strikes;
  for (let i = 0; i < strikes.length; i++) {
    const s = strikes[i];
    if (!s.active || s.owner !== OWNER.ENEMY) continue;
    const dx = p.x - s.x;
    const dz = p.z - s.z;
    const reach = s.radius + PLAYER_RADIUS + STRIKE_MARGIN;
    const d2 = dx * dx + dz * dz;
    if (d2 >= reach * reach) continue;
    const d = Math.sqrt(d2);
    H.move = true;
    if (d < 1e-4) { H.x += 1; continue; }
    H.x += dx / d;
    H.z += dz / d;
  }
  // 돌등 돌진: 예고 중이거나 돌진 중이면 돌진 선에서 옆으로 비킨다
  for (let i = 0; i < ENEMY_CAP; i++) {
    const e = run.enemies[i];
    if (!e.alive || e.despawnT > 0 || e.type !== 'shell') continue;
    const charging = e.vx * e.vx + e.vz * e.vz > CHARGE_SPEED2;
    if (!charging && e.teleKind !== 1) continue;
    let ux = p.x - e.x;
    let uz = p.z - e.z;
    if (charging) { ux = e.vx; uz = e.vz; }
    const d = Math.sqrt(ux * ux + uz * uz);
    if (d < 1e-4) continue;
    ux /= d;
    uz /= d;
    // 돌진 선에서 멀면 비키지 않는다
    const rx = p.x - e.x;
    const rz = p.z - e.z;
    const along = rx * ux + rz * uz;
    const side = rx * -uz + rz * ux;
    if (along < -2 || along > 26 || side > 4 || side < -4) continue;
    const sgn = side >= 0 ? 1 : -1;
    H.x += -uz * sgn * 2;
    H.z += ux * sgn * 2;
    H.move = true;
  }
  // 보스 회전 광선: 앞 가장자리가 곧 닿으면 점프한다(광선은 발이 지면 + 1 m 아래만 맞춘다)
  const boss = run.boss;
  if (boss.alive && p.onGround) {
    const bx = p.x - boss.x;
    const bz = p.z - boss.z;
    const d = Math.sqrt(bx * bx + bz * bz);
    if (d < BEAM_JUMP_LEN) {
      const bearing = matan2(bz, bx);
      const half = BEAM_WIDTH / (d > 0.6 ? d : 0.6);
      for (let i = 0; i < boss.beams.length; i++) {
        const b = boss.beams[i];
        if (!b.active || b.speed === 0) continue;
        const sp = b.speed > 0 ? b.speed : -b.speed;
        const ahead = (wrap(bearing - b.angle) * (b.speed > 0 ? 1 : -1)) / sp;
        const h = half / sp;
        if (ahead - h < BEAM_JUMP_NEAR && ahead + h > 0.05) H.jump = true;
      }
    }
  }
}

// 붙어서 싸우는 인양사의 탄 피하기. 곧 닿을 침꾼 탄과 보스 탄의 길 옆으로 비키는 방향을 SH에 더한다. 탄 수는 SH.n.
// 탄은 직선으로 날아가므로 가장 가까워지는 때(t)와 그때의 거리(m)를 풀어 닿을 것 같으면 길에 수직인 쪽으로 비킨다.
function scanShots(run, p) {
  SH.x = 0; SH.z = 0; SH.n = 0;
  const shots = run.enemyShots;
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i];
    if (!s.active) continue;
    const vv = s.vx * s.vx + s.vz * s.vz;
    if (vv < 1e-4) continue;
    const rx = p.x - s.x;
    const rz = p.z - s.z;
    const t = (rx * s.vx + rz * s.vz) / vv;
    if (t < 0 || t > BRAWL_SHOT_LOOK) continue;
    const cx = rx - s.vx * t;
    const cz = rz - s.vz * t;
    const m2 = cx * cx + cz * cz;
    const reach = s.radius + PLAYER_RADIUS + BRAWL_SHOT_MARGIN;
    if (m2 >= reach * reach) continue;
    const m = Math.sqrt(m2);
    if (m > 1e-3) { SH.x += cx / m; SH.z += cz / m; }
    else { const l = Math.sqrt(vv); SH.x += -s.vz / l; SH.z += s.vx / l; }
    SH.n++;
  }
  // 뜬눈 연발: 쏘기 시작하면 조준선이 고정되므로(첫 발은 못 피한다) 남은 발이 닿기 전에 선 밖으로 나간다.
  for (let i = 0; i < ENEMY_CAP; i++) {
    const e = run.enemies[i];
    if (!e.alive || e.despawnT > 0 || e.type !== 'eye' || e.teleKind !== 2 || e.tele < 1) continue;
    const dx = e.aimX - e.x;
    const dz = e.aimZ - e.z;
    const l = Math.sqrt(dx * dx + dz * dz);
    if (l < 1e-3) continue;
    const ux = dx / l;
    const uz = dz / l;
    const rx = p.x - e.x;
    const rz = p.z - e.z;
    const side = rx * -uz + rz * ux;   // 선에서 옆으로 떨어진 거리(부호 있음)
    const reach = PLAYER_RADIUS + BRAWL_EYE_MARGIN;
    if (side > reach || side < -reach) continue;
    const sg = side >= 0 ? 1 : -1;
    SH.x += -uz * sg;
    SH.z += ux * sg;
    SH.n++;
  }
}

// GF를 (gx, gz) 목표로 갱신한다. 목표 위치가 지난번과 다르면 먼저 초기화한다.
function flowFor(run, gx, gz, dt) {
  if (gx !== S.flowX || gz !== S.flowZ) {
    resetFlow(GF);
    S.flowX = gx;
    S.flowZ = gz;
  }
  updateFlow(run.layout, GF, gx, gz, dt);
}

function resetState(run) {
  S.run = run;
  S.depth = run.depth;
  S.stageTime = 0;
  S.chkT = 0;
  S.chkX = run.player.x;
  S.chkZ = run.player.z;
  S.detourT = 0;
  S.detourSign = 1;
  S.stuckCount = 0;
  S.hopT = 0;
  S.kite = false;
  S.wantBeacon = false;
  S.flowX = NaN;
  S.flowZ = NaN;
  S.skipN = 0;
  S.lock = null;
  S.still = 0;
  zoneInit(run, 0);
  resetFlow(GF);
}

// 활공을 펼 때인가. 공중에서 낙차가 GLIDE_FALL 이상이거나, 체력이 낮고 점멸이 대기 중인데 근접 적이 붙은 때다.
// 비컨 충전 중에는 예상 착지점이 충전 반경 안일 때만 편다. 부양구 비행, 내리꽂기 중이거나 이번에 내리꽂기를 쓰면 안 편다.
function wantGlide(run, p, st, wx, wz, lowHp, stay, diving) {
  if (CHARACTERS[run.charId].air === 'double') return false;   // 이단 점프(노을)는 활공처럼 펴지 않는다(설계 3.3)
  if (diving || p.glideT > 0 || p.cd[CHARACTERS[run.charId].air] > 0 || p.flightDur > 0 || p.diveDur > 0 || !run.layout) return false;
  const gy = heightAt(run.layout, p.x, p.z);
  const swarm = lowHp && p.cd.dash > 0 && K.close >= GLIDE_SWARM_N;
  if (p.fallTop - gy < GLIDE_FALL && !swarm) return false;
  if (stay) {
    const G = SKILL_DEFS[CHARACTERS[run.charId].air];
    const bc = run.beacon;
    let t = (p.y - gy) / G.fallSpeed;
    const dur = glideDuration(run);
    if (t > dur) t = dur;
    const l = Math.sqrt(wx * wx + wz * wz);
    const reach = l > 1e-4 ? BASE_MOVE_SPEED * (1 + st.moveSpdPct / 100) * G.speedMult * t / l : 0;
    const lx = p.x + wx * reach - bc.x;
    const lz = p.z + wz * reach - bc.z;
    const r = (bc.radius > 0 ? bc.radius : BEACON_RADIUS) * GLIDE_CHARGE_FRAC;
    if (lx * lx + lz * lz > r * r) return false;
  }
  return true;
}

// 이동 끝점(방향 (dx, dz), 거리 dist)이 비컨 충전 반경의 STAY_FRAC 안이면 참
function endInBeacon(run, p, dx, dz, dist) {
  const bc = run.beacon;
  const l = Math.sqrt(dx * dx + dz * dz);
  if (l < 1e-4) return true;
  const ex = p.x + dx / l * dist - bc.x;
  const ez = p.z + dz / l * dist - bc.z;
  const r = (bc.radius > 0 ? bc.radius : BEACON_RADIUS) * STAY_FRAC;
  return ex * ex + ez * ez <= r * r;
}

// 플레이어 주변 r 안의 적 수(표식 붙은 것만 세려면 marked를 참으로). 정예나 보스가 있으면 big이 켜진다.
function countAround(run, p, r, marked) {
  let n = 0;
  let big = false;
  for (let i = 0; i <= ENEMY_CAP; i++) {
    const e = i < ENEMY_CAP ? run.enemies[i] : run.boss;
    if (!e.alive || e.despawnT > 0) continue;
    if (marked && !(e.markT > 0)) continue;
    const dx = e.x - p.x;
    const dz = e.z - p.z;
    if (dx * dx + dz * dz > r * r) continue;
    n++;
    if (e.isElite || e.isBoss) big = true;
  }
  CNT.n = n;
  CNT.big = big;
  return n;
}

// 점 (x, z) 주변 r 안의 적 수(보스 포함)
function countAroundPoint(run, x, z, r) {
  let n = 0;
  for (let i = 0; i <= ENEMY_CAP; i++) {
    const e = i < ENEMY_CAP ? run.enemies[i] : run.boss;
    if (!e.alive || e.despawnT > 0) continue;
    const dx = e.x - x;
    const dz = e.z - z;
    if (dx * dx + dz * dz <= r * r) n++;
  }
  return n;
}

// 내 회오리 기둥(DEPLOY_MODE.COLUMN)이 서 있는가. inside가 참이면 내가 기둥 반경의 80% 안에 있을 때만 센다. 남은 시간이 minT 이하인 기둥은 세지 않는다
function ownColumn(run, p, inside, minT) {
  const list = run.deploys;
  for (let i = 0; i < list.length; i++) {
    const d = list[i];
    if (!d.active || d.kind !== DEPLOY.AREA || d.mode !== DEPLOY_MODE.COLUMN || d.seat !== p.seat || d.t <= minT) continue;
    if (!inside) return true;
    const dx = p.x - d.x;
    const dz = p.z - d.z;
    if (dx * dx + dz * dz <= d.radius * d.radius * 0.64) return true;
  }
  return false;
}

// 깔린 덫(켜진 것)과 올무 줄 하나 주변 r 안의 적 수 중 가장 큰 값
function trappedCount(run, r) {
  let best = 0;
  const list = run.deploys;
  for (let i = 0; i < list.length; i++) {
    const d = list[i];
    if (!d.active || d.seat !== run.player.seat) continue;
    let n = 0;
    if (d.kind === DEPLOY.TRAP) n = countAroundPoint(run, d.x, d.z, r);
    else if (d.kind === DEPLOY.LINE) {
      for (let k = 0; k <= ENEMY_CAP; k++) {
        const e = k < ENEMY_CAP ? run.enemies[k] : run.boss;
        if (!e.alive || e.despawnT > 0) continue;
        if (segPointDist2(d.x, d.z, d.bx, d.bz, e.x, e.z) <= (r * 0.5) * (r * 0.5)) n++;
      }
    } else continue;
    if (n > best) best = n;
  }
  return best;
}

// 놓는 것 종류별 수(바닥에 이미 있는 수)
function deployCount(run, kind) {
  let n = 0;
  const list = run.deploys;
  for (let i = 0; i < list.length; i++) if (list[i].active && list[i].kind === kind && list[i].seat === run.player.seat) n++;
  return n;
}

// 스킬 id의 bot 규칙(스킬 표)을 지금 쓸 때인가. 설계 4.3의 조건 이름 중 노을이 쓰는 것만 읽는다.
function botWants(run, p, st, id, b, stay, enemy) {
  if (b === undefined) return false;
  const t = enemy;   // 근접 인양사의 조준 대상은 3 m 안뿐이라 가장 가까운 적(보스 포함)을 대상으로 본다
  const hpLow = b.lowHp !== undefined && p.hp < st.maxHp * b.lowHp;
  if (b.when === 'target') {
    if (t === null) return false;
    const dx = t.x - p.x;
    const dz = t.z - p.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d > b.range || (b.min !== undefined && d < b.min)) return false;
    if (stay && SKILL_DEFS[id].aim === 'dir' && !endInBeacon(run, p, dx, dz, SKILL_DEFS[id].reach)) return false;
    if (b.maxDeploy !== undefined && deployCount(run, DEPLOY_OF[id]) >= b.maxDeploy) return false;
    return true;
  }
  if (b.when === 'cluster') {   // 대상 주변 r 안에 적 n마리 이상, 또는 대상이 정예나 보스
    if (t === null) return false;
    const dx = t.x - p.x;
    const dz = t.z - p.z;
    const lim = b.range !== undefined ? b.range : SKILL_DEFS[id].aimRange;
    if (dx * dx + dz * dz > lim * lim) return false;
    if (t.isElite || t.isBoss) return true;
    return countAroundPoint(run, t.x, t.z, b.r) >= b.n;
  }
  if (b.when === 'trapped') {   // 덫이나 줄에서 r 안에 적 n마리 이상, 또는 체력이 낮고 가까이 적이 붙고 깔린 것이 있다
    const n = trappedCount(run, b.r);
    if (n >= b.n) return true;
    return hpLow && n >= 1 && countAround(run, p, 4, false) >= 1;
  }
  if (b.when === 'still') {   // 비컨 충전 중이거나 3초 넘게 한 자리에서 싸우는 중이고, 대상이 사거리 안
    if (t === null || !(stay || S.still >= STILL_SECONDS)) return false;
    const dx = t.x - p.x;
    const dz = t.z - p.z;
    return dx * dx + dz * dz <= b.range * b.range;
  }
  if (b.when === 'marked') {
    const n = countAround(run, p, SKILL_DEFS[id].range, true);
    if (n >= b.n || (n > 0 && CNT.big) || (hpLow && n >= 1)) return true;
    return false;
  }
  if (b.when === 'near') return countAround(run, p, b.r, false) >= b.n;
  if (b.when === 'flurry') {   // 번개 칼춤(SET_SKILL_DESIGN 4.5): r 안에 적 n마리 이상, 정예나 보스, 또는 체력이 낮고 1마리 이상. 비컨 충전 중이면 r 안의 적이 모두 충전 반경 안일 때만
    const n = countAround(run, p, b.r, false);
    if (n === 0) return false;
    if (stay && !allInBeacon(run, p, b.r)) return false;
    return n >= b.n || CNT.big || hpLow;
  }
  if (b.when === 'traps') {   // 덫 쏟아붓기: 깔린 덫이 n개 이상이고 대상이 range 안이며 대상 주변 r에 적 cluster마리 이상이거나 대상이 정예나 보스. 또는 체력이 낮고 덫이 1개 이상
    const traps = deployCount(run, DEPLOY.TRAP);
    if (hpLow && traps >= 1) return true;
    if (t === null || traps < b.n) return false;
    const dx = t.x - p.x;
    const dz = t.z - p.z;
    if (dx * dx + dz * dz > b.range * b.range) return false;
    return t.isElite || t.isBoss || countAroundPoint(run, t.x, t.z, b.r) >= b.cluster;
  }
  if (b.when === 'queen') {   // 왕반디: 대상이 range 안이고 왕반디가 없을 때, 또는 대상이 정예나 보스인데 왕반디가 다른 적을 물고 있을 때
    if (t === null) return false;
    const dx = t.x - p.x;
    const dz = t.z - p.z;
    if (dx * dx + dz * dz > b.range * b.range) return false;
    let has = false;
    let onT = false;
    const list = run.deploys;
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      if (!d.active || d.kind !== DEPLOY.SEEKER || d.mode !== DEPLOY_MODE.QUEEN || d.seat !== run.player.seat) continue;
      has = true;
      if (d.target === t) onT = true;
    }
    return !has || ((t.isElite || t.isBoss) && !onT);
  }
  if (b.when === 'shots') {   // 날아오는 적 탄이 r 안에 n발 이상이거나, near 안에 적이 3마리 이상
    let n = 0;
    const shots = run.enemyShots;
    for (let i = 0; i < shots.length; i++) {
      const s = shots[i];
      if (!s.active) continue;
      const dx = s.x - p.x;
      const dz = s.z - p.z;
      if (dx * dx + dz * dz <= b.r * b.r) n++;
    }
    return n >= b.n || countAround(run, p, b.near, false) >= 3;
  }
  if (b.when === 'column') {   // 회오리(나래): 내 기둥이 없고 가장 가까운 적이 near 안이면 발밑에 세워 타고 올라 높은 곳에서 싸운다
    if (t === null || ownColumn(run, p, false, 0)) return false;
    const dx = t.x - p.x;
    const dz = t.z - p.z;
    return dx * dx + dz * dz <= b.near * b.near;
  }
  if (b.when === 'air') {   // 공중이면 12 m 안에 적 n마리 이상, 지상이면 near 안에 3마리 이상
    if (!p.onGround) return countAround(run, p, id === 'strafe' ? SKILL_DEFS.strafe.airRange : AIR_RANGE, false) >= b.n;
    return countAround(run, p, b.near, false) >= 3;
  }
  return false;
}

// r 안의 적이 모두 비컨 충전 반경 안인가(번개 칼춤이 비컨 밖으로 끌려 나가지 않게)
function allInBeacon(run, p, r) {
  const bc = run.beacon;
  const br = (bc.radius > 0 ? bc.radius : BEACON_RADIUS) * STAY_FRAC;
  for (let i = 0; i <= ENEMY_CAP; i++) {
    const e = i < ENEMY_CAP ? run.enemies[i] : run.boss;
    if (!e.alive || e.despawnT > 0) continue;
    const dx = e.x - p.x;
    const dz = e.z - p.z;
    if (dx * dx + dz * dz > r * r) continue;
    const bx = e.x - bc.x;
    const bz = e.z - bc.z;
    if (bx * bx + bz * bz > br * br) return false;
  }
  return true;
}

// 뜬눈이나 떠 있는 보스처럼 제 발밑 지면에서 1 m 넘게 뜬 적인가(노을의 공중 돌진 대상, WEAPON_CLASS_DESIGN 3.4)
const AIR_ENEMY_GAP = 1;
function airborne(run, e) {
  return e.y - (run.layout ? heightAt(run.layout, e.x, e.z) : 0) > AIR_ENEMY_GAP;
}

// 끌어서 쓰는 이동기(스침)를 적 e 쪽으로 드래그한 것처럼 입력한다. 화면 위쪽이 카메라 정면인 조이스틱 좌표로 바꾼다(aimPoint2의 거꿀)
function aimDashAt(run, input, e) {
  const p = run.player;
  const dx = e.x - p.x;
  const dz = e.z - p.z;
  const l = Math.sqrt(dx * dx + dz * dz);
  if (l < 1e-3) return;
  const sy = msin(run.camera.yaw);
  const cy = mcos(run.camera.yaw);
  input.castModes[3] = 1;
  input.castUs[3] = (cy * dx - sy * dz) / l;
  input.castVs[3] = (-sy * dx - cy * dz) / l;
}

function hpLow2(p, st, b) {
  return p.hp < st.maxHp * b.lowHp;
}

// 이동기(대시 칸)를 지금 쓸 때인가. flit: 대상이 min~range 안이거나, 체력이 낮고 가까운 곳에 적이 있을 때.
function botWantsDash(run, p, st, b, stay, enemy) {
  if (b === undefined) return false;
  const t = enemy;
  if (b.when === 'near') {   // 가까이 붙은 적이 n마리 이상이면 쓴다(방향은 이동 입력이 정한다. 거리 두기가 이미 적 반대쪽이다)
    return countAround(run, p, b.r, false) >= b.n;
  }
  if (b.when === 'lowHp') {   // 체력이 낮고 range 안에 적이 있으면 빠져나온다
    return hpLow2(p, st, b) && countAround(run, p, b.range, false) >= 1;
  }
  if (b.when === 'gust') {   // 체력이 낮고 near 안에 적 2마리 이상이면 위로 빠져나온다. 대상이 range 안일 때: 지상이면 10 m 솟아 체공을 이어 가고, 공중이면 체공이 거의 끝나고 지면 위 8 m 아래일 때 6 m 더 솟아 높이를 지킨다
    if (hpLow2(p, st, b) && countAround(run, p, b.near, false) >= 2) return true;
    if (t === null) return false;
    const dx = t.x - p.x;
    const dz = t.z - p.z;
    if (dx * dx + dz * dz > b.range * b.range) return false;
    if (p.onGround) return p.cd.hover <= 0;
    if (p.flightDur > 0 || p.diveDur > 0 || ownColumn(run, p, true, 0) || !p.hoverUsed || p.glideT >= 1) return false;
    return !run.layout || p.y - heightAt(run.layout, p.x, p.z) <= GUST_AIR_H;
  }
  if (b.when === 'flit') {
    if (p.hp < st.maxHp * b.lowHp && countAround(run, p, 4, false) >= 1) return true;
    if (t === null) return false;
    const dx = t.x - p.x;
    const dz = t.z - p.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    // 떠 있는 적이 스침 거리 안이면 그쪽으로 날아올라 표식을 붙인다(방향은 botSkills가 적 쪽으로 드래그한다)
    if (airborne(run, t) && d <= SKILL_DEFS.flit.dist && (!stay || endInBeacon(run, p, dx, dz, SKILL_DEFS.flit.dist))) return true;
    if (d < b.min || d > b.range) return false;
    return !stay || endInBeacon(run, p, dx, dz, SKILL_DEFS.flit.dist);
  }
  return false;
}

// 스킬 입력(설계 4.3). 하람은 옛 규칙 그대로(파쇄탄, 궤도 낙하, 내리꽂기, 점멸). 다른 인양사는 스킬 표의 bot 칸을 읽는다.
function botSkills(run, input, p, st, enemy, ed, lowHp, stay) {
  if (run.charId === 'haram') {
    const bc = run.beacon;
    // 대상이 있고 사거리 안일 때만 쓴다
    if (p.target !== null) {
      if (p.charges[p.skills[0]] > 0) input.skillA = true;
      if (p.skills[1] === 'orbital' && p.cd.orbital <= 0) input.skillB = true;
    }
    // 쫓는 빛기둥(세트 4부위)일 때만 스킬 표 규칙을 쓴다. 세트가 없는 하람은 위 옛 규칙 그대로다(SET_SKILL_DESIGN 4.5)
    if (p.skills[1] !== 'orbital' && skillReady(p, p.skills[1]) && botWants(run, p, st, p.skills[1], SKILL_DEFS[p.skills[1]].bot, stay, p.target)) input.skillB = true;
    // 내리꽂기. 비컨 충전 중인지는 아래 목표 정하기와 같은 식으로 미리 본다. 부양구 비행 중에도 조건이 맞으면 쓴다.
    if (p.cd[p.skills[2]] <= 0 && p.diveDur <= 0 && p.hp >= st.maxHp * DIVE_HP
      && diveWanted(run, p, bc.state === BEACON.ARMING || bc.state === BEACON.ACTIVE)) input.skillC = true;
    // 체력이 낮고 적이 가까우면 점멸
    if (lowHp && enemy !== null && ed < DASH_ENEMY_DIST && p.cd.dash <= 0) input.dash = true;
    return;
  }
  const ch = CHARACTERS[run.charId];
  for (let i = 0; i < 3; i++) {
    const id = p.skills[i];
    if (skillReady(p, id) && botWants(run, p, st, id, SKILL_DEFS[id].bot, stay, enemy)) input[SLOT_KEY[i]] = true;
  }
  // 덫 쏟아붓기를 가진 여울은 물림 덫을 자기 발밑에 놓아 던질 덫을 모은다(대상 발밑에 놓으면 바로 터진다)
  if (input.skillA && p.skills[2] === 'pour' && p.skills[0] === 'snare') {
    input.castModes[0] = 1; input.castUs[0] = 0; input.castVs[0] = 0;
  }
  if (skillReady(p, ch.dash) && botWantsDash(run, p, st, SKILL_DEFS[ch.dash].bot, stay, enemy)) {
    input.dash = true;
    // 끌어서 쓰는 이동기는 떠 있는 적을 노릴 때만 적 쪽으로 드래그한다(체력이 낮아 빠질 때는 이동 방향 그대로)
    if (SKILL_DEFS[ch.dash].aim === 'dir' && enemy !== null && airborne(run, enemy) && !hpLow2(p, st, SKILL_DEFS[ch.dash].bot)) aimDashAt(run, input, enemy);
  }
}

// 봇 상태 한 벌(멀티플레이 설계 4.7). 협동에서는 자리마다 하나씩 만들어 autopilotStep에 넘긴다.
export function createBotState() {
  return { S: newBotS(), ZV: new Uint8Array(ZONE_MAX), ZX: new Float64Array(ZONE_MAX), ZZ: new Float64Array(ZONE_MAX), SKIP: new Array(SKIP_MAX).fill(null), SKIP_AGE: new Float64Array(SKIP_MAX), GF: createFlow() }; // alloc-ok: 봇 상태는 원정을 만들 때 한 번
}
// 모듈 상태(S, ZV, ...)는 const로 두고, 봇이 바뀔 때 내용을 바꿔 넣는다(솔로 경로의 속도를 지킨다).
const SOLO_BOT = createBotState();
let curBot = SOLO_BOT;
function swapFlow(a, b) {
  let t = a.dist; a.dist = b.dist; b.dist = t;
  t = a.queue; a.queue = b.queue; b.queue = t;
  t = a.inq; a.inq = b.inq; b.inq = t;
  t = a.cell; a.cell = b.cell; b.cell = t;
  t = a.t; a.t = b.t; b.t = t;
  t = a.edges; a.edges = b.edges; b.edges = t;
}
function loadBot(b) {
  const o = curBot;
  Object.assign(o.S, S); Object.assign(S, b.S);
  o.ZV.set(ZV); ZV.set(b.ZV);
  o.ZX.set(ZX); ZX.set(b.ZX);
  o.ZZ.set(ZZ); ZZ.set(b.ZZ);
  for (let i = 0; i < SKIP_MAX; i++) { o.SKIP[i] = SKIP[i]; SKIP[i] = b.SKIP[i]; }
  o.SKIP_AGE.set(SKIP_AGE); SKIP_AGE.set(b.SKIP_AGE);
  swapFlow(o.GF, GF); swapFlow(GF, b.GF);
  curBot = b;
}

// 문맥 플레이어(run.player)를 조종한다. bot을 주면 그 봇 상태를 쓰고, 주지 않으면 솔로 봇 상태를 쓴다.
export function autopilotStep(run, input, dt, bot) {
  const b = bot === undefined ? SOLO_BOT : bot;
  if (b !== curBot) loadBot(b);
  autopilotBody(run, input, dt);
}

function autopilotBody(run, input, dt) {
  input.enabled = false;
  input.moveX = 0;
  input.moveY = 0;
  const p = run.player;
  if (run.outcome !== null || run.phase === PHASE.DEAD || p.hp <= 0) return;
  if (S.run !== run || S.depth !== run.depth || run.stageTime < S.stageTime) resetState(run);
  S.stageTime = run.stageTime;

  const bc = run.beacon;
  const st = p.stats;
  const weapon = st.atkDef;   // 하람은 WEAPONS의 같은 줄이다. 인양사의 기본 공격 표에는 근접(3.2 m)도 있다
  const brawl = CHARACTERS[run.charId].bot.style === 'brawl';
  if (brawl) {   // 체력이 낮으면 거리 두기로 바꾸고 많이 차면 돌아온다
    if (S.kite) { if (p.hp >= st.maxHp * BRAWL_KITE_OUT) S.kite = false; }
    else if (p.hp < st.maxHp * BRAWL_KITE_IN) S.kite = true;
  }
  const close = brawl && !S.kite;   // 붙어서 싸우는 중
  let enemy = nearestEnemy(run, p);
  if (close) {
    const far = nearestRanged(run, p);
    if (far !== null && (enemy === null || (enemy.type !== 'spitter' && enemy.type !== 'eye'))) enemy = far;
  }
  let ed = Infinity;
  if (enemy !== null) {
    const ex = enemy.x - p.x;
    const ez = enemy.z - p.z;
    ed = Math.sqrt(ex * ex + ez * ez);
  }

  // 한 자리에 머문 시간(버티기 자세 같은 스킬 조건)
  if (p.vx * p.vx + p.vz * p.vz < 0.04 && p.onGround) S.still += dt; else S.still = 0;

  // 스킬 입력(인양사마다 규칙이 다르다)
  const lowHp = p.hp < st.maxHp * LOW_HP;
  botSkills(run, input, p, st, enemy, ed, lowHp, bc.state === BEACON.ARMING || bc.state === BEACON.ACTIVE);

  // 목표 정하기
  let goalX = 0;
  let goalZ = 0;
  let hasGoal = false;
  let interactable = false;          // 목표에서 interact를 눌러야 하는지
  let goalDrop = null;               // 목표가 드롭이면 그 드롭
  let stay = false;                  // 비컨 반경 안에 머물러야 하는지
  let chase = false;                 // 적을 향해 다가가는 것을 허용하는지
  const phase = run.phase;
  const bState = bc.state;
  const dBeacon = Math.sqrt((bc.x - p.x) * (bc.x - p.x) + (bc.z - p.z) * (bc.z - p.z));

  if (phase === PHASE.COMPLETE) {
    hasGoal = true; goalX = bc.x; goalZ = bc.z; interactable = true;
  } else if (bState === BEACON.ARMING || bState === BEACON.ACTIVE) {
    stay = true;
    // 충전이 끝났는데 보스가 남았으면 보스를 쫓는다
    chase = bc.charge >= 1 && !bc.bossDead;
  } else {
    updateKnown(run, p);
    const chest = nearestChest(run, p);
    if (!S.wantBeacon && (run.stageTime >= BEACON_WAIT || chestsLeft === 0 || run.debug.fastClear)) S.wantBeacon = true;
    if (S.wantBeacon) {
      hasGoal = true; goalX = bc.x; goalZ = bc.z; interactable = true;
    } else {
      // 순서: 강화 아이템 드롭, 아는 상자, 그 밖의 드롭, 모르는 상자를 찾는 탐색
      const drop = nearestDrop(run, p);
      const dropOk = drop !== null && (enemy === null || ed > KITE_NEAR);
      if (dropOk && isRelic(drop)) {
        hasGoal = true; goalX = drop.x; goalZ = drop.z; interactable = false; goalDrop = drop;
      } else if (chest !== null) {
        hasGoal = true; goalX = chest.x; goalZ = chest.z; interactable = true;
      } else if (dropOk) {
        hasGoal = true; goalX = drop.x; goalZ = drop.z; interactable = false; goalDrop = drop;
      } else if (unknownLeft > 0 && exploreGoal(run, p, dt)) {
        hasGoal = true; goalX = ZW.x; goalZ = ZW.z; interactable = false;
      }
    }
  }

  // 협동: 쓰러진 동료가 25 m 안이고 그 주변 8 m에 적이 3마리 이하면 가서 되살린다(멀티플레이 설계 4.7). 비컨 충전 중에도 간다
  if (run.players.length > 1 && phase !== PHASE.COMPLETE) {
    const ps = run.players;
    let best = -1;
    let bestD = REVIVE_SEEK * REVIVE_SEEK;
    for (let i = 0; i < ps.length; i++) {
      const q = ps[i];
      if (q === p || !q.down || q.left) continue;
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      const d = dx * dx + dz * dz;
      if (d < bestD && countAroundPoint(run, q.x, q.z, REVIVE_SAFE_R) <= REVIVE_SAFE_N) { bestD = d; best = i; }
    }
    if (best >= 0) {
      hasGoal = true; goalX = ps[best].x; goalZ = ps[best].z;
      interactable = false; goalDrop = null; stay = false;
    }
  }

  // 붙어 싸우는 인양사는 먼 거리 적(침꾼, 뜬눈)이 가까이 있으면 상자와 드롭보다 먼저 쫓아 벤다. 완료 뒤 비컨으로 돌아갈 때는 제외.
  if (close && hasGoal && phase !== PHASE.COMPLETE && enemy !== null && ed < BRAWL_HUNT && (enemy.type === 'spitter' || enemy.type === 'eye')) {
    hasGoal = false;
    interactable = false;
    goalDrop = null;
  }

  // 목표 지점(상자, 드롭, 비컨)까지 걷는 거리 지도. 목표가 같은 칸에 있으면 다시 계산하지 않는다.
  usedFlow = false;
  let flowGoal = false;
  S.goalX = hasGoal ? goalX : (stay ? bc.x : NaN);
  S.goalZ = hasGoal ? goalZ : (stay ? bc.z : NaN);
  if (run.layout) {
    // 목표가 바뀌면 0.25초를 기다리지 않고 같은 프레임에 거리 지도를 다시 계산한다
    if (hasGoal) {
      flowFor(run, goalX, goalZ, dt);
      flowGoal = true;
      // 걸어서 닿지 못하는 드롭(절벽 위, 탑 꼭대기)은 포기한다. 수평 거리만 가까워 벽 앞에서 서 있게 된다.
      if (goalDrop !== null && flowDist(run.layout, GF, p.x, p.z) > DROP_WALK_MAX) {
        skipDrop(goalDrop);
        hasGoal = false;
        flowGoal = false;
        goalDrop = null;
        S.goalX = NaN;
        S.goalZ = NaN;
      }
    }
    else if (stay) { flowFor(run, bc.x, bc.z, dt); flowGoal = true; }
  }

  // 충전 중에는 보스가 살아 있으면 보스를 상대한다
  const free = close && run.boss.alive;   // 붙어서 보스를 잡는 중: 비컨 반경에 매이지 않는다
  if (stay && run.boss.alive) {
    // 붙어 싸우는 쪽은 가까운 침꾼(탄을 쏘는 쪽)을 먼저 벤다. 없으면 보스
    const rr = p.hp < st.maxHp * BRAWL_KITE_OUT ? BRAWL_BOSS_RANGED_LOW : BRAWL_BOSS_RANGED;
    if (!(close && enemy !== null && enemy.type === 'spitter' && ed < rr)) enemy = run.boss;
    const bx = enemy.x - p.x;
    const bz = enemy.z - p.z;
    ed = Math.sqrt(bx * bx + bz * bz);
  }

  // 이동 방향 합성
  let wx = 0;
  let wz = 0;
  const strafeSign = Math.floor(run.stageTime / STRAFE_PERIOD) % 2 === 0 ? 1 : -1;
  if (hasGoal) {
    const d = towardGoal(run, p, goalX, goalZ);
    const reach = interactable ? INTERACT_RADIUS * 0.5 : PICKUP_RADIUS * 0.5;
    if (d > reach) { wx = V.x; wz = V.z; }
    // 가는 길에 적이 너무 가까우면 물러나는 성분을 섞는다
    if (enemy !== null && ed < KITE_NEAR && !close) {
      toward(p, enemy.x, enemy.z);
      const k = (KITE_NEAR - ed) / KITE_NEAR;
      wx -= V.x * k;
      wz -= V.z * k;
    }
  } else if (enemy !== null && ed < HUNT_RANGE) {
    toward(p, enemy.x, enemy.z);
    if (close) {
      // 붙어서 싸운다: keep보다 멀면 다가가고, 가까우면 옆으로 천천히 돈다
      const keep = CHARACTERS[run.charId].bot.keep;
      if (ed > keep + BRAWL_SLACK) { wx = V.x; wz = V.z; }
      else { wx = -V.z * strafeSign * 0.5; wz = V.x * strafeSign * 0.5; }
    } else if (ed > KITE_FAR) { wx = V.x; wz = V.z; }
    else if (ed < KITE_NEAR) { wx = -V.x; wz = -V.z; }
    else { wx = -V.z * strafeSign; wz = V.x * strafeSign; }
    if (lowHp && ed < KITE_FAR) { wx = -V.x; wz = -V.z; }
  } else if (stay && dBeacon > bc.radius * 0.25) {
    towardGoal(run, p, bc.x, bc.z);
    wx = V.x; wz = V.z;
  } else if (enemy !== null) {
    // 먼 적이라도 가까이 다가가 사냥한다
    toward(p, enemy.x, enemy.z);
    wx = V.x; wz = V.z;
  }

  // 충전 중에는 비컨 반경 안쪽에 머문다(보스를 쫓는 경우 제외)
  if (stay && !chase && !free) {
    const lim = (bc.radius > 0 ? bc.radius : BEACON_RADIUS) * STAY_FRAC;
    if (dBeacon > lim) {
      towardGoal(run, p, bc.x, bc.z);
      wx = V.x; wz = V.z;
    }
  }

  // 거리 두기: 원래 이동을 절반만 남기고 가까운 적에게서 멀어지는 방향을 더한다. 충전 중에는 비컨 쪽으로 당긴다.
  scanThreats(run, p, weapon.range, chase && run.boss.alive);
  if (K.w >= KITE_MIN_W && phase !== PHASE.COMPLETE && !close) {
    const l0 = Math.sqrt(wx * wx + wz * wz);
    if (l0 > 1) { wx /= l0; wz /= l0; }
    wx = wx * KITE_GOAL_MIX + K.ax;
    wz = wz * KITE_GOAL_MIX + K.az;
    if (stay) {
      const bx = bc.x - p.x;
      const bz = bc.z - p.z;
      const bd = Math.sqrt(bx * bx + bz * bz);
      const lim = bc.radius * KITE_STAY;
      if (bd > lim * 0.75 && bd > 1e-4) {
        const pull = Math.min(3, (bd - lim * 0.75) / (lim * 0.25)) * 1.5;
        wx += (bx / bd) * pull;
        wz += (bz / bd) * pull;
      }
    }
    if (p.x > KITE_EDGE) wx -= 1.5; else if (p.x < -KITE_EDGE) wx += 1.5;
    if (p.z > KITE_EDGE) wz -= 1.5; else if (p.z < -KITE_EDGE) wz += 1.5;
    const l = Math.sqrt(wx * wx + wz * wz);
    if (l > 1e-4) { wx /= l; wz /= l; }
    if (K.close >= KITE_DASH_COUNT && p.cd.dash <= 0) input.dash = true;
  }

  // 막힘 처리: 주기마다 움직인 거리를 본다. 못 움직였으면 잠깐 옆으로 돌고, 거듭 막히면 방향을 바꾸고 더 오래 돈다.
  S.chkT += dt;
  if (S.chkT >= STUCK_CHECK && S.detourT <= 0) {
    const mx = p.x - S.chkX;
    const mz = p.z - S.chkZ;
    if ((wx !== 0 || wz !== 0) && mx * mx + mz * mz < STUCK_DIST * STUCK_DIST && p.dashT <= 0 && p.slowPct < 1) {   // slowPct 1은 버티기 자세로 서 있는 중
      if (S.stuckCount < STUCK_MAX) S.stuckCount++;
      if (S.stuckCount >= 2) S.detourSign = -S.detourSign;
      S.detourT = DETOUR_TIME * S.stuckCount;
      // 길이 없거나(흐름장이 이 칸에서 목표로 이어지지 않는 낮은 턱 안쪽) 흐름장 목표가 없으면 뛰어서 턱을 넘어 본다
      if (p.onGround && (!flowGoal || !(flowDist(run.layout, GF, p.x, p.z) < Infinity))) { input.jump = true; S.hopT = HOP_WINDOW; }
    } else {
      S.stuckCount = 0;
    }
    S.chkT = 0;
    S.chkX = p.x;
    S.chkZ = p.z;
  }
  if (S.detourT > 0) {
    S.detourT -= dt;
    if (flowGoal && flowDir(run.layout, GF, p.x, p.z, FD)) {
      // 옆걸음 대신 길찾기의 다음 칸으로 간다(지형 설계 6.5)
      wx = FD.x;
      wz = FD.z;
      usedFlow = true;
    } else {
      const nx = -wz * S.detourSign;
      const nz = wx * S.detourSign;
      wx = nx + wx * 0.3;
      wz = nz + wz * 0.3;
    }
  }

  // 예고 공격 피하기는 다른 이동보다 앞선다
  scanHazards(run, p);
  if (H.move) {
    const hl = Math.sqrt(H.x * H.x + H.z * H.z);
    if (hl > 1e-4) { wx = H.x / hl; wz = H.z / hl; }
    // 정거장 보스전: 포격 반대쪽으로 곧장 달아나면 분화구 절벽에 막히므로 비컨 주변을 접선 방향으로 돈다.
    // 비컨에서 20 m 안이면 13 m, 밖이면 26 m 주변으로 조금씩 붙는다.
    if (run.boss.alive && run.stageDef && run.stageDef.fixedBeacon && dBeacon > 4) {
      const rx = (p.x - bc.x) / dBeacon;
      const rz = (p.z - bc.z) / dBeacon;
      const want = dBeacon < 20 ? 13 : 26;
      const k = Math.max(-0.5, Math.min(0.5, (want - dBeacon) * 0.25));
      wx = -rz + rx * k;
      wz = rx + rz * k;
      const tl = Math.sqrt(wx * wx + wz * wz);
      wx /= tl;
      wz /= tl;
    }
  }
  // 붙어 싸우는 인양사는 날아오는 탄 길에서 옆으로 비킨다(가던 방향을 조금 남긴다)
  if (close && !H.move) {
    scanShots(run, p);
    if (SH.n > 0) {
      const l0 = Math.sqrt(wx * wx + wz * wz);
      if (l0 > 1e-4) { wx /= l0; wz /= l0; }
      wx = wx * 0.4 + SH.x;
      wz = wz * 0.4 + SH.z;
    }
  }
  if (H.jump) input.jump = true;

  // 벽 앞에서 꺾는다. 흐름장 방향은 내리막 절벽도 지나므로 그대로 둔다.
  if (!usedFlow || H.move) {
    wallAdjust(run, p, wx, wz, strafeSign);
    wx = V.x;
    wz = V.z;
  }

  if (usedFlow && !H.move && turnFromWall(run, p, wx, wz)) {
    wx = V.x;
    wz = V.z;
  }

  // 부양구: 흐름장이 연결을 고르고 부양구 중심 1 m 안이면 점프한다(적과 같은 조건). 비행 중에는 입력이 버려진다.
  if (usedFlow && FD.link >= 0 && run.layout && p.onGround && p.flightDur <= 0 && !H.move) {
    const pad = run.layout.pads[FD.link];
    const px = p.x - pad.x;
    const pz = p.z - pad.z;
    if (px * px + pz * pz <= PAD_ENEMY_RADIUS * PAD_ENEMY_RADIUS) input.jump = true;
  }

  // 회오리 기둥(나래): 내 기둥 안이고 적이 가까우면 기둥을 벗어나지 않고 서서 꼭대기까지 올라 싸운다. 활공은 펴지 않는다(활공은 앞으로 나아간다)
  const holdCol = enemy !== null && ed < COLUMN_HOLD && p.flightDur <= 0 && p.diveDur <= 0 && ownColumn(run, p, true, COLUMN_LEAVE);
  if (holdCol) { wx = 0; wz = 0; }

  // 활공(설계 4.4). 방향은 위에서 정한 이동 입력 그대로다.
  if (holdCol) { /* 기둥에 머문다 */ }
  else if (!p.onGround && wantGlide(run, p, st, wx, wz, lowHp, stay, input.skillC)) input.jump = true;
  else if (p.onGround && lowHp && p.cd.dash > 0 && CHARACTERS[run.charId].air !== 'double' && p.cd[CHARACTERS[run.charId].air] <= 0 && K.close >= GLIDE_SWARM_N && p.flightDur <= 0 && !p.sliding) input.jump = true;

  // 이단 점프(노을, 설계 3.3): 막혀서 뛴 뒤에만, 정점을 지나 떨어지기 시작하면 한 번 더 뛴다(끼임 탈출)
  if (S.hopT > 0) {
    S.hopT -= dt;
    if (CHARACTERS[run.charId].air === 'double' && !p.onGround && p.vy < 0 && p.airJumps > 0 && p.flightDur <= 0) { input.jump = true; S.hopT = 0; }
  }

  // 체공 규칙(나래, 설계 3.3): 지상이고 12 m 안에 적이 있으면 점프하고, 정점을 지나면 체공을 편다.
  // 비컨 충전 중에는 충전 반경의 80% 안에서만 한다. 활공 규칙이 이미 누르기로 했으면 그대로 둔다.
  if (CHARACTERS[run.charId].bot.style === 'hover' && !holdCol && !input.jump && p.flightDur <= 0 && p.diveDur <= 0 && !p.sliding && run.layout) {
    let ok = true;
    if (stay) {
      const lx = p.x - bc.x;
      const lz = p.z - bc.z;
      const r = (bc.radius > 0 ? bc.radius : BEACON_RADIUS) * GLIDE_CHARGE_FRAC;
      ok = lx * lx + lz * lz <= r * r;
    }
    if (ok) {
      if (p.onGround) { if (ed <= HOVER_RANGE) input.jump = true; }
      else if (p.glideT <= 0 && p.vy <= 0 && p.cd.hover <= 0 && !p.hoverUsed) input.jump = true;
    }
  }

  // 시점: 사냥할 적이 있으면 적을, 아니면 목표를 본다
  if (K.look !== null) {
    lookAt(run, input, K.look.x, K.look.z);
  } else if (enemy !== null && ed < HUNT_RANGE && (p.target !== null || !hasGoal || ed < weapon.range)) {
    lookAt(run, input, enemy.x, enemy.z);
  } else if (hasGoal) {
    lookAt(run, input, goalX, goalZ);
  } else if (stay) {
    lookAt(run, input, bc.x, bc.z);
  }
  setMove(input, run.camera.yaw, wx, wz);

  // 상호작용. 상자는 탐색 중에만, 비컨은 작동 때와 완료 뒤에만 누른다
  const pr = run.prompt;
  if (pr.active && pr.affordable) {
    if (pr.target === bc) {
      if (phase === PHASE.COMPLETE || (S.wantBeacon && bState === BEACON.IDLE)) input.interact = true;
    } else if (phase === PHASE.EXPLORE) {
      input.interact = true;
    }
  }
}
// @endhot
