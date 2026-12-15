// 협동 세션(멀티플레이 설계 2장, 4.2). 대기실 메시지, 출격, 락스텝 재생, 입력 보내기, 해시 보내기를 맡는다.
// 화면(DOM, three.js)은 모른다. main이 frame()을 부르고 run을 그린다.
import { createInputState } from './state.js';
import { SLOTS } from './data.js';
import { newCoopRun } from './sim.js';
import { createFrame, mergeFrame, clearButtons, encodeInput, encodeHash, decodeTurn } from './netcode.js';
import { createLockstep, receiveTurn, turnsThisFrame, runTurn, replayTurns, TURN_MS } from './lockstep.js';
import { ERR, CLOSED } from './mproto.js';
import { createNet } from './net.js';

// 저장에서 출격 장비를 꺼낸다(멀티플레이 설계 2.2). 장착한 장비 객체를 그대로 싣는다.
export function loadoutFromSave(save, bot) {
  const equipped = {};
  for (const slot of SLOTS) {
    const id = save.equipped[slot];
    equipped[slot] = id ? save.stash.find((it) => it.id === id) || null : null;
  }
  return { charId: save.chars.selected, equipped, autoSalvage: save.settings.autoSalvage || 'off', bot: !!bot };
}

// opts: { url, ver, nick, save, scratchSave, bot, onRoom(room), onBegin(sess), onError(text, code), onClosed(text, why), onResync() }
export function createCoopSession(opts) {
  const pend = createFrame();
  let seq = 0;
  let sendAcc = 0;
  const sess = {
    state: 'connecting',     // connecting, lobby, run, closed
    code: '', seat: -1, token: '', room: null,
    run: null, ls: null, me: 0, begin: null, nicks: [],
    replaying: 0,            // 다시 받는 턴 수(0이면 아님)
    pendingTurns: [],
    net: null,
    lastError: '',
    hashLog: new Map(),      // 보낸 해시(턴 -> 해시). 시험 도구가 창끼리 비교한다
    resyncs: 0,
    create() { sess.wantCreate = true; sess.net.connect(); },
    join(code, token) { sess.wantJoin = { code, token: token || '' }; sess.net.connect(); },
    send(obj) { return sess.net.json(obj); },
    setLoadout(l) { sess.net.json({ t: 'loadout', data: l }); },
    ready(on) { sess.net.json({ t: 'ready', on: !!on }); },
    start() { sess.net.json({ t: 'start' }); },
    config(tier) { sess.net.json({ t: 'config', tier }); },
    away(on) { sess.net.json({ t: 'away', on: !!on }); },
    leave() { sess.net.json({ t: 'leave' }); sess.net.close(); sess.state = 'closed'; },
    // 이번 프레임의 내 입력(f)을 합쳐 두고, 30Hz로 보낸다. 받은 턴을 재생 규칙대로 돌린다. 돌린 턴 수를 돌려준다.
    frame(dtMs, f) {
      if (sess.state !== 'run' || sess.ls === null) return 0;
      mergeFrame(pend, f);
      sendAcc += dtMs;
      if (sendAcc >= TURN_MS) {
        sendAcc %= TURN_MS;
        sess.net.bin(encodeInput(seq++, pend));
        clearButtons(pend);
        pend.cmd = 0;
      }
      const ls = sess.ls;
      const k = turnsThisFrame(ls, dtMs);
      for (let i = 0; i < k; i++) runTurn(ls);
      for (let i = 0; i < ls.hashes.length; i += 2) {
        sess.net.bin(encodeHash(ls.hashes[i], ls.hashes[i + 1]));
        sess.hashLog.set(ls.hashes[i], ls.hashes[i + 1]);
      }
      ls.hashes.length = 0;
      return k;
    },
  };
  function beginRun(msg) {
    sess.begin = msg;
    sess.me = msg.me;
    sess.nicks = msg.nicks || [];
    const run = newCoopRun(msg.mode || 'normal', msg.tier || 1, msg.seed, createInputState(), msg.loadouts);
    sess.run = run;
    sess.ls = createLockstep(run, msg.me, msg.start || 0, opts.save || null, opts.scratchSave || null);
    run.me = msg.me;
    seq = 0;
    sendAcc = 0;
    sess.replaying = msg.replay || 0;
    sess.pendingTurns = [];
    sess.state = 'run';
    if (sess.replaying === 0 && opts.onBegin) opts.onBegin(sess);
  }
  function onBin(buf) {
    const t = decodeTurn(buf);
    if (t === null || sess.ls === null) return;
    if (sess.replaying > 0) {
      // 새로 고침 재접속, 다시 맞추기: 원정 시작부터의 턴을 모두 받은 뒤 한 번에 돌린다
      sess.pendingTurns.push(t);
      if (sess.pendingTurns.length >= sess.replaying) {
        replayTurns(sess.ls, sess.pendingTurns);
        sess.pendingTurns = [];
        sess.replaying = 0;
        if (opts.onBegin) opts.onBegin(sess);
      }
      return;
    }
    receiveTurn(sess.ls, t, performance.now());
  }
  function onJson(m) {
    if (m.t === 'joined') { sess.code = m.code; sess.seat = m.seat; sess.token = m.token; if (sess.state === 'connecting') sess.state = 'lobby'; }
    else if (m.t === 'room') { sess.room = m; if (opts.onRoom) opts.onRoom(m); }
    else if (m.t === 'begin') beginRun(m);
    else if (m.t === 'error') { sess.lastError = ERR[m.code] || m.code; if (opts.onError) opts.onError(sess.lastError, m.code); }
    else if (m.t === 'resync') { sess.resyncs++; if (opts.onResync) opts.onResync(m.turn); }
    else if (m.t === 'closed') { sess.state = 'closed'; if (opts.onClosed) opts.onClosed(CLOSED[m.why] || m.why, m.why); }
  }
  sess.net = createNet(opts.url, {
    onOpen() {
      if (sess.wantCreate) { sess.wantCreate = false; sess.net.json({ t: 'create', nick: opts.nick, ver: opts.ver }); }
      else if (sess.wantJoin) { const w = sess.wantJoin; sess.wantJoin = null; sess.net.json({ t: 'join', code: w.code, token: w.token, nick: opts.nick, ver: opts.ver }); }
    },
    onJson,
    onBin,
    onClose(code) {
      if (sess.state === 'closed') return;
      sess.state = 'closed';
      if (opts.onClosed) opts.onClosed('중계 서버와 연결이 끊겼습니다.', 'net:' + code);
    },
  });
  return sess;
}
