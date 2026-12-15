import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInputState } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { beginRun } from '../src/runlogic.js';
import { buildStageLayout } from '../src/terrain.js';
import { STAGES, ENEMIES, ELITES } from '../src/data.js';
import { KIND, FX, OWNER, STRIKE, ZONE, DMG_STYLE, ENEMY_CAP, DROP_CAP, ZONE_CAP, STRIKE_CAP } from '../src/constants.js';
import { createItem } from '../src/items.js';
import {
  NO_EVENTS, emit, queryEnemies, raycastEnemies, lineOfSight, playerHit, explode, flatDamage, applyBurn,
  explodeDive, killEnemy, damagePlayer, healPlayer, spawnDrop, dropLoot, rollScanner, spawnStrike, spawnZone, stepEnemyStatus,
} from '../src/combat.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);

function fakeMode() {
  return {
    id: 'fakeA', name: '가짜', showDepth: false, hasClearReward: true, unlocksTier: true,
    canEnter: () => true, stageIndexFor: (d) => d - 1, isFinalDepth: () => false,
    depthQBonus: () => 0, eliteCap: () => 0.35, spawnWeights: () => null, bossEnhanced: () => false,
    bossDrops: () => 2, bossRelic: () => false, onDepthComplete: () => ({ recordUpdated: false, rewards: [] }), previewNext: () => null,
  };
}

function newRun(tier = 1) {
  const run = beginRun(createDefaultSave(), fakeMode(), tier, 11, createInputState());
  // 시작 장비의 영향을 없애 계산을 단순하게 한다.
  const st = run.player.stats;
  st.atk = 10; st.dr = 0; st.critChance = 0; st.critDamage = 1.5;
  st.skillDmgPct = 0; st.procDmgPct = 0; st.eliteDmgPct = 0; st.aoePct = 0;
  st.fluxPct = 0; st.findPct = 0; st.killHeal = 0; st.condDmgPct = 0;
  st.uniques.L3 = false;
  run.player.x = 0; run.player.z = 0;
  return run;
}

function put(run, i, o = {}) {
  const e = i === 'boss' ? run.boss : run.enemies[i];
  const type = o.type || 'crack';
  e.alive = true; e.type = type;
  e.isBoss = !!o.boss; e.isElite = !!o.variant; e.variant = o.variant || null;
  const d = ENEMIES[type];
  e.radius = o.radius ?? (d ? d.radius : 2); e.height = o.height ?? (d ? d.height : 4);
  e.x = o.x ?? 0; e.y = o.y ?? 0; e.z = o.z ?? 0;
  e.hp = o.hp ?? 100; e.maxHp = e.hp;
  e.shield = o.shield ?? 0; e.shieldMax = o.shield ?? 0; e.shieldRegenT = 0;
  e.dmg = o.dmg ?? (d ? d.dmg : 10);
  e.stunT = 0; e.burnT = 0; e.burnDps = 0; e.despawnT = 0; e.sealRef = o.sealRef ?? null;
  if (!o.boss) run.aliveCount++;
  return e;
}

function fxOf(run, type) {
  const out = [];
  for (let i = 0; i < run.fx.count; i++) if (run.fx.list[i].type === type) out.push(run.fx.list[i]);
  return out;
}

test('emit: 처리기를 등록 순서대로 (run, ev)로 부른다', () => {
  const run = newRun();
  const log = [];
  run.effects.onKill.push((r, ev) => log.push(['a', r === run, ev.damage]));
  run.effects.onKill.push((r, ev) => log.push(['b', r === run, ev.damage]));
  run.ev.damage = 7;
  emit(run, 'onKill', run.ev);
  assert.deepEqual(log, [['a', true, 7], ['b', true, 7]]);
  emit(run, 'onDash', run.ev);
});

test('queryEnemies: 반경, 죽은 적, 사라지는 적, 보스 포함 여부', () => {
  const run = newRun();
  put(run, 0, { x: 5 });
  put(run, 1, { x: 30 });
  put(run, 2, { x: 4 }).alive = false;
  put(run, 3, { x: 3 }).despawnT = 1;
  put(run, 'boss', { type: 'ormun', boss: true, x: 6, radius: 1 });
  const out = new Array(48).fill(null);
  assert.equal(queryEnemies(run, 0, 0, 10, out, false), 1);
  assert.equal(out[0], run.enemies[0]);
  assert.equal(queryEnemies(run, 0, 0, 10, out, true), 2);
  assert.equal(out[1], run.boss);
  assert.equal(queryEnemies(run, 0, 0, 100, new Array(1).fill(null), true), 1);
});

test('raycastEnemies: 가까운 순, 사거리 밖과 빗나간 적 제외', () => {
  const run = newRun();
  put(run, 0, { x: 0, z: -20, y: 0, height: 2, radius: 1 });
  put(run, 1, { x: 0, z: -10, y: 0, height: 2, radius: 1 });
  put(run, 2, { x: 8, z: -10, y: 0, height: 2, radius: 1 });
  put(run, 3, { x: 0, z: -50, y: 0, height: 2, radius: 1 });
  const out = new Array(48).fill(null);
  const dist = new Float32Array(48);
  const n = raycastEnemies(run, 0, 1, 0, 0, 0, -1, 30, out, dist);
  assert.equal(n, 2);
  assert.equal(out[0], run.enemies[1]);
  assert.equal(out[1], run.enemies[0]);
  near(dist[0], 9, 1e-4);
  near(dist[1], 19, 1e-4);
});

