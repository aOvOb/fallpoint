import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInputState } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { beginRun } from '../src/runlogic.js';
import { ENEMIES, SKILLS, WEAPONS } from '../src/data.js';
import { FX, OWNER, STRIKE, ZONE, KIND, SIM_DT, PLAYER_SHOT_CAP } from '../src/constants.js';
import { spawnStrike, spawnZone } from '../src/combat.js';
import { heightAt } from '../src/terrain.js';
import {
  stepPlayer, selectTarget, fireWeapon, castShatter, castOrbital, stepPlayerShots, stepStrikes, stepZones,
} from '../src/player.js';

const DT = SIM_DT;
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);

function fakeMode() {
  return {
    id: 'fakeA', name: '가짜', showDepth: false, hasClearReward: true, unlocksTier: true,
    canEnter: () => true, stageIndexFor: (d) => d - 1, isFinalDepth: () => false,
    depthQBonus: () => 0, eliteCap: () => 0.35, spawnWeights: () => null, bossEnhanced: () => false,
    bossDrops: () => 2, bossRelic: () => false, onDepthComplete: () => ({ recordUpdated: false, rewards: [] }), previewNext: () => null,
  };
}

function newRun(weapon = 'rifle') {
  const run = beginRun(createDefaultSave(), fakeMode(), 1, 11, createInputState());
  const st = run.player.stats;
  st.atk = 10; st.dr = 0; st.critChance = 0; st.critDamage = 1.5; st.weaponType = weapon; st.atkDef = WEAPONS[weapon];
  st.skillDmgPct = 0; st.procDmgPct = 0; st.eliteDmgPct = 0; st.aoePct = 0;
  st.fluxPct = 0; st.findPct = 0; st.killHeal = 0; st.condDmgPct = 0; st.moveSpdPct = 0;
  st.regenFlat = 0; st.regenPct = 0; st.maxHp = 200;
  for (const k of Object.keys(st.uniques)) st.uniques[k] = false;
  const p = run.player;
  p.hp = 200; p.x = 0; p.z = 0; p.y = 0;
  p.cdMax.shatter = 5; p.cdMax.orbital = 14; p.cdMax.dash = 4;
  p.chargeMax.shatter = 1; p.charges.shatter = 1;
  // 시작 무기의 보조 무장 쌓임 1은 끈다. 이 파일은 기본 사격과 스킬만 잰다(보조 무장은 sidearm.test.js).
  for (const k of Object.keys(p.stackN)) p.stackN[k] = 0;
  run.camera.yaw = 0;
  return run;
}

function put(run, i, o = {}) {
  const e = i === 'boss' ? run.boss : run.enemies[i];
  const d = ENEMIES.crack;
  e.alive = true; e.type = 'crack'; e.isBoss = !!o.boss; e.isElite = false; e.variant = null;
  e.radius = o.radius ?? d.radius; e.height = o.height ?? d.height;
  e.x = o.x ?? 0; e.y = 0; e.z = o.z ?? 0;
  e.hp = o.hp ?? 1000; e.maxHp = e.hp;
  e.shield = 0; e.shieldMax = 0; e.shieldRegenT = 0; e.stunT = 0; e.burnT = 0; e.despawnT = o.despawnT ?? 0;
  e.dmg = 10; e.sealRef = null;
  if (!o.boss) run.aliveCount++;
  return e;
}

function fxCount(run, type) {
  let n = 0;
  for (let i = 0; i < run.fx.count; i++) if (run.fx.list[i].type === type) n++;
  return n;
}

function flatLayout(colliders = []) {
  const cols = new Float32Array(Math.max(3, colliders.length * 3));
  colliders.forEach((c, i) => { cols[i * 3] = c[0]; cols[i * 3 + 1] = c[1]; cols[i * 3 + 2] = c[2]; });
  return { res: 64, cell: 2.5, heights: new Float32Array(65 * 65), colliders: cols, colliderCount: colliders.length };
}

function steps(run, n) {
  for (let i = 0; i < n; i++) {
    stepPlayer(run, DT);
    stepPlayerShots(run, DT);
    stepStrikes(run, DT);
    stepZones(run, DT);
  }
}

test('이동: 카메라 기준, 속도 7 m/s, 대각선도 같은 속도', () => {
  const run = newRun();
  run.input.moveY = 1;
  steps(run, 60);
  near(run.player.z, -7, 1e-6);
  near(run.player.x, 0, 1e-9);
  run.player.x = 0; run.player.z = 0;
  run.camera.yaw = Math.PI / 2;
  run.input.moveY = 0; run.input.moveX = 1;
  steps(run, 60);
  near(run.player.x, 0, 1e-6);
  near(run.player.z, -7, 1e-6);   // yaw 90도에서 앞은 -x, 오른쪽은 -z
  run.player.x = 0; run.player.z = 0;
  run.camera.yaw = 0;
  run.input.moveX = 1; run.input.moveY = 1;
  steps(run, 60);
  near(Math.hypot(run.player.x, run.player.z), 7, 1e-6);
});

