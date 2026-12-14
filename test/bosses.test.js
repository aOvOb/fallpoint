import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInputState } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { beginRun } from '../src/runlogic.js';
import { BOSSES, STAGES } from '../src/data.js';
import { buildStageLayout, heightAt } from '../src/terrain.js';
import { FX, PHASE, STRIKE, OWNER, BOSS_DMG_MULT, THREAT_DMG_FACTOR } from '../src/constants.js';
import { spawnBoss, stepBoss } from '../src/bosses.js';

const DT = 1 / 60;
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);

function fakeMode() {
  return {
    id: 'fakeA', name: '가짜', showDepth: false, hasClearReward: true, unlocksTier: true,
    canEnter: () => true, stageIndexFor: (d) => d - 1, isFinalDepth: () => false,
    depthQBonus: () => 0, eliteCap: () => 0.35, spawnWeights: () => null, bossEnhanced: () => false,
    bossDrops: () => 2, bossRelic: () => false, onDepthComplete: () => ({ recordUpdated: false, rewards: [] }), previewNext: () => null,
  };
}

// 보스는 (0, 0), 플레이어는 (20, 0)에 선다. 피해 경감 0.
function newRun(tier = 1, threat = 1) {
  const run = beginRun(createDefaultSave(), fakeMode(), tier, 11, createInputState());
  const st = run.player.stats;
  st.dr = 0;
  run.player.hp = st.maxHp;
  run.player.x = 20; run.player.y = 0; run.player.z = 0;
  run.threat = threat;
  run.phase = PHASE.CHARGING;
  return run;
}

// 다음 패턴 고르기에서 rng.int가 항상 k를 주게 한다(오르문 0 광선 1 파편, 에이론 0 탄막 1 포격 2 광선).
function force(run, k) {
  run.rng.int = (lo, hi) => (k < hi ? k : hi);
}

function steps(run, sec) {
  const n = Math.round(sec / DT);
  for (let i = 0; i < n; i++) stepBoss(run, DT);
}

function stepsUntil(run, cond, maxSec) {
  const n = Math.round(maxSec / DT);
  for (let i = 0; i < n; i++) {
    if (cond()) return true;
    stepBoss(run, DT);
  }
  return cond();
}

function activeCount(list) {
  let n = 0;
  for (let i = 0; i < list.length; i++) if (list[i].active) n++;
  return n;
}

function aliveEnemies(run) {
  let n = 0;
  for (let i = 0; i < run.enemies.length; i++) if (run.enemies[i].alive) n++;
  return n;
}

// 플레이어를 보스에서 거리 d, 광선 b 방향에 둔다.
function standOnBeam(run, b, d, y) {
  const p = run.player;
  p.x = run.boss.x + Math.cos(b.angle) * d;
  p.z = run.boss.z + Math.sin(b.angle) * d;
  p.y = y;
}

test('spawnBoss: 체력 = 기본 x 등급 배수 x 고정 C, 피해 배수, 등장 fx', () => {
  const run = newRun(3, 2);
  const e = spawnBoss(run, 'ormun', 0, 0);
  assert.equal(e, run.boss);
  assert.equal(e.alive, true);
  assert.equal(e.isBoss, true);
  assert.equal(e.type, 'ormun');
  assert.equal(e.serial, 1);
  near(e.maxHp, 5000 * Math.pow(1.8, 2) * 2);
  near(e.hp, e.maxHp);
  near(e.dmg, Math.pow(1.5, 2) * (1 + THREAT_DMG_FACTOR * 1) * BOSS_DMG_MULT);
  assert.equal(e.fixedC, 2);
  near(e.y, BOSSES.ormun.hover);
  assert.equal(run.aliveCount, 0);
  let fx = 0;
  for (let i = 0; i < run.fx.count; i++) if (run.fx.list[i].type === FX.BOSS_SPAWN) fx++;
  assert.equal(fx, 1);
  const e2 = spawnBoss(run, 'eiron', 5, 5);
  assert.equal(e2.serial, 2);
  near(e2.maxHp, 9000 * Math.pow(1.8, 2) * 2);
  near(e2.y, BOSSES.eiron.hover);
});