test('lineOfSight: 배치가 없으면 참, 지형 아래로 지나는 선분은 막힘', () => {
  const run = newRun();
  assert.equal(lineOfSight(run, 0, 1, 0, 10, 1, 10), true);
  run.layout = buildStageLayout(STAGES[0]);
  assert.equal(lineOfSight(run, 0, 80, 0, 10, 80, 10), true);
  assert.equal(lineOfSight(run, 0, -50, 0, 10, -50, 10), false);
});

test('playerHit: 피해, 체력, 피해 숫자, 적중 효과 호출', () => {
  const run = newRun();
  const e = put(run, 0, { hp: 100 });
  const events = [];
  run.effects.onHit.push((r, ev) => events.push(['hit', ev.target === e, ev.kind, ev.procCoef]));
  run.effects.onCrit.push((r, ev) => events.push(['crit', ev.isCrit]));
  const dmg = playerHit(run, e, 2, KIND.BASIC, 1, 0);
  near(dmg, 20);
  near(e.hp, 80);
  const nums = fxOf(run, FX.DMG_NUM);
  assert.equal(nums.length, 1);
  near(nums[0].a, 20);
  assert.equal(nums[0].b, DMG_STYLE.NORMAL);
  assert.deepEqual(events, [['crit', false], ['hit', true, KIND.BASIC, 1]]);
});

test('playerHit: 발동 피해와 NO_EVENTS는 onHit을 부르지 않는다', () => {
  const run = newRun();
  const e = put(run, 0, { hp: 1000 });
  let hits = 0;
  run.effects.onHit.push(() => { hits++; });
  playerHit(run, e, 1, KIND.PROC, 1, 0);
  playerHit(run, e, 1, KIND.SKILL, 1, NO_EVENTS);
  assert.equal(hits, 0);
  playerHit(run, e, 1, KIND.SKILL, 1, 0);
  assert.equal(hits, 1);
});

test('playerHit: 치명타는 CRIT fx와 치명 피해 배수', () => {
  const run = newRun();
  run.player.stats.critChance = 1;
  const e = put(run, 0, { hp: 100 });
  const dmg = playerHit(run, e, 1, KIND.BASIC, 1, 0);
  near(dmg, 10 * run.player.stats.critDamage);
  assert.equal(fxOf(run, FX.CRIT).length, 1);
  assert.equal(fxOf(run, FX.DMG_NUM)[0].b, DMG_STYLE.CRIT);
});

test('playerHit: condDmgPct는 rollHit 안에서만 더해진다(상황 값은 잿더미 버프뿐)', () => {
  const run = newRun();
  run.player.stats.condDmgPct = 40;
  const e = put(run, 0, { hp: 1000 });
  near(playerHit(run, e, 1, KIND.BASIC, 1, 0), 14);
  run.player.ashBuffT = 2;
  near(playerHit(run, e, 1, KIND.BASIC, 1, 0), 10 * (1 + 0.65));
});

test('playerHit: 처치하면 killEnemy가 불리고 두 번 보상하지 않는다', () => {
  const run = newRun();
  const e = put(run, 0, { hp: 5 });
  playerHit(run, e, 1, KIND.BASIC, 1, 0);
  assert.equal(e.alive, false);
  assert.equal(run.totalKills, 1);
  assert.equal(run.aliveCount, 0);
  playerHit(run, e, 1, KIND.BASIC, 1, 0);
  assert.equal(run.totalKills, 1);
});

test('playerHit: 차폐 오라는 다른 적 피해를 30% 줄인다', () => {
  const run = newRun();
  const s = put(run, 0, { variant: 'shield', x: 0, z: 0, hp: 100, shield: 50 });
  run.shieldElites[0] = s; run.shieldEliteCount = 1;
  const near1 = put(run, 1, { x: 5, hp: 100 });
  const far = put(run, 2, { x: 20, hp: 100 });
  near(playerHit(run, near1, 1, KIND.BASIC, 1, 0), 7);
  near(playerHit(run, far, 1, KIND.BASIC, 1, 0), 10);
  near(playerHit(run, s, 1, KIND.BASIC, 1, 0), 10);
});

test('playerHit: 보호막이 먼저 줄고 넘친 피해가 체력으로 간다', () => {
  const run = newRun();
  const e = put(run, 0, { hp: 100, shield: 6 });
  playerHit(run, e, 1, KIND.BASIC, 1, 0);
  near(e.shield, 0);
  near(e.hp, 96);
  assert.equal(e.shieldRegenT, ELITES.shield.regenDelay);
});

