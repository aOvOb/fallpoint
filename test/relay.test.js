// 중계 서버 시험(멀티플레이 설계 1.7~1.9, 4.7). server/relay.mjs를 임시 포트에 띄우고 node의 WebSocket 클라이언트로 붙는다.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { createRelay, acceptKey } from '../server/relay.mjs';
import { createFrame, encodeInput, encodeHash, decodeTurn, EV, BTN } from '../src/netcode.js';
import { makeCode, isCode, cleanNick, normalizeCode, hashVerdict, versionOk, CODE_CHARS } from '../src/mproto.js';

const relays = [];
after(async () => { for (const r of relays) await r.close(); });

async function startRelay(opts) {
  const r = createRelay(Object.assign({ tickHz: 120 }, opts));
  relays.push(r);
  await new Promise((ok) => r.server.listen(0, '127.0.0.1', ok));
  r.url = `ws://127.0.0.1:${r.server.address().port}/mp/ws`;
  r.port = r.server.address().port;
  return r;
}

// 받은 메시지를 줄 세워 두고 조건에 맞는 것을 기다리는 클라이언트
function client(url, headers) {
  const ws = new WebSocket(url, headers ? { headers } : undefined);
  ws.binaryType = 'arraybuffer';
  const c = { ws, msgs: [], turns: [], waiters: [], closed: false };
  const poke = () => { for (const w of c.waiters.slice()) w(); };
  ws.onmessage = (e) => {
    if (typeof e.data === 'string') c.msgs.push(JSON.parse(e.data));
    else c.turns.push(decodeTurn(e.data));
    poke();
  };
  ws.onclose = () => { c.closed = true; poke(); };
  c.open = () => new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  c.send = (o) => ws.send(JSON.stringify(o));
  c.until = (pred, ms = 3000) => new Promise((ok, no) => {
    const check = () => {
      const v = pred(c);
      if (v) { c.waiters.splice(c.waiters.indexOf(check), 1); clearTimeout(tm); ok(v); }
    };
    const tm = setTimeout(() => { c.waiters.splice(c.waiters.indexOf(check), 1); no(new Error('시간 초과')); }, ms);
    c.waiters.push(check);
    check();
  });
  c.msg = (t, ms) => c.until((x) => x.msgs.find((m) => m.t === t), ms);
  c.take = (t, ms) => c.until((x) => { const i = x.msgs.findIndex((m) => m.t === t); return i >= 0 ? x.msgs.splice(i, 1)[0] : null; }, ms);
  return c;
}

const loadout = (charId) => ({ charId, equipped: {}, autoSalvage: 'off' });

async function lobby(r, n, ver = 'v1') {
  const cs = [];
  const a = client(r.url);
  await a.open();
  a.send({ t: 'create', nick: '방장', ver });
  const j = await a.take('joined');
  cs.push(a);
  for (let i = 1; i < n; i++) {
    const b = client(r.url);
    await b.open();
    b.send({ t: 'join', code: j.code, nick: '동료' + i, ver });
    await b.take('joined');
    cs.push(b);
  }
  return { cs, code: j.code, token: j.token };
}

async function startRun(cs) {
  cs.forEach((c, i) => { c.send({ t: 'loadout', data: loadout(i ? 'noeul' : 'haram') }); if (i) c.send({ t: 'ready', on: true }); });
  await cs[0].until((c) => c.msgs.some((m) => m.t === 'room' && m.seats.length === cs.length && m.seats.every((s, i) => s.char && (i === 0 || s.ready))));
  cs[0].send({ t: 'start' });
  return Promise.all(cs.map((c) => c.take('begin')));
}

test('mproto: 방 코드, 닉네임, 버전, 해시 판정', () => {
  let k = 0;
  const code = makeCode(() => (k++ * 7) % CODE_CHARS.length);
  assert.ok(isCode(code));
  assert.ok(!isCode('ABCD0'));
  assert.equal(normalizeCode(' ab-cd e '), 'ABCDE');
  assert.equal(cleanNick('  가나다라마바사아자차 '), '가나다라마바사아');
  assert.equal(cleanNick('a\u0000b\nc'), 'abc');
  assert.equal(cleanNick('', () => 7), '인양사007');
  assert.ok(versionOk('x', 'x') && !versionOk('x', 'y'));
  assert.deepEqual(hashVerdict({ 0: 5, 1: 5, 2: 9 }), [2]);
  assert.deepEqual(hashVerdict({ 0: 5, 1: 9 }), [1]);
  assert.deepEqual(hashVerdict({ 0: 5, 1: 5 }), []);
});