test('spawnBoss: 고정 C는 이후 위협도가 바뀌어도 그대로, fastClear면 체력 1%', () => {
  const run = newRun(1, 1.5);
  run.debug.fastClear = true;
  const e = spawnBoss(run, 'eiron', 0, 0);
  near(e.maxHp, 9000 * 1.5 * 0.01);
  run.threat = 9;
  steps(run, 1);
  near(e.maxHp, 9000 * 1.5 * 0.01);
  assert.equal(e.fixedC, 1.5);
});

test('spawnBoss: 재사용 때 모든 상태를 처음으로 돌린다', () => {
  const run = newRun();
  const e = spawnBoss(run, 'ormun', 0, 0);
  e.phase2 = true; e.summoned = true; e.aimY = 4; e.pattern = 1; e.beams[0].active = true; e.stunT = 3;
  spawnBoss(run, 'ormun', 0, 0);
  assert.equal(e.phase2, false);
  assert.equal(e.summoned, false);
  assert.equal(e.aimY, 0);
  assert.equal(e.pattern, 0);
  assert.equal(e.beams[0].active, false);
  assert.equal(e.stunT, 0);
});

test('보스는 기절과 감속에 면역이다', () => {
  const run = newRun();
  const e = spawnBoss(run, 'ormun', 0, 0);
  e.stunT = 5; e.slowT = 5;
  stepBoss(run, DT);
  assert.equal(e.stunT, 0);
  assert.equal(e.slowT, 0);
});

test('오르문 광선: 1초 예고선 뒤 5초 동안 돈다, 한 줄, 길이 35', () => {
  const run = newRun();
  const e = spawnBoss(run, 'ormun', 0, 0);
  force(run, 0);
  assert.ok(stepsUntil(run, () => e.beams[0].warn, 10));
  assert.equal(e.beams[1].warn, false);
  assert.equal(e.beams[0].active, false);
  const a0 = e.beams[0].angle;
  steps(run, 0.9);
  assert.equal(e.beams[0].warn, true);
  assert.equal(e.beams[0].active, false);
  near(e.beams[0].angle, a0, 1e-9);
  steps(run, 0.2);
  assert.equal(e.beams[0].active, true);
  assert.equal(e.beams[0].warn, false);
  const a1 = e.beams[0].angle;
  steps(run, 2.5);
  // 5초에 한 바퀴이므로 2.5초에 반 바퀴
  near(Math.abs(e.beams[0].angle - a1), Math.PI, 0.05);
  steps(run, 3);
  assert.equal(e.beams[0].active, false);
  assert.equal(e.pattern, 0);
});

test('오르문 광선: 지상에서 맞고, 점프로 넘으면 안 맞고, 0.5초 재피격 대기', () => {
  const run = newRun();
  const e = spawnBoss(run, 'ormun', 0, 0);
  force(run, 0);
  assert.ok(stepsUntil(run, () => e.beams[0].active, 10));
  const b = e.beams[0];
  const hp0 = run.player.hp;
  standOnBeam(run, b, 10, 1.5);
  steps(run, 1.5);
  assert.equal(run.player.hp, hp0, '발이 지면 + 1 이상이면 안 맞는다');
  // 지면에서는 맞는다. 0.4초 동안 한 번, 0.6초면 두 번.
  standOnBeam(run, b, 10, 0);
  stepBoss(run, DT);
  near(run.player.hp, hp0 - 30 * BOSS_DMG_MULT);
  const n = Math.round(0.4 / DT);
  for (let i = 0; i < n; i++) { standOnBeam(run, b, 10, 0); stepBoss(run, DT); }
  near(run.player.hp, hp0 - 30 * BOSS_DMG_MULT);
  for (let i = 0; i < Math.round(0.2 / DT); i++) { standOnBeam(run, b, 10, 0); stepBoss(run, DT); }
  near(run.player.hp, hp0 - 60 * BOSS_DMG_MULT);
});