test('explode: 반경에 aoePct 적용, 기절, 보스 기절 면역, 맞은 수', () => {
  const run = newRun();
  run.player.stats.aoePct = 100;
  put(run, 0, { x: 8, hp: 100 });
  put(run, 1, { x: 25, hp: 100 });
  put(run, 'boss', { type: 'ormun', boss: true, x: 3, hp: 1000, radius: 1 });
  const n = explode(run, 0, 0, 0, 5, 1, KIND.SKILL, 1, 2, 0);
  assert.equal(n, 2);
  near(run.enemies[0].hp, 90);
  near(run.enemies[0].stunT, 2);
  assert.equal(run.enemies[1].hp, 100);
  assert.equal(run.boss.stunT, 0);
  const ex = fxOf(run, FX.EXPLODE);
  assert.equal(ex.length, 1);
  near(ex[0].a, 10);
});

test('explode: 처치 연쇄가 중첩돼도 바깥 대상 목록이 유지된다', () => {
  const run = newRun();
  // 처리기가 처치 위치에서 다시 폭발한다. 단계 5에서 멈춘다.
  run.effects.onKill.push((r, ev) => {
    if (ev.chainDepth < 5) explode(r, ev.x, ev.y, ev.z, 3, 100, KIND.PROC, 1, 0, ev.chainDepth + 1);
  });
  for (let i = 0; i < 6; i++) put(run, i, { x: 2 + i * 2, hp: 1 });
  const n = explode(run, 0, 0, 0, 3, 100, KIND.SKILL, 1, 0, 0);
  assert.equal(n >= 1, true);
  for (let i = 0; i < 6; i++) assert.equal(run.enemies[i].alive, false, `enemy ${i}`);
  assert.equal(run.totalKills, 6);
});

test('onKill의 chainDepth는 explode가 넘긴 단계를 따른다', () => {
  const run = newRun();
  const seen = [];
  run.effects.onKill.push((r, ev) => seen.push(ev.chainDepth));
  put(run, 0, { x: 1, hp: 1 });
  explode(run, 0, 0, 0, 5, 100, KIND.PROC, 1, 0, 3);
  assert.deepEqual(seen, [3]);
});

test('flatDamage: 공격력 대신 고정값으로 coef 계산', () => {
  const run = newRun();
  const e = put(run, 0, { hp: 100 });
  near(flatDamage(run, e, 30, KIND.PROC), 30);
  near(e.hp, 70);
  run.player.stats.procDmgPct = 50;
  near(flatDamage(run, e, 30, KIND.PROC), 45);
});

test('applyBurn: 같은 적에는 큰 값으로 덮어쓴다', () => {
  const run = newRun();
  const e = put(run, 0);
  applyBurn(run, e, 5, 3);
  applyBurn(run, e, 3, 1);
  near(e.burnDps, 5);
  near(e.burnT, 3);
  applyBurn(run, e, 8, 4);
  near(e.burnDps, 8);
  near(e.burnT, 4);
});

test('stepEnemyStatus: 화상 틱, 처치, 기절과 번쩍임 감소, 보호막 재충전', () => {
  const run = newRun();
  const e = put(run, 0, { hp: 10 });
  applyBurn(run, e, 4, 2);
  e.stunT = 1; e.hitFlashT = 0.1;
  const s = put(run, 5, { hp: 10, shield: 20 }); s.shield = 0; s.shieldRegenT = 0.6;
  for (let i = 0; i < 40; i++) stepEnemyStatus(run, 1 / 60);
  near(e.hp, 8, 1e-6);
  near(e.stunT, 1 - 40 / 60, 1e-6);
  assert.equal(e.hitFlashT, 0);
  assert.equal(s.shield, 20);
  const k = put(run, 1, { hp: 1 });
  applyBurn(run, k, 10, 3);
  for (let i = 0; i < 40; i++) stepEnemyStatus(run, 1 / 60);
  assert.equal(k.alive, false);
  assert.equal(run.totalKills, 1);
});

test('killEnemy: 경험치, 섬광(fluxPct), 정예 4배', () => {
  const run = newRun();
  run.player.stats.fluxPct = 50;
  const e = put(run, 0, { type: 'crack', hp: 1 });
  killEnemy(run, e, 0);
  assert.equal(run.player.xp, 4);
  assert.equal(run.flux, Math.round(3 * 1.5));
  const el = put(run, 1, { type: 'crack', variant: 'shield', hp: 1, dmg: 12 });
  run.shieldElites[0] = el; run.shieldEliteCount = 1;
  const before = run.flux;
  killEnemy(run, el, 0);
  assert.equal(run.flux - before, Math.round(3 * 4 * 1.5));
  assert.equal(run.shieldEliteCount, 0);
  assert.equal(fxOf(run, FX.ENEMY_DIE).length, 2);
});

test('killEnemy: 보스는 bossDead를 켜고 mode.bossDrops 개수의 강화 아이템과 장비 1개를 떨군다', () => {
  const run = newRun();
  run.relicRng.chance = () => false;
  const b = put(run, 'boss', { type: 'ormun', boss: true, hp: 1 });
  killEnemy(run, b, 0);
  assert.equal(run.beacon.bossDead, true);
  assert.equal(run.tally.bossKills, 1, '보스 처치가 해금 값에 오른다');
  assert.equal(run.flux, 100);
  assert.equal(activeDrops(run).length, 3);
  assert.equal(run.aliveCount, 0);
  assert.ok(fxOf(run, FX.ITEM_DROP).length === 3);
});