test('이동: 이동 속도 증가와 감속', () => {
  const run = newRun();
  run.player.stats.moveSpdPct = 40;
  run.input.moveY = 1;
  steps(run, 60);
  near(run.player.z, -9.8, 1e-6);
  run.player.z = 0;
  run.player.slowT = 5; run.player.slowPct = 0.3;
  steps(run, 60);
  near(run.player.z, -9.8 * 0.7, 1e-6);
});

test('시점: lookDX가 yaw에 반영되고 0으로 비워진다', () => {
  const run = newRun();
  run.input.lookDX = 100;
  stepPlayer(run, DT);
  assert.ok(run.camera.yaw < 0);
  assert.equal(run.input.lookDX, 0);
});

test('점프: 초속 sqrt(2 g h), 정점 약 2.2 m, 공중 재점프 없음', () => {
  const run = newRun();
  run.input.jump = true;
  stepPlayer(run, DT);
  assert.equal(run.input.jump, false);
  assert.equal(run.player.onGround, false);
  let peak = 0;
  for (let i = 0; i < 120 && !run.player.onGround; i++) {
    if (i === 5) run.input.jump = true;
    stepPlayer(run, DT);
    if (run.player.y > peak) peak = run.player.y;
  }
  assert.ok(Math.abs(peak - 2.2) < 0.1, `peak ${peak}`);
  assert.equal(run.player.onGround, true);
  assert.equal(run.player.y, 0);
  near(run.player.vy, 0);
});

test('지형: 지면에 붙어 높이를 따르고 소품 기둥에 막힌다', () => {
  const run = newRun();
  run.layout = flatLayout([[0, -3, 1]]);
  run.input.moveY = 1;
  steps(run, 60);
  assert.ok(run.player.z >= -3 + 1 + 0.5 - 1e-6, `z ${run.player.z}`);
  run.layout.heights.fill(2);
  stepPlayer(run, DT);
  assert.equal(run.player.y, 2);
});

test('점멸: 0.2초 8 m, 무적 0.3초, 대기 4초, onDash 값, 입력 소비', () => {
  const run = newRun();
  const log = [];
  run.effects.onDash.push((r, ev) => log.push([ev.fromX, ev.fromZ, ev.toX, ev.toZ, ev.skill]));
  run.input.dash = true;
  run.input.moveY = 1;
  stepPlayer(run, DT);
  assert.equal(run.input.dash, false);
  assert.equal(log.length, 1);
  near(log[0][3], -8);
  assert.equal(log[0][4], 'dash');
  near(run.player.invulnT, 0.3);
  near(run.player.cd.dash, 4);
  assert.equal(fxCount(run, FX.DASH), 1);
  run.input.moveY = 0;
  for (let i = 0; i < 11; i++) stepPlayer(run, DT);
  near(run.player.z, -8, 1e-9);
  stepPlayer(run, DT);
  near(run.player.z, -8, 1e-9);
  assert.equal(run.player.dashT, 0);
  // 대기 중에는 다시 쓰지 못한다
  run.input.dash = true;
  stepPlayer(run, DT);
  assert.equal(log.length, 1);
});

test('점멸: 입력 방향이 없으면 카메라 앞으로', () => {
  const run = newRun();
  run.camera.yaw = Math.PI / 2;
  run.input.dash = true;
  for (let i = 0; i < 13; i++) { stepPlayer(run, DT); run.input.dash = false; }
  near(run.player.x, -8, 1e-9);
  near(run.player.z, 0, 1e-9);
});

test('selectTarget: 원뿔 안에서 화면 중심에 가장 가까운 적', () => {
  const run = newRun();
  const a = put(run, 0, { x: 0, z: -10 });                  // 정면
  put(run, 1, { x: 3, z: -10 });                            // 약 17도, 원뿔 안
  assert.equal(selectTarget(run), a);
  a.alive = false;
  assert.equal(selectTarget(run), run.enemies[1]);
});

test('selectTarget: 원뿔 밖은 사거리 60% 안에서 가장 가까운 적, 그 밖은 null', () => {
  const run = newRun();   // 연사총 사거리 28, 60% = 16.8
  const side = put(run, 0, { x: 10, z: 0 });                // 90도, 원뿔 밖
  put(run, 1, { x: -15, z: 0 });
  assert.equal(selectTarget(run), side);
  side.alive = false;
  assert.equal(selectTarget(run).index, 1);
  run.enemies[1].x = -20;                                   // 60%를 넘음
  assert.equal(selectTarget(run), null);
  // 원뿔 안이면 사거리 끝까지
  put(run, 2, { x: 0, z: -27 });
  assert.equal(selectTarget(run).index, 2);
  run.enemies[2].z = -40;
  assert.equal(selectTarget(run), null);
});

test('selectTarget: 시야가 막히면 제외, 사라지는 적 제외, 보스 포함', () => {
  const run = newRun();
  put(run, 0, { x: 0, z: -10 });
  run.layout = flatLayout([[0, -5, 1]]);
  assert.equal(selectTarget(run), null);
  run.layout = flatLayout();
  assert.equal(selectTarget(run).index, 0);
  run.enemies[0].despawnT = 1;
  assert.equal(selectTarget(run), null);
  const b = put(run, 'boss', { x: 0, z: -12, boss: true, radius: 3 });
  assert.equal(selectTarget(run), b);
});