test('오르문 광선: 사거리 35 밖, 각도 밖은 안 맞는다', () => {
  const run = newRun();
  const e = spawnBoss(run, 'ormun', 0, 0);
  force(run, 0);
  assert.ok(stepsUntil(run, () => e.beams[0].active, 10));
  const b = e.beams[0];
  const hp0 = run.player.hp;
  e.vx = 0;
  standOnBeam(run, b, 36, 0);
  stepBoss(run, DT);
  assert.equal(run.player.hp, hp0);
  // 거리 10에서 허용 각도는 0.06 라디안, 0.3 라디안 비껴 있으면 안 맞는다
  const p = run.player;
  p.x = e.x + Math.cos(b.angle + 0.3) * 10;
  p.z = e.z + Math.sin(b.angle + 0.3) * 10;
  p.y = 0;
  stepBoss(run, 0);
  assert.equal(run.player.hp, hp0);
});

test('오르문 광선 판정은 보스 중심 기준이다(보스가 원점이 아니어도)', () => {
  const run = newRun();
  const e = spawnBoss(run, 'ormun', 30, -10);
  force(run, 0);
  assert.ok(stepsUntil(run, () => e.beams[0].active, 10));
  const hp0 = run.player.hp;
  standOnBeam(run, e.beams[0], 12, 0);
  stepBoss(run, 0);
  near(run.player.hp, hp0 - 30 * BOSS_DMG_MULT);
});

test('오르문 강화면 광선 2줄(반대 방향)이고 파편 5개, 아니면 1줄과 3개', () => {
  const a = newRun();
  const ea = spawnBoss(a, 'ormun', 0, 0);
  force(a, 0);
  assert.ok(stepsUntil(a, () => ea.beams[0].warn, 10));
  assert.equal(ea.beams[1].warn, false);
  assert.equal(ea.beams[1].active, false);

  const b = newRun();
  b.bossEnhanced = true;
  const eb = spawnBoss(b, 'ormun', 0, 0);
  assert.equal(eb.enhanced, true);
  force(b, 0);
  assert.ok(stepsUntil(b, () => eb.beams[0].warn, 10));
  assert.equal(eb.beams[1].warn, true);
  near(Math.abs(eb.beams[1].angle - eb.beams[0].angle), Math.PI, 1e-9);
  near(eb.beams[0].speed, -eb.beams[1].speed);
  assert.ok(Math.abs(eb.beams[0].speed) > 1);
  steps(b, 1.1);
  assert.equal(eb.beams[0].active && eb.beams[1].active, true);
  // 두 번째 줄도 맞는다
  const hp0 = b.player.hp;
  standOnBeam(b, eb.beams[1], 10, 0);
  stepBoss(b, 0);
  near(b.player.hp, hp0 - 30 * BOSS_DMG_MULT);

  const shardsOf = (run, enhanced) => {
    run.bossEnhanced = enhanced;
    const e = spawnBoss(run, 'ormun', 0, 0);
    force(run, 1);
    assert.ok(stepsUntil(run, () => activeCount(run.strikes) > 0, 10));
    return e;
  };
  const c = newRun();
  shardsOf(c, false);
  assert.equal(activeCount(c.strikes), 3);
  const d = newRun();
  shardsOf(d, true);
  assert.equal(activeCount(d.strikes), 5);
});

test('오르문 파편: 하나는 플레이어 위치, 반경 4, 지연 1.2초, 피해 40, 적 지연 타격', () => {
  const run = newRun(1, 1);
  run.bossEnhanced = true;
  spawnBoss(run, 'ormun', 0, 0);
  force(run, 1);
  assert.ok(stepsUntil(run, () => activeCount(run.strikes) > 0, 10));
  const list = [];
  for (let i = 0; i < run.strikes.length; i++) if (run.strikes[i].active) list.push(run.strikes[i]);
  assert.equal(list.length, 5);
  near(list[0].x, 20);
  near(list[0].z, 0);
  for (const s of list) {
    assert.equal(s.owner, OWNER.ENEMY);
    assert.equal(s.kind, STRIKE.ENEMY_AREA);
    near(s.radius, 4);
    near(s.delay, 1.2);
    near(s.dmg, 40 * BOSS_DMG_MULT);
    assert.equal(s.variant, 0);
  }
  // 나머지는 플레이어에서 5~9 m 떨어져 있다
  for (let i = 1; i < list.length; i++) {
    const d = Math.hypot(list[i].x - 20, list[i].z);
    assert.ok(d > 5 && d < 9, `거리 ${d}`);
  }
});

