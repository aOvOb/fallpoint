import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInputState } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { beginRun } from '../src/runlogic.js';
import { buildStageLayout, steepAt, heightAt } from '../src/terrain.js';
import { resetFlow, updateFlow } from '../src/nav.js';
import { STAGES, ENEMIES, ELITES, ELITE_TYPES } from '../src/data.js';
import { PLAY_HALF, ENEMY_CAP, ELITE_SCALE, OWNER, STRIKE, ZONE, COMPLETE_FADE_TIME, PHASE, FX, SPAWN_TICK, LEASH_DIST, EYE_CAP_BOSS, THREAT_DMG_FACTOR } from '../src/constants.js';
import { killEnemy, spawnStrike, spawnZone } from '../src/combat.js';
import {
  spawnEnemy, forceSpawn, stepEnemies, stepEnemyShots, fadeAllEnemies,
} from '../src/enemies.js';
import { stepSpawner, findSpawnPoint } from '../src/spawner.js';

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

function newRun(tier = 1, threat = 1) {
  const run = beginRun(createDefaultSave(), fakeMode(), tier, 11, createInputState());
  const st = run.player.stats;
  st.dr = 0;
  run.player.hp = st.maxHp;
  run.player.x = 0; run.player.y = 0; run.player.z = 0;
  run.threat = threat;
  return run;
}

function steps(run, sec, fn = stepEnemies) {
  const n = Math.round(sec / DT);
  for (let i = 0; i < n; i++) fn(run, DT);
}

function fxCount(run, type) {
  let n = 0;
  for (let i = 0; i < run.fx.count; i++) if (run.fx.list[i].type === type) n++;
  return n;
}

test('spawnEnemy: 등급, 위협도, 크기를 곱하고 serial을 올린다', () => {
  const run = newRun(3, 2);
  const e = spawnEnemy(run, 'crack', 10, 5, null);
  assert.equal(e.alive, true);
  assert.equal(e.serial, 1);
  assert.equal(run.aliveCount, 1);
  near(e.maxHp, 60 * Math.pow(1.8, 2) * 2);
  near(e.hp, e.maxHp);
  near(e.dmg, 8 * Math.pow(1.5, 2) * (1 + THREAT_DMG_FACTOR));
  assert.equal(e.isElite, false);
  assert.equal(e.variant, null);
  assert.equal(e.scale, 1);
  assert.equal(fxCount(run, FX.SPAWN), 1);
});

test('spawnEnemy: 정예는 크기 1.3, 체력과 피해 배수, 차폐는 보호막과 목록 등록', () => {
  const run = newRun();
  const b = spawnEnemy(run, 'crack', 10, 0, 'blaze');
  near(b.maxHp, 60 * 4.0);
  near(b.dmg, 8 * 1.5);
  assert.equal(b.isElite, true);
  near(b.scale, ELITE_SCALE);
  near(b.radius, ENEMIES.crack.radius * ELITE_SCALE);
  near(b.height, ENEMIES.crack.height * ELITE_SCALE);
  assert.equal(b.shieldMax, 0);
  const s = spawnEnemy(run, 'shell', 12, 0, 'shield');
  near(s.maxHp, 400 * 3.0);
  near(s.shieldMax, s.maxHp * 0.5);
  near(s.shield, s.shieldMax);
  assert.equal(run.shieldEliteCount, 1);
  assert.equal(run.shieldElites[0], s);
});

test('spawnEnemy: 재사용 레코드의 모든 필드를 초기화한다', () => {
  const run = newRun();
  const e = spawnEnemy(run, 'shell', 10, 0, 'blaze');
  const idx = e.index;
  e.sealRef = { sealAlive: 2 };
  e.stunT = 5; e.slowT = 5; e.burnT = 5; e.burnDps = 9; e.burnTickT = 0.3;
  e.shield = 77; e.shieldMax = 90; e.shieldRegenT = 3;
  e.despawnT = 2; e.hitFlashT = 1; e.tele = 1; e.teleKind = 2;
  e.ai = 3; e.aiT = 1; e.burstLeft = 2; e.aimX = 4;
  e.beams[0].active = true; e.beams[1].warn = true; e.beams[1].angle = 2;
  e.pattern = 4; e.patternStep = 3; e.phase2 = true; e.summoned = true; e.fixedC = 5; e.enhanced = true; e.orbAngle = 1;
  e.alive = false;
  run.aliveCount = 0;
  const f = spawnEnemy(run, 'crack', 3, 4, null);
  assert.equal(f, e);
  assert.equal(f.index, idx);
  assert.equal(f.serial, 2);
  assert.equal(f.sealRef, null);
  assert.equal(f.isElite, false);
  assert.equal(f.variant, null);
  assert.equal(f.shield, 0);
  assert.equal(f.shieldMax, 0);
  for (const k of ['stunT', 'slowT', 'burnT', 'burnDps', 'burnTickT', 'despawnT', 'hitFlashT', 'tele', 'teleKind',
    'ai', 'aiT', 'burstLeft', 'aimX', 'pattern', 'patternStep', 'orbAngle', 'shieldRegenT']) {
    assert.equal(f[k], 0, k);
  }
  assert.equal(f.phase2, false);
  assert.equal(f.summoned, false);
  assert.equal(f.enhanced, false);
  assert.equal(f.fixedC, 1);
  assert.equal(f.isBoss, false);
  for (const b of f.beams) {
    assert.deepEqual({ ...b }, { active: false, warn: false, angle: 0, speed: 0, hitT: 0 });
  }
  assert.equal(f.x, 3);
  assert.equal(f.z, 4);
});

