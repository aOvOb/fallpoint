// 협동 대기실에서 고른 인양사로 출격 장비를 꾸린다(loadoutFromSave의 charId 인자).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadoutFromSave } from '../src/coop_client.js';
import { createDefaultSave } from '../src/save.js';
import { CHARACTERS } from '../src/kits.js';
import { weaponClassOf } from '../src/items.js';
import { weaponSlots, charClassOf } from '../src/wclass.js';

test('대기실 출격 장비: 인양사를 안 주면 허브에서 고른 인양사, 주면 그 인양사와 그 계열 무기', () => {
  const save = createDefaultSave();
  save.chars.unlocked = ['haram', 'noeul'];
  const base = loadoutFromSave(save, false);
  assert.equal(base.charId, 'haram');
  const noeul = loadoutFromSave(save, false, 'noeul');
  assert.equal(noeul.charId, 'noeul');
  assert.equal(noeul.bot, false);
  // 무기는 고른 인양사의 계열 칸에 낀 것이다. 허브에서 고른 인양사의 무기가 따라오지 않는다
  const cls = charClassOf('noeul');
  assert.notEqual(cls, charClassOf('haram'));
  const want = weaponSlots(save)[cls];
  if (want) {
    assert.equal(noeul.equipped.weapon.id, want);
    assert.equal(weaponClassOf(noeul.equipped.weapon), cls);
  } else {
    assert.equal(noeul.equipped.weapon, null);
  }
  // 알 수 없는 id는 허브에서 고른 인양사로 돌아간다
  assert.equal(loadoutFromSave(save, false, 'nobody').charId, 'haram');
  assert.ok(CHARACTERS[noeul.charId]);
});