test('조준과 발사: 연사총은 0.25초 간격, 대상은 0.2초마다 다시 고른다', () => {
  const run = newRun();
  const e = put(run, 0, { x: 0, z: -10, hp: 1000 });
  const fired = [];
  run.effects.onFire.push((r, ev) => fired.push([ev.target, ev.extraShot]));
  stepPlayer(run, DT);
  assert.equal(run.player.target, e);
  near(e.hp, 1000 - 10);
  assert.equal(fired.length, 1);
  assert.equal(fired[0][0], e);
  assert.equal(fired[0][1], false);
  assert.equal(fxCount(run, FX.BEAM), 1);
  assert.equal(fxCount(run, FX.FIRE), 1);
  near(run.player.fireT, 0.25);
  steps(run, 14);   // 15프레임 = 0.25초 직전
  assert.equal(fired.length, 1);
  steps(run, 2);
  assert.equal(fired.length, 2);
  assert.equal(run.player.fireShotCount, 2);
  // 처치로 대상이 사라지면 다음 프레임에 다시 고른다
  const f = put(run, 1, { x: 0, z: -20, hp: 1000 });
  e.hp = 1;
  run.player.fireT = 0;
  stepPlayer(run, DT);
  assert.equal(e.alive, false);
  assert.equal(run.player.target, null);
  stepPlayer(run, DT);
  assert.equal(run.player.target, f);
});

test('공격 속도: 굶주린 관 쌓임은 4%씩, hungerT가 끝나면 0', () => {
  const run = newRun();
  put(run, 0, { x: 0, z: -10 });
  run.player.hungerStacks = 5; run.player.hungerT = 0.1;
  stepPlayer(run, DT);
  near(run.player.fireT, 0.25 / 1.2);
  steps(run, 7);
  assert.equal(run.player.hungerStacks, 0);
  assert.equal(run.player.hungerT, 0);
});

test('산탄포: 8발 각 0.5배, 빔 8개, 반각 6도 안', () => {
  const run = newRun('shotgun');
  const e = put(run, 0, { x: 0, z: -6, radius: 3, hp: 1000 });
  fireWeapon(run, e, false);
  near(e.hp, 1000 - 8 * 0.5 * 10, 1e-6);
  assert.equal(fxCount(run, FX.BEAM), 8);
  // 먼 곳에서는 퍼져서 일부만 맞는다
  const run2 = newRun('shotgun');
  const far = put(run2, 0, { x: 0, z: -14, radius: 0.5, hp: 1000 });
  fireWeapon(run2, far, false);
  const dmg = 1000 - far.hp;
  assert.ok(dmg > 0 && dmg < 40, `dmg ${dmg}`);
  assert.equal(fxCount(run2, FX.BEAM), 8);
});

test('레일건: 직선 위 모든 적을 관통, 520%', () => {
  const run = newRun('rail');
  const a = put(run, 0, { x: 0, z: -10, height: 2.8 });     // 몸 중심 높이가 총구와 같다
  const b = put(run, 1, { x: 0, z: -25, height: 2.8 });
  const off = put(run, 2, { x: 6, z: -10, height: 2.8 });
  const behind = put(run, 3, { x: 0, z: -45, height: 2.8 });             // 사거리 밖
  fireWeapon(run, a, false);
  near(a.hp, 1000 - 52);
  near(b.hp, 1000 - 52);
  assert.equal(off.hp, 1000);
  assert.equal(behind.hp, 1000);
  assert.equal(fxCount(run, FX.BEAM), 1);
});

test('rifle의 extraShot 표시가 onFire에 전달된다', () => {
  const run = newRun();
  const e = put(run, 0, { x: 0, z: -10 });
  let seen = null;
  run.effects.onFire.push((r, ev) => { seen = ev.extraShot; });
  fireWeapon(run, e, true);
  assert.equal(seen, true);
});

test('파쇄탄: 초속 60 m, 목표 위치에서 450% 폭발, 충전 1, 대기 5초', () => {
  const run = newRun();
  run.player.fireT = 100;                                    // 기본 공격 끔
  const e = put(run, 0, { x: 0, z: -15, radius: 0.6, hp: 1000 });
  const used = [];
  run.effects.onSkillUse.push((r, ev) => used.push([ev.skill, ev.x, ev.z, ev.target]));
  stepPlayer(run, DT);                                       // 대상 고르기
  run.input.skillA = true;
  stepPlayer(run, DT);
  assert.equal(run.input.skillA, false);
  assert.equal(run.player.charges.shatter, 0);
  near(run.player.cd.shatter, 5, 0.02);
  assert.deepEqual(used.map((u) => u[0]), ['shatter']);
  assert.equal(used[0][3], e);
  near(used[0][2], -15);
  assert.equal(run.playerShots.filter((s) => s.active).length, 1);
  // 다시 눌러도 충전이 없다
  run.input.skillA = true;
  stepPlayer(run, DT);
  assert.equal(used.length, 1);
  let frames = 0;
  while (e.hp === 1000 && frames < 60) { stepPlayerShots(run, DT); frames++; }
  assert.ok(frames >= 14 && frames <= 16, `frames ${frames}`);
  near(e.hp, 1000 - 45, 1e-6);
  assert.equal(fxCount(run, FX.SHATTER), 1);
  assert.equal(run.playerShots.filter((s) => s.active).length, 0);
  // 5초 뒤 충전
  steps(run, 5 * 60);
  assert.equal(run.player.charges.shatter, 1);
  near(run.player.cd.shatter, 0);
});