test('killEnemy: 봉인함 sealAlive 감소, 정예 사망 효과(작열 지대, 서리 타격)', () => {
  const run = newRun();
  const seal = { sealAlive: 3 };
  const a = put(run, 0, { variant: 'blaze', hp: 1, dmg: ENEMIES.crack.dmg * 1.5 * 2, sealRef: seal, x: 4, z: 6 });
  killEnemy(run, a, 0);
  assert.equal(seal.sealAlive, 2);
  const zone = run.zones.find((z) => z.active);
  assert.ok(zone);
  assert.equal(zone.owner, OWNER.ENEMY);
  assert.equal(zone.kind, ZONE.ENEMY_FIRE);
  near(zone.dps, ELITES.blaze.deathFireDps * 2);
  near(zone.radius, 3);
  near(zone.t, 3);
  const f = put(run, 1, { variant: 'frost', hp: 1, dmg: ENEMIES.crack.dmg * 1.5 * 3 });
  killEnemy(run, f, 0);
  const st = run.strikes.find((s) => s.active);
  assert.ok(st);
  assert.equal(st.owner, OWNER.ENEMY);
  assert.equal(st.kind, STRIKE.ENEMY_AREA);
  near(st.delay, 2);
  near(st.radius, 6);
  near(st.dmg, 90);
});

test('killEnemy: killHeal과 onKill 사건', () => {
  const run = newRun();
  run.player.hp = 100;
  run.player.stats.killHeal = 5;
  const seen = [];
  run.effects.onKill.push((r, ev) => seen.push([ev.target.index, ev.chainDepth, ev.x]));
  const e = put(run, 2, { hp: 1, x: 3 });
  killEnemy(run, e, 2);
  near(run.player.hp, 105);
  assert.deepEqual(seen, [[2, 2, 3]]);
  assert.equal(fxOf(run, FX.HEAL).length, 1);
});

test('damagePlayer: 피해 경감, 무적, god, onDamaged', () => {
  const run = newRun();
  run.player.hp = 100;
  run.player.stats.dr = 0.5;
  let got = 0;
  run.effects.onDamaged.push((r, ev) => { got = ev.damage; });
  near(damagePlayer(run, 20, null, null), 10);
  near(run.player.hp, 90);
  near(got, 10);
  assert.equal(fxOf(run, FX.PLAYER_HURT).length, 1);
  assert.equal(fxOf(run, FX.DMG_NUM)[0].b, DMG_STYLE.PLAYER);
  run.player.invulnT = 0.3;
  assert.equal(damagePlayer(run, 20, null, null), 0);
  run.player.invulnT = 0;
  run.debug.god = true;
  assert.equal(damagePlayer(run, 20, null, null), 0);
  near(run.player.hp, 90);
});

test('damagePlayer: 작열은 화상, 서리는 감속', () => {
  const run = newRun();
  run.player.hp = 100;
  damagePlayer(run, 50, null, 'blaze');
  near(run.player.burnT, 3);
  near(run.player.burnDps, 10);
  damagePlayer(run, 10, null, 'frost');
  near(run.player.slowT, 2);
  near(run.player.slowPct, 0.3);
});

test('damagePlayer: 체력은 0 아래로 내려가지 않는다', () => {
  const run = newRun();
  run.player.hp = 5;
  damagePlayer(run, 50, null, null);
  assert.equal(run.player.hp, 0);
});

test('healPlayer: 최대 체력까지', () => {
  const run = newRun();
  const max = run.player.stats.maxHp;
  run.player.hp = max - 3;
  healPlayer(run, 50);
  near(run.player.hp, max);
  assert.equal(fxOf(run, FX.HEAL)[0].a, 3);
});

test('spawnDrop: 풀이 가득이면 바로 줍는다(장비는 확보 가방으로)', () => {
  const run = newRun();
  const mk = () => createItem(run.rng, { slot: 'head', weaponType: null, rarity: 2, ilvl: 3, uniqueId: null, setId: null });
  for (let i = 0; i < DROP_CAP; i++) spawnDrop(run, mk(), i, 0);
  assert.equal(run.bagSecured.length, 0);
  spawnDrop(run, mk(), 0, 0);
  assert.equal(run.bagSecured.length, 1);
});

test('dropLoot: count개를 드롭 풀에 넣는다', () => {
  const run = newRun();
  dropLoot(run, 'large', 3, 4, 3);
  let n = 0;
  for (let i = 0; i < run.drops.length; i++) {
    const d = run.drops[i];
    if (!d.active) continue;
    n++;
    assert.ok(d.item.rarity >= 2);
    assert.equal(d.x, 3);
    assert.equal(d.z, 4);
  }
  assert.equal(n, 3);
});

