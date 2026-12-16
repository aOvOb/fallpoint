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

test('lockstep: 단계 단위로 돌려도 턴 단위로 돌린 것과 해시가 같고, 60Hz 프레임마다 한 단계씩 돌린다', async () => {
  const { newCoopRun } = await import('../src/sim.js');
  const { createInputState } = await import('../src/state.js');
  const { makeLoadout } = await import('./coop_run.js');
  const { hashRun } = await import('../src/statehash.js');
  const { runTurn, runStep, stepsThisFrame, STEP_MS } = await import('../src/lockstep.js');
  const loadouts = ['garam', 'narae'].map((c) => makeLoadout(c, false).loadout);
  const mk = () => {
    const run = newCoopRun('normal', 1, 11, createInputState(), loadouts);
    const ls = createLockstep(run, 0, 0, null, null);
    ls.all = [];
    for (let i = 0; i < 90; i++) {
      const t = createTurn(2);
      t.no = i;
      t.frames[0].mx = i % 7 === 0 ? 100 : 0;
      t.frames[1].my = -80;
      t.frames[1].btn = i % 20 === 0 ? 1 : 0;
      ls.all.push(t);
    }
    return ls;
  };
  const a = mk();
  for (const t of a.all) receiveTurn(a, t, 0);
  for (let i = 0; i < 90; i++) runTurn(a);
  const b = mk();
  // 60fps(16.67ms)로 프레임을 돌린다. 버퍼가 충분하면 프레임마다 정확히 한 단계, 한 프레임에 두 단계 이상 몰아 돌리지 않는다.
  let frames = 0;
  let maxK = 0;
  let fed = 2;
  for (let i = 0; i < fed; i++) receiveTurn(b, b.all[i], 0);
  while (b.next < 90 && frames < 400) {
    if (frames % 2 === 0 && fed < 90) receiveTurn(b, b.all[fed++], frames * STEP_MS);   // 턴은 33ms마다 한 개씩 온다
    const k = stepsThisFrame(b, STEP_MS);
    if (k > maxK) maxK = k;
    for (let i = 0; i < k; i++) runStep(b);
    frames++;
  }
  assert.equal(maxK, 1, `프레임당 최대 단계 ${maxK}`);
  assert.equal(b.stalls, 0);
  assert.equal(b.next, 90);
  assert.equal(hashRun(b.run), hashRun(a.run));
  assert.deepEqual(b.hashes, a.hashes);
  setDetMath(false);
});

test('lockstep: 사람 자리의 카드는 턴에 실린 고르기 명령으로 닫히고, 열려 있는 동안에도 턴과 시간이 계속 간다', async () => {
  const { newCoopRun } = await import('../src/sim.js');
  const { createInputState, usePlayer } = await import('../src/state.js');
  const { makeLoadout } = await import('./coop_run.js');
  const { runTurn } = await import('../src/lockstep.js');
  const loadouts = ['haram', 'yeoul'].map((c) => makeLoadout(c, false).loadout);   // 둘 다 사람(봇이 아님)
  const run = newCoopRun('normal', 1, 13, createInputState(), loadouts);
  const ls = createLockstep(run, 0, 0, null, null);
  const PICK_AT = 60;   // 카드가 열린 지 한참 뒤(2초)에 명령이 실려 온다
  for (let i = 0; i < 150; i++) {
    const t = createTurn(2);
    t.no = i;
    if (i === PICK_AT) t.frames[0].cmd = 2;
    receiveTurn(ls, t, 0);
  }
  usePlayer(run, 0);
  run.players[0].pendingPicks = 1;
  run.players[1].pendingPicks = 1;
  let openAt = -1;
  let closedAt = -1;
  const timeAtOpen = [];
  for (let i = 0; i < 150; i++) {
    runTurn(ls);
    const open = run.players[0].choice.open;
    if (open && openAt < 0) openAt = i;
    if (open) timeAtOpen.push(run.runTime);
    if (!open && openAt >= 0 && closedAt < 0) closedAt = i;
  }
  assert.ok(openAt >= 0 && openAt < 3, `카드가 바로 열렸다 ${openAt}`);
  assert.equal(closedAt, PICK_AT, `명령이 실린 턴에 닫혔다 ${closedAt}`);
  assert.equal(run.players[0].pickCount, 1);
  assert.ok(timeAtOpen[timeAtOpen.length - 1] > timeAtOpen[0] + 1.5, '카드가 열린 동안에도 시간이 흘렀다');
  assert.equal(ls.next, 150, '턴이 끝까지 갔다');
  assert.equal(run.players[1].pickCount, 0, '둘째 사람 자리는 아직 안 골랐고 15초 제한 전이다');
  assert.equal(run.players[1].choice.open, true);
  setDetMath(false);
});
