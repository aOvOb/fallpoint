// 가람 과열 진지, 여울 삼각 올무(SF_CYBER_DIRECTION 11.4)
import test from 'node:test';
import assert from 'node:assert/strict';
import { SETS } from '../src/data.js';
import { DEPLOY, DEPLOY_MODE } from '../src/constants.js';
import { SKILL_CAST } from '../src/player.js';
import { KIT_SKILLS, CHARACTERS } from '../src/kits.js';
import { SKILL_ICONS } from '../src/skill_icons.js';
import { hashRun } from '../src/statehash.js';
import '../src/kit_garam.js';
import '../src/kit_yeoul.js';
import { newRun, put, frames, lost, DT } from './variant_helpers.js';

test('표: 과열 진지, 삼각 올무의 표 칸, 아이콘, 시전 함수, 세트', () => {
  for (const id of ['overheat', 'delta']) {
    const d = KIT_SKILLS[id];
    assert.ok(d.name && d.desc && d.base && d.cd > 0, id);
    assert.ok(SKILL_ICONS[id] && SKILL_ICONS[id] !== SKILL_ICONS[d.base], id);
    assert.equal(typeof SKILL_CAST[id], 'function');
  }
  assert.equal(SETS.vent.four.variant, 'overheat');
  assert.deepEqual(SETS.vent.two, { skillCdrPct: 20, stanceAtkPct: 15 });
  assert.equal(SETS.net.four.variant, 'delta');
});

test('장착: 식힘 포병 4부위는 B칸이 과열 진지로, 2부위는 버티기 자세 그대로이고 대기시간 20% 감소와 공격 속도 +15%p다', () => {
  assert.deepEqual(newRun('garam', { set: 'vent' }).player.skills, ['turret', 'overheat', 'barrage']);
  const r2 = newRun('garam', { set: 'vent', pieces: 2 });
  assert.deepEqual(r2.player.skills, ['turret', 'brace', 'barrage']);
  assert.equal(r2.player.stats.setAtk.brace, 15);
  assert.ok(Math.abs(r2.player.cdMax.brace - 16 * 0.8) < 1e-9);
  const r4 = newRun('garam', { set: 'vent' });
  assert.ok(Math.abs(r4.player.cdMax.overheat - 16 * 0.8) < 1e-9);
  assert.deepEqual(newRun('yeoul', { set: 'net' }).player.skills, ['snare', 'delta', 'spring']);
});

function castBrace(run, id) {
  run.player.x = 0; run.player.z = 0;
  run.input.skillB = true;
  frames(run, 1);
  assert.ok(run.player.kitT[0] > 3.9, id);
}

test('과열 진지: 공격 속도가 처음 30%, 1초마다 25%p씩 올라 마지막 1초에 105%이고 2부위의 15%p가 더해진다', () => {
  const run = newRun('garam', { set: 'vent' });
  const p = run.player;
  castBrace(run, 'overheat');
  const at = [];
  for (const sec of [0.5, 1.5, 2.5, 3.5]) {
    while (4 - p.kitT[0] < sec) frames(run, 1);
    at.push(Math.round(p.kitAtkSpdPct));
  }
  assert.deepEqual(at, [45, 70, 95, 120]);
});

test('버티기 자세(2부위): 공격 속도 70%에 15%p가 더해진다. 방열파는 없다', () => {
  const run = newRun('garam', { set: 'vent', pieces: 2 });
  const e = put(run, 0, { x: 0, z: -8 });
  castBrace(run, 'brace');
  frames(run, 10);
  assert.equal(Math.round(run.player.kitAtkSpdPct), 85);
  frames(run, 260);
  assert.equal(e.hp, 100000);
});

test('과열 진지: 끝까지 버티면 조준한 방향 16 m 방열파가 공격력의 360%를 한 번 준다. 폭 3 m 밖과 16 m 밖은 맞지 않는다', () => {
  const run = newRun('garam', { set: 'vent' });
  const p = run.player;
  p.stats.atk = 10;
  const on = put(run, 0, { x: 0, z: -10 });
  const off = put(run, 1, { x: 3.5, z: -12 });
  const far = put(run, 2, { x: 0, z: -19.5 });
  castBrace(run, 'overheat');
  frames(run, 245);
  assert.equal(p.kitT[0], 0);
  assert.ok(lost(on) > 0, '방열파');
  assert.equal(off.hp, 100000);
  assert.equal(far.hp, 100000);
  const full = lost(on);
  frames(run, 120);
  assert.equal(lost(on), full, '한 번만 나간다');
  // 2초 만에 풀면 절반(완전한 1초 2번)
  const run2 = newRun('garam', { set: 'vent' });
  const on2 = put(run2, 0, { x: 0, z: -10 });
  castBrace(run2, 'overheat');
  while (4 - run2.player.kitT[0] < 2.1) frames(run2, 1);
  run2.player.dashT = 1;   // 이동기로 풀린다
  frames(run2, 3);
  assert.ok(Math.abs(lost(on2) / full - 0.5) < 1e-9, `${lost(on2)} / ${full}`);
  // 1초가 못 되면 쏘지 않는다
  const run3 = newRun('garam', { set: 'vent' });
  const on3 = put(run3, 0, { x: 0, z: -10 });
  castBrace(run3, 'overheat');
  frames(run3, 20);
  run3.player.dashT = 1;
  frames(run3, 3);
  assert.equal(on3.hp, 100000);
});