test('spawnStrike: 필드 설정, 가득이면 null', () => {
  const run = newRun();
  const s = spawnStrike(run, OWNER.PLAYER, STRIKE.ORBITAL, 1, 2, 7, 0.8, 9, 0, 1, 1);
  assert.equal(s.active, true);
  assert.equal(s.total, 0.8);
  assert.equal(s.delay, 0.8);
  assert.equal(s.coef, 9);
  assert.equal(s.stun, 1);
  for (let i = 1; i < STRIKE_CAP; i++) spawnStrike(run, OWNER.PLAYER, STRIKE.ORBITAL, 0, 0, 1, 1, 1, 0, 1, 0);
  assert.equal(spawnStrike(run, OWNER.PLAYER, STRIKE.ORBITAL, 0, 0, 1, 1, 1, 0, 1, 0), null);
});

test('spawnZone: 가득이면 남은 시간이 가장 짧은 지대를 덮어쓴다', () => {
  const run = newRun();
  for (let i = 0; i < ZONE_CAP; i++) spawnZone(run, OWNER.PLAYER, ZONE.PLAYER_FIRE, 0, 0, 0, 0, 1, 5 + i, 1);
  run.zones[4].t = 0.1;
  const z = spawnZone(run, OWNER.PLAYER, ZONE.PLAYER_FIRE, 9, 9, 9, 9, 2, 3, 7);
  assert.equal(z, run.zones[4]);
  assert.equal(z.ax, 9);
  assert.equal(z.t, 3);
  assert.equal(z.dps, 7);
});

test('healPlayer: 체력 0이면 회복하지 않는다', () => {
  const run = newRun();
  run.player.hp = 0;
  healPlayer(run, 50);
  assert.equal(run.player.hp, 0);
  assert.equal(fxOf(run, FX.HEAL).length, 0);
});

test('화상 틱: 사라지는 중인 적은 건너뛴다', () => {
  const run = newRun();
  const e = put(run, 0, { hp: 10 });
  applyBurn(run, e, 4, 2);
  e.despawnT = 1;
  for (let i = 0; i < 90; i++) stepEnemyStatus(run, 1 / 60);
  assert.equal(e.hp, 10);
});

test('damagePlayer: 충격 흡수 30%는 받는 피해를 0.7배로, 피해 경감과는 곱으로 적용한다', () => {
  const run = newRun();
  run.player.hp = 100;
  run.player.stats.dmgTakenPct = 30;
  near(damagePlayer(run, 20, null, null), 14);
  near(run.player.hp, 86);
  run.player.stats.dr = 0.5;
  near(damagePlayer(run, 20, null, null), 7);
  near(run.player.hp, 79);
  run.player.stats.dmgTakenPct = 0;
  near(damagePlayer(run, 20, null, null), 10);
});

test('explodeDive: 중첩 한도로 일찍 반환해도 높이 제한이 다음 폭발에 남지 않는다', () => {
  const run = newRun();
  let early = -1;
  run.effects.onKill.push((r, ev) => {
    if (ev.chainDepth < 7) explode(r, ev.x, ev.y, ev.z, 3, 100, KIND.PROC, 1, 0, ev.chainDepth + 1);
    else if (early < 0) early = explodeDive(r, ev.x, 100, ev.z, 3, 1, 1, 0, 1);   // nest가 한도라 바로 돌아온다
  });
  for (let i = 0; i < 8; i++) put(run, i, { x: 2 + i * 2, hp: 1 });
  explode(run, 0, 0, 0, 3, 100, KIND.SKILL, 1, 0, 0);
  assert.equal(early, 0);
  put(run, 8, { x: -30, hp: 100 });
  assert.equal(explode(run, -30, 0, 0, 3, 1, KIND.SKILL, 1, 0, 0), 1);
});

// ---- 탐사 신호기 드롭 굴림(무기 스킬 설계 3.3) ----
function activeDrops(run) {
  const out = [];
  for (let i = 0; i < run.drops.length; i++) if (run.drops[i].active) out.push(run.drops[i]);
  return out;
}

test('rollScanner: 전용 난수만 쓰고, 출처별 확률(대형 5, 봉인 8, 보스 5, 정예 0.5%)로 떨군다', () => {
  const run = newRun();
  const seen = [];
  run.relicRng.chance = (p) => { seen.push(p); return true; };
  for (const src of ['large', 'sealed', 'boss', 'elite']) rollScanner(run, src, 1, 1);
  assert.deepEqual(seen, [0.05, 0.08, 0.05, 0.005]);
  const ds = activeDrops(run);
  assert.equal(ds.length, 4);
  assert.equal(ds[0].item.relic, 'scanner');
  assert.equal(ds[0].item.rarity, 3);
  assert.equal(ds[0].item.slot, null);
});

test('rollScanner: 굴림이 빗나가면 드롭이 없고, 전투 난수(run.rng) 순서는 그대로다', () => {
  const a = newRun();
  const b = newRun();
  a.relicRng.chance = () => false;
  for (let i = 0; i < 10; i++) rollScanner(a, 'elite', 0, 0);
  assert.equal(activeDrops(a).length, 0);
  assert.equal(a.rng.next(), b.rng.next());
});

