// 노을 확장 변형 4개(SF_CYBER_DIRECTION 11.4, 11.5): 되베기, 연쇄 낙인, 실금, 허공 베기
import test from 'node:test';
import assert from 'node:assert/strict';
import { createInputState } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { getMode } from '../src/modes.js';
import { beginRun } from '../src/runlogic.js';
import { ENEMIES, SETS } from '../src/data.js';
import { SIM_DT, ENEMY_CAP, SLOPE_WALK_MAX } from '../src/constants.js';
import { stepPlayer, SKILL_CAST, DASH_CAST, AIR_JUMP_HOOK } from '../src/player.js';
import { stepKit } from '../src/kit_core.js';
import { hashRun } from '../src/statehash.js';
import { CHARACTERS, KIT_SKILLS } from '../src/kits.js';
import { SKILL_ICONS } from '../src/skill_icons.js';
import '../src/kit_noeul.js';

const DT = SIM_DT;
const TD = CHARACTERS.noeul.tune.dmg;

function item(slot, o) {
  return { id: 'v-' + slot + '-' + (o.setId || o.uniqueId), slot, weaponType: null, weaponClass: null, rarity: o.setId ? 5 : 4, ilvl: 5, affixes: [], uniqueId: o.uniqueId || null, setId: o.setId || null, enh: 0, rerollIndex: null, rerollCount: 0, locked: false, copy: false };
}

// 장비를 끼운 노을 원정. set이면 그 세트 4부위, unique면 모듈 전설
function newRun(o = {}, seed = 11) {
  const save = createDefaultSave();
  const put1 = (it) => { save.stash.push(it); save.equipped[it.slot] = it.id; };
  if (o.set) for (const s of ['head', 'body', 'legs', 'core']) put1(item(s, { setId: o.set }));
  if (o.unique) put1(item('module', { uniqueId: o.unique }));
  const run = beginRun(save, getMode('normal'), 1, seed, createInputState(), 'noeul');
  const st = run.player.stats;
  st.atk = 10; st.dr = 0; st.critChance = 0; st.critDamage = 1.5; st.skillDmgPct = 0; st.procDmgPct = 0;
  st.eliteDmgPct = 0; st.aoePct = 0; st.condDmgPct = 0; st.killHeal = 0; st.maxHp = 240; st.regenPct = 0; st.regenFlat = 0;
  for (const k of Object.keys(run.player.stackN)) run.player.stackN[k] = 0;
  run.player.hp = 240;
  run.player.fireT = 1e9;
  run.camera.yaw = 0;
  return run;
}

function put(run, i, o = {}) {
  const e = i === 'boss' ? run.boss : run.enemies[i];
  const d = ENEMIES.crack;
  e.alive = true; e.type = 'crack'; e.isBoss = i === 'boss'; e.isElite = false; e.variant = null;
  e.radius = o.radius ?? d.radius; e.height = o.height ?? d.height;
  e.x = o.x ?? 0; e.y = 0; e.z = o.z ?? 0;
  e.hp = o.hp ?? 100000; e.maxHp = e.hp;
  e.shield = 0; e.shieldMax = 0; e.shieldRegenT = 0; e.stunT = 0; e.slowT = 0; e.burnT = 0; e.markT = 0; e.despawnT = 0;
  e.dmg = 10; e.sealRef = null;
  if (i !== 'boss') run.aliveCount++;
  return e;
}

function frames(run, n) {
  for (let i = 0; i < n; i++) { run.player.fireT = 1e9; stepPlayer(run, DT); stepKit(run, DT); run.fx.count = 0; }   // 스침과 가르기가 줄이는 공격 대기를 되돌려 기본 공격은 끈다
}
const lost = (e) => 100000 - e.hp;
const S2 = 1.4;   // 전용 세트 4부위는 2부위 효과(피해 +40%)도 함께 켠다

test('표: 변형 4개의 표 칸, 아이콘, 시전 함수, 세트와 전설', () => {
  for (const id of ['recut', 'brand', 'seam', 'skycut']) {
    const d = KIT_SKILLS[id];
    assert.ok(d.name && d.desc && d.base, id);
    assert.ok(SKILL_ICONS[id], id);
    assert.notEqual(SKILL_ICONS[id], SKILL_ICONS[d.base], id + ': 원래 아이콘과 다르다');
  }
  assert.equal(typeof SKILL_CAST.recut, 'function');
  assert.equal(typeof SKILL_CAST.brand, 'function');
  assert.equal(typeof AIR_JUMP_HOOK.skycut, 'function');
  assert.equal(KIT_SKILLS.seam.base, CHARACTERS.noeul.dash);
  assert.equal(KIT_SKILLS.skycut.base, CHARACTERS.noeul.air);
  assert.equal(SETS.turn.four.variant, 'recut');
  assert.equal(SETS.chain.four.variant, 'brand');
  assert.equal(SETS.turn.ex, true);
});