test('파쇄탄: 충전 2(L7)면 연속 두 번, 폭발 자리에 불길 지대', () => {
  const run = newRun();
  run.player.stats.uniques.L7 = true;
  run.player.chargeMax.shatter = 2; run.player.charges.shatter = 2;
  run.player.fireT = 100;
  put(run, 0, { x: 0, z: -10, hp: 1000 });
  stepPlayer(run, DT);
  run.input.skillA = true;
  stepPlayer(run, DT);
  near(run.player.cd.shatter, 5, 0.02);
  run.input.skillA = true;
  stepPlayer(run, DT);
  assert.equal(run.player.charges.shatter, 0);
  assert.equal(run.playerShots.filter((s) => s.active).length, 2);
  steps(run, 60);
  const zones = run.zones.filter((z) => z.active);
  assert.equal(zones.length, 2);
  assert.equal(zones[0].kind, ZONE.PLAYER_FIRE);
  near(zones[0].dps, 8);
  near(zones[0].radius, 5);
  assert.equal(run.player.charges.shatter >= 1, false);
  steps(run, 5 * 60);
  assert.equal(run.player.charges.shatter, 1);
  steps(run, 5 * 60);
  assert.equal(run.player.charges.shatter, 2);
});

test('파쇄탄: 대상이 없으면 카메라 앞 20 m, 지형에 막히면 그 자리에서 폭발', () => {
  const run = newRun();
  run.input.skillA = true;
  stepPlayer(run, DT);
  const s = run.playerShots.find((x) => x.active);
  near(s.maxTravel, 20, 1e-6);
  assert.ok(s.dz < 0);
  // 소품 기둥 앞에서 터진다
  const run2 = newRun();
  run2.layout = flatLayout([[0, -8, 1]]);
  run2.input.skillA = true;
  stepPlayer(run2, DT);
  steps(run2, 40);
  assert.equal(fxCount(run2, FX.SHATTER), 1);
  assert.equal(run2.playerShots.filter((x) => x.active).length, 0);
});

test('파쇄탄: 풀이 가득이면 castShatter는 false', () => {
  const run = newRun();
  for (let i = 0; i < PLAYER_SHOT_CAP; i++) assert.equal(castShatter(run, 1), true);
  assert.equal(castShatter(run, 1), false);
});

test('궤도 낙하: 기본 타격을 먼저 만든 뒤 onSkillUse, 0.8초 뒤 900%와 기절, 대기 14초', () => {
  const run = newRun();
  run.player.fireT = 100;
  const e = put(run, 0, { x: 0, z: -10, hp: 5000 });
  let atEmit = null;
  run.effects.onSkillUse.push((r, ev) => {
    const s = run.strikes.find((x) => x.active);
    atEmit = [ev.skill, ev.x, ev.z, s ? [s.x, s.z, s.delay, s.total, s.chainIndex] : null];
  });
  stepPlayer(run, DT);
  run.input.skillB = true;
  stepPlayer(run, DT);
  assert.equal(run.input.skillB, false);
  assert.equal(atEmit[0], 'orbital');
  assert.deepEqual(atEmit[3], [0, -10, 0.8, 0.8, 0]);
  near(run.player.cd.orbital, 14, 1e-9);
  const s = run.strikes.find((x) => x.active);
  assert.equal(s.kind, STRIKE.ORBITAL);
  near(s.coef, 9);
  assert.equal(s.stun, 1);
  steps(run, 47);
  assert.equal(e.hp, 5000);
  steps(run, 2);
  near(e.hp, 5000 - 90, 1e-6);
  near(e.stunT, 1 - 0, 0.05);
  assert.equal(fxCount(run, FX.ORBITAL), 1);
  // 대기 중 재사용 불가
  const before = run.strikes.filter((x) => x.active).length;
  run.input.skillB = true;
  stepPlayer(run, DT);
  assert.equal(run.strikes.filter((x) => x.active).length, before);
});

test('castOrbital: 지연 인자와 계수 배수', () => {
  const run = newRun();
  castOrbital(run, 3, 4, 0.6, 1.3);
  const s = run.strikes.find((x) => x.active);
  near(s.coef, 5.4);
  near(s.delay, 1.3);
  assert.equal(s.x, 3);
});

test('SHATTER_LAUNCH 타격: 지연 뒤 그 지점에 파쇄탄 폭발, 반경은 한 번만 확대', () => {
  const run = newRun();
  run.player.stats.aoePct = 100;
  run.player.fireT = 100;
  const near1 = put(run, 0, { x: 8, z: 0, radius: 0.5 });   // 반경 10 안, 20 밖
  const far = put(run, 1, { x: 17, z: 0, radius: 0.5 });
  spawnStrike(run, OWNER.PLAYER, STRIKE.SHATTER_LAUNCH, 0, 0, 5, 0.5, 2.25, 0, 1, 0);
  steps(run, 29);
  assert.equal(near1.hp, 1000);
  steps(run, 2);
  near(near1.hp, 1000 - 22.5, 1e-6);
  assert.equal(far.hp, 1000);
  assert.equal(fxCount(run, FX.SHATTER), 1);
});

