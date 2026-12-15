// 칼 계열(노을)의 근접 보조 무장 판(WEAPON_CLASS_DESIGN 2장). 총포 판은 sidearm.test.js가 잰다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInputState } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { beginRun } from '../src/runlogic.js';
import { getMode } from '../src/modes.js';
import { ENEMIES, SIDEARMS, SIDEARM_VARIANTS, SIDEARM_MELEE, BOOSTS } from '../src/data.js';
import { FX } from '../src/constants.js';
import { stepSidearms, sidearmCoef, bladeSide } from '../src/sidearm.js';
import { boostEffectText } from '../src/stats.js';
import { boostText } from '../src/ui_item.js';

const IDS = ['rifle', 'shotgun', 'rail', 'arc'];

function newRun(charId = 'noeul') {
  const run = beginRun(createDefaultSave(), getMode('normal'), 1, 11, createInputState(), charId);
  const st = run.player.stats;
  st.atk = 10; st.critChance = 0; st.critDamage = 1.5;
  st.skillDmgPct = 0; st.procDmgPct = 0; st.eliteDmgPct = 0; st.aoePct = 0; st.condDmgPct = 0; st.killHeal = 0;
  for (const k of Object.keys(st.uniques)) st.uniques[k] = false;
  const p = run.player;
  for (const k of Object.keys(p.stackN)) p.stackN[k] = 0;
  p.sideT.fill(0);
  p.hp = 200; p.x = 0; p.y = 0; p.z = 0; p.yaw = 0;
  return run;
}

function put(run, i, x, z) {
  const e = run.enemies[i];
  const d = ENEMIES.crack;
  e.alive = true; e.type = 'crack'; e.isBoss = false; e.isElite = false; e.variant = null;
  e.radius = d.radius; e.height = d.height;
  e.x = x; e.y = 0; e.z = z;
  e.hp = 1e6; e.maxHp = e.hp;
  e.shield = 0; e.shieldMax = 0; e.shieldRegenT = 0; e.stunT = 0; e.burnT = 0; e.despawnT = 0; e.markT = 0;
  e.dmg = 10; e.sealRef = null;
  run.aliveCount++;
  return e;
}
const hit = (e) => e.hp < e.maxHp;
const only = (run, id, n = 1) => { for (const k of IDS) run.player.stackN[k] = k === id ? n : 0; };

test('표: 칼 판 이름 4종과 손목, 발동 거리 7 m, 계수 배수 1.5', () => {
  const V = SIDEARM_VARIANTS.blade;
  assert.deepEqual(IDS.map((id) => V[id].name), ['잔베기', '돌려베기', '뻗는 찌르기', '옮겨 베기']);
  assert.equal(V.loader.name, '빠른 손목');
  assert.equal(SIDEARM_MELEE.range, 7);
  assert.equal(SIDEARM_MELEE.coefMult, 1.5);
  assert.equal(bladeSide(newRun('noeul')), true);
  assert.equal(bladeSide(newRun('haram')), false);
  assert.ok(Math.abs(sidearmCoef('rifle', 3, true) - sidearmCoef('rifle', 3) * 1.5) < 1e-9);
});

test('잔베기: 노을 둘레 6 m 안의 가까운 적 2명을 벤다(주 대상 둘레가 아니다)', () => {
  const run = newRun();
  only(run, 'rifle');
  const a = put(run, 0, 0, -3);
  const b = put(run, 1, 3, 0);
  const far = put(run, 2, 0, -9);   // 주 대상 a에서 6 m지만 노을에게서 9 m
  stepSidearms(run, 1 / 60, a);
  assert.ok(hit(a) && hit(b));
  assert.ok(!hit(far));
});

test('돌려베기: 중심이 노을이고 반경 4 m 안만 벤다', () => {
  const run = newRun();
  only(run, 'shotgun');
  const target = put(run, 0, 0, -3.5);
  const side = put(run, 1, -3.5, 0);
  const out = put(run, 2, 0, -6.5);   // 주 대상에서 3 m지만 노을에게서 6.5 m
  stepSidearms(run, 1 / 60, target);
  assert.ok(hit(target) && hit(side));
  assert.ok(!hit(out));
  let slash = 0, burst = 0;
  for (let i = 0; i < run.fx.count; i++) {
    if (run.fx.list[i].type === FX.SLASH) { slash++; assert.equal(run.fx.list[i].x, 0); }
    if (run.fx.list[i].type === FX.SIDE_BURST) burst++;
  }
  assert.equal(slash, 1);
  assert.equal(burst, 0, '파편 폭발 그림은 없다');
});

test('뻗는 찌르기: 길이 12 m. 11 m의 적은 찔리고 14 m의 적은 안 찔린다. 하람의 관통 섬광은 40 m 그대로', () => {
  const run = newRun();
  only(run, 'rail');
  const t = put(run, 0, 0, -4);
  const in11 = put(run, 1, 0, -11);
  const out14 = put(run, 2, 0, -14);
  stepSidearms(run, 1 / 60, t);
  assert.ok(hit(t) && hit(in11));
  assert.ok(!hit(out14));
  const h = newRun('haram');
  only(h, 'rail');
  const ht = put(h, 0, 0, -20);
  const h30 = put(h, 1, 0, -30);
  stepSidearms(h, 1 / 60, ht);
  assert.ok(hit(ht) && hit(h30));
  assert.equal(SIDEARMS.rail.length, 40);
});

test('옮겨 베기: 튐 규칙은 같고 번개 줄기 대신 칼 기운으로 보인다', () => {
  const run = newRun();
  only(run, 'arc');
  const a = put(run, 0, 0, -3);
  const b = put(run, 1, 4, -3);
  const c = put(run, 2, 8, -3);
  stepSidearms(run, 1 / 60, a);
  assert.ok(hit(a) && hit(b) && hit(c));
  for (let i = 0; i < run.fx.count; i++) {
    const r = run.fx.list[i];
    if (r.type === FX.SIDE_BEAM) assert.notEqual(r.ref, 'arc');
  }
});

test('이름과 설명: 노을은 칼 판, 다른 인양사는 그대로 읽는다', () => {
  assert.equal(boostText('rifle', 'noeul').name, '잔베기');
  assert.equal(boostText('loader', 'noeul').name, '빠른 손목');
  assert.equal(boostText('rifle', 'haram').name, '갈래탄');
  assert.equal(boostText('rifle', 'narae').name, '갈래탄');
  assert.equal(boostText('core', 'noeul'), BOOSTS.core);
  const t = boostEffectText('shotgun', 3, true);
  assert.match(t, /돌려 벤다/);
  assert.match(t, /반경 4\.5 m/);
  assert.ok(!/파편|탄|번개/.test(boostEffectText('arc', 1, true) + boostEffectText('rifle', 1, true) + boostEffectText('loader', 2, true)));
  assert.equal(boostEffectText('rifle', 1), boostEffectText('rifle', 1, false));
});