test('spawnEnemy는 가득 차면 null, forceSpawn은 가장 먼 일반 적을 지운다', () => {
  const run = newRun();
  for (let i = 0; i < ENEMY_CAP; i++) {
    const e = spawnEnemy(run, 'crack', i + 5, 0, i === ENEMY_CAP - 1 ? 'blaze' : null);
    assert.ok(e);
  }
  assert.equal(run.aliveCount, ENEMY_CAP);
  assert.equal(spawnEnemy(run, 'crack', 1, 1, null), null);
  const f = forceSpawn(run, 'eye', 2, 2, null);
  assert.equal(f.index, ENEMY_CAP - 2);
  assert.equal(f.type, 'eye');
  assert.equal(run.aliveCount, ENEMY_CAP);
  assert.equal(run.enemies[ENEMY_CAP - 1].alive, true);
});

test('forceSpawn: 빈 칸이 있으면 spawnEnemy와 같다', () => {
  const run = newRun();
  const e = forceSpawn(run, 'seed', 5, 5, null);
  assert.equal(e.index, 0);
  assert.equal(run.aliveCount, 1);
});

test('깨진이: 사거리 안에서 1초마다 근접 공격', () => {
  const run = newRun();
  const e = spawnEnemy(run, 'crack', 1.5, 0, null);
  e.attackT = 0;
  const hp0 = run.player.hp;
  stepEnemies(run, DT);
  near(run.player.hp, hp0 - 8);
  steps(run, 0.9);
  near(run.player.hp, hp0 - 8);
  steps(run, 0.2);
  near(run.player.hp, hp0 - 16);
});

test('깨진이: 멀면 달려온다', () => {
  const run = newRun();
  const e = spawnEnemy(run, 'crack', 20, 0, null);
  e.attackT = 10;
  steps(run, 1);
  near(e.x, 14, 0.1);
  assert.ok(e.vx < 0);
});

test('기절한 적은 움직이거나 공격하지 않는다', () => {
  const run = newRun();
  const e = spawnEnemy(run, 'crack', 1.5, 0, null);
  e.attackT = 0;
  e.stunT = 1;
  const hp0 = run.player.hp;
  stepEnemies(run, 0.5);
  assert.equal(run.player.hp, hp0);
  assert.equal(e.vx, 0);
});

test('침꾼: 거리를 유지하고 탄을 쏘며 탄이 맞으면 피해', () => {
  const run = newRun();
  const e = spawnEnemy(run, 'spitter', 18, 0, null);
  e.attackT = 0;
  const hp0 = run.player.hp;
  stepEnemies(run, DT);
  assert.equal(run.enemyShots.filter((s) => s.active).length, 1);
  assert.ok(e.attackT > 2);
  e.attackT = 100;
  for (let i = 0; i < 120; i++) { stepEnemies(run, DT); stepEnemyShots(run, DT); }
  near(run.player.hp, hp0 - 12);
  assert.equal(run.enemyShots.filter((s) => s.active).length, 0);
  assert.ok(e.x >= 14.9 && e.x <= 22.1);
});

test('침꾼: 너무 가까우면 물러난다', () => {
  const run = newRun();
  const e = spawnEnemy(run, 'spitter', 8, 0, null);
  e.attackT = 100;
  steps(run, 1);
  assert.ok(e.x > 8);
});

test('적 탄: 무적이면 통과하고 수명이 다하면 사라진다', () => {
  const run = newRun();
  const e = spawnEnemy(run, 'spitter', 18, 0, null);
  e.attackT = 0;
  stepEnemies(run, DT);
  e.attackT = 100;
  run.player.invulnT = 10;
  const hp0 = run.player.hp;
  for (let i = 0; i < 60; i++) stepEnemyShots(run, DT);
  assert.equal(run.player.hp, hp0);
  for (let i = 0; i < 200; i++) stepEnemyShots(run, DT);
  assert.equal(run.enemyShots.filter((s) => s.active).length, 0);
});

test('적 탄: 정예 변형 번호가 탄에 담기고 맞으면 변형 효과', () => {
  const run = newRun();
  const e = spawnEnemy(run, 'spitter', 18, 0, 'frost');
  e.attackT = 0;
  stepEnemies(run, DT);
  const shot = run.enemyShots.find((s) => s.active);
  assert.equal(shot.variant, 2);
  near(shot.dmg, 12 * 1.5);
  e.attackT = 100;
  for (let i = 0; i < 120; i++) stepEnemyShots(run, DT);
  assert.ok(run.player.slowT > 0);
});

