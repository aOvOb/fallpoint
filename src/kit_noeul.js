// 노을(칼잡이)의 스킬 4개와 패시브. 순수 모듈. 설계 CHARACTER_DESIGN 2.2.
// 모듈 로드 때 player.js의 SKILL_CAST, DASH_CAST와 kit_core.js의 PASSIVE_STEP에 자기 함수를 넣는다.
// 근접 기본 공격(베기, 찌르기)은 kit_core.js가 맡는다. 이 파일은 스킬과 패시브만 둔다.
// 전체가 @hot 구역이다(kit_core.js 머리 글과 같은 규칙).
import { KIND, FX, ENEMY_CAP, SLASH_STYLE, PLAY_HALF, PLAYER_RADIUS } from './constants.js';
import { CHARACTERS } from './kits.js';
import { SKILL_DEFS } from './skilldefs.js';
import { dist2XZ, matan2 } from './mathx.js';
import { pushFx } from './state.js';
import {
  SKILL_CAST, DASH_CAST, AIR_JUMP_HOOK, skillReady, spendSkill, emitSkill, startDashWith, aimPoint2, refillAirJump, riseDash,
} from './player.js';
import { playerHit, explode, healPlayer, lineOfSight } from './combat.js';
import { heightAt, steepAt, resolveCollision } from './terrain.js';
import { dcos, dtan } from './dmath.js';
import {
  PASSIVE_STEP, facingOf, collectCircle, collectSegment, markEnemy, aerialTarget, setDmgMult,
} from './kit_core.js';

const LIST = new Array(48).fill(null);          // alloc-ok: 모듈 범위 목록. 판정 대상 담기
const BURST = new Array(48).fill(null);         // alloc-ok: 모듈 범위 목록. 이번에 터진 적 담기(연쇄 낙인)
const FACE = { x: 0, z: 0 };                    // alloc-ok: 바라보는 방향 출력
const AIMP = { x: 0, y: 0, z: 0 };              // alloc-ok: aimPoint2 출력
const NOEUL = CHARACTERS.noeul;
const AER = { h: 0, rise: 0 };                  // alloc-ok: aerialTarget 출력
// 공중 적을 향한 돌진(WEAPON_CLASS_DESIGN 3.4). 돌진 방향 둘레 반각 30도 원뿔 안에서 1 m 넘게 뜬 적을 찾고, 오르는 각은 60도까지다
const AERIAL_COS = dcos(30 * Math.PI / 180);
const AERIAL_TAN = dtan(60 * Math.PI / 180);
const AERIAL_MIN_AIR = 1;
// 번개 칼춤(SET_SKILL_DESIGN 2.3)
const FL = SKILL_DEFS.flurry;
const FL_DUR = FL.hits * FL.gap;                // 옮겨 다니며 베는 시간(0.8초)
const FL_NONE = '가까운 적이 없습니다';
const FL_TOAST = 0.8;                           // 알림을 보이는 시간(초)
const COL = { x: 0, z: 0 };                     // alloc-ok: resolveCollision 출력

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
// 되베기(변형, id 'recut')는 같은 달리기에 돌아오는 칼빛을 더한다. 둘이 이 함수를 같이 쓴다
function useCleave(run, mode, u, v) {
  cleaveCast(run, mode, u, v, 'cleave');
}

function useRecut(run, mode, u, v) {
  cleaveCast(run, mode, u, v, 'recut');
}

