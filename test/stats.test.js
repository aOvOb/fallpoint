import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/rng.js';
import { createEmptyStats } from '../src/state.js';
import { KIND, XP_BASE, XP_STEP } from '../src/constants.js';
import {
  levelMult, xpToNext, setCounts, computeStats, damageReduction,
  attackInterval, skillCooldown, rollHit, compareStats,
} from '../src/stats.js';

function item(slot, extra) {
  return {
    id: 'x-' + slot, slot, weaponType: slot === 'weapon' ? 'rifle' : null, rarity: 0, ilvl: 1,
    affixes: [], uniqueId: null, setId: null, enh: 0, rerollIndex: -1, rerollCount: 0, locked: false,
    ...extra,
  };
}

function starter() {
  return {
    weapon: item('weapon'), head: item('head'), body: item('body'),
    legs: null, core: null, module: null,
  };
}

const EMPTY = { weapon: null, head: null, body: null, legs: null, core: null, module: null };

test('시작 장비 레벨 1: 공격력 23, 최대 체력 226, 방어도 8', () => {
  const s = computeStats(starter(), 1);
  assert.ok(Math.abs(s.atk - 23) < 1e-9);
  assert.ok(Math.abs(s.maxHp - 226) < 1e-9);
  assert.ok(Math.abs(s.armor - 8) < 1e-9);
  assert.equal(s.weaponType, 'rifle');
  assert.equal(s.level, 1);
  assert.equal(s.levelMult, 1);
});

test('장비 없음: 기본 능력치와 연사총', () => {
  const s = computeStats(EMPTY, 1);
  assert.equal(s.atk, 10);
  assert.equal(s.maxHp, 200);
  assert.equal(s.armor, 0);
  assert.equal(s.dr, 0);
  assert.equal(s.critChance, 0.05);
  assert.equal(s.critDamage, 1.5);
  assert.equal(s.regenPct, 0.005);
  assert.equal(s.weaponType, 'rifle');
});

test('피해 경감과 레벨 배수와 경험치 식', () => {
  assert.equal(damageReduction(150), 0.5);
  assert.equal(damageReduction(0), 0);
  assert.equal(damageReduction(1e9), 0.75);
  assert.ok(Math.abs(levelMult(5) - 1.16) < 1e-12);   // 자동 성장 0.04(스킬 설계 1.2). 이전에는 0.08이라 1.32였다
  assert.equal(levelMult(1), 1);
  assert.equal(xpToNext(1), XP_BASE);
  assert.equal(xpToNext(2), XP_BASE + XP_STEP);
  const s = computeStats(starter(), 5);
  assert.ok(Math.abs(s.atk - 23 * 1.16) < 1e-9);
  assert.ok(Math.abs(s.maxHp - 226 * 1.16) < 1e-9);
  assert.equal(s.armor, 8);
});

test('옵션 합산: 공격력, 체력, 방어도 식', () => {
  const eq = {
    weapon: item('weapon', { ilvl: 10, rarity: 2, enh: 5, affixes: [{ id: 'A1', value: 10 }, { id: 'A2', value: 5 }] }),
    head: item('head', { affixes: [{ id: 'D1', value: 20 }, { id: 'D2', value: 10 }, { id: 'D3', value: 7 }] }),
    body: item('body', { affixes: [{ id: 'D3', value: 3 }] }),
    legs: item('legs'),
    core: item('core', { affixes: [{ id: 'A2', value: 5 }] }),
    module: item('module'),
  };
  const s = computeStats(eq, 1);
  const wBase = (10 + 3 * 10) * 1.2 * (1 + 0.06 * 5);
  const coreBase = 4 + 0.4;
  const modBase = 4 + 0.4;
  assert.ok(Math.abs(s.atk - (10 + wBase + 10) * (1 + (coreBase + 10) / 100)) < 1e-9);
  assert.ok(Math.abs(s.maxHp - (200 + 26 + 19 + 20) * (1 + (modBase + 10) / 100)) < 1e-9);
  assert.ok(Math.abs(s.armor - (8 + 7 + 3)) < 1e-9);
});

test('상한: 이동 속도 40, 재사용 50, 점멸 60, 장비 발견 100, 치명 확률 1', () => {
  const eq = {
    ...EMPTY,
    legs: item('legs', { affixes: [{ id: 'D5', value: 90 }, { id: 'D6', value: 50 }, { id: 'A7', value: 70 }, { id: 'U2', value: 150 }, { id: 'A4', value: 500 }] }),
  };
  const s = computeStats(eq, 1);
  assert.equal(s.moveSpdPct, 40);
  assert.equal(s.cdrPct, 50);
  assert.equal(s.dashCdrPct, 60);
  assert.equal(s.findPct, 100);
  assert.equal(s.critChance, 1);
});

