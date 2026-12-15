import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/rng.js';
import {
  rarityWeights, rollRarity, rollSlot, rollIlvl, affixValueRange, rollAffixValue, rollAffixes,
  createItem, rollDrop, rollClearReward, rollLegendaryOrSet, baseStatValue, baseStatKind,
  salvageYield, enhanceCost, spentEnhanceScrap, rerollCost, rerollCandidates, newItemId, itemName,
} from '../src/items.js';
import { AFFIXES, SET_SLOTS, SLOT_INFO, LEGENDARIES, RARITIES } from '../src/data.js';

function share(Q, minRarity, n, seed) {
  const rng = createRng(seed);
  const counts = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++) counts[rollRarity(rng, Q, minRarity)]++;
  return counts.map((c) => c / n);
}

test('희귀도 확률: Q=0 일반 60%, Q=1 일반 42.2%', () => {
  const w = new Float64Array(6);
  rarityWeights(0, null, w);
  const sum = w.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(w[0] / sum - 0.6) < 1e-9);
  rarityWeights(1, null, w);
  const sum1 = w.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(w[0] / sum1 - 0.4222) < 0.001);
  const s = share(1, null, 100000, 5);
  assert.ok(Math.abs(s[0] - 0.422) < 0.01);
});

test('최소 희귀도 아래는 나오지 않는다', () => {
  const s = share(3, 2, 20000, 9);
  assert.equal(s[0], 0);
  assert.equal(s[1], 0);
  const e = share(4, 3, 20000, 9);
  assert.equal(e[2], 0);
});

test('세트는 무기와 모듈이 안 나온다', () => {
  const rng = createRng(11);
  for (let i = 0; i < 500; i++) {
    const it = rollDrop(rng, 'small', 1, 0, 0, { category: null, forceRarity: 5, ilvl: null });
    assert.ok(SET_SLOTS.includes(it.slot));
    assert.ok(it.setId);
  }
  for (let i = 0; i < 200; i++) {
    const it = rollDrop(rng, 'typed', 1, 0, 0, { category: 'weapon', forceRarity: 5, ilvl: null });
    assert.ok(SET_SLOTS.includes(it.slot));
  }
});

test('무기 분류 드롭에서는 세트가 나오지 않는다', () => {
  const rng = createRng(21);
  for (let i = 0; i < 3000; i++) {
    const it = rollDrop(rng, 'typed', 6, 3, 2, { category: 'weapon', forceRarity: null, ilvl: null });
    assert.notEqual(it.rarity, 5);
    assert.equal(it.setId, null);
    assert.equal(it.slot, 'weapon');
  }
});

test('슬롯 확률과 무기 종류', () => {
  const rng = createRng(3);
  let weapon = 0;
  const n = 50000;
  for (let i = 0; i < n; i++) if (rollSlot(rng, null) === 'weapon') weapon++;
  assert.ok(Math.abs(weapon / n - 0.2) < 0.01);
  for (let i = 0; i < 100; i++) assert.equal(SLOT_INFO[rollSlot(rng, 'armor')].category, 'armor');
  const types = new Set();
  for (let i = 0; i < 100; i++) {
    const it = createItem(rng, { slot: 'weapon', rarity: 0, ilvl: 5 });
    types.add(it.weaponType);
  }
  assert.equal(types.size, 3);
});

test('옵션 중복 없음과 개수', () => {
  const rng = createRng(21);
  for (let r = 0; r < 6; r++) {
    for (let i = 0; i < 200; i++) {
      const it = createItem(rng, { slot: 'core', rarity: r, ilvl: 12 });
      if (r === 4 || r === 5) assert.equal(it.affixes.length, RARITIES[r].affixCount);
      const ids = it.affixes.map((a) => a.id);
      assert.equal(new Set(ids).size, ids.length);
      for (const id of ids) assert.ok(AFFIXES[id].slots.includes(it.slot));
    }
  }
});

