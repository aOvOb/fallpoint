// 레벨 업 보강 선택 화면. 설계 SKILLS_LEVELUP_DESIGN 1.1. 브라우저 전용 모듈.
// 원정에는 아직 연결하지 않는다. createChoiceUI(root)가 만든 층을 root에 붙인다.
import { el, clear, injectCss } from './dom.js';
import { vp, toLogical, toLogicalRect } from './viewport.js';
import { LEVEL_CARDS } from './kits.js';
import { cardIcon } from './card_icons.js';

const CAT_INFO = {
  attack:   { name: '공격', color: '#FF7A45' },
  survival: { name: '생존', color: '#5FD068' },
  mobility: { name: '기동', color: '#4DD8FF' },
};
const GUARD_MS = 250; // 열린 뒤 이 시간 동안 입력을 무시한다

// 층 자체는 입력을 막지 않는다(조이스틱 유지). 카드만 입력을 받는다.
const CSS = `
.fp-choice{position:absolute;inset:0;z-index:45;display:none;background:rgba(8,10,18,.72);pointer-events:none;user-select:none;-webkit-user-select:none;touch-action:none;font:600 14px/1.25 system-ui,sans-serif;color:#fff}
.fp-choice.fp-open{display:block}
.fp-choice-box{position:absolute;left:0;right:0;top:14%;display:flex;flex-direction:column;align-items:center;gap:8px}
.fp-choice-head{display:flex;gap:12px;align-items:baseline;text-shadow:0 1px 3px rgba(0,0,0,.9)}
.fp-choice-title{font-size:18px;font-weight:800}
.fp-choice-rem{font-size:13px;color:#ffe14d}
.fp-choice-row{display:flex;gap:10px;justify-content:center;max-width:100%}
.fp-card{box-sizing:border-box;position:relative;flex:none;width:min(164px,calc((100vw - 40px) / 3));min-height:112px;padding:10px 8px 7px;border-radius:10px;background:rgba(18,22,32,.92);border:2px solid rgba(255,255,255,.25);box-shadow:0 0 14px var(--fp-cat,transparent);pointer-events:auto;cursor:pointer;display:flex;flex-direction:column;gap:3px;touch-action:none}
.fp-card::before{content:"";position:absolute;left:0;top:0;right:0;height:6px;background:var(--fp-cat,#fff)}
.fp-card.fp-card-down{border-color:var(--fp-cat,#fff);background:rgba(40,46,62,.96)}
.fp-card-top{display:flex;align-items:center;gap:7px;margin-top:2px}
.fp-card-ic{flex:none;box-sizing:border-box;width:34px;height:34px;padding:4px;border-radius:9px;background:rgba(255,255,255,.09);border:1px solid var(--fp-cat,#fff)}
.fp-card-ic svg{display:block;width:100%;height:100%}
.fp-card-tt{min-width:0;display:flex;flex-direction:column;gap:1px}
.fp-card-cat{font-size:11px;font-weight:800;color:var(--fp-cat,#fff)}
.fp-card-name{font-size:15px;font-weight:800;line-height:1.2}
.fp-card-desc{font-size:12px;font-weight:500;color:#d8dce4;flex:1;word-break:keep-all}
.fp-card-stack{font-size:12px;text-align:right;color:#aab0bc}
.fp-card-key{position:absolute;right:6px;top:9px;font-size:11px;color:#aab0bc}
@media (pointer:coarse){.fp-card-key{display:none}}
@media (max-height:360px){.fp-choice-box{top:9%;gap:4px}.fp-choice-title{font-size:16px}.fp-card{min-height:96px;padding:9px 8px 4px;gap:2px}.fp-card-ic{width:30px;height:30px;padding:3px}.fp-card-name{font-size:14px}}
`;

