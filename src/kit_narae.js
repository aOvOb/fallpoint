// 나래(바람타기)의 스킬 4개와 패시브. 순수 모듈. 설계 CHARACTER_DESIGN 2.4.
// 모듈 로드 때 player.js의 SKILL_CAST, DASH_CAST와 kit_core.js의 PASSIVE_STEP에 자기 함수를 넣는다.
// 체공(점프 칸의 공중 기술)은 player.js의 활공 코드가 CHARACTERS.narae.air 표로 처리한다. 회오리는 kit_core.js의 AREA 놓는 것이다.
// 전체가 @hot 구역이다(kit_core.js 머리 글과 같은 규칙).
import { KIND, FX, DEPLOY, DEPLOY_MODE, OWNER, STRIKE, PLAY_HALF, GRAVITY, SIM_DT } from './constants.js';
import { CHARACTERS } from './kits.js';
import { DEG, segPointDist2, mcos, msin } from './mathx.js';
import { SKILL_DEFS } from './skilldefs.js';
import { pushFx } from './state.js';
import { steepAt, heightAt, fieldAt, FIELD } from './terrain.js';
import {
  SKILL_CAST, DASH_CAST, skillReady, spendSkill, emitSkill, startDashWith, aimPoint2, glideDuration,
} from './player.js';
import { playerHit, spawnStrike } from './combat.js';
import {
  PASSIVE_STEP, facingOf, placeDeploy, collectSegment, slowEnemy, setDmgMult,
} from './kit_core.js';

const FACE = { x: 0, z: 0 };                    // alloc-ok: 바라보는 방향 출력
const AIMP = { x: 0, y: 0, z: 0 };              // alloc-ok: aimPoint2 출력
const LIST = new Array(48).fill(null);          // alloc-ok: 모듈 범위 목록. 깃 줄기에 맞은 적 담기
const NARAE = CHARACTERS.narae;
const RISE_SPEED = 4;                           // 회오리가 밀어 올리는 속도(m/s)
const AIR_CAP = SKILL_DEFS.double.cap;          // 공중 점프 상한(마지막 디딘 높이 위 m)
const TICK_EPS = 1e-6;

function groundAt(run, x, z) {
  return run.layout ? heightAt(run.layout, x, z) : 0;
}

// @hot
// 시전 방향을 FACE에 쓴다. 끌어서 시전(mode 1, 2)이면 드래그한 쪽, 아니면 조준 대상 쪽이나 몸이 향한 쪽이다.
function castDirection(run, slot, mode, u, v) {
  const p = run.player;
  if (mode > 0) {
    aimPoint2(run, slot, mode, u, v, AIMP);
    const dx = AIMP.x - p.x;
    const dz = AIMP.z - p.z;
    const l = Math.sqrt(dx * dx + dz * dz);
    if (l > 1e-3) { FACE.x = dx / l; FACE.z = dz / l; return; }
  }
  facingOf(run, FACE);
}

// 깃 화살 한 줄: 발밑에서 방향으로 len m의 선분 안(반폭 half)의 적을 치고 감속시킨다
function quillLine(run, fx, fz, len, half, coef, procCoef, slowSec) {
  const p = run.player;
  const n = collectSegment(run, p.x, p.z, p.x + fx * len, p.z + fz * len, half, LIST);
  for (let i = 0; i < n; i++) {
    const e = LIST[i];
    LIST[i] = null;
    if (!e.alive) continue;
    playerHit(run, e, coef, KIND.SKILL, procCoef, 0);
    slowEnemy(e, slowSec);
  }
  pushFx(run, FX.KIT_BEAM, p.x, p.y + 1, p.z, p.x + fx * len, p.y + 1, p.z + fz * len, 1);   // ref 1: 날아가는 화살로 그린다
}

