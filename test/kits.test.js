import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/constants.js';
import { SKILLS, WEAPON_TYPES } from '../src/data.js';
import { CHARACTERS, DEFAULT_CHARACTER, CARD_CATEGORIES, LEVEL_CARDS, KIT_SKILLS, UNLOCKS, CHARACTER_ORDER } from '../src/kits.js';
import { SKILL_DEFS, aimKindOf } from '../src/skilldefs.js';

test('카드는 17장이고 인양사마다 범주별 3장씩 9장을 쓴다', () => {
  const ids = Object.keys(LEVEL_CARDS);
  assert.equal(ids.length, 17);
  assert.deepEqual(CARD_CATEGORIES, ['attack', 'survival', 'mobility']);
  for (const cid of CHARACTER_ORDER) {
    const pool = CHARACTERS[cid].cards;
    assert.equal(pool.length, 9, cid);
    for (const id of pool) assert.ok(LEVEL_CARDS[id], id);
    for (const cat of CARD_CATEGORIES) {
      assert.equal(pool.filter((id) => LEVEL_CARDS[id].cat === cat).length, 3, cid + ' ' + cat);
    }
    assert.ok(pool.includes('edge') && pool.includes('plating'), cid);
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
  assert.deepEqual(h.cards, ['edge', 'overload', 'rapid', 'plating', 'buffer', 'mend', 'stride', 'thruster', 'afterimage']);
  for (const id of h.skills) assert.ok(id in SKILLS, id);
  assert.ok(h.dash in SKILLS);
  for (const w of h.weapons) assert.ok(WEAPON_TYPES.includes(w), w);
});

test('haram.base가 constants.js 값과 같다(하람만 해당)', () => {
  const b = CHARACTERS.haram.base;
  assert.equal(b.hp, C.BASE_HP);
  assert.equal(b.atk, C.BASE_ATK);
  assert.equal(b.armor, C.BASE_ARMOR);
  assert.equal(b.critChance, C.BASE_CRIT_CHANCE);
  assert.equal(b.critDamage, C.BASE_CRIT_DAMAGE);
  assert.equal(b.moveSpeed, C.BASE_MOVE_SPEED);
  assert.equal(b.regenPct, C.BASE_REGEN_PCT);
});

test('모든 인양사의 스킬 id가 SKILL_DEFS에 있고 이동기와 공중 칸도 있다', () => {
  for (const cid of CHARACTER_ORDER) {
    const c = CHARACTERS[cid];
    assert.equal(c.skills.length, 3, cid);
    for (const id of [...c.skills, c.dash, c.air]) assert.ok(SKILL_DEFS[id], cid + ' ' + id);
    for (const w of c.weapons) assert.ok(WEAPON_TYPES.includes(w), w);
    if (c.attack) for (const w of WEAPON_TYPES) assert.ok(c.attack[w] && c.attack[w].name && c.attack[w].interval > 0, cid + ' ' + w);
    assert.equal(c.bars.length, 3, cid);
    assert.match(c.fx, /^#[0-9A-F]{6}$/);
  }
  assert.equal(Object.keys(KIT_SKILLS).length, 49);   // 인양사 스킬 22개와 변형 스킬 27개(이동기, 공중 7개 포함)(SET_SKILL_DESIGN 2장 6개, 하람 2개, SF_CYBER_DIRECTION 11장 노을 4개, 가람 2개, 여울 2개, 나래 2개, 다온 2개). 확장 변형이 늘면 이 수가 는다
  for (const id of Object.keys(KIT_SKILLS)) {
    const d = KIT_SKILLS[id];
    assert.ok(d.name && d.desc && (d.cd > 0 || id === 'double' || id === 'skycut'), id);   // 이단 점프와 그 변형은 대기시간이 없다
    assert.ok(['point', 'dir', 'none'].includes(aimKindOf(id)), id);
  }
  assert.equal(aimKindOf('shatter'), 'point');
  assert.equal(aimKindOf('dash'), 'none');
  assert.equal(aimKindOf('cleave'), 'dir');
});

test('해금 표는 하람을 뺀 5명이고 CHARACTER_ORDER가 6명이다', () => {
  assert.deepEqual(CHARACTER_ORDER, ['haram', 'noeul', 'garam', 'narae', 'yeoul', 'daon']);
  assert.deepEqual(Object.keys(UNLOCKS).sort(), ['daon', 'garam', 'narae', 'noeul', 'yeoul']);
  for (const id of Object.keys(UNLOCKS)) assert.ok(UNLOCKS[id].need > 0 && UNLOCKS[id].text, id);
});

test('버튼 이름: 이름이 6글자(공백 포함)를 넘는 스킬은 짧은 이름(short, 6글자 이하)을 가진다', () => {
  for (const id of Object.keys(KIT_SKILLS)) {
    const d = SKILL_DEFS[id];
    if (d.name.length > 6) assert.ok(d.short !== undefined && d.short.length <= 6, `${id} ${d.name}`);
  }
});