test('장착: 되돌이 칼날 4부위는 A칸이, 낙인 사슬 4부위는 B칸이 바뀌고, L12, L13은 이동기와 공중 기술을 바꾼다', () => {
  assert.deepEqual(newRun({ set: 'turn' }).player.skills, ['recut', 'burst', 'whirl']);
  assert.deepEqual(newRun({ set: 'chain' }).player.skills, ['cleave', 'brand', 'whirl']);
  assert.deepEqual(newRun({ set: 'flash' }).player.skills, ['cleave', 'burst', 'flurry']);
  const a = newRun({}).player;
  assert.deepEqual([a.dashSkill, a.airSkill], ['flit', 'double']);
  assert.equal(newRun({ unique: 'L12' }).player.dashSkill, 'seam');
  assert.equal(newRun({ unique: 'L12' }).player.airSkill, 'double');
  assert.equal(newRun({ unique: 'L13' }).player.airSkill, 'skycut');
  assert.equal(newRun({ unique: 'L13' }).player.dashSkill, 'flit');
  // 다른 인양사의 변형은 kit_move_variants.test.js가 본다. 모듈이 없으면 원래 이동기다
  const save = createDefaultSave();
  const m = item('module', { uniqueId: 'L12' });
  save.stash.push(m); save.equipped.module = m.id;
  const h = beginRun(save, getMode('normal'), 1, 11, createInputState(), 'haram').player;
  assert.equal(h.dashSkill, 'trail');
  assert.equal(beginRun(createDefaultSave(), getMode('normal'), 1, 11, createInputState(), 'haram').player.dashSkill, 'dash');
});

test('되베기: 돌진 260%, 0.5초 뒤(달리기가 끝나고 0.25초 뒤) 같은 길을 되짚는 칼빛 200%. 길 밖은 맞지 않고, 노을은 도착한 자리에 남는다', () => {
  const run = newRun({ set: 'turn' });
  const p = run.player;
  const on = put(run, 0, { x: 0.5, z: -4 });
  const off = put(run, 1, { x: 3, z: -4 });
  run.input.skillA = true;
  frames(run, 1);
  assert.ok(Math.abs(lost(on) - 10 * 2.6 * S2) < 1e-6, `돌진 ${lost(on)}`);
  assert.ok(on.markT > 4.9);
  assert.ok(p.noeulT[0] > 0, '칼빛 예약');
  frames(run, 8);
  frames(run, 8);
  assert.ok(Math.abs(lost(on) - 26 * S2) < 1e-6, '0.5초 전에는 칼빛이 없다');
  frames(run, 24);
  assert.ok(Math.abs(lost(on) - (26 + 20 * TD) * S2) < 1e-6, `칼빛 ${lost(on)}`);
  assert.equal(off.hp, 100000);
  frames(run, 60);
  assert.ok(Math.abs(lost(on) - (26 + 20 * TD) * S2) < 1e-6, '칼빛은 한 번이다');
  assert.ok(Math.abs(Math.hypot(p.x, p.z) - 13) < 0.2, '도착한 자리에 남는다');
  assert.equal(p.noeulT[0], 0);
});

test('되베기: 2부위(되돌이 칼날)에서 가르기 피해 +40%, 변형 없이 4부위가 아니면 가르기 그대로다', () => {
  const run = newRun({ set: 'turn' });
  run.player.stats.setDmg.cleave = 40;
  const on = put(run, 0, { x: 0.5, z: -4 });
  run.input.skillA = true;
  frames(run, 1);
  assert.ok(Math.abs(lost(on) - 10 * 2.6 * 1.4) < 1e-6, `${lost(on)}`);
});