// 모이는 화살 한 줄: (x0, z0)에서 (x1, z1)까지 선분 안(반폭 half)의 적을 치고 감속시킨다
function foldLine(run, x0, z0, x1, z1, half, coef, procCoef, slowSec) {
  const p = run.player;
  const n = collectSegment(run, x0, z0, x1, z1, half, LIST);
  for (let i = 0; i < n; i++) {
    const e = LIST[i];
    LIST[i] = null;
    if (!e.alive) continue;
    playerHit(run, e, coef, KIND.SKILL, procCoef, 0);
    slowEnemy(e, slowSec);
  }
  pushFx(run, FX.KIT_BEAM, x0, p.y + 1, z0, x1, p.y + 1, z1, 1);   // ref 1: 날아가는 화살로 그린다
}

// 모이는 화살(변형, id 'fold'): 왼쪽 3 m와 오른쪽 3 m 자리에서 24 m 앞 한 점으로 두 줄이 모인다. 공중이면 가운데 직선 한 줄이 더 나간다.
function useFold(run, mode, u, v) {
  const p = run.player;
  if (!skillReady(p, 'fold')) return;
  const D = SKILL_DEFS.fold;
  castDirection(run, 0, mode, u, v);
  const fx = FACE.x;
  const fz = FACE.z;
  const air = !p.onGround;
  spendSkill(p, 'fold');
  const m = setDmgMult(p, 'quill');
  const slow = D.slow * (1 + 0.15 * p.cards.knot);
  const half = D.width * 0.5 * (1 + p.stats.aoePct / 100);
  const px = p.x + fx * D.aimRange;
  const pz = p.z + fz * D.aimRange;
  foldLine(run, p.x - fz * D.side, p.z + fx * D.side, px, pz, half, D.coef * m, D.procCoef, slow);
  foldLine(run, p.x + fz * D.side, p.z - fx * D.side, px, pz, half, D.coef * m, D.procCoef, slow);
  if (air) foldLine(run, p.x, p.z, px, pz, half, D.airCoef * m, D.procCoef, slow);
  emitSkill(run, 'fold', null, D.procCoef, px, p.y, pz);
}

// 깃 화살(id 'quill'): 드래그한 방향 일직선 24 m를 꿰뚫어 420%와 감속 2초. 공중에서 쓰면 +-12도로 두 줄이 더 나간다(각 70%).
function useQuill(run, mode, u, v) {
  const p = run.player;
  if (!skillReady(p, 'quill')) return;
  const D = SKILL_DEFS.quill;
  castDirection(run, 0, mode, u, v);
  const fx = FACE.x;
  const fz = FACE.z;
  const air = !p.onGround;
  spendSkill(p, 'quill');
  const slow = D.slow * (1 + 0.15 * p.cards.knot);
  const m = setDmgMult(p, 'quill');
  quillLine(run, fx, fz, D.aimRange, D.width * 0.5, D.coef * m, D.procCoef, slow);
  if (air) {
    const c = mcos(D.spreadDeg * DEG);
    const s = msin(D.spreadDeg * DEG);
    quillLine(run, fx * c - fz * s, fx * s + fz * c, D.aimRange, D.width * 0.5, D.extraCoef * m, D.procCoef, slow);
    quillLine(run, fx * c + fz * s, -fx * s + fz * c, D.aimRange, D.width * 0.5, D.extraCoef * m, D.procCoef, slow);
  }
  emitSkill(run, 'quill', null, D.procCoef, p.x + fx * D.aimRange, p.y, p.z + fz * D.aimRange);
}

