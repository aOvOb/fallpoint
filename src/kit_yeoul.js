// 여울(덫놓이)의 스킬 4개와 패시브. 순수 모듈. 설계 CHARACTER_DESIGN 2.5.
// 모듈 로드 때 player.js의 SKILL_CAST, DASH_CAST와 kit_core.js의 PASSIVE_STEP에 자기 함수를 넣는다.
// 덫과 올무 줄은 kit_core.js가 갱신하는 놓는 것(TRAP, LINE)이다. 기본 공격(석궁)은 player.js의 shot 경로가 맡는다.
// 전체가 @hot 구역이다(kit_core.js 머리 글과 같은 규칙).
import { KIND, FX, DEPLOY, DEPLOY_MODE, PLAY_HALF, OWNER, STRIKE } from './constants.js';
import { CHARACTERS } from './kits.js';
import { SKILL_DEFS } from './skilldefs.js';
import { pushFx } from './state.js';
import { steepAt, heightAt } from './terrain.js';
import {
  SKILL_CAST, DASH_CAST, skillReady, spendSkill, emitSkill, startDashWith, aimPoint2,
} from './player.js';
import { explode, playerHit, spawnStrike } from './combat.js';
import {
  PASSIVE_STEP, facingOf, placeDeploy, popTrap, collectSegment, collectTriangle, stunEnemy, setDmgMult,
} from './kit_core.js';

const FACE = { x: 0, z: 0 };                    // alloc-ok: 바라보는 방향 출력
const AIMP = { x: 0, y: 0, z: 0 };              // alloc-ok: aimPoint2 출력
const SPOT = { x: 0, z: 0 };                    // alloc-ok: 자리 출력
const LIST = new Array(48).fill(null);          // alloc-ok: 모듈 범위 목록. 줄 위 적 담기
const YEOUL = CHARACTERS.yeoul;
const SPOT_SAMPLES = 8;                         // 자리가 안 되면 플레이어 쪽으로 훑는 점 수
const WIRE_MAX = 2;                             // 바닥에 칠 수 있는 올무 줄 수
const TRAPS = new Array(16).fill(null);         // alloc-ok: 덫 쏟아붓기가 던질 덫(놓은 순서)

function groundAt(run, x, z) {
  return run.layout ? heightAt(run.layout, x, z) : 0;
}

// @hot
function spotOk(run, x, z) {
  if (x > PLAY_HALF || x < -PLAY_HALF || z > PLAY_HALF || z < -PLAY_HALF) return false;
  return !(run.layout && steepAt(run.layout, x, z));
}

// 시전 자리를 SPOT에 쓴다. 끌어서 시전이면 드래그한 자리, 아니면 조준 대상 발밑(없으면 몸이 향한 쪽 8 m)이다.
// 자리가 안 되면(가파르거나 이동 범위 밖) 플레이어 쪽으로 8점을 훑어 처음 되는 자리를, 없으면 발밑을 쓴다.
function castSpot(run, slot, mode, u, v) {
  const p = run.player;
  const range = SKILL_DEFS[p.skills[slot]].aimRange;
  let tx;
  let tz;
  if (mode > 0) {
    aimPoint2(run, slot, mode, u, v, AIMP);
    tx = AIMP.x; tz = AIMP.z;
  } else {
    const t = p.target;
    if (t !== null) {
      tx = t.x; tz = t.z;
    } else {
      facingOf(run, FACE);
      tx = p.x + FACE.x * 8; tz = p.z + FACE.z * 8;
    }
    const dx = tx - p.x;
    const dz = tz - p.z;
    const l = Math.sqrt(dx * dx + dz * dz);
    if (l > range) { tx = p.x + dx / l * range; tz = p.z + dz / l * range; }
  }
  for (let i = 0; i <= SPOT_SAMPLES; i++) {
    const f = 1 - i / (SPOT_SAMPLES + 1);
    const x = p.x + (tx - p.x) * f;
    const z = p.z + (tz - p.z) * f;
    if (spotOk(run, x, z)) { SPOT.x = x; SPOT.z = z; return; }
  }
  SPOT.x = p.x; SPOT.z = p.z;
}