test('적 지연 타격: 반경 안 플레이어만 피해, 정예 변형 번호는 damagePlayer로', () => {
  const run = newRun();
  const s = spawnStrike(run, OWNER.ENEMY, STRIKE.ENEMY_AREA, 2, 0, 4, 0.1, 0, 30, 0, 0);
  s.variant = 1;
  steps(run, 7);
  near(run.player.hp, 170);
  assert.ok(run.player.burnT > 0);
  const run2 = newRun();
  spawnStrike(run2, OWNER.ENEMY, STRIKE.ENEMY_AREA, 20, 0, 4, 0.1, 0, 30, 0, 0);
  steps(run2, 7);
  assert.equal(run2.player.hp, 200);
  assert.equal(run2.strikes.filter((x) => x.active).length, 0);
});

test('아군 지대: 0.5초마다 dps x 0.5, 선분 주변의 적만, 끝나면 꺼짐', () => {
  const run = newRun();
  run.player.fireT = 100;
  const inside = put(run, 0, { x: 3, z: 0, radius: 0.5 });
  const out = put(run, 1, { x: 3, z: 6, radius: 0.5 });
  spawnZone(run, OWNER.PLAYER, ZONE.PLAYER_FIRE, 0, 0, 6, 0, 1.5, 2, 20);
  steps(run, 60);
  near(inside.hp, 1000 - 20, 1e-6);   // 1초에 두 번, 각 10
  assert.equal(out.hp, 1000);
  steps(run, 61);
  assert.equal(run.zones.filter((z) => z.active).length, 0);
  near(inside.hp, 1000 - 40, 1e-6);
});

test('적 지대: 플레이어에게 틱 피해', () => {
  const run = newRun();
  spawnZone(run, OWNER.ENEMY, ZONE.ENEMY_FIRE, 0, 0, 0, 0, 3, 1, 10);
  steps(run, 61);
  near(run.player.hp, 190, 1e-6);   // 1초 동안 두 틱, 틱마다 5
  assert.equal(run.zones.filter((z) => z.active).length, 0);
  const run2 = newRun();
  run2.player.x = 10;
  spawnZone(run2, OWNER.ENEMY, ZONE.ENEMY_FIRE, 0, 0, 0, 0, 3, 1, 10);
  steps(run2, 61);
  assert.equal(run2.player.hp, 200);
});

test('재생: 초당 최대 체력 x 비율 + 고정값', () => {
  const run = newRun();
  run.player.stats.regenPct = 0.005;
  run.player.stats.regenFlat = 2;
  run.player.hp = 100;
  steps(run, 60);
  near(run.player.hp, 103, 0.05);
  run.player.hp = 200;
  steps(run, 10);
  assert.equal(run.player.hp, 200);
});

test('화상: 0.5초 틱, 시간이 끝나면 초기화, 무적 중에는 없음', () => {
  const run = newRun();
  run.player.burnT = 1; run.player.burnDps = 10; run.player.burnTickT = 0.5;
  steps(run, 61);
  near(run.player.hp, 190, 1e-6);
  assert.equal(run.player.burnT, 0);
  assert.equal(run.player.burnDps, 0);
  const run2 = newRun();
  run2.player.burnT = 1; run2.player.burnDps = 10; run2.player.burnTickT = 0.5;
  run2.player.invulnT = 5;
  steps(run2, 61);
  assert.equal(run2.player.hp, 200);
});

test('상태 시간: 감속, 가시, 잿더미 버프, 무적 감소', () => {
  const run = newRun();
  const p = run.player;
  p.slowT = 0.05; p.slowPct = 0.3; p.thornsT = 0.05; p.ashBuffT = 0.05; p.invulnT = 0.05; p.hurtFlashT = 0.05;
  steps(run, 4);
  assert.equal(p.slowT, 0);
  assert.equal(p.slowPct, 0);
  assert.equal(p.thornsT, 0);
  assert.equal(p.ashBuffT, 0);
  assert.equal(p.invulnT, 0);
  assert.equal(p.hurtFlashT, 0);
});

test('잿더미 4 같은 외부 효과가 cd.shatter를 0으로 깎으면 충전된다', () => {
  const run = newRun();
  run.player.charges.shatter = 0;
  run.player.cd.shatter = 3;
  run.player.cd.shatter = 0;
  stepPlayer(run, DT);
  assert.equal(run.player.charges.shatter, 1);
});

test('체력 0이면 움직이지도 쏘지도 않고 입력만 비운다', () => {
  const run = newRun();
  put(run, 0, { x: 0, z: -10 });
  run.player.hp = 0;
  run.input.moveY = 1; run.input.skillA = true; run.input.jump = true; run.input.dash = true;
  stepPlayer(run, DT);
  assert.equal(run.player.z, 0);
  assert.equal(run.enemies[0].hp, 1000);
  assert.equal(run.input.skillA, false);
  assert.equal(run.input.jump, false);
  assert.equal(run.input.dash, false);
});

