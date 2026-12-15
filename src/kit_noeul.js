// 노을(칼잡이)의 스킬 4개와 패시브. 순수 모듈. 설계 CHARACTER_DESIGN 2.2.
// 모듈 로드 때 player.js의 SKILL_CAST, DASH_CAST와 kit_core.js의 PASSIVE_STEP에 자기 함수를 넣는다.
// 근접 기본 공격(베기, 찌르기)은 kit_core.js가 맡는다. 이 파일은 스킬과 패시브만 둔다.
// 전체가 @hot 구역이다(kit_core.js 머리 글과 같은 규칙).
import { KIND, FX, ENEMY_CAP, SLASH_STYLE } from './constants.js';
import { CHARACTERS } from './kits.js';
import { SKILL_DEFS } from './skilldefs.js';
import { dist2XZ } from './mathx.js';
import { pushFx } from './state.js';
import {
  SKILL_CAST, DASH_CAST, skillReady, spendSkill, emitSkill, startDashWith, aimPoint2, refillAirJump, riseDash,
} from './player.js';
import { playerHit, explode, healPlayer, lineOfSight } from './combat.js';
import {
  PASSIVE_STEP, facingOf, collectCircle, collectSegment, markEnemy, aerialTarget,
} from './kit_core.js';

const LIST = new Array(48).fill(null);          // alloc-ok: 모듈 범위 목록. 판정 대상 담기
const FACE = { x: 0, z: 0 };                    // alloc-ok: 바라보는 방향 출력
const AIMP = { x: 0, y: 0, z: 0 };              // alloc-ok: aimPoint2 출력
const NOEUL = CHARACTERS.noeul;
const AER = { h: 0, rise: 0 };                  // alloc-ok: aerialTarget 출력
// 공중 적을 향한 돌진(WEAPON_CLASS_DESIGN 3.4). 돌진 방향 둘레 반각 30도 원뿔 안에서 1 m 넘게 뜬 적을 찾고, 오르는 각은 60도까지다
const AERIAL_COS = Math.cos(30 * Math.PI / 180);
const AERIAL_TAN = Math.tan(60 * Math.PI / 180);
const AERIAL_MIN_AIR = 1;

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

// 막 시작한 돌진(거리 dist, 시간 time)을 방향 (fx, fz) 원뿔 안의 공중 적 쪽으로 기울인다. 적까지 수평으로 가는 동안 솟고 남은 길은 수평이다.
// 오르는 각은 60도까지, 높이는 이단 점프 상한까지다(riseDash). 공중 적이 없으면 수평 그대로다. 솟은 높이를 돌려준다.
function aimAerial(run, fx, fz, dist, time) {
  if (aerialTarget(run, fx, fz, dist, AERIAL_COS, AERIAL_MIN_AIR, AER) === null) return 0;
  const h = AER.h < dist ? AER.h : dist;
  let rise = AER.rise;
  if (rise > h * AERIAL_TAN) rise = h * AERIAL_TAN;
  return riseDash(run, rise, time * h / dist);
}

