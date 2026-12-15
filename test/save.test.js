import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAVE_KEY, createStorage, createDefaultSave, validateSave, loadSave, writeSave, resetSave, getInfRecord,
} from '../src/save.js';

function memStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, v); return true; },
    removeItem: (k) => { m.delete(k); },
  };
}

test('기본 저장: 시작 장비 3개 장착, 키 이름', () => {
  const s = createDefaultSave();
  assert.equal(SAVE_KEY, 'nakhajeom.save.v1');
  assert.deepEqual(s.stash.map((i) => i.id), ['start-weapon', 'start-head', 'start-body']);
  assert.equal(s.equipped.weapon, 'start-weapon');
  assert.equal(s.equipped.legs, null);
  assert.equal(s.stash[0].weaponType, 'rifle');
  assert.equal(s.clearedTier, 0);
  assert.deepEqual(s.infinite, {});
});

test('loadSave: 없으면 new, 쓰고 읽으면 ok, 깨졌으면 corrupt', () => {
  const st = memStorage();
  assert.equal(loadSave(st).status, 'new');
  const s = createDefaultSave();
  s.gold = 123;
  assert.equal(writeSave(st, s), true);
  const r = loadSave(st);
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.save, s);
  st.setItem(SAVE_KEY, '{not json');
  assert.equal(loadSave(st).status, 'corrupt');
  st.setItem(SAVE_KEY, '[1,2]');
  assert.equal(loadSave(st).status, 'corrupt');
  assert.equal(loadSave(st).save.gold, 0);
});

test('validateSave: 빠진 필드 채움, clearedTier와 infinite 기본값', () => {
  const s = validateSave({ version: 1, unlockedTier: 3 });
  assert.equal(s.clearedTier, 2);
  assert.deepEqual(s.infinite, {});
  assert.equal(s.selectedMode, 'normal');
  assert.deepEqual(s.tutorial, { controls: false, chest: false, beacon: false });
  assert.deepEqual(s.hints, { autoSalvage: false, infiniteUnlocked: false });
  assert.equal(s.pendingRun, null);
  // 무기가 하나도 없는 계열(연 인양사 하람의 총포)에는 기본 무기를 넣고 장착한다(WEAPON_CLASS_DESIGN 1.7)
  assert.deepEqual(s.equipped, { weapon: 'start-weapon', head: null, body: null, legs: null, core: null, module: null });
  assert.deepEqual(s.weaponByClass, { gun: 'start-weapon', blade: null, bolt: null, hive: null });
});

test('validateSave: 범위 보정', () => {
  const s = validateSave({
    gold: -5, unlockedTier: 99, selectedTier: 0, clearedTier: 50,
    settings: { autoSalvage: 'x', lookSensitivity: 'a', sfxVolume: 7 },
    materials: { scrap: 'a', dust: 4.9 },
    infinite: { '2': { bestDepth: -1, claimed: [4, 4, 'a', 6.5] }, '9': {} },
  });
  assert.equal(s.gold, 0);
  assert.equal(s.unlockedTier, 6);
  assert.equal(s.selectedTier, 1);
  assert.equal(s.clearedTier, 6);
  assert.equal(s.settings.autoSalvage, 'off');
  assert.equal(s.settings.lookSensitivity, 1);
  assert.equal(s.settings.sfxVolume, 1);
  assert.equal(s.settings.portraitPlay, false);
  assert.equal(s.materials.scrap, 0);
  assert.equal(s.materials.dust, 4);
  assert.deepEqual(Object.keys(s.infinite), ['2']);
  assert.deepEqual(s.infinite['2'], { bestDepth: 0, bestTimeSec: 0, bestKills: 0, claimed: [4, 6] });
});

