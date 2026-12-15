// 무기 계열(WEAPON_CLASS_DESIGN 1장): 데이터, 굴림, 장착 제한, 계열 칸, 저장 이전, 계정 합치기.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/rng.js';
import { createDefaultSave, validateSave } from '../src/save.js';
import { createItem, rollDrop, rollClearReward, rollLegendaryOrSet, itemName, weaponClassOf, salvageYield } from '../src/items.js';
import { RARITY, WEAPON_CLASSES, WEAPON_CLASS_IDS } from '../src/data.js';
import { CHARACTERS, CHARACTER_ORDER } from '../src/kits.js';
import { canEquip, syncWeaponSlot, ensureClassWeapons, settleClassWeapons, classCharNames } from '../src/wclass.js';
import { equip, isEquipped, salvage, bulkSalvage, equipFromBag } from '../src/inventory.js';
import { mergeChars } from '../src/account.js';
import { createInputState } from '../src/state.js';
import { beginRun } from '../src/runlogic.js';
import { getMode } from '../src/modes.js';
import { dropLoot } from '../src/combat.js';

const strip = (o) => JSON.parse(JSON.stringify(o));

test('데이터: 인양사마다 계열이 표에 있고 계열은 4개다', () => {
  assert.deepEqual([...WEAPON_CLASS_IDS], ['gun', 'blade', 'bolt', 'hive']);
  const want = { haram: 'gun', garam: 'gun', noeul: 'blade', narae: 'bolt', yeoul: 'bolt', daon: 'hive' };
  for (const id of CHARACTER_ORDER) {
    assert.equal(CHARACTERS[id].weaponClass, want[id], id);
    assert.ok(WEAPON_CLASSES[CHARACTERS[id].weaponClass]);
    assert.equal(CHARACTERS[id].weaponNames, undefined, '인양사별 무기 이름 표는 없앴다');
  }
  assert.equal(classCharNames('gun'), '하람, 가람');
  assert.equal(classCharNames('blade'), '노을');
});

test('굴림: 같은 시드에서 계열을 바꿔도 틀, 희귀도, 옵션이 같고 id 꼬리와 계열 칸만 다르다', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const base = createItem(createRng(seed), { slot: 'weapon', rarity: RARITY.RARE, ilvl: 10 });
    for (const c of WEAPON_CLASS_IDS) {
      const it = createItem(createRng(seed), { slot: 'weapon', rarity: RARITY.RARE, ilvl: 10, weaponClass: c });
      assert.equal(it.weaponClass, c);
      assert.equal(it.weaponType, base.weaponType);
      assert.deepEqual(it.affixes, base.affixes);
      assert.equal(it.id, base.id + (WEAPON_CLASSES[c].mark ? '~' + WEAPON_CLASSES[c].mark : ''));
      assert.equal(weaponClassOf({ ...it, weaponClass: undefined }), c, 'id 꼬리로 계열을 되살린다');
    }
  }
  const head = createItem(createRng(1), { slot: 'head', rarity: 2, ilvl: 3, weaponClass: 'blade' });
  assert.equal(head.weaponClass, null);
  assert.ok(!head.id.includes('~'));
});

test('굴림: 드롭과 완주 보상의 무기는 넘긴 계열이고, 총포는 계열을 안 넘긴 굴림과 똑같다', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const a = rollDrop(createRng(seed), 'large', 2, 0, 0, null);
    const g = rollDrop(createRng(seed), 'large', 2, 0, 0, { category: null, forceRarity: null, ilvl: null, weaponClass: 'gun' });
    assert.deepEqual(g, a);
    const b = rollDrop(createRng(seed), 'large', 2, 0, 0, { category: null, forceRarity: null, ilvl: null, weaponClass: 'blade' });
    assert.equal(b.slot, a.slot);
    assert.equal(b.weaponClass, a.slot === 'weapon' ? 'blade' : null);
    const r0 = rollClearReward(createRng(seed), 2, 0, 0);
    const r1 = rollClearReward(createRng(seed), 2, 0, 0, 'hive');
    assert.equal(r1.item.slot, r0.item.slot);
    if (r1.item.slot === 'weapon') assert.equal(r1.item.weaponClass, 'hive');
    const l = rollLegendaryOrSet(createRng(seed), 10, 'bolt');
    if (l.slot === 'weapon') assert.equal(l.weaponClass, 'bolt');
  }
  assert.equal(rollClearReward(createRng(3), 1, 0, 99, 'blade').pity, 0);
});