test('공격 속도 상한 150과 공격 간격', () => {
  const s = computeStats(EMPTY, 1);
  s.atkSpdPct = 100;
  assert.ok(Math.abs(attackInterval(s, 0) - 0.125) < 1e-12);
  assert.ok(Math.abs(attackInterval(s, 80) - 0.1) < 1e-12);
  assert.ok(Math.abs(attackInterval(s, 1000) - 0.1) < 1e-12);
});

test('재사용 대기시간', () => {
  const s = computeStats(EMPTY, 1);
  s.cdrPct = 50; s.dashCdrPct = 60;
  assert.equal(skillCooldown(s, 'shatter'), 2.5);
  assert.equal(skillCooldown(s, 'orbital'), 7);
  assert.ok(Math.abs(skillCooldown(s, 'dash') - 1.6) < 1e-12);
});

test('전설 고유 효과와 L3, L8 반영', () => {
  const eq = {
    ...EMPTY,
    weapon: item('weapon', { rarity: 4, weaponType: 'rail', uniqueId: 'L3', affixes: [{ id: 'A5', value: 20 }] }),
    legs: item('legs', { rarity: 4, uniqueId: 'L8', affixes: [{ id: 'D5', value: 30 }] }),
  };
  const s = computeStats(eq, 1);
  assert.equal(s.uniques.L3, true);
  assert.equal(s.uniques.L8, true);
  assert.equal(s.uniques.L1, false);
  assert.equal(s.weaponType, 'rail');
  assert.ok(Math.abs(s.critDamage - (1.5 + 0.2 + 0.6)) < 1e-12);
  assert.equal(s.condDmgPct, 30);
  const again = computeStats(EMPTY, 1, s);
  assert.equal(again, s);
  assert.equal(s.uniques.L3, false);
  assert.equal(s.condDmgPct, 0);
  assert.equal(s.weaponType, 'rifle');
});

test('세트 부위 수와 2부위 효과', () => {
  const eq = {
    ...EMPTY,
    head: item('head', { rarity: 5, setId: 'storm' }),
    body: item('body', { rarity: 5, setId: 'storm' }),
    legs: item('legs', { rarity: 5, setId: 'ash' }),
    core: item('core', { rarity: 5, setId: 'ash' }),
  };
  const c = setCounts(eq, { storm: 9, ash: 9 });
  assert.deepEqual(c, { storm: 2, ash: 2 });
  const s = computeStats(eq, 1);
  assert.deepEqual(s.setCounts, { storm: 2, ash: 2 });
  assert.equal(s.atkSpdPct, 15);
  assert.equal(s.skillDmgPct, 20);
  const one = computeStats({ ...eq, body: null }, 1);
  assert.equal(one.atkSpdPct, 0);
});

test('rollHit: 종류 배수, 대상 배수, 조건 배수, 치명', () => {
  const s = createEmptyStats();
  s.atk = 100; s.critChance = 0; s.critDamage = 2;
  s.skillDmgPct = 50; s.procDmgPct = 20; s.eliteDmgPct = 10;
  const rng = createRng(1);
  const out = { damage: 0, crit: false };
  rollHit(s, rng, 2, KIND.BASIC, false, 0, 0, out);
  assert.equal(out.damage, 200);
  assert.equal(out.crit, false);
  rollHit(s, rng, 2, KIND.SKILL, false, 0, 0, out);
  assert.equal(out.damage, 300);
  rollHit(s, rng, 2, KIND.PROC, true, 0, 0, out);
  assert.ok(Math.abs(out.damage - 200 * 1.2 * 1.1) < 1e-9);
  rollHit(s, rng, 1, KIND.BASIC, false, 25, 1, out);
  assert.equal(out.crit, true);
  assert.equal(out.damage, 100 * 2 * 1.25);
});

test('rollHit: L8 조건 피해(stats.condDmgPct)는 안에서 더해지고 condPct와 합산된다', () => {
  const s = createEmptyStats();
  s.atk = 100; s.critChance = 0; s.critDamage = 2; s.condDmgPct = 30;
  const rng = createRng(1);
  const out = { damage: 0, crit: false };
  rollHit(s, rng, 1, KIND.BASIC, false, 0, 0, out);
  assert.ok(Math.abs(out.damage - 130) < 1e-9);
  rollHit(s, rng, 1, KIND.BASIC, false, 25, 0, out);
  assert.ok(Math.abs(out.damage - 155) < 1e-9);
});