test('killEnemy: 정예 처치에서 신호기 굴림(0.5%)이 장비 드롭과 따로 나온다', () => {
  const run = newRun();
  run.rng.chance = () => false;
  run.relicRng.chance = (p) => p === 0.005;
  const e = put(run, 0, { variant: 'blaze', hp: 1, dmg: ENEMIES.crack.dmg * 1.5 * 2 });
  killEnemy(run, e, 0);
  const ds = activeDrops(run);
  assert.equal(ds.length, 1);
  assert.equal(ds[0].item.relic, 'scanner');
});

test('killEnemy: 보스는 신호기를 굴리고(5%), 모드가 마지막 보스라고 하면 굴리지 않는다', () => {
  const run = newRun();
  run.relicRng.chance = (p) => p === 0.05;
  run.mode.bossRelic = () => true;
  const b = put(run, 'boss', { type: 'ormun', boss: true, hp: 1 });
  killEnemy(run, b, 0);
  let relics = 0;
  for (const d of activeDrops(run)) if (d.item.relic === 'scanner') relics++;
  assert.equal(relics, 1);
  const run2 = newRun();
  run2.relicRng.chance = () => true;
  run2.mode.bossRelic = () => false;
  killEnemy(run2, put(run2, 'boss', { type: 'ormun', boss: true, hp: 1 }), 0);
  for (const d of activeDrops(run2)) assert.notEqual(d.item.relic, 'scanner');
});

// ---- 드롭 규칙(무기 스킬 설계 1.4, 1.5, 9장 11단계) ----
import { dropBoost, boostUsable } from '../src/combat.js';
import { rollBoost } from '../src/items.js';
import { BOOSTS, BOOST_DROP, GEAR_DROP, BOOST_TIERS } from '../src/data.js';
import { createRng } from '../src/rng.js';

test('killEnemy: 보스는 강화 아이템 2개(첫째는 드묾 이상)와 장비 1개를 떨군다(마지막 보스는 장비 2개)', () => {
  const run = newRun();
  run.relicRng.chance = () => false;
  killEnemy(run, put(run, 'boss', { type: 'ormun', boss: true, hp: 1 }), 0);
  const ds = activeDrops(run);
  assert.equal(ds.filter((d) => d.item.relic).length, 2);
  assert.equal(ds.filter((d) => !d.item.relic).length, 1);
  assert.ok(ds.filter((d) => d.item.relic).some((d) => d.item.rarity >= 2));
  const last = newRun();
  last.relicRng.chance = () => false;
  killEnemy(last, put(last, 'boss', { type: 'eiron', boss: true, hp: 1 }), 0);
  const dl = activeDrops(last);
  assert.equal(dl.filter((d) => d.item.relic).length, 2);
  assert.equal(dl.filter((d) => !d.item.relic).length, 2);
});

test('killEnemy: 졸개와 정예의 강화 아이템(2%, 30%)과 장비(0.2%, 3%) 확률이 따로다', () => {
  const run = newRun();
  const seenRng = [], seenRelic = [];
  run.rng.chance = (p) => { seenRng.push(p); return false; };
  run.relicRng.chance = (p) => { seenRelic.push(p); return false; };
  killEnemy(run, put(run, 0, { hp: 1 }), 0);
  assert.deepEqual(seenRng, [0.002]);
  assert.deepEqual(seenRelic, [0.02]);
  seenRng.length = 0; seenRelic.length = 0;
  killEnemy(run, put(run, 1, { variant: 'blaze', hp: 1, dmg: ENEMIES.crack.dmg * 1.5 * 2 }), 0);
  assert.deepEqual(seenRng, [0.03]);
  assert.deepEqual(seenRelic, [0.30, 0.005]);
  assert.equal(activeDrops(run).length, 0);
  run.rng.chance = () => true;
  run.relicRng.chance = (p) => p === 0.02;
  killEnemy(run, put(run, 2, { hp: 1 }), 0);
  const ds = activeDrops(run);
  assert.equal(ds.length, 2);
  assert.equal(ds.filter((d) => d.item.relic).length, 1);
});

test('dropBoost: 첫째만 minTier로 굴리고 전용 난수만 쓴다(run.rng 순서 불변)', () => {
  const a = newRun();
  const b = newRun();
  dropBoost(a, 'large', 1, 2, 2, 'high', null);
  const ds = activeDrops(a);
  assert.equal(ds.length, 2);
  for (const d of ds) assert.equal(d.item, BOOSTS[d.item.relic].item);
  assert.ok(ds[0].item.rarity >= 2);
  assert.equal(a.rng.next(), b.rng.next());
});