function cleaveCast(run, mode, u, v, id) {
  const p = run.player;
  if (!skillReady(p, id) || p.diveDur > 0 || p.flightDur > 0 || p.dashT > 0) return;
  const D = SKILL_DEFS[id];
  const mult = setDmgMult(p, id);
  castDirection(run, mode, u, v);
  const fx = FACE.x;
  const fz = FACE.z;
  const sx = p.x;
  const sz = p.z;
  const ex = sx + fx * D.reach;
  const ez = sz + fz * D.reach;
  spendSkill(p, id);
  const n = collectSegment(run, sx, sz, ex, ez, D.width * 0.5, LIST);
  for (let i = 0; i < n; i++) {
    const e = LIST[i];
    LIST[i] = null;
    if (!e.alive) continue;
    if (!lineOfSight(run, sx, p.y + 1, sz, e.x, e.y + e.height * 0.5, e.z)) continue;   // 벽 뒤의 적은 베지 못한다
    playerHit(run, e, D.coef * mult, KIND.SKILL, D.procCoef, 0);
    markEnemy(e, D.mark);
  }
  if (id === 'recut') {
    // 돌아오는 칼빛: backDelay초 뒤 도착한 자리에서 시작한 자리까지 같은 길을 되짚는다(난수 없음)
    const nt = p.noeulT;
    nt[0] = D.backDelay; nt[1] = sx; nt[2] = sz; nt[3] = ex; nt[4] = ez;
  }
  pushFx(run, FX.SLASH, sx + fx * D.reach * 0.5, p.y + 0.9, sz + fz * D.reach * 0.5, matan2(fx, fz), D.reach * 0.55, 2.2, SLASH_STYLE.CLEAVE);
  pushFx(run, FX.KIT_BEAM, sx, p.y + 1, sz, ex, p.y + 1, ez, null);
  startDashWith(run, fx, fz, D.reach, D.time, D.invuln, false);   // 가르기는 이동기가 아니다(잔상 카드와 onDash 없음)
  aimAerial(run, fx, fz, D.reach, D.time);
  readyFinisher(p, D.time);
  refillAirJump(run);   // 공중에서 가르면 이단 점프를 되찾는다
  emitSkill(run, id, null, D.procCoef, ex, p.y, ez);
}

// 되베기의 돌아오는 칼빛: 도착한 자리(끝)에서 시작한 자리까지 길 위 폭 안의 적을 다시 벤다. 한 번만 일어난다
function recutBack(run) {
  const p = run.player;
  const nt = p.noeulT;
  const D = SKILL_DEFS.recut;
  const sx = nt[1], sz = nt[2], ex = nt[3], ez = nt[4];
  const mult = setDmgMult(p, 'recut');
  const n = collectSegment(run, ex, ez, sx, sz, D.width * 0.5, LIST);
  for (let i = 0; i < n; i++) {
    const e = LIST[i];
    LIST[i] = null;
    if (!e.alive) continue;
    if (!lineOfSight(run, ex, p.y + 1, ez, e.x, e.y + e.height * 0.5, e.z)) continue;   // 벽 뒤의 적은 베지 못한다
    playerHit(run, e, D.backCoef * mult, KIND.SKILL, D.procCoef, 0);
    markEnemy(e, D.mark);
  }
  const bx = ex - sx, bz = ez - sz;
  pushFx(run, FX.SLASH, (sx + ex) * 0.5, p.y + 0.9, (sz + ez) * 0.5, matan2(-bx, -bz), D.reach * 0.55, 2.2, SLASH_STYLE.CLEAVE);
  pushFx(run, FX.KIT_BEAM, ex, p.y + 1, ez, sx, p.y + 1, sz, null);
}

// 표식 터뜨리기: 20 m 안의 표식 붙은 적을 모두 터뜨리고 체력을 되찾는다. 표식이 없으면 주변을 벤다.
// 연쇄 낙인(변형, id 'brand')은 터진 적마다 가까운 표식 없는 적에게 표식을 옮긴다. 둘이 이 함수를 같이 쓴다
function useBurst(run, mode, u, v) {
  burstCast(run, 'burst');
}

function useBrand(run, mode, u, v) {
  burstCast(run, 'brand');
}

function burstCast(run, id) {
  const p = run.player;
  if (!skillReady(p, id)) return;
  const D = SKILL_DEFS[id];
  const st = p.stats;
  const mult = (st.uniques.L4 ? 1.4 : 1) * setDmgMult(p, id);   // L4(별지기의 눈)의 새 인양사 효과: B칸 스킬 피해 +40%
  spendSkill(p, id);
  let n = collectCircle(run, p.x, p.z, D.range, LIST);
  let m = 0;
  for (let i = 0; i < n; i++) {
    if (LIST[i].markT > 0) LIST[m++] = LIST[i];
  }
  for (let i = m; i < n; i++) LIST[i] = null;
  n = m;
  if (n > 0) {
    const chain = id === 'brand';
    if (chain) p.kitHit.fill(0);   // 이번 시전에서 터졌거나 옮겨 붙은 적 표시(번개 칼춤과 같은 칸을 쓰지만 그 스킬은 시전 때 비운다)
    for (let i = 0; i < n; i++) {
      BURST[i] = LIST[i];
      if (chain) p.kitHit[LIST[i].isBoss ? ENEMY_CAP : LIST[i].index] = 1;
    }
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
    if (chain) brandChain(run, D, n, mult);
  } else {
    pushFx(run, FX.KIT_RING, p.x, p.y + 0.2, p.z, D.fallbackRadius * (1 + st.aoePct / 100), 1, 0, null);
    explode(run, p.x, p.y + 0.5, p.z, D.fallbackRadius, D.fallbackCoef * mult, KIND.SKILL, D.procCoef, 0, 0);
  }
  emitSkill(run, id, null, D.procCoef, p.x, p.y, p.z);
}