test('validateSave: 세로 플레이 설정은 불리언만 받는다', () => {
  assert.equal(validateSave({ settings: { portraitPlay: true } }).settings.portraitPlay, true);
  assert.equal(validateSave({ settings: { portraitPlay: 'yes' } }).settings.portraitPlay, false);
  assert.equal(validateSave({}).settings.portraitPlay, false);
});

test('validateSave: 화면 방향 설정은 auto와 off만 받고 옛 저장은 auto', () => {
  assert.equal(validateSave({}).settings.orientation, 'auto');
  assert.equal(validateSave({ settings: { lookSensitivity: 2 } }).settings.orientation, 'auto');
  assert.equal(validateSave({ settings: { orientation: 'off' } }).settings.orientation, 'off');
  assert.equal(validateSave({ settings: { orientation: 'landscape' } }).settings.orientation, 'auto');
  assert.equal(createDefaultSave().settings.orientation, 'auto');
  assert.equal(createDefaultSave().settings.fxLevel, 'mid');
  assert.equal(validateSave({}).settings.fxLevel, 'mid');
  assert.equal(validateSave({ settings: { fxLevel: 'high' } }).settings.fxLevel, 'high');
  assert.equal(validateSave({ settings: { fxLevel: 'low' } }).settings.fxLevel, 'low');
  assert.equal(validateSave({ settings: { fxLevel: 'ultra' } }).settings.fxLevel, 'mid');
  assert.equal(createDefaultSave().settings.fxChosen, false);
  assert.equal(validateSave({}).settings.fxChosen, false);
  assert.equal(validateSave({ settings: { fxChosen: true } }).settings.fxChosen, true);
});

test('validateSave: 잘못된 장비 제거, 장착 id 정리', () => {
  const good = { id: 'a', slot: 'head', weaponType: null, rarity: 2, ilvl: 40, affixes: [{ id: 'A1', value: 3 }, { id: 'ZZ', value: 1 }], enh: 99 };
  const s = validateSave({
    stash: [good, { id: 'b', slot: 'nope', rarity: 1 }, null, { id: 'a', slot: 'body', rarity: 0 }, { id: 'c', slot: 'body', rarity: 'x' }],
    overflow: [{ id: 'o', slot: 'weapon', rarity: 1, weaponType: 'bad' }],
    equipped: { head: 'a', body: 'a', weapon: 'missing', legs: 5 },
  });
  assert.deepEqual(s.stash.map((i) => i.id), ['a']);
  assert.equal(s.stash[0].ilvl, 30);
  assert.equal(s.stash[0].enh, 6);
  assert.deepEqual(s.stash[0].affixes, [{ id: 'A1', value: 3 }]);
  assert.equal(s.overflow[0].weaponType, 'rifle');
  assert.equal(s.equipped.head, 'a');
  assert.equal(s.equipped.body, null);
  assert.equal(s.equipped.weapon, null);
  assert.equal(s.equipped.legs, null);
});

test('validateSave: 잘못된 전설과 세트 장비는 버리고 값은 정리한다', () => {
  const base = { affixes: [], ilvl: 10 };
  const s = validateSave({
    stash: [
      { ...base, id: 'ok1', slot: 'weapon', weaponType: 'rail', rarity: 4, uniqueId: 'L1' },
      { ...base, id: 'ok2', slot: 'body', rarity: 5, setId: 'storm', uniqueId: 'L1' },
      { ...base, id: 'ok3', slot: 'head', rarity: 2, uniqueId: 'L1', setId: 'ash' },
      { ...base, id: 'bad1', slot: 'weapon', rarity: 4 },
      { ...base, id: 'bad2', slot: 'weapon', rarity: 4, uniqueId: 'L99' },
      { ...base, id: 'bad3', slot: 'head', rarity: 4, uniqueId: 'L1' },
      { ...base, id: 'bad4', slot: 'head', rarity: 5 },
      { ...base, id: 'bad5', slot: 'head', rarity: 5, setId: 'nope' },
      { ...base, id: 'bad6', slot: 'weapon', rarity: 5, setId: 'storm' },
    ],
  });
  assert.deepEqual(s.stash.map((i) => i.id), ['ok1', 'ok2', 'ok3']);
  assert.equal(s.stash[0].weaponType, 'rifle');
  assert.equal(s.stash[0].uniqueId, 'L1');
  assert.equal(s.stash[0].setId, null);
  assert.equal(s.stash[1].setId, 'storm');
  assert.equal(s.stash[1].uniqueId, null);
  assert.equal(s.stash[2].uniqueId, null);
  assert.equal(s.stash[2].setId, null);
});

