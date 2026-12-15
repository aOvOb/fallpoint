import test from 'node:test';
import assert from 'node:assert/strict';
import { createInputState, createEmptyStats } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { getMode } from '../src/modes.js';
import { beginRun, refreshPlayerStats, rollChoice } from '../src/runlogic.js';
import { computeStats, attackInterval } from '../src/stats.js';
import { stepPlayer, skillReady, spendSkill, DASH_CAST, selectTarget } from '../src/player.js';
import { CHARACTERS } from '../src/kits.js';
import { WEAPONS } from '../src/data.js';
import { SIM_DT } from '../src/constants.js';

function mkRun(charId) {
  return beginRun(createDefaultSave(), getMode('normal'), 1, 11, createInputState(), charId);
}

test('beginRun: 인양사 id를 받고 모르는 id는 하람이다', () => {
  assert.equal(mkRun('noeul').charId, 'noeul');
  assert.equal(mkRun('ghost').charId, 'haram');
  assert.equal(mkRun().charId, 'haram');
  const s = createDefaultSave();
  s.chars.selected = 'haram';
  assert.equal(beginRun(s, getMode('normal'), 1, 3, createInputState()).charId, 'haram');
});

test('computeStats: 인양사 기본 능력치, 기본 공격 표, 이동 속도 배수', () => {
  const eq = { weapon: null, head: null, body: null, legs: null, core: null, module: null };
  const h = computeStats(eq, 1, createEmptyStats(), null, null, CHARACTERS.haram);
  const base = computeStats(eq, 1, createEmptyStats(), null, null, undefined);
  assert.equal(h.maxHp, base.maxHp);
  assert.equal(h.moveSpdPct, base.moveSpdPct);
  assert.equal(h.atkDef, WEAPONS.rifle);
  const n = computeStats(eq, 1, createEmptyStats(), null, null, CHARACTERS.noeul);
  assert.ok(Math.abs(n.maxHp - 240 * CHARACTERS.noeul.tune.hp) < 1e-9);   // 기본 체력 240에 밸런스 배수
  assert.equal(n.armor, 10);
  assert.ok(Math.abs(7 * (1 + n.moveSpdPct / 100) - 7.6) < 1e-9);
  assert.equal(n.atkDef.name, '빠른 베기');
  assert.equal(attackInterval(n, 0), 0.4);
});

test('beginRun: 충전식 스킬의 충전 상한과 시작 충전이 인양사 표를 따른다', () => {
  const r = mkRun('noeul');
  const p = r.player;
  assert.equal(p.chargeMax.cleave, 1);
  assert.equal(p.chargeMax.flit, 2);
  assert.equal(p.charges.flit, 2);
  assert.equal(p.chargeMax.turret, 0);   // 노을의 스킬이 아니다
  const h = mkRun('haram').player;
  assert.equal(h.chargeMax.shatter, 1);
  assert.equal(h.charges.shatter, 1);
});

test('spendSkill과 대기시간: 충전식은 충전이 가득이었을 때부터 타이머가 돈다', () => {
  const r = mkRun('noeul');
  const p = r.player;
  r.player.hp = p.stats.maxHp;
  assert.ok(skillReady(p, 'flit'));
  spendSkill(p, 'flit');
  assert.equal(p.charges.flit, 1);
  assert.equal(p.cd.flit, p.cdMax.flit);
  spendSkill(p, 'flit');
  assert.equal(p.charges.flit, 0);
  assert.ok(!skillReady(p, 'flit'));
  // 대기시간이 지나면 충전이 돌아온다
  for (let t = 0; t < Math.ceil((p.cdMax.flit + 0.1) / SIM_DT); t++) stepPlayer(r, SIM_DT);
  assert.equal(p.charges.flit, 1);
  // 일반 스킬은 대기시간 0이 되면 쓸 수 있다
  assert.ok(skillReady(p, 'burst'));
  spendSkill(p, 'burst');
  assert.ok(!skillReady(p, 'burst'));
  assert.equal(p.cd.burst, p.cdMax.burst);
});

test('이동기가 점멸 추진이 아닌 인양사는 대시 입력을 DASH_CAST로 보낸다', () => {
  const r = mkRun('noeul');
  let called = 0;
  const saved = DASH_CAST.flit;
  DASH_CAST.flit = () => { called++; };
  r.input.dash = true;
  stepPlayer(r, SIM_DT);
  DASH_CAST.flit = saved;
  assert.equal(called, 1);
  assert.equal(r.input.dash, false);
});

test('카드 풀: 인양사의 카드 9장만 뽑힌다', () => {
  const r = mkRun('noeul');
  const seen = new Set();
  for (let i = 0; i < 60; i++) {
    r.player.pendingPicks = 1;
    rollChoice(r);
    for (let k = 0; k < r.choice.n; k++) seen.add(r.choice.ids[k]);
  }
  for (const id of seen) assert.ok(CHARACTERS.noeul.cards.includes(id), id);
  assert.ok(seen.has('keen') || seen.has('drain'));
  assert.ok(!seen.has('rapid') && !seen.has('mend'));
});

test('L7(이중 약실)은 새 인양사의 A칸 충전을 1 늘린다', () => {
  const r = mkRun('noeul');
  r.player.stats.uniques.L7 = true;
  r.equipped.weapon = null;
  // refresh가 computeStats로 uniques를 다시 쓰므로 장비로 L7을 넣는다
  r.equipped.body = { id: 'x', slot: 'body', weaponType: null, rarity: 4, ilvl: 1, affixes: [], uniqueId: 'L7', setId: null, enh: 0, rerollIndex: null, rerollCount: 0, locked: false };
  refreshPlayerStats(r);
  assert.equal(r.player.chargeMax.cleave, 2);
  assert.equal(r.player.chargeMax.flit, 2);
});

test('selectTarget: 근접 인양사는 높이 차를 보지 않고 수평 거리로 잰다', () => {
  const r = mkRun('noeul');
  const p = r.player;
  p.x = 0; p.z = 0; p.y = 0;
  const e = r.enemies[0];
  e.alive = true; e.despawnT = 0; e.x = 0; e.z = -3; e.y = 6; e.height = 1.8; e.radius = 0.5;
  assert.ok(p.stats.atkDef.range === 3.8);
  r.layout = null;
  assert.equal(selectTarget(r), e);
  const h = mkRun('haram');
  const he = h.enemies[0];
  he.alive = true; he.despawnT = 0; he.x = 0; he.z = -30; he.y = 0; he.height = 1.8; he.radius = 0.5;
  assert.equal(selectTarget(h), null);
});