test('ilvl 30 옵션 범위가 기획 표와 같다', () => {
  assert.deepEqual(affixValueRange('A1', 30), { min: 12, max: 23 });
  assert.deepEqual(affixValueRange('A2', 30), { min: 7.5, max: 15 });
  assert.deepEqual(affixValueRange('A3', 30), { min: 5.6, max: 11.2 });
  assert.deepEqual(affixValueRange('A7', 30), { min: 3, max: 6 });
  assert.deepEqual(affixValueRange('D1', 30), { min: 59, max: 117 });
  const table = {
    A4: [3.7, 7.5], A5: [15, 28.1], A6: [11.2, 22.4], A8: [9.4, 18.7], A9: [15, 28.1], A10: [5, 10],
    A11: [8, 16], D2: [5.6, 11.2], D3: [16, 31], D4: [4, 8], D5: [3, 6], D6: [5, 10], U1: [5, 10], U2: [5.6, 11.2],
  };
  for (const id of Object.keys(table)) {
    assert.deepEqual(affixValueRange(id, 30), { min: table[id][0], max: table[id][1] }, id);
  }
  const rng = createRng(2);
  for (let i = 0; i < 2000; i++) {
    const v = rollAffixValue(rng, 'A1', 30);
    assert.ok(v >= 12 && v <= 23 && Number.isInteger(v));
  }
  const got = rollAffixes(rng, 'weapon', 3, 30, ['A1']);
  assert.equal(got.length, 3);
  assert.ok(got.every((a) => a.id !== 'A1'));
});

test('강화 비용: ilvl 30 +9에서 +10', () => {
  const it = createItem(createRng(1), { slot: 'head', rarity: 4, ilvl: 30 });
  it.enh = 9;
  assert.deepEqual(enhanceCost(it), { gold: 6000, scrap: 240, dust: 12, shard: 3, glow: 2 });
  it.enh = 10;
  assert.equal(enhanceCost(it), null);
  it.enh = 0;
  assert.deepEqual(enhanceCost(it), { gold: 600, scrap: 24, dust: 0, shard: 0, glow: 0 });
});

test('분해: ilvl 18 희귀는 고철 24 별가루 1, 강화 환급 포함', () => {
  const it = createItem(createRng(1), { slot: 'body', rarity: 2, ilvl: 18 });
  assert.deepEqual(salvageYield(it), { scrap: 24, dust: 1, shard: 0, glow: 0 });
  it.enh = 2;
  assert.equal(spentEnhanceScrap(it), 4 * 4 + 8 * 4);
  assert.equal(salvageYield(it).scrap, 24 + 24);
});

test('다시 뽑기 비용과 후보', () => {
  const it = createItem(createRng(4), { slot: 'weapon', rarity: 3, ilvl: 10 });
  it.rerollCount = 2;
  assert.deepEqual(rerollCost(it), { gold: 1440, dust: 4, glow: 0 });
  const leg = createItem(createRng(4), { slot: 'head', rarity: 4, ilvl: 10 });
  assert.equal(rerollCost(leg).glow, 1);
  const rng = createRng(8);
  for (let i = 0; i < 200; i++) {
    const c = rerollCandidates(rng, it, 1);
    assert.equal(c.length, 2);
    assert.notEqual(c[0].id, c[1].id);
    for (const a of c) {
      assert.ok(!it.affixes.some((x, idx) => idx !== 1 && x.id === a.id));
      assert.ok(AFFIXES[a.id].slots.includes('weapon'));
    }
  }
});

test('보정 장치: 3번 실패 뒤 4번째는 전설 또는 세트', () => {
  const rng = createRng(77);
  let pity = 0;
  for (let i = 0; i < 3; i++) {
    const r = rollClearReward(rng, 1, 0, pity);
    pity = r.pity;
    if (pity === 0) return; // 자연 발생이면 시나리오 불성립, 다른 시드로 아래에서 확인
  }
  const r = rollClearReward(rng, 1, 0, 3);
  assert.ok(r.item.rarity >= 4);
  assert.equal(r.pity, 0);
  assert.ok(r.item.ilvl === 4 || r.item.ilvl === 5);
});

test('보정 장치: pity 증가와 확정', () => {
  const rng = createRng(5);
  for (let i = 0; i < 300; i++) {
    const before = i % 5;
    const r = rollClearReward(rng, 2, 0, before);
    if (before >= 3) assert.ok(r.item.rarity >= 4 && r.pity === 0);
    else if (r.item.rarity >= 4) assert.equal(r.pity, 0);
    else assert.equal(r.pity, before + 1);
    assert.ok(r.item.rarity >= 3);
  }
});

