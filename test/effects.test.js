import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInputState } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { beginRun } from '../src/runlogic.js';
import { ENEMIES, SKILLS, WEAPONS } from '../src/data.js';
import { KIND, FX, OWNER, STRIKE, ZONE } from '../src/constants.js';
import { fireWeapon } from '../src/player.js';
import { playerHit, killEnemy, damagePlayer, NO_EVENTS } from '../src/combat.js';
import { buildEffects, UNIQUE_HANDLERS, SET_HANDLERS } from '../src/effects.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);

function fakeMode() {
  return {
    id: 'fakeA', name: '가짜', showDepth: false, hasClearReward: true, unlocksTier: true,
    canEnter: () => true, stageIndexFor: (d) => d - 1, isFinalDepth: () => false,
    depthQBonus: () => 0, eliteCap: () => 0.35, spawnWeights: () => null, bossEnhanced: () => false,
    bossDrops: () => 2, bossRelic: () => false, onDepthComplete: () => ({ recordUpdated: false, rewards: [] }), previewNext: () => null,
  };
}

// 장착: uniques는 ['L1', ...], sets는 { storm: 4 } 형태
function newRun(uniques = [], sets = {}) {
  const run = beginRun(createDefaultSave(), fakeMode(), 1, 11, createInputState());
  const st = run.player.stats;
  st.atk = 10; st.dr = 0; st.armor = 0; st.critChance = 0; st.critDamage = 1.5;
  st.skillDmgPct = 0; st.procDmgPct = 0; st.eliteDmgPct = 0; st.aoePct = 0;
  st.fluxPct = 0; st.findPct = 0; st.killHeal = 0; st.condDmgPct = 0;
  for (const k of Object.keys(st.uniques)) st.uniques[k] = false;
  for (const u of uniques) st.uniques[u] = true;
  st.setCounts.storm = sets.storm || 0;
  st.setCounts.ash = sets.ash || 0;
  run.player.x = 0; run.player.z = 0;
  buildEffects(st, run.effects);
  return run;
}

function put(run, i, o = {}) {
  const e = run.enemies[i];
  const d = ENEMIES.crack;
  e.alive = true; e.type = 'crack';
  e.isBoss = false; e.isElite = false; e.variant = null;
  e.radius = o.radius ?? d.radius; e.height = o.height ?? d.height;
  e.x = o.x ?? 0; e.y = 0; e.z = o.z ?? 0;
  e.hp = o.hp ?? 100; e.maxHp = e.hp;
  e.shield = 0; e.shieldMax = 0; e.shieldRegenT = 0;
  e.dmg = 10; e.stunT = 0; e.burnT = 0; e.burnDps = 0; e.despawnT = 0; e.sealRef = null;
  run.aliveCount++;
  return e;
}

function fxOf(run, type) {
  const out = [];
  for (let i = 0; i < run.fx.count; i++) if (run.fx.list[i].type === type) out.push(run.fx.list[i]);
  return out;
}

function activeStrikes(run) {
  return run.strikes.filter((s) => s.active);
}

function setEv(run, o) {
  Object.assign(run.ev, { target: null, x: 0, y: 0, z: 0, kind: KIND.SKILL, procCoef: 1, isCrit: false, damage: 0, chainDepth: 0, skill: '', extraShot: false }, o);
}

const count = (run) => Object.values(run.effects).reduce((a, l) => a + l.length, 0);

test('buildEffects: 장착이 없으면 비고, 다시 부르면 이전 처리기를 지운다', () => {
  const run = newRun(['L1', 'L5']);
  assert.equal(run.effects.onHit.length, 1);
  assert.equal(run.effects.onKill.length, 1);
  run.player.stats.uniques.L1 = false;
  buildEffects(run.player.stats, run.effects);
  assert.equal(run.effects.onHit.length, 0);
  run.player.stats.uniques.L5 = false;
  buildEffects(run.player.stats, run.effects);
  assert.equal(count(run), 0);
});

test('buildEffects: 세트는 4부위일 때만, 2부위는 처리기가 없다', () => {
  const r2 = newRun([], { storm: 2, ash: 3 });
  assert.equal(count(r2), 0);
  const r4 = newRun([], { storm: 4, ash: 4 });
  assert.equal(r4.effects.onHit.length, 1);
  assert.equal(r4.effects.onKill.length, 1);
  assert.equal(r4.effects.onSkillUse.length, 1);
  assert.ok(UNIQUE_HANDLERS.L7 && SET_HANDLERS.storm);
});