// 다 달린 순간 바로 베도록 공격 대기를 줄이고, 다음 베기를 3타(내려 베기)로 만든다(가르기와 스침이 함께 쓴다).
function readyFinisher(p, time) {
  if (p.fireT > time) p.fireT = time;
  p.comboN = 2;
  p.comboT = 0;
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
  pushFx(run, FX.SLASH, sx + fx * D.reach * 0.5, p.y + 0.9, sz + fz * D.reach * 0.5, Math.atan2(fx, fz), D.reach * 0.55, 2.2, SLASH_STYLE.CLEAVE);
  pushFx(run, FX.KIT_BEAM, sx, p.y + 1, sz, ex, p.y + 1, ez, null);
  startDashWith(run, fx, fz, D.reach, D.time, D.invuln, false);   // 가르기는 이동기가 아니다(잔상 카드와 onDash 없음)
  aimAerial(run, fx, fz, D.reach, D.time);
  readyFinisher(p, D.time);
  refillAirJump(run);   // 공중에서 가르면 이단 점프를 되찾는다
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

// 칼춤: dur초 동안 무적으로 tick초마다 주변을 베고(hits번), 끝날 때 더 넓게 한 번 크게 베며 표식을 붙인다. 움직일 수 있다.
// 칸 뜻: kitT[0] 남은 시간, kitN[0] 벤 횟수. blockN은 그동안 무적으로 막은 공격 수다(하나마다 마무리 피해 +blockPct%, 최대 blockMax개).
function useWhirl(run, mode, u, v) {
  const p = run.player;
  if (!skillReady(p, 'whirl')) return;
  const D = SKILL_DEFS.whirl;
  spendSkill(p, 'whirl');
  p.kitT[0] = D.dur;
  p.kitN[0] = 0;
  p.blockN = 0;
  if (p.invulnT < D.dur) p.invulnT = D.dur;
  pushFx(run, FX.KIT_RING, p.x, p.y + 0.2, p.z, D.radius, 1, 0, null);
  emitSkill(run, 'whirl', null, D.procCoef, p.x, p.y, p.z);
}

// 칼춤 한 번 베기: 주변 적에게 피해, 적 위에 X자 자국
function whirlTick(run, D, k) {
  const p = run.player;
  const r = D.radius * (1 + p.stats.aoePct / 100);
  const n = collectCircle(run, p.x, p.z, r, LIST);
  for (let i = 0; i < n; i++) {
    const e = LIST[i];
    LIST[i] = null;
    if (!e.alive) continue;
    pushFx(run, FX.CUT_X, e.x, e.y + e.height * 0.55, e.z, Math.atan2(e.x - p.x, e.z - p.z) + k * 0.9, 0, 0, null);
    playerHit(run, e, D.coef, KIND.SKILL, D.procCoef, 0);
  }
}

// 칼춤 마무리: 넓게 한 바퀴 베고 표식을 붙인다. 막은 공격이 많을수록 세다.
function whirlEnd(run, D) {
  const p = run.player;
  const r = D.endRadius * (1 + p.stats.aoePct / 100);
  const blocks = p.blockN < D.blockMax ? p.blockN : D.blockMax;
  const coef = D.endCoef * (1 + blocks * D.blockPct / 100);
  const n = collectCircle(run, p.x, p.z, r, LIST);
  let hits = 0;
  for (let i = 0; i < n; i++) {
    const e = LIST[i];
    LIST[i] = null;
    if (!e.alive) continue;
    hits++;
    pushFx(run, FX.CUT_X, e.x, e.y + e.height * 0.55, e.z, Math.atan2(e.x - p.x, e.z - p.z), 1, 0, null);
    playerHit(run, e, coef, KIND.SKILL, D.procCoef, 0);
    markEnemy(e, D.mark);
  }
  pushFx(run, FX.SLASH, p.x, p.y + 0.8, p.z, p.yaw, r, Math.PI * 2, SLASH_STYLE.WHIRL_END + 8 * (hits > 15 ? 15 : hits));
  pushFx(run, FX.KIT_RING, p.x, p.y + 0.15, p.z, r, 1, 0, null);
  p.blockN = 0;
}

// 스침: 드래그한 방향(탭이면 조이스틱 방향, 조이스틱을 밀지 않았으면 조준 대상 쪽)으로 짧게 움직인다. 지나친 적(폭 1.5 m)에게 표식을 붙인다.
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
  aimAerial(run, dirX, dirZ, D.dist, D.time);
  readyFinisher(p, D.time);
  refillAirJump(run);   // 공중에서 스치면 이단 점프를 되찾는다
}

// 패시브 맞붙기: 5 m 안에 적이 있으면 받는 피해가 줄어든다. 표식 붙은 적에게 기본 공격 치명타 확률이 오른다.
// 칼춤이 도는 동안의 베기와 무적 유지도 여기서 한다. 처치 때 회복은 kit_core의 근접 공격이 한다.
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
    const D = SKILL_DEFS.whirl;
    p.kitT[0] = p.kitT[0] > dt ? p.kitT[0] - dt : 0;
    if (p.invulnT < p.kitT[0]) p.invulnT = p.kitT[0];   // 불사 심지 등이 무적을 짧게 덮어써도 칼춤 끝까지 무적이다
    const done = D.dur - p.kitT[0] + 1e-6;
    while (p.kitN[0] < D.hits && done >= (p.kitN[0] + 1) * D.tick) {
      p.kitN[0]++;
      whirlTick(run, D, p.kitN[0]);
    }
    if (p.kitT[0] <= 0) whirlEnd(run, D);
  }
}
// @endhot

SKILL_CAST.cleave = useCleave; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.burst = useBurst; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.whirl = useWhirl; // alloc-ok: 모듈 로드 때 한 번
DASH_CAST.flit = useFlit; // alloc-ok: 모듈 로드 때 한 번
PASSIVE_STEP.noeul = passiveNoeul; // alloc-ok: 모듈 로드 때 한 번