test('qBonus는 Q에 더해진다', () => {
  const n = 30000;
  const a = createRng(31);
  const b = createRng(31);
  let legA = 0;
  let legB = 0;
  for (let i = 0; i < n; i++) {
    if (rollDrop(a, 'small', 1, 0, 0, null).rarity >= 4) legA++;
    if (rollDrop(b, 'small', 1, 0, 1.5, null).rarity >= 4) legB++;
  }
  assert.ok(legB > legA * 1.5);
  const c = createRng(31);
  let epicC = 0;
  for (let i = 0; i < n; i++) if (rollDrop(c, 'small', 1, 0, 1.5, null).rarity === 3) epicC++;
  assert.ok(Math.abs(epicC / n - 2.0 * 2.5 / (60 / 2.5 + 28 / 1.45 + 9.5 * 1.75 + 5 + 0.5 * 3.25 * 2)) < 0.01);
});

test('ilvl은 어떤 qBonus에서도 5T-4..5T, 보스와 완주는 5T-1..5T', () => {
  const rng = createRng(6);
  for (let T = 1; T <= 6; T++) {
    for (const qb of [0, 0.5, 1.5, 5]) {
      for (let i = 0; i < 100; i++) {
        const it = rollDrop(rng, 'small', T, 0, qb, null);
        assert.ok(it.ilvl >= 5 * T - 4 && it.ilvl <= 5 * T);
        const bs = rollDrop(rng, 'boss', T, 0, qb, null);
        assert.ok(bs.ilvl === 5 * T - 1 || bs.ilvl === 5 * T);
        assert.ok(bs.rarity >= 2);
        assert.ok(rollIlvl(rng, T, true) >= 5 * T - 1);
      }
    }
  }
});

test('전설: 슬롯에 맞는 고유 효과, 무기는 종류가 따라감', () => {
  const rng = createRng(13);
  const seen = new Set();
  for (let i = 0; i < 400; i++) {
    const it = rollLegendaryOrSet(rng, 20);
    assert.ok(it.rarity === 4 || it.rarity === 5);
    assert.equal(it.ilvl, 20);
    if (it.rarity === 4) {
      assert.equal(LEGENDARIES[it.uniqueId].slot, it.slot);
      assert.equal(it.weaponType, LEGENDARIES[it.uniqueId].weaponType);
      seen.add(it.uniqueId);
    } else {
      assert.ok(it.setId && SET_SLOTS.includes(it.slot));
    }
  }
  assert.equal(seen.size, 11);   // L11(허공 발판)까지 나온다(NEW_GEAR_DROP)
  assert.ok(!seen.has('L12') && !seen.has('L13'), '확장 장비는 EXPAND_GEAR_DROP이 꺼져 있으면 나오지 않는다');
});

test('기본 능력치와 이름과 id', () => {
  const it = createItem(createRng(1), { slot: 'weapon', weaponType: 'rifle', rarity: 2, ilvl: 10 });
  assert.equal(baseStatKind('weapon'), 'atk');
  assert.ok(Math.abs(baseStatValue(it) - 40 * 1.2) < 1e-9);
  it.enh = 5;
  assert.ok(Math.abs(baseStatValue(it) - 40 * 1.2 * 1.3) < 1e-9);
  assert.equal(itemName(it), '연사총');
  assert.match(newItemId(createRng(2)), /^i[0-9a-z]{8}$/);
  assert.equal(it.rerollIndex, null);
  assert.equal(it.locked, false);
});

test('rollDrop: 전설과 세트 가중치는 2.5배, 완주 보상 상자는 그대로', () => {
  const n = 20000;
  const expected = (q, minRarity, mult) => {
    const w = rarityWeights(q, minRarity, new Float64Array(6));
    w[4] *= mult; w[5] *= mult;
    return (w[4] + w[5]) / (w[0] + w[1] + w[2] + w[3] + w[4] + w[5]);
  };
  const top = (source, seed) => {
    const rng = createRng(seed);
    let c = 0;
    for (let i = 0; i < n; i++) if (rollDrop(rng, source, 1, 0, 0, null).rarity >= 4) c++;
    return c / n;
  };
  assert.ok(Math.abs(top('sealed', 5) - expected(3.0, 2, 2.5)) < 0.015);
  assert.ok(Math.abs(top('clear', 6) - expected(4.0, 3, 1)) < 0.015);
  assert.ok(expected(3.0, 2, 2.5) > expected(3.0, 2, 1) * 1.8);
});

