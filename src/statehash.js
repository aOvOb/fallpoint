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
  return h >>> 0;
}