export function createChoiceUI(root) {
  injectCss('fp-choice-css', CSS);
  const layer = el('div', 'fp-choice');
  layer.setAttribute('role', 'dialog');
  const box = el('div', 'fp-choice-box');
  const head = el('div', 'fp-choice-head');
  const title = el('span', 'fp-choice-title');
  const rem = el('span', 'fp-choice-rem');
  head.appendChild(title);
  head.appendChild(rem);
  const row = el('div', 'fp-choice-row');
  box.appendChild(head);
  box.appendChild(row);
  layer.appendChild(box);
  root.appendChild(layer);

  let open = false;
  let openAt = 0;
  let cb = null;
  let slots = []; // 보이는 카드 칸 번호(choice.ids의 인덱스)
  let pressed = -1; // 누르고 있는 카드의 화면 위치
  let cardEls = [];

  const guarded = () => performance.now() - openAt < GUARD_MS;

  function pick(pos) {
    if (!open || !cb || guarded() || pos < 0 || pos >= slots.length) return;
    const fn = cb;
    const slot = slots[pos];
    hide();
    fn(slot);
  }

  function onKey(e) {
    if (!open || e.repeat) return;
    if (e.key === '1' || e.key === '2' || e.key === '3') {
      e.preventDefault();
      e.stopPropagation();
      pick(Number(e.key) - 1);
    }
  }

  function release() {
    if (pressed >= 0 && cardEls[pressed]) cardEls[pressed].classList.remove('fp-card-down');
    pressed = -1;
  }

  function makeCard(pos, id, owned) {
    const c = LEVEL_CARDS[id];
    const info = CAT_INFO[c.cat];
    const card = el('div', 'fp-card');
    card.style.setProperty('--fp-cat', info.color);
    card.setAttribute('role', 'button');
    const top = el('div', 'fp-card-top');
    const ic = el('div', 'fp-card-ic');
    ic.innerHTML = cardIcon(id, c.cat);   // card_icons.js의 고정 SVG 문자열
    const tt = el('div', 'fp-card-tt');
    tt.appendChild(el('div', 'fp-card-cat', info.name));
    tt.appendChild(el('div', 'fp-card-name', c.name));
    top.appendChild(ic);
    top.appendChild(tt);
    card.appendChild(top);
    card.appendChild(el('div', 'fp-card-key', String(pos + 1)));
    card.appendChild(el('div', 'fp-card-desc', c.desc));
    const n = owned[id] | 0;
    card.appendChild(el('div', 'fp-card-stack', c.cap > 0 ? '가진 카드 ' + n + '/' + c.cap + '장' : '가진 카드 ' + n + '장'));
    card.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (guarded()) return;
      // 터치는 처음 누른 요소가 포인터를 암묵적으로 잡는다. 풀어야 다른 카드 위에서 뗄 수 있다.
      try { if (card.releasePointerCapture) card.releasePointerCapture(e.pointerId); } catch (err) { /* 잡고 있지 않으면 무시 */ }
      release();
      pressed = pos;
      card.classList.add('fp-card-down');
    });
    // 누른 카드 안에서 뗄 때만 고른다. 포획이 남아 있어도 뗀 좌표가 카드 밖이면 고르지 않는다.
    card.addEventListener('pointerup', (e) => {
      e.preventDefault();
      let ok = pressed === pos;
      // 눌렀다 뗀 자리가 이 카드 위인지는 브라우저가 계산한 화면 요소로 본다(돌려 그린 화면에서도, 사파리의 보이는 영역 값이 어긋나도 맞다).
      // 못 구하면 좌표 계산으로 확인한다.
      const hit = ok && document.elementFromPoint ? document.elementFromPoint(e.clientX, e.clientY) : null;
      if (hit) ok = card.contains(hit);
      else if (ok && card.getBoundingClientRect) {
        toLogical(e.clientX, e.clientY);
        const px = vp.lx;
        const py = vp.ly;
        toLogicalRect(card);
        if (px < vp.rl || px > vp.rr || py < vp.rt || py > vp.rb) ok = false;
      }
      release();
      if (ok) pick(pos);
    });
    card.addEventListener('pointerleave', () => { if (pressed === pos) release(); });
    card.addEventListener('pointercancel', () => { if (pressed === pos) release(); });
    return card;
  }

  function show(choiceState, cardsOwned, level, remaining, onPick) {
    clear(row);
    release();
    slots = [];
    cardEls = [];
    const owned = cardsOwned || {};
    const ids = choiceState.ids;
    const n = Math.min(3, choiceState.n);
    for (let i = 0; i < n; i++) {
      if (ids[i] === null || ids[i] === undefined || !LEVEL_CARDS[ids[i]]) continue;
      const card = makeCard(slots.length, ids[i], owned);
      slots.push(i);
      cardEls.push(card);
      row.appendChild(card);
    }
    title.textContent = '레벨 ' + level + ': 카드 1장 고르기';
    rem.textContent = remaining > 0 ? '이어서 ' + remaining + '장 더 고른다' : '';
    cb = onPick;
    open = true;
    openAt = performance.now();
    layer.classList.add('fp-open');
    window.addEventListener('keydown', onKey, true);
  }

  function hide() {
    open = false;
    cb = null;
    release();
    layer.classList.remove('fp-open');
    window.removeEventListener('keydown', onKey, true);
  }

  return { show, hide, isOpen: () => open };
}