// 연쇄 낙인: 터진 적(BURST, 칸 번호순)마다 hopRadius 안에서 표식이 없고 아직 고르지 않은 가장 가까운 적 하나에게 표식과 피해를 옮긴다.
// 같은 거리면 칸 번호가 작은 적이다. 옮겨 붙는 적은 hopMax마리까지이고 체력을 되찾지 않는다
function brandChain(run, D, burstN, mult) {
  const p = run.player;
  let hops = 0;
  for (let i = 0; i < burstN && hops < D.hopMax; i++) {
    const src = BURST[i];
    BURST[i] = null;
    const m = collectCircle(run, src.x, src.z, D.hopRadius, LIST);
    let best = null;
    let bd = 0;
    for (let j = 0; j < m; j++) {
      const t = LIST[j];
      LIST[j] = null;
      if (t.markT > 0 || p.kitHit[t.isBoss ? ENEMY_CAP : t.index] !== 0) continue;
      const d = dist2XZ(t.x, t.z, src.x, src.z);
      if (best === null || d < bd) { best = t; bd = d; }
    }
    if (best === null) continue;
    p.kitHit[best.isBoss ? ENEMY_CAP : best.index] = 1;
    hops++;
    pushFx(run, FX.KIT_BEAM, src.x, src.y + src.height * 0.5, src.z, best.x, best.y + best.height * 0.5, best.z, null);
    playerHit(run, best, D.hopCoef * mult, KIND.SKILL, D.hopProc, 0);
    markEnemy(best, D.hopMark);
  }
  for (let i = 0; i < burstN; i++) BURST[i] = null;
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
    pushFx(run, FX.CUT_X, e.x, e.y + e.height * 0.55, e.z, matan2(e.x - p.x, e.z - p.z) + k * 0.9, 0, 0, null);
    playerHit(run, e, D.coef * setDmgMult(p, 'whirl'), KIND.SKILL, D.procCoef, 0);
  }
}