test('이름: 무기 이름은 계열과 틀로 정한다', () => {
  const it = (c, t) => ({ id: 'x', slot: 'weapon', weaponType: t, weaponClass: c, uniqueId: null, setId: null });
  assert.equal(itemName(it('gun', 'rifle')), '연사총');
  assert.equal(itemName(it('blade', 'shotgun')), '넓은 칼');
  assert.equal(itemName(it('bolt', 'rail')), '쇠살');
  assert.equal(itemName(it('hive', 'rifle')), '침 벌통');
});

test('장착 제한: 노을은 칼만, 하람과 가람은 총포만 낀다. 무기가 아니면 누구나 낀다', () => {
  const gun = { slot: 'weapon', weaponClass: 'gun', id: 'a' };
  const blade = { slot: 'weapon', weaponClass: 'blade', id: 'b~b' };
  assert.equal(canEquip('noeul', gun), false);
  assert.equal(canEquip('noeul', blade), true);
  assert.equal(canEquip('haram', blade), false);
  assert.equal(canEquip('garam', gun), true);
  assert.equal(canEquip('noeul', { slot: 'head', id: 'h' }), true);
});

// 노을까지 연 저장(보스 3마리 처치)
function noeulSave() {
  const s = createDefaultSave();
  s.chars.tally.bossKills = 3;
  return validateSave(strip(s));
}

test('계열 칸: 노을을 열면 칼 기본 무기를 받고, 인양사를 바꾸면 그 계열 무기가 저절로 장착된다', () => {
  const s = noeulSave();
  assert.ok(s.chars.unlocked.includes('noeul'));
  assert.equal(s.weaponByClass.blade, 'start-weapon~b');
  assert.equal(s.equipped.weapon, 'start-weapon');
  s.chars.selected = 'noeul';
  syncWeaponSlot(s);
  assert.equal(s.equipped.weapon, 'start-weapon~b');
  s.chars.selected = 'haram';
  syncWeaponSlot(s);
  assert.equal(s.equipped.weapon, 'start-weapon');
});

test('장착: 다른 계열 무기는 그 계열 칸에 들어가고 지금 무기는 그대로다. 그 무기는 분해되지 않는다', () => {
  const s = noeulSave();
  const b = createItem(createRng(5), { slot: 'weapon', rarity: RARITY.RARE, ilvl: 8, weaponClass: 'blade' });
  s.stash.push(b);
  const r = equip(s, b.id);
  assert.equal(r.ok, true);
  assert.equal(r.weaponClass, 'blade');
  assert.equal(s.weaponByClass.blade, b.id);
  assert.equal(s.equipped.weapon, 'start-weapon');
  assert.ok(isEquipped(s, b.id));
  assert.equal(salvage(s, b.id).ok, false);
  b.rarity = RARITY.COMMON;
  bulkSalvage(s, [RARITY.COMMON, RARITY.RARE]);
  assert.ok(s.stash.some((it) => it.id === b.id), '일괄 분해에서도 남는다');
});

test('결과 화면 장착: 출격한 인양사가 못 끼는 무기는 거절한다', () => {
  const s = noeulSave();
  const g = createItem(createRng(2), { slot: 'weapon', rarity: RARITY.RARE, ilvl: 5, weaponClass: 'gun' });
  const b = createItem(createRng(3), { slot: 'weapon', rarity: RARITY.RARE, ilvl: 5, weaponClass: 'blade' });
  s.chars.selected = 'noeul';
  syncWeaponSlot(s);
  const bag = [g, b];
  const r = equipFromBag(s, bag, 0, 'noeul');
  assert.equal(r.ok, false);
  assert.equal(r.reason, '이 인양사는 낄 수 없는 무기입니다.');
  assert.equal(equipFromBag(s, bag, 1, 'noeul').ok, true);
  assert.equal(s.equipped.weapon, b.id);
  assert.equal(s.weaponByClass.blade, b.id);
  assert.equal(s.weaponByClass.gun, 'start-weapon');
});

// 계열 칸이 없던 옛 저장: 노을까지 열었고 강화한 희귀 무기를 장착 중
function legacySave(selected) {
  const s = createDefaultSave();
  const w = createItem(createRng(9), { slot: 'weapon', rarity: RARITY.EPIC, ilvl: 12 });
  w.enh = 5;
  s.stash.push(w);
  s.equipped.weapon = w.id;
  s.chars.tally.bossKills = 3;
  s.chars.unlocked.push('noeul');
  s.chars.selected = selected;
  const raw = strip(s);
  delete raw.weaponByClass;
  for (const it of raw.stash) { delete it.weaponClass; delete it.copy; }
  return { raw, w };
}

