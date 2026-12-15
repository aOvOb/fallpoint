// 보조 무장 4종(갈래탄, 파편 작렬, 관통 섬광, 연쇄 방전). 순수 모듈. 무기 스킬 설계 2장.
// 종류마다 자기 주기로 자동 발사한다. 조준 대상이 있을 때만 쏘고, 시뮬레이션 한 단계에 최대 1종만 쏜다.
// 피해는 발동 효과(KIND.PROC)라 onHit을 부르지 않는다. 처치하면 onKill은 나간다. 아래 함수는 할당하지 않는다.
import { KIND, FX, MUZZLE_HEIGHT } from './constants.js';
import { SIDEARMS, SIDEARM_TUNE, STACK_STEPS, BOOSTS } from './data.js';
import { dist2XZ } from './mathx.js';
import { pushFx } from './state.js';
import { queryEnemies, raycastEnemies, playerHit, NO_HIT_FX } from './combat.js';

const IDS = Object.keys(SIDEARMS);   // 칸 순서가 run.player.sideT 번호다
const BUF_LEN = 48;
const BUF = new Array(BUF_LEN).fill(null);   // 대상 목록 버퍼(갈래탄, 파편 작렬, 연쇄 방전이 차례로 쓴다)
const CHOSEN = [null, null, null, null, null, null];   // 갈래탄 대상과 연쇄 방전이 이미 맞힌 적(최대 5)
const RAIL_RING_STACK = STACK_STEPS[0];   // 관통 섬광은 이 쌓임부터 맞은 적 위에 흰 고리를 낸다

// 쌓임 n의 단계 번호. n 3 이상이면 1, 6 이상이면 2.
export function sidearmTier(n) {
  return n >= STACK_STEPS[1] ? 2 : n >= STACK_STEPS[0] ? 1 : 0;
}

// 계수 c1 x coefMult x (1 + perStack x (n - 1))
export function sidearmCoef(id, n) {
  return SIDEARMS[id].c1 * SIDEARM_TUNE.coefMult * (1 + SIDEARM_TUNE.perStack * (n - 1));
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
function fireRifle(run, target, n) {
  const d = SIDEARMS.rifle;
  const p = run.player;
  const coef = sidearmCoef('rifle', n);
  const want = d.targets[sidearmTier(n)];
  const ox = p.x, oy = p.y + MUZZLE_HEIGHT, oz = p.z;
  const found = queryEnemies(run, target.x, target.z, d.range, BUF, true);
  let k = 0;
  for (let j = 0; j < want; j++) {
    let best = -1;
    let bd = Infinity;
    for (let i = 0; i < found; i++) {
      const e = BUF[i];
      if (e === null || e === target) continue;
      const dd = dist2XZ(e.x, e.z, target.x, target.z);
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
function fireShotgun(run, target, n) {
  const d = SIDEARMS.shotgun;
  const coef = sidearmCoef('shotgun', n);
  const r = d.radius[sidearmTier(n)] * (1 + run.player.stats.aoePct / 100);
  const x = target.x, y = target.y + target.height * 0.5, z = target.z;
  pushFx(run, FX.SIDE_BURST, x, y, z, r, 0, 0, 'shotgun');
  const found = queryEnemies(run, x, z, r, BUF, true);
  for (let i = 0; i < found; i++) {
    const e = BUF[i];
    BUF[i] = null;
    sideHit(run, e, coef, 'shotgun', 0);
  }
}

// 관통 섬광: 총구에서 주 대상 방향 length m 위의 모든 적. 쌓임 3부터 맞은 적이 경직(보스 제외)한다.
function fireRail(run, target, n) {
  const d = SIDEARMS.rail;
  const p = run.player;
  const coef = sidearmCoef('rail', n);
  const stun = d.stun[sidearmTier(n)];
  const ox = p.x, oy = p.y + MUZZLE_HEIGHT, oz = p.z;
  let dx = target.x - ox, dy = target.y + target.height * 0.5 - oy, dz = target.z - oz;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (len < 1e-4) { dx = -Math.sin(p.yaw); dy = 0; dz = -Math.cos(p.yaw); }
  else { dx /= len; dy /= len; dz /= len; }
  const buf = run.scratch.ray;
  const dist = run.scratch.rayDist;
  const found = raycastEnemies(run, ox, oy, oz, dx, dy, dz, d.length, buf, dist);
  pushFx(run, FX.SIDE_BEAM, ox, oy, oz, ox + dx * d.length, oy + dy * d.length, oz + dz * d.length, 'rail');
  const ring = n >= RAIL_RING_STACK ? 1 : 0;
  for (let i = 0; i < found; i++) {
    const e = buf[i];
    buf[i] = null;
    if (!sideHit(run, e, coef, 'rail', ring)) continue;
    if (stun > 0 && !e.isBoss && e.alive && e.stunT < stun) e.stunT = stun;
  }
}

// 연쇄 방전: 주 대상을 맞히고 radius 안의 안 맞은 가까운 적으로 jumps[단계]번 튄다.
function fireArc(run, target, n) {
  const d = SIDEARMS.arc;
  const coef = sidearmCoef('arc', n);
  const jumps = d.jumps[sidearmTier(n)];
  const p = run.player;
  let hn = 0;
  let cur = target;
  CHOSEN[hn++] = target;
  pushFx(run, FX.SIDE_BEAM, p.x, p.y + MUZZLE_HEIGHT, p.z, target.x, target.y + target.height * 0.5, target.z, 'arc');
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
    pushFx(run, FX.SIDE_BEAM, ax, ay, az, best.x, best.y + best.height * 0.5, best.z, 'arc');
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
    if (i === 0) fireRifle(run, target, n);
    else if (i === 1) fireShotgun(run, target, n);
    else if (i === 2) fireRail(run, target, n);
    else fireArc(run, target, n);
  }
}
// @endhot