test('KIND 상수 확인: 파쇄탄 피해는 스킬 피해 증가를 받는다', () => {
  const run = newRun();
  run.player.stats.skillDmgPct = 100;
  const e = put(run, 0, { x: 0, z: -10, radius: 0.6 });
  run.player.fireT = 100;
  stepPlayer(run, DT);
  run.input.skillA = true;
  stepPlayer(run, DT);
  steps(run, 40);
  near(e.hp, 1000 - 90, 1e-6);
  assert.equal(KIND.SKILL, 1);
  assert.equal(SKILLS.shatter.coef, 4.5);
});

test('스킬 칸: 버튼 A, B, C가 캐릭터 표의 파쇄탄, 궤도 낙하, 내리꽂기로 이어진다', () => {
  const run = newRun();
  const p = run.player;
  p.fireT = 1e6;
  put(run, 0, { x: 0, z: -10 });
  run.input.skillA = true;
  stepPlayer(run, DT);
  assert.equal(run.playerShots.filter((s) => s.active).length, 1);
  assert.equal(p.cd.orbital, 0);
  run.input.skillB = true;
  stepPlayer(run, DT);
  assert.ok(p.cd.orbital > 13);
  assert.equal(p.diveDur, 0);
  run.input.skillC = true;
  stepPlayer(run, DT);
  assert.ok(p.diveDur > 0);
  assert.ok(p.cd.dive > 8);
  assert.equal(run.input.skillC, false);
});

test('내리꽂기 데이터: 대기시간 9초, 계수 3.0 + 0.25 x H, 반경 4 + 0.07 x H, 기절 0.6초', () => {
  const D = SKILLS.dive;
  assert.deepEqual([D.cd, D.coef, D.coefPerM, D.radius, D.radiusPerM, D.stun], [9, 3.0, 0.25, 4, 0.07, 0.6]);
  assert.deepEqual([D.timeBase, D.timePerM, D.tail, D.reach, D.fallbackReach, D.hop, D.hMax], [0.45, 0.015, 0.2, 16, 8, 2.0, 28]);
});

test('점멸: 잔상 카드 3장이면 무적이 0.6초다', () => {
  const run = newRun();
  run.player.stats.dashInvulnBonus = 0.3;
  run.input.dash = true;
  run.input.moveY = 1;
  stepPlayer(run, DT);
  near(run.player.invulnT, 0.6, 1e-9);
});

test('내리꽂기: 같은 배치 객체로 다음 스테이지에 들어가도(스테이지 시간이 0으로 돌아감) 이동을 끊는다', () => {
  const run = newRun();
  run.layout = flatLayout();
  const p = run.player;
  p.fireT = 1e6;
  run.stageTime = 5;
  run.input.skillC = true;
  stepPlayer(run, DT);
  assert.ok(p.diveDur > 0);
  run.stageTime = 5.02;
  stepPlayer(run, DT);
  assert.ok(p.diveDur > 0);
  run.stageTime = 0;   // stage.js는 배치를 캐시하므로 같은 객체가 이어질 수 있다
  stepPlayer(run, DT);
  assert.equal(p.diveDur, 0);
});

test('내리꽂기: 착지점은 소품에서 밀어낸 뒤의 점으로 검사하고, 낙차와 높이도 그 점의 지면 기준이다', () => {
  const run = newRun();
  const lay = flatLayout([[0, -6, 3]]);
  for (let iz = 0; iz <= 28; iz++) for (let ix = 0; ix <= 64; ix++) lay.heights[iz * 65 + ix] = 10;   // z <= -10은 높은 단
  run.layout = lay;
  const p = run.player;
  p.fireT = 1e6;
  run.input.skillC = true;
  stepPlayer(run, DT);
  assert.ok(p.diveDur > 0);
  // 정면 끝(z -8)은 소품 안이고, 밀려나면 z -9.5의 높은 비탈이다. 그 후보는 버려야 한다.
  const min = 3 + 0.5;
  const d = Math.hypot(p.diveX1 - 0, p.diveZ1 + 6);
  assert.ok(d >= min - 1e-6, `소품 안에 착지: ${d}`);
  assert.ok(p.diveY1 <= 1.75 + 1e-6, `높은 단에 착지: ${p.diveY1}`);
  const gy = heightAt(lay, p.diveX1, p.diveZ1);
  near(p.diveY1, gy, 1e-6);
  near(p.diveH, 0, 1e-6);
});

// ---- 끌어서 시전(무기 스킬 설계 5장, 9장 6단계) ----
import { aimPoint2, aimPreview } from '../src/player.js';
import { PLAY_HALF } from '../src/constants.js';

const PI = Math.PI;

