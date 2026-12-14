import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/constants.js';
import { SKILLS, WEAPON_TYPES } from '../src/data.js';
import { CHARACTERS, DEFAULT_CHARACTER, CARD_CATEGORIES, LEVEL_CARDS } from '../src/kits.js';

test('카드는 9장이고 범주마다 3장이다', () => {
  const ids = Object.keys(LEVEL_CARDS);
  assert.equal(ids.length, 9);
  assert.deepEqual(CARD_CATEGORIES, ['attack', 'survival', 'mobility']);
  for (const cat of CARD_CATEGORIES) {
    assert.equal(ids.filter((id) => LEVEL_CARDS[id].cat === cat).length, 3, cat);
  }
  for (const id of ids) {
    const c = LEVEL_CARDS[id];
    assert.ok(CARD_CATEGORIES.includes(c.cat), id);
    assert.ok(c.name && c.desc && c.stat, id);
    assert.ok(c.value > 0, id);
    assert.ok(Number.isInteger(c.cap) && c.cap >= 0, id);
  }
});

test('카드 상한이 설계 1.3 표와 같다', () => {
  const caps = { edge: 0, overload: 5, rapid: 5, plating: 0, buffer: 5, mend: 4, stride: 4, thruster: 4, afterimage: 3 };
  for (const id of Object.keys(caps)) assert.equal(LEVEL_CARDS[id].cap, caps[id], id);
});

test('표가 동결되어 있다', () => {
  assert.ok(Object.isFrozen(CHARACTERS.haram.base));
  assert.ok(Object.isFrozen(LEVEL_CARDS.edge));
  assert.ok(Object.isFrozen(CARD_CATEGORIES));
});

test('기본 캐릭터 haram의 스킬 칸', () => {
  assert.equal(DEFAULT_CHARACTER, 'haram');
  const h = CHARACTERS[DEFAULT_CHARACTER];
  assert.deepEqual(h.skills, ['shatter', 'orbital', 'dive']);
  assert.equal(h.dash, 'dash');
  assert.equal(h.passive, null);
  assert.equal(h.cards, null);
  // dive는 설계 6장 3단계에서 SKILLS에 들어온다. 그 전에는 dive만 건너뛰고, 들어온 뒤에는 똑같이 검사한다.
  for (const id of h.skills) {
    if (id === 'dive' && !(id in SKILLS)) continue;
    assert.ok(id in SKILLS, id);
  }
  assert.ok(h.dash in SKILLS);
  for (const w of h.weapons) assert.ok(WEAPON_TYPES.includes(w), w);
});

test('haram.base가 constants.js 값과 같다', () => {
  const b = CHARACTERS.haram.base;
  assert.equal(b.hp, C.BASE_HP);
  assert.equal(b.atk, C.BASE_ATK);
  assert.equal(b.armor, C.BASE_ARMOR);
  assert.equal(b.critChance, C.BASE_CRIT_CHANCE);
  assert.equal(b.critDamage, C.BASE_CRIT_DAMAGE);
  assert.equal(b.moveSpeed, C.BASE_MOVE_SPEED);
  assert.equal(b.regenPct, C.BASE_REGEN_PCT);
});