test('적 탄: 지형에 막힌다', () => {
  const run = newRun();
  run.layout = buildStageLayout(STAGES[0]);
  const s = run.enemyShots[0];
  s.active = true;
  s.x = 5; s.y = -5; s.z = 0; s.vx = 0; s.vy = 0; s.vz = 0; s.life = 3; s.dmg = 5; s.radius = 0.4; s.variant = 0;
  stepEnemyShots(run, DT);
  assert.equal(s.active, false);
});

test('돌등: 예고, 돌진, 피해, 멈춤, 대기 순서', () => {
  const run = newRun();
  const e = spawnEnemy(run, 'shell', 14, 0, null);
  e.patternT = 0;
  e.attackT = 100;
  const hp0 = run.player.hp;
  stepEnemies(run, DT);
  assert.equal(e.ai, 1);
  assert.equal(e.teleKind, 1);
  steps(run, 0.5);
  assert.ok(e.tele > 0.4 && e.tele < 0.6, `tele ${e.tele}`);
  assert.equal(run.player.hp, hp0);
  steps(run, 0.55);
  assert.equal(e.ai, 2);
  assert.equal(e.tele, 0);
  steps(run, 1.25);
  near(run.player.hp, hp0 - 35);
  assert.equal(e.ai, 3);
  near(e.patternT, 6);
  assert.equal(e.vx, 0);
  steps(run, 1.6);
  assert.equal(e.ai, 0);
});

test('돌등: 돌진은 한 번만 맞고 기절하면 예고도 멈춘다', () => {
  const run = newRun();
  const e = spawnEnemy(run, 'shell', 14, 0, null);
  e.patternT = 0;
  e.attackT = 100;
  stepEnemies(run, DT);
  e.stunT = 1;
  const t0 = e.aiT;
  steps(run, 0.5);
  assert.equal(e.aiT, t0);
});

test('돌등: 근접 공격은 2초마다', () => {
  const run = newRun();
  const e = spawnEnemy(run, 'shell', 2, 0, null);
  e.patternT = 100;
  e.attackT = 0;
  const hp0 = run.player.hp;
  stepEnemies(run, DT);
  near(run.player.hp, hp0 - 25);
  steps(run, 1.5);
  near(run.player.hp, hp0 - 25);
});

test('뜬눈: 지면 위 8 m에 떠서 12 m로 돌며 조준선을 보인 뒤 3연사', () => {
  const run = newRun();
  const e = spawnEnemy(run, 'eye', 12, 0, null);
  near(e.y, 8);
  e.attackT = 0.4;
  const hp0 = run.player.hp;
  stepEnemies(run, DT);
  assert.equal(e.teleKind, 2);
  assert.ok(e.tele > 0.1 && e.tele < 0.3, `tele ${e.tele}`);
  near(e.aimY, 1);
  e.attackT = 0;
  stepEnemies(run, DT);
  assert.equal(e.ai, 1);
  near(run.player.hp, hp0 - 6);
  assert.equal(e.burstLeft, 2);
  steps(run, 0.45);
  assert.equal(e.burstLeft, 0);
  assert.equal(e.ai, 0);
  assert.equal(e.tele, 0);
  assert.equal(e.teleKind, 0);
  near(e.attackT, 3, 0.1);
  assert.ok(run.player.hp >= hp0 - 18 - 1e-9);
});

test('뜬눈: 조준이 고정된 뒤 옆으로 빼면 피한다', () => {
  const run = newRun();
  const e = spawnEnemy(run, 'eye', 12, 0, null);
  e.attackT = 0;
  const hp0 = run.player.hp;
  stepEnemies(run, DT);
  near(run.player.hp, hp0 - 6);
  run.player.z = 6;
  steps(run, 0.5);
  near(run.player.hp, hp0 - 6);
});

test('뜬눈: 플레이어 주변 12 m를 유지한다', () => {
  const run = newRun();
  const e = spawnEnemy(run, 'eye', 20, 0, null);
  e.attackT = 100;
  steps(run, 6);
  const d = Math.sqrt(e.x * e.x + e.z * e.z);
  assert.ok(d > 10 && d < 14, `d ${d}`);
  near(e.y, 8);
});

test('씨앗폭: 3 m 안에서 도화선, 1초 뒤 반경 5 m 폭발, 보상 없이 사라진다', () => {
  const run = newRun();
  const e = spawnEnemy(run, 'seed', 2.5, 0, null);
  const hp0 = run.player.hp;
  const flux0 = run.flux;
  stepEnemies(run, DT);
  assert.equal(e.ai, 1);
  assert.equal(e.teleKind, 3);
  steps(run, 0.5);
  assert.ok(e.tele > 0.4 && e.tele < 0.6);
  assert.equal(run.player.hp, hp0);
  steps(run, 0.55);
  near(run.player.hp, hp0 - 30);
  assert.equal(e.alive, false);
  assert.equal(run.aliveCount, 0);
  assert.equal(run.stageKills, 0);
  assert.equal(run.flux, flux0);
  assert.equal(fxCount(run, FX.EXPLODE), 1);
});