test('L1: 확률 20% x 발동 계수, 가장 가까운 안 맞은 적으로 최대 4번 튄다', () => {
  const run = newRun(['L1']);
  const a = put(run, 0, { x: 5 });
  const bs = [];
  for (let i = 1; i <= 6; i++) bs.push(put(run, i, { x: 5 + i * 1.5 }));
  put(run, 7, { x: 40 }); // 범위 밖
  run.rng.chance = () => true;
  setEv(run, { target: a, kind: KIND.BASIC, procCoef: 1 });
  run.effects.onHit[0](run, run.ev);
  // 번개 4번: b1~b4 (각 coef 0.8 x atk 10 = 8)
  for (let i = 0; i < 4; i++) near(bs[i].hp, 92);
  near(bs[4].hp, 100);
  near(bs[5].hp, 100);
  near(run.enemies[7].hp, 100);
  near(a.hp, 100);
  assert.equal(fxOf(run, FX.LIGHTNING).length, 4);
});

test('L1: 확률은 procCoef를 곱한다, 실패하면 아무 일도 없다', () => {
  const run = newRun(['L1']);
  const a = put(run, 0);
  const b = put(run, 1, { x: 3 });
  let seen = -1;
  run.rng.chance = (p) => { seen = p; return false; };
  setEv(run, { target: a, procCoef: 0.3 });
  run.effects.onHit[0](run, run.ev);
  near(seen, 0.06);
  near(b.hp, 100);
});

test('L1: 튄 피해는 발동 피해라 onHit을 다시 부르지 않고, 뒤 처리기가 ev를 잃지 않는다', () => {
  const run = newRun(['L1'], { storm: 4 });
  const a = put(run, 0, { x: 5 });
  put(run, 1, { x: 7, hp: 1 });
  run.rng.chance = () => true;
  const before = run.totalKills;
  setEv(run, { target: a, kind: KIND.BASIC, procCoef: 1, x: 5, y: 1, z: 0 });
  // L1과 폭풍 4가 같은 사건에 붙는다. 번개로 처치가 나도 두 번째 처리기는 원래 ev를 본다.
  run.effects.onHit[0](run, run.ev);
  assert.equal(run.totalKills, before + 1);
  assert.equal(run.ev.target, a);
  assert.equal(run.ev.kind, KIND.BASIC);
  assert.equal(run.player.stormHits, 0);
  run.effects.onHit[1](run, run.ev);
  assert.equal(run.player.stormHits, 1);
});

test('L2: 처치 위치 폭발, 맞은 적에 화상, 연쇄는 5단계에서 멈춘다', () => {
  const run = newRun(['L2']);
  const dead = put(run, 0, { x: 0, hp: 1 });
  const b = put(run, 1, { x: 3, hp: 100 });
  const far = put(run, 2, { x: 30 });
  playerHit(run, dead, 1, KIND.BASIC, 1, 0); // 처치 -> onKill -> 폭발
  assert.equal(dead.alive, false);
  near(b.hp, 100 - 10 * 2.0); // 폭발 피해 20
  near(b.burnDps, 4);
  near(b.burnT, 3);
  near(far.hp, 100);
});

test('L2: 연쇄 처치가 이어지되 chainDepth 5에서 멈춘다', () => {
  const run = newRun(['L2']);
  // 4 m 간격 직선. 각 폭발(반경 5 m)이 다음 적 하나만 처치한다.
  const es = [];
  for (let i = 0; i < 9; i++) es.push(put(run, i, { x: i * 4, hp: 1 }));
  es[0].hp = 1;
  playerHit(run, es[0], 1, KIND.BASIC, 1, 0);
  let dead = 0;
  for (const e of es) if (!e.alive) dead++;
  // 깊이 0부터 5까지 처치되어 6마리가 죽고, 깊이 5에서 처치된 적은 폭발하지 않는다.
  assert.equal(dead, 6);
  assert.equal(es[5].alive, false);
  assert.equal(es[6].alive, true);
});

test('L3: 처리기는 기본 공격 치명만 railShotCrit에 기록하고 쌓임은 건드리지 않는다', () => {
  const run = newRun(['L3']);
  const t = put(run, 0);
  const h = run.effects.onCrit[0];
  setEv(run, { target: t, kind: KIND.BASIC, isCrit: false });
  h(run, run.ev);
  assert.equal(run.player.railShotCrit, false);
  setEv(run, { target: t, kind: KIND.SKILL, isCrit: true });
  h(run, run.ev);
  assert.equal(run.player.railShotCrit, false);
  setEv(run, { target: t, kind: KIND.BASIC, isCrit: true });
  h(run, run.ev);
  assert.equal(run.player.railShotCrit, true);
  assert.equal(run.player.railStacks, 0);
});