// 칼춤 마무리: 넓게 한 바퀴 베고 표식을 붙인다. 막은 공격이 많을수록 세다.
function whirlEnd(run, D) {
  const p = run.player;
  const r = D.endRadius * (1 + p.stats.aoePct / 100);
  const blocks = p.blockN < D.blockMax ? p.blockN : D.blockMax;
  const coef = D.endCoef * (1 + blocks * D.blockPct / 100) * setDmgMult(p, 'whirl');
  const n = collectCircle(run, p.x, p.z, r, LIST);
  let hits = 0;
  for (let i = 0; i < n; i++) {
    const e = LIST[i];
    LIST[i] = null;
    if (!e.alive) continue;
    hits++;
    pushFx(run, FX.CUT_X, e.x, e.y + e.height * 0.55, e.z, matan2(e.x - p.x, e.z - p.z), 1, 0, null);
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
  if (p.dashSkill === 'seam') seamCreate(run, sx, sz, sx + dirX * D.dist, sz + dirZ * D.dist);
}

// ---- 실금(L12 변형 이동기), 허공 베기(L13 변형 공중 기술). 난수를 쓰지 않는다 ----
// 실금: 스침으로 지나온 길을 life초 동안 절단선으로 남긴다. 선은 p.noeulT에 2개(비어 있거나 가장 오래된 칸에 쓴다). 선마다 적이 한 번만 맞는다
function seamCreate(run, x0, z0, x1, z1) {
  const p = run.player;
  const nt = p.noeulT;
  const D = SKILL_DEFS.seam;
  const k = nt[10] <= 0 ? 0 : nt[15] <= 0 ? 1 : nt[10] <= nt[15] ? 0 : 1;
  const o = 6 + k * 5;
  nt[o] = x0; nt[o + 1] = z0; nt[o + 2] = x1; nt[o + 3] = z1; nt[o + 4] = D.life;
  p.seamHit.fill(0, k * (ENEMY_CAP + 1), (k + 1) * (ENEMY_CAP + 1));
}

function seamStep(run, dt) {
  const p = run.player;
  const nt = p.noeulT;
  const D = SKILL_DEFS.seam;
  for (let k = 0; k < D.lines; k++) {
    const o = 6 + k * 5;
    if (nt[o + 4] <= 0) continue;
    const age = D.life - nt[o + 4];
    const n = collectSegment(run, nt[o], nt[o + 1], nt[o + 2], nt[o + 3], D.width * 0.5, LIST);
    for (let i = 0; i < n; i++) {
      const e = LIST[i];
      LIST[i] = null;
      const h = k * (ENEMY_CAP + 1) + (e.isBoss ? ENEMY_CAP : e.index);
      if (!e.alive || p.seamHit[h] !== 0) continue;
      p.seamHit[h] = 1;
      playerHit(run, e, D.coef * setDmgMult(p, 'seam'), KIND.SKILL, D.procCoef, 0);
      markEnemy(e, D.mark);
      pushFx(run, FX.CUT_X, e.x, e.y + e.height * 0.55, e.z, matan2(nt[o + 2] - nt[o], nt[o + 3] - nt[o + 1]) + 1.57, 0, 0, null);
    }
    // 선이 남아 있다는 표시: 0.4초마다 빛줄기를 한 번 다시 그린다
    if (((age / 0.4) | 0) !== (((age + dt) / 0.4) | 0)) pushFx(run, FX.KIT_BEAM, nt[o], p.y + 0.3, nt[o + 1], nt[o + 2], p.y + 0.3, nt[o + 3], null);
    nt[o + 4] = nt[o + 4] > dt ? nt[o + 4] - dt : 0;
  }
}

// 허공 베기: 공중 점프를 할 때 발밑 radius 안의 적을 벤다. 이번 공중에서 perAir번까지다(가르기와 스침으로 점프를 되찾아도 같다)
function skycutHit(run) {
  const p = run.player;
  const D = SKILL_DEFS.skycut;
  if (p.noeulT[5] >= D.perAir) return;
  p.noeulT[5]++;
  const r = D.radius * (1 + p.stats.aoePct / 100);
  const n = collectCircle(run, p.x, p.z, r, LIST);
  for (let i = 0; i < n; i++) {
    const e = LIST[i];
    LIST[i] = null;
    if (!e.alive) continue;
    playerHit(run, e, D.coef * setDmgMult(p, 'skycut'), KIND.SKILL, D.procCoef, 0);
    markEnemy(e, D.mark);
  }
  pushFx(run, FX.KIT_RING, p.x, p.y + 0.2, p.z, r, 0, 0, null);
}

// ---- 번개 칼춤(SET_SKILL_DESIGN 2.3). 난수를 쓰지 않는다 ----
// 칸 뜻: kitT[0] 남은 시간, kitT[1] 시전한 높이, kitT[2], kitT[3] 마지막으로 쓸 수 있던 자리, kitT[4], kitT[5] 시전한 자리.
// kitN[0] 벤 횟수, kitN[1] 직전에 벤 적 칸 번호(없으면 -1, 보스는 ENEMY_CAP), kitN[2] 쓸 수 있던 자리가 있었는가(1).
// 적마다 벤 횟수는 p.kitHit(적 칸 번호, 보스는 ENEMY_CAP)다.
function groundY(run, x, z) {
  return run.layout ? heightAt(run.layout, x, z) : 0;
}

// 후보인가: 살아 있고, 시전한 자리에서 수평 range m 안이고, 시전한 자리 1 m 위에서 몸 중심까지 시야가 트이고, 발밑 지면 높이 차가 stepDy 이하
function flurryCand(run, e, cx, cy, cz, cg) {
  if (!e.alive || e.despawnT > 0) return false;
  if (dist2XZ(e.x, e.z, cx, cz) > FL.range * FL.range) return false;
  const dy = groundY(run, e.x, e.z) - cg;
  if (dy > FL.stepDy || dy < -FL.stepDy) return false;
  return lineOfSight(run, cx, cy + 1, cz, e.x, e.y + e.height * 0.5, e.z);
}

// 다음에 벨 적. 이번 시전에서 벤 횟수가 가장 적은 적, 같으면 직전 자리(lx, lz)에서 가까운 적, 그래도 같으면 칸 번호가 작은 적.
// 다른 후보가 있으면 직전에 벤 적은 고르지 않는다. 후보가 없으면 null
function flurryPick(run, cx, cy, cz, lx, lz, last) {
  const p = run.player;
  const cg = groundY(run, cx, cz);
  let best = null;
  let bn = 0;
  let bd = 0;
  let lastOk = false;
  for (let i = 0; i <= ENEMY_CAP; i++) {
    const e = i < ENEMY_CAP ? run.enemies[i] : run.boss;
    if (!flurryCand(run, e, cx, cy, cz, cg)) continue;
    if (i === last) { lastOk = true; continue; }
    const n = p.kitHit[i];
    const d = dist2XZ(e.x, e.z, lx, lz);
    if (best === null || n < bn || (n === bn && d < bd)) { best = e; bn = n; bd = d; }
  }
  if (best === null && lastOk) best = last < ENEMY_CAP ? run.enemies[last] : run.boss;
  return best;
}

// 끝 위치로 쓸 수 있는 자리인가. 이동 범위 안, 가파른 면이 아님, 시전한 자리와 지면 높이 차 stepDy 이하. 소품 충돌을 푼 자리를 COL에 쓰고 그 자리도 같은 조건을 본다
function flurrySpotOk(run, x, z, cg) {
  const L = run.layout;
  for (let k = 0; k < 2; k++) {
    if (x > PLAY_HALF || x < -PLAY_HALF || z > PLAY_HALF || z < -PLAY_HALF) return false;
    if (L && steepAt(L, x, z)) return false;
    const dy = groundY(run, x, z) - cg;
    if (dy > FL.stepDy || dy < -FL.stepDy) return false;
    if (k === 1 || !L) break;
    resolveCollision(L, x, z, PLAYER_RADIUS, COL);
    x = COL.x;
    z = COL.z;
  }
  COL.x = x;
  COL.z = z;
  return true;
}

// 시전: 후보가 없으면 시전하지 않고 대기시간도 쓰지 않는다. 부양구 비행, 내리꽂기, 이동기 도중에는 시전되지 않는다
function useFlurry(run, mode, u, v) {
  const p = run.player;
  if (!skillReady(p, 'flurry') || p.diveDur > 0 || p.flightDur > 0 || p.dashT > 0 || p.holdT > 0) return;
  if (flurryPick(run, p.x, p.y, p.z, p.x, p.z, -1) === null) {
    pushFx(run, FX.TOAST, 0, 0, 0, 0, FL_TOAST, 0, FL_NONE);
    return;
  }
  spendSkill(p, 'flurry');
  p.kitT[0] = FL_DUR;
  p.kitT[1] = p.y;
  p.kitT[2] = p.x; p.kitT[3] = p.z;
  p.kitT[4] = p.x; p.kitT[5] = p.z;
  p.kitN[0] = 0; p.kitN[1] = -1; p.kitN[2] = 0;
  p.kitHit.fill(0);
  p.holdT = FL_DUR + FL.gap;   // 끝내는 것은 flurryStep이다. 이 값은 안전장치다
  p.vx = 0; p.vy = 0; p.vz = 0;
  if (p.invulnT < FL_DUR + FL.tail) p.invulnT = FL_DUR + FL.tail;
  emitSkill(run, 'flurry', null, FL.procCoef, p.x, p.y, p.z);
}

// 한 번 베기: 고른 적에게 바로 피해와 표식. 끝 위치 후보(적에서 시전한 자리 쪽으로 반지름 + 1.5 m)를 검사해 쓸 수 있으면 기억한다
function flurryHit(run, e, k) {
  const p = run.player;
  const cx = p.kitT[4], cz = p.kitT[5];
  const idx = e.isBoss ? ENEMY_CAP : e.index;
  const first = p.kitHit[idx] === 0;
  if (p.kitHit[idx] < 255) p.kitHit[idx]++;
  p.kitN[1] = idx;
  const fromX = p.kitT[2], fromZ = p.kitT[3];
  playerHit(run, e, FL.coef * (first ? 1 : FL.repeatMult) * setDmgMult(p, 'flurry'), KIND.SKILL, FL.procCoef, 0);
  markEnemy(e, FL.mark);
  pushFx(run, FX.FLURRY, e.x, e.y + e.height * 0.55, e.z, fromX, groundY(run, fromX, fromZ) + 1, fromZ, k);
  let dx = cx - e.x;
  let dz = cz - e.z;
  const l = Math.sqrt(dx * dx + dz * dz);
  if (l > 1e-3) { dx /= l; dz /= l; } else { dx = 0; dz = 1; }
  const off = e.radius + FL.standOff;
  if (flurrySpotOk(run, e.x + dx * off, e.z + dz * off, groundY(run, cx, cz))) {
    p.kitT[2] = COL.x; p.kitT[3] = COL.z;
    p.kitN[2] = 1;
  }
}

// 마무리: 마지막으로 쓸 수 있던 자리(없으면 시전한 자리)로 한 번만 옮겨 땅에 서고, 주변을 크게 벤다
function flurryEnd(run) {
  const p = run.player;
  const cx = p.kitT[4], cz = p.kitT[5];
  const ok = p.kitN[2] === 1;
  p.x = ok ? p.kitT[2] : cx;
  p.z = ok ? p.kitT[3] : cz;
  p.y = groundY(run, p.x, p.z);
  p.vx = 0; p.vy = 0; p.vz = 0;
  p.onGround = true;
  p.fallTop = p.y;
  p.airBaseY = p.y;
  p.holdT = 0;
  if (p.invulnT < FL.tail) p.invulnT = FL.tail;
  readyFinisher(p, FL.gap);
  const r = FL.endRadius * (1 + p.stats.aoePct / 100);
  const coef = FL.endCoef * setDmgMult(p, 'flurry');
  const n = collectCircle(run, p.x, p.z, r, LIST);
  let hits = 0;
  for (let i = 0; i < n; i++) {
    const e = LIST[i];
    LIST[i] = null;
    if (!e.alive) continue;
    hits++;
    pushFx(run, FX.CUT_X, e.x, e.y + e.height * 0.55, e.z, matan2(e.x - p.x, e.z - p.z), 1, 0, null);
    playerHit(run, e, coef, KIND.SKILL, FL.procCoef, 0);
    markEnemy(e, FL.mark);
  }
  pushFx(run, FX.SLASH, p.x, p.y + 0.8, p.z, p.yaw, r, Math.PI * 2, SLASH_STYLE.WHIRL_END + 8 * (hits > 15 ? 15 : hits));
  pushFx(run, FX.KIT_RING, p.x, p.y + 0.15, p.z, r, 1, 0, null);
  pushFx(run, FX.FLURRY, p.x, p.y, p.z, cx, p.kitT[1], cz, FL.hits);
}

// 한 단계: gap초마다 한 번 벤다. 후보가 없어지면 바로 마무리로 넘어간다
function flurryStep(run, dt) {
  const p = run.player;
  p.kitT[0] = p.kitT[0] > dt ? p.kitT[0] - dt : 0;
  if (p.invulnT < p.kitT[0] + FL.tail) p.invulnT = p.kitT[0] + FL.tail;
  const done = FL_DUR - p.kitT[0] + 1e-6;
  while (p.kitN[0] < FL.hits && done >= p.kitN[0] * FL.gap) {
    const e = flurryPick(run, p.kitT[4], p.kitT[1], p.kitT[5], p.kitT[2], p.kitT[3], p.kitN[1]);
    if (e === null) { p.kitT[0] = 0; break; }
    flurryHit(run, e, p.kitN[0]);
    p.kitN[0]++;
  }
  if (p.kitT[0] <= 0) flurryEnd(run);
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
  const nt = p.noeulT;
  if (nt[0] > 0) {
    nt[0] = nt[0] > dt ? nt[0] - dt : 0;
    if (nt[0] <= 0) recutBack(run);
  }
  if (nt[10] > 0 || nt[15] > 0) seamStep(run, dt);
  if (p.kitT[0] > 0 && p.skills[2] === 'flurry') flurryStep(run, dt);
  else if (p.kitT[0] > 0) {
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
SKILL_CAST.recut = useRecut; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.brand = useBrand; // alloc-ok: 모듈 로드 때 한 번
AIR_JUMP_HOOK.skycut = skycutHit; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.flurry = useFlurry; // alloc-ok: 모듈 로드 때 한 번
DASH_CAST.flit = useFlit; // alloc-ok: 모듈 로드 때 한 번
PASSIVE_STEP.noeul = passiveNoeul; // alloc-ok: 모듈 로드 때 한 번
