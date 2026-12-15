// 협동 규칙(멀티플레이 설계 3장, 4.4). 순수 모듈.
// 인원수 배율 표, 표적 고르기, 쓰러짐과 되살리기, 비컨 충전 식, 자리 비움 처리. 난수를 쓰지 않는다.
// 1인일 때는 모든 배율이 1이고 여기 함수를 부르는 쪽이 솔로 경로를 그대로 탄다(설계 6장).
import { FX } from './constants.js';
import { pushFx } from './state.js';

// 인원수 n(1~4)으로 찾는 표. 칸 0은 쓰지 않는다(n이 0이면 1로 친다).
export const HP_MULT = Object.freeze([1, 1, 1.5, 1.8, 2.0]);        // 일반 적, 정예 체력
export const BOSS_HP_MULT = Object.freeze([1, 1, 1.9, 2.8, 3.6]);   // 보스 체력
export const DMG_MULT = Object.freeze([1, 1, 1.1, 1.2, 1.3]);       // 적 피해(보스 포함)
export const COUNT_MULT = Object.freeze([1, 1, 1.25, 1.5, 1.75]);   // 적 수 배율(생성 주기, 동시 목표 수)
export const REWARD_R = Object.freeze([1, 1, 1 / 1.25, 1 / 1.5, 1 / 1.75]);   // 처치당 보상 계수 R = 1 / 적 수 배율

export const REVIVE_RADIUS = 3;      // 서 있는 동료가 이 거리(m) 안에 있으면 게이지가 찬다
export const REVIVE_BASE = 4;        // 처음 쓰러졌을 때 걸리는 시간(초)
export const REVIVE_STEP = 2;        // 쓰러질 때마다 늘어나는 시간(초)
export const REVIVE_MAX = 10;
export const REVIVE_HP = 0.4;        // 일어난 뒤 최대 체력의 비율
export const REVIVE_INVULN = 2;      // 일어난 뒤 무적 시간(초)
export const COMPLETE_REVIVE_HP = 0.5;   // 스테이지 완료 때 쓰러진 사람이 일어나는 체력 비율
export const RETARGET_TICKS = 30;    // 적이 표적을 다시 보는 간격(단계, 0.5초)
export const RETARGET_NEAR2 = 0.64;  // 지금 표적보다 20% 넘게 가까워야 바꾼다(거리 제곱 비 0.8 x 0.8)
export const COOP_PICK_TICKS = 900;  // 협동 카드 제한 시간(단계, 15초)
export const RESULT_COUNTDOWN = 10;  // 완료 뒤 비컨을 누르면 결과 화면까지 세는 시간(초)
export const AWAY_COUNT_T = 30;      // 자리 비움이 이 시간(초)을 넘으면 적 강화 인원수에서 뺀다
// 협동의 시야 밖 판정에 쓰는 고정 가로 반시야각(라디안). 가로 화면 20:9, 세로 시야 60도의 atan(tan(30도) x 20 / 9)를 반올림한 값이다.
// 화면 비율은 기기마다 달라 시뮬레이션이 읽으면 어긋난다(설계 4.3).
export const COOP_HALF_FOV_H = 0.9087;

// 서 있는 자리인가(쓰러지지 않았고 자리 비움도 떠남도 아니다)
export function standing(p) {
  return p.hp > 0 && !p.away && !p.left;
}

// 적 강화 인원수 n. 떠나지 않았고 자리 비움이 30초를 넘지 않은 자리 수다. 최소 1.
export function countActive(run) {
  const ps = run.players;
  let n = 0;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (p.left) continue;
    if (p.away && p.awayT > AWAY_COUNT_T) continue;
    n++;
  }
  return n > 0 ? n : 1;
}

// 지금의 인원수 n(run.coopN)을 다시 센다. 스테이지 시작과 자리 비움 상태가 바뀔 때 부른다.
export function recount(run) {
  run.coopN = countActive(run);
}

export function hpMult(run) { return HP_MULT[run.coopN]; }
export function bossHpMult(run) { return BOSS_HP_MULT[run.coopN]; }
export function dmgMult(run) { return DMG_MULT[run.coopN]; }
export function countMult(run) { return COUNT_MULT[run.coopN]; }
export function rewardR(run) { return REWARD_R[run.coopN]; }

