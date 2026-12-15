// 전용 세트 장비 문구(SET_SKILL_DESIGN 5.2, 6장 7단계)
import test from 'node:test';
import assert from 'node:assert/strict';
import { setText, setNameLine, setOwner, setViewChar } from '../src/ui_item.js';

const item = (setId, slot = 'head') => ({ id: 'x', slot, setId, rarity: 5, ilvl: 5, affixes: [], uniqueId: null, weaponType: null, weaponClass: null, enh: 0 });

test('세트 문구: 전용 세트는 주인 이름, 변형 스킬 설명을 쓰고 주인이 아니면 효과가 없다고 알린다', () => {
  assert.equal(setOwner('flash'), 'noeul');
  assert.equal(setOwner('storm'), null);
  assert.equal(setNameLine('flash'), '세트: 번개 걸음 (노을 전용)');
  assert.equal(setNameLine('storm').includes('전용'), false);
  setViewChar('noeul');
  const own = setText(item('flash'));
  assert.ok(own.startsWith('세트: 번개 걸음 (노을 전용)\n2부위: '));
  assert.ok(own.includes('\n번개 칼춤(대기시간 12초): '));
  assert.ok(!own.includes('세트 효과가 없습니다'));
  setViewChar('haram');
  assert.ok(setText(item('flash')).endsWith('\n지금 인양사(하람)에게는 세트 효과가 없습니다.'));
  assert.ok(!setText(item('storm')).includes('세트 효과가 없습니다'));
  for (const t of [own, setText(item('guide'))]) assert.ok(!t.includes('·') && !t.includes('—'));
});