test('validateSave: pendingRun 보존과 보정', () => {
  const s = validateSave({ pendingRun: { mode: 'infinite', tier: 2, depth: 3, timeSec: 80.5, gold: 40, securedItems: [{ id: 'x', slot: 'core', rarity: 1 }, 7] } });
  assert.equal(s.pendingRun.mode, 'infinite');
  assert.equal(s.pendingRun.securedItems.length, 1);
  assert.equal(s.pendingRun.gold, 40);
  assert.equal(s.pendingRun.final, false);
  assert.equal(validateSave({ pendingRun: { mode: 'normal', final: true } }).pendingRun.final, true);
  assert.equal(validateSave({ pendingRun: { mode: 'normal', final: 'yes' } }).pendingRun.final, false);
});

test('getInfRecord: 없으면 만들어 넣고 같은 객체를 돌려준다', () => {
  const s = createDefaultSave();
  const r = getInfRecord(s, 3);
  assert.deepEqual(r, { bestDepth: 0, bestTimeSec: 0, bestKills: 0, claimed: [] });
  r.bestDepth = 5;
  assert.equal(getInfRecord(s, 3).bestDepth, 5);
  assert.ok(s.infinite['3']);
});

test('resetSave: 기본 저장을 쓰고 돌려준다', () => {
  const st = memStorage();
  const s = createDefaultSave();
  s.gold = 9;
  writeSave(st, s);
  const r = resetSave(st);
  assert.equal(r.gold, 0);
  assert.equal(loadSave(st).save.gold, 0);
});

test('createStorage: localStorage가 없으면 메모리로 동작', () => {
  const st = createStorage();
  assert.equal(st.getItem('k'), null);
  st.setItem('k', 'v');
  assert.equal(st.getItem('k'), 'v');
  st.removeItem('k');
  assert.equal(st.getItem('k'), null);
});

test('예외를 던지는 localStorage에서도 게임이 돈다', () => {
  const prev = globalThis.localStorage;
  const boom = () => { throw new Error('denied'); };
  globalThis.localStorage = { getItem: boom, setItem: boom, removeItem: boom };
  try {
    const st = createStorage();
    st.setItem('k', 'v');
    assert.equal(st.getItem('k'), 'v');
    assert.equal(loadSave(st).status, 'new');
    assert.equal(writeSave(st, createDefaultSave()), false);
    assert.equal(loadSave(st).status, 'ok');
  } finally {
    if (prev === undefined) delete globalThis.localStorage; else globalThis.localStorage = prev;
  }
  const bad = { getItem: boom, setItem: boom, removeItem: boom };
  assert.equal(loadSave(bad).status, 'new');
  assert.equal(writeSave(bad, createDefaultSave()), false);
});