test('rollBoost: 보통 굴림은 흔함 72, 드묾 24, 전설 4%(1만 번, 오차 2%p), 드묾 이상 굴림은 흔함이 없다', () => {
  const rng = createRng(1234);
  const n = 10000;
  const cnt = { common: 0, rare: 0, legend: 0, special: 0 };
  for (let i = 0; i < n; i++) cnt[BOOSTS[rollBoost(rng, 'plain', null)].tier]++;
  assert.ok(Math.abs(cnt.common / n - BOOST_TIERS.plain.common) < 0.02);
  assert.ok(Math.abs(cnt.rare / n - BOOST_TIERS.plain.rare) < 0.02);
  assert.ok(Math.abs(cnt.legend / n - BOOST_TIERS.plain.legend) < 0.02);
  assert.equal(cnt.special, 0);
  const hi = { common: 0, rare: 0, legend: 0 };
  for (let i = 0; i < n; i++) hi[BOOSTS[rollBoost(rng, 'high', null)].tier]++;
  assert.equal(hi.common, 0);
  assert.ok(Math.abs(hi.rare / n - 0.85) < 0.02);
  assert.ok(Math.abs(hi.legend / n - 0.15) < 0.02);
});

test('rollBoost: 범주를 고르면 그 범주만 나오고, 비어 있는 등급은 비율에서 뺀다', () => {
  const rng = createRng(77);
  const seen = { atk: new Set(), def: new Set(), util: new Set() };
  for (let i = 0; i < 3000; i++) {
    for (const cat of ['atk', 'def', 'util']) {
      const id = rollBoost(rng, i % 2 ? 'plain' : 'high', cat);
      assert.equal(BOOSTS[id].cat, cat);
      assert.notEqual(id, 'scanner');
      seen[cat].add(id);
    }
  }
  assert.ok(seen.def.has('wick') && seen.def.has('module'));
  assert.ok(seen.util.has('fuel') && seen.util.has('magnet'));
});

test('드롭 표: 장비 확률과 보스 개수는 GEAR_DROP, 강화 아이템은 BOOST_DROP에서 읽는다', () => {
  assert.deepEqual([GEAR_DROP.enemy.chance, GEAR_DROP.elite.chance, GEAR_DROP.large.chance], [0.002, 0.03, 0.10]);
  assert.deepEqual([BOOST_DROP.enemy.chance, BOOST_DROP.elite.chance, BOOST_DROP.large.extraChance], [0.02, 0.30, 0.30]);
});

// ---- 불사 심지(무기 스킬 설계 1.2, 9장 13단계) ----
import { gainStack } from '../src/runlogic.js';

test('불사 심지: 죽을 피해를 체력 1로 버티고 2초 무적, 주변 8 m에 공격력 500%, 스테이지마다 n번', () => {
  const run = newRun();
  const p = run.player;
  gainStack(run, BOOSTS.wick.item);
  gainStack(run, BOOSTS.wick.item);
  assert.equal(p.wickLeft, 2);
  p.stats.atk = 10; p.stats.critChance = 0; p.stats.procDmgPct = 0; p.stats.aoePct = 0;   // 쌓임 계산이 덮은 값을 시험용으로 되돌린다
  p.hp = 50;
  const near1 = put(run, 0, { x: 5, z: 0, hp: 1000 });
  const far = put(run, 1, { x: 20, z: 0, hp: 1000 });
  damagePlayer(run, 1e6, null);
  assert.equal(p.hp, 1);
  assert.equal(p.invulnT, 2);
  assert.equal(p.wickLeft, 1);
  assert.equal(fxOf(run, FX.WICK).length, 1);
  assert.equal(near1.maxHp - near1.hp, 10 * 5);
  assert.equal(far.hp, 1000);
  // 무적 중에는 피해가 없다
  assert.equal(damagePlayer(run, 1e6, null), 0);
  p.invulnT = 0;
  damagePlayer(run, 1e6, null);
  assert.equal(p.hp, 1);
  assert.equal(p.wickLeft, 0);
  p.invulnT = 0;
  damagePlayer(run, 1e6, null);
  assert.equal(p.hp, 0);
});

test('불사 심지: 일반 피해에는 쓰지 않고, 새 스테이지에서 쌓임 수만큼 다시 채운다', async () => {
  const { getMode } = await import('../src/modes.js');
  const { startStage } = await import('../src/stage.js');
  const run = beginRun(createDefaultSave(), getMode('normal'), 1, 11, createInputState());
  startStage(run, 1);
  run.player.stackN.wick = 3;
  run.player.wickLeft = 3;
  run.player.hp = 100;
  damagePlayer(run, 10, null);
  assert.equal(run.player.wickLeft, 3);
  assert.ok(run.player.hp > 0 && run.player.hp < 100);
  run.player.wickLeft = 0;
  startStage(run, 2);
  assert.equal(run.player.wickLeft, 3);
});

test('불사 심지: 작열 변형의 죽을 피해로 터져도 화상이 안 걸려 무적이 끝난 뒤 2.5초를 더 산다', async () => {
  const { stepPlayer } = await import('../src/player.js');
  const run = newRun();
  const p = run.player;
  gainStack(run, BOOSTS.wick.item);
  p.hp = 50;
  damagePlayer(run, 1e6, null, 'blaze');
  assert.equal(p.hp, 1);
  assert.equal(p.burnT, 0);
  assert.equal(p.burnDps, 0);
  for (let i = 0; i < 60 * 4.5; i++) stepPlayer(run, 1 / 60);
  assert.ok(p.hp > 0, `hp ${p.hp}`);
});

