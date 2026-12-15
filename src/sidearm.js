// 보조 무장 4종(갈래탄, 파편 작렬, 관통 섬광, 연쇄 방전). 순수 모듈. 무기 스킬 설계 2장.
// 종류마다 자기 주기로 자동 발사한다. 조준 대상이 있을 때만 쏘고, 시뮬레이션 한 단계에 최대 1종만 쏜다.
// 피해는 발동 효과(KIND.PROC)라 onHit을 부르지 않는다. 처치하면 onKill은 나간다. 아래 함수는 할당하지 않는다.
import { KIND, FX, MUZZLE_HEIGHT, SLASH_STYLE } from './constants.js';
import { SIDEARMS, SIDEARM_TUNE, STACK_STEPS, BOOSTS, SIDEARM_VARIANTS, SIDEARM_MELEE } from './data.js';
import { CHARACTERS } from './kits.js';
import { dist2XZ, matan2, mcos, msin } from './mathx.js';
import { pushFx } from './state.js';
import { queryEnemies, raycastEnemies, playerHit, NO_HIT_FX } from './combat.js';

const IDS = Object.keys(SIDEARMS);   // 칸 순서가 run.player.sideT 번호다
const BUF_LEN = 48;
const BUF = new Array(BUF_LEN).fill(null);   // 대상 목록 버퍼(갈래탄, 파편 작렬, 연쇄 방전이 차례로 쓴다)
const CHOSEN = [null, null, null, null, null, null];   // 갈래탄 대상과 연쇄 방전이 이미 맞힌 적(최대 5)
const RAIL_RING_STACK = STACK_STEPS[0];   // 관통 섬광은 이 쌓임부터 맞은 적 위에 흰 고리를 낸다
const BLADE = SIDEARM_VARIANTS.blade;     // 칼 계열 판(WEAPON_CLASS_DESIGN 2.2)
const THRUST_W = 1.2;                     // 뻗는 찌르기 그림 폭(m)

// 칼 계열 인양사(노을)인가. 칼 판으로 바꿔 읽는다
export function bladeSide(run) {
  return CHARACTERS[run.player.charId].weaponClass === 'blade';
}

// 쌓임 n의 단계 번호. n 3 이상이면 1, 6 이상이면 2.
export function sidearmTier(n) {
  return n >= STACK_STEPS[1] ? 2 : n >= STACK_STEPS[0] ? 1 : 0;
}

// 계수 c1 x coefMult x (1 + perStack x (n - 1)). 칼 판이면 SIDEARM_MELEE.coefMult를 더 곱한다
export function sidearmCoef(id, n, blade = false) {
  return SIDEARMS[id].c1 * SIDEARM_TUNE.coefMult * (1 + SIDEARM_TUNE.perStack * (n - 1)) * (blade ? SIDEARM_MELEE.coefMult : 1);
}

// @hot
// 보조 무장 한 번 맞히기. 입힌 피해를 sideDmg에 더한다. 적중 입자는 새 사건(FX.SIDE_HIT)이 맡는다.
function sideHit(run, e, coef, id, ring) {
  if (!e.alive || e.despawnT > 0) return false;
  const x = e.x, y = e.y + e.height * 0.5, z = e.z;
  run.player.sideDmg += playerHit(run, e, coef, KIND.PROC, 0, NO_HIT_FX);
  pushFx(run, FX.SIDE_HIT, x, y, z, ring, 0, 0, id);
  return true;
}

