// 노을(칼잡이)의 스킬 4개와 패시브. 순수 모듈. 설계 CHARACTER_DESIGN 2.2.
// 모듈 로드 때 player.js의 SKILL_CAST, DASH_CAST와 kit_core.js의 PASSIVE_STEP에 자기 함수를 넣는다.
// 근접 기본 공격(베기, 찌르기)은 kit_core.js가 맡는다. 이 파일은 스킬과 패시브만 둔다.
// 전체가 @hot 구역이다(kit_core.js 머리 글과 같은 규칙).
import { KIND, FX, DEPLOY, ENEMY_CAP } from './constants.js';
import { CHARACTERS } from './kits.js';
import { SKILL_DEFS } from './skilldefs.js';
import { dist2XZ } from './mathx.js';
import { pushFx } from './state.js';
import {
  SKILL_CAST, DASH_CAST, skillReady, spendSkill, emitSkill, startDashWith, aimPoint2,
} from './player.js';
import { playerHit, explode, healPlayer, lineOfSight } from './combat.js';
import {
  PASSIVE_STEP, facingOf, collectCircle, collectSegment, markEnemy, placeDeploy,
} from './kit_core.js';

const LIST = new Array(48).fill(null);          // alloc-ok: 모듈 범위 목록. 판정 대상 담기
const FACE = { x: 0, z: 0 };                    // alloc-ok: 바라보는 방향 출력
const AIMP = { x: 0, y: 0, z: 0 };              // alloc-ok: aimPoint2 출력
const NOEUL = CHARACTERS.noeul;

// @hot
// 시전 방향을 FACE에 쓴다. 끌어서 시전(mode 1, 2)이면 드래그한 쪽, 아니면 조준 대상 쪽이나 몸이 향한 쪽이다.
function castDirection(run, mode, u, v) {
  const p = run.player;
  if (mode > 0) {
    aimPoint2(run, 0, mode, u, v, AIMP);
    const dx = AIMP.x - p.x;
    const dz = AIMP.z - p.z;
    const l = Math.sqrt(dx * dx + dz * dz);
    if (l > 1e-3) { FACE.x = dx / l; FACE.z = dz / l; return; }
  }
  facingOf(run, FACE);
}

// 가르기: 드래그한 방향으로 내달리며 길 위 폭 2 m 안의 적을 베고 표식을 붙인다. 달리는 동안 잠깐 무적이다.
function useCleave(run, mode, u, v) {
  const p = run.player;
  if (!skillReady(p, 'cleave') || p.diveDur > 0 || p.flightDur > 0 || p.dashT > 0) return;
  const D = SKILL_DEFS.cleave;
  castDirection(run, mode, u, v);
  const fx = FACE.x;
  const fz = FACE.z;
  const sx = p.x;
  const sz = p.z;
  const ex = sx + fx * D.reach;
  const ez = sz + fz * D.reach;
  spendSkill(p, 'cleave');
  const n = collectSegment(run, sx, sz, ex, ez, D.width * 0.5, LIST);
  for (let i = 0; i < n; i++) {
    const e = LIST[i];
    LIST[i] = null;
    if (!e.alive) continue;
    if (!lineOfSight(run, sx, p.y + 1, sz, e.x, e.y + e.height * 0.5, e.z)) continue;   // 벽 뒤의 적은 베지 못한다
    playerHit(run, e, D.coef, KIND.SKILL, D.procCoef, 0);
    markEnemy(e, D.mark);
  }
  pushFx(run, FX.SLASH, sx + fx * D.reach * 0.5, p.y + 0.9, sz + fz * D.reach * 0.5, Math.atan2(fx, fz), D.reach * 0.55, 2.2, null);
  pushFx(run, FX.KIT_BEAM, sx, p.y + 1, sz, ex, p.y + 1, ez, null);
  startDashWith(run, fx, fz, D.reach, D.time, D.invuln, false);   // 가르기는 이동기가 아니다(잔상 카드와 onDash 없음)
  emitSkill(run, 'cleave', null, D.procCoef, ex, p.y, ez);
}

