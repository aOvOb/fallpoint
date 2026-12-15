import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markerLabel } from '../src/hud.js';
import { INTERACTABLE_COUNT } from '../src/constants.js';
import { createRunState } from '../src/state.js';

test('표식 이름표: 상자, 가격 상자, 봉인함, 수리 기둥이 서로 다르다', () => {
  // 종류 번호: 0 비컨, 1 상자, 2 가격 상자, 3 가격표, 4 봉인함, 5 수리 기둥
  const labels = [markerLabel(1, 23, 0), markerLabel(2, 23, 40), markerLabel(4, 23, 0), markerLabel(5, 23, 40)];
  assert.equal(new Set(labels).size, labels.length, labels.join(' | '));
  assert.equal(markerLabel(4, 23, 0), '봉인함 23m');
  assert.equal(markerLabel(5, 23, 40), '수리 40 23m');
});

test('표식 풀: 상호작용 물체 수에 비컨 하나를 더한 크기와 같은 풀 상수에서 나온다', () => {
  const run = createRunState({ tier: 1, seed: 1, input: null, mode: null });
  assert.equal(run.interactables.length, INTERACTABLE_COUNT);
});

test('조작 안내: 인양사마다 자기 스킬 이름만 나온다', async () => {
  const { controlsHint } = await import('../src/hud.js');
  const { CHARACTERS, CHARACTER_ORDER } = await import('../src/kits.js');
  const { SKILL_DEFS } = await import('../src/skilldefs.js');
  assert.equal(CHARACTER_ORDER.length, 6);
  for (const id of CHARACTER_ORDER) {
    const text = controlsHint(id);
    const own = new Set(CHARACTERS[id].skills);
    for (const sid of own) assert.ok(text.includes(SKILL_DEFS[sid].name), id + ' 안내에 ' + SKILL_DEFS[sid].name + ' 없음');
    for (const other of CHARACTER_ORDER) {
      if (other === id) continue;
      for (const sid of CHARACTERS[other].skills) {
        if (own.has(sid)) continue;
        assert.ok(!text.includes(SKILL_DEFS[sid].name), id + ' 안내에 ' + other + ' 스킬 ' + SKILL_DEFS[sid].name);
      }
    }
  }
});

test('조작 안내: 허공 발판을 끼면 활공 인양사에게 공중 점프 줄이 붙고, 변형 스킬은 이름 뒤에 (세트)가 붙는다', async () => {
  const { controlsHint } = await import('../src/hud.js');
  assert.ok(controlsHint('haram', null, true).includes('공중 점프: 공중에서 점프를 누르면 한 번 더 뛴다.'));
  assert.ok(!controlsHint('haram').includes('공중 점프:'));
  assert.ok(!controlsHint('noeul', null, true).includes('공중 점프:'));
  assert.ok(controlsHint('noeul', ['cleave', 'burst', 'flurry']).includes('번개 칼춤(세트): '));
});
