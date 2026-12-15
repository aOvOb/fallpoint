// 락스텝 시험(멀티플레이 설계 4.7). 가짜 전송로에 지연 50~200 ms, 흔들림, 2초 끊김, 순서 뒤바뀜을 넣고
// 두 클라이언트의 해시가 끝까지 같은지 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { netCoop, compareHashes } from './net_sim.js';
import { createLockstep, receiveTurn, turnsThisFrame, buffered, TURN_MS, DELAY_START } from '../src/lockstep.js';
import { createTurn } from '../src/netcode.js';
import { setDetMath } from '../src/mathx.js';

test('lockstep: 지연 50/200 ms, 흔들림 40 ms, 2초 끊김, 순서 뒤바뀜에서 2분 동안 해시가 같다', () => {
  const r = netCoop({ seed: 4, chars: ['haram', 'noeul'], latency: [50, 200], jitter: 40, reorder: true, outage: { client: 1, from: 20000, to: 22000 }, maxMs: 120000 });
  const c = compareHashes(r[0].hashes, r[1].hashes);
  assert.ok(c.n >= 100, `비교한 턴 ${c.n}`);
  assert.equal(c.first, -1, `어긋난 턴 ${c.first}`);
  setDetMath(false);
});

test('lockstep: 일반 원정 한 판을 끝까지(2인, 지연 80/150 ms) 해시가 같다', () => {
  const r = netCoop({ seed: 7, chars: ['garam', 'daon'], latency: [80, 150], jitter: 20, maxMs: 40 * 60 * 1000 });
  assert.ok(r[0].ended !== null && r[1].ended !== null, `끝남 ${r[0].ended} ${r[1].ended}`);
  assert.equal(r[0].ended, r[1].ended);
  const c = compareHashes(r[0].hashes, r[1].hashes);
  assert.ok(c.n > 300, `비교한 턴 ${c.n}`);
  assert.equal(c.first, -1, `어긋난 턴 ${c.first}`);
  setDetMath(false);
});

test('lockstep: 원정 도중 처음부터 다시 돌려 합류해도(새로 고침, 어긋남 다시 맞추기) 해시가 같다', () => {
  const r = netCoop({ seed: 5, chars: ['yeoul', 'garam'], latency: [60, 120], jitter: 20, maxMs: 150000, rejoinAt: { client: 1, at: 70000, corrupt: true } });
  assert.ok(r[1].replayed > 1500, `다시 돌린 턴 ${r[1].replayed}`);
  const c = compareHashes(r[0].hashes, r[1].hashes);
  assert.ok(c.n >= 120, `비교한 턴 ${c.n}`);
  assert.equal(c.first, -1, `어긋난 턴 ${c.first}`);
  setDetMath(false);
});

test('lockstep: 버퍼가 2턴 차야 시작하고, 비면 멈추고, 쌓이면 프레임당 4턴까지 따라잡는다', () => {
  const ls = createLockstep({}, 0, 0);
  const t = (no) => { const x = createTurn(1); x.no = no; return x; };
  receiveTurn(ls, t(0), 0);
  assert.equal(turnsThisFrame(ls, 16), 0);
  receiveTurn(ls, t(1), 33);
  assert.equal(buffered(ls), DELAY_START);
  assert.equal(turnsThisFrame(ls, TURN_MS), 1);
  for (let i = 2; i < 20; i++) receiveTurn(ls, t(i), 33 * i);
  receiveTurn(ls, t(25), 700);   // 순서가 뒤바뀐 턴은 번호가 이어질 때까지 기다린다
  ls.turns.delete(0);
  ls.next = 1;
  assert.equal(turnsThisFrame(ls, 16), 4);
});