// 묶음과 감속 시간에 질긴 매듭 카드(장당 +15%)를 곱한다
function knotMult(p) {
  return 1 + 0.15 * p.cards.knot;
}

// (x, z)에 물림 덫을 놓는다. 5개를 넘으면 가장 오래된 덫이 터진다.
function dropTrap(run, x, z, id) {
  const p = run.player;
  const D = SKILL_DEFS[id];
  const d = placeDeploy(run, DEPLOY.TRAP, D.max, true, id === 'twin' ? DEPLOY_MODE.TWIN : DEPLOY_MODE.BASE);
  d.x = x; d.z = z; d.y = groundAt(run, x, z);
  d.armT = D.arm; d.t = D.life; d.range = D.trigger; d.radius = D.radius;
  d.coef = D.coef * setDmgMult(p, 'snare'); d.procCoef = D.procCoef; d.stun = D.stun * knotMult(p);
  pushFx(run, FX.KIT_RING, d.x, d.y + 0.2, d.z, 1.4, 0, 0, null);
  return d;
}

// 물림 덫: 드래그한 자리에 덫을 놓는다. 0.5초 뒤 켜지고, 2 m 안에 적이 들어오면 터져 4 m 안을 320%와 묶음으로 친다.
// 겹덫(변형, id 'twin')은 첫 폭발 0.8초 뒤 같은 자리에서 둘째 폭발이 난다(kit_core.js popTrap, twinSecond). 놓는 것 한 칸(mode TWIN)에 최대 5개다.
function useSnare(run, mode, u, v) {
  const p = run.player;
  const id = p.skills[0] === 'twin' ? 'twin' : 'snare';
  if (!skillReady(p, id)) return;
  const D = SKILL_DEFS[id];
  castSpot(run, 0, mode, u, v);
  spendSkill(p, id);
  const d = dropTrap(run, SPOT.x, SPOT.z, id);
  emitSkill(run, id, null, D.procCoef, d.x, d.y, d.z);
}

// 올무 줄: 발밑에서 드래그한 자리까지 줄을 친다. 8초 동안 줄 1.2 m 안의 적에게 1초마다 80%와 감속.
// 삼각 올무(변형, id 'delta')는 두 점의 가운데에서 오른쪽으로 side m 떨어진 셋째 꼭짓점을 더해 삼각형 줄을 친다. 놓는 것 한 칸(mode DELTA)이다
function useWire(run, mode, u, v) {
  wireCast(run, 'wire', mode, u, v);
}

function useDelta(run, mode, u, v) {
  wireCast(run, 'delta', mode, u, v);
}

function wireCast(run, id, mode, u, v) {
  const p = run.player;
  if (!skillReady(p, id)) return;
  const D = SKILL_DEFS[id];
  const tri = id === 'delta';
  castSpot(run, 1, mode, u, v);
  spendSkill(p, id);
  const d = placeDeploy(run, DEPLOY.LINE, WIRE_MAX, false, tri ? DEPLOY_MODE.DELTA : DEPLOY_MODE.BASE);
  d.x = p.x; d.z = p.z; d.y = p.y;
  d.bx = SPOT.x; d.bz = SPOT.z;
  d.t = D.life; d.period = D.period; d.tickT = D.period;
  d.radius = D.width; d.coef = D.coef * (p.stats.uniques.L4 ? 1.4 : 1) * setDmgMult(p, id); d.slow = D.slow * knotMult(p); d.procCoef = D.procCoef;
  if (tri) {
    // 셋째 꼭짓점: 두 점의 가운데에서 진행 방향의 오른쪽(-dz, dx)으로 side m. 두 점이 겹치면 몸이 향한 쪽을 진행 방향으로 쓴다
    let dx = d.bx - d.x;
    let dz = d.bz - d.z;
    const l = Math.sqrt(dx * dx + dz * dz);
    if (l > 1e-3) { dx /= l; dz /= l; } else { facingOf(run, FACE); dx = FACE.x; dz = FACE.z; }
    let cx = (d.x + d.bx) * 0.5 - dz * D.side;
    let cz = (d.z + d.bz) * 0.5 + dx * D.side;
    if (cx > PLAY_HALF) cx = PLAY_HALF; else if (cx < -PLAY_HALF) cx = -PLAY_HALF;
    if (cz > PLAY_HALF) cz = PLAY_HALF; else if (cz < -PLAY_HALF) cz = -PLAY_HALF;
    d.cx = cx; d.cz = cz;
    const y = groundAt(run, d.bx, d.bz) + 0.4;
    pushFx(run, FX.KIT_BEAM, d.x, p.y + 0.4, d.z, d.bx, y, d.bz, null);
    pushFx(run, FX.KIT_BEAM, d.bx, y, d.bz, cx, groundAt(run, cx, cz) + 0.4, cz, null);
    pushFx(run, FX.KIT_BEAM, cx, groundAt(run, cx, cz) + 0.4, cz, d.x, p.y + 0.4, d.z, null);
  } else {
    pushFx(run, FX.KIT_BEAM, d.x, p.y + 0.4, d.z, d.bx, groundAt(run, d.bx, d.bz) + 0.4, d.bz, null);
  }
  emitSkill(run, id, null, D.procCoef, d.bx, d.y, d.bz);
}