// 회오리: 드래그한 자리(자동이면 대상 발밑)에 6초 동안 반경 4.5 m. 1초마다 110%와 감속. 위를 지나는 나래는 떠오른다(패시브 갱신이 처리).
function useTwister(run, mode, u, v) {
  const p = run.player;
  if (!skillReady(p, 'twister')) return;
  const D = SKILL_DEFS.twister;
  let tx;
  let tz;
  if (mode > 0) {
    aimPoint2(run, 1, mode, u, v, AIMP);
    tx = AIMP.x; tz = AIMP.z;
  } else if (p.target !== null) {
    tx = p.target.x; tz = p.target.z;
  } else {
    facingOf(run, FACE);
    tx = p.x + FACE.x * 8; tz = p.z + FACE.z * 8;
  }
  const dx = tx - p.x;
  const dz = tz - p.z;
  const l = Math.sqrt(dx * dx + dz * dz);
  if (l > D.aimRange) { tx = p.x + dx / l * D.aimRange; tz = p.z + dz / l * D.aimRange; }
  if (tx > PLAY_HALF) tx = PLAY_HALF; else if (tx < -PLAY_HALF) tx = -PLAY_HALF;
  if (tz > PLAY_HALF) tz = PLAY_HALF; else if (tz < -PLAY_HALF) tz = -PLAY_HALF;
  if (run.layout && steepAt(run.layout, tx, tz)) { tx = p.x; tz = p.z; }
  spendSkill(p, 'twister');
  const d = placeDeploy(run, DEPLOY.AREA, 1, false);
  d.follow = false;
  d.x = tx; d.z = tz; d.y = groundAt(run, tx, tz);
  d.t = D.life; d.period = D.period; d.tickT = D.period;
  d.coef = D.coef * (p.stats.uniques.L4 ? 1.4 : 1) * setDmgMult(p, 'twister'); d.radius = D.radius; d.procCoef = D.procCoef;   // L4(별지기의 눈): B칸 스킬 피해 +40%
  d.slow = D.slow * (1 + 0.15 * p.cards.knot);
  pushFx(run, FX.KIT_RING, d.x, d.y + 0.2, d.z, D.radius * (1 + p.stats.aoePct / 100), 1, 0, null);
  emitSkill(run, 'twister', null, D.procCoef, d.x, d.y, d.z);
}

// 바람길(SET_SKILL_DESIGN 2.6): 발밑에서 드래그한 방향(자동이면 대상 쪽)으로 길이 20 m, 줄에서 2.5 m 안의 띠를 6초 동안 낸다.
// 1초마다 띠 안 적에게 140%와 감속 2초(질긴 매듭 카드 적용). 1개만. 체공 유지는 패시브 갱신이 한다
function useWindlane(run, mode, u, v) {
  const p = run.player;
  if (!skillReady(p, 'windlane')) return;
  const D = SKILL_DEFS.windlane;
  castDirection(run, 1, mode, u, v);
  let bx = p.x + FACE.x * D.aimRange;
  let bz = p.z + FACE.z * D.aimRange;
  if (bx > PLAY_HALF) bx = PLAY_HALF; else if (bx < -PLAY_HALF) bx = -PLAY_HALF;
  if (bz > PLAY_HALF) bz = PLAY_HALF; else if (bz < -PLAY_HALF) bz = -PLAY_HALF;
  spendSkill(p, 'windlane');
  const d = placeDeploy(run, DEPLOY.LINE, 1, false, DEPLOY_MODE.LANE);
  d.x = p.x; d.z = p.z; d.y = groundAt(run, p.x, p.z);
  d.bx = bx; d.bz = bz;
  d.t = D.life; d.period = D.period; d.tickT = D.period;
  d.coef = D.coef * (p.stats.uniques.L4 ? 1.4 : 1) * setDmgMult(p, 'windlane'); d.radius = D.width; d.procCoef = D.procCoef;
  d.slow = D.slow * (1 + 0.15 * p.cards.knot);
  pushFx(run, FX.KIT_BEAM, d.x, d.y + 0.4, d.z, bx, d.y + 0.4, bz, null);
  emitSkill(run, 'windlane', null, D.procCoef, d.x, d.y, d.z);
}

// 나래가 체공 중이고 바람길 띠(줄에서 수평 radius m) 안이면 참
function onWindlane(run, p) {
  const list = run.deploys;
  for (let i = 0; i < list.length; i++) {
    const d = list[i];
    if (!d.active || d.kind !== DEPLOY.LINE || d.mode !== DEPLOY_MODE.LANE || d.seat !== p.seat) continue;
    if (segPointDist2(d.x, d.z, d.bx, d.bz, p.x, p.z) <= d.radius * d.radius) return true;
  }
  return false;
}

