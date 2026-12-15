// 이동기와 공중 기술 변형(SF_CYBER_DIRECTION 11.5). 모듈 전설 L12(이동기), L13(공중 기술)이 켠다.
// 이동 자체(거리, 높이, 무적, 대기시간, 충전)는 원래 코드를 그대로 타고, 변형은 지나온 자리에 공격을 남기기만 한다.
// 그래서 대기시간과 충전은 원래 스킬 id의 것이고, p.dashSkill, p.airSkill이 변형 id다. 난수를 쓰지 않는다.
// 모듈 로드 때 player.js의 DASH_START_HOOK, STRIKE_HOOK과 kit_core.js의 STEP_HOOKS에 자기 함수를 넣는다.
// 플레이어 칸 moveT: 0 공중 기술 추적 중(1), 1~2 지난 자리, 3 이번 공중에 만든 수, 4 쌓인 거리, 5 모은 깃, 6 남은 발사 수, 7 다음 발사까지,
// 8~12 꼬리매듭 줄(x0, z0, x1, z1, 남은 시간). moveHit는 적마다 이번 묶음에 맞았는지(보스는 마지막 칸)다.
// @hot
import { KIND, FX, OWNER, STRIKE, ENEMY_CAP } from './constants.js';
import { SKILL_DEFS } from './skilldefs.js';
import { pushFx } from './state.js';
import { DASH_START_HOOK, STRIKE_HOOK } from './player.js';
import { playerHit, spawnStrike } from './combat.js';
import { STEP_HOOKS, collectCircle, collectSegment, slowEnemy, stunEnemy, spawnSeeker } from './kit_core.js';
import { dist2XZ } from './mathx.js';

const TICK_EPS = 1e-6;
const LIST = new Array(64).fill(null);   // alloc-ok: 모듈 로드 때 한 번

// 지연 타격 변형 번호(strike.variant)
const HOOK_BLAST = 1;   // 원형 폭발과 감속(stun 칸이 감속 초)
const HOOK_WAKE = 2;    // 반디 꼬리의 반디
const HOOK_SPLIT = 3;   // 갈림바람의 양옆 바람(dmg, stun 칸이 진행 방향)

function hookStrike(run, code, x, z, radius, delay, coef, procCoef, a, b) {
  const s = spawnStrike(run, OWNER.PLAYER, STRIKE.HOOK, x, z, radius, delay, coef, a, procCoef, b);
  if (s !== null) s.variant = code;
}

function enemyAt(run, i) {
  return i < ENEMY_CAP ? run.enemies[i] : run.boss;
}

// ---- 이동기 변형: 이동을 시작하는 순간 부른다(player.js startDash, startDashWith) ----
function dashStart(run, dirX, dirZ, dist, time) {
  const p = run.player;
  const id = p.dashSkill;
  const D = SKILL_DEFS[id];
  const x = p.x;
  const z = p.z;
  if (id === 'trail') {
    // 꼬리빛 추진: 출발 자리에 잔상이 0.7초 남아 0.35초, 0.7초에 반경 3 m를 친다. 둘째는 감속 1초
    hookStrike(run, HOOK_BLAST, x, z, D.radius, D.delay1, D.coef, D.procCoef, 0, 0);
    hookStrike(run, HOOK_BLAST, x, z, D.radius, D.delay2, D.coef, D.procCoef, 0, D.slow);
  } else if (id === 'after') {
    // 지연 반동: 출발 자리에 0.9초 뒤 반경 5 m 폭발이 한 번 더 난다
    hookStrike(run, HOOK_BLAST, x, z, D.radius, D.delay, D.coef, D.procCoef, 0, 0);
  } else if (id === 'split') {
    // 갈림바람: 이동이 끝나는 순간 진행 방향 양옆으로 바람 두 줄
    hookStrike(run, HOOK_SPLIT, x, z, 0, time, D.coef, D.procCoef, dirX, dirZ);
  } else if (id === 'knot') {
    // 꼬리매듭: 출발점과 도착점을 잇는 줄을 3초 남긴다. 줄은 하나뿐이고 새로 만들면 앞의 줄이 사라진다
    const m = p.moveT;
    m[8] = x; m[9] = z; m[10] = x + dirX * dist; m[11] = z + dirZ * dist; m[12] = D.life;
    p.moveHit.fill(0);
    pushFx(run, FX.KIT_BEAM, m[8], p.y + 0.4, m[9], m[10], p.y + 0.4, m[11], null);
  } else if (id === 'wake') {
    // 반디 꼬리: 경로의 25%, 50%, 75% 자리에 반디를 남기고 이동이 끝나고 0.3초 뒤 각자 8 m 안의 가까운 적에게 날아간다
    for (let k = 1; k <= 3; k++) {
      const f = 0.25 * k * dist;
      hookStrike(run, HOOK_WAKE, x + dirX * f, z + dirZ * f, D.radius, time + D.wait, D.coef, D.procCoef, 0, 0);
    }
  }
}

