// 협동 대기실과 협동 결과 화면(멀티플레이 설계 2장, 3.7). 브라우저 전용 모듈. 화면만 그리고 동작은 콜백으로 넘긴다.
import { el, clear, injectCss } from './dom.js';
import { CHARACTERS } from './kits.js';
import { TIERS, RARITIES } from './data.js';
import { itemName } from './items.js';
import { CODE_LEN, NICK_MAX, MAX_SEATS, SEAT_COLORS, normalizeCode } from './mproto.js';

const CSS = `
.fpl-layer[hidden]{display:none!important}
.fpl-panel{width:min(94vw,440px);max-height:100%;overflow-y:auto;background:#1b1d24;border-radius:14px;padding:18px;display:flex;flex-direction:column;gap:12px}
.fpl-h1{font-size:22px;font-weight:800}
.fpl-sub{opacity:.75;font-size:13px}
.fpl-input{min-height:48px;border-radius:10px;border:1px solid #3a3f4d;background:#12141a;color:#fff;font:600 17px system-ui,sans-serif;padding:0 12px;width:100%}
.fpl-code{letter-spacing:.3em;text-transform:uppercase;text-align:center}
.fpl-row{display:flex;gap:10px;align-items:center}
.fpl-row .fpl-input{flex:1}
.fpl-err{color:#ff8a7a;font-size:13px;min-height:1.2em}
.fpl-big{font:800 34px/1 system-ui,sans-serif;letter-spacing:.25em;text-align:center}
.fpl-seat{display:flex;align-items:center;gap:10px;background:#20232b;border-radius:10px;padding:10px 12px;min-height:52px}
.fpl-dot{width:10px;height:10px;border-radius:50%;flex:none}
.fpl-nick{font-weight:700;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fpl-tag{font-size:12px;opacity:.85;white-space:nowrap}
.fpl-ok{color:#7ee08a}
.fpl-empty{opacity:.4}
.fpl-tiers{display:flex;flex-wrap:wrap;gap:6px}
.fpl-tiers .fps-btn{min-width:44px;padding:0 10px}
.fpl-tiers .fps-btn.fps-on{background:#c9822b}
.fpl-item{display:flex;gap:8px;align-items:center;font-size:14px}
.fpl-item b{width:8px;height:8px;border-radius:2px;flex:none}
`;