test('씨앗폭: 폭발 반경 밖으로 빠지면 피해가 없다', () => {
  const run = newRun();
  const e = spawnEnemy(run, 'seed', 2.5, 0, null);
  stepEnemies(run, DT);
  run.player.x = -10;
  steps(run, 1.1);
  assert.equal(e.alive, false);
  assert.equal(run.player.hp, run.player.stats.maxHp);
});

test('겹친 적은 서로 밀려난다', () => {
  const run = newRun();
  const a = spawnEnemy(run, 'crack', 20, 0, null);
  const b = spawnEnemy(run, 'crack', 20.1, 0, null);
  a.stunT = 100; b.stunT = 100;
  steps(run, 1);
  const d = Math.hypot(a.x - b.x, a.z - b.z);
  assert.ok(d >= (a.radius + b.radius) * 0.98, `d ${d}`);
});

test('차폐 목록은 매 갱신에서 다시 계산된다', () => {
  const run = newRun();
  const s1 = spawnEnemy(run, 'crack', 20, 0, 'shield');
  const s2 = spawnEnemy(run, 'crack', 25, 0, 'shield');
  s1.stunT = 100; s2.stunT = 100;
  assert.equal(run.shieldEliteCount, 2);
  s1.alive = false;
  run.aliveCount--;
  stepEnemies(run, DT);
  assert.equal(run.shieldEliteCount, 1);
  assert.equal(run.shieldElites[0], s2);
  assert.equal(run.shieldElites[1], null);
});

test('처치된 차폐 정예는 목록에서 빠지고 다시 생성해도 중복되지 않는다', () => {
  const run = newRun();
  const s = spawnEnemy(run, 'crack', 20, 0, 'shield');
  killEnemy(run, s, 0);
  assert.equal(run.shieldEliteCount, 0);
  const t = spawnEnemy(run, 'crack', 20, 0, 'shield');
  assert.equal(run.shieldEliteCount, 1);
  stepEnemies(run, DT);
  assert.equal(run.shieldEliteCount, 1);
  assert.equal(run.shieldElites[0], t);
});

test('fadeAllEnemies: 3초 뒤 보상 없이 사라지고 적 탄도 끈다', () => {
  const run = newRun();
  const a = spawnEnemy(run, 'crack', 20, 0, null);
  const b = spawnEnemy(run, 'seed', 30, 0, 'shield');
  const sp = spawnEnemy(run, 'spitter', 18, 0, null);
  sp.attackT = 0;
  stepEnemies(run, DT);
  assert.equal(run.enemyShots.some((s) => s.active), true);
  fadeAllEnemies(run);
  assert.equal(a.despawnT, COMPLETE_FADE_TIME);
  assert.equal(run.enemyShots.some((s) => s.active), false);
  const hp0 = run.player.hp;
  steps(run, 2.9);
  assert.equal(a.alive, true);
  assert.equal(b.alive, true);
  steps(run, 0.2);
  assert.equal(a.alive, false);
  assert.equal(b.alive, false);
  assert.equal(run.aliveCount, 0);
  assert.equal(run.shieldEliteCount, 0);
  assert.equal(run.stageKills, 0);
  assert.equal(run.player.hp, hp0);
});

test('지형 위에서는 발이 지면 높이를 따른다', () => {
  const run = newRun();
  run.layout = buildStageLayout(STAGES[0]);
  const e = spawnEnemy(run, 'crack', 20, 0, null);
  e.attackT = 100;
  steps(run, 0.5);
  assert.ok(Number.isFinite(e.y));
  const eye = spawnEnemy(run, 'eye', 15, 0, null);
  eye.attackT = 100;
  steps(run, 0.2);
  assert.ok(eye.y >= 8 - 1e-9);
});

// 스포너

function weights(o) {
  return { crack: 0, spitter: 0, shell: 0, eye: 0, seed: 0, ...o };
}

test('스포너: EXPLORE와 CHARGING에서만 목표 수까지 무리를 만든다', () => {
  const run = newRun();
  run.spawnWeights = weights({ crack: 1 });
  run.phase = PHASE.COMPLETE;
  stepSpawner(run, 5);
  assert.equal(run.aliveCount, 0);
  run.phase = PHASE.DEAD;
  stepSpawner(run, 5);
  assert.equal(run.aliveCount, 0);
  run.phase = PHASE.EXPLORE;
  stepSpawner(run, DT);
  assert.equal(run.aliveCount, 4);
  stepSpawner(run, DT);
  assert.equal(run.aliveCount, 4);
  for (let i = 0; i < 20; i++) stepSpawner(run, SPAWN_TICK);
  // 목표 수 8 + 5 + 2 = 15. 4마리 무리라 16에서 멈춘다
  assert.equal(run.aliveCount, 16);
  run.phase = PHASE.CHARGING;
  for (let i = 0; i < 20; i++) stepSpawner(run, SPAWN_TICK);
  assert.equal(run.aliveCount, 24);
});

