// 협동 세션(멀티플레이 설계 2장, 4.2). 대기실 메시지, 출격, 락스텝 재생, 입력 보내기, 해시 보내기를 맡는다.
// 화면(DOM, three.js)은 모른다. main이 frame()을 부르고 run을 그린다.
import { createInputState, clearFx } from './state.js';
import { SLOTS } from './data.js';
import { CHARACTERS } from './kits.js';
import { weaponSlots, charClassOf } from './wclass.js';
import { newCoopRun } from './sim.js';
import { createFrame, mergeFrame, clearButtons, encodeInput, encodeHash, decodeTurn } from './netcode.js';
import { createLockstep, receiveTurn, stepsThisFrame, runStep, runTurn, TURN_MS, STEP_MS } from './lockstep.js';
import { ERR, CLOSED } from './mproto.js';
import { createNet } from './net.js';

// 저장에서 출격 장비를 꺼낸다(멀티플레이 설계 2.2). 장착한 장비 객체를 그대로 싣는다.
// charId는 대기실에서 고른 인양사다(없으면 허브에서 고른 인양사). 무기는 그 인양사 계열에 낀 것을 싣는다.
export function loadoutFromSave(save, bot, charId) {
  const cid = charId && CHARACTERS[charId] ? charId : save.chars.selected;
  const equipped = {};
  for (const slot of SLOTS) {
    const id = slot === 'weapon' && cid !== save.chars.selected ? weaponSlots(save)[charClassOf(cid)] : save.equipped[slot];
    equipped[slot] = id ? save.stash.find((it) => it.id === id) || null : null;
  }
  return { charId: cid, equipped, autoSalvage: save.settings.autoSalvage || 'off', bot: !!bot };
}

// opts: { url, ver, nick, save, scratchSave, bot, onRoom(room), onBegin(sess), onError(text, code), onClosed(text, why),
//         onJoined(code, token), onResync(turn), onReplay(done, total), onReconnecting(), setupRun(run) }
// 끊김 대응(멀티플레이 설계 1.4, 1.5, 5장 5단계):
// - 원정 중 연결이 끊기면 2초마다 같은 자리 토큰으로 다시 붙는다(최대 5분). 서버는 원정 시작부터의 턴 기록을 다시 보낸다.
// - 새로 고침 뒤에는 main이 저장해 둔 방 코드와 자리 토큰으로 join(code, token)을 부른다. 처리는 같다.
// - 어긋남(resync)을 받으면 턴 기록을 다시 달라고 하고 원정을 처음부터 다시 돌린다.
// - 다시 돌리는 동안에는 프레임마다 시간 예산(REPLAY_BUDGET_MS)만큼만 돌려 화면이 멈추지 않게 하고, 내 저장에는 쓰지 않는다.
const REPLAY_BUDGET_MS = 24;
const INTERP_JUMP2 = 9;   // 한 단계에 3 m 넘게 움직이면(새 스테이지, 순간 이동) 보간하지 않는다
const RECONNECT_MS = 2000;
const RECONNECT_FOR_MS = 5 * 60 * 1000;

