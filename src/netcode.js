// 입력 프레임과 턴의 이진 부호화, 양자화(멀티플레이 설계 1.9, 4.3). 순수 모듈.
// 입력 프레임(자리당 턴마다): moveX, moveY(int8, 조이스틱 x 127), yaw(uint16, 한 바퀴 65536등분), pitch(int8, 0.01 라디안),
// 버튼(uint8: 점프, 이동기, 스킬 A, B, C, 상호작용), 끌기 조준 칸 표시(uint8: 칸 0~3), 명령(uint8), 끌기 조준(int8 x 2, 표시된 칸만).
// 내 입력도 같은 양자화를 거친 값으로 적용한다. 그래야 모든 기기가 같은 값을 쓴다.

export const MSG = Object.freeze({ INPUT: 1, TURN: 2, HASH: 3 });
export const BTN = Object.freeze({ JUMP: 1, DASH: 2, A: 4, B: 8, C: 16, INTERACT: 32 });
export const FRAME_MAX = 16;               // 프레임 하나의 최대 바이트(8 + 끌기 조준 4칸 x 2)
export const STEPS_PER_TURN = 2;           // 턴 하나는 시뮬레이션 2단계(1/30초)
// 명령 번호(입력 프레임의 명령 칸). 1~3은 카드 고르기
export const CMD = Object.freeze({ NONE: 0, PICK1: 1, PICK2: 2, PICK3: 3 });
// 턴에 실리는 사건(자리마다 플래그 비트)
export const EV = Object.freeze({ AWAY: 1, BACK: 2, LEFT: 4, MISSING: 8 });

const TWO_PI = Math.PI * 2;
const YAW_K = 65536 / TWO_PI;
const PITCH_K = 100;

// 입력 프레임 객체. 값은 이미 양자화한 정수다.
export function createFrame() {
  return { mx: 0, my: 0, yaw: 0, pitch: 0, btn: 0, castMask: 0, cmd: 0, cu: [0, 0, 0, 0], cv: [0, 0, 0, 0] };
}

function i8(v) {
  const r = Math.round(v);
  return r > 127 ? 127 : r < -127 ? -127 : r;
}

// 라디안 yaw를 0~65535로
export function quantYaw(yaw) {
  let q = Math.round(yaw * YAW_K) % 65536;
  if (q < 0) q += 65536;
  return q;
}
export function yawOf(q) {
  return q >= 32768 ? (q - 65536) / YAW_K : q / YAW_K;
}
export function quantPitch(p) { return i8(p * PITCH_K); }
export function pitchOf(q) { return q / PITCH_K; }
export function quantAxis(v) { return i8(v * 127); }
export function axisOf(q) { return q / 127; }

// 입력 상태(state.createInputState 모양)와 시점 값으로 프레임을 채운다. 버튼은 눌린 칸만 켠다.
// 화면 중심 조준(방식 2)은 부른 쪽이 끌기 조준(방식 1)의 (u, v)로 바꿔 넣는다(설계 4.3).
export function frameFromInput(f, input, yaw, pitch, cmd) {
  f.mx = quantAxis(input.moveX);
  f.my = quantAxis(input.moveY);
  f.yaw = quantYaw(yaw);
  f.pitch = quantPitch(pitch);
  let b = 0;
  if (input.jump) b |= BTN.JUMP;
  if (input.dash) b |= BTN.DASH;
  if (input.skillA) b |= BTN.A;
  if (input.skillB) b |= BTN.B;
  if (input.skillC) b |= BTN.C;
  if (input.interact) b |= BTN.INTERACT;
  f.btn = b;
  let m = 0;
  for (let i = 0; i < 4; i++) {
    if (input.castModes[i] === 1) {
      m |= 1 << i;
      f.cu[i] = quantAxis(input.castUs[i]);
      f.cv[i] = quantAxis(input.castVs[i]);
    } else { f.cu[i] = 0; f.cv[i] = 0; }
  }
  f.castMask = m;
  f.cmd = cmd | 0;
  return f;
}

// 두 프레임을 합친다(같은 턴 안에 여러 번 읽은 입력). 이동과 시점은 나중 값, 버튼과 끌기 조준은 한 번이라도 눌렸으면 켠다.
export function mergeFrame(into, f) {
  into.mx = f.mx; into.my = f.my; into.yaw = f.yaw; into.pitch = f.pitch;
  into.btn |= f.btn;
  for (let i = 0; i < 4; i++) {
    if (f.castMask & (1 << i)) { into.cu[i] = f.cu[i]; into.cv[i] = f.cv[i]; }
  }
  into.castMask |= f.castMask;
  if (f.cmd !== 0) into.cmd = f.cmd;
  return into;
}

export function clearButtons(f) {
  f.btn = 0; f.castMask = 0; f.cmd = 0;
  for (let i = 0; i < 4; i++) { f.cu[i] = 0; f.cv[i] = 0; }
}

export function copyFrame(into, f) {
  into.mx = f.mx; into.my = f.my; into.yaw = f.yaw; into.pitch = f.pitch;
  into.btn = f.btn; into.castMask = f.castMask; into.cmd = f.cmd;
  for (let i = 0; i < 4; i++) { into.cu[i] = f.cu[i]; into.cv[i] = f.cv[i]; }
  return into;
}

export function frameSize(f) {
  let n = 8;
  for (let i = 0; i < 4; i++) if (f.castMask & (1 << i)) n += 2;
  return n;
}

