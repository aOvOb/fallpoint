// 가짜 전송로 위의 협동 한 판(멀티플레이 설계 4.7 lockstep 시험). 시계는 가짜 밀리초다.
// 클라이언트마다 자기 시뮬레이션과 봇을 돌린다. 봇은 자기 자리만 조종하고 입력은 전송로를 거쳐 중계 모델로 간다.
// 지연(ms), 흔들림(ms), 끊김 구간, 순서 뒤바뀜을 넣는다. 끝나면 클라이언트별 해시 기록을 돌려준다.
import { createInputState, clearFx, usePlayer } from '../src/state.js';
import { SIM_DT } from '../src/constants.js';
import { newCoopRun } from '../src/sim.js';
import { autopilotStep, createBotState } from '../src/autopilot.js';
import { syncChests } from '../src/coop.js';
import { createRng } from '../src/rng.js';
import { createFrame, frameFromInput, mergeFrame, clearButtons, copyFrame, quantYaw, yawOf } from '../src/netcode.js';
import { createLockstep, receiveTurn, stepsThisFrame, runStep, runTurn, TURN_MS, CMD_CONTINUE } from '../src/lockstep.js';
import { createRelayModel, relayInput, relayTick } from './relay_model.js';
import { makeLoadout } from './coop_run.js';
import { createDefaultSave } from '../src/save.js';

const LOOK_RAD_PER_PX = 0.005;