function railRun() {
  const run = newRun(['L3']);
  run.player.stats.weaponType = 'rail'; run.player.stats.atkDef = WEAPONS.rail;
  return run;
}

test('L3: 4마리 관통 비치명 발사 뒤 railStacks는 1', () => {
  const run = railRun();
  run.rng.next = () => 0.999; // 치명 없음
  const es = [];
  for (let i = 0; i < 4; i++) es.push(put(run, i, { x: 0, z: -(5 + i * 5), height: 2.8, hp: 1e6 }));
  fireWeapon(run, es[0], false);
  assert.equal(run.player.railStacks, 1);
  fireWeapon(run, es[0], false);
  assert.equal(run.player.railStacks, 2);
});

test('L3: 치명이 한 번이라도 있으면 발사 끝에 0, 발동 피해 치명은 무시', () => {
  const run = railRun();
  const t = put(run, 0, { x: 0, z: -10, height: 2.8, hp: 1e6 });
  run.player.railStacks = 3;
  run.player.stats.critChance = 1;
  fireWeapon(run, t, false);
  assert.equal(run.player.railStacks, 0);
  run.player.stats.critChance = 0;
  fireWeapon(run, t, false);
  assert.equal(run.player.railStacks, 1);
  run.player.stats.critChance = 1;
  playerHit(run, t, 1, KIND.PROC, 0, 0);
  assert.equal(run.player.railStacks, 1);
});

test('L4: 첫 낙하를 60%로 줄이고 0.4초 간격으로 두 번 더, 다른 적 위치에 떨어진다', () => {
  const run = newRun(['L4']);
  const S = SKILLS.orbital;
  put(run, 0, { x: 10, z: 0 });
  const o1 = put(run, 1, { x: 14, z: 0 });
  const o2 = put(run, 2, { x: 10, z: 8 });
  const base = [spawnBase(run, 10, 0)][0];
  setEv(run, { skill: 'orbital', x: 10, z: 0 });
  run.effects.onSkillUse[0](run, run.ev);
  const ss = activeStrikes(run);
  assert.equal(ss.length, 3);
  near(base.coef, S.coef * 0.6);
  const extra = ss.filter((s) => s !== base).sort((p, q) => p.delay - q.delay);
  near(extra[0].delay, S.delay + 0.4);
  near(extra[1].delay, S.delay + 0.8);
  for (const s of extra) {
    near(s.coef, S.coef * 0.6);
    assert.equal(s.kind, STRIKE.ORBITAL);
    assert.ok((s.x === o1.x && s.z === o1.z) || (s.x === o2.x && s.z === o2.z));
  }
  assert.ok(extra[0].x !== extra[1].x || extra[0].z !== extra[1].z);
});

test('L4: 다른 적이 없으면 같은 위치, 파쇄탄 사용은 무시', () => {
  const run = newRun(['L4']);
  put(run, 0, { x: 10, z: 0 });
  const base = spawnBase(run, 10, 0);
  setEv(run, { skill: 'shatter', x: 10, z: 0 });
  run.effects.onSkillUse[0](run, run.ev);
  assert.equal(activeStrikes(run).length, 1);
  setEv(run, { skill: 'orbital', x: 10, z: 0 });
  run.effects.onSkillUse[0](run, run.ev);
  const ss = activeStrikes(run);
  assert.equal(ss.length, 3);
  for (const s of ss) { near(s.x, 10); near(s.z, 0); }
  near(base.coef, SKILLS.orbital.coef * 0.6);
});

function spawnBase(run, x, z) {
  const s = run.strikes.find((q) => !q.active);
  s.active = true; s.owner = OWNER.PLAYER; s.kind = STRIKE.ORBITAL;
  s.x = x; s.z = z; s.y = 0; s.radius = SKILLS.orbital.radius; s.delay = SKILLS.orbital.delay; s.total = s.delay;
  s.coef = SKILLS.orbital.coef; s.dmg = 0; s.procCoef = 1; s.stun = SKILLS.orbital.stun; s.variant = 0; s.chainIndex = 0;
  return s;
}