// 프레임을 dv(DataView)의 off부터 쓴다. 쓴 바이트 수를 돌려준다.
export function writeFrame(dv, off, f) {
  dv.setInt8(off, f.mx);
  dv.setInt8(off + 1, f.my);
  dv.setUint16(off + 2, f.yaw, true);
  dv.setInt8(off + 4, f.pitch);
  dv.setUint8(off + 5, f.btn);
  dv.setUint8(off + 6, f.castMask);
  dv.setUint8(off + 7, f.cmd);
  let o = off + 8;
  for (let i = 0; i < 4; i++) {
    if (!(f.castMask & (1 << i))) continue;
    dv.setInt8(o, f.cu[i]);
    dv.setInt8(o + 1, f.cv[i]);
    o += 2;
  }
  return o - off;
}

// dv의 off에서 프레임을 읽어 f에 쓴다. 읽은 바이트 수를 돌려준다. 모자라면 -1.
export function readFrame(dv, off, f) {
  if (off + 8 > dv.byteLength) return -1;
  f.mx = dv.getInt8(off);
  f.my = dv.getInt8(off + 1);
  f.yaw = dv.getUint16(off + 2, true);
  f.pitch = dv.getInt8(off + 4);
  f.btn = dv.getUint8(off + 5);
  f.castMask = dv.getUint8(off + 6) & 15;
  f.cmd = dv.getUint8(off + 7);
  let o = off + 8;
  for (let i = 0; i < 4; i++) {
    if (!(f.castMask & (1 << i))) { f.cu[i] = 0; f.cv[i] = 0; continue; }
    if (o + 2 > dv.byteLength) return -1;
    f.cu[i] = dv.getInt8(o);
    f.cv[i] = dv.getInt8(o + 1);
    o += 2;
  }
  return o - off;
}

// C->S 입력 메시지: [1][u32 보낸 순번][프레임]
export function encodeInput(seq, f) {
  const buf = new ArrayBuffer(5 + frameSize(f));
  const dv = new DataView(buf);
  dv.setUint8(0, MSG.INPUT);
  dv.setUint32(1, seq >>> 0, true);
  writeFrame(dv, 5, f);
  return buf;
}

// C->S 해시 메시지: [3][u32 턴][u32 해시]
export function encodeHash(turn, hash) {
  const buf = new ArrayBuffer(9);
  const dv = new DataView(buf);
  dv.setUint8(0, MSG.HASH);
  dv.setUint32(1, turn >>> 0, true);
  dv.setUint32(5, hash >>> 0, true);
  return buf;
}

// S->C 턴 메시지: [2][u32 턴 번호][u8 자리 수][자리마다: u8 사건 비트, 프레임]
// turn은 { no, n, ev: [자리별 사건], frames: [자리별 프레임] }
export function encodeTurn(turn) {
  let size = 6;
  for (let i = 0; i < turn.n; i++) size += 1 + frameSize(turn.frames[i]);
  const buf = new ArrayBuffer(size);
  const dv = new DataView(buf);
  dv.setUint8(0, MSG.TURN);
  dv.setUint32(1, turn.no >>> 0, true);
  dv.setUint8(5, turn.n);
  let o = 6;
  for (let i = 0; i < turn.n; i++) {
    dv.setUint8(o, turn.ev[i]);
    o += 1 + writeFrame(dv, o + 1, turn.frames[i]);
  }
  return buf;
}

export function createTurn(n) {
  const frames = [];
  const ev = [];
  for (let i = 0; i < n; i++) { frames.push(createFrame()); ev.push(0); }
  return { no: 0, n, ev, frames };
}

// 턴 메시지를 읽는다. 형식이 틀리면 null.
export function decodeTurn(buf) {
  const dv = buf instanceof DataView ? buf : new DataView(buf);
  if (dv.byteLength < 6 || dv.getUint8(0) !== MSG.TURN) return null;
  const n = dv.getUint8(5);
  if (n < 1 || n > 4) return null;
  const t = createTurn(n);
  t.no = dv.getUint32(1, true);
  let o = 6;
  for (let i = 0; i < n; i++) {
    if (o >= dv.byteLength) return null;
    t.ev[i] = dv.getUint8(o);
    const k = readFrame(dv, o + 1, t.frames[i]);
    if (k < 0) return null;
    o += 1 + k;
  }
  return t;
}

// 턴 하나를 시뮬레이션 입력에 적용한다. first가 참이면 턴의 첫 단계다(버튼, 끌기 조준, 명령은 첫 단계에만 넣는다).
// players는 run.players, setAway(p, on)는 자리 비움 사건을 받는 쪽(없으면 무시).
export function applyTurn(players, turn, first) {
  for (let i = 0; i < turn.n && i < players.length; i++) {
    const p = players[i];
    const f = turn.frames[i];
    const input = p.input;
    input.moveX = axisOf(f.mx);
    input.moveY = axisOf(f.my);
    input.lookDX = 0;
    input.lookDY = 0;
    p.camera.yaw = yawOf(f.yaw);
    p.camera.pitch = pitchOf(f.pitch);
    if (!first) continue;
    input.jump = (f.btn & BTN.JUMP) !== 0;
    input.dash = (f.btn & BTN.DASH) !== 0;
    input.skillA = (f.btn & BTN.A) !== 0;
    input.skillB = (f.btn & BTN.B) !== 0;
    input.skillC = (f.btn & BTN.C) !== 0;
    input.interact = (f.btn & BTN.INTERACT) !== 0;
    for (let k = 0; k < 4; k++) {
      if (f.castMask & (1 << k)) {
        input.castModes[k] = 1;
        input.castUs[k] = axisOf(f.cu[k]);
        input.castVs[k] = axisOf(f.cv[k]);
      } else input.castModes[k] = 0;
    }
    p.cmd = f.cmd;
  }
}