test('rollHit: 치명 확률은 시드 수열과 확률에 맞고 레일건은 기본 공격에 +10%', () => {
  const s = createEmptyStats();
  s.atk = 1; s.critChance = 0.3;
  const rng = createRng(77);
  const out = { damage: 0, crit: false };
  let n = 0;
  const N = 50000;
  for (let i = 0; i < N; i++) { rollHit(s, rng, 1, KIND.BASIC, false, 0, 0, out); if (out.crit) n++; }
  assert.ok(Math.abs(n / N - 0.3) < 0.01);
  s.weaponType = 'rail';
  n = 0;
  for (let i = 0; i < N; i++) { rollHit(s, rng, 1, KIND.BASIC, false, 0, 0, out); if (out.crit) n++; }
  assert.ok(Math.abs(n / N - 0.4) < 0.01);
  n = 0;
  for (let i = 0; i < N; i++) { rollHit(s, rng, 1, KIND.SKILL, false, 0, 0, out); if (out.crit) n++; }
  assert.ok(Math.abs(n / N - 0.3) < 0.01);
});

test('compareStats: 6줄과 세트 변화 줄', () => {
  const a = computeStats(starter(), 1);
  const bEq = { ...starter(), weapon: item('weapon', { ilvl: 10 }) };
  const b = computeStats(bEq, 1);
  const out = [];
  compareStats(a, b, out);
  assert.equal(out.length, 6);
  assert.deepEqual(out.map((l) => l.key), ['atk', 'maxHp', 'armor', 'critChance', 'critDamage', 'atkSpdPct']);
  assert.equal(out[0].dir, 1);
  assert.equal(out[1].dir, 0);
  assert.equal(out[0].before, a.atk);
  assert.equal(out[0].after, b.atk);
  compareStats(b, a, out);
  assert.equal(out[0].dir, -1);

  const setEq = {
    ...starter(),
    head: item('head', { rarity: 5, setId: 'storm' }),
    body: item('body', { rarity: 5, setId: 'storm' }),
  };
  const c = computeStats(setEq, 1);
  const first = out[0];
  compareStats(a, c, out);
  assert.equal(out[0], first);
  assert.equal(out.length, 7);
  assert.equal(out[6].key, 'set:storm');
  assert.equal(out[6].before, 0);
  assert.equal(out[6].after, 2);
  assert.equal(out[6].dir, 1);
  compareStats(c, a, out);
  assert.equal(out[6].dir, -1);
  compareStats(a, a, out);
  assert.equal(out.length, 6);
});

// ---- 레벨 업 카드(스킬 설계 1.3, 1.4) ----
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);

test('카드: cards 없이 불러도 카드 0장과 같고 새 능력치는 기본값이다', () => {
  const a = computeStats(starter(), 7);
  const b = computeStats(starter(), 7, undefined, {});
  near(a.atk, b.atk); near(a.maxHp, b.maxHp);
  assert.equal(a.dmgTakenPct, 0);
  assert.equal(a.dashInvulnBonus, 0);
  near(a.atkLevelMult, levelMult(7));
  near(a.hpLevelMult, levelMult(7));
  near(a.regenPct, 0.005);
});

test('카드: 날 세우기 6장과 겹판 6장, 레벨 13이면 두 레벨 배수가 모두 1.96이다', () => {
  const s = computeStats(starter(), 13, undefined, { edge: 6, plating: 6 });
  near(s.atkLevelMult, 1.96);
  near(s.hpLevelMult, 1.96);
  near(s.atk, 23 * 1.96);
  near(s.maxHp, 226 * 1.96);
  near(s.levelMult, 1.48);
});

test('카드: 장수마다 합산 위치가 맞다', () => {
  const s = computeStats(starter(), 1, undefined, {
    overload: 5, rapid: 5, buffer: 5, mend: 4, stride: 4, thruster: 4, afterimage: 3,
  });
  near(s.skillDmgPct, 60);
  near(s.atkSpdPct, 40);
  near(s.dmgTakenPct, 30);
  near(s.regenPct, 0.005 + 0.008);
  near(s.moveSpdPct, 24);
  near(s.dashCdrPct, 40);
  near(s.dashInvulnBonus, 0.3);
  near(skillCooldown(s, 'dash'), 4 * 0.6);
});

test('카드: 이동 속도 40, 점멸 대기시간 60, 공격 속도 150 상한이 카드에도 걸린다', () => {
  const s = computeStats(starter(), 1, undefined, { stride: 20, thruster: 20, rapid: 40 });
  assert.equal(s.moveSpdPct, 40);
  assert.equal(s.dashCdrPct, 60);
  near(attackInterval(s, 0), 0.25 / 2.5);
});

test('카드: 계산 결과가 out을 재사용해도 이전 카드 값이 남지 않는다', () => {
  const out = createEmptyStats();
  computeStats(starter(), 1, out, { buffer: 5, afterimage: 3, edge: 2 });
  computeStats(starter(), 1, out, null);
  assert.equal(out.dmgTakenPct, 0);
  assert.equal(out.dashInvulnBonus, 0);
  near(out.atkLevelMult, 1);
});

