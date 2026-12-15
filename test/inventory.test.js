import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/rng.js';
import { createDefaultSave } from '../src/save.js';
import { createItem } from '../src/items.js';
import { RARITY, AFFIXES } from '../src/data.js';
import {
  findItem, isEquipped, equippedItems, equip, salvage, bulkSalvagePreview, bulkSalvage, toggleLock,
  enhanceCheck, enhance, rerollCheck, rerollRoll, rerollChoose, claimOverflow, canSortie,
  addMaterials, equipFromBag,
} from '../src/inventory.js';

function mk(rng, rarity, ilvl, slot) {
  return createItem(rng, { slot: slot || 'head', rarity, ilvl });
}

test('잠금과 장착 장비는 분해를 거부한다', () => {
  const save = createDefaultSave();
  const rng = createRng(1);
  const a = mk(rng, RARITY.RARE, 18);
  save.stash.push(a);
  toggleLock(save, a.id);
  assert.equal(salvage(save, a.id).ok, false);
  assert.equal(salvage(save, 'start-weapon').ok, false);
  assert.ok(isEquipped(save, 'start-weapon'));
  toggleLock(save, a.id);
  const r = salvage(save, a.id);
  assert.equal(r.ok, true);
  assert.equal(r.yield.scrap, 24);
  assert.equal(r.yield.dust, 1);
  assert.equal(save.materials.scrap, 24);
  assert.equal(findItem(save, a.id), null);
});

test('일괄 분해 수와 재료, 잠금과 장착은 제외', () => {
  const save = createDefaultSave();
  const rng = createRng(2);
  const c1 = mk(rng, RARITY.COMMON, 10);
  const c2 = mk(rng, RARITY.COMMON, 10);
  const c3 = mk(rng, RARITY.COMMON, 10);
  const u = mk(rng, RARITY.UNCOMMON, 10);
  c3.locked = true;
  save.stash.push(c1, c2, c3, u);
  const pre = bulkSalvagePreview(save, [RARITY.COMMON]);
  assert.equal(pre.ids.length, 2, '시작 장비 3개는 장착 중');
  assert.deepEqual(pre.ids.sort(), [c1.id, c2.id].sort());
  assert.equal(pre.yield.scrap, 4);
  const r = bulkSalvage(save, [RARITY.COMMON]);
  assert.equal(r.count, 2);
  assert.equal(save.materials.scrap, 4);
  assert.equal(save.stash.length, 3 + 2);
});

test('강화 재료 부족 거부와 성공', () => {
  const save = createDefaultSave();
  const rng = createRng(3);
  const it = mk(rng, RARITY.LEGENDARY, 30);
  it.enh = 9;
  save.stash.push(it);
  const chk = enhanceCheck(save, it.id);
  assert.equal(chk.ok, false);
  assert.deepEqual(chk.cost, { gold: 6000, scrap: 240, dust: 12, shard: 3, glow: 2 });
  assert.ok(chk.missing.includes('골드'));
  assert.equal(enhance(save, it.id).ok, false);
  assert.equal(it.enh, 9);
  save.gold = 6000;
  addMaterials(save, { scrap: 240, dust: 12, shard: 3, glow: 2 });
  assert.equal(enhance(save, it.id).ok, true);
  assert.equal(it.enh, 10);
  assert.equal(save.gold, 0);
  assert.equal(save.materials.glow, 0);
  assert.equal(enhanceCheck(save, it.id).ok, false);
});

test('다시 뽑기은 칸을 고정하고 후보에 다른 칸 옵션이 없다', () => {
  const save = createDefaultSave();
  const rng = createRng(4);
  const it = mk(rng, RARITY.RARE, 10);
  save.stash.push(it);
  assert.equal(rerollCheck(save, it.id, 0).ok, false);
  save.gold = 100000;
  addMaterials(save, { scrap: 0, dust: 100, shard: 0, glow: 0 });
  const other = it.affixes[1].id;
  const r = rerollRoll(save, it.id, 0, rng);
  assert.equal(r.ok, true);
  assert.equal(r.candidates.length, 3);
  assert.equal(r.candidates[0].id, it.affixes[0].id);
  for (const c of r.candidates) assert.notEqual(c.id, other);
  assert.equal(save.gold, 100000 - 1000);
  assert.equal(save.materials.dust, 98);
  assert.equal(it.rerollIndex, 0);
  assert.equal(it.rerollCount, 1);
  assert.equal(rerollCheck(save, it.id, 1).ok, false);
  assert.equal(rerollChoose(save, it.id, 0, { id: other, value: 1 }).ok, false);
  const pick = r.candidates[1];
  assert.equal(rerollChoose(save, it.id, 0, pick).ok, true);
  assert.equal(it.affixes[0].id, pick.id);
  assert.ok(AFFIXES[pick.id]);
});