// 갈래탄: 주 대상 주변 range 안의 다른 적 중 가까운 순으로 targets[단계]명에게 한 발씩. 다른 적이 없으면 주 대상에게 한 발.
// 칼 판(잔베기): 노을 둘레 range m 안의 가까운 적 targets[단계]명을 한 번씩 벤다(주 대상도 후보다).
function fireRifle(run, target, n, blade) {
  const d = SIDEARMS.rifle;
  const p = run.player;
  const coef = sidearmCoef('rifle', n, blade);
  const want = d.targets[sidearmTier(n)];
  const ox = p.x, oy = p.y + MUZZLE_HEIGHT, oz = p.z;
  const cx = blade ? p.x : target.x;
  const cz = blade ? p.z : target.z;
  const found = queryEnemies(run, cx, cz, blade ? BLADE.rifle.range : d.range, BUF, true);
  let k = 0;
  for (let j = 0; j < want; j++) {
    let best = -1;
    let bd = Infinity;
    for (let i = 0; i < found; i++) {
      const e = BUF[i];
      if (e === null || (e === target && !blade)) continue;
      const dd = dist2XZ(e.x, e.z, cx, cz);
      if (dd < bd) { bd = dd; best = i; }
    }
    if (best < 0) break;
    CHOSEN[k++] = BUF[best];
    BUF[best] = null;
  }
  for (let i = 0; i < found; i++) BUF[i] = null;
  if (k === 0) CHOSEN[k++] = target;
  for (let i = 0; i < k; i++) {
    const e = CHOSEN[i];
    CHOSEN[i] = null;
    pushFx(run, FX.SIDE_BEAM, ox, oy, oz, e.x, e.y + e.height * 0.5, e.z, 'rifle');
    sideHit(run, e, coef, 'rifle', 0);
  }
}

// 파편 작렬: 주 대상 자리에 반경 radius[단계]의 폭발. 폭발 반경 옵션(A10)을 곱한다.
// 칼 판(돌려베기): 노을 자리에서 반경 radius[단계] 안을 한 바퀴 벤다. 폭발 반경 옵션(A10)은 같이 곱한다.
function fireShotgun(run, target, n, blade) {
  const d = blade ? BLADE.shotgun : SIDEARMS.shotgun;
  const p = run.player;
  const coef = sidearmCoef('shotgun', n, blade);
  const r = d.radius[sidearmTier(n)] * (1 + p.stats.aoePct / 100);
  const x = blade ? p.x : target.x;
  const y = blade ? p.y + 0.8 : target.y + target.height * 0.5;
  const z = blade ? p.z : target.z;
  if (blade) pushFx(run, FX.SLASH, x, y, z, p.yaw, r, Math.PI * 2, SLASH_STYLE.WHIRL_END);
  else pushFx(run, FX.SIDE_BURST, x, y, z, r, 0, 0, 'shotgun');
  const found = queryEnemies(run, x, z, r, BUF, true);
  for (let i = 0; i < found; i++) {
    const e = BUF[i];
    BUF[i] = null;
    sideHit(run, e, coef, 'shotgun', 0);
  }
}

// 관통 섬광: 총구에서 주 대상 방향 length m 위의 모든 적. 쌓임 3부터 맞은 적이 경직(보스 제외)한다.
// 칼 판(뻗는 찌르기): 길이만 length m로 짧다. 줄기 대신 곧은 찌르기 자국을 남긴다.
function fireRail(run, target, n, blade) {
  const d = SIDEARMS.rail;
  const p = run.player;
  const coef = sidearmCoef('rail', n, blade);
  const length = blade ? BLADE.rail.length : d.length;
  const stun = d.stun[sidearmTier(n)];
  const ox = p.x, oz = p.z;
  // 칼 판은 대상 몸 가운데 높이에서 수평으로 찌른다(총구 높이에서 비스듬히 내려가면 12 m 안에서 땅으로 빠진다)
  const oy = blade ? target.y + target.height * 0.5 : p.y + MUZZLE_HEIGHT;
  let dx = target.x - ox, dy = blade ? 0 : target.y + target.height * 0.5 - oy, dz = target.z - oz;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (len < 1e-4) { dx = -msin(p.yaw); dy = 0; dz = -mcos(p.yaw); }
  else { dx /= len; dy /= len; dz /= len; }
  const buf = run.scratch.ray;
  const dist = run.scratch.rayDist;
  const found = raycastEnemies(run, ox, oy, oz, dx, dy, dz, length, buf, dist);
  pushFx(run, FX.SIDE_BEAM, ox, oy, oz, ox + dx * length, oy + dy * length, oz + dz * length, 'rail');
  if (blade) pushFx(run, FX.THRUST, p.x, p.y + 0.9, p.z, matan2(dx, dz), length, THRUST_W, null);
  const ring = n >= RAIL_RING_STACK ? 1 : 0;
  for (let i = 0; i < found; i++) {
    const e = buf[i];
    buf[i] = null;
    if (!sideHit(run, e, coef, 'rail', ring)) continue;
    if (stun > 0 && !e.isBoss && e.alive && e.stunT < stun) e.stunT = stun;
  }
}