test('불사 심지: 화상 틱으로 터지면 남은 화상과 서리 감속도 지운다', async () => {
  const { stepPlayer } = await import('../src/player.js');
  const run = newRun();
  const p = run.player;
  gainStack(run, BOOSTS.wick.item);
  p.hp = 1;
  p.burnT = 3; p.burnDps = 20; p.burnTickT = 0.01;
  stepPlayer(run, 1 / 60);
  stepPlayer(run, 1 / 60);
  assert.equal(p.wickLeft, 0);
  assert.equal(p.burnT, 0);
  for (let i = 0; i < 60 * 4.5; i++) stepPlayer(run, 1 / 60);
  assert.ok(p.hp > 0, `hp ${p.hp}`);
});

// ---- 흡혈 송곳 ----
function leechRun(n) {
  const run = newRun();
  const p = run.player;
  p.stats.leechPct = Math.min(BOOSTS.leech.cap, 100 * (1 - 1 / (1 + BOOSTS.leech.k * n)));
  p.stats.maxHp = 1000;
  p.hp = 500;
  return run;
}

test('흡혈 송곳: 기본과 스킬 피해는 전부, 지속 피해와 자동 공격(PROC)은 절반만 친다', () => {
  const run = leechRun(5);
  const pct = run.player.stats.leechPct / 100;
  const e = put(run, 0, { x: 3, z: 0, hp: 1e6 });
  const d1 = playerHit(run, e, 1, KIND.BASIC, 0, 0);
  near(run.player.hp, 500 + d1 * pct);
  run.player.leechT = 0; run.player.hp = 500;
  const d2 = playerHit(run, e, 1, KIND.PROC, 0, 0);
  near(run.player.hp, 500 + d2 * pct * 0.5);
});

test('흡혈 송곳: 쌓임 값은 1개 약 1.2%, 5개 약 5.7%, 상한 9%', () => {
  const f = (n) => 100 * (1 - 1 / (1 + BOOSTS.leech.k * n));
  assert.ok(f(1) > 1.1 && f(1) < 1.3);
  assert.ok(f(5) > 5.6 && f(5) < 5.8);
  assert.ok(f(50) > BOOSTS.leech.cap);
  assert.equal(leechRun(50).player.stats.leechPct, BOOSTS.leech.cap);
});

test('흡혈 송곳: 0.1초 구간마다 최대 체력의 1.5%까지만 되찾고 구간이 지나면 다시 받는다', () => {
  const run = leechRun(50);
  const p = run.player;
  const e = put(run, 0, { x: 3, z: 0, hp: 1e9 });
  p.stats.atk = 1e5;
  for (let i = 0; i < 20; i++) playerHit(run, e, 1, KIND.BASIC, 0, 0);
  near(p.hp, 500 + 1000 * BOOSTS.leech.spanCap);
  p.leechT = 0;   // 0.1초가 지났다
  playerHit(run, e, 1, KIND.BASIC, 0, 0);
  near(p.hp, 500 + 2 * 1000 * BOOSTS.leech.spanCap);
});

test('흡혈 송곳: 적 남은 체력을 넘는 피해는 치지 않고, 같은 입력이면 결과가 같다', () => {
  const once = () => {
    const run = leechRun(5);
    const e = put(run, 0, { x: 3, z: 0, hp: 4 });
    run.player.stats.atk = 1000;
    playerHit(run, e, 1, KIND.BASIC, 0, 0);
    return run.player.hp;
  };
  near(once(), 500 + 4 * (leechRun(5).player.stats.leechPct / 100));
  assert.equal(once(), once());
});

test('흡혈 송곳: 불사 심지로 버틴 뒤에도 되찾고, 죽은 뒤에는 되찾지 않는다', () => {
  const run = leechRun(5);
  const p = run.player;
  const e = put(run, 0, { x: 3, z: 0, hp: 1e6 });
  p.hp = 0;
  playerHit(run, e, 1, KIND.BASIC, 0, 0);
  assert.equal(p.hp, 0);
  p.hp = 1; p.invulnT = 2;
  playerHit(run, e, 1, KIND.BASIC, 0, 0);
  assert.ok(p.hp > 1);
});

test('흡혈 송곳: 노을에게만 나오고 다른 인양사는 다시 굴리며, 같은 시드면 결과가 같다', () => {
  const roll = (charId) => {
    const run = newRun();
    run.charId = charId;
    const seen = [];
    for (let i = 0; i < 400; i++) {
      dropBoost(run, 'large', 0, 0, 1, 'high', 'def');
    }
    for (let k = 0; k < run.drops.length; k++) if (run.drops[k].active) seen.push(run.drops[k].item.relic);
    return seen;
  };
  assert.ok(!boostUsable('leech', 'haram') && boostUsable('leech', 'noeul') && boostUsable('body', 'haram'));
  const h = roll('haram');
  assert.ok(h.length > 0 && !h.includes('leech'));
  assert.deepEqual(roll('haram'), h);
});
