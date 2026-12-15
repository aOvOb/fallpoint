// 협동 방 규칙(멀티플레이 설계 1.7, 1.9, 2장). 순수 모듈. 브라우저와 node 중계 서버(server/relay.mjs)가 같이 쓴다.
// 방 코드, 닉네임, 한도, 버전 검사, 턴 만들기(입력 누락 때 되풀이), 해시 비교를 한곳에 둔다.
import { createFrame, copyFrame, clearButtons, mergeFrame, createTurn, EV } from './netcode.js';

// 통신 규칙 판. 메시지 형식이나 시뮬레이션 규칙이 바뀌면 올린다. 방에 들어갈 때 배포 판 이름과 함께 비교한다(설계 1.8).
export const PROTO_VER = 'mp1';

// 헷갈리는 글자(0, O, 1, I, L)를 뺀 31자
export const CODE_CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_LEN = 5;
export const MAX_SEATS = 4;
export const MAX_ROOMS = 50;
export const CREATE_PER_MIN = 5;
export const JOIN_PER_MIN = 20;
export const LOBBY_IDLE_MS = 10 * 60 * 1000;
export const ROOM_MAX_MS = 2 * 60 * 60 * 1000;
export const SEAT_CLOSE_MS = 5 * 60 * 1000;   // 끊긴 자리를 닫기까지
export const AWAY_MS = 3000;                  // 입력이 이만큼 없으면 자리 비움
export const LOG_MAX = 4 * 1024 * 1024;       // 턴 기록 상한(바이트). 넘으면 새로 고침 재접속만 막는다
export const LOADOUT_MAX = 16 * 1024;
export const MAX_FRAME = 32 * 1024;           // WebSocket 프레임 상한
export const NICK_MAX = 8;
export const TICK_HZ = 30;
export const HASH_EVERY = 30;
// 자리 색(대기실, 이름표, 동료 줄). 자리 번호로 고른다
export const SEAT_COLORS = Object.freeze(['#5cc8ff', '#ffb35c', '#b48cff', '#7ee08a']);

// 서버가 보내는 오류 코드와 화면 문구
export const ERR = Object.freeze({
  rate: '잠시 뒤에 다시 시도해 주세요.',
  full: '방이 가득 찼습니다.',
  rooms: '지금은 방을 더 만들 수 없습니다.',
  nope: '방을 찾지 못했습니다. 코드를 확인해 주세요.',
  version: '게임 버전이 다릅니다. 방을 새로 만들어 주세요.',
  started: '이미 출발한 방입니다.',
  big: '장비 정보가 너무 큽니다.',
  notready: '모두 준비해야 출격할 수 있습니다.',
});
// 방이 닫힌 이유와 화면 문구
export const CLOSED = Object.freeze({
  empty: '방에 아무도 남지 않았습니다.',
  idle: '대기실에 10분 동안 변화가 없어 방을 닫았습니다.',
  'too-long': '방이 열린 지 2시간이 지나 닫았습니다.',
  desync: '내 화면의 게임 상태가 동료와 두 번 어긋나 방에서 나왔습니다.',
  'log-full': '원정이 너무 길어 다시 들어갈 수 없습니다.',
  left: '방에서 나왔습니다.',
  replaced: '다른 창에서 같은 자리로 들어왔습니다.',
});

export function isCode(s) {
  if (typeof s !== 'string' || s.length !== CODE_LEN) return false;
  for (let i = 0; i < s.length; i++) if (CODE_CHARS.indexOf(s[i]) < 0) return false;
  return true;
}

export function normalizeCode(s) {
  return String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, CODE_LEN);
}

// randInt(n)은 0~n-1 정수를 돌려주는 함수(서버는 crypto, 시험은 rng)
export function makeCode(randInt) {
  let s = '';
  for (let i = 0; i < CODE_LEN; i++) s += CODE_CHARS[randInt(CODE_CHARS.length)];
  return s;
}

// 닉네임: 보이는 글자만, 8자 이하. 비면 "인양사" + 숫자 3자리
export function cleanNick(v, randInt) {
  let s = '';
  for (const ch of String(v == null ? '' : v)) {
    const c = ch.codePointAt(0);
    if (c < 32 || c === 127) continue;
    s += ch;
  }
  s = Array.from(s.trim()).slice(0, NICK_MAX).join('');
  if (s) return s;
  return '인양사' + String(randInt ? randInt(1000) : 0).padStart(3, '0');
}

// 같은 판이어야 같은 방에서 논다(설계 1.8). 버전 글이 다르면 참가와 재접속을 막는다.
export function versionOk(roomVer, ver) {
  return String(roomVer || '') === String(ver || '');
}

// ---- 턴 만들기(설계 1.1, 1.4) ----
// 서버의 자리 상태. frame은 이번 턴에 합친 입력, fresh는 이번 턴에 입력이 왔는지, seq는 마지막으로 받은 순번이다.
export function createRelaySeat() {
  return { frame: createFrame(), fresh: false, seq: -1, away: false, left: false };
}

// 입력 하나를 받는다. 보낸 순번이 직전보다 작거나 같으면(순서가 뒤바뀐 것) 버린다. 같은 턴에 여러 개면 합친다.
export function relaySeatInput(s, seq, f) {
  if (seq <= s.seq) return false;
  s.seq = seq;
  if (s.fresh) mergeFrame(s.frame, f);
  else { copyFrame(s.frame, f); s.fresh = true; }
  return true;
}

// 턴 하나를 만든다. 턴 마감까지 입력이 안 온 자리는 직전 이동 값을 되풀이하고 버튼은 뗀 것으로 넣는다.
export function buildTurn(seats, no) {
  const t = createTurn(seats.length);
  t.no = no;
  for (let i = 0; i < seats.length; i++) {
    const s = seats[i];
    copyFrame(t.frames[i], s.frame);
    let ev = 0;
    if (!s.fresh) { clearButtons(t.frames[i]); ev |= EV.MISSING; }
    if (s.away) ev |= EV.AWAY;
    if (s.left) ev |= EV.LEFT;
    t.ev[i] = ev;
    s.fresh = false;
    clearButtons(s.frame);
  }
  return t;
}

// 같은 턴의 자리별 해시({자리: 해시})에서 다시 맞춰야 할 자리 목록. 다수와 다른 자리다.
// 동률이면 번호가 가장 작은 자리의 값을 맞는 값으로 본다(2인이면 번호가 큰 쪽이 다시 맞춘다).
export function hashVerdict(d) {
  const seats = Object.keys(d).map(Number).sort((a, b) => a - b);
  const count = new Map();
  for (const s of seats) count.set(d[s], (count.get(d[s]) || 0) + 1);
  if (count.size <= 1) return [];
  let good = d[seats[0]];
  let best = count.get(good);
  for (const [v, c] of count) if (c > best) { best = c; good = v; }
  return seats.filter((s) => d[s] !== good);
}