test('오르문 소환: 체력 50% 이하에서 깨진이 4마리를 한 번만', () => {
  const run = newRun();
  run.debug.god = true;
  const e = spawnBoss(run, 'ormun', 0, 0);
  force(run, 1);
  steps(run, 20);
  assert.equal(aliveEnemies(run), 0, '50% 전에는 소환 없음');
  e.hp = e.maxHp * 0.49;
  assert.ok(stepsUntil(run, () => e.summoned, 15));
  assert.equal(e.phase2, true);
  assert.equal(aliveEnemies(run), 4);
  for (let i = 0; i < run.enemies.length; i++) {
    if (run.enemies[i].alive) assert.equal(run.enemies[i].type, 'crack');
  }
  steps(run, 40);
  assert.equal(aliveEnemies(run), 4, '다시 소환하지 않는다');
});

test('오르문 소환: 적이 가득 차도 한 번만 시도하고 다음 패턴은 소환이 아니다', () => {
  const run = newRun();
  run.debug.god = true;
  const e = spawnBoss(run, 'ormun', 0, 0);
  force(run, 1);
  for (let i = 0; i < 40; i++) run.enemies[i].alive = true;
  run.aliveCount = 40;
  e.hp = e.maxHp * 0.4;
  assert.ok(stepsUntil(run, () => e.summoned, 15));
  assert.equal(e.aimY, 4);
  assert.equal(e.teleKind, 0);
  let n = 0;
  const kinds = [];
  for (let i = 0; i < 20 * 60 && n < 3; i++) {
    stepBoss(run, DT);
    if (e.pattern !== 0 && e.pattern !== kinds[kinds.length - 1]) { kinds.push(e.pattern); n++; }
  }
  assert.equal(kinds.includes(3), false, '소환 패턴이 다시 나오지 않는다');
  assert.equal(n, 3);
});

test('에이론 소환과 탄막 고리 예고는 teleKind 4, 5로 노출된다', () => {
  const run = newRun();
  run.debug.god = true;
  const e = spawnBoss(run, 'eiron', 0, 0);
  e.hp = e.maxHp * 0.4;
  assert.ok(stepsUntil(run, () => e.pattern === 3, 15));
  steps(run, 0.5);
  assert.equal(e.teleKind, 4);
  assert.ok(e.tele > 0);
  assert.ok(stepsUntil(run, () => e.summoned, 5));
  force(run, 0);
  assert.ok(stepsUntil(run, () => e.pattern === 4, 15));
  steps(run, 0.5);
  assert.equal(e.teleKind, 5);
});

test('에이론 탄막 고리: 12방향 3번, 0.8초 간격, 15도씩 돌려 쏜다', () => {
  const run = newRun();
  const e = spawnBoss(run, 'eiron', 0, 0);
  assert.equal(e.speed, 0);
  force(run, 0);
  assert.ok(stepsUntil(run, () => activeCount(run.enemyShots) > 0, 10));
  assert.equal(activeCount(run.enemyShots), 12);
  const t0 = run.fx.count;
  assert.ok(t0 > 0);
  steps(run, 0.8 + 0.05);
  assert.equal(activeCount(run.enemyShots), 24);
  steps(run, 0.8);
  assert.equal(activeCount(run.enemyShots), 36);
  steps(run, 5);
  assert.equal(activeCount(run.enemyShots), 36, '3번이면 끝');
  const sh = run.enemyShots;
  const ang = (s) => Math.atan2(s.vz, s.vx);
  const norm = (a) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  near(norm(ang(sh[12]) - ang(sh[0])), 15 * Math.PI / 180, 1e-6);
  near(norm(ang(sh[24]) - ang(sh[12])), 15 * Math.PI / 180, 1e-6);
  // 인접 탄 사이 30도
  near(norm(ang(sh[1]) - ang(sh[0])), 30 * Math.PI / 180, 1e-6);
  for (let i = 0; i < 36; i++) {
    near(Math.hypot(sh[i].vx, sh[i].vz), 9, 1e-9);
    near(sh[i].dmg, 25 * BOSS_DMG_MULT);
    assert.equal(sh[i].variant, 0);
  }
});

