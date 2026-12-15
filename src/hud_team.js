// 협동 HUD(멀티플레이 설계 3.5, 3.11). 위쪽 가운데의 동료 줄(이름, 체력, 상태), 동료 머리 위 이름표, 화면 밖 동료의 가장자리 화살표,
// 쓰러진 동료의 되살리기 고리, 내가 쓰러졌을 때의 안내. 브라우저 전용 모듈. 솔로에서는 만들지 않는다.
import { el, injectCss } from './dom.js';
import { CHARACTERS } from './kits.js';
import { SEAT_COLORS } from './mproto.js';

const CSS = `
.fp-team [hidden],.fp-team[hidden],.fp-plate[hidden],.fp-plate [hidden],.fp-team-down[hidden]{display:none!important}
.fp-team{position:absolute;left:50%;transform:translateX(-50%);top:calc(36px + env(safe-area-inset-top));display:flex;flex-direction:row;gap:12px;pointer-events:none;z-index:3}
.fp-team-row{display:flex;align-items:center;gap:6px;font:600 11px/1.2 system-ui,sans-serif;color:#e8eef4;text-shadow:0 1px 2px #000a}
.fp-team-dot{width:8px;height:8px;border-radius:50%;flex:none}
.fp-team-name{max-width:64px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.fp-team-bar{width:48px;height:5px;border-radius:3px;background:#0008;overflow:hidden}
.fp-team-fill{height:100%;background:#7ee08a;transform-origin:left center}
.fp-team-state{color:#ffc46b;font-size:10px}
.fp-team-row.fp-off{opacity:.45}
.fp-plate{position:absolute;left:0;top:0;transform:translate(-50%,-100%);pointer-events:none;font:600 11px/1 system-ui,sans-serif;color:#fff;text-shadow:0 1px 2px #000;white-space:nowrap;z-index:2;display:flex;flex-direction:column;align-items:center;gap:2px}
.fp-plate-ring{width:26px;height:26px;border-radius:50%;background:conic-gradient(#7ee08a calc(var(--p)*1turn),#0006 0)}
.fp-plate-arrow{width:0;height:0;border-left:7px solid transparent;border-right:7px solid transparent;border-bottom:12px solid currentColor}
.fp-team-down{position:absolute;left:50%;top:38%;transform:translate(-50%,-50%);pointer-events:none;text-align:center;font:700 16px/1.4 system-ui,sans-serif;color:#fff;text-shadow:0 2px 4px #000;z-index:4}
.fp-team-down small{display:block;font-weight:500;font-size:12px;opacity:.85}
`;


