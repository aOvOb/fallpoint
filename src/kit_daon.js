// 다온(반디 몰이꾼)의 스킬 4개와 패시브. 순수 모듈. 설계 CHARACTER_DESIGN 2.6.
// 모듈 로드 때 player.js의 SKILL_CAST, DASH_CAST와 kit_core.js의 PASSIVE_STEP에 자기 함수를 넣는다.
// 반디(SEEKER)와 등지(NEST)와 지킴 고리의 피해(AREA)는 kit_core.js가 갱신하는 놓는 것이다.
// 전체가 @hot 구역이다(kit_core.js 머리 글과 같은 규칙).
import { FX, DEPLOY, PLAY_HALF } from './constants.js';
import { CHARACTERS } from './kits.js';
import { SKILL_DEFS } from './skilldefs.js';
import { pushFx } from './state.js';
import { steepAt, heightAt } from './terrain.js';
import {
  SKILL_CAST, DASH_CAST, skillReady, spendSkill, emitSkill, startDashWith, aimPoint2,
} from './player.js';
import { PASSIVE_STEP, facingOf, placeDeploy, spawnSeeker, collectCircle } from './kit_core.js';

const FACE = { x: 0, z: 0 };                    // alloc-ok: 바라보는 방향 출력
const AIMP = { x: 0, y: 0, z: 0 };              // alloc-ok: aimPoint2 출력
const LIST = new Array(48).fill(null);          // alloc-ok: 모듈 범위 목록. 반디 대상 고르기
const DAON = CHARACTERS.daon;
const TICK_EPS = 1e-6;
const SEEK_FIND = 22;                           // 반디가 대상을 찾는 거리
const AIM_PICK = 8;                             // 끌어서 시전할 때 드래그한 자리에서 대상을 고르는 거리
const BROOD_BACKLOG = 25;                       // 처치 수가 이만큼 넘게 밀려 있으면 밀린 만큼은 버린다

function groundAt(run, x, z) {
  return run.layout ? heightAt(run.layout, x, z) : 0;
}

// @hot
// 달려드는 반디 하나를 플레이어 주변에서 내보낸다. aimed가 참이면 (ax, az) 주변에서 가장 가까운 적을 대상으로 삼는다.
function launchSeeker(run, coef, aimed, ax, az) {
  const p = run.player;
  const D = SKILL_DEFS.seekers;
  const d = spawnSeeker(run, p.x, p.y + D.hoverH, p.z, coef, D.radius, D.speed, D.hoverH, D.life, SEEK_FIND);
  if (d === null || !aimed) return;
  const n = collectCircle(run, ax, az, AIM_PICK, LIST);
  let best = null;
  let bestD = Infinity;
  for (let i = 0; i < n; i++) {
    const e = LIST[i];
    LIST[i] = null;
    const dx = e.x - ax;
    const dz = e.z - az;
    const dd = dx * dx + dz * dz;
    if (dd < bestD) { bestD = dd; best = e; }
  }
  if (best !== null) d.target = best;
}

// 달려드는 반디: 4마리를 0.15초 간격으로 내보낸다. 끌어서 쓰면 그 자리 주변의 적부터 고른다.
// kitN[0] 남은 마리 수, kitN[1] 드래그한 자리를 쓰는지, kitT[1] 다음 반디까지, kitT[2], kitT[3] 드래그한 자리.
function useSeekers(run, mode, u, v) {
  const p = run.player;
  if (!skillReady(p, 'seekers')) return;
  const D = SKILL_DEFS.seekers;
  spendSkill(p, 'seekers');
  p.kitN[0] = D.count;
  p.kitT[1] = 0;
  if (mode > 0) {
    aimPoint2(run, 0, mode, u, v, AIMP);
    p.kitN[1] = 1; p.kitT[2] = AIMP.x; p.kitT[3] = AIMP.z;
  } else p.kitN[1] = 0;
  emitSkill(run, 'seekers', null, D.procCoef, p.x, p.y, p.z);
}