// ---- 원정 중 쌓임(무기 스킬 설계 1.2, 1.3) ----
function stacks(over) {
  return {
    stackN: { rifle: 0, shotgun: 0, rail: 0, arc: 0, head: 0, body: 0, legs: 0, core: 0, module: 0, scanner: 0, ...(over && over.stackN) },
    uniqOn: { L1: false, L2: false, L3: false, L4: false, L5: false, L6: false, L7: false, L8: false, L9: false, L10: false, ...(over && over.uniqOn) },
    setMask: { storm: 0, ash: 0, ...(over && over.setMask) },
  };
}

test('쌓임: stacks 없이, 또는 전부 0이면 지금과 같은 값', () => {
  const a = computeStats(starter(), 3, undefined, { edge: 1, buffer: 2 });
  const b = computeStats(starter(), 3, undefined, { edge: 1, buffer: 2 }, stacks());
  assert.deepEqual(b, a);
});

test('쌓임: core 4면 공격력 레벨 배수 +0.10, module 4면 체력 +0.10', () => {
  const base = computeStats(EMPTY, 1);
  const s = computeStats(EMPTY, 1, undefined, undefined, stacks({ stackN: { core: 4, module: 4 } }));
  near(s.atkLevelMult, 1.10);
  near(s.hpLevelMult, 1.10);
  near(s.atk, base.atk * 1.10);
  near(s.maxHp, base.maxHp * 1.10);
});

test('쌓임: body 8이면 받는 피해 0.806배, 카드 buffer와 곱으로 합친다', () => {
  const s = computeStats(EMPTY, 1, undefined, undefined, stacks({ stackN: { body: 8 } }));
  near(1 - s.dmgTakenPct / 100, 1 / 1.24);
  const c = computeStats(EMPTY, 1, undefined, { buffer: 5 }, stacks({ stackN: { body: 8 } }));
  near(1 - c.dmgTakenPct / 100, 0.7 / 1.24);
  assert.ok(c.dmgTakenPct < 100);
});

test('쌓임: legs는 1.5%씩이고 이동 속도 상한 40을 넘지 않는다. head는 치명타 피해 +4%p씩', () => {
  const a = computeStats(EMPTY, 1, undefined, undefined, stacks({ stackN: { legs: 10, head: 5 } }));
  near(a.moveSpdPct, 15);
  near(a.critDamage, 1.5 + 0.2);
  const b = computeStats(EMPTY, 1, undefined, { stride: 4 }, stacks({ stackN: { legs: 60 } }));
  assert.equal(b.moveSpdPct, 40);
});

test('쌓임: 신호기는 3부터 하나마다 섬광 +5%, 최대 +20%', () => {
  const f = (n) => computeStats(EMPTY, 1, undefined, undefined, stacks({ stackN: { scanner: n } })).fluxPct;
  assert.equal(f(1), 0);
  assert.equal(f(2), 0);
  assert.equal(f(3), 5);
  assert.equal(f(5), 15);
  assert.equal(f(9), 20);
});

test('쌓임: 주운 전설이 uniques에 켜지고, 같은 값을 다시 계산해도 남는다', () => {
  const st = stacks({ uniqOn: { L5: true, L9: true } });
  const eq = { ...EMPTY, weapon: item('weapon', { rarity: 4, weaponType: 'rail', uniqueId: 'L3' }) };
  const s = computeStats(eq, 1, undefined, undefined, st);
  assert.equal(s.uniques.L3, true);
  assert.equal(s.uniques.L5, true);
  assert.equal(s.uniques.L9, true);
  assert.equal(s.uniques.L1, false);
  const again = computeStats(EMPTY, 1, s, undefined, st);
  assert.equal(again.uniques.L3, false);
  assert.equal(again.uniques.L5, true);
});

test('쌓임: 장착 2부위와 주운 다른 2부위면 세트 4, 같은 부위를 또 주워도 1', () => {
  const eq = {
    ...EMPTY,
    head: item('head', { rarity: 5, setId: 'storm' }),
    body: item('body', { rarity: 5, setId: 'storm' }),
  };
  // 비트: head 1, body 2, legs 4, core 8
  const a = computeStats(eq, 1, undefined, undefined, stacks({ setMask: { storm: 4 | 8 } }));
  assert.equal(a.setCounts.storm, 4);
  assert.equal(a.setCounts.ash, 0);
  const b = computeStats(eq, 1, undefined, undefined, stacks({ setMask: { storm: 1 } }));
  assert.equal(b.setCounts.storm, 2);
  assert.equal(setCounts(eq, undefined, { storm: 4, ash: 0 }).storm, 3);
});