test('스포너: spawnWeights가 없으면 만들지 않는다', () => {
  const run = newRun();
  run.spawnWeights = null;
  stepSpawner(run, 5);
  assert.equal(run.aliveCount, 0);
});

test('스포너: 무리 크기는 남은 칸을 넘지 않고 가중치 0인 종류는 나오지 않는다', () => {
  const run = newRun(6, 3);
  run.spawnWeights = weights({ eye: 1 });
  for (let i = 0; i < 40; i++) stepSpawner(run, SPAWN_TICK);
  assert.ok(run.aliveCount <= ENEMY_CAP);
  for (let i = 0; i < ENEMY_CAP; i++) {
    const e = run.enemies[i];
    if (e.alive) assert.equal(e.type, 'eye');
  }
});

function eyeCount(run) {
  let n = 0;
  for (let i = 0; i < ENEMY_CAP; i++) if (run.enemies[i].alive && run.enemies[i].type === 'eye') n++;
  return n;
}
// 뜬눈이 아닌 적을 치워 생성기가 계속 무리를 만들게 한다
function clearNonEyes(run) {
  for (let i = 0; i < ENEMY_CAP; i++) {
    const e = run.enemies[i];
    if (e.alive && e.type !== 'eye') { e.alive = false; run.aliveCount--; }
  }
}

test('스포너: 보스가 살아 있으면 200번 생성해도 뜬눈은 EYE_CAP_BOSS 이하이고 다른 종류가 대신 나온다', () => {
  const run = newRun(6, 3);
  run.spawnWeights = weights({ eye: 1, crack: 0.01 });
  run.boss.alive = true;
  let max = 0;
  let others = 0;
  for (let k = 0; k < 200; k++) {
    clearNonEyes(run);
    const before = run.aliveCount;
    stepSpawner(run, SPAWN_TICK);
    max = Math.max(max, eyeCount(run));
    others += run.aliveCount - before;
  }
  assert.ok(max <= EYE_CAP_BOSS, `뜬눈 최대 ${max}`);
  assert.ok(max >= 1 && others > 0);
});

test('스포너: 남은 자리가 무리 크기보다 적으면 남은 자리만큼만 뜬눈을 만든다', () => {
  const run = newRun(6, 3);
  run.spawnWeights = weights({ eye: 1 });
  run.boss.alive = true;
  for (let k = 0; k < 10; k++) {
    clearNonEyes(run);
    stepSpawner(run, SPAWN_TICK);
    assert.ok(eyeCount(run) <= EYE_CAP_BOSS);
  }
  assert.equal(eyeCount(run), EYE_CAP_BOSS);
});

test('스포너: 보스가 없으면 뜬눈 상한이 없다', () => {
  const run = newRun(6, 3);
  run.spawnWeights = weights({ eye: 1 });
  for (let k = 0; k < 10; k++) stepSpawner(run, SPAWN_TICK);
  assert.ok(eyeCount(run) > EYE_CAP_BOSS, `뜬눈 ${eyeCount(run)}`);
});

test('스포너: 무리 위치는 플레이어에게서 25~40 m 주변', () => {
  const run = newRun();
  run.spawnWeights = weights({ crack: 1 });
  stepSpawner(run, DT);
  for (let i = 0; i < 4; i++) {
    const d = Math.hypot(run.enemies[i].x, run.enemies[i].z);
    assert.ok(d > 22 && d < 43, `d ${d}`);
  }
});

test('스포너: 정예 확률은 run.eliteCap으로 막힌다', () => {
  const run = newRun(6, 3);
  run.spawnWeights = weights({ crack: 1 });
  run.eliteCap = 0;
  for (let k = 0; k < 30; k++) {
    for (let i = 0; i < ENEMY_CAP; i++) run.enemies[i].alive = false;
    run.aliveCount = 0;
    stepSpawner(run, SPAWN_TICK);
  }
  for (let i = 0; i < ENEMY_CAP; i++) assert.equal(run.enemies[i].isElite, false);
});

test('스포너: 정예는 세 변형이 고르게 나오고 비율은 확률 근처', () => {
  const run = newRun(6, 3);
  run.spawnWeights = weights({ crack: 1 });
  run.eliteCap = 1;
  const seen = { blaze: 0, frost: 0, shield: 0 };
  let total = 0;
  let elites = 0;
  for (let k = 0; k < 300; k++) {
    for (let i = 0; i < ENEMY_CAP; i++) run.enemies[i].alive = false;
    run.aliveCount = 0;
    run.shieldEliteCount = 0;
    stepSpawner(run, SPAWN_TICK);
    for (let i = 0; i < ENEMY_CAP; i++) {
      const e = run.enemies[i];
      if (!e.alive) continue;
      total++;
      if (e.isElite) { elites++; seen[e.variant]++; }
    }
  }
  // 정예 확률 0.02 x 6 + 0.05 x 2 = 0.22
  const rate = elites / total;
  assert.ok(rate > 0.15 && rate < 0.29, `rate ${rate}`);
  for (const v of ELITE_TYPES) assert.ok(seen[v] > elites * 0.2, `${v} ${seen[v]}/${elites}`);
});