function button(text, cls, onClick) {
  const b = el('button', 'fps-btn' + (cls ? ' ' + cls : ''), text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

export function inviteUrl(code) {
  return `${location.origin}${location.pathname}?mp=1&room=${code}`;
}

export function createLobby(root) {
  injectCss('fpl-css', CSS);
  const layer = el('div', 'fps-layer fps-center fpl-layer');
  layer.hidden = true;
  root.appendChild(layer);
  const panel = el('div', 'fpl-panel');
  layer.appendChild(panel);
  let err = null;
  let resultView = null;

  function show() { layer.hidden = false; }
  function reset() { clear(panel); err = null; resultView = null; }

  return {
    get open() { return !layer.hidden; },
    hide() { layer.hidden = true; reset(); },
    error(text) { if (err) err.textContent = text || ''; },

    // 첫 화면: 닉네임, 방 만들기, 코드로 들어가기. cfg: { nick, code, onCreate(nick), onJoin(code, nick), onBack() }
    showEntry(cfg) {
      reset();
      panel.appendChild(el('div', 'fpl-h1', '함께하기'));
      panel.appendChild(el('div', 'fpl-sub', '친구와 최대 4명이 함께 원정을 떠납니다. 상자와 장비는 각자 따로 받고, 경험치는 함께 받습니다.'));
      panel.appendChild(el('div', 'fpl-sub', '닉네임'));
      const nick = el('input', 'fpl-input');
      nick.maxLength = NICK_MAX;
      nick.value = cfg.nick || '';
      nick.placeholder = '8자 이하';
      panel.appendChild(nick);
      panel.appendChild(button('방 만들기', 'fps-main fps-wide', () => cfg.onCreate(nick.value.trim())));
      panel.appendChild(el('div', 'fpl-sub', '받은 방 코드로 들어가기'));
      const row = el('div', 'fpl-row');
      const code = el('input', 'fpl-input fpl-code');
      code.maxLength = CODE_LEN;
      code.value = cfg.code || '';
      code.placeholder = '코드 5자';
      code.autocapitalize = 'characters';
      code.addEventListener('input', () => { code.value = normalizeCode(code.value); });
      row.appendChild(code);
      row.appendChild(button('들어가기', '', () => {
        const c = normalizeCode(code.value);
        if (c.length !== CODE_LEN) { err.textContent = '방 코드는 5자입니다.'; return; }
        cfg.onJoin(c, nick.value.trim());
      }));
      panel.appendChild(row);
      err = el('div', 'fpl-err', '');
      panel.appendChild(err);
      panel.appendChild(button('돌아가기', 'fps-wide', cfg.onBack));
      show();
    },

    showWait(text, onCancel) {
      reset();
      panel.appendChild(el('div', 'fpl-h1', text));
      err = el('div', 'fpl-err', '');
      panel.appendChild(err);
      if (onCancel) panel.appendChild(button('그만두기', 'fps-wide', onCancel));
      show();
    },

    // 대기실. room은 서버의 room 메시지. cfg: { tiers(열린 등급 목록, 방장만), onTier(t), onReady(on), onStart(), onLeave(), onCopy() }
    showRoom(room, cfg) {
      reset();
      const isHost = room.me === room.host;
      panel.appendChild(el('div', 'fpl-sub', '방 코드'));
      panel.appendChild(el('div', 'fpl-big', room.code));
      const share = el('div', 'fpl-row');
      share.appendChild(button('초대 링크 보내기', 'fps-wide', cfg.onCopy));
      panel.appendChild(share);
      for (let i = 0; i < MAX_SEATS; i++) {
        const s = room.seats[i];
        const row = el('div', 'fpl-seat' + (s ? '' : ' fpl-empty'));
        const dot = el('span', 'fpl-dot');
        dot.style.background = SEAT_COLORS[i];
        row.appendChild(dot);
        if (!s) {
          row.appendChild(el('span', 'fpl-nick', '빈자리'));
          panel.appendChild(row);
          continue;
        }
        row.appendChild(el('span', 'fpl-nick', s.nick + (i === room.me ? ' (나)' : '')));
        const ch = CHARACTERS[s.char];
        row.appendChild(el('span', 'fpl-tag', ch ? ch.name : '고르는 중'));
        const st = i === room.host ? '방장' : s.ready ? '준비 완료' : '준비 중';
        row.appendChild(el('span', 'fpl-tag' + (i === room.host || s.ready ? ' fpl-ok' : ''), s.conn ? st : '연결 끊김'));
        panel.appendChild(row);
      }
      const T = TIERS[room.tier - 1];
      panel.appendChild(el('div', 'fpl-sub', '일반 원정, 등급 ' + room.tier + (T ? ' ' + T.name : '')));
      if (isHost && cfg.tiers && cfg.tiers.length > 1) {
        const tiers = el('div', 'fpl-tiers');
        for (const t of cfg.tiers) tiers.appendChild(button(String(t), t === room.tier ? 'fps-on' : '', () => cfg.onTier(t)));
        panel.appendChild(tiers);
      }
      err = el('div', 'fpl-err', '');
      panel.appendChild(err);
      const btns = el('div', 'fps-btns');
      btns.appendChild(button('나가기', '', cfg.onLeave));
      if (isHost) {
        const allReady = room.seats.every((s, i) => s.char && (i === room.host || s.ready));
        const go = button(room.seats.length < 2 ? '혼자서도 출격' : '출격', 'fps-main', cfg.onStart);
        go.disabled = !allReady;
        btns.appendChild(go);
      } else {
        const me = room.seats[room.me];
        btns.appendChild(button(me && me.ready ? '준비 취소' : '준비', 'fps-main', () => cfg.onReady(!(me && me.ready))));
      }
      panel.appendChild(btns);
      show();
    },

    // 협동 스테이지 결과(설계 3.7). info: { depth, items(이번 깊이에 내가 얻은 장비), mates: [{ nick, state }], left(남은 초), chosen }
    // cb: { onContinue(), onReturn() }
    showResult(info, cb) {
      reset();
      panel.appendChild(el('div', 'fpl-h1', '깊이 ' + info.depth + ' 완료'));
      panel.appendChild(el('div', 'fpl-sub', '얻은 장비는 내 가방에 들어 있습니다. 원정이 끝나면 보관함으로 갑니다.'));
      const items = el('div', '');
      if (info.items.length === 0) items.appendChild(el('div', 'fpl-sub', '이번 깊이에 얻은 장비가 없습니다.'));
      for (const it of info.items) {
        const r = el('div', 'fpl-item');
        const b = el('b', '');
        const R = RARITIES[it.rarity];
        b.style.background = R && R.color ? R.color : '#aaa';
        r.appendChild(b);
        r.appendChild(el('span', '', itemName(it)));
        items.appendChild(r);
      }
      panel.appendChild(items);
      const mates = el('div', '');
      panel.appendChild(mates);
      const timer = el('div', 'fpl-sub', '');
      panel.appendChild(timer);
      const btns = el('div', 'fps-btns');
      const back = button('귀환', '', () => cb.onReturn());
      const go = button('계속', 'fps-main', () => cb.onContinue());
      btns.append(back, go);
      panel.appendChild(btns);
      resultView = { mates, timer, back, go, last: '' };
      this.updateResult(info);
      show();
    },

    updateResult(info) {
      if (!resultView) return;
      const key = JSON.stringify(info.mates) + info.left + info.chosen;
      if (key === resultView.last) return;
      resultView.last = key;
      clear(resultView.mates);
      for (const m of info.mates) {
        const r = el('div', 'fpl-seat');
        r.appendChild(el('span', 'fpl-nick', m.nick));
        r.appendChild(el('span', 'fpl-tag' + (m.state === '계속' ? ' fpl-ok' : ''), m.state));
        resultView.mates.appendChild(r);
      }
      resultView.timer.textContent = info.chosen ? '다른 동료를 기다리는 중입니다. ' + info.left + '초 뒤 자동으로 계속합니다.' : info.left + '초 안에 고르지 않으면 계속합니다.';
      resultView.go.disabled = !!info.chosen;
      resultView.back.disabled = !!info.chosen;
    },
  };
}