// 깃 폭격: 3초 동안 0.3초마다 발밑 지면에 폭탄을 떨군다(10발). 공중이면 반경 3 m에 170%, 지상이면 반경 2.2 m에 120%.
// kitT[0] 남은 시간, kitT[1] 다음 투하까지, kitN[0] 남은 발수. kitN[1]은 회오리가 띄우는 중이면 1(패시브가 갱신).
// 깃 항로(변형, id 'route')도 같은 시간표를 쓴다. kitT[0]에 남은 시간, kitN[0]에 남은 발수를 두고 passiveNarae가 한 곳씩 기록한다
function useStrafe(run, mode, u, v) {
  strafeCast(run, 'strafe');
}

function useRoute(run, mode, u, v) {
  strafeCast(run, 'route');
}

function strafeCast(run, id) {
  const p = run.player;
  if (!skillReady(p, id)) return;
  const D = SKILL_DEFS[id];
  spendSkill(p, id);
  p.kitT[0] = D.dur;
  p.kitT[1] = 0;
  p.kitN[0] = Math.round(D.dur / D.period);
  emitSkill(run, id, null, D.procCoef, p.x, p.y, p.z);
}

// 폭탄 한 발을 발밑 지면에 떨군다. 깃 항로는 0.45초 뒤에 터지고 마지막 열 번째는 크게 터진다
function dropBomb(run) {
  const p = run.player;
  const route = p.skills[2] === 'route';
  const D = SKILL_DEFS[route ? 'route' : 'strafe'];
  const air = !p.onGround;
  const mult = setDmgMult(p, 'strafe');
  if (route && p.kitN[0] === 1) {
    spawnStrike(run, OWNER.PLAYER, STRIKE.ORBITAL, p.x, p.z, D.lastRadius, D.delay, D.lastCoef * mult, 0, D.procCoef, 0);
    return;
  }
  spawnStrike(run, OWNER.PLAYER, STRIKE.ORBITAL, p.x, p.z, air ? D.airRadius : D.groundRadius, route ? D.delay : 0.3, (air ? D.airCoef : D.groundCoef) * mult, 0, D.procCoef, 0);
}

// 솟구침: 조이스틱 방향으로 4 m를 0.3초에 가면서 위로 솟는다. 지상이면 정점이 10 m, 공중이면 지금 높이에서 6 m 더(그 자리 지면 위 14 m까지)다.
// 수평 돌진(startDashWith)은 vy를 건드리지 않아 수직 속도가 그대로 남는다. 체공 중이면 체공 시간이 다시 찬다. 0.3초 무적.
function useGust(run, dirX, dirZ) {
  const p = run.player;
  if (!skillReady(p, 'gust')) return;
  const D = SKILL_DEFS.gust;
  spendSkill(p, 'gust');
  const hovering = p.glideT > 0 && !p.onGround;
  const fk = run.layout && run.stageDef && run.layout.fields !== undefined ? fieldAt(run.layout, p.x, p.z) : 0;
  const g = fk === FIELD.lowgrav ? GRAVITY * run.stageDef.gimmick.gravMult : GRAVITY;
  let room = 0;   // 이번에 더 오를 높이(m). 0이면 수직 속도를 건드리지 않는다
  if (p.onGround) {
    if (!p.sliding) {   // 미끄러지는 중에는 높이를 더하지 않는다(가파른 면을 타고 오르지 못하게)
      room = D.rise;
      p.onGround = false;
      p.coyoteT = 0;
    }
  } else {
    room = groundAt(run, p.x, p.z) + D.cap - p.y;
    if (room > D.airRise) room = D.airRise;
    if (room < 0) room = 0;
  }
  if (room > 0) {
    p.vy = Math.sqrt(2 * g * room) + g * SIM_DT * 0.5;   // 한 단계씩 끊어 적분하면 정점이 낮아지니 반 단계 몫을 더해 정점을 room에 맞춘다
    const apex = p.y + room;   // 공중 점프 상한(마지막 디딘 높이 + 6.2 m)이 솟구침으로 오른 높이를 깎지 않게 맞춘다
    if (apex - AIR_CAP > p.airBaseY) p.airBaseY = apex - AIR_CAP;
  } else if (!p.onGround && p.vy < 0) p.vy = 0;
  startDashWith(run, dirX, dirZ, D.dist, D.time, D.invuln);
  if (hovering) p.glideT = glideDuration(run);
  pushFx(run, FX.KIT_RING, p.x, p.y + 0.2, p.z, 2.2, 1, 0, null);
}