// 연쇄 방전: 주 대상을 맞히고 radius 안의 안 맞은 가까운 적으로 jumps[단계]번 튄다.
// 칼 판(옮겨 베기): 판정은 같고 번개 대신 칼 기운으로 보인다(줄기 이름표 'rifle'이 칼 기운 그림과 소리가 된다).
function fireArc(run, target, n, blade) {
  const d = SIDEARMS.arc;
  const coef = sidearmCoef('arc', n, blade);
  const tag = blade ? 'rifle' : 'arc';
  const jumps = d.jumps[sidearmTier(n)];
  const p = run.player;
  let hn = 0;
  let cur = target;
  CHOSEN[hn++] = target;
  pushFx(run, FX.SIDE_BEAM, p.x, p.y + MUZZLE_HEIGHT, p.z, target.x, target.y + target.height * 0.5, target.z, tag);
  sideHit(run, target, coef, 'arc', 0);
  for (let j = 0; j < jumps; j++) {
    const ax = cur.x, ay = cur.y + cur.height * 0.5, az = cur.z;
    const found = queryEnemies(run, ax, az, d.radius, BUF, true);
    let best = null;
    let bd = Infinity;
    for (let i = 0; i < found; i++) {
      const e = BUF[i];
      BUF[i] = null;
      let seen = false;
      for (let k = 0; k < hn; k++) if (CHOSEN[k] === e) seen = true;
      if (seen) continue;
      const dd = dist2XZ(e.x, e.z, ax, az);
      if (dd < bd) { bd = dd; best = e; }
    }
    if (best === null) break;
    pushFx(run, FX.SIDE_BEAM, ax, ay, az, best.x, best.y + best.height * 0.5, best.z, tag);
    CHOSEN[hn++] = best;
    cur = best;
    sideHit(run, best, coef, 'arc', 0);
  }
  for (let k = 0; k < hn; k++) CHOSEN[k] = null;
}

// 이번 프레임에 쏠 수 있는 보조 무장 칸이 하나라도 있는지(쌓임이 있고 타이머가 이번 프레임에 0이 된다). 근접 인양사의 대상 찾기를 아끼는 데 쓴다.
export function sidearmReady(p, dt) {
  const t = p.sideT;
  for (let i = 0; i < IDS.length; i++) {
    if (p.stackN[IDS[i]] > 0 && t[i] <= dt) return true;
  }
  return false;
}

// 종류마다 타이머를 돌리고, 조준 대상이 있으면 준비된 종류 하나만 쏜다. 나머지는 다음 단계로 밀린다.
export function stepSidearms(run, dt, target) {
  const p = run.player;
  const t = p.sideT;
  let fired = false;
  const loaderMult = 1 / (1 + BOOSTS.loader.k * p.stackN.loader);   // 쌍발 장전기: 모든 보조 무장 주기가 줄어든다
  for (let i = 0; i < IDS.length; i++) {
    const id = IDS[i];
    const n = p.stackN[id];
    if (!(n > 0)) continue;
    if (t[i] > 0) t[i] = t[i] > dt ? t[i] - dt : 0;
    if (fired || target === null || t[i] > 0) continue;
    if (!target.alive || target.despawnT > 0) continue;
    fired = true;
    t[i] = SIDEARMS[id].period * loaderMult;
    const blade = bladeSide(run);
    if (i === 0) fireRifle(run, target, n, blade);
    else if (i === 1) fireShotgun(run, target, n, blade);
    else if (i === 2) fireRail(run, target, n, blade);
    else fireArc(run, target, n, blade);
  }
}
// @endhot