test('연쇄 낙인: 표식 적을 터뜨리고 터진 적마다 5 m 안의 표식 없는 가까운 적에게 표식과 180%를 옮긴다. 최대 5마리, 회복은 터진 수만큼', () => {
  const run = newRun({ set: 'chain' });
  const p = run.player;
  p.hp = 100;
  const a = put(run, 0, { x: 0, z: -3 }); a.markT = 5;
  const b = put(run, 1, { x: 0, z: -7 }); b.markT = 5;
  const near = put(run, 2, { x: 3.5, z: -3 });    // a에서 3.5 m, b에서 5.3 m: a의 대상
  const far = put(run, 3, { x: 3, z: -9 });       // b에서 3.6 m
  const out = put(run, 4, { x: 30, z: 0 });       // 어디서도 5 m 밖
  run.input.skillB = true;
  frames(run, 1);
  assert.ok(Math.abs(lost(a) - 40 * S2) < 1e-6 && Math.abs(lost(b) - 40 * S2) < 1e-6, '터진 적 400%');
  assert.ok(Math.abs(lost(near) - 18 * S2) < 1e-6 && near.markT > 4.9, '옮겨 붙음 180%');
  assert.ok(Math.abs(lost(far) - 18 * S2) < 1e-6 && far.markT > 4.9);
  assert.equal(out.hp, 100000);
  assert.equal(out.markT, 0);
  assert.ok(Math.abs((p.hp - 100) - 2 * 3 / 100 * 240) < 1e-6, `회복 ${p.hp - 100}: 터진 2마리만큼`);
});

test('연쇄 낙인: 옮겨 붙는 적은 한 번에 5마리까지이고 같은 적에게 두 번 붙지 않는다', () => {
  const run = newRun({ set: 'chain' });
  for (let i = 0; i < 8; i++) put(run, i, { x: i * 1.2, z: -3 }).markT = 5;
  const tgt = [];
  for (let i = 8; i < 20; i++) tgt.push(put(run, i, { x: (i - 8) * 0.8, z: -6 }));
  run.input.skillB = true;
  frames(run, 1);
  const hit = tgt.filter((e) => lost(e) > 0);
  assert.equal(hit.length, 5);
  for (const e of hit) assert.ok(Math.abs(lost(e) - 18 * S2) < 1e-6, '한 번만 맞았다');
  assert.ok(hit.every((e) => e.markT > 4.9));
});

test('연쇄 낙인: 표식이 없으면 표식 터뜨리기처럼 주변을 벤다(옮겨 붙지 않는다)', () => {
  const run = newRun({ set: 'chain' });
  const e = put(run, 0, { x: 0, z: -2 });
  const f = put(run, 1, { x: 0, z: -5.5 });
  run.input.skillB = true;
  frames(run, 1);
  assert.ok(Math.abs(lost(e) - 26 * S2) < 1e-6);
  assert.equal(f.hp, 100000);
});

// 실금: 스침(-z 방향 9 m)
function castFlit(run) {
  run.input.dash = true;
  frames(run, 1);
}

test('실금: 스침으로 지나온 9 m가 절단선으로 2초 남고, 선에 닿은 적은 한 번 110% 피해와 3초 표식을 받는다', () => {
  const run = newRun({ unique: 'L12' });
  const p = run.player;
  castFlit(run);
  assert.ok(p.noeulT[10] > 1.9, '선 1개');
  assert.equal(p.noeulT[15], 0);
  frames(run, 20);
  assert.ok(p.z < -8, '이동은 스침 그대로');
  const e = put(run, 0, { x: 0.3, z: -4 });
  const off = put(run, 1, { x: 3, z: -4 });
  frames(run, 4);
  assert.ok(Math.abs(lost(e) - 11 * TD) < 1e-6 || Math.abs(lost(e) - 11) < 1e-6, `선 피해 ${lost(e)}`);
  const first = lost(e);
  assert.ok(e.markT > 2.5 && e.markT <= 3.01);
  assert.equal(off.hp, 100000);
  frames(run, 60);
  assert.equal(lost(e), first, '한 선에서 한 번만 맞는다');
  frames(run, 90);
  assert.equal(p.noeulT[10], 0, '2초 뒤 선이 사라진다');
});

test('실금: 선은 2개까지이고 셋째는 가장 오래된 선을 대신한다. 선마다 적이 따로 한 번 맞는다', () => {
  const run = newRun({ unique: 'L12' });
  const p = run.player;
  castFlit(run);
  frames(run, 12);
  const e = put(run, 0, { x: 0.3, z: -4 });
  frames(run, 2);
  const once = lost(e);
  assert.ok(once > 0);
  p.cd.flit = 0; p.charges.flit = 2;
  p.x = 0; p.z = 0; p.dashT = 0;
  castFlit(run);   // 둘째 선(같은 길)
  assert.ok(p.noeulT[10] > 0 && p.noeulT[15] > 0);
  frames(run, 4);
  assert.ok(lost(e) > once * 1.9, `둘째 선에서 또 한 번: ${lost(e)} / ${once}`);
  const total = lost(e);
  const old = p.noeulT[10];
  assert.ok(old < p.noeulT[15], '첫째 선이 더 오래됐다');
  p.cd.flit = 0; p.charges.flit = 2; p.x = 20; p.z = 0; p.dashT = 0;
  castFlit(run);   // 셋째: 오래된 첫째 칸을 쓴다
  assert.ok(p.noeulT[10] > 1.9 && p.noeulT[15] > 0);
  assert.equal(lost(e), total);
});