// ---- 지연 타격 처리(player.js stepStrikes) ----
function blastHit(run, x, y, z, radius, coef, procCoef, dmg, slow) {
  const p = run.player;
  const r = radius * (1 + p.stats.aoePct / 100);
  pushFx(run, FX.KIT_RING, x, y + 0.2, z, r, 1, 0, null);
  const n = collectCircle(run, x, z, r, LIST);
  for (let i = 0; i < n; i++) {
    const e = LIST[i];
    LIST[i] = null;
    if (!e.alive) continue;
    playerHit(run, e, coef, KIND.SKILL, procCoef, 0);
    slowEnemy(e, slow);
  }
}

function wakeHit(run, x, y, z, radius, coef, procCoef) {
  const D = SKILL_DEFS.wake;
  const S = SKILL_DEFS.seekers;
  spawnSeeker(run, x, y + S.hoverH, z, coef, radius, S.speed, S.hoverH, D.life, D.find);   // 대상이 없으면 반디는 만들어지지 않고 사라진다
}

// 갈림바람: 지금 자리에서 진행 방향의 양옆으로 길이 7 m, 폭 2.5 m의 바람. 한 적은 한 번만 맞는다
function splitHit(run, x, y, z, radius, coef, procCoef, dirX, dirZ) {
  const p = run.player;
  const D = SKILL_DEFS.split;
  const half = D.width * 0.5 * (1 + p.stats.aoePct / 100);
  p.moveHit.fill(0);
  for (let side = -1; side <= 1; side += 2) {
    const ex = p.x - dirZ * D.len * side;
    const ez = p.z + dirX * D.len * side;
    const n = collectSegment(run, p.x, p.z, ex, ez, half, LIST);
    for (let i = 0; i < n; i++) {
      const e = LIST[i];
      LIST[i] = null;
      const h = e.isBoss ? ENEMY_CAP : e.index;
      if (!e.alive || p.moveHit[h] !== 0) continue;
      p.moveHit[h] = 1;
      playerHit(run, e, coef, KIND.SKILL, procCoef, 0);
      slowEnemy(e, D.slow);
    }
    pushFx(run, FX.KIT_BEAM, p.x, p.y + 0.6, p.z, ex, p.y + 0.6, ez, null);
  }
}

// ---- 한 단계마다 ----
// 꼬리매듭 줄: 줄에서 1.2 m 안에 처음 들어온 적에게 110%와 0.5초 기절(질긴 매듭 적용). 적마다 한 번이다
function knotStep(run, dt) {
  const p = run.player;
  const m = p.moveT;
  if (m[12] <= 0) return;
  const D = SKILL_DEFS.knot;
  const n = collectSegment(run, m[8], m[9], m[10], m[11], D.width * 0.5, LIST);
  const stun = D.stun * (1 + 0.15 * p.cards.knot);
  for (let i = 0; i < n; i++) {
    const e = LIST[i];
    LIST[i] = null;
    const h = e.isBoss ? ENEMY_CAP : e.index;
    if (!e.alive || p.moveHit[h] !== 0) continue;
    p.moveHit[h] = 1;
    playerHit(run, e, D.coef, KIND.SKILL, D.procCoef, 0);
    stunEnemy(e, stun);
  }
  m[12] = m[12] > dt ? m[12] - dt : 0;
}