test('스포너: 차폐 정예가 목록에 등록된다', () => {
  const run = newRun(6, 3);
  run.spawnWeights = weights({ crack: 1 });
  run.eliteCap = 1;
  for (let k = 0; k < 10; k++) stepSpawner(run, SPAWN_TICK);
  let shields = 0;
  for (let i = 0; i < ENEMY_CAP; i++) {
    const e = run.enemies[i];
    if (e.alive && e.variant === 'shield') shields++;
  }
  assert.equal(run.shieldEliteCount, shields);
  for (let i = 0; i < shields; i++) assert.equal(run.shieldElites[i].variant, 'shield');
});

test('findSpawnPoint: 25~40 m이고 카메라 시야 밖', () => {
  const run = newRun();
  run.camera.yaw = 0.7;
  run.camera.halfFovH = 0.8;
  const fx = -Math.sin(0.7);
  const fz = -Math.cos(0.7);
  const out = { x: 0, z: 0 };
  for (let i = 0; i < 200; i++) {
    assert.equal(findSpawnPoint(run, out), true);
    const d = Math.hypot(out.x, out.z);
    assert.ok(d >= 24.9 && d <= 40.1, `d ${d}`);
    const dot = (out.x * fx + out.z * fz) / d;
    assert.ok(dot < Math.cos(1.0) + 1e-9, `dot ${dot}`);
  }
});

test('findSpawnPoint: 가장자리에서도 이동 범위 안의 점을 돌려준다', () => {
  const run = newRun();
  run.player.x = 70; run.player.z = 70;
  const out = { x: 0, z: 0 };
  for (let i = 0; i < 100; i++) {
    assert.equal(findSpawnPoint(run, out), true);
    assert.ok(Math.abs(out.x) <= 72 && Math.abs(out.z) <= 72);
  }
});

test('findSpawnPoint: 지형 배치가 있어도 동작한다', () => {
  const run = newRun();
  run.layout = buildStageLayout(STAGES[1]);
  const out = { x: 0, z: 0 };
  for (let i = 0; i < 50; i++) {
    assert.equal(findSpawnPoint(run, out), true);
    assert.ok(Number.isFinite(out.x) && Number.isFinite(out.z));
  }
});

test('스포너: 70 m 넘게 떨어진 적은 체력을 유지한 채 새 위치로 옮긴다', () => {
  const run = newRun();
  run.spawnWeights = null;
  const far = spawnEnemy(run, 'shell', 71, 71, null);
  const keep = spawnEnemy(run, 'crack', -71, -71, null);
  keep.sealRef = { sealAlive: 3 };
  far.hp = 123;
  far.ai = 2; far.tele = 1; far.teleKind = 1;
  const serial = far.serial;
  stepSpawner(run, DT);
  const d = Math.hypot(far.x, far.z);
  assert.ok(d < LEASH_DIST, `d ${d}`);
  assert.equal(far.hp, 123);
  assert.equal(far.serial, serial);
  assert.equal(far.ai, 0);
  assert.equal(far.tele, 0);
  assert.equal(keep.x, -71);
});

test('스포너: 사라지는 중인 적은 옮기지 않는다', () => {
  const run = newRun();
  run.spawnWeights = null;
  const far = spawnEnemy(run, 'crack', 71, 71, null);
  far.despawnT = 2;
  stepSpawner(run, DT);
  assert.equal(far.x, 71);
});

test('removeEnemy는 봉인함 수를 줄이지 않고 연결만 끊는다', () => {
  const run = newRun();
  const box = { sealAlive: 2 };
  const e = spawnEnemy(run, 'crack', 20, 0, null);
  e.sealRef = box;
  e.despawnT = 0.01;
  steps(run, 0.1);
  assert.equal(e.alive, false);
  assert.equal(box.sealAlive, 2);
  assert.equal(e.sealRef, null);
});

test('forceSpawn은 봉인함에 묶인 적을 밀어내지 않는다', () => {
  const run = newRun();
  for (let i = 0; i < ENEMY_CAP; i++) {
    const e = spawnEnemy(run, 'crack', i + 5, 0, null);
    if (i === ENEMY_CAP - 1) e.sealRef = { sealAlive: 1 };
  }
  const f = forceSpawn(run, 'eye', 2, 2, null);
  assert.equal(f.index, ENEMY_CAP - 2);
  assert.equal(run.enemies[ENEMY_CAP - 1].alive, true);
  for (const e of run.enemies) e.sealRef = { sealAlive: 1 };
  assert.equal(forceSpawn(run, 'eye', 2, 2, null), null);
});

test('fadeAllEnemies는 적이 만든 낙하와 장판도 끈다', () => {
  const run = newRun();
  spawnEnemy(run, 'crack', 20, 0, null);
  spawnStrike(run, OWNER.ENEMY, STRIKE.ENEMY_AREA, 5, 5, 2, 1, 0, 3, 0, 0);
  spawnStrike(run, OWNER.PLAYER, STRIKE.ORBITAL, 6, 6, 2, 1, 1, 0, 0, 0);
  spawnZone(run, OWNER.ENEMY, ZONE.ENEMY_FIRE, 5, 5, 5, 5, 2, 3, 1);
  fadeAllEnemies(run);
  assert.equal(run.strikes.filter((s) => s.active && s.owner === OWNER.ENEMY).length, 0);
  assert.equal(run.strikes.filter((s) => s.active && s.owner === OWNER.PLAYER).length, 1);
  assert.equal(run.zones.some((z) => z.active), false);
});