// opts: { seed, chars, latency: [ms...] 클라이언트별 편도 지연, jitter, outage: { client, from, to }(ms, 그 사이 양방향 끊김),
//         reorder(참이면 흔들림으로 순서가 뒤바뀔 수 있다), maxMs(가짜 시간 상한), fps(클라이언트 프레임 수),
//         rejoinAt({ client, at(ms), corrupt }이면 그때 그 클라이언트가 원정을 처음부터 다시 돌려 합류한다),
//         probe(참이면 내 입력을 보낸 때부터 그 입력이 든 턴을 돌릴 때까지의 시간을 잰다. 결과의 inLat) }
export function netCoop(opts) {
  const n = opts.chars.length;
  const loadouts = opts.chars.map((c) => makeLoadout(c, false).loadout);
  const rng = createRng(opts.seed * 977 + 13);
  const relay = createRelayModel(n);
  const clients = [];
  for (let i = 0; i < n; i++) {
    const run = newCoopRun('normal', 1, opts.seed, createInputState(), loadouts);
    if (opts.god) run.debug.god = true;
    clients.push({
      i, run, ls: createLockstep(run, i, 0, null, createDefaultSave), bot: createBotState(), input: createInputState(),
      pend: createFrame(), tmp: createFrame(), seq: 0, sentAt: new Map(), latSum: 0, latN: 0, sendAcc: 0, frameAcc: 0, hashes: new Map(),
      lat: opts.latency[i % opts.latency.length], lastDown: 0, lastUp: 0, result: 0,
    });
  }
  const events = [];   // { t, kind: 'up'|'down', client, payload }
  const push = (e) => { events.push(e); };
  const fps = opts.fps || 60;
  const frameMs = 1000 / fps;
  const jitter = opts.jitter || 0;
  const down = (c, t) => opts.outage && opts.outage.client === c.i && t >= opts.outage.from && t < opts.outage.to;
  const delayOf = (c, now, last) => {
    let d = c.lat + (jitter > 0 ? rng.next() * jitter : 0);
    let at = now + d;
    // TCP처럼 순서를 지키려면 앞의 메시지보다 먼저 도착하지 않게 한다. reorder면 뒤바뀌어도 둔다.
    if (!opts.reorder && at < last) at = last;
    return at;
  };
  let now = 0;
  let relayAcc = 0;
  const maxMs = opts.maxMs || 30 * 60 * 1000;
  let done = 0;
  while (now < maxMs && done < n) {
    now += frameMs / 2;   // 가짜 시계를 프레임 반 단위로 민다
    // 중계 서버 박자
    relayAcc += frameMs / 2;
    while (relayAcc >= TURN_MS) {
      relayAcc -= TURN_MS;
      if (opts.probe) for (let i = 0; i < n; i++) relay.seats[i].probeTurnSeq = relay.seats[i].probeSeq;
      const t = relayTick(relay);
      if (opts.probe) t.probe = relay.seats.map((s) => (s.probeTurnSeq === s.lastProbe ? -1 : (s.lastProbe = s.probeTurnSeq)));
      for (const c of clients) {
        if (c.ls.ended !== null) continue;
        let at = delayOf(c, now, c.lastDown);
        if (down(c, now)) at = Math.max(at, opts.outage.to + c.lat);   // 끊긴 동안 받은 것은 끊김이 끝난 뒤 한꺼번에 온다
        c.lastDown = Math.max(c.lastDown, at);
        push({ t: at, kind: 'down', client: c, payload: t });
      }
    }
    // 도착한 메시지 처리
    events.sort((a, b) => a.t - b.t);
    while (events.length > 0 && events[0].t <= now) {
      const e = events.shift();
      if (e.kind === 'down') receiveTurn(e.client.ls, e.payload, e.t);
      else { relayInput(relay, e.client.i, e.payload.seq, e.payload.f); if (opts.probe) relay.seats[e.client.i].probeSeq = e.payload.seq; }
    }
    // 클라이언트 프레임
    for (const c of clients) {
      c.frameAcc += frameMs / 2;
      if (c.frameAcc < frameMs) continue;
      c.frameAcc -= frameMs;
      if (c.ls.ended !== null) continue;
      // 새로 고침 재접속, 어긋남 다시 맞추기(5단계): 원정을 처음부터 다시 만들고 중계 서버의 턴 기록을 모두 돌린 뒤 이어서 한다
      if (opts.rejoinAt && opts.rejoinAt.client === c.i && !c.rejoined && now >= opts.rejoinAt.at) {
        c.rejoined = true;
        if (opts.rejoinAt.corrupt) c.run.players[c.i].hp -= 1;   // 어긋남을 일부러 만든다(다시 맞춘 뒤에는 사라져야 한다)
        const run2 = newCoopRun('normal', 1, opts.seed, createInputState(), loadouts);
        if (opts.god) run2.debug.god = true;
        const ls2 = createLockstep(run2, c.i, 0, null, createDefaultSave);
        for (const t of relay.log) receiveTurn(ls2, t, now);
        const target = relay.log.length;
        while (ls2.next < target) { runTurn(ls2); if ((ls2.next & 15) === 0) clearFx(run2); }
        clearFx(run2);
        ls2.hashes.length = 0;
        ls2.started = false;
        c.run = run2;
        c.ls = ls2;
        c.bot = createBotState();
        c.replayed = target;
      }
      const run = c.run;
      // 내 봇이 내 입력을 정한다(시뮬레이션 상태는 바꾸지 않는다. 상자 열림 표시는 시뮬레이션이 매 단계 다시 맞춘다)
      usePlayer(run, c.i);
      syncChests(run, c.i);
      const me = run.player;
      if (run.outcome === null && !me.choice.open) autopilotStep(run, c.input, SIM_DT, c.bot);
      usePlayer(run, 0);
      const yaw = me.camera.yaw - c.input.lookDX * LOOK_RAD_PER_PX;
      c.input.lookDX = 0; c.input.lookDY = 0;
      let cmd = 0;
      if (me.choice.open) cmd = 1;                      // 카드는 첫 장을 고른다
      if (run.outcome === 'stageResult') cmd = CMD_CONTINUE;
      frameFromInput(c.tmp, c.input, yaw, me.camera.pitch, cmd);
      mergeFrame(c.pend, c.tmp);
      c.input.jump = false; c.input.dash = false; c.input.skillA = false; c.input.skillB = false; c.input.skillC = false; c.input.interact = false;
      c.input.castModes.fill(0);
      c.sendAcc += frameMs;
      if (c.sendAcc >= TURN_MS) {
        c.sendAcc -= TURN_MS;
        const f = copyFrame(createFrame(), c.pend);
        clearButtons(c.pend);
        if (!down(c, now)) {
          const at = delayOf(c, now, c.lastUp);
          c.lastUp = Math.max(c.lastUp, at);
          if (opts.probe) c.sentAt.set(c.seq, now);
          push({ t: at, kind: 'up', client: c, payload: { seq: c.seq++, f } });
        } else c.seq++;
      }
      const k = stepsThisFrame(c.ls, frameMs);
      for (let j = 0; j < k; j++) {
        const tt = opts.probe && c.ls.half === 0 ? c.ls.turns.get(c.ls.next) : null;
        runStep(c.ls);
        if (tt && tt.probe && tt.probe[c.i] >= 0 && c.sentAt.has(tt.probe[c.i])) { c.latSum += now - c.sentAt.get(tt.probe[c.i]); c.latN++; }
      }
      clearFx(run);
      for (let j = 0; j < c.ls.hashes.length; j += 2) c.hashes.set(c.ls.hashes[j], c.ls.hashes[j + 1]);
      c.ls.hashes.length = 0;
      if (c.ls.ended !== null) done++;
    }
  }
  return clients.map((c) => ({ replayed: c.replayed || 0, run: c.run, inLat: c.latN ? c.latSum / c.latN : 0, delay: c.ls.delay, hashes: c.hashes, ended: c.ls.ended, depth: c.run.depth, next: c.ls.next, stalls: c.ls.stalls, outcome: c.run.outcome }));
}

// 두 클라이언트의 해시 기록에서 같은 턴의 값이 다른 첫 턴(없으면 -1)과 비교한 턴 수
export function compareHashes(a, b) {
  let n = 0;
  let first = -1;
  const keys = [...a.keys()].sort((x, y) => x - y);
  for (const k of keys) {
    if (!b.has(k)) continue;
    n++;
    if (a.get(k) !== b.get(k) && first < 0) first = k;
  }
  return { n, first };
}

export { quantYaw, yawOf };