// 몰아 터뜨리기: 깔린 덫과 줄을 모두 바로 터뜨린다. 덫은 피해 1.5배(480%), 줄은 줄 위의 적에게 300%와 1초 묶음.
// 깔린 것이 없으면 발밑에서 덫 하나가 터진다.
function useSpring(run, mode, u, v) {
  const p = run.player;
  if (!skillReady(p, 'spring')) return;
  const D = SKILL_DEFS.spring;
  spendSkill(p, 'spring');
  const mult = setDmgMult(p, 'spring');
  const list = run.deploys;
  let any = false;
  for (let i = 0; i < list.length; i++) {
    const d = list[i];
    if (!d.active || d.seat !== p.seat) continue;
    if (d.kind === DEPLOY.TRAP) {
      any = true;
      d.coef = D.trapCoef * mult;
      popTrap(run, d);
    } else if (d.kind === DEPLOY.LINE) {
      any = true;
      popLine(run, d, D.lineCoef * mult, D.lineStun, D.procCoef);
    }
  }
  if (!any) {
    const T = SKILL_DEFS.snare;
    pushFx(run, FX.KIT_RING, p.x, p.y + 0.2, p.z, T.radius * (1 + p.stats.aoePct / 100), 1, 0, null);
    explode(run, p.x, p.y + 0.5, p.z, T.radius, D.fallbackCoef * mult, KIND.SKILL, D.procCoef, T.stun * knotMult(p), 0);
  }
  emitSkill(run, 'spring', null, D.procCoef, p.x, p.y, p.z);
}

// 올무 줄을 제자리에서 터뜨린다: 줄 위 적에게 coef와 stun초(질긴 매듭 적용) 묶음
function popLine(run, d, coef, stunSec, procCoef) {
  const stun = stunSec * knotMult(run.player);
  const tri = d.mode === DEPLOY_MODE.DELTA;
  const n = tri ? collectTriangle(run, d, d.radius, LIST) : collectSegment(run, d.x, d.z, d.bx, d.bz, d.radius, LIST);
  d.active = false;
  pushFx(run, FX.KIT_BEAM, d.x, d.y + 0.4, d.z, d.bx, d.y + 0.4, d.bz, null);
  if (tri) {
    pushFx(run, FX.KIT_BEAM, d.bx, d.y + 0.4, d.bz, d.cx, d.y + 0.4, d.cz, null);
    pushFx(run, FX.KIT_BEAM, d.cx, d.y + 0.4, d.cz, d.x, d.y + 0.4, d.z, null);
  }
  for (let k = 0; k < n; k++) {
    const e = LIST[k];
    LIST[k] = null;
    if (!e.alive) continue;
    playerHit(run, e, coef, KIND.SKILL, procCoef, 0);
    stunEnemy(e, stun);
  }
}

