// 하람 갈래 파쇄탄, 균열 낙하(SF_CYBER_DIRECTION 11.4)
import test from 'node:test';
import assert from 'node:assert/strict';
import { SETS } from '../src/data.js';
import { SKILL_CAST } from '../src/player.js';
import { KIT_SKILLS } from '../src/kits.js';
import { SKILL_ICONS } from '../src/skill_icons.js';
import { hashRun } from '../src/statehash.js';
import { newRun, put, frames, lost } from './variant_helpers.js';

const A = 10;     // 공격력
const S2 = 1.4;   // 4부위는 2부위(피해 +40%)도 켠다

test('표: 갈래 파쇄탄, 균열 낙하의 표 칸, 아이콘, 시전 함수, 세트', () => {
  for (const id of ['fork', 'rift']) {
    const d = KIT_SKILLS[id];
    assert.ok(d.name && d.desc && d.base && d.cd > 0, id);
    assert.ok(SKILL_ICONS[id] && SKILL_ICONS[id] !== SKILL_ICONS[d.base], id);
    assert.equal(typeof SKILL_CAST[id], 'function');
  }
  assert.equal(SETS.prism.four.variant, 'fork');
  assert.equal(SETS.rupture.four.variant, 'rift');
  assert.deepEqual(newRun('haram', { set: 'prism' }).player.skills, ['fork', 'orbital', 'dive']);
  assert.deepEqual(newRun('haram', { set: 'rupture' }).player.skills, ['shatter', 'orbital', 'rift']);
  assert.deepEqual(newRun('haram', { set: 'prism', pieces: 2 }).player.skills, ['shatter', 'orbital', 'dive']);
  assert.equal(newRun('haram', { set: 'prism' }).player.charges.fork, 1);
});

test('갈래 파쇄탄: 중앙 300%, 0.18초 뒤 앞뒤 좌우 4 m 자리에서 파편 180%', () => {
  const run = newRun('haram', { set: 'prism' });
  const p = run.player;
  p.x = 0; p.z = 0;
  const mid = put(run, 0, { x: 0, z: -10 });
  const side = put(run, 1, { x: 5, z: -10 });   // 중앙 폭발 밖(5 m), 오른쪽 파편(1 m)
  run.input.skillA = true;
  frames(run, 1);
  assert.equal(p.charges.fork, 0);
  frames(run, 60);
  assert.ok(Math.abs(lost(mid) - 3.0 * S2 * A) < 1e-6, `중앙 ${lost(mid)}`);
  assert.ok(Math.abs(lost(side) - 1.8 * S2 * A) < 1e-6, `파편 ${lost(side)}`);
});

test('갈래 파쇄탄: 2부위만이면 파쇄탄 그대로(반경 5 m, 450%)에 피해만 40% 오른다', () => {
  const run = newRun('haram', { set: 'prism', pieces: 2 });
  run.player.x = 0; run.player.z = 0;
  const e = put(run, 0, { x: 0, z: -10 });
  run.input.skillA = true;
  frames(run, 60);
  assert.ok(Math.abs(lost(e) - 4.5 * S2 * A) < 1e-6, `${lost(e)}`);
});

test('균열 낙하: 착지 220%, 균열 구간마다 150%를 구간 순서대로 한 번씩 준다', () => {
  const run = newRun('haram', { set: 'rupture' });
  const p = run.player;
  p.x = 0; p.z = 0;
  const tg = put(run, 0, { x: 0, z: -8 });
  const far = put(run, 1, { x: 0, z: -18.5 });   // 착지점에서 10.5 m, 네 번째 구간 한가운데
  const out = put(run, 2, { x: 0, z: -22 });     // 12 m 밖
  run.input.skillC = true;
  frames(run, 1);
  assert.ok(p.cd.rift > 0 && p.cd.dive === 0);
  frames(run, 90);
  assert.ok(Math.abs(lost(tg) - (2.2 + 1.5) * S2 * A) < 1e-6, `착지 자리 ${lost(tg)}`);
  assert.ok(Math.abs(lost(far) - 1.5 * S2 * A) < 1e-6, `먼 구간 ${lost(far)}`);
  assert.equal(lost(out), 0);
});

test('균열 낙하: 4부위가 아니면 내리꽂기가 그대로 쓰이고 대기시간 칸은 dive다', () => {
  const run = newRun('haram', { set: 'rupture', pieces: 2 });
  run.player.x = 0; run.player.z = 0;
  put(run, 0, { x: 0, z: -8 });
  run.input.skillC = true;
  frames(run, 1);
  assert.ok(run.player.cd.dive > 0 && run.player.cd.rift === 0);
});

test('결정성: 같은 입력 두 번의 결과가 같다(갈래 파쇄탄, 균열 낙하)', () => {
  const once = () => {
    const a = newRun('haram', { set: 'prism' }, 6);
    const b = newRun('haram', { set: 'rupture' }, 6);
    for (const r of [a, b]) {
      r.player.x = 0; r.player.z = 0;
      for (let i = 0; i < 8; i++) put(r, i, { x: Math.cos(i) * 5, z: -6 - i, hp: 400 });
    }
    a.input.skillA = true; frames(a, 90);
    b.input.skillC = true; frames(b, 90);
    return hashRun(a) + ':' + hashRun(b);
  };
  assert.equal(once(), once());
});
