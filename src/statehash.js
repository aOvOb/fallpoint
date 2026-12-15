// 원정 상태 해시(멀티플레이 설계 4.6, 6장). 순수 모듈.
// 같은 시드, 같은 저장, 같은 입력이면 모든 기기에서 같은 값이 나와야 한다. 골든 시험과 어긋남 감지가 같이 쓴다.
// 정산이 바꾸는 칸(loot, tally, saveDirty, 가방)은 클라이언트마다 다른 시점에 바뀌므로 넣지 않는다.
// 수는 float64 비트 그대로 FNV-1a 32비트에 섞는다. 할당하지 않는다.

const F64 = new Float64Array(1);
const U32 = new Uint32Array(F64.buffer);
const FNV_OFFSET = 0x811C9DC5;
const FNV_PRIME = 0x01000193;

let h = FNV_OFFSET;

function mixU32(v) {
  h = Math.imul(h ^ (v & 0xFF), FNV_PRIME);
  h = Math.imul(h ^ ((v >>> 8) & 0xFF), FNV_PRIME);
  h = Math.imul(h ^ ((v >>> 16) & 0xFF), FNV_PRIME);
  h = Math.imul(h ^ (v >>> 24), FNV_PRIME);
}

function num(x) {
  F64[0] = x;
  mixU32(U32[0]);
  mixU32(U32[1]);
}

function str(s) {
  for (let i = 0; i < s.length; i++) mixU32(s.charCodeAt(i));
  mixU32(0xFFFF);
}

function enemy(e) {
  num(e.index); str(e.type); num(e.serial);
  num(e.x); num(e.y); num(e.z); num(e.vx); num(e.vz);
  num(e.hp); num(e.shield); num(e.ai); num(e.aiT); num(e.attackT);
  num(e.stunT); num(e.slowT); num(e.burnT); num(e.markT);
}

function player(p) {
  num(p.x); num(p.y); num(p.z); num(p.vx); num(p.vy); num(p.vz); num(p.yaw);
  num(p.onGround ? 1 : 0); num(p.hp); num(p.level); num(p.xp); num(p.fireT);
  num(p.dashT); num(p.invulnT); num(p.glideT); num(p.airJumps);
  for (let i = 0; i < p.kitT.length; i++) num(p.kitT[i]);
  for (let i = 0; i < p.kitN.length; i++) num(p.kitN[i]);
  num(p.target !== null ? p.target.index : -1);
  // 노을 변형 스킬의 선(되베기 칼빛, 실금 절단선). 선이 없으면 섞지 않아 다른 해시는 그대로다
  const nt = p.noeulT;
  if (nt[0] > 0 || nt[10] > 0 || nt[15] > 0) for (let i = 0; i < nt.length; i++) num(nt[i]);
  // 이동기와 공중 기술 변형(kit_move.js)의 남은 발사 수, 꼬리매듭 줄, 적마다 맞은 표시. 다음 단계의 결과를 바꾸는 값이다.
  // 변형을 쓰지 않으면 모두 0이라 섞지 않아 다른 해시는 그대로다. 교차 포격의 crossT, crossN은 한 단계 안에서만 읽어 넣지 않는다
  const mt = p.moveT;
  const mh = p.moveHit;
  let mv = false;
  for (let i = 0; i < mt.length && !mv; i++) if (mt[i] !== 0) mv = true;
  for (let i = 0; i < mh.length && !mv; i++) if (mh[i] !== 0) mv = true;
  if (mv) {
    for (let i = 0; i < mt.length; i++) num(mt[i]);
    for (let i = 0; i < mh.length; i++) num(mh[i]);
  }
}

// 협동에서만 더 섞는 칸(솔로 해시는 그대로다). 자리 0 밖의 플레이어, 쓰러짐과 자리 비움, 섬광, 상자를 연 자리, 드롭 주인, 단계 번호.
// 섬광은 시뮬레이션이 읽는 값(상자 비용 판단)이라 넣는다. 정산이 바꾸는 칸은 넣지 않는다.
function coop(run) {
  const ps = run.players;
  num(run.tick); num(run.coopN); num(run.resultT); num(run.pickT);
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (i > 0) player(p);
    num(p.flux); num(p.down ? 1 : 0); num(p.downN); num(p.reviveT); num(p.away ? 1 : 0); num(p.left ? 1 : 0);
    num(p.pendingPicks); num(p.choice.open ? 1 : 0);
  }
  const it = run.interactables;
  for (let i = 0; i < it.length; i++) if (it[i].active) { num(i); num(it[i].usedMask); }
  const d = run.drops;
  for (let i = 0; i < d.length; i++) if (d[i].active) { num(i); num(d[i].seat); }
  const en = run.enemies;
  for (let i = 0; i < en.length; i++) if (en[i].alive) num(en[i].tgt);
}

// 32비트 부호 없는 정수를 돌려준다.
export function hashRun(run) {
  h = FNV_OFFSET;
  num(run.depth); num(run.phase); num(run.runTime); num(run.stageTime); num(run.threatTime); num(run.threat);
  num(run.flux); num(run.stageKills); num(run.totalKills); num(run.aliveCount);
  player(run.player);
  const en = run.enemies;
  for (let i = 0; i < en.length; i++) if (en[i].alive) enemy(en[i]);
  if (run.boss.alive) enemy(run.boss);
  const pools = [run.enemyShots, run.playerShots, run.strikes, run.zones, run.deploys, run.drops]; // alloc-ok: 해시는 깊이 끝에 한 번
  for (let k = 0; k < pools.length; k++) {
    const pool = pools[k];
    for (let i = 0; i < pool.length; i++) {
      const o = pool[i];
      if (!o.active) continue;
      num(k); num(i); num(o.x || 0); num(o.z || 0);
    }
  }
  const b = run.beacon;
  num(b.state); num(b.charge); num(b.bossSpawned ? 1 : 0); num(b.bossDead ? 1 : 0);
  if (run.players.length > 1) coop(run);
  return h >>> 0;
}
