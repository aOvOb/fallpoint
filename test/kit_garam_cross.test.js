// 가람 교차 포격(SF_CYBER_DIRECTION 11.4)
import test from 'node:test';
import assert from 'node:assert/strict';
import { SETS } from '../src/data.js';
import { SKILL_CAST } from '../src/player.js';
import { KIT_SKILLS, CHARACTERS } from '../src/kits.js';
import { SKILL_ICONS } from '../src/skill_icons.js';
import { hashRun } from '../src/statehash.js';
import '../src/kit_garam.js';
import { newRun, put, frames, lost } from './variant_helpers.js';

const A = 10 * CHARACTERS.garam.tune.dmg;   // 공격력 10에 가람 피해 보정
const S2 = 1.4;

test('표: 교차 포격의 표 칸, 아이콘, 시전 함수, 세트', () => {
  const d = KIT_SKILLS.cross;
  assert.ok(d.name && d.desc && d.base === 'barrage' && d.cd > 0);
  assert.ok(SKILL_ICONS.cross && SKILL_ICONS.cross !== SKILL_ICONS.barrage);
  assert.equal(typeof SKILL_CAST.cross, 'function');
  assert.equal(SETS.crossfire.four.variant, 'cross');
  assert.deepEqual(newRun('garam', { set: 'crossfire' }).player.skills, ['turret', 'brace', 'cross']);
  assert.deepEqual(newRun('garam', { set: 'crossfire', pieces: 2 }).player.skills, ['turret', 'brace', 'barrage']);
});

test('교차 포격: 둘레 네 곳 180%(0.8초), 가운데 240%(1.1초)와 180%(1.4초, 기절 0.7초)', () => {
  const run = newRun('garam', { set: 'crossfire' });
  const p = run.player;
  p.x = 0; p.z = 0;
  const mid = put(run, 0, { x: 0, z: -10 });
  const rim = put(run, 1, { x: 0, z: -16.2 });   // 앞쪽 둘레 한 곳(가운데에서 4 m 앞)에만 닿는다
  run.input.skillC = true;
  frames(run, 1);
  assert.ok(p.cd.cross > 0 && p.cd.barrage === 0);
  frames(run, 55);   // 0.9초: 둘레만 터졌다
  assert.ok(Math.abs(lost(rim) / (S2 * A) - 1.8) < 1e-6 && lost(mid) === 0);
  frames(run, 36);   // 1.5초: 가운데 둘 다 터졌다
  assert.ok(mid.stunT > 0, '마지막 폭발이 기절을 준다');
  frames(run, 120);
  const k = lost(mid) / (S2 * A);
  assert.ok(Math.abs(k - 4.2) < 1e-6, `가운데 합계 ${k}`);
  assert.ok(Math.abs(lost(rim) / (S2 * A) - 1.8) < 1e-6, `둘레 ${lost(rim) / (S2 * A)}`);
});

test('교차 포격: 큰 적이 가운데에 서면 둘레는 두 번까지만 맞아 합계 7.8배다(둘레 3.6 + 가운데 4.2)', () => {
  const run = newRun('garam', { set: 'crossfire' });
  run.player.x = 0; run.player.z = 0;
  const big = put(run, 0, { x: 0, z: -10, radius: 3.5 });   // 둘레 네 곳(4 m, 반경 3 m)과 가운데 모두에 닿는다
  run.input.skillC = true;
  frames(run, 1);
  frames(run, 120);
  assert.ok(Math.abs(lost(big) / (S2 * A) - 7.8) < 1e-6, `${lost(big) / (S2 * A)}`);
});

test('교차 포격: 스테이지 시간이 정확히 표현되지 않는 값이어도 둘레는 두 번까지만 맞는다', () => {
  const run = newRun('garam', { set: 'crossfire' });
  run.player.x = 0; run.player.z = 0;
  run.stageTime = 12.3;   // 32비트 부동소수로 줄이면 달라지는 값
  const big = put(run, 0, { x: 0, z: -10, radius: 3.5 });
  run.input.skillC = true;
  frames(run, 1);
  frames(run, 120);
  assert.ok(Math.abs(lost(big) / (S2 * A) - 7.8) < 1e-6, `${lost(big) / (S2 * A)}`);
});

test('결정성: 같은 입력 두 번의 결과가 같다(교차 포격)', () => {
  const once = () => {
    const r = newRun('garam', { set: 'crossfire' }, 6);
    r.player.x = 0; r.player.z = 0;
    for (let i = 0; i < 8; i++) put(r, i, { x: Math.cos(i) * 5, z: -6 - i, hp: 400 });
    r.input.skillC = true; frames(r, 120);
    return hashRun(r);
  };
  assert.equal(once(), once());
});