test('aimPoint2: 끈 벡터(u, v)와 yaw 네 방향의 목표 좌표(사거리 24)', () => {
  const run = newRun();
  const o = { x: 0, y: 0, z: 0 };
  // 화면 위쪽(v=1)이 카메라 정면이다. yaw 0의 정면은 -z.
  const cases = [
    [0, 0, 1, 0, -24], [PI / 2, 0, 1, -24, 0], [PI, 0, 1, 0, 24], [-PI / 2, 0, 1, 24, 0],
    [0, 1, 0, 24, 0], [PI / 2, 1, 0, 0, -24], [PI, 1, 0, -24, 0], [-PI / 2, 1, 0, 0, 24],
    [0, 0, -1, 0, 24], [0, 0.5, 0, 12, 0],
  ];
  for (const [yaw, u, v, ex, ez] of cases) {
    run.camera.yaw = yaw;
    aimPoint2(run, 0, 1, u, v, o);
    near(o.x, ex, 1e-9); near(o.z, ez, 1e-9);
    assert.equal(o.y, 0);
  }
});

test('aimPoint2: (u, v) 길이는 1로 자르고, 스킬마다 사거리가 다르다(파쇄탄 24, 궤도 낙하 24, 내리꽂기 16)', () => {
  const run = newRun();
  const o = { x: 0, y: 0, z: 0 };
  aimPoint2(run, 0, 1, 3, 4, o);
  near(o.x, 24 * 0.6, 1e-9); near(o.z, -24 * 0.8, 1e-9);
  aimPoint2(run, 1, 1, 0, 1, o);
  near(o.z, -24, 1e-9);
  aimPoint2(run, 2, 1, 0, 1, o);
  near(o.z, -16, 1e-9);
});

test('aimPoint2: PLAY_HALF 밖이면 안쪽으로 자른다', () => {
  const run = newRun();
  const o = { x: 0, y: 0, z: 0 };
  run.player.x = 60; run.player.z = -60;
  aimPoint2(run, 0, 1, 1, 1, o);   // yaw 0: 오른쪽 위 = +x, -z
  assert.equal(o.x, PLAY_HALF);
  assert.equal(o.z, -PLAY_HALF);
});

test('aimPoint2: 화면 중심 시선이 지면과 만나는 점, 사거리를 넘으면 사거리에서 자르고, 못 만나면 카메라 정면 사거리 지점', () => {
  const run = newRun();
  const o = { x: 0, y: 0, z: 0 };
  const pose = run.camera.pose;
  pose.x = 0; pose.y = 10; pose.z = 10;
  pose.fx = 0; pose.fy = -0.5; pose.fz = -Math.sqrt(0.75);
  aimPoint2(run, 0, 2, 0, 0, o);
  assert.ok(Math.abs(o.x) < 1e-9);
  assert.ok(o.z < -8 && o.z > -10, `z=${o.z}`);   // 2 m 걸음이라 지면 아래로 처음 내려간 s = 22 m 지점
  // 멀리 보면 사거리 24에서 자른다
  pose.z = 0; pose.y = 5; pose.fy = -0.1; pose.fz = -Math.sqrt(1 - 0.01);
  aimPoint2(run, 0, 2, 0, 0, o);
  near(Math.sqrt(o.x * o.x + o.z * o.z), 24, 1e-6);
  // 땅을 못 만나면(위를 본다) 카메라 정면 사거리 지점
  pose.fy = 0.3; pose.fz = -Math.sqrt(1 - 0.09);
  run.camera.yaw = PI / 2;
  aimPoint2(run, 1, 2, 0, 0, o);
  near(o.x, -24, 1e-9); near(o.z, 0, 1e-9);
});

test('끌어서 파쇄탄: 드래그한 곳의 지면 위 1 m로 날아가 거기서 터진다. 대상이 있어도 대상이 아니라 드래그한 곳이다', () => {
  const run = newRun();
  run.player.fireT = 100;
  put(run, 0, { x: 0, z: -15 });                // 정면의 적. 끌기는 오른쪽을 가리킨다
  stepPlayer(run, DT);
  const used = [];
  run.effects.onSkillUse.push((r, ev) => used.push([ev.skill, ev.x, ev.y, ev.z, ev.target]));
  run.input.castModes[0] = 1; run.input.castUs[0] = 0.5; run.input.castVs[0] = 0;
  run.input.skillA = true;
  stepPlayer(run, DT);
  assert.equal(run.input.castModes[0], 0, '시전 뒤 castModes는 0으로 돌아간다');
  const shot = run.playerShots.find((s) => s.active);
  assert.ok(shot);
  near(shot.maxTravel, Math.sqrt(12 * 12 + (1 - 1.4) ** 2), 1e-6);
  assert.ok(shot.dx > 0.99, `dx=${shot.dx}`);
  assert.equal(used[0][0], 'shatter');
  near(used[0][1], 12, 1e-9);
  near(used[0][2], 1, 1e-9);
  assert.equal(used[0][4], null);
});

test('끌어서 궤도 낙하: 드래그한 곳에 타격이 생긴다', () => {
  const run = newRun();
  run.player.fireT = 100;
  run.input.castModes[1] = 1; run.input.castUs[1] = 0; run.input.castVs[1] = -1;
  run.input.skillB = true;
  stepPlayer(run, DT);
  const s = run.strikes.find((q) => q.active);
  assert.ok(s);
  near(s.x, 0, 1e-9); near(s.z, 24, 1e-9);
  near(run.player.cd.orbital, 14, 0.02);
});