test('접근: 한 틱에 속도 x dt보다 더 가지 않는다(직진이 막혀도 이중 이동 없음)', () => {
  const run = newRun();
  let moved = 0;
  for (let si = 0; si < STAGES.length; si++) {
    run.layout = buildStageLayout(STAGES[si]);
    for (let k = 0; k < 400; k++) {
      const a = k * 2.399;
      const r = 4 + (k % 9) * 1.3;
      run.player.x = Math.cos(a) * 20;
      run.player.z = Math.sin(a) * 20;
      run.player.y = 0;
      const e = spawnEnemy(run, 'crack', run.player.x + Math.cos(a * 3) * r, run.player.z + Math.sin(a * 3) * r, null);
      if (e === null) continue;
      e.attackT = 100;
      e.stunT = 0.01; // 기절 한 틱으로 지형 보정을 먼저 끝낸다
      const wx = e.x;
      const wz = e.z;
      stepEnemies(run, DT);
      e.stunT = 0;
      // 가파른 면 위나 벽 속에서 시작한 경우는 보정 이동이 섞이므로 제외한다
      if (e.x !== wx || e.z !== wz || steepAt(run.layout, e.x, e.z)) { e.alive = false; run.aliveCount = 0; continue; }
      const x0 = e.x;
      const z0 = e.z;
      stepEnemies(run, DT);
      const d = Math.hypot(e.x - x0, e.z - z0);
      if (d > 1e-9) moved++;
      assert.ok(d <= e.speed * DT * 1.001 + 1e-9, `stage ${si} k ${k}: ${d} > ${e.speed * DT}`);
      e.alive = false; run.aliveCount = 0;
    }
  }
  assert.ok(moved > 0);
});

// ---------- 부양구 사용(수직 설계 3장) ----------

const FOREST = buildStageLayout(STAGES[1], 0);
const TOWER = FOREST.towers[0];
const TOWER_PAD = FOREST.pads.findIndex((pd) => (pd.lx - TOWER.x) ** 2 + (pd.lz - TOWER.z) ** 2 <= TOWER.r * TOWER.r);

// 플레이어를 (px, pz)에 세우고 흐름장을 만든 판
function padRun(px, pz, py) {
  const run = newRun();
  run.debug.god = true;
  run.layout = FOREST;
  run.player.x = px; run.player.z = pz; run.player.y = py;
  run.player.stats.maxHp = 1e6;
  run.player.hp = 1e6;
  resetFlow(run.nav);
  updateFlow(FOREST, run.nav, px, pz, 0);
  return run;
}

function tick(run, sec, onStep) {
  const n = Math.round(sec / DT);
  for (let i = 0; i < n; i++) {
    updateFlow(run.layout, run.nav, run.player.x, run.player.z, DT);
    stepEnemies(run, DT);
    if (onStep) onStep(i * DT);
    run.player.hp = 1e6;
    run.fx.count = 0;
  }
}

test('부양구: 깨진이가 탑 부양구로 정상에 닿는다', () => {
  const pd = FOREST.pads[TOWER_PAD];
  const run = padRun(TOWER.x, TOWER.z, pd.ly);
  const e = spawnEnemy(run, 'crack', pd.x - 6, pd.z, null);
  let flew = false;
  tick(run, 30, () => { if (e.flightPad >= 0) flew = true; });
  assert.ok(flew, '부양구로 솟았다');
  assert.ok(e.y > pd.ly - 0.5, `y=${e.y}`);
  assert.ok(Math.hypot(e.x - TOWER.x, e.z - TOWER.z) < TOWER.r, '탑 윗면 위');
});

test('부양구: 아래 목표를 쫓는 적은 솟지 않는다', () => {
  const pd = FOREST.pads[TOWER_PAD];
  // 플레이어는 부양구 바로 옆 아래에 있고 적은 부양구 중심 위에 서 있다
  const run = padRun(pd.x + 3, pd.z, pd.y);
  const e = spawnEnemy(run, 'crack', pd.x, pd.z, null);
  let flew = false;
  tick(run, 6, () => { if (e.flightPad >= 0) flew = true; });
  assert.equal(flew, false);
  // 플레이어가 위에 있고 적도 위에 있어도 솟지 않는다
  const up = padRun(pd.lx, pd.lz, pd.ly);
  const e2 = spawnEnemy(up, 'crack', pd.lx + 2, pd.lz, null);
  tick(up, 6, () => { if (e2.flightPad >= 0) flew = true; });
  assert.equal(flew, false);
});

