#!/usr/bin/env node
// 낙하점 협동 중계 서버(멀티플레이 설계 1.7~1.9, 2장). Node 표준 라이브러리(node:http, node:crypto)만 쓴다.
//
//   node server/relay.mjs [--host 127.0.0.1] [--port 8081] [--tick-hz 30] [--origins https://a,https://b] [--trust-proxy]
//
// - GET /mp/ws 를 WebSocket(RFC 6455)으로 받는다. 악수, 프레임 읽고 쓰기, 마스크 풀기, ping, close만 직접 구현했다.
//   조각난 프레임, 압축 확장, 32 KB 넘는 프레임은 연결을 끊는다.
// - GET /mp/health 는 {"ok": true, "rooms": 방 수, "running": 원정 중인 방 수}를 돌려준다(배포 스크립트가 읽는다).
// - 대기실은 JSON 글, 원정 중은 이진 메시지다. 메시지 형식과 턴 만들기 규칙은 클라이언트와 같은 src/netcode.js, src/mproto.js를 쓴다.
// - 원정 중에는 방마다 타이머 하나가 단조 시계로 초당 tick-hz번 턴을 만든다. 서버는 게임 규칙을 모른다.
// - 상태는 메모리에만 둔다. 다시 띄우면 진행 중인 방은 사라진다.
// - 30턴마다 받는 상태 해시를 비교해 다수와 다른 자리에 다시 맞추기를 보낸다. 같은 원정에서 두 번 어긋나면 그 자리를 닫는다.
import { createServer } from 'node:http';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { MSG, createFrame, readFrame, encodeTurn } from '../src/netcode.js';
import {
  MAX_SEATS, MAX_ROOMS, CREATE_PER_MIN, JOIN_PER_MIN, LOBBY_IDLE_MS, ROOM_MAX_MS, SEAT_CLOSE_MS, AWAY_MS,
  LOG_MAX, LOADOUT_MAX, MAX_FRAME, TICK_HZ, HASH_EVERY, makeCode, cleanNick, normalizeCode, versionOk,
  createRelaySeat, relaySeatInput, buildTurn, hashVerdict,
} from '../src/mproto.js';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_HEADER = 8192;

export function acceptKey(key) {
  return createHash('sha1').update(key + GUID).digest('base64');
}

// ---------- WebSocket 연결 ----------
class Conn {
  constructor(socket, ip, ua, onMessage, onClose) {
    this.socket = socket;
    this.ip = ip;
    this.ua = ua;
    this.buf = Buffer.alloc(0);
    this.closed = false;
    this.room = null;
    this.seat = null;
    this.onMessage = onMessage;
    this.onClose = onClose;
    socket.setNoDelay(true);
    socket.on('data', (d) => this.feed(d));
    socket.on('close', () => this.gone());
    socket.on('error', () => this.gone());
  }

  feed(d) {
    this.buf = this.buf.length === 0 ? d : Buffer.concat([this.buf, d]);
    for (;;) {
      if (this.closed) return;
      const b = this.buf;
      if (b.length < 2) return;
      const fin = b[0] & 0x80;
      const rsv = b[0] & 0x70;
      const op = b[0] & 0x0f;
      const masked = b[1] & 0x80;
      let len = b[1] & 0x7f;
      let off = 2;
      if (!fin || rsv || !masked) { this.close(1002, 'protocol'); return; }
      if (len === 126) {
        if (b.length < 4) return;
        len = b.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (b.length < 10) return;
        const hi = b.readUInt32BE(2);
        len = hi > 0 ? MAX_FRAME + 1 : b.readUInt32BE(6);
        off = 10;
      }
      if (len > MAX_FRAME) { this.close(1009, 'too big'); return; }
      if (b.length < off + 4 + len) return;
      const mask = b.subarray(off, off + 4);
      const data = Buffer.from(b.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < len; i++) data[i] ^= mask[i & 3];
      this.buf = b.subarray(off + 4 + len);
      if (op === 0x8) { this.close(1000, ''); return; }
      if (op === 0x9) { this.raw(0xa, data.subarray(0, 125)); continue; }
      if (op === 0xa) continue;
      if (op !== 0x1 && op !== 0x2) { this.close(1003, 'unsupported'); return; }
      try {
        this.onMessage(this, op, data);
      } catch (e) {
        console.error('메시지 처리 중 오류', e);   // 한 연결의 문제로 서버가 멈추지 않게 한다
      }
    }
  }