test('임시 수령함과 출격 조건', () => {
  const save = createDefaultSave();
  const rng = createRng(5);
  save.overflow.push(mk(rng, RARITY.COMMON, 5), mk(rng, RARITY.COMMON, 5));
  assert.equal(canSortie(save), false);
  assert.equal(claimOverflow(save), 2);
  assert.equal(canSortie(save), true);
  assert.equal(save.stash.length, 5);
});

test('equip과 equippedItems', () => {
  const save = createDefaultSave();
  const rng = createRng(6);
  const h = mk(rng, RARITY.UNCOMMON, 10, 'head');
  save.stash.push(h);
  const r = equip(save, h.id);
  assert.deepEqual([r.ok, r.prevId], [true, 'start-head']);
  assert.equal(equippedItems(save).head.id, h.id);
  assert.equal(equippedItems(save).legs, null);
});

test('equipFromBag 뒤 보관함 수 불변', () => {
  const save = createDefaultSave();
  const rng = createRng(7);
  const h = mk(rng, RARITY.EPIC, 10, 'head');
  const g = mk(rng, RARITY.EPIC, 10, 'legs');
  const bag = [mk(rng, RARITY.COMMON, 5, 'body'), h, g];
  const n = save.stash.length;
  assert.equal(equipFromBag(save, bag, 1).ok, true);
  assert.equal(save.stash.length, n);
  assert.equal(save.equipped.head, h.id);
  assert.equal(bag[1].id, 'start-head');
  assert.equal(bag.length, 3);
  assert.equal(equipFromBag(save, bag, 2).ok, true);
  assert.equal(bag.length, 2);
  assert.equal(save.stash.length, n + 1);
  assert.equal(save.equipped.legs, g.id);
});

function rolled(seed) {
  const save = createDefaultSave();
  const rng = createRng(seed);
  const it = mk(rng, RARITY.RARE, 10);
  save.stash.push(it);
  save.gold = 100000;
  addMaterials(save, { scrap: 0, dust: 100, shard: 0, glow: 0 });
  const r = rerollRoll(save, it.id, 0, rng);
  return { save, it, r, rng };
}

test('다시 뽑기 대기 후보: 굴리면 저장되고 고르면 지워지며 대기 중에는 다시 굴릴 수 없다', () => {
  const { save, it, r } = rolled(11);
  assert.equal(save.pendingReroll.id, it.id);
  assert.equal(save.pendingReroll.index, 0);
  assert.deepEqual(save.pendingReroll.options, r.candidates.slice(1));
  const gold = save.gold;
  assert.equal(rerollCheck(save, it.id, 0).ok, false);
  assert.equal(rerollRoll(save, it.id, 0, createRng(1)).ok, false);
  assert.equal(save.gold, gold);
  assert.equal(rerollChoose(save, it.id, 0, { id: r.candidates[1].id, value: r.candidates[1].value + 1 }).ok, false);
  assert.ok(save.pendingReroll);
  assert.equal(rerollChoose(save, it.id, 0, r.candidates[0]).ok, true);
  assert.equal(save.pendingReroll, null);
  assert.equal(rerollCheck(save, it.id, 0).ok, true);
});

test('다시 뽑기 대기 후보: 대기 없이 고르기는 거부', () => {
  const { save, it, r } = rolled(12);
  save.pendingReroll = null;
  assert.equal(rerollChoose(save, it.id, 0, r.candidates[1]).ok, false);
});

test('다시 뽑기 대기 후보: 분해하면 지워진다', () => {
  const a = rolled(13);
  assert.equal(salvage(a.save, a.it.id).ok, true);
  assert.equal(a.save.pendingReroll, null);
  const b = rolled(14);
  const other = mk(createRng(2), RARITY.COMMON, 3);
  b.save.stash.push(other);
  assert.equal(salvage(b.save, other.id).ok, true);
  assert.ok(b.save.pendingReroll);
  bulkSalvage(b.save, [RARITY.RARE]);
  assert.equal(b.save.pendingReroll, null);
});