test('L5: 처치마다 쌓임 +1(최대 10), 시간 5초로 갱신', () => {
  const run = newRun(['L5']);
  for (let i = 0; i < 12; i++) {
    const e = put(run, i, { hp: 1, x: i * 0.1 });
    run.player.hungerT = 1;
    killEnemy(run, e, 0);
    near(run.player.hungerT, 5);
  }
  assert.equal(run.player.hungerStacks, 10);
});

test('L6: 방어도 x 4 피해, 0.5초 제한, 반경 6 m', () => {
  const run = newRun(['L6']);
  run.player.stats.armor = 5;
  const a = put(run, 0, { x: 4 });
  const far = put(run, 1, { x: 9 });
  run.player.hp = 100; run.player.stats.maxHp = 100;
  damagePlayer(run, 10, null);
  near(a.hp, 100 - 20);
  near(far.hp, 100);
  near(run.player.thornsT, 0.5);
  damagePlayer(run, 10, null);
  near(a.hp, 80); // 쿨다운 중
  run.player.thornsT = 0;
  damagePlayer(run, 10, null);
  near(a.hp, 60);
});

test('L6: 가시 피해는 발동 피해라 처치해도 onHit 연쇄가 없고 ev가 유지된다', () => {
  const run = newRun(['L6', 'L1']);
  run.player.stats.armor = 50;
  put(run, 0, { x: 3, hp: 1 });
  run.player.hp = 100; run.player.stats.maxHp = 100;
  const before = run.totalKills;
  damagePlayer(run, 5, null);
  assert.equal(run.totalKills, before + 1);
  assert.equal(fxOf(run, FX.LIGHTNING).length, 0);
});

test('L2+L6 동시 장착: 6 m 안 적 여러 마리 중 첫 적이 죽어도 멈추지 않고 나머지에 피해', () => {
  const run = newRun(['L2', 'L6']);
  run.player.stats.armor = 50;
  const a = put(run, 0, { x: 2, hp: 1 });
  const b = put(run, 1, { x: 3, hp: 500 });
  const c = put(run, 2, { x: 4, hp: 500 });
  run.player.hp = 100; run.player.stats.maxHp = 100;
  assert.doesNotThrow(() => damagePlayer(run, 5, null));
  assert.equal(a.alive, false);
  assert.ok(b.hp < 500);
  assert.ok(c.hp < 500);
});

test('L10: 타격 반경은 aoePct 적용 전 기본 반경', () => {
  const run = newRun(['L10']);
  run.player.stats.aoePct = 50;
  run.rng.chance = () => true;
  setEv(run, { skill: 'orbital', x: 1, z: 2 });
  run.effects.onSkillUse[0](run, run.ev);
  const s = activeStrikes(run)[0];
  near(s.radius, SKILLS.orbital.radius);
});

test('L8: 점멸 선분에 지대 3초, 반경 1.5, 초당 atk x 1.5', () => {
  const run = newRun(['L8']);
  setEv(run, { fromX: 1, fromZ: 2, toX: 7, toZ: 2 });
  run.effects.onDash[0](run, run.ev);
  const z = run.zones.find((q) => q.active);
  assert.ok(z);
  assert.equal(z.owner, OWNER.PLAYER);
  assert.equal(z.kind, ZONE.PLAYER_FIRE);
  near(z.ax, 1); near(z.bx, 7); near(z.az, 2);
  near(z.radius, 1.5); near(z.t, 3); near(z.dps, 15);
});

test('L9: 25%로 추가 발사, extraShot이면 무시', () => {
  const run = newRun(['L9']);
  const t = put(run, 0, { x: 0, z: -10, hp: 1e6 });
  const p = run.player;
  run.rng.chance = () => true;
  setEv(run, { target: t, extraShot: false });
  run.effects.onFire[0](run, run.ev);
  assert.equal(p.fireShotCount, 1);
  setEv(run, { target: t, extraShot: true });
  run.effects.onFire[0](run, run.ev);
  assert.equal(p.fireShotCount, 1);
  run.rng.chance = (q) => { near(q, 0.25); return false; };
  setEv(run, { target: t, extraShot: false });
  run.effects.onFire[0](run, run.ev);
  assert.equal(p.fireShotCount, 1);
});

test('L9: 추가 발사 뒤에도 바깥 ev가 복원된다', () => {
  const run = newRun(['L9']);
  const t = put(run, 0, { x: 0, z: -10, hp: 1e6 });
  run.rng.chance = () => true;
  setEv(run, { target: t, extraShot: false, skill: 'keep' });
  run.effects.onFire[0](run, run.ev);
  assert.equal(run.ev.target, t);
  assert.equal(run.ev.extraShot, false);
  assert.equal(run.ev.skill, 'keep');
});