  raw(op, data) {
    if (this.closed) return;
    const n = data.length;
    let head;
    if (n < 126) head = Buffer.from([0x80 | op, n]);
    else if (n < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | op; head[1] = 126; head.writeUInt16BE(n, 2); }
    else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 127; head.writeUInt32BE(0, 2); head.writeUInt32BE(n, 6); }
    this.socket.write(Buffer.concat([head, data]));
  }

  json(obj) { this.raw(0x1, Buffer.from(JSON.stringify(obj), 'utf8')); }
  bin(data) { this.raw(0x2, data); }

  close(code, reason) {
    if (this.closed) return;
    const r = Buffer.from(String(reason || ''), 'utf8').subarray(0, 120);
    const p = Buffer.alloc(2 + r.length);
    p.writeUInt16BE(code || 1000, 0);
    r.copy(p, 2);
    this.raw(0x8, p);
    this.closed = true;
    this.socket.end();
    setTimeout(() => this.socket.destroy(), 1000).unref();
    this.gone();
  }

  gone() {
    if (this.dead) return;
    this.dead = true;
    this.closed = true;
    this.onClose(this);
  }
}

// ---------- 방 ----------
function newSeat(nick, conn, now) {
  return {
    nick, conn, token: randomBytes(16).toString('hex'), ready: false, loadout: null, char: '',
    relay: createRelaySeat(), lastInput: now, hidden: false, goneAt: 0, mismatch: 0,
    hashFrom: 0,   // 이 턴 번호부터의 해시만 센다(다시 맞추기를 보낸 뒤에는 새 기록을 받을 때까지 세지 않는다)
  };
}

function seatPublic(s) {
  return { nick: s.nick, char: s.char, ready: s.ready, conn: s.conn !== null, away: s.relay.away, left: s.relay.left };
}