// (x, z)에서 가장 가까운 서 있는 자리. 거리가 같으면 번호가 작은 자리. 서 있는 자리가 없으면 -1.
export function nearestStanding(run, x, z) {
  const ps = run.players;
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (!standing(p)) continue;
    const dx = p.x - x;
    const dz = p.z - z;
    const d = dx * dx + dz * dz;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

// 새로 생긴 적의 첫 표적
export function initTarget(run, e) {
  const s = nearestStanding(run, e.x, e.z);
  e.tgt = s >= 0 ? s : 0;
}

// 적의 표적을 다시 본다(설계 4.4). 0.5초마다(적 번호로 시점을 어긋나게) 가장 가까운 서 있는 자리를 고르고,
// 지금 표적보다 20% 넘게 가까울 때만 바꾼다. 지금 표적이 서 있지 않으면 바로 바꾼다.
export function retarget(run, e) {
  const ps = run.players;
  const cur = ps[e.tgt];
  const curOk = standing(cur);
  if (curOk && (run.tick + e.index) % RETARGET_TICKS !== 0) return;
  const s = nearestStanding(run, e.x, e.z);
  if (s < 0 || s === e.tgt) return;
  if (curOk) {
    const n = ps[s];
    const dn = (n.x - e.x) * (n.x - e.x) + (n.z - e.z) * (n.z - e.z);
    const dc = (cur.x - e.x) * (cur.x - e.x) + (cur.z - e.z) * (cur.z - e.z);
    if (dn >= dc * RETARGET_NEAR2) return;
  }
  e.tgt = s;
}

// 쓰러짐 판정. 체력이 0인데 아직 쓰러짐 표시가 없으면 쓰러뜨린다. 쓰러진 횟수에 따라 되살리기 시간이 늘어난다.
function knockDown(run, p) {
  p.down = true;
  p.downN++;
  p.reviveT = 0;
  const need = REVIVE_BASE + REVIVE_STEP * (p.downN - 1);
  p.reviveNeed = need < REVIVE_MAX ? need : REVIVE_MAX;
  p.target = null;
  p.vx = 0; p.vz = 0;
  p.dashT = 0; p.glideT = 0; p.holdT = 0; p.diveDur = 0;
  p.burnT = 0; p.burnDps = 0; p.lavaT = 0; p.slowT = 0; p.slowPct = 0;
  pushFx(run, FX.TEAM, p.x, p.y, p.z, p.seat, 1, 0, null);
}

export function revive(run, p, ratio, invuln) {
  p.down = false;
  p.reviveT = 0;
  p.hp = p.stats.maxHp * ratio;
  if (p.invulnT < invuln) p.invulnT = invuln;
  pushFx(run, FX.TEAM, p.x, p.y, p.z, p.seat, 2, 0, null);
}

// 쓰러짐과 되살리기(설계 3.5). 한 단계에 한 번 부른다. 되살아난 사람 수를 돌려준다.
export function stepDowns(run, dt) {
  const ps = run.players;
  const r2 = REVIVE_RADIUS * REVIVE_RADIUS;
  let up = 0;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (p.left) continue;
    if (p.hp <= 0 && !p.down) knockDown(run, p);
    if (!p.down) continue;
    let near = false;
    for (let k = 0; k < ps.length && !near; k++) {
      if (k === i || !standing(ps[k])) continue;
      const q = ps[k];
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      if (dx * dx + dz * dz <= r2) near = true;
    }
    if (near) p.reviveT += dt;
    else if (p.reviveT > 0) p.reviveT = p.reviveT > dt ? p.reviveT - dt : 0;
    if (p.reviveT >= p.reviveNeed) {
      revive(run, p, REVIVE_HP, REVIVE_INVULN);
      p.revives++;
      up++;
    }
  }
  return up;
}

// 자리 비움이 아닌 참가자가 모두 쓰러졌으면 참(원정 실패). 모두 자리 비움이면 거짓이다.
export function allDown(run) {
  const ps = run.players;
  let any = false;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (p.left || p.away) continue;
    any = true;
    if (p.hp > 0) return false;
  }
  return any;
}

// 스테이지 완료 때 쓰러진 사람을 일으킨다
export function reviveAllOnComplete(run) {
  const ps = run.players;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (p.down && !p.left) revive(run, p, COMPLETE_REVIVE_HP, 0);
  }
}

// 비컨 충전 속도 배수(설계 3.6). 0.5 + 0.5 x 반경 안 인원 / 서 있는 인원. 반경 안에 아무도 없으면 0이다.
export function beaconRate(run, bc) {
  const ps = run.players;
  const r2 = bc.radius * bc.radius;
  let up = 0;
  let inside = 0;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (!standing(p)) continue;
    up++;
    const dx = p.x - bc.x;
    const dz = p.z - bc.z;
    if (dx * dx + dz * dz <= r2) inside++;
  }
  if (inside === 0) return 0;
  return 0.5 + 0.5 * inside / up;
}

// 상자의 열림 표시(it.used)를 자리 seat에서 본 값으로 맞춘다(설계 3.2). 상자마다 연 자리 비트(usedMask)를 둔다.
// 봉인함은 누가 한 번 열면 모두에게 열린 것이다. 솔로는 부르지 않는다.
export function syncChests(run, seat) {
  const list = run.interactables;
  const bit = 1 << seat;
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (!it.active) continue;
    it.used = (it.usedMask & bit) !== 0;
  }
}