// 패시브 높새: 공중에 있는 동안 주는 모든 피해 +25%(뒷바람 카드 장당 +5%), 받는 피해 15% 감소.
// 깃 폭격의 투하와 회오리 위 떠오름도 여기서 갱신한다.
function passiveNarae(run, dt) {
  const p = run.player;
  const P = NARAE.passive.p;
  const aloft = !p.onGround || p.flightDur > 0;
  if (aloft) {
    p.kitDmgPct += P.dmgPct + 5 * p.cards.tailwind;
    p.kitDmgTaken *= 1 - P.dmgTakenPct / 100;
  }
  if (p.kitT[0] > 0) {
    const D = SKILL_DEFS[p.skills[2] === 'route' ? 'route' : 'strafe'];
    p.kitT[1] -= dt;
    if (p.kitT[1] <= TICK_EPS && p.kitN[0] > 0) {
      dropBomb(run);
      p.kitN[0]--;
      p.kitT[1] += D.period;
    }
    p.kitT[0] = p.kitT[0] > dt ? p.kitT[0] - dt : 0;
    if (p.kitN[0] <= 0) p.kitT[0] = 0;
  }
  // 바람길 위에서 체공 중이면 이 단계에 줄어든 체공 시간을 되돌려 준다(높이는 더하지 않는다)
  if (p.glideT > 0 && !p.onGround && onWindlane(run, p)) {
    const full = glideDuration(run);
    p.glideT = p.glideT + dt < full ? p.glideT + dt : full;
  }
  let inTwister = false;
  if (!p.onGround && p.flightDur <= 0 && p.diveDur <= 0) {
    const list = run.deploys;
    const D = SKILL_DEFS.twister;
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      if (!d.active || d.kind !== DEPLOY.AREA || d.mode !== DEPLOY_MODE.BASE || d.seat !== p.seat) continue;
      const r = d.radius * (1 + p.stats.aoePct / 100);
      const dx = p.x - d.x;
      const dz = p.z - d.z;
      if (dx * dx + dz * dz > r * r) continue;
      if (p.glideT > 0) p.glideT = glideDuration(run);
      const cap = groundAt(run, p.x, p.z) + D.rise;
      inTwister = true;
      if (p.y < cap) { if (p.vy < RISE_SPEED) p.vy = RISE_SPEED; p.kitN[1] = 1; }
      else if (p.vy > 0 && p.kitN[1] === 1 && !(run.layout && fieldAt(run.layout, p.x, p.z) === FIELD.updraft)) p.vy = 0;   // 상한은 회오리가 띄우는 중일 때만(솟구침, 상승 기류의 상승은 지우지 않는다)
      break;
    }
  }
  if (!inTwister) p.kitN[1] = 0;
}
// @endhot

SKILL_CAST.quill = useQuill; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.fold = useFold; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.twister = useTwister; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.strafe = useStrafe; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.route = useRoute; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.windlane = useWindlane; // alloc-ok: 모듈 로드 때 한 번
DASH_CAST.gust = useGust; // alloc-ok: 모듈 로드 때 한 번
PASSIVE_STEP.narae = passiveNarae; // alloc-ok: 모듈 로드 때 한 번