test('relay: 악수 키, 상태 확인, 없는 길, Origin 검사', async () => {
  assert.equal(acceptKey('dGhlIHNhbXBsZSBub25jZQ=='), 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
  const r = await startRelay({ origins: ['https://ok.example'] });
  const h = await (await fetch(`http://127.0.0.1:${r.port}/mp/health`)).json();
  assert.deepEqual(h, { ok: true, rooms: 0, running: 0 });
  assert.equal((await fetch(`http://127.0.0.1:${r.port}/nope`)).status, 404);
  const bad = client(r.url, { Origin: 'https://evil.example' });
  await assert.rejects(bad.open());
  const good = client(r.url, { Origin: 'https://ok.example' });
  await good.open();
  good.ws.close();
});

test('relay: 방 만들기, 참가, 버전 다름, 가득 참, 준비 전 출격 막기', async () => {
  const r = await startRelay();
  const { cs, code } = await lobby(r, 4);
  const room = await cs[3].msg('room');
  assert.equal(room.seats.length, 4);
  assert.equal(room.me, 3);
  const e = client(r.url);
  await e.open();
  e.send({ t: 'join', code, ver: 'v1' });
  assert.equal((await e.take('error')).code, 'full');
  e.send({ t: 'join', code, ver: 'v2' });
  assert.equal((await e.take('error')).code, 'version');
  e.send({ t: 'join', code: 'ZZZZZ', ver: 'v1' });
  assert.equal((await e.take('error')).code, 'nope');
  cs[0].send({ t: 'loadout', data: loadout('haram') });
  cs[0].send({ t: 'start' });
  assert.equal((await cs[0].take('error')).code, 'notready');
  for (const c of [...cs, e]) c.ws.close();
});

test('relay: 출격하면 같은 begin과 턴을 받고, 입력은 다음 턴에, 안 보낸 자리는 누락 표시', async () => {
  const r = await startRelay();
  const { cs } = await lobby(r, 2);
  const [b0, b1] = await startRun(cs);
  assert.equal(b0.seed, b1.seed);
  assert.equal(b0.me, 0);
  assert.equal(b1.me, 1);
  assert.equal(b0.loadouts[1].charId, 'noeul');
  const f = createFrame();
  f.mx = 100; f.btn = BTN.JUMP;
  cs[0].ws.send(encodeInput(1, f));
  const hit = await cs[1].until((c) => c.turns.find((t) => t.frames[0].mx === 100));
  assert.equal(hit.frames[0].btn, BTN.JUMP);
  assert.ok(hit.ev[1] & EV.MISSING);
  assert.ok(!(hit.ev[0] & EV.MISSING));
  // 다음 턴에는 이동만 되풀이하고 버튼은 뗀다
  const nxt = await cs[1].until((c) => c.turns.find((t) => t.no === hit.no + 1));
  assert.equal(nxt.frames[0].mx, 100);
  assert.equal(nxt.frames[0].btn, 0);
  assert.ok(nxt.ev[0] & EV.MISSING);
  // 순서가 뒤바뀐(작은 순번) 입력은 버린다
  f.mx = -5;
  cs[0].ws.send(encodeInput(1, f));
  await cs[1].until((c) => c.turns.length > hit.no + 10);
  assert.ok(!cs[1].turns.some((t) => t.frames[0].mx === -5));
  // 두 클라이언트가 받은 턴 번호가 이어진다
  const nos = cs[0].turns.map((t) => t.no);
  for (let i = 1; i < nos.length; i++) assert.equal(nos[i], nos[i - 1] + 1);
  for (const c of cs) c.ws.close();
});

test('relay: 끊긴 자리는 토큰으로 돌아오면 원정 시작부터의 턴 기록을 다시 받는다', async () => {
  const r = await startRelay();
  const { cs, code } = await lobby(r, 2);
  await startRun(cs);
  await cs[1].until((c) => c.turns.length > 20);
  cs[1].ws.close();
  await cs[0].until((c) => c.msgs.some((m) => m.t === 'room' && m.seats[1] && !m.seats[1].conn));
  await cs[0].until((c) => c.turns.length > 60);
  const away = cs[0].turns[cs[0].turns.length - 1];
  assert.ok(away.ev[1] & EV.AWAY);
  const back = client(r.url);
  await back.open();
  back.send({ t: 'join', code, ver: 'v1', token: r.rooms.get(code).seats[1].token });
  const j = await back.take('joined');
  assert.equal(j.seat, 1);
  assert.equal(j.rejoin, true);
  const b = await back.take('begin');
  assert.ok(b.replay >= 60);
  await back.until((c) => c.turns.length >= b.replay);
  assert.equal(back.turns[0].no, 0);
  for (let i = 1; i < back.turns.length; i++) assert.equal(back.turns[i].no, back.turns[i - 1].no + 1);
  cs[0].ws.close();
  back.ws.close();
});

test('relay: 해시가 다른 자리에 다시 맞추기, 두 번째 어긋남이면 그 자리를 닫는다', async () => {
  const r = await startRelay();
  const { cs } = await lobby(r, 3);
  await startRun(cs);
  await cs[0].until((c) => c.turns.length > 5);
  cs[0].ws.send(encodeHash(2, 111));
  cs[1].ws.send(encodeHash(2, 111));
  cs[2].ws.send(encodeHash(2, 999));
  const rs = await cs[2].take('resync');
  assert.equal(rs.turn, 2);
  assert.ok(!cs[0].msgs.some((m) => m.t === 'resync'));
  // 다시 맞추기를 요청하기 전에 보낸(옛 상태의) 해시는 세지 않는다
  cs[0].ws.send(encodeHash(3, 1));
  cs[1].ws.send(encodeHash(3, 1));
  cs[2].ws.send(encodeHash(3, 2));
  await new Promise((ok) => setTimeout(ok, 100));
  assert.ok(!cs[2].msgs.some((m) => m.t === 'closed'));
  // 턴 기록을 다시 받은 뒤의 해시가 또 다르면 두 번째 어긋남이라 자리를 닫는다
  cs[2].send({ t: 'replay' });
  const b = await cs[2].take('begin');
  assert.ok(b.replay > 5);
  const t = b.now + 2;
  await cs[0].until((c) => c.turns.some((x) => x.no > t));
  cs[0].ws.send(encodeHash(t, 1));
  cs[1].ws.send(encodeHash(t, 1));
  cs[2].ws.send(encodeHash(t, 2));
  assert.equal((await cs[2].take('closed')).why, 'desync');
  await cs[0].until((c) => c.msgs.some((m) => m.t === 'room' && m.seats[2] && m.seats[2].left));
  for (const c of cs) c.ws.close();
});

test('relay: 32 KB 넘는 프레임과 마스크 없는 프레임은 연결을 끊는다', async () => {
  const r = await startRelay();
  const big = client(r.url);
  await big.open();
  big.ws.send(new Uint8Array(40 * 1024));
  await big.until((c) => c.closed);
  // 마스크 없는 프레임(클라이언트 규칙 위반)은 소켓으로 직접 보낸다
  const sock = connect(r.port, '127.0.0.1');
  await new Promise((ok) => sock.on('connect', ok));
  sock.write('GET /mp/ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n');
  let got = '';
  const ended = new Promise((ok) => sock.on('close', ok));
  sock.on('data', (d) => { got += d.toString('latin1'); });
  await new Promise((ok) => setTimeout(ok, 100));
  assert.ok(got.startsWith('HTTP/1.1 101'));
  sock.write(Buffer.from([0x81, 0x02, 0x68, 0x69]));
  await ended;
  assert.ok(got.includes('\x88'));   // close 프레임을 받았다
});

test('relay: 방 만들기 한도(분당 5개)', async () => {
  const r = await startRelay();
  const c = client(r.url);
  await c.open();
  const codes = [];
  for (let i = 0; i < 6; i++) {
    c.send({ t: 'create', ver: 'v1' });
    const m = await c.until((x) => x.msgs.shift());
    if (m.t === 'joined') { codes.push(m.code); c.send({ t: 'leave' }); await c.take('closed'); } else { assert.equal(m.code, 'rate'); }
    c.msgs.length = 0;
  }
  assert.equal(codes.length, 5);
  c.ws.close();
});