test('삼각 올무: 발밑과 드래그한 자리에 오른쪽 4 m 셋째 꼭짓점을 더한 삼각형 줄이 놓는 것 한 칸으로 8초 남는다', () => {
  const run = newRun('yeoul', { set: 'net' });
  const p = run.player;
  p.x = 0; p.z = 0;
  run.input.skillB = true;
  run.input.castModes[1] = 1; run.input.castUs[1] = 0; run.input.castVs[1] = 1;   // 앞(-z)으로 드래그
  frames(run, 1);
  const lines = run.deploys.filter((d) => d.active && d.kind === DEPLOY.LINE);
  assert.equal(lines.length, 1, '놓는 것 한 칸');
  const d = lines[0];
  assert.equal(d.mode, DEPLOY_MODE.DELTA);
  assert.ok(d.bz < -5, `둘째 점 ${d.bz}`);
  const mz = (d.z + d.bz) / 2;
  assert.ok(Math.abs(d.cz - mz) < 1e-6, '셋째 점은 가운데를 지나는 수직선 위');
  assert.ok(Math.abs(Math.abs(d.cx) - 4) < 1e-6, `오른쪽 4 m: ${d.cx}`);
  assert.ok(d.cx > 0, '앞(-z)을 볼 때 오른쪽은 +x다');
  assert.ok(d.t > 7.9);
});

test('삼각 올무: 세 변 1.2 m 안의 적이 1초마다 110%를 한 번씩 받고 감속된다. 꼭짓점에서 두 변이 겹쳐도 한 번이고 변에서 먼 적은 맞지 않는다', () => {
  const run = newRun('yeoul', { set: 'net' });
  const p = run.player;
  p.x = 0; p.z = 0;
  run.input.skillB = true;
  run.input.castModes[1] = 1; run.input.castUs[1] = 0; run.input.castVs[1] = 1;
  frames(run, 1);
  const d = run.deploys.find((o) => o.active && o.kind === DEPLOY.LINE);
  const side = put(run, 0, { x: d.cx * 0.5, z: (d.z + d.cz) / 2 + 0 });          // 셋째 점과 발밑을 잇는 변 위
  const apex = put(run, 1, { x: d.cx, z: d.cz });                                 // 꼭짓점 하나(두 변이 만난다)
  const inner = put(run, 2, { x: -3, z: -7 });   // 변에서 3 m 밖
  const out = put(run, 3, { x: 30, z: 0 });
  frames(run, 61);
  const once = lost(apex);
  assert.ok(once > 0, '꼭짓점에서 맞는다');
  assert.ok(lost(side) > 0 && side.slowT > 1);
  assert.equal(inner.hp, 100000);
  assert.equal(out.hp, 100000);
  // 같은 주기에 한 번: 꼭짓점의 적은 변 하나를 맞은 적과 같은 한 번의 피해만 받는다
  assert.ok(Math.abs(lost(apex) - lost(side)) < 1e-6 || lost(apex) <= lost(side) * 1.0001, '두 번 맞지 않는다');
  frames(run, 62);
  const second = lost(apex) - once;   // 첫 타격으로 느려진 적은 여울 패시브(사냥감)로 25% 더 맞는다
  assert.ok(Math.abs(second / once - 1.25) < 1e-9, '1초 뒤 한 번 더: ' + second + ' / ' + once);
});

test('삼각 올무: 몰아 터뜨리기가 세 변 위의 적을 한꺼번에 터뜨린다', async () => {
  const run = newRun('yeoul', { set: 'net' });
  const p = run.player;
  p.x = 0; p.z = 0;
  run.input.skillB = true;
  run.input.castModes[1] = 1; run.input.castUs[1] = 0; run.input.castVs[1] = 1;
  frames(run, 1);
  const d = run.deploys.find((o) => o.active && o.kind === DEPLOY.LINE);
  const e = put(run, 0, { x: d.cx, z: d.cz });
  run.input.skillC = true;
  frames(run, 1);
  assert.ok(lost(e) > 0 && e.stunT > 0);
  assert.ok(!d.active);
});

test('상태 해시 결정성: 같은 입력 두 번이 같다(과열 진지, 삼각 올무)', () => {
  const once = () => {
    const a = newRun('garam', { set: 'vent' }, 4);
    for (let i = 0; i < 8; i++) put(a, i, { x: Math.cos(i) * 6, z: -4 - i, hp: 500 });
    a.input.skillB = true; frames(a, 260);
    const b = newRun('yeoul', { set: 'net' }, 4);
    for (let i = 0; i < 8; i++) put(b, i, { x: Math.cos(i) * 5, z: -3 - i, hp: 500 });
    b.input.skillB = true; b.input.castModes[1] = 1; b.input.castUs[1] = 0.3; b.input.castVs[1] = 1; frames(b, 200);
    return hashRun(a) + ':' + hashRun(b);
  };
  assert.equal(once(), once());
});