// 전용 세트 바꿔 달기(SF_CYBER_DIRECTION 11.2)
import { swapSetCheck, swapSet, SWAP_SET_COST } from '../src/inventory.js';
import { swapSetChoices, setDropTable } from '../src/items.js';
import { LEGENDARIES } from '../src/data.js';

function setItem(rng, setId) {
  const it = createItem(rng, { slot: 'head', rarity: RARITY.SET, ilvl: 20, setId });
  it.enh = 3;
  return it;
}

test('세트 바꿔 달기: 같은 인양사의 다른 전용 세트만 고를 수 있고 공용 세트는 목록이 비어 있다', () => {
  assert.deepEqual(swapSetChoices('flash', true).sort(), ['chain', 'turn']);
  assert.deepEqual(swapSetChoices('turn', true).sort(), ['chain', 'flash']);
  assert.deepEqual(swapSetChoices('crossfire', true).sort(), ['rover', 'vent']);
  assert.deepEqual(swapSetChoices('flash', false), [], '확장 세트는 확장 장비 드롭이 꺼져 있으면 고르지 못한다');
  assert.deepEqual(swapSetChoices('storm', true), []);
  assert.deepEqual(swapSetChoices(null, true), []);
  for (const id of ['guide', 'prism', 'rupture']) assert.equal(swapSetChoices(id, true).length, 2, id);
});

test('세트 바꿔 달기: 궤도 핵편 3개와 잔광 1개를 내고 setId만 바뀐다. 레벨, 강화, 옵션은 그대로다', () => {
  const save = createDefaultSave();
  const rng = createRng(5);
  const it = setItem(rng, 'flash');
  save.stash.push(it);
  save.materials.shard = 3; save.materials.glow = 1;
  const before = JSON.stringify(Object.assign({}, it, { setId: null }));
  assert.deepEqual(SWAP_SET_COST, { shard: 3, glow: 1 });
  const r = swapSet(save, it.id, 'turn', true);
  assert.equal(r.ok, true);
  assert.equal(it.setId, 'turn');
  assert.equal(JSON.stringify(Object.assign({}, it, { setId: null })), before);
  assert.equal(it.enh, 3);
  assert.equal(save.materials.shard, 0);
  assert.equal(save.materials.glow, 0);
});

test('세트 바꿔 달기: 재료가 모자라거나 다른 인양사의 세트거나 세트가 아니면 거부하고 아무것도 바꾸지 않는다', () => {
  const save = createDefaultSave();
  const rng = createRng(6);
  const it = setItem(rng, 'flash');
  const plain = mk(rng, RARITY.RARE, 18);
  save.stash.push(it, plain);
  save.materials.shard = 2; save.materials.glow = 1;
  assert.equal(swapSetCheck(save, it.id, 'turn', true).ok, false);
  assert.deepEqual(swapSetCheck(save, it.id, 'turn', true).missing, ['궤도 핵편']);
  save.materials.shard = 9;
  assert.equal(swapSet(save, it.id, 'guide', true).ok, false, '다른 인양사의 세트');
  assert.equal(swapSet(save, it.id, 'flash', true).ok, false, '같은 세트');
  assert.equal(swapSet(save, plain.id, 'turn', true).ok, false, '세트가 아닌 장비');
  assert.equal(swapSet(save, 'nope', 'turn', true).ok, false);
  assert.equal(swapSet(save, it.id, 'turn', false).ok, false, '확장 장비 드롭이 꺼져 있다');
  assert.equal(it.setId, 'flash');
  assert.equal(save.materials.shard, 9);
});

test('모듈 칸 전설은 4개(L10~L13)이고 세트 표 길이가 4든 12든 난수를 뽑는 횟수는 한 번이다', () => {
  assert.equal(Object.keys(LEGENDARIES).filter((id) => LEGENDARIES[id].slot === 'module').length, 4);
  const t4 = setDropTable('noeul', true, false);
  const t12 = setDropTable('noeul', true, true);
  assert.equal(t4.length, 4);
  assert.equal(t12.length, 12);
  const a = createRng(77);
  const b = createRng(77);
  a.pick(t4); b.pick(t12);
  assert.equal(a.next(), b.next(), '표 길이와 상관없이 난수 상태가 같다');
});