test('L10: 30%로 파쇄탄은 0.5초 뒤 SHATTER_LAUNCH, 궤도는 delay 1.3 ORBITAL, 둘 다 50% 피해', () => {
  const run = newRun(['L10']);
  run.rng.chance = (p) => { near(p, 0.3); return true; };
  setEv(run, { skill: 'shatter', x: 3, z: 4 });
  run.effects.onSkillUse[0](run, run.ev);
  setEv(run, { skill: 'orbital', x: 8, z: 9 });
  run.effects.onSkillUse[0](run, run.ev);
  const [a, b] = activeStrikes(run);
  assert.equal(a.kind, STRIKE.SHATTER_LAUNCH);
  near(a.delay, 0.5); near(a.coef, SKILLS.shatter.coef * 0.5);
  near(a.x, 3); near(a.z, 4);
  assert.equal(b.kind, STRIKE.ORBITAL);
  near(b.delay, 1.3); near(b.coef, SKILLS.orbital.coef * 0.5);
  near(b.x, 8);
  run.rng.chance = () => false;
  setEv(run, { skill: 'orbital', x: 0, z: 0 });
  run.effects.onSkillUse[0](run, run.ev);
  assert.equal(activeStrikes(run).length, 2);
});

test('폭풍 4: 기본 공격 10번 적중마다 대상 위치 폭발 300%, 스킬 적중은 세지 않는다', () => {
  const run = newRun([], { storm: 4 });
  const t = put(run, 0, { hp: 1e6 });
  const b = put(run, 1, { x: 2, hp: 1e6 });
  for (let i = 0; i < 9; i++) playerHit(run, t, 1, KIND.BASIC, 1, 0);
  playerHit(run, t, 1, KIND.SKILL, 1, 0);
  assert.equal(run.player.stormHits, 9);
  near(b.hp, 1e6);
  playerHit(run, t, 1, KIND.BASIC, 1, 0);
  assert.equal(run.player.stormHits, 0);
  near(b.hp, 1e6 - 30); // 폭발 coef 3.0 x atk 10
  near(t.hp, 1e6 - 10 * 10 - 10 - 30);
});

test('잿더미 4: 처치하면 대기시간 0.4 감소(0 아래로 안 감), 스킬 사용 시 버프 4초', () => {
  const run = newRun([], { ash: 4 });
  const p = run.player;
  p.cd.shatter = 3; p.cd.orbital = 0.1;
  killEnemy(run, put(run, 0, { hp: 1 }), 0);
  near(p.cd.shatter, 2.6);
  near(p.cd.orbital, 0);
  assert.equal(p.ashBuffT, 0);
  setEv(run, { skill: 'shatter' });
  run.effects.onSkillUse[0](run, run.ev);
  near(p.ashBuffT, 4);
});

test('잿더미 4: 버프 중 조건 피해 +25가 combat 피해에 반영된다', () => {
  const run = newRun([], { ash: 4 });
  const t = put(run, 0, { hp: 1000 });
  playerHit(run, t, 1, KIND.SKILL, 1, NO_EVENTS);
  near(t.hp, 990);
  run.player.ashBuffT = 4;
  playerHit(run, t, 1, KIND.SKILL, 1, NO_EVENTS);
  near(t.hp, 990 - 12.5);
});

test('L10: 내리꽂기는 30%로 diveEcho만 예약하고 스트라이크는 만들지 않는다. 실패하면 예약하지 않는다', () => {
  const run = newRun(['L10']);
  run.rng.chance = (q) => { near(q, 0.3); return true; };
  setEv(run, { skill: 'dive', x: 3, z: 4 });
  run.effects.onSkillUse[0](run, run.ev);
  assert.equal(run.player.diveEcho, true);
  assert.equal(activeStrikes(run).length, 0);
  run.player.diveEcho = false;
  run.rng.chance = () => false;
  run.effects.onSkillUse[0](run, run.ev);
  assert.equal(run.player.diveEcho, false);
});

test('잿더미 4: 처치하면 내리꽂기 대기시간도 0.4 감소한다', () => {
  const run = newRun([], { ash: 4 });
  const p = run.player;
  p.cd.dive = 5;
  killEnemy(run, put(run, 0, { hp: 1 }), 0);
  near(p.cd.dive, 4.6);
  p.cd.dive = 0.1;
  killEnemy(run, put(run, 1, { hp: 1 }), 0);
  near(p.cd.dive, 0);
});