export function createCoopSession(opts) {
  const pend = createFrame();
  let seq = 0;
  let sendAcc = 0;
  let reconnectUntil = 0;
  let reconnectTimer = 0;
  const sess = {
    state: 'connecting',     // connecting, lobby, run, reconnecting, closed
    code: '', seat: -1, token: '', room: null,
    run: null, ls: null, me: 0, begin: null, nicks: [],
    replayTarget: 0,         // 이 턴 번호까지 빨리 돌린다(다시 돌리기). 0이면 아님
    rejoined: false,         // 지금 run은 다시 돌리기로 만든 것이다
    net: null,
    lastError: '',
    hashLog: new Map(),      // 보낸 해시(턴 -> 해시). 시험 도구가 창끼리 비교한다
    resyncs: 0,
    hashMute: false,
    reconnects: 0,
    // 화면 보간용: 내 자리가 마지막 단계 직전에 있던 위치. 시뮬레이션은 읽지 않는다.
    prevX: 0, prevY: 0, prevZ: 0, prevOk: false,
    // 화면이 그릴 때 내 위치를 prev와 지금 사이 어디에 둘지(0~1). 보간하지 않을 때는 -1.
    // 시뮬레이션은 1/60초 단계로만 움직이는데 프레임은 그 박자와 어긋나서, 그대로 그리면 한 프레임은 두 단계만큼, 다음은 0단계만큼 움직여 보인다.
    // 한 단계 늦은 위치를 쌓인 시간(ls.acc)만큼 지난 것으로 그리면 프레임 시간이 흔들려도 움직임이 고르다.
    interpAlpha() {
      if (!sess.prevOk || sess.ls === null || sess.run === null) return -1;
      const p = sess.run.players[sess.me];
      const dx = p.x - sess.prevX;
      const dy = p.y - sess.prevY;
      const dz = p.z - sess.prevZ;
      if (dx * dx + dy * dy + dz * dz > INTERP_JUMP2) return -1;
      if (!sess.ls.started) return 1;   // 버퍼가 비어 멈춘 동안은 지금 위치에 선다(뒤로 물러나 보이지 않게)
      const a = sess.ls.acc / STEP_MS;
      return a < 0 ? 0 : a > 1 ? 1 : a;
    },
    get replaying() { return sess.ls !== null && sess.ls.next < sess.replayTarget; },
    create() { sess.wantCreate = true; sess.net.connect(); },
    join(code, token) { sess.code = code; sess.token = token || ''; sess.wantJoin = { code, token: token || '' }; sess.net.connect(); },
    send(obj) { return sess.net.json(obj); },
    setLoadout(l) { sess.net.json({ t: 'loadout', data: l }); },
    ready(on) { sess.net.json({ t: 'ready', on: !!on }); },
    start() { sess.net.json({ t: 'start' }); },
    config(tier) { sess.net.json({ t: 'config', tier }); },
    away(on) { sess.net.json({ t: 'away', on: !!on }); },
    leave() {
      clearTimeout(reconnectTimer);
      sess.net.json({ t: 'leave' });
      sess.net.close();
      sess.state = 'closed';
    },
    // 이번 프레임의 내 입력(f)을 합쳐 두고, 30Hz로 보낸다. 받은 턴을 재생 규칙대로 돌린다. 돌린 시뮬레이션 단계 수(턴 하나가 두 단계)를 돌려준다.
    // 다시 돌리는 중이면 입력을 보내지 않고 시간 예산만큼 빨리 돌린다(0으로 돌려준다).
    frame(dtMs, f) {
      if (sess.ls === null || (sess.state !== 'run' && sess.state !== 'reconnecting')) return 0;
      const ls = sess.ls;
      if (sess.replayTarget > 0) { pumpReplay(); return 0; }
      if (sess.state === 'run') {
        mergeFrame(pend, f);
        sendAcc += dtMs;
        if (sendAcc >= TURN_MS) {
          sendAcc %= TURN_MS;
          sess.net.bin(encodeInput(seq++, pend));
          clearButtons(pend);
          pend.cmd = 0;
        }
      }
      const k = stepsThisFrame(ls, dtMs);
      for (let i = 0; i < k; i++) {
        if (i === k - 1) { const p = sess.run.players[sess.me]; sess.prevX = p.x; sess.prevY = p.y; sess.prevZ = p.z; sess.prevOk = true; }
        runStep(ls);
      }
      for (let i = 0; i < ls.hashes.length; i += 2) {
        if (!sess.hashMute) sess.net.bin(encodeHash(ls.hashes[i], ls.hashes[i + 1]));
        sess.hashLog.set(ls.hashes[i], ls.hashes[i + 1]);
      }
      ls.hashes.length = 0;
      return k;
    },
  };
  // 다시 돌리기: 받은 턴을 시간 예산 안에서 차례로 돌린다. 끝나면 내 저장을 다시 붙이고 onBegin을 부른다.
  function pumpReplay() {
    const ls = sess.ls;
    const t0 = performance.now();
    while (ls.next < sess.replayTarget && ls.turns.has(ls.next)) {
      runTurn(ls);
      if ((ls.next & 15) === 0) { clearFx(sess.run); if (performance.now() - t0 > REPLAY_BUDGET_MS) break; }
    }
    ls.hashes.length = 0;   // 지난 턴의 해시는 보내지 않는다
    if (opts.onReplay) opts.onReplay(ls.next, sess.replayTarget);
    if (ls.next < sess.replayTarget) return;
    // 다 돌렸다. 그동안 쌓인 내 자리의 정산 값은 이미 저장에 들어간 것이므로 버린다
    sess.replayTarget = 0;
    clearFx(sess.run);
    const me = sess.run.players[sess.me];
    const loot = me.loot;
    loot.gold = 0; loot.scrap = 0; loot.dust = 0; loot.shard = 0; loot.glow = 0;
    me.saveDirty = false;
    ls.save = opts.save || null;
    ls.settled = false;
    ls.started = false;
    ls.acc = 0;
    sess.away(false);
    if (opts.onBegin) opts.onBegin(sess);
  }
  function beginRun(msg) {
    sess.begin = msg;
    sess.me = msg.me;
    sess.nicks = msg.nicks || [];
    const run = newCoopRun(msg.mode || 'normal', msg.tier || 1, msg.seed, createInputState(), msg.loadouts);
    if (opts.setupRun) opts.setupRun(run);   // 다시 돌리기 전에 해야 하는 설정(시험용 무적 등)
    sess.run = run;
    const replay = msg.replay || 0;
    // 다시 돌리는 동안에는 내 자리도 빈 저장에 정산한다(이미 저장에 들어간 깊이를 두 번 쓰지 않는다)
    sess.ls = createLockstep(run, msg.me, msg.start || 0, replay > 0 ? null : opts.save || null, opts.scratchSave || null);
    run.me = msg.me;
    seq = 0;
    sendAcc = 0;
    sess.replayTarget = replay;
    sess.rejoined = replay > 0;
    sess.hashMute = false;
    if (replay > 0) sess.hashLog = new Map();   // 해시 기록은 지금 run의 것만 둔다(다시 돌린 앞부분은 보내지 않는다)
    sess.state = 'run';
    sess.prevOk = false;
    if (replay > 0) sess.away(true);
    else if (opts.onBegin) opts.onBegin(sess);
  }
  function onBin(buf) {
    const t = decodeTurn(buf);
    if (t === null || sess.ls === null) return;
    receiveTurn(sess.ls, t, performance.now());
  }
  function onJson(m) {
    if (m.t === 'joined') {
      sess.code = m.code; sess.seat = m.seat; sess.token = m.token;
      if (sess.state === 'connecting') sess.state = 'lobby';
      if (opts.onJoined) opts.onJoined(m.code, m.token);
    } else if (m.t === 'room') { sess.room = m; if (opts.onRoom) opts.onRoom(m); }
    else if (m.t === 'begin') beginRun(m);
    else if (m.t === 'error') {
      sess.lastError = ERR[m.code] || m.code;
      if (sess.state === 'reconnecting') { stopReconnect(); closeWith(sess.lastError, m.code); return; }
      if (opts.onError) opts.onError(sess.lastError, m.code);
    } else if (m.t === 'resync') {
      sess.resyncs++;
      sess.hashMute = true;   // 새 기록으로 다시 돌릴 때까지 해시를 보내지 않는다
      if (opts.onResync) opts.onResync(m.turn);
      sess.net.json({ t: 'replay' });
    } else if (m.t === 'closed') { stopReconnect(); closeWith(CLOSED[m.why] || m.why, m.why); }
  }
  function closeWith(text, why) {
    sess.state = 'closed';
    sess.net.close();
    if (opts.onClosed) opts.onClosed(text, why);
  }
  function stopReconnect() { clearTimeout(reconnectTimer); reconnectUntil = 0; }
  function tryReconnect() {
    if (sess.state !== 'reconnecting') return;
    if (performance.now() > reconnectUntil) { closeWith('중계 서버에 다시 붙지 못했습니다.', 'net:gone'); return; }
    sess.reconnects++;
    sess.wantJoin = { code: sess.code, token: sess.token };
    sess.net.connect();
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
      // 원정 중에 끊기면 같은 자리로 다시 붙어 본다
      if ((sess.state === 'run' || sess.state === 'reconnecting') && sess.token) {
        if (sess.state === 'run') {
          sess.state = 'reconnecting';
          reconnectUntil = performance.now() + RECONNECT_FOR_MS;
          if (opts.onReconnecting) opts.onReconnecting();
        }
        reconnectTimer = setTimeout(tryReconnect, RECONNECT_MS);
        return;
      }
      sess.state = 'closed';
      if (opts.onClosed) opts.onClosed('중계 서버와 연결이 끊겼습니다.', 'net:' + code);
    },
  });
  return sess;
}