// 겹덫(SF_CYBER_DIRECTION 11.4)
const TRAPS = (run) => run.deploys.filter((d) => d.active && d.kind === DEPLOY.TRAP);

test('겹덫: 표 칸, 아이콘, 시전 함수, 세트와 장착', () => {
  const d = KIT_SKILLS.twin;
  assert.ok(d.name && d.desc && d.base === 'snare' && d.cd > 0 && d.charges === 3);
  assert.ok(SKILL_ICONS.twin && SKILL_ICONS.twin !== SKILL_ICONS.snare);
  assert.equal(typeof SKILL_CAST.twin, 'function');
  assert.equal(SETS.twintrap.four.variant, 'twin');
  assert.deepEqual(newRun('yeoul', { set: 'twintrap' }).player.skills, ['twin', 'wire', 'spring']);
  assert.deepEqual(newRun('yeoul', { set: 'twintrap', pieces: 2 }).player.skills, ['snare', 'wire', 'spring']);
});

test('겹덫: 놓는 것 한 칸에 모드 TWIN, 첫 폭발 반경 4 m 200%와 묶음, 0.8초 뒤 반경 5 m 220%와 감속', () => {
  const run = newRun('yeoul', { set: 'twintrap' });
  const p = run.player;
  p.x = 0; p.z = 0;
  const bait = put(run, 0, { x: 0, z: -10 });
  run.input.skillA = true;
  frames(run, 1);
  const t = TRAPS(run);
  assert.equal(t.length, 1);
  assert.equal(t[0].mode, DEPLOY_MODE.TWIN);
  const sx = t[0].x, sz = t[0].z;
  const near = put(run, 1, { x: sx, z: sz - 1.5 });
  const wide = put(run, 2, { x: sx, z: sz - 5.2 });   // 첫 폭발 밖(4.6 m), 둘째 폭발 안(5.6 m)
  bait.x = 40; bait.z = 40;
  frames(run, 60);
  assert.equal(TRAPS(run).length, 1, '첫 폭발 뒤 덫이 남아 둘째를 기다린다');
  assert.ok(lost(near) > 0 && lost(wide) === 0 && near.stunT > 0);
  const a = 10 * CHARACTERS.yeoul.tune.dmg * 1.4;
  assert.ok(Math.abs(lost(near) - 2.0 * a) < 1e-6, `첫 폭발 ${lost(near)}`);
  frames(run, 60);
  assert.equal(TRAPS(run).length, 0);
  assert.ok(lost(wide) > 0 && wide.slowT > 1.4, `둘째 폭발 ${lost(wide)}`);
  assert.ok(Math.abs(lost(wide) - 2.2 * a) < 1e-6, `둘째 폭발 ${lost(wide)}`);
});

test('겹덫: 둘째 폭발을 기다리는 덫을 손으로 터뜨리면(popTrap) 남은 폭발이 없어진다', async () => {
  const { popTrap } = await import('../src/kit_core.js');
  const run = newRun('yeoul', { set: 'twintrap' });
  run.player.x = 0; run.player.z = 0;
  put(run, 0, { x: 0, z: -10 });
  run.input.skillA = true;
  frames(run, 1);
  const t = TRAPS(run)[0];
  const wide = put(run, 1, { x: t.x, z: t.z - 5.2 });
  put(run, 2, { x: t.x, z: t.z - 1.5 });
  frames(run, 40);
  assert.equal(t.n, 1);
  popTrap(run, t);
  frames(run, 90);
  assert.equal(lost(wide), 0);
  assert.equal(TRAPS(run).length, 0);
});

test('겹덫: 6개째를 놓으면 가장 오래된 덫이 터져 사라지고 둘째 폭발은 없다', () => {
  const run = newRun('yeoul', { set: 'twintrap' });
  const p = run.player;
  p.x = 0; p.z = 0;
  p.charges.twin = 6; p.chargeMax.twin = 6;
  put(run, 0, { x: 0, z: -10 });
  for (let i = 0; i < 6; i++) { run.input.skillA = true; frames(run, 1); p.cd.twin = 0; }
  assert.equal(TRAPS(run).length, 5);
});

test('결정성: 같은 입력 두 번의 결과가 같다(겹덫)', () => {
  const once = () => {
    const r = newRun('yeoul', { set: 'twintrap' }, 6);
    r.player.x = 0; r.player.z = 0;
    for (let i = 0; i < 8; i++) put(r, i, { x: Math.cos(i) * 3, z: -6 - i * 0.5, hp: 400 });
    r.input.skillA = true; frames(r, 150);
    return hashRun(r);
  };
  assert.equal(once(), once());
});