// 등지: 드래그한 자리(자동이면 대상 쪽)에 15초 동안 2.5초마다 반디 1마리(120%). 바닥에 1개만.
function useNest(run, mode, u, v) {
  const p = run.player;
  if (!skillReady(p, 'nest')) return;
  const D = SKILL_DEFS.nest;
  const S = SKILL_DEFS.seekers;
  let tx;
  let tz;
  if (mode > 0) {
    aimPoint2(run, 1, mode, u, v, AIMP);
    tx = AIMP.x; tz = AIMP.z;
  } else if (p.target !== null) {
    tx = p.target.x; tz = p.target.z;
  } else {
    facingOf(run, FACE);
    tx = p.x + FACE.x * 6; tz = p.z + FACE.z * 6;
  }
  const dx = tx - p.x;
  const dz = tz - p.z;
  const l = Math.sqrt(dx * dx + dz * dz);
  const lim = l > D.aimRange * 0.6 && mode === 0 ? D.aimRange * 0.6 : D.aimRange;   // 자동일 때는 대상 앞쪽에 놓는다
  if (l > lim) { tx = p.x + dx / l * lim; tz = p.z + dz / l * lim; }
  if (tx > PLAY_HALF) tx = PLAY_HALF; else if (tx < -PLAY_HALF) tx = -PLAY_HALF;
  if (tz > PLAY_HALF) tz = PLAY_HALF; else if (tz < -PLAY_HALF) tz = -PLAY_HALF;
  if (run.layout && steepAt(run.layout, tx, tz)) { tx = p.x; tz = p.z; }
  spendSkill(p, 'nest');
  const d = placeDeploy(run, DEPLOY.NEST, D.max, false);
  d.x = tx; d.z = tz; d.y = groundAt(run, tx, tz);
  d.t = D.life; d.period = D.period; d.tickT = D.period;
  d.coef = D.coef * (p.stats.uniques.L4 ? 1.4 : 1); d.radius = S.radius; d.speed = S.speed; d.range = S.hoverH;
  pushFx(run, FX.KIT_RING, d.x, d.y + 0.2, d.z, 1.6, 0, 0, null);
  emitSkill(run, 'nest', null, S.procCoef, d.x, d.y, d.z);
}

// 지킴 고리: 5초 동안 3 m 안의 적에게 1초마다 120%(따라다니는 범위형), 2.5 m 안으로 들어온 적 탄을 8발까지 지운다.
// kitT[4] 남은 시간, kitN[2] 지운 탄 수.
function useWard(run, mode, u, v) {
  const p = run.player;
  if (!skillReady(p, 'ward')) return;
  const D = SKILL_DEFS.ward;
  spendSkill(p, 'ward');
  const d = placeDeploy(run, DEPLOY.AREA, 1, false);
  d.follow = true;
  d.x = p.x; d.y = p.y; d.z = p.z;
  d.t = D.dur; d.period = D.period; d.tickT = D.period;
  d.coef = D.coef; d.radius = D.radius; d.procCoef = D.procCoef;
  p.kitT[4] = D.dur;
  p.kitN[2] = 0;
  pushFx(run, FX.KIT_RING, p.x, p.y + 0.2, p.z, D.radius, 1, 0, null);
  emitSkill(run, 'ward', null, D.procCoef, p.x, p.y, p.z);
}

// 실려 가기: 조이스틱 방향으로 9 m를 0.45초에 움직인다. 0.3초 무적.
function useLift(run, dirX, dirZ) {
  const p = run.player;
  if (!skillReady(p, 'lift')) return;
  const D = SKILL_DEFS.lift;
  spendSkill(p, 'lift');
  pushFx(run, FX.KIT_RING, p.x, p.y + 0.2, p.z, 1.8, 1, 0, null);
  startDashWith(run, dirX, dirZ, D.dist, D.time, D.invuln);
}

// 패시브 불어나는 떼: 적을 5마리 처치할 때마다 달려드는 반디 1마리(100%)가 저절로 나간다.
// 지킴 고리 중이면 탄 지우기와 시간 줄이기를, 달려드는 반디가 남았으면 내보내기를 이어 간다. kitT[0]은 센 처치 수.
function passiveDaon(run, dt) {
  const p = run.player;
  const P = DAON.passive.p;
  const kills = run.totalKills;
  if (p.kitT[0] > kills) p.kitT[0] = kills;
  if (kills - p.kitT[0] > BROOD_BACKLOG) p.kitT[0] = kills - BROOD_BACKLOG;
  while (kills - p.kitT[0] >= P.kills) {
    p.kitT[0] += P.kills;
    launchSeeker(run, P.coef, false, 0, 0);
  }
  if (p.kitN[0] > 0) {
    const D = SKILL_DEFS.seekers;
    p.kitT[1] -= dt;
    if (p.kitT[1] <= TICK_EPS) {
      launchSeeker(run, D.coef, p.kitN[1] > 0, p.kitT[2], p.kitT[3]);
      p.kitN[0]--;
      p.kitT[1] += D.gap;
    }
  }
  if (p.kitT[4] > 0) {
    const W = SKILL_DEFS.ward;
    p.kitT[4] = p.kitT[4] > dt ? p.kitT[4] - dt : 0;
    const shots = run.enemyShots;
    const r = W.clear + 0.4;
    for (let i = 0; i < shots.length && p.kitN[2] < W.clearMax; i++) {
      const s = shots[i];
      if (!s.active) continue;
      const dx = s.x - p.x;
      const dy = s.y - (p.y + 1);
      const dz = s.z - p.z;
      if (dx * dx + dy * dy + dz * dz > r * r) continue;
      s.active = false;
      p.kitN[2]++;
      pushFx(run, FX.KIT_RING, s.x, s.y, s.z, 0.6, 1, 0, null);
    }
  }
}
// @endhot

SKILL_CAST.seekers = useSeekers; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.nest = useNest; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.ward = useWard; // alloc-ok: 모듈 로드 때 한 번
DASH_CAST.lift = useLift; // alloc-ok: 모듈 로드 때 한 번
PASSIVE_STEP.daon = passiveDaon; // alloc-ok: 모듈 로드 때 한 번