test('부양구: 하나에 0.5초 간격으로 한 마리씩 솟는다', () => {
  const pd = FOREST.pads[TOWER_PAD];
  const run = padRun(TOWER.x, TOWER.z, pd.ly);
  for (let i = 0; i < 4; i++) spawnEnemy(run, 'crack', pd.x + (i - 1.5) * 0.4, pd.z, null);
  const launches = [];
  const n = Math.round(6 / DT);
  for (let i = 0; i < n; i++) {
    updateFlow(run.layout, run.nav, run.player.x, run.player.z, DT);
    stepEnemies(run, DT);
    for (let k = 0; k < run.fx.count; k++) if (run.fx.list[k].type === FX.PAD_LAUNCH) launches.push(i * DT);
    run.fx.count = 0;
    run.player.hp = 1e6;
  }
  assert.equal(launches.length, 4, `솟은 수 ${launches.length}`);
  for (let i = 1; i < launches.length; i++) assert.ok(launches[i] - launches[i - 1] >= 0.5 - DT, `간격 ${launches[i] - launches[i - 1]}`);
});

test('부양구: 돌등은 착지 뒤 1초 굳고, 비행 중에는 지형 규칙을 건너뛴다', () => {
  const pd = FOREST.pads[TOWER_PAD];
  const run = padRun(TOWER.x, TOWER.z, pd.ly);
  const e = spawnEnemy(run, 'shell', pd.x, pd.z, null);
  let landedAt = -1;
  let flying = false;
  tick(run, 8, (t) => {
    if (e.flightPad >= 0) {
      flying = true;
      assert.ok(e.y > pd.y - 0.01, `비행 중 y=${e.y}`);
    } else if (flying && landedAt < 0) {
      landedAt = t;
      near(e.x, pd.lx, 1e-6);
      near(e.z, pd.lz, 1e-6);
      assert.equal(e.ai, 3, '회복(경직) 상태');
      near(e.aiT, 1.0, DT * 1.5);
    }
  });
  assert.ok(landedAt > 0, '착지했다');
  assert.ok(Math.abs(landedAt - pd.time) < 0.2, `착지 시각 ${landedAt} 비행 시간 ${pd.time}`);
});

test('스폰: 탑 윗면에는 적이 생성되지 않는다', () => {
  const run = padRun(TOWER.x - 30, TOWER.z + 10, 21);
  const out = { x: 0, z: 0 };
  let bad = 0;
  const rng = run.rng;
  for (let i = 0; i < 1500; i++) {
    // 탑이 경계 가까이 서도 플레이어는 경기장 안에 둔다
    run.player.x = Math.max(-PLAY_HALF + 2, TOWER.x - 5 - rng.range(0, 25));
    run.player.z = Math.max(-PLAY_HALF + 2, Math.min(PLAY_HALF - 2, TOWER.z + rng.range(-25, 25)));
    run.player.y = heightAt(FOREST, run.player.x, run.player.z);
    // 걷는 길 제한이 플레이어 자리 기준이라 흐름장을 그 자리에서 다시 만든다
    resetFlow(run.nav);
    updateFlow(FOREST, run.nav, run.player.x, run.player.z, 0);
    findSpawnPoint(run, out);
    if (Math.hypot(out.x - TOWER.x, out.z - TOWER.z) <= TOWER.r) bad++;
  }
  assert.equal(bad, 0);
});

test('3차원 사거리: 플레이어가 28 m 위에 있으면 침꾼은 쏘지 못하고 가까워져야 한다', () => {
  const run = newRun();
  const e = spawnEnemy(run, 'spitter', 10, 0, null);
  run.player.y = 28;
  e.attackT = 0;
  steps(run, 1);
  assert.equal(run.enemyShots.filter((s) => s.active).length, 0, '3차원 거리 밖이면 쏘지 않는다');
  run.player.y = 0;
  e.attackT = 0;
  steps(run, 0.5);
  assert.ok(run.enemyShots.filter((s) => s.active).length >= 1, '같은 높이면 쏜다');
});

test('할당: 적 비행 프레임이 실행 중 힙을 늘리지 않는다', () => {
  const pd = FOREST.pads[TOWER_PAD];
  const run = padRun(TOWER.x, TOWER.z, pd.ly);
  const e = spawnEnemy(run, 'crack', pd.x, pd.z, null);
  const cycle = () => {
    e.x = pd.x; e.z = pd.z; e.y = pd.y; e.flightPad = -1; e.stunT = 0;
    run.padCd[TOWER_PAD] = 0;
    tick(run, 2);
  };
  for (let i = 0; i < 30; i++) cycle();
  // 힙 측정은 수거 시점에 흔들리므로 다섯 번 재서 가장 작은 증가를 본다(새는 코드는 매번 늘어난다)
  let least = Infinity;
  for (let k = 0; k < 5; k++) {
    if (global.gc) global.gc();
    const before = process.memoryUsage().heapUsed;
    for (let i = 0; i < 200; i++) cycle();
    least = Math.min(least, process.memoryUsage().heapUsed - before);
  }
  assert.ok(least < 4 * 1024 * 1024, `힙 증가 ${least} 바이트`);
});