test('실금: 변형이 아니면 선이 없다', () => {
  const run = newRun({});
  castFlit(run);
  frames(run, 5);
  assert.equal(run.player.noeulT[10], 0);
});

// 허공 베기: 공중 점프를 쓰는 평지
const N = 128, CELL = 1.25, STRIDE = N + 1;
function flat() {
  const heights = new Float32Array(STRIDE * STRIDE);
  const steep = new Uint8Array(N * N);
  return { res: N, cell: CELL, heights, steep, colliders: new Float32Array(3), colliderCount: 0 };
}

function jumpAndCut(run, times) {
  const p = run.player;
  run.layout = flat();
  p.x = 0; p.z = 0; p.y = 0; p.onGround = true;
  stepPlayer(run, DT);
  run.input.jump = true; stepPlayer(run, DT);
  for (let i = 0; i < 200 && p.vy > 0; i++) stepPlayer(run, DT);
  for (let k = 0; k < times; k++) {
    run.input.jump = true; stepPlayer(run, DT);
    for (let i = 0; i < 200 && p.vy > 0; i++) stepPlayer(run, DT);
  }
}

test('허공 베기: 공중 점프를 하면 발밑 3.5 m 안의 적이 공격력의 90%를 받는다. 3.5 m 밖은 맞지 않는다', () => {
  const run = newRun({ unique: 'L13' });
  const e = put(run, 0, { x: 2, z: 0 });
  const out = put(run, 1, { x: 5, z: 0 });
  jumpAndCut(run, 1);
  assert.ok(Math.abs(lost(e) - 9) < 1e-6, `피해 ${lost(e)}`);
  assert.equal(out.hp, 100000);
});

test('허공 베기: 한 번 뜬 동안 2번까지이고 땅에 닿으면 다시 2번이다. 변형이 아니면 베지 않는다', () => {
  const run = newRun({ unique: 'L13' });
  const e = put(run, 0, { x: 2, z: 0 });
  jumpAndCut(run, 1);
  const p = run.player;
  p.airJumps = 1;   // 가르기나 스침으로 이단 점프를 되찾은 것과 같다
  run.input.jump = true; stepPlayer(run, DT);
  assert.ok(Math.abs(lost(e) - 18) < 1e-6, `둘째 ${lost(e)}`);
  p.airJumps = 1;
  run.input.jump = true; stepPlayer(run, DT);
  assert.ok(Math.abs(lost(e) - 18) < 1e-6, '셋째는 베지 않는다');
  for (let i = 0; i < 600 && !p.onGround; i++) stepPlayer(run, DT);
  stepPlayer(run, DT);
  assert.equal(p.noeulT[5], 0, '착지하면 되돌린다');
  const plain = newRun({});
  const e2 = put(plain, 0, { x: 2, z: 0 });
  jumpAndCut(plain, 1);
  assert.equal(e2.hp, 100000);
});

test('상태 해시: 선이 없으면 변형 칸을 섞지 않아 해시가 변형 없는 원정과 같고, 선이 있으면 달라진다', () => {
  const a = newRun({}, 5), b = newRun({ unique: 'L12' }, 5);
  assert.equal(hashRun(a), hashRun(b), '실금을 껴도 선이 없으면 같다');
  b.player.noeulT[10] = 1; b.player.noeulT[6] = 3;
  assert.notEqual(hashRun(a), hashRun(b));
});

test('결정성: 같은 입력 두 번의 결과가 같다(되베기, 연쇄 낙인, 실금)', () => {
  const once = () => {
    const run = newRun({ set: 'turn', unique: 'L12' }, 3);
    for (let i = 0; i < 12; i++) put(run, i, { x: Math.cos(i * 1.1) * (2 + i % 5), z: -2 - i * 0.9, hp: 400 });
    run.input.skillA = true; frames(run, 1);
    frames(run, 20);
    run.input.dash = true; frames(run, 1);
    frames(run, 90);
    return hashRun(run) + ':' + JSON.stringify(run.enemies.slice(0, 12).map((e) => [e.alive, e.hp, e.markT]));
  };
  assert.equal(once(), once());
});