test('pendingReroll: 기본 null, 올바르면 보존, 어긋나면 null', () => {
  assert.equal(createDefaultSave().pendingReroll, null);
  assert.equal(validateSave({}).pendingReroll, null);
  const base = createDefaultSave();
  const item = {
    id: 'rr', slot: 'weapon', weaponType: 'rifle', rarity: 2, ilvl: 5,
    affixes: [{ id: 'A1', value: 4 }, { id: 'A2', value: 5 }], rerollIndex: 0, rerollCount: 1,
  };
  base.stash.push(item);
  const good = { id: 'rr', index: 0, options: [{ id: 'A3', value: 4 }, { id: 'A4', value: 3 }] };
  const ok = validateSave(JSON.parse(JSON.stringify({ ...base, pendingReroll: good })));
  assert.deepEqual(ok.pendingReroll, good);
  const bad = (p) => validateSave(JSON.parse(JSON.stringify({ ...base, pendingReroll: p }))).pendingReroll;
  assert.equal(bad({ ...good, id: 'none' }), null);
  assert.equal(bad({ ...good, index: 1 }), null);
  assert.equal(bad({ ...good, options: [{ id: 'A2', value: 5 }, good.options[1]] }), null);
  assert.equal(bad({ ...good, options: [{ id: 'A3', value: 999 }, good.options[1]] }), null);
  assert.equal(bad({ ...good, options: [{ id: 'D1', value: 4 }, good.options[1]] }), null);
  assert.equal(bad({ ...good, options: [] }), null);
  assert.equal(bad('x'), null);
  const noFix = JSON.parse(JSON.stringify({ ...base, pendingReroll: good }));
  noFix.stash[noFix.stash.length - 1].rerollIndex = null;
  assert.equal(validateSave(noFix).pendingReroll, null);
});

// ---- 강화 아이템 구조 이전(무기 스킬 설계 1.10): 저장 모양은 그대로이고 옛 저장도 읽힌다 ----
import { beginRun, recoverPendingRun, addToBag, syncPendingRun } from '../src/runlogic.js';
import { createInputState } from '../src/state.js';
import { getMode } from '../src/modes.js';
import { createItem } from '../src/items.js';
import { createRng } from '../src/rng.js';
import { BOOSTS } from '../src/data.js';

test('옛 저장: pendingRun에 bagStage, lostItems, 쌓임 같은 낯선 칸이 있어도 읽히고 장비만 남는다', () => {
  const item = { id: 'old1', slot: 'head', weaponType: null, rarity: 2, ilvl: 5, affixes: [], uniqueId: null, setId: null, enh: 0, locked: false };
  const raw = {
    version: 1,
    pendingRun: {
      mode: 'normal', tier: 1, depth: 2, timeSec: 100, gold: 30, final: false,
      securedItems: [item], bagStage: [item], lostItems: [item], stackN: { core: 3 },
    },
  };
  const s = validateSave(raw);
  assert.equal(s.version, 1);
  assert.deepEqual(Object.keys(s.pendingRun).sort(), ['depth', 'final', 'gold', 'mode', 'securedItems', 'tier', 'timeSec']);
  assert.equal(s.pendingRun.securedItems.length, 1);
  const r = recoverPendingRun(s);
  assert.equal(r.items.length, 1);
  assert.equal(r.boostCount, 0);
  assert.equal(s.stash.length, 2);   // 되찾은 머리 장비와, 검증 때 받은 총포 기본 무기
});

test('원정 중 pendingRun: 시작 때 빈 칸, 장비를 주울 때마다 복사하고 저장 왕복 뒤에도 같다. 강화 아이템은 저장하지 않는다', () => {
  const save = createDefaultSave();
  const mode = getMode('normal');
  const run = beginRun(save, mode, 1, 5, createInputState());
  assert.deepEqual(save.pendingRun.securedItems, []);
  const rng = createRng(4);
  const gear = createItem(rng, { slot: 'core', weaponType: null, rarity: 3, ilvl: 7, uniqueId: null, setId: null });
  addToBag(run, gear);
  addToBag(run, BOOSTS.core.item);
  syncPendingRun(save, run);
  const text = JSON.stringify(save);
  assert.ok(!text.includes('stackN'));
  const back = validateSave(JSON.parse(text));
  assert.equal(back.pendingRun.securedItems.length, 1);
  assert.equal(back.pendingRun.securedItems[0].id, gear.id);
  assert.equal(back.version, 1);
});
