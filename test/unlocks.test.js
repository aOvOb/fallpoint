import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultSave, validateSave, loadSave, writeSave } from '../src/save.js';
import { applyUnlocks, unlockProgress, statValue, unseenChars } from '../src/unlocks.js';
import { CHARACTERS } from '../src/kits.js';

// ready가 거짓인 인양사는 열리지 않으므로, 시험에서는 잠깐 ready를 켠 복사본을 쓰지 못한다(표가 동결이다).
// 그래서 지금 ready인 인양사만으로 규칙을 확인하고, 조건 진행은 모든 인양사로 확인한다.
const READY = Object.keys(CHARACTERS).filter((id) => CHARACTERS[id].ready && id !== 'haram');

test('기본 저장은 하람만 열려 있고 막 만든 저장에서 새로 열리는 인양사가 없다', () => {
  const s = createDefaultSave();
  assert.deepEqual(s.chars, { selected: 'haram', unlocked: ['haram'], seen: ['haram'], tally: { bossKills: 0, lookouts: 0, seals: 0 } });
  assert.deepEqual(applyUnlocks(s), []);
});

test('옛 저장(chars 없음)을 읽으면 기본값이 찬다', () => {
  const s = validateSave({ version: 1, gold: 5 });
  assert.deepEqual(s.chars, createDefaultSave().chars);
});

test('깨진 chars는 고쳐진다', () => {
  const s = validateSave({
    chars: { selected: 'noeul', unlocked: ['noeul', 'noeul', 'ghost', 7], seen: 'x', tally: { bossKills: -3, lookouts: 2.9, seals: 'a' } },
  });
  assert.equal(s.chars.unlocked[0], 'haram');
  assert.ok(!s.chars.unlocked.includes('ghost'));
  assert.equal(s.chars.unlocked.filter((i) => i === 'noeul').length, 1);
  assert.deepEqual(s.chars.seen, ['haram']);
  assert.deepEqual(s.chars.tally, { bossKills: 0, lookouts: 2, seals: 0 });
  const t = validateSave({ chars: { selected: 'daon', unlocked: ['haram'] } });
  assert.equal(t.chars.selected, 'haram');
});

test('조건 진행: 보스 처치, 완주, 심층 깊이를 저장에서 읽는다', () => {
  const s = createDefaultSave();
  s.chars.tally.bossKills = 2;
  assert.deepEqual(unlockProgress(s, 'noeul'), { have: 2, need: 3, done: false });
  s.chars.tally.bossKills = 9;
  assert.deepEqual(unlockProgress(s, 'noeul'), { have: 3, need: 3, done: true });
  s.stats.clears = 1;
  assert.equal(unlockProgress(s, 'garam').done, true);
  s.infinite['1'] = { bestDepth: 3, bestTimeSec: 0, bestKills: 0, claimed: [] };
  s.infinite['2'] = { bestDepth: 5, bestTimeSec: 0, bestKills: 0, claimed: [] };
  assert.equal(statValue(s, 'deepBest'), 5);
  assert.equal(unlockProgress(s, 'daon').done, true);
  assert.equal(unlockProgress(s, 'haram').done, true);
});

test('applyUnlocks는 준비된 인양사만 열고 두 번 불러도 같다', () => {
  const s = createDefaultSave();
  s.chars.tally = { bossKills: 5, lookouts: 5, seals: 9 };
  s.stats.clears = 2;
  s.infinite['1'] = { bestDepth: 5, bestTimeSec: 0, bestKills: 0, claimed: [] };
  const first = applyUnlocks(s);
  const snap = JSON.stringify(s.chars);
  assert.deepEqual(first.sort(), READY.slice().sort());
  assert.deepEqual(applyUnlocks(s), []);
  assert.equal(JSON.stringify(s.chars), snap);
  for (const id of Object.keys(CHARACTERS)) {
    if (!CHARACTERS[id].ready) assert.ok(!s.chars.unlocked.includes(id), id);
  }
});

test('validateSave가 옛 저장의 완주 기록과 보스 처치를 읽어 연다', () => {
  const s = validateSave({ stats: { clears: 1 }, chars: { tally: { bossKills: 3, lookouts: 3, seals: 6 } }, infinite: { '1': { bestDepth: 5, bestTimeSec: 0, bestKills: 0, claimed: [] } } });
  for (const id of READY) assert.ok(s.chars.unlocked.includes(id), id);
  assert.deepEqual(unseenChars(s).sort(), READY.slice().sort());
});

test('쓰고 읽어도 chars가 그대로다', () => {
  const m = new Map();
  const st = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, v); return true; }, removeItem: (k) => { m.delete(k); } };
  const s = createDefaultSave();
  s.chars.tally.seals = 4;
  writeSave(st, s);
  assert.deepEqual(loadSave(st).save.chars, s.chars);
});

test('옛 저장 소급: 완주 횟수 x 3을 보스 처치 수로 치고, 새 저장 형식이면 그대로 둔다', () => {
  const old = validateSave({ stats: { clears: 2 } });
  assert.equal(old.chars.tally.bossKills, 6);
  assert.ok(old.chars.unlocked.includes('noeul'));
  const fresh = validateSave({ stats: { clears: 2 }, chars: { tally: { bossKills: 1 } } });
  assert.equal(fresh.chars.tally.bossKills, 1);
  assert.ok(!fresh.chars.unlocked.includes('noeul'));
});
