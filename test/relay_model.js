// 중계 서버의 턴 만들기를 node 안에서 흉내 낸다(멀티플레이 설계 1.1, 1.4). 규칙은 server/relay.mjs와 같은 src/mproto.js다.
import { createRelaySeat, relaySeatInput, buildTurn } from '../src/mproto.js';

export function createRelayModel(n) {
  const seats = [];
  for (let i = 0; i < n; i++) seats.push(createRelaySeat());
  return { n, seats, turnNo: 0, log: [] };
}

export function relayInput(r, seat, seq, f) {
  relaySeatInput(r.seats[seat], seq, f);
}

export function relayTick(r) {
  const t = buildTurn(r.seats, r.turnNo++);
  r.log.push(t);
  return t;
}
