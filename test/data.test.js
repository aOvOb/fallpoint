import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/constants.js';
import * as D from '../src/data.js';

test('옵션 19개와 슬롯 목록이 기획 4.4와 같다', () => {
  assert.equal(D.AFFIX_IDS.length, 19);
  assert.deepEqual(D.AFFIX_IDS, [
    'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11',
    'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'U1', 'U2',
  ]);
  const slots = {
    A1: 'weapon,core,module', A2: 'weapon,core', A3: 'weapon,core,module,legs',
    A4: 'weapon,head,core,module', A5: 'weapon,head,core,module', A6: 'weapon,head,core,module',
    A7: 'head,core,module', A8: 'weapon,core,module', A9: 'weapon,core,module', A10: 'weapon,core',
    A11: 'weapon,body,module', D1: 'head,body,legs,module', D2: 'head,body,legs', D3: 'head,body,legs',
    D4: 'body,legs,module', D5: 'legs', D6: 'legs', U1: 'head,legs,module', U2: 'head,core,module',
  };
  for (const id of D.AFFIX_IDS) assert.equal(D.AFFIXES[id].slots.join(','), slots[id], id);
  const range = {
    A1: [3, 6, 0.10], A2: [4, 8, 0.03], A3: [3, 6, 0.03], A4: [2, 4, 0.03], A5: [8, 15, 0.03],
    A6: [6, 12, 0.03], A7: [3, 6, 0], A8: [5, 10, 0.03], A9: [8, 15, 0.03], A10: [5, 10, 0],
    A11: [2, 4, 0.10], D1: [15, 30, 0.10], D2: [3, 6, 0.03], D3: [4, 8, 0.10], D4: [1, 2, 0.10],
    D5: [3, 6, 0], D6: [5, 10, 0], U1: [5, 10, 0], U2: [3, 6, 0.03],
  };
  for (const id of D.AFFIX_IDS) {
    const a = D.AFFIXES[id];
    assert.deepEqual([a.min, a.max, a.g], range[id], id);
  }
  for (const id of ['A1', 'A11', 'D1', 'D3', 'D4']) assert.equal(D.AFFIXES[id].pct, false, id);
  assert.equal(D.AFFIX_IDS.filter((id) => D.AFFIXES[id].pct).length, 14);
  assert.deepEqual(D.SLOTS, ['weapon', 'head', 'body', 'legs', 'core', 'module']);
});

test('전설 10개의 슬롯과 무기 종류', () => {
  const ids = Object.keys(D.LEGENDARIES);
  assert.equal(ids.length, 10);
  const slots = ['weapon', 'weapon', 'weapon', 'head', 'head', 'body', 'body', 'legs', 'core', 'module'];
  ids.forEach((id, i) => assert.equal(D.LEGENDARIES[id].slot, slots[i], id));
  assert.deepEqual(['L1', 'L2', 'L3'].map((id) => D.LEGENDARIES[id].weaponType), ['rifle', 'shotgun', 'rail']);
  for (const id of ids.slice(3)) assert.equal(D.LEGENDARIES[id].weaponType, null, id);
  for (const id of ids) {
    const l = D.LEGENDARIES[id];
    assert.ok(l.name && l.axis && l.desc && l.p, id);
  }
});

test('세트 부위 이름 8개', () => {
  const names = [];
  for (const s of Object.values(D.SETS)) {
    assert.deepEqual(Object.keys(s.pieces), D.SET_SLOTS);
    names.push(...Object.values(s.pieces));
    assert.ok(s.desc2 && s.desc4);
  }
  assert.equal(names.length, 8);
  assert.equal(new Set(names).size, 8);
  assert.ok(names.includes('폭풍 전령의 심장석'));
  assert.ok(names.includes('잿더미 순례자의 향로'));
});

test('적 5종 체력 60/90/400/70/45', () => {
  assert.deepEqual(D.ENEMY_TYPES, ['crack', 'spitter', 'shell', 'eye', 'seed']);
  assert.deepEqual(D.ENEMY_TYPES.map((t) => D.ENEMIES[t].hp), [60, 90, 400, 70, 45]);
  assert.deepEqual(D.ELITE_TYPES.map((t) => D.ELITES[t].hpMult), [4.0, 4.0, 3.0]);
  assert.equal(D.BOSSES.ormun.hp, 5000);
  assert.equal(D.BOSSES.eiron.hp, 9000);
  assert.equal(D.BOSSES.ormun.drops, C.BOSS_DROPS_NORMAL);
  assert.equal(D.BOSSES.eiron.drops, C.BOSS_DROPS_FINAL);
});