test('저장 이전: 옛 저장은 장착 무기를 칼로 복사해 준다. 강화 0, 복사본 표시, 분해 재료 없음', () => {
  const { raw, w } = legacySave('noeul');
  const s = validateSave(raw);
  const copy = s.stash.find((it) => it.id === w.id + '~b');
  assert.ok(copy, '칼 복사본');
  assert.equal(copy.weaponClass, 'blade');
  assert.equal(copy.copy, true);
  assert.equal(copy.enh, 0);
  assert.deepEqual([copy.rarity, copy.ilvl, copy.weaponType], [w.rarity, w.ilvl, w.weaponType]);
  assert.deepEqual(copy.affixes, w.affixes);
  const orig = s.stash.find((it) => it.id === w.id);
  assert.equal(orig.weaponClass, 'gun');
  assert.equal(orig.enh, 5, '원래 무기는 그대로');
  assert.equal(s.weaponByClass.gun, w.id);
  assert.equal(s.weaponByClass.blade, copy.id);
  assert.equal(s.equipped.weapon, copy.id, '노을을 골라 둔 저장은 칼이 장착된다');
  assert.deepEqual(salvageYield(copy), { scrap: 0, dust: 0, shard: 0, glow: 0 });
  assert.equal(s.stash.filter((it) => it.slot === 'weapon').length, 3, '시작 총, 원래 무기, 칼 복사본');
});

test('저장 이전: 두 번 검증해도 같고, 옛 판이 계열 칸을 지워 올려도 복사본이 또 생기지 않는다', () => {
  const { raw } = legacySave('haram');
  const s1 = validateSave(raw);
  const s2 = validateSave(strip(s1));
  assert.deepEqual(strip(s2), strip(s1));
  const old = strip(s1);
  delete old.weaponByClass;
  for (const it of old.stash) delete it.weaponClass;
  const s3 = validateSave(old);
  assert.equal(s3.stash.length, s1.stash.length);
  for (const it of s3.stash) assert.equal(it.weaponClass, s1.stash.find((x) => x.id === it.id).weaponClass, it.id);
  assert.equal(s3.weaponByClass.blade, s1.weaponByClass.blade);
});

test('새 인양사를 나중에 열면 일반 빠름 틀 무기를 최고 ilvl의 0.8배로 준다', () => {
  const s = noeulSave();
  s.stash.push(createItem(createRng(1), { slot: 'weapon', rarity: RARITY.RARE, ilvl: 21 }));
  s.chars.unlocked.push('daon');
  const added = settleClassWeapons(s);
  assert.equal(added.length, 1);
  assert.deepEqual([added[0].id, added[0].weaponClass, added[0].rarity, added[0].weaponType, added[0].ilvl], ['start-weapon~h', 'hive', 0, 'rifle', 16]);
  assert.equal(settleClassWeapons(s).length, 0, '두 번째부터는 주지 않는다');
  assert.equal(ensureClassWeapons(s, true).length, 0);
});

test('계정 합치기: 진 쪽에서 연 인양사의 계열에도 무기가 생긴다', () => {
  const win = validateSave(strip(createDefaultSave()));
  const lose = validateSave(strip(createDefaultSave()));
  lose.chars.unlocked.push('narae');
  mergeChars(win, lose);
  settleClassWeapons(win);
  assert.ok(win.chars.unlocked.includes('narae'));
  assert.ok(win.stash.some((it) => it.slot === 'weapon' && it.weaponClass === 'bolt'));
  assert.equal(typeof win.weaponByClass.bolt, 'string');
});

test('원정: 노을 원정의 무기 드롭은 모두 칼, 하람은 모두 총포다', () => {
  for (const cid of ['noeul', 'haram']) {
    const run = beginRun(createDefaultSave(), getMode('normal'), 2, 7, createInputState(), cid);
    let n = 0;
    for (let i = 0; i < 200; i++) {
      dropLoot(run, 'large', 0, 0, 1);
      for (const d of run.drops) {
        if (!d.active) continue;
        if (d.item && d.item.slot === 'weapon') { n++; assert.equal(d.item.weaponClass, CHARACTERS[cid].weaponClass); }
        d.active = false; d.item = null;
      }
      run.bagStage.length = 0;
    }
    assert.ok(n > 10, `${cid} 무기 ${n}개`);
  }
});