test('끌어서 내리꽂기: 드래그한 곳으로 착지점을 고른다(사거리 16)', () => {
  const run = newRun();
  run.player.fireT = 100;
  run.input.castModes[2] = 1; run.input.castUs[2] = -1; run.input.castVs[2] = 0;
  run.input.skillC = true;
  stepPlayer(run, DT);
  assert.ok(run.player.diveDur > 0);
  near(run.player.diveX1, -16, 1e-9);
  near(run.player.diveZ1, 0, 1e-9);
});

test('castModes가 0이면 castUs, castVs가 남아 있어도 지금 결과와 같다(자동 조준)', () => {
  const run = newRun();
  run.player.fireT = 100;
  const e = put(run, 0, { x: 0, z: -15, hp: 1000 });
  stepPlayer(run, DT);
  run.input.castModes[0] = 0; run.input.castUs[0] = 1; run.input.castVs[0] = 0;
  run.input.skillA = true;
  stepPlayer(run, DT);
  const shot = run.playerShots.find((s) => s.active);
  assert.ok(shot.dz < -0.99, '대상 쪽으로 간다');
  assert.equal(run.player.target, e);
});

test('끌기 칸이 아닌 버튼을 같은 프레임에 누르면 그 버튼은 자동 조준이다', () => {
  const run = newRun();
  run.player.fireT = 100;
  put(run, 0, { x: 0, z: -15, hp: 1000 });
  stepPlayer(run, DT);
  run.input.castModes[1] = 1; run.input.castUs[1] = 1; run.input.castVs[1] = 0;
  run.input.skillA = true;   // 파쇄탄은 자동
  run.input.skillB = true;   // 궤도 낙하만 끌기
  stepPlayer(run, DT);
  const shot = run.playerShots.find((s) => s.active);
  assert.ok(shot.dz < -0.99);
  const strike = run.strikes.find((q) => q.active);
  near(strike.x, 24, 1e-9);
});

test('A를 드래그해 떼고 같은 프레임에 B를 탭해도 A의 드래그 목표는 남는다(칸별 시전 요청)', () => {
  const run = newRun();
  run.player.fireT = 100;
  put(run, 0, { x: 0, z: -15, hp: 1000 });
  stepPlayer(run, DT);
  run.input.castModes[0] = 1; run.input.castUs[0] = 1; run.input.castVs[0] = 0;   // A: 오른쪽으로 드래그
  run.input.skillA = true;
  run.input.castModes[1] = 0;   // B: 탭(자동 조준)
  run.input.skillB = true;
  stepPlayer(run, DT);
  const shot = run.playerShots.find((s) => s.active);
  assert.ok(shot.dx > 0.5, 'A는 드래그한 오른쪽으로 간다');
  assert.equal(run.input.castModes[0], 0);
});

test('aimPreview: 조준 중이 아니면 거짓, 조준 중이면 드래그한 곳과 반경(A10 적용)', () => {
  const run = newRun();
  const o = {};
  assert.equal(aimPreview(run, o), false);
  run.input.aimSlot = 1; run.input.aimMode = 1; run.input.aimU = 0; run.input.aimV = 1;
  assert.equal(aimPreview(run, o), true);
  near(o.z, -24, 1e-9);
  near(o.radius, SKILLS.orbital.radius, 1e-9);
  run.player.stats.aoePct = 50;
  aimPreview(run, o);
  near(o.radius, SKILLS.orbital.radius * 1.5, 1e-9);
  run.input.aimSlot = 0;
  aimPreview(run, o);
  near(o.radius, SKILLS.shatter.radius * 1.5, 1e-9);
  run.input.aimSlot = 2;
  aimPreview(run, o);
  near(o.z, -16, 1e-9);
  near(o.lz, -16, 1e-9);
  assert.equal(o.differs, false);
  run.player.hp = 0;
  assert.equal(aimPreview(run, o), false);
});

test('할당 시험: 끌어서 시전과 미리 보기를 되풀이해도 힙이 늘지 않는다', () => {
  const run = newRun();
  run.player.fireT = 1e9;
  const o = {};
  const loop = (n) => {
    for (let i = 0; i < n; i++) {
      run.input.aimSlot = i % 3; run.input.aimMode = 1 + (i & 1); run.input.aimU = 0.3; run.input.aimV = 0.8;
      aimPreview(run, o);
      run.input.castModes[1] = 1; run.input.castUs[1] = 0.2; run.input.castVs[1] = 0.9;
      run.input.skillB = true;
      run.player.cd.orbital = 0;
      stepPlayer(run, DT);
      for (let k = 0; k < run.strikes.length; k++) run.strikes[k].active = false;
    }
  };
  loop(2000);
  // 힙 측정은 수거 시점에 흔들리므로 다섯 번 재서 가장 작은 증가를 본다(새는 코드는 매번 늘어난다)
  let least = Infinity;
  for (let k = 0; k < 5; k++) {
    if (global.gc) global.gc();
    const before = process.memoryUsage().heapUsed;
    loop(20000);
    least = Math.min(least, process.memoryUsage().heapUsed - before);
  }
  assert.ok(least < 3e6, `힙 증가 ${least} 바이트`);
});