test('희귀도 배수, 옵션 수, 최대 강화', () => {
  assert.deepEqual(D.RARITIES.map((r) => r.baseMult), [1.0, 1.1, 1.2, 1.3, 1.4, 1.3]);
  assert.deepEqual(D.RARITIES.map((r) => r.affixCount), [0, 1, 2, 4, 3, 3]);
  assert.deepEqual(D.RARITIES.map((r) => r.maxEnh), [2, 4, 6, 8, 10, 10]);
  assert.deepEqual(D.RARITIES.map((r) => r.baseWeight), [60, 28, 9.5, 2.0, 0.2, 0.3]);
  assert.deepEqual(D.RARITIES.map((r) => r.color),
    ['#C8CCD0', '#5FD068', '#4AA3FF', '#B06CFF', '#FF9A2E', '#2EE6C8']);
});

test('유료 상자 비용 합은 상자 수와 비용의 곱의 합', () => {
  let sum = 0;
  for (const k of D.CHEST_KINDS) sum += D.CHESTS[k].count * D.CHESTS[k].cost;
  const { small, large, typed, repair } = D.CHESTS;
  assert.equal(sum, small.count * small.cost + large.count * large.cost + typed.count * typed.cost + repair.count * repair.cost);
  assert.deepEqual(D.CHEST_KINDS, ['small', 'large', 'typed', 'sealed', 'debris', 'repair']);
});

test('기록 보상 5줄', () => {
  const r = D.INF_RECORD_REWARDS;
  assert.equal(r.length, 5);
  assert.deepEqual(r.map((x) => x.depth), [4, 6, 8, 10, 12]);
  assert.deepEqual(r.map((x) => x.gold), [400, 800, 1200, 1600, 2000]);
  assert.deepEqual(r.map((x) => x.glow), [1, 1, 2, 2, 3]);
  assert.deepEqual(r.map((x) => x.item), [false, true, false, true, false]);
});

test('스테이지 3개와 무리 가중치', () => {
  assert.equal(D.STAGES.length, 3);
  assert.deepEqual(D.STAGES.map((s) => s.boss), ['ormun', 'ormun', 'eiron']);
  assert.deepEqual(D.STAGES.map((s) => s.beaconRadius), [30, 30, 40]);
  assert.deepEqual(D.STAGES.map((s) => s.fixedBeacon), [false, false, true]);
  assert.deepEqual(Object.values(D.STAGES[0].weights), [50, 30, 0, 0, 20]);
  assert.deepEqual(Object.values(D.STAGES[1].weights), [35, 20, 15, 20, 10]);
  assert.deepEqual(Object.values(D.STAGES[2].weights), [25, 20, 20, 20, 15]);
  for (const s of D.STAGES) {
    assert.deepEqual(Object.keys(s.weights), D.ENEMY_TYPES);
    assert.ok(s.props.length > 0);
    assert.ok(s.fog.near < s.fog.far);
  }
});

test('상수와 열거값', () => {
  assert.equal(C.SIM_DT, 1 / 60);
  assert.equal(C.BAG_SIZE, 30);
  assert.equal(C.STASH_SIZE, 120);
  assert.equal(C.ENEMY_CAP, 40);
  assert.equal(C.PLAY_HALF, 72);
  assert.deepEqual(C.INF_STAGE_CYCLE, [0, 1, 2]);
  assert.equal(C.CAPS.atkSpdPct, 150);
  assert.equal(C.FX.TOAST, 24);
  assert.equal(C.PHASE.DEAD, 3);
  assert.deepEqual(C.MODE_IDS, ['normal', 'infinite']);
  assert.ok(Object.isFrozen(C.FX));
});

test('분해, 슬롯, 무기, 스킬 표', () => {
  assert.deepEqual(D.SALVAGE[4], { scrap: 15, dust: 6, shard: 3, glow: 1 });
  assert.deepEqual(D.SALVAGE[5], D.SALVAGE[4]);
  assert.equal(D.SLOTS.reduce((s, k) => s + D.SLOT_INFO[k].weight, 0), 100);
  assert.deepEqual(D.WEAPON_TYPES.map((t) => D.WEAPONS[t].range), [28, 14, 40]);
  assert.equal(D.WEAPONS.rail.critBonus, 0.10);
  assert.deepEqual([D.SKILLS.shatter.cd, D.SKILLS.orbital.cd, D.SKILLS.dash.cd], [5, 14, 4]);
  assert.deepEqual(D.DROP_SOURCES.clear, { q: 4.0, minRarity: 3 });
  assert.deepEqual(D.MATERIAL_NAMES, { scrap: '고철', dust: '별가루', shard: '궤도 핵편', glow: '잔광' });
});

