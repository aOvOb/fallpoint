// 다인 상태 구조(멀티플레이 설계 4.1, 5장 1단계). 자리 칸의 전달 접근자, usePlayer, 주인 자리 필드, 풀 크기.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRunState, createInputState, usePlayer, SEAT_FIELDS, cardSeed } from '../src/state.js';
import { PLAYER_SHOT_CAP, STRIKE_CAP, ZONE_CAP, DEPLOY_CAP, DROP_CAP } from '../src/constants.js';
import { setDetMath, detMath, msin, mcos, matan2, mpow, mhypot } from '../src/mathx.js';

test('players: 솔로는 자리 하나, run.player는 players[0]', () => {
  const input = createInputState();
  const run = createRunState({ tier: 1, seed: 7, input, mode: null });
  assert.equal(run.players.length, 1);
  assert.equal(run.playerCount, 1);
  assert.equal(run.player, run.players[0]);
  assert.equal(run.input, input);
  assert.equal(run.me, 0);
  assert.equal(run.playerShots.length, PLAYER_SHOT_CAP);
  assert.equal(run.drops.length, DROP_CAP);
});

test('players: 자리 칸은 문맥 플레이어의 칸을 읽고 쓴다', () => {
  const run = createRunState({ tier: 1, seed: 7, input: createInputState(), mode: null, playerCount: 3, charIds: ['haram', 'noeul', 'daon'] });
  assert.equal(run.players.length, 3);
  run.flux = 50;
  usePlayer(run, 2);
  assert.equal(run.flux, 0);
  assert.equal(run.charId, 'daon');
  run.flux = 7;
  run.bagSecured.push({ id: 'x' });
  usePlayer(run, 0);
  assert.equal(run.flux, 50);
  assert.equal(run.bagSecured.length, 0);
  assert.equal(run.players[2].flux, 7);
  assert.equal(run.players[2].bagSecured.length, 1);
  for (const f of SEAT_FIELDS) assert.ok(f in run.players[1], f);
  assert.notEqual(run.players[0].nav, run.players[1].nav);
  assert.notEqual(run.players[1].input, run.players[2].input);
});

test('players: 풀 크기는 인원수에 비례한다(드롭은 32 + 16 x (n - 1))', () => {
  const run = createRunState({ tier: 1, seed: 1, input: createInputState(), mode: null, playerCount: 4 });
  assert.equal(run.playerShots.length, PLAYER_SHOT_CAP * 4);
  assert.equal(run.strikes.length, STRIKE_CAP * 4);
  assert.equal(run.zones.length, ZONE_CAP * 4);
  assert.equal(run.deploys.length, DEPLOY_CAP * 4);
  assert.equal(run.drops.length, DROP_CAP + 48);
  assert.equal(run.players[3].seat, 3);
  for (const o of [run.playerShots[0], run.strikes[0], run.zones[0], run.deploys[0], run.drops[0]]) assert.equal(o.seat, 0);
  assert.equal(run.enemies[0].burnSeat, 0);
  assert.equal(run.enemies[0].tgt, 0);
});

test('players: 자리 0의 카드 난수 시드는 예전 식 그대로, 다른 자리는 다르다', () => {
  assert.equal(cardSeed(123, 0), (123 ^ 0x5bd1e995) | 0);
  assert.notEqual(cardSeed(123, 1), cardSeed(123, 0));
  assert.notEqual(cardSeed(123, 2), cardSeed(123, 1));
});

test('mathx: 전환 값에 따라 Math와 dmath를 고른다(node에서는 비트가 같다)', () => {
  assert.equal(detMath(), false);
  const xs = [0.1, 1.3, -2.7, 10.5];
  const before = xs.map((x) => [msin(x), mcos(x), matan2(x, 0.7), mhypot(x, 2), mhypot(x, 2, 3)]);
  setDetMath(true);
  try {
    assert.equal(detMath(), true);
    const after = xs.map((x) => [msin(x), mcos(x), matan2(x, 0.7), mhypot(x, 2), mhypot(x, 2, 3)]);
    assert.deepEqual(after, before);
    assert.ok(Math.abs(mpow(1.15, 3) - 1.520875) < 1e-12);
    assert.equal(mpow(2, 10), 1024);
  } finally {
    setDetMath(false);
  }
});

// 속성이 많은 객체가 V8의 느린 딕셔너리 모드로 바뀌면 솔로 실행 시간이 크게 는다(state.createPlayer 주석).
test('players: 플레이어와 run 객체가 빠른 속성 모드다', () => {
  const url = new URL('../src/state.js', import.meta.url).href;
  const code = `import(${JSON.stringify(url)}).then((st) => {
    const run = st.createRunState({ tier: 1, seed: 1, input: st.createInputState(), mode: null, playerCount: 2 });
    console.log(JSON.stringify([%HasFastProperties(st.createPlayer()), %HasFastProperties(run), %HasFastProperties(run.players[1])]));
  });`;
  const out = execFileSync(process.execPath, ['--allow-natives-syntax', '--input-type=module', '-e', code], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(out.trim()), [true, true, true]);
});