// ---- 전용 세트 드롭 표(SET_SKILL_DESIGN 4.1, 6장 6단계) ----
const { setDropTable } = await import('../src/items.js');
const { SETS, NEW_GEAR_DROP, RARITY } = await import('../src/data.js');
const { CHARACTERS } = await import('../src/kits.js');

test('세트 드롭 표: 켜면 [storm, ash, 자기, 자기]이고 끄면 공용 세트만이다', () => {
  const own = { haram: 'guide', noeul: 'flash', garam: 'rover', narae: 'lane', yeoul: 'peddler', daon: 'queen' };
  for (const id of Object.keys(CHARACTERS)) {
    assert.deepEqual(setDropTable(id, true), ['storm', 'ash', own[id], own[id]], id);
    assert.deepEqual(setDropTable(id, false), ['storm', 'ash'], id);
  }
  // 노을 표에는 다른 인양사의 세트가 없다
  for (const s of setDropTable('noeul', true)) assert.ok(!SETS[s].skill || CHARACTERS.noeul.skills.includes(SETS[s].skill));
});

test('세트 드롭: 새 장비가 켜져 있으면 인양사를 넘겨도 같은 시드에서 장비 id, 부위, 옵션이 같고 setId만 다르다', () => {
  assert.equal(NEW_GEAR_DROP, true);
  let sets = 0;
  let own = 0;
  for (const seed of [1, 7, 42]) {
    const a = createRng(seed), b = createRng(seed);
    for (let i = 0; i < 300; i++) {
      const x = rollDrop(a, 'boss', 3, 0, 0, null);
      const y = rollDrop(b, 'boss', 3, 0, 0, { category: null, forceRarity: null, ilvl: null, weaponClass: null, charId: 'noeul' });
      assert.deepEqual({ ...y, setId: null }, { ...x, setId: null });
      if (y.setId) {
        sets++;
        assert.ok(!SETS[y.setId].skill || y.setId === 'flash', y.setId);   // 노을 굴림에 다른 인양사 세트는 없다
        if (y.setId === 'flash') own++;
      }
    }
  }
  assert.ok(sets > 0 && own > 0);
});

test('세트 드롭: 세트 고르기는 표 길이와 관계없이 난수를 한 번만 쓴다(장비 id, 부위, 옵션이 같고 setId만 달라질 수 있다)', () => {
  const a = createRng(9), b = createRng(9);
  a.pick(['storm', 'ash']);
  b.pick(['storm', 'ash', 'flash', 'flash']);
  assert.equal(a.next(), b.next());
  const x = createItem(createRng(5), { slot: 'head', rarity: RARITY.SET, ilvl: 10, charId: 'noeul' });
  const y = createItem(createRng(5), { slot: 'head', rarity: RARITY.SET, ilvl: 10 });
  assert.deepEqual({ ...x, setId: null }, { ...y, setId: null });
});

test('세트 드롭 표: 자기 세트가 여럿이어도 자기 세트가 절반이고 모두 들어간다', () => {
  // 표 만들기 규칙만 본다: 공용 세트를 자기 세트 수만큼, 자기 세트를 공용 세트 수만큼 되풀이한다
  const t = setDropTable('noeul', true);
  const own = t.filter((id) => SETS[id].skill);
  assert.equal(own.length * 2, t.length);
});

test('세트 드롭 표: 확장을 켜면 노을은 전용 세트 3개로 길이 12이고 자기 세트가 절반이다. 끄면 전과 같은 길이 4다', () => {
  const t = setDropTable('noeul', true, true);
  assert.equal(t.length, 12);
  assert.deepEqual([...new Set(t.filter((id) => SETS[id].skill))].sort(), ['chain', 'flash', 'turn']);
  assert.equal(t.filter((id) => SETS[id].skill).length, 6);
  assert.deepEqual(setDropTable('noeul', true, false), ['storm', 'ash', 'flash', 'flash']);
  assert.equal(setDropTable('haram', true, true).length, 12);
  assert.deepEqual(setDropTable('haram', true, false), ['storm', 'ash', 'guide', 'guide']);
  assert.equal(setDropTable('garam', true, true).length, 12);
  assert.equal(setDropTable('yeoul', true, true).length, 12);
  assert.equal(setDropTable('narae', true, true).length, 12);
  assert.equal(setDropTable('daon', true, true).length, 12);
});