test('데이터 표는 동결되어 있다', () => {
  assert.ok(Object.isFrozen(D.ENEMIES.crack));
  assert.ok(Object.isFrozen(D.STAGES[0].props[0]));
  assert.throws(() => { D.ENEMIES.crack.hp = 1; }, TypeError);
});

test('화면 문구에 가운뎃점과 긴 대시가 없다', () => {
  const text = JSON.stringify(D);
  assert.ok(!text.includes(String.fromCharCode(0xB7)));
  assert.ok(!text.includes(String.fromCharCode(0x2014)));
});

test('보조 무장 키는 무기 종류에 arc를 더한 것과 같다', () => {
  assert.deepEqual(Object.keys(D.SIDEARMS), [...D.WEAPON_TYPES, 'arc']);
  for (const id of Object.keys(D.SIDEARMS)) {
    const s = D.SIDEARMS[id];
    assert.ok(s.period > 0 && s.c1 > 0, id);
    assert.match(s.color, /^#[0-9A-F]{6}$/, id);
  }
  assert.deepEqual([D.SIDEARMS.rifle.period, D.SIDEARMS.shotgun.period, D.SIDEARMS.rail.period, D.SIDEARMS.arc.period], [1.2, 2.4, 3.0, 2.0]);
  assert.deepEqual([D.SIDEARMS.rifle.c1, D.SIDEARMS.shotgun.c1, D.SIDEARMS.rail.c1, D.SIDEARMS.arc.c1], [0.30, 0.60, 0.80, 0.40]);
  assert.deepEqual(D.SIDEARMS.rifle.targets, [2, 3, 4]);
  assert.deepEqual(D.SIDEARMS.shotgun.radius, [3, 3.5, 4]);
  assert.deepEqual(D.SIDEARMS.rail.stun, [0, 0.3, 0.5]);
  assert.deepEqual(D.SIDEARMS.arc.jumps, [2, 3, 4]);
  assert.deepEqual(D.STACK_STEPS, [3, 6]);
  assert.deepEqual(D.SIDEARM_TUNE, { coefMult: 1.0, perStack: 0.2, startStagger: 0.25 });
});

test('쌓임 표는 무기 외 부위 5개와 신호기를 가진다', () => {
  assert.deepEqual(Object.keys(D.STACKS), ['head', 'body', 'legs', 'core', 'module', 'scanner']);
  assert.deepEqual(Object.keys(D.STACKS).slice(0, 5), D.SLOTS.filter((s) => s !== 'weapon'));
  assert.deepEqual(D.STACK_IDS, [...Object.keys(D.SIDEARMS), ...Object.keys(D.STACKS)]);
  assert.equal(D.STACKS.head.per, 4);
  assert.equal(D.STACKS.body.k, 0.03);
  assert.equal(D.STACKS.legs.per, 1.5);
  assert.equal(D.STACKS.core.per, 0.025);
  assert.equal(D.STACKS.module.per, 0.025);
  assert.deepEqual(D.STACK_WEIGHT, [1, 1, 2, 3, 3, 3]);
  assert.equal(D.STACK_WEIGHT.length, D.RARITIES.length);
});

test('탐사 신호기, 활공, 끌기 사거리 값', () => {
  const r = D.RELICS.scanner;
  assert.equal(r.rarity, D.RARITY.EPIC);
  assert.deepEqual(r.chance, { large: 0.15, sealed: 0.20, boss: 0.15, elite: 0.02 });
  assert.equal(D.STACKS.scanner.fluxMax, 20);
  assert.deepEqual([D.SKILLS.glide.cd, D.SKILLS.glide.dur, D.SKILLS.glide.speedMult, D.SKILLS.glide.fallSpeed, D.SKILLS.glide.liftMin], [6, 2.5, 1.7, 2.5, 4]);
  assert.equal(D.SKILLS.shatter.aimRange, 24);
  assert.equal(D.SKILLS.orbital.aimRange, 24);
  assert.equal(D.SKILLS.dive.reach, 16);
});

test('강화 아이템 BOOSTS는 20종이고 등급별 수가 맞다', () => {
  const ids = Object.keys(D.BOOSTS);
  assert.equal(ids.length, 20);
  assert.deepEqual(D.BOOST_IDS, ids);
  const count = (t) => ids.filter((id) => D.BOOSTS[id].tier === t).length;
  assert.deepEqual(D.BOOST_TIER_IDS.map(count), [10, 6, 3, 1]);
  for (const id of Object.keys(D.SIDEARMS)) assert.ok(D.BOOSTS[id], id);
  for (const id of ids) {
    const b = D.BOOSTS[id];
    assert.equal(b.item.relic, id);
    assert.equal(b.item.rarity, D.BOOST_RARITY[b.tier]);
    assert.equal(b.item.name, b.name);
    assert.equal(b.item.slot, null);
    assert.equal(b.color, D.BOOST_COLORS[b.tier]);
    assert.ok(D.BOOST_CATS[b.cat], id);
    assert.ok(b.desc.length > 0, id);
  }
  assert.equal(D.BOOSTS.scanner.tier, 'special');
});

test('강화 아이템 값은 기존 쌓임 표와 같고 새 값이 설계대로다', () => {
  for (const id of ['head', 'body', 'legs', 'core', 'module']) {
    const o = D.STACKS[id], n = D.BOOSTS[id];
    assert.equal(n.stat, o.stat, id);
    assert.equal(n.per, o.per, id);
    assert.equal(n.k, o.k, id);
    assert.equal(n.formula, o.formula, id);
  }
  assert.equal(D.BOOSTS.scanner.flux, D.STACKS.scanner.flux);
  assert.equal(D.BOOSTS.scanner.fluxMax, D.STACKS.scanner.fluxMax);
  assert.equal(D.BOOSTS.spring.per, 2.5);
  assert.equal(D.BOOSTS.sap.per, 0.1);
  assert.equal(D.BOOSTS.magnet.per, 4);
  assert.deepEqual([D.BOOSTS.eye.p, D.BOOSTS.eye.cap], [0.05, 60]);
  assert.equal(D.BOOSTS.ring.per, 8);
  assert.equal(D.BOOSTS.coolant.k, 0.06);
  assert.deepEqual([D.BOOSTS.fuel.per, D.BOOSTS.fuel.max], [0.3, 1.5]);
  assert.equal(D.BOOSTS.loader.k, 0.18);
  assert.equal(D.BOOSTS.amp.per, 7);
  assert.deepEqual([D.BOOSTS.wick.radius, D.BOOSTS.wick.coef, D.BOOSTS.wick.invuln], [8, 5.0, 2]);
});

test('강화 아이템 등급 비율과 드롭 표, 환산 표', () => {
  for (const k of Object.keys(D.BOOST_TIERS)) {
    const sum = Object.values(D.BOOST_TIERS[k]).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1) < 1e-9, k);
  }
  assert.deepEqual(D.BOOST_TIERS.normal, { common: 0.72, rare: 0.24, legend: 0.04 });
  assert.deepEqual(D.BOOST_TIERS.high, { common: 0, rare: 0.85, legend: 0.15 });
  assert.deepEqual([D.BOOST_DROP.enemy.chance, D.BOOST_DROP.elite.chance], [0.02, 0.30]);
  assert.equal(D.BOOST_DROP.large.count, 2);
  assert.equal(D.BOOST_DROP.large.extraChance, 0.30);
  assert.deepEqual([D.GEAR_DROP.enemy.chance, D.GEAR_DROP.elite.chance, D.GEAR_DROP.large.chance], [0.002, 0.03, 0.10]);
  assert.deepEqual([D.GEAR_DROP.boss.count, D.GEAR_DROP.last.count], [1, 2]);
  assert.equal(D.GEAR_TOP_MULT, 2.5);
  assert.deepEqual(D.BOOST_CONVERT.common, { scrap: 2, dust: [0, 1], shard: [0, 1] });
  assert.deepEqual(D.BOOST_CONVERT.legend, { scrap: 10, dust: [2, 1], shard: [1, 2] });
  assert.equal(D.BOOST_CONVERT.special.scrap, 5);
  assert.throws(() => { D.BOOSTS.core.per = 1; }, TypeError);
});
