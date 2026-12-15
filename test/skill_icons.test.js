import test from 'node:test';
import assert from 'node:assert/strict';
import { CHARACTERS, CHARACTER_ORDER } from '../src/kits.js';
import { SKILL_DEFS } from '../src/skilldefs.js';
import { SKILL_ICONS, PASSIVE_ICONS, skillIcon, passiveIcon } from '../src/skill_icons.js';

test('인양사 6명의 스킬, 이동기, 공중 기술은 모두 전용 아이콘이 있다', () => {
  for (const cid of CHARACTER_ORDER) {
    const ch = CHARACTERS[cid];
    for (const id of [...ch.skills, ch.dash, ch.air]) {
      assert.ok(SKILL_ICONS[id], cid + ' ' + id);
      assert.equal(skillIcon(id), SKILL_ICONS[id], id);
    }
  }
});

test('스킬 표의 모든 스킬에 아이콘이 있다', () => {
  for (const id of Object.keys(SKILL_DEFS)) assert.ok(SKILL_ICONS[id], id);
});

test('인양사마다 패시브 아이콘이 있고 서로 다르다', () => {
  const seen = new Set();
  for (const cid of CHARACTER_ORDER) {
    assert.ok(PASSIVE_ICONS[cid], cid);
    assert.equal(passiveIcon(cid), PASSIVE_ICONS[cid]);
    seen.add(PASSIVE_ICONS[cid]);
  }
  assert.equal(seen.size, CHARACTER_ORDER.length);
});

test('아이콘은 24x24 단일 SVG이고 스크립트를 담지 않는다', () => {
  const all = [...Object.values(SKILL_ICONS), ...Object.values(PASSIVE_ICONS)];
  for (const s of all) {
    assert.ok(s.startsWith('<svg viewBox="0 0 24 24"') && s.endsWith('</svg>'), s.slice(0, 40));
    assert.equal((s.match(/<svg/g) || []).length, 1);
    assert.ok(!/<script|on\w+=/i.test(s));
  }
});

test('표에 없는 스킬 id는 이름 첫 글자 아이콘으로 대신한다', () => {
  assert.ok(skillIcon('nope').includes('>?</text>'));
});