// opts: { tickHz, origins: [허용 Origin], trustProxy, now()(밀리초, 시험용), server(이미 있는 http 서버에 /mp/ws만 붙인다. 로컬 개발용) }
export function createRelay(opts = {}) {
  const tickHz = opts.tickHz || TICK_HZ;
  const origins = new Set((opts.origins || []).filter(Boolean));
  const now = opts.now || (() => performance.now());
  const rooms = new Map();
  const rate = new Map();
  const timers = new Set();
  const sockets = new Set();   // 업그레이드한 소켓(close에서 끊는다)

  function allow(kind, ip, perMin) {
    const k = kind + ' ' + ip;
    const t = now();
    const q = (rate.get(k) || []).filter((x) => t - x < 60000);
    if (q.length >= perMin) { rate.set(k, q); return false; }
    q.push(t);
    rate.set(k, q);
    return true;
  }

  function broadcastRoom(room) {
    const seats = room.seats.map(seatPublic);
    room.seats.forEach((s, i) => {
      if (s.conn) s.conn.json({ t: 'room', code: room.code, host: room.host, tier: room.tier, state: room.state, seats, me: i });
    });
  }

  function closeRoom(room, why) {
    if (room.state === 'closed') return;
    room.state = 'closed';
    rooms.delete(room.code);
    if (room.timer) { clearTimeout(room.timer); timers.delete(room.timer); room.timer = null; }
    for (const s of room.seats) {
      if (!s.conn) continue;
      s.conn.json({ t: 'closed', why });
      s.conn.room = null;
      s.conn.seat = null;
    }
  }

  function leave(room, s, why) {
    if (room.state === 'lobby') {
      const i = room.seats.indexOf(s);
      if (i >= 0) room.seats.splice(i, 1);
      if (why === 'host-left' || room.host >= room.seats.length) room.host = 0;   // 방장이 나가면 번호가 가장 작은 사람이 방장
    } else {
      s.relay.left = true;
    }
    if (s.conn) { s.conn.room = null; s.conn.seat = null; s.conn = null; }
    if (!room.seats.some((x) => x.conn)) closeRoom(room, 'empty');
    else broadcastRoom(room);
  }

  function sendReplay(room, conn) {
    conn.json(Object.assign({}, room.begin, { t: 'begin', me: room.seats.indexOf(conn.seat), replay: room.log.length, now: room.turnNo }));
    for (const data of room.log) conn.bin(data);
  }

  function tick(room) {
    const t = now();
    for (const s of room.seats) {
      if (s.relay.left) continue;
      s.relay.away = s.conn === null || s.hidden || t - s.lastInput > AWAY_MS;
    }
    const data = Buffer.from(encodeTurn(buildTurn(room.seats.map((s) => s.relay), room.turnNo++)));
    if (!room.logFull) {
      room.log.push(data);
      room.logSize += data.length;
      if (room.logSize > LOG_MAX) { room.logFull = true; room.log = []; }
    }
    for (const s of room.seats) if (s.conn && !s.relay.left) s.conn.bin(data);
  }

  // 단조 시계로 박자를 맞춘다. 1초 넘게 밀렸으면 몰아 보내지 않고 시계를 다시 맞춘다.
  function schedule(room) {
    const period = 1000 / tickHz;
    const loop = () => {
      timers.delete(room.timer);
      room.timer = null;
      if (room.state !== 'run') return;
      const t = now();
      let k = 0;
      while (t >= room.t0 + (room.n + 1) * period && k < 8) { room.n++; tick(room); k++; }
      if (t - (room.t0 + room.n * period) > 1000) { room.t0 = t; room.n = 0; }
      const wait = Math.max(0, room.t0 + (room.n + 1) * period - now());
      room.timer = setTimeout(loop, wait);
      timers.add(room.timer);
    };
    room.t0 = now();
    room.n = 0;
    loop();
  }

  function start(room) {
    room.state = 'run';
    room.seed = randomInt(0, 2147483647);
    room.turnNo = 0;
    room.log = [];
    room.logSize = 0;
    room.logFull = false;
    room.hashes = new Map();
    const t = now();
    for (const s of room.seats) { s.lastInput = t; s.relay = createRelaySeat(); }
    room.begin = {
      seed: room.seed, tier: room.tier, mode: 'normal', n: room.seats.length, start: 0,
      loadouts: room.seats.map((s) => s.loadout), nicks: room.seats.map((s) => s.nick),
    };
    room.seats.forEach((s, i) => { if (s.conn) s.conn.json(Object.assign({}, room.begin, { t: 'begin', me: i })); });
    broadcastRoom(room);
    schedule(room);
  }

  function onHash(room, seatIdx, turn, h) {
    if (turn >= room.turnNo || turn < room.seats[seatIdx].hashFrom) return;
    let d = room.hashes.get(turn);
    if (!d) { d = {}; room.hashes.set(turn, d); }
    d[seatIdx] = h;
    const want = [];
    room.seats.forEach((s, i) => { if (!s.relay.left && !s.relay.away && s.conn && turn >= s.hashFrom) want.push(i); });
    if (!want.every((i) => i in d)) return;
    room.hashes.delete(turn);
    for (const k of room.hashes.keys()) if (k < turn - HASH_EVERY * 10) room.hashes.delete(k);
    for (const i of hashVerdict(d)) {
      const s = room.seats[i];
      s.mismatch++;
      console.warn(`어긋남 방 ${room.code} 턴 ${turn} 자리 ${i} 브라우저 ${s.conn ? s.conn.ua.slice(0, 60) : ''}`);
      if (!s.conn) continue;
      if (s.mismatch >= 2) {
        const c = s.conn;
        c.json({ t: 'closed', why: 'desync' });
        leave(room, s, 'desync');
      } else {
        s.hashFrom = Infinity;
        s.conn.json({ t: 'resync', turn });
      }
    }
  }

  function error(conn, code) { conn.json({ t: 'error', code }); }

  function onText(conn, msg, size) {
    const t = msg.t;
    const room = conn.room;
    const s = conn.seat;
    if (t === 'create') {
      if (room) return;
      if (!allow('create', conn.ip, CREATE_PER_MIN)) return error(conn, 'rate');
      if (rooms.size >= MAX_ROOMS) return error(conn, 'rooms');
      let code = null;
      for (let k = 0; k < 100 && code === null; k++) { const c = makeCode(randomInt); if (!rooms.has(c)) code = c; }
      if (code === null) return error(conn, 'rooms');
      const r = { code, version: String(msg.ver || '').slice(0, 64), seats: [], host: 0, tier: 1, state: 'lobby', created: now(), touched: now(), timer: null, log: [], logSize: 0, logFull: false, hashes: new Map(), begin: null, turnNo: 0 };
      rooms.set(code, r);
      const seat = newSeat(cleanNick(msg.nick, randomInt), conn, now());
      r.seats.push(seat);
      conn.room = r; conn.seat = seat;
      conn.json({ t: 'joined', code, seat: 0, token: seat.token });
      broadcastRoom(r);
      return;
    }
    if (t === 'join') {
      if (room) return;
      if (!allow('join', conn.ip, JOIN_PER_MIN)) return error(conn, 'rate');
      const code = normalizeCode(msg.code);
      const r = rooms.get(code);
      if (!r) return error(conn, 'nope');
      if (!versionOk(r.version, msg.ver)) return error(conn, 'version');
      if (msg.token) {
        const i = r.seats.findIndex((x) => x.token === msg.token && !x.relay.left);
        if (i >= 0) {
          const old = r.seats[i];
          if (old.conn && old.conn !== conn) { const oc = old.conn; oc.room = null; oc.seat = null; oc.json({ t: 'closed', why: 'replaced' }); oc.close(4000, 'replaced'); }
          old.conn = conn;
          old.goneAt = 0;
          old.lastInput = now();
          if (r.state === 'run') old.hashFrom = r.turnNo;   // 다시 돌린 앞부분의 해시는 세지 않는다
          conn.room = r; conn.seat = old;
          conn.json({ t: 'joined', code, seat: i, token: old.token, rejoin: true });
          broadcastRoom(r);
          if (r.state === 'run') {
            if (r.logFull) conn.json({ t: 'closed', why: 'log-full' });
            else sendReplay(r, conn);
          }
          return;
        }
      }
      if (r.state !== 'lobby') return error(conn, 'started');
      if (r.seats.length >= MAX_SEATS) return error(conn, 'full');
      const seat = newSeat(cleanNick(msg.nick, randomInt), conn, now());
      r.seats.push(seat);
      r.touched = now();
      conn.room = r; conn.seat = seat;
      conn.json({ t: 'joined', code, seat: r.seats.length - 1, token: seat.token });
      broadcastRoom(r);
      return;
    }
    if (!room || !s) return;
    if (t === 'leave') {
      const idx = room.seats.indexOf(s);
      leave(room, s, room.state === 'lobby' && idx === room.host ? 'host-left' : 'leave');
      conn.json({ t: 'closed', why: 'left' });
      return;
    }
    if (t === 'away') { s.hidden = !!msg.on; if (!s.hidden) s.lastInput = now(); return; }
    if (t === 'replay') {
      if (room.state === 'run' && !room.logFull) { s.hashFrom = room.turnNo; sendReplay(room, conn); }
      return;
    }
    if (room.state !== 'lobby') return;
    const isHost = room.seats.indexOf(s) === room.host;
    if (t === 'loadout') {
      if (size > LOADOUT_MAX) return error(conn, 'big');
      if (!msg.data || typeof msg.data !== 'object') return;
      s.loadout = msg.data;
      s.char = String(msg.data.charId || '').slice(0, 16);
      room.touched = now();
      broadcastRoom(room);
    } else if (t === 'nick') {
      s.nick = cleanNick(msg.nick, randomInt);
      broadcastRoom(room);
    } else if (t === 'ready') {
      s.ready = !!msg.on;
      room.touched = now();
      broadcastRoom(room);
    } else if (t === 'config' && isHost) {
      const tier = Math.floor(Number(msg.tier));
      if (!Number.isFinite(tier)) return;
      room.tier = Math.max(1, Math.min(6, tier));
      room.touched = now();
      broadcastRoom(room);
    } else if (t === 'start' && isHost) {
      for (let i = 0; i < room.seats.length; i++) {
        const x = room.seats[i];
        if (!x.loadout || (i !== room.host && !x.ready)) return error(conn, 'notready');
      }
      start(room);
    }
  }

  function onBin(conn, data) {
    const room = conn.room;
    const s = conn.seat;
    if (!room || !s || room.state !== 'run' || data.length === 0 || s.relay.left) return;
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    if (data[0] === MSG.INPUT) {
      if (data.length < 13) return;
      const f = createFrame();
      if (readFrame(dv, 5, f) < 0) return;
      relaySeatInput(s.relay, dv.getUint32(1, true), f);
      s.lastInput = now();
    } else if (data[0] === MSG.HASH && data.length >= 9) {
      onHash(room, room.seats.indexOf(s), dv.getUint32(1, true), dv.getUint32(5, true));
    }
  }

  function onMessage(conn, op, data) {
    if (op === 0x1) {
      let msg;
      try { msg = JSON.parse(data.toString('utf8')); } catch { conn.close(1007, 'bad json'); return; }
      if (msg && typeof msg === 'object') onText(conn, msg, data.length);
    } else onBin(conn, data);
  }

  function onClose(conn) {
    const room = conn.room;
    const s = conn.seat;
    conn.room = null;
    conn.seat = null;
    if (!room || !s || s.conn !== conn) return;
    if (room.state === 'lobby') leave(room, s, room.seats.indexOf(s) === room.host ? 'host-left' : 'gone');
    else if (room.state === 'run') {
      s.conn = null;
      s.goneAt = now();   // 5분 안에 자리 토큰으로 돌아오면 같은 자리다
      broadcastRoom(room);
    }
  }

  function janitor() {
    const t = now();
    for (const room of [...rooms.values()]) {
      if (t - room.created > ROOM_MAX_MS) closeRoom(room, 'too-long');
      else if (room.state === 'lobby' && t - room.touched > LOBBY_IDLE_MS) closeRoom(room, 'idle');
      else if (room.state === 'run') {
        for (const s of room.seats) if (!s.relay.left && !s.conn && s.goneAt > 0 && t - s.goneAt > SEAT_CLOSE_MS) s.relay.left = true;
        if (room.seats.every((s) => s.relay.left)) closeRoom(room, 'empty');
      }
    }
  }
  const jan = setInterval(janitor, 5000);
  jan.unref();

  function plain(res, code, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) });
    res.end(body);
  }

  const own = !opts.server;
  const server = opts.server || createServer({ maxHeaderSize: MAX_HEADER }, (req, res) => {
    const path = (req.url || '').split('?')[0];
    if (req.method === 'GET' && path === '/mp/health') {
      plain(res, 200, { ok: true, rooms: rooms.size, running: [...rooms.values()].filter((r) => r.state === 'run').length });
      return;
    }
    plain(res, 404, { error: 'not found' });
  });

  server.on('upgrade', (req, socket) => {
    const path = (req.url || '').split('?')[0];
    const key = req.headers['sec-websocket-key'];
    const reject = (code, text) => { socket.end(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); };
    if (req.method !== 'GET' || path !== '/mp/ws' || String(req.headers.upgrade || '').toLowerCase() !== 'websocket' || !key) return reject(404, 'Not Found');
    if (origins.size > 0 && !origins.has(String(req.headers.origin || ''))) return reject(403, 'Forbidden');
    let ip = socket.remoteAddress || '?';
    if (opts.trustProxy && req.headers['x-real-ip']) ip = String(req.headers['x-real-ip']);
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`);
    new Conn(socket, ip, String(req.headers['user-agent'] || ''), onMessage, onClose);   // eslint-disable-line no-new
  });

  return {
    server, rooms, janitor,
    close() {
      clearInterval(jan);
      for (const r of [...rooms.values()]) closeRoom(r, 'empty');
      for (const tm of timers) clearTimeout(tm);
      for (const so of sockets) so.destroy();
      if (!own) return Promise.resolve();
      server.closeAllConnections?.();
      return new Promise((ok) => server.close(() => ok()));
    },
  };
}

function argOf(args, name, def) {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : def;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const env = process.env;
  const host = argOf(args, '--host', env.RELAY_HOST || '127.0.0.1');
  const port = parseInt(argOf(args, '--port', env.RELAY_PORT || '8081'), 10);
  const tickHz = Number(argOf(args, '--tick-hz', env.RELAY_TICK_HZ || '30'));
  const origins = argOf(args, '--origins', env.RELAY_ORIGINS || '').split(',');
  const trustProxy = args.includes('--trust-proxy') || env.RELAY_TRUST_PROXY === '1';
  const relay = createRelay({ tickHz, origins, trustProxy });
  relay.server.listen(port, host, () => {
    console.log(`relay ready ${relay.server.address().port} (박자 ${tickHz} Hz)`);
  });
  const stop = () => { relay.close().then(() => process.exit(0)); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