// 저공 잔광: 활공 중 수평으로 5 m 움직일 때마다 발밑에 잔광을 하나 남긴다. 한 활공에 세 개까지. 0.5초 뒤 반경 3 m에 90%와 감속 1초
function glowStep(run, dt) {
  const p = run.player;
  const m = p.moveT;
  const D = SKILL_DEFS.glow;
  if (p.glideT > 0 && !p.onGround) {
    if (m[0] === 0) { m[0] = 1; m[1] = p.x; m[2] = p.z; m[3] = 0; m[4] = 0; }
    m[4] += Math.sqrt(dist2XZ(p.x, p.z, m[1], m[2]));
    m[1] = p.x; m[2] = p.z;
    while (m[4] >= D.step && m[3] < D.max) {
      m[4] -= D.step;
      m[3]++;
      hookStrike(run, HOOK_BLAST, p.x, p.z, D.radius, D.delay, D.coef, D.procCoef, 0, D.slow);
    }
  } else m[0] = 0;
}

// 활시위: 체공 중 수평으로 4 m 움직일 때마다 깃을 하나 모은다(한 체공에 네 개까지). 착지하거나 체공이 끝나면 0.1초 간격으로 쏜다
function stringStep(run, dt) {
  const p = run.player;
  const m = p.moveT;
  const D = SKILL_DEFS.string;
  if (p.glideT > 0 && !p.onGround) {
    if (m[0] === 0) { m[0] = 1; m[1] = p.x; m[2] = p.z; m[3] = 0; m[4] = 0; m[5] = 0; }
    m[4] += Math.sqrt(dist2XZ(p.x, p.z, m[1], m[2]));
    m[1] = p.x; m[2] = p.z;
    while (m[4] >= D.step && m[3] < D.max) { m[4] -= D.step; m[3]++; m[5]++; }
  } else if (m[0] === 1) {
    m[0] = 0;
    if (m[5] > 0) { m[6] += m[5]; m[5] = 0; m[7] = 0; p.moveHit.fill(0); }
  }
  if (m[6] > 0) {
    m[7] -= dt;
    if (m[7] <= TICK_EPS) { m[7] += D.gap; m[6]--; featherShot(run); }
  }
}

// 깃 하나: 18 m 안에서 아직 안 맞은 가까운 적, 모두 맞았으면 가장 가까운 적. 거리가 같으면 칸 번호가 작은 쪽이다
function featherShot(run) {
  const p = run.player;
  const D = SKILL_DEFS.string;
  let best = null;
  let bestD = Infinity;
  let any = null;
  let anyD = Infinity;
  let bi = 0;
  for (let i = 0; i <= ENEMY_CAP; i++) {
    const e = enemyAt(run, i);
    if (!e.alive || e.despawnT > 0) continue;
    const r = D.range + e.radius;
    const d2 = dist2XZ(e.x, e.z, p.x, p.z);
    if (d2 > r * r) continue;
    if (d2 < anyD) { any = e; anyD = d2; }
    if (p.moveHit[i] === 0 && d2 < bestD) { best = e; bestD = d2; bi = i; }
  }
  let t = best;
  if (t === null) t = any;
  else p.moveHit[bi] = 1;
  if (t === null) return;
  pushFx(run, FX.KIT_BEAM, p.x, p.y + 1, p.z, t.x, t.y + t.height * 0.5, t.z, null);
  playerHit(run, t, D.coef, KIND.SKILL, D.procCoef, 0);
}

function moveStep(run, dt) {
  const id = run.player.airSkill;
  if (run.player.dashSkill === 'knot') knotStep(run, dt);
  if (id === 'glow') glowStep(run, dt);
  else if (id === 'string') stringStep(run, dt);
}
// @endhot

for (const id of ['trail', 'after', 'split', 'knot', 'wake']) DASH_START_HOOK[id] = dashStart; // alloc-ok: 모듈 로드 때 한 번
STRIKE_HOOK[HOOK_BLAST] = blastHit; // alloc-ok: 모듈 로드 때 한 번
STRIKE_HOOK[HOOK_WAKE] = wakeHit; // alloc-ok: 모듈 로드 때 한 번
STRIKE_HOOK[HOOK_SPLIT] = splitHit; // alloc-ok: 모듈 로드 때 한 번
STEP_HOOKS.push(moveStep); // alloc-ok: 모듈 로드 때 한 번