// 덫 쏟아붓기(SET_SKILL_DESIGN 2.7): 깔린 덫을 모두 드래그한 자리로 던진다. 0.6초 뒤부터 놓은 순서대로 0.08초 간격으로
// 덫 하나마다 4 m 안 적에게 400%가 터진다. 묶음(1.5초, 질긴 매듭 적용)은 첫 폭발만 건다. 올무 줄은 제자리에서 터진다(300%, 1초 묶음).
// 깔린 덫이 없으면 드래그한 자리에서 320% 한 번(묶음 있음)
function usePour(run, mode, u, v) {
  const p = run.player;
  if (!skillReady(p, 'pour')) return;
  const D = SKILL_DEFS.pour;
  castSpot(run, 2, mode, u, v);
  spendSkill(p, 'pour');
  const mult = setDmgMult(p, 'pour');
  const list = run.deploys;
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const d = list[i];
    if (!d.active || d.seat !== p.seat) continue;
    if (d.kind === DEPLOY.TRAP && n < TRAPS.length) {
      let k = n++;
      while (k > 0 && TRAPS[k - 1].serial > d.serial) { TRAPS[k] = TRAPS[k - 1]; k--; }
      TRAPS[k] = d;
    } else if (d.kind === DEPLOY.LINE) popLine(run, d, D.lineCoef * mult, D.lineStun, D.procCoef);
  }
  const sy = groundAt(run, SPOT.x, SPOT.z);
  const stun = D.stun * knotMult(p);
  for (let k = 0; k < n; k++) {
    const d = TRAPS[k];
    TRAPS[k] = null;
    d.active = false;
    d.target = null;
    pushFx(run, FX.KIT_BEAM, d.x, d.y + 0.3, d.z, SPOT.x, sy + 0.3, SPOT.z, null);   // 던지는 길
    spawnStrike(run, OWNER.PLAYER, STRIKE.ORBITAL, SPOT.x, SPOT.z, D.radius, D.delay + D.gap * k, D.coef * mult, 0, D.procCoef, k === 0 ? stun : 0);
  }
  if (n === 0) {
    spawnStrike(run, OWNER.PLAYER, STRIKE.ORBITAL, SPOT.x, SPOT.z, D.radius, D.delay, D.fallbackCoef * mult, 0, D.procCoef, SKILL_DEFS.snare.stun * knotMult(p));
  }
  pushFx(run, FX.KIT_RING, SPOT.x, sy + 0.2, SPOT.z, D.radius * (1 + p.stats.aoePct / 100), 0, 0, null);
  emitSkill(run, 'pour', null, D.procCoef, SPOT.x, sy, SPOT.z);
}

// 구르기: 조이스틱 방향으로 구른다. 출발한 자리에 덫 하나를 남긴다(충전을 쓰지 않고, 바닥 5개 제한에는 든다).
function useRoll(run, dirX, dirZ) {
  const p = run.player;
  if (!skillReady(p, 'roll')) return;
  const D = SKILL_DEFS.roll;
  spendSkill(p, 'roll');
  dropTrap(run, p.x, p.z, 'snare');
  startDashWith(run, dirX, dirZ, D.dist, D.time, D.invuln);
}

// 패시브 사냥감: 묶였거나 감속 중인 적에게 주는 모든 피해 +25%. combat.js의 playerHit이 이 값을 읽는다.
function passiveYeoul(run, dt) {
  run.player.kitQuarryPct = YEOUL.passive.p.dmgPct;
}
// @endhot

SKILL_CAST.snare = useSnare; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.twin = useSnare; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.wire = useWire; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.delta = useDelta; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.spring = useSpring; // alloc-ok: 모듈 로드 때 한 번
SKILL_CAST.pour = usePour; // alloc-ok: 모듈 로드 때 한 번
DASH_CAST.roll = useRoll; // alloc-ok: 모듈 로드 때 한 번
PASSIVE_STEP.yeoul = passiveYeoul; // alloc-ok: 모듈 로드 때 한 번