test('에이론 탄막은 몸 높이로 나가고 걸어 피할 틈이 있다', () => {
  const run = newRun();
  spawnBoss(run, 'eiron', 0, 0);
  force(run, 0);
  assert.ok(stepsUntil(run, () => activeCount(run.enemyShots) > 0, 10));
  for (const s of run.enemyShots) if (s.active) near(s.y, 1.0);
});

test('에이론 2단계: 소환 한 번(정예 2마리), 그 뒤 16방향, 광선이 패턴에 추가', () => {
  const run = newRun();
  run.debug.god = true;
  run.spawnWeights = { crack: 0, spitter: 0, shell: 1, eye: 0, seed: 0 };
  const e = spawnBoss(run, 'eiron', 0, 0);
  force(run, 0);
  steps(run, 15);
  assert.equal(aliveEnemies(run), 0);
  e.hp = e.maxHp * 0.5;
  assert.ok(stepsUntil(run, () => e.summoned, 15));
  assert.equal(aliveEnemies(run), 2);
  for (let i = 0; i < run.enemies.length; i++) {
    const m = run.enemies[i];
    if (!m.alive) continue;
    assert.equal(m.isElite, true);
    assert.equal(m.type, 'shell');
  }
  steps(run, 30);
  assert.equal(aliveEnemies(run), 2);

  // 16방향: 이전 탄을 치우고 탄막만 다시 본다
  for (const s of run.enemyShots) s.active = false;
  e.pattern = 0; e.patternT = 0; e.burstLeft = 0;
  force(run, 0);
  assert.ok(stepsUntil(run, () => activeCount(run.enemyShots) > 0, 10));
  assert.equal(activeCount(run.enemyShots), 16);

  // 광선: 2단계에서만 고를 수 있다
  e.pattern = 0; e.patternT = 0; e.burstLeft = 0;
  steps(run, 10);
  for (const s of run.enemyShots) s.active = false;
  e.pattern = 0; e.patternT = 0; e.burstLeft = 0;
  force(run, 2);
  assert.ok(stepsUntil(run, () => e.beams[0].warn, 10));
  assert.equal(e.beams[1].warn, false);
  steps(run, 1.1);
  const hp0 = run.player.hp;
  run.debug.god = false;
  standOnBeam(run, e.beams[0], 10, 0);
  stepBoss(run, 0);
  near(run.player.hp, hp0 - 35 * BOSS_DMG_MULT);
});

test('에이론 1단계에는 광선이 없다', () => {
  const run = newRun();
  const e = spawnBoss(run, 'eiron', 0, 0);
  force(run, 2);
  steps(run, 30);
  assert.equal(e.beams[0].warn || e.beams[0].active, false);
});

test('에이론 궤도 포격: 플레이어 위치에 반경 5 경고 원 5개를 0.6초 간격, 1초 지연, 피해 45', () => {
  const run = newRun();
  spawnBoss(run, 'eiron', 0, 0);
  force(run, 1);
  assert.ok(stepsUntil(run, () => activeCount(run.strikes) > 0, 10));
  assert.equal(activeCount(run.strikes), 1);
  steps(run, 0.6 + 0.05);
  assert.equal(activeCount(run.strikes), 2);
  steps(run, 3);
  assert.equal(activeCount(run.strikes), 5);
  for (const s of run.strikes) {
    if (!s.active) continue;
    assert.equal(s.owner, OWNER.ENEMY);
    assert.equal(s.kind, STRIKE.ENEMY_AREA);
    near(s.radius, 5);
    near(s.dmg, 45 * BOSS_DMG_MULT);
    near(s.x, 20);
  }
});