// 표식 터뜨리기: 20 m 안의 표식 붙은 적을 모두 터뜨리고 체력을 되찾는다. 표식이 없으면 주변을 벤다.
function useBurst(run, mode, u, v) {
  const p = run.player;
  if (!skillReady(p, 'burst')) return;
  const D = SKILL_DEFS.burst;
  const st = p.stats;
  const mult = st.uniques.L4 ? 1.4 : 1;   // L4(별지기의 눈)의 새 인양사 효과: B칸 스킬 피해 +40%
  spendSkill(p, 'burst');
  let n = collectCircle(run, p.x, p.z, D.range, LIST);
  let m = 0;
  for (let i = 0; i < n; i++) {
    if (LIST[i].markT > 0) LIST[m++] = LIST[i];
  }
  for (let i = m; i < n; i++) LIST[i] = null;
  n = m;
  if (n > 0) {
    for (let i = 0; i < n; i++) {
      const e = LIST[i];
      LIST[i] = null;
      if (!e.alive) continue;
      pushFx(run, FX.KIT_BEAM, e.x, e.y + e.height * 0.5, e.z, p.x, p.y + 1, p.z, null);
      pushFx(run, FX.MARK_POP, e.x, e.y + e.height * 0.5, e.z, 0, 0, 0, null);
      e.markT = 0;
      playerHit(run, e, D.coef * mult, KIND.SKILL, D.procCoef, 0);
    }
    let pct = n * D.healPct;
    if (pct > D.healMaxPct) pct = D.healMaxPct;
    healPlayer(run, st.maxHp * pct / 100);
  } else {
    pushFx(run, FX.KIT_RING, p.x, p.y + 0.2, p.z, D.fallbackRadius * (1 + st.aoePct / 100), 1, 0, null);
    explode(run, p.x, p.y + 0.5, p.z, D.fallbackRadius, D.fallbackCoef * mult, KIND.SKILL, D.procCoef, 0, 0);
  }
  emitSkill(run, 'burst', null, D.procCoef, p.x, p.y, p.z);
}

// 칼춤: 1.6초 동안 0.2초마다 주변을 벤다. 움직일 수 있고 그동안 받는 피해가 줄어든다(패시브 갱신이 읽는다).
function useWhirl(run, mode, u, v) {
  const p = run.player;
  if (!skillReady(p, 'whirl')) return;
  const D = SKILL_DEFS.whirl;
  spendSkill(p, 'whirl');
  const d = placeDeploy(run, DEPLOY.AREA, 1, false);
  d.follow = true;
  d.x = p.x; d.y = p.y; d.z = p.z;
  d.t = D.dur; d.period = D.tick; d.tickT = D.tick;
  d.coef = D.coef; d.radius = D.radius; d.procCoef = D.procCoef;
  p.kitT[0] = D.dur;
  pushFx(run, FX.KIT_RING, p.x, p.y + 0.2, p.z, D.radius, 1, 0, null);
  emitSkill(run, 'whirl', null, D.procCoef, p.x, p.y, p.z);
}

// 스침: 조이스틱 방향으로 짧게 움직인다. 지나친 적(폭 1.5 m)에게 표식을 붙인다.
function useFlit(run, dirX, dirZ) {
  const p = run.player;
  if (!skillReady(p, 'flit')) return;
  const D = SKILL_DEFS.flit;
  spendSkill(p, 'flit');
  const sx = p.x;
  const sz = p.z;
  const n = collectSegment(run, sx, sz, sx + dirX * D.dist, sz + dirZ * D.dist, D.width * 0.5, LIST);
  for (let i = 0; i < n; i++) {
    markEnemy(LIST[i], D.mark);
    LIST[i] = null;
  }
  pushFx(run, FX.KIT_BEAM, sx, p.y + 1, sz, sx + dirX * D.dist, p.y + 1, sz + dirZ * D.dist, null);
  startDashWith(run, dirX, dirZ, D.dist, D.time, D.invuln);
}

// 패시브 맞붙기: 5 m 안에 적이 있으면 받는 피해가 줄어든다. 표식 붙은 적에게 기본 공격 치명타 확률이 오른다.
// 칼춤이 도는 동안은 받는 피해가 더 줄어든다. 처치 때 회복은 kit_core의 근접 공격이 한다.
function passiveNoeul(run, dt) {
  const p = run.player;
  const P = NOEUL.passive.p;
  const r2 = P.radius * P.radius;
  let near = false;
  for (let i = 0; i <= ENEMY_CAP && !near; i++) {
    const e = i < ENEMY_CAP ? run.enemies[i] : run.boss;
    if (e.alive && e.despawnT <= 0 && dist2XZ(e.x, e.z, p.x, p.z) <= r2) near = true;
  }
  if (near) p.kitDmgTaken *= 1 - P.dmgTakenPct / 100;
  p.kitMarkCrit = P.markCrit;
  if (p.kitT[0] > 0) {
    p.kitT[0] = p.kitT[0] > dt ? p.kitT[0] - dt : 0;
    p.kitDmgTaken *= 1 - SKILL_DEFS.whirl.dmgTakenPct / 100;
  }
}
// @endhot

SKILL_CAST.cleave = useCleave; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.burst = useBurst; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.whirl = useWhirl; // alloc-ok: 모듈 로드 때 한 번
DASH_CAST.flit = useFlit; // alloc-ok: 모듈 로드 때 한 번
PASSIVE_STEP.noeul = passiveNoeul; // alloc-ok: 모듈 로드 때 한 번