export function createTeamHud(root, engine) {
  injectCss('fp-team-css', CSS);
  const bar = el('div', 'fp-team');
  const rows = [];
  const plates = [];
  for (let i = 0; i < 4; i++) {
    const row = el('div', 'fp-team-row');
    const dot = el('span', 'fp-team-dot');
    dot.style.background = SEAT_COLORS[i];
    const name = el('span', 'fp-team-name', '');
    const hb = el('div', 'fp-team-bar');
    const fill = el('div', 'fp-team-fill');
    hb.appendChild(fill);
    const st = el('span', 'fp-team-state', '');
    row.append(dot, name, hb, st);
    row.hidden = true;
    bar.appendChild(row);
    rows.push({ row, name, fill, st, lastName: '', lastSt: '', lastHp: -1 });
    const plate = el('div', 'fp-plate');
    plate.style.color = SEAT_COLORS[i];
    const ring = el('div', 'fp-plate-ring');
    const label = el('span', '', '');
    const arrow = el('div', 'fp-plate-arrow');
    plate.append(ring, label, arrow);
    plate.hidden = true;
    root.appendChild(plate);
    plates.push({ plate, ring, label, arrow, lastName: '', lastX: -1e9, lastY: -1e9, lastRot: -1e9, lastInside: null, lastDown: null, lastP: '' });
  }
  root.appendChild(bar);
  const down = el('div', 'fp-team-down');
  down.hidden = true;
  root.appendChild(down);
  const scr = { sx: 0, sy: 0, behind: false };
  let lastPct = -1;

  function stateText(p) {
    if (p.left) return '떠남';
    if (p.down) return '쓰러짐';
    if (p.away) return '자리 비움';
    if (p.choice.open) return '카드 고르는 중';
    return '';
  }

  return {
    // 문맥 플레이어가 내 자리인 상태에서 부른다. nicks는 자리별 닉네임
    update(run, nicks) {
      const ps = run.players;
      const w = engine.width || 1;    // DOM을 읽으면 직전 프레임의 글 갱신 때문에 강제 레이아웃이 돈다. 엔진이 아는 크기를 쓴다
      const h = engine.height || 1;
      let r = 0;
      for (let i = 0; i < 4; i++) {
        const pl = plates[i];
        const p = i < ps.length ? ps[i] : null;
        if (p === null || p === run.player) { pl.plate.hidden = true; continue; }
        const row = rows[r++];
        row.row.hidden = false;
        const nm = nicks[i] || (CHARACTERS[p.charId] ? CHARACTERS[p.charId].name : '동료');
        if (row.lastName !== nm) { row.name.textContent = nm; row.lastName = nm; pl.label.textContent = nm; }
        const st = stateText(p);
        if (row.lastSt !== st) { row.st.textContent = st; row.lastSt = st; row.row.classList.toggle('fp-off', p.left || p.away); }
        const hp = p.stats.maxHp > 0 ? Math.max(0, Math.min(1, p.hp / p.stats.maxHp)) : 0;
        if (Math.abs(hp - row.lastHp) > 0.005) { row.fill.style.transform = `scaleX(${hp.toFixed(3)})`; row.lastHp = hp; }
        if (p.left) { pl.plate.hidden = true; continue; }
        // 이름표: 화면 안이면 머리 위, 밖이면 가장자리에 화살표만
        engine.project(p.x, p.y + 2.3, p.z, scr);
        let x = scr.sx;
        let y = scr.sy;
        let dx = x - w * 0.5;
        let dy = y - h * 0.5;
        if (scr.behind) { dx = -dx; dy = -dy; }
        const m = 28;
        const inside = !scr.behind && x > m && x < w - m && y > m + 20 && y < h - m;
        if (!inside) {
          const t = Math.min(dx !== 0 ? Math.abs((w * 0.5 - m) / dx) : 1e9, dy !== 0 ? Math.abs((h * 0.5 - m) / dy) : 1e9);
          x = w * 0.5 + dx * t;
          y = h * 0.5 + dy * t;
        }
        // 값이 바뀐 것만 DOM에 쓴다(프레임마다 쓰면 스타일 다시 계산이 매번 돈다)
        if (pl.plate.hidden) pl.plate.hidden = false;
        const rx = Math.round(x);
        const ry = Math.round(y);
        if (rx !== pl.lastX || ry !== pl.lastY) { pl.plate.style.transform = `translate(${rx}px,${ry}px) translate(-50%,-100%)`; pl.lastX = rx; pl.lastY = ry; }
        if (inside !== pl.lastInside) { pl.label.hidden = !inside; pl.arrow.hidden = inside; pl.lastInside = inside; }
        if (!inside) {
          const rot = Math.round(Math.atan2(dy, dx) * 57.29578 + 90);
          if (rot !== pl.lastRot) { pl.arrow.style.transform = `rotate(${rot}deg)`; pl.lastRot = rot; }
        }
        if (p.down !== pl.lastDown) { pl.ring.hidden = !p.down; pl.lastDown = p.down; }
        if (p.down) {
          const pv = p.reviveNeed > 0 ? (p.reviveT / p.reviveNeed).toFixed(3) : '0';
          if (pv !== pl.lastP) { pl.ring.style.setProperty('--p', pv); pl.lastP = pv; }
        }
      }
      for (; r < 4; r++) rows[r].row.hidden = true;
      const me = run.player;
      if (down.hidden === me.down) down.hidden = !me.down;
      if (me.down) {
        const pct = me.reviveNeed > 0 ? Math.round(me.reviveT / me.reviveNeed * 100) : 0;
        if (pct !== lastPct) { down.innerHTML = `쓰러졌습니다<small>동료가 3 m 안에 머물면 일어납니다 ${pct}%</small>`; lastPct = pct; }
      }
    },
    setVisible(on) {
      bar.hidden = !on;
      if (!on) { for (const pl of plates) pl.plate.hidden = true; down.hidden = true; }
    },
    dispose() {
      bar.remove();
      down.remove();
      for (const pl of plates) pl.plate.remove();
    },
  };
}