test('같은 패턴이 연달아 나오지 않는다', () => {
  const run = newRun();
  run.debug.god = true;
  const e = spawnBoss(run, 'ormun', 0, 0);
  force(run, 0);
  let beams = 0;
  let shards = 0;
  let prev = 0;
  const n = Math.round(60 / DT);
  for (let i = 0; i < n; i++) {
    stepBoss(run, DT);
    if (e.pattern !== prev && e.pattern !== 0) {
      if (e.pattern === 1) beams++;
      if (e.pattern === 2) shards++;
    }
    prev = e.pattern;
  }
  assert.ok(beams >= 2 && shards >= 2, `빔 ${beams}, 파편 ${shards}`);
  assert.ok(Math.abs(beams - shards) <= 1);
});

test('플레이어가 쓰러지거나 보스가 죽으면 멈춘다', () => {
  const run = newRun();
  const e = spawnBoss(run, 'eiron', 0, 0);
  const t = e.patternT;
  run.player.hp = 0;
  steps(run, 1);
  assert.equal(e.patternT, t);
  run.player.hp = 100;
  run.phase = PHASE.DEAD;
  steps(run, 1);
  assert.equal(e.patternT, t);
  run.phase = PHASE.CHARGING;
  e.alive = false;
  steps(run, 1);
  assert.equal(e.patternT, t);
});

test('오르문은 플레이어와 9~16 m 거리를 유지하며 떠다닌다', () => {
  const run = newRun();
  run.debug.god = true;
  const e = spawnBoss(run, 'ormun', 0, 0);
  // 멀면 다가온다
  run.player.x = 40;
  const d0 = Math.hypot(40 - e.x, 0 - e.z);
  steps(run, 1);
  assert.ok(Math.hypot(40 - e.x, e.z) < d0);
  near(Math.hypot(e.vx, e.vz), 4, 1e-6);
  // 가까우면 물러난다
  run.player.x = e.x + 5;
  run.player.z = e.z;
  const d1 = 5;
  steps(run, 0.5);
  assert.ok(Math.hypot(run.player.x - e.x, run.player.z - e.z) > d1 - 0.001);
  assert.ok(e.y > 5);
});

test('오르문 광선: 발밑 지면이 보스 지면과 1.75 m 넘게 다르면 맞지 않고, 이하면 맞는다', () => {
  const run = newRun();
  run.layout = buildStageLayout(STAGES[1]);
  const e = spawnBoss(run, 'ormun', 0, 0);
  force(run, 0);
  assert.ok(stepsUntil(run, () => e.beams[0].active, 10));
  const b = e.beams[0];
  const gb = heightAt(run.layout, e.x, e.z);
  let hits = 0;
  let misses = 0;
  for (let d = 3; d <= 30; d += 0.5) {
    const px = e.x + Math.cos(b.angle) * d;
    const pz = e.z + Math.sin(b.angle) * d;
    const gp = heightAt(run.layout, px, pz);
    const diff = Math.abs(gp - gb);
    if (diff > 1.6 && diff < 1.9) continue; // 경계 근처는 제외
    run.player.hp = run.player.stats.maxHp;
    run.player.invulnT = 0;
    b.hitT = 0;
    run.player.x = px; run.player.z = pz; run.player.y = gp;
    const hp0 = run.player.hp;
    stepBoss(run, DT);
    if (diff <= 1.6) { assert.ok(run.player.hp < hp0, `d ${d} diff ${diff} 맞아야 함`); hits++; }
    else { assert.equal(run.player.hp, hp0, `d ${d} diff ${diff} 안 맞아야 함`); misses++; }
  }
  assert.ok(hits > 0 && misses > 0, `hits ${hits} misses ${misses}`);
});
