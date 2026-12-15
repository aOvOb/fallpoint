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
