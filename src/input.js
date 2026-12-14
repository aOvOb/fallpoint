// 입력. 터치 조이스틱, 시점 끌기, 터치 단추, 키보드와 마우스, 포인터 잠금. 브라우저 전용 모듈.
import { el, injectCss } from './dom.js';
import { SKILLS } from './data.js';
import { CHARACTERS, DEFAULT_CHARACTER } from './kits.js';

const STICK_RADIUS = 60; // 바탕 지름 120 px(기획 10.2)

// 단추 크기와 여백은 --fp-k(main.js가 화면 짧은 변으로 정한 0.85~1 배율)를 곱한다.
const K = (n) => 'calc(' + n + 'px*var(--fp-k,1))';
const R = (n) => 'calc(' + K(n) + ' + env(safe-area-inset-right))';
const B = (n) => 'calc(' + K(n) + ' + env(safe-area-inset-bottom))';

const CSS = `
.fp-in{position:absolute;inset:0;pointer-events:none;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.fp-in[hidden],.fp-in [hidden]{display:none!important}
.fp-in-zone{position:absolute;pointer-events:auto;touch-action:none}
.fp-in-stick{left:0;bottom:0;width:45%;height:50%}
.fp-in-look{right:0;top:0;width:55%;height:100%}
.fp-in.fp-land .fp-in-stick{width:40%}
.fp-in.fp-land .fp-in-look{width:60%}
.fp-in-base{position:absolute;width:120px;height:120px;margin:-60px 0 0 -60px;border-radius:50%;background:rgba(255,255,255,.12);border:2px solid rgba(255,255,255,.35);pointer-events:none}
.fp-in-knob{position:absolute;left:50%;top:50%;width:52px;height:52px;margin:-26px 0 0 -26px;border-radius:50%;background:rgba(255,255,255,.55);pointer-events:none}
.fp-in-btn{position:absolute;box-sizing:border-box;display:flex;align-items:center;justify-content:center;border-radius:50%;border:2px solid rgba(255,255,255,.5);background:rgba(30,34,44,.55);color:#fff;font:600 13px/1 system-ui,sans-serif;pointer-events:auto;touch-action:none;padding:0;z-index:2}
.fp-in-btn.fp-down{background:rgba(255,200,90,.6)}
.fp-in-btn.fp-skill{flex-direction:column;gap:2px}
.fp-ic{display:block;width:calc(var(--fp-k,1)*26px);height:calc(var(--fp-k,1)*26px);pointer-events:none}
.fp-in-a .fp-ic{width:calc(var(--fp-k,1)*32px);height:calc(var(--fp-k,1)*32px)}
.fp-ic svg{display:block;width:100%;height:100%}
.fp-nm{font:700 10px/1 system-ui,sans-serif;white-space:nowrap;pointer-events:none;text-shadow:0 1px 2px rgba(0,0,0,.9)}
.fp-key{display:none;position:absolute;left:50%;top:-11px;transform:translateX(-50%);z-index:3;min-width:16px;padding:2px 4px;box-sizing:border-box;border-radius:6px;background:rgba(0,0,0,.75);border:1px solid rgba(255,255,255,.6);font:700 10px/1.1 system-ui,sans-serif;text-align:center;pointer-events:none}
@media (hover:hover) and (pointer:fine){.fp-in .fp-key{display:block}}
.fp-in-btn.fp-cool{border-color:rgba(255,255,255,.25)}
.fp-in-btn.fp-ready{border-color:#ffe08a;animation:fp-ready .45s ease-out 2}
@keyframes fp-ready{0%{box-shadow:0 0 0 0 rgba(255,224,138,.95)}100%{box-shadow:0 0 0 16px rgba(255,224,138,0)}}
@media (prefers-reduced-motion:reduce){.fp-in-btn.fp-ready{animation:none;box-shadow:0 0 0 4px rgba(255,224,138,.8)}}
.fp-in-a{width:${K(76)};height:${K(76)};right:${R(16)};bottom:${B(24)}}
.fp-in-c{width:${K(64)};height:${K(64)};right:${R(22)};bottom:${B(112)}}
.fp-in-b{width:${K(60)};height:${K(60)};right:${R(162)};bottom:${B(120)}}
.fp-in-dash{width:${K(64)};height:${K(64)};right:${R(92)};bottom:${B(106)}}
.fp-in-jump{width:${K(56)};height:${K(56)};right:${R(102)};bottom:${B(28)}}
.fp-in-interact{width:160px;height:56px;border-radius:14px;right:${R(16)};bottom:${B(190)}}
.fp-in.fp-land .fp-in-interact{right:${R(172)};bottom:${B(24)}}
.fp-in-pause{width:48px;height:48px;right:calc(8px + env(safe-area-inset-right));top:calc(8px + env(safe-area-inset-top))}
`;

// 스킬과 이동 단추의 아이콘(인라인 SVG), 이름, 데스크톱 키 표시
const ICON_ATTR = 'viewBox="0 0 24 24" aria-hidden="true"';
// 스킬 아이콘은 스킬 id가 키다. 단추 칸(skillA, B, C)에 어떤 스킬이 들어가는지는 setKit이 정한다.
const ICONS = {
  // 폭발하는 탄: 불꽃 별 위에 탄 알맹이
  shatter: '<svg ' + ICON_ATTR + '><path d="M12 1l2 5.5L19.5 4 17 9.5 23 12l-6 2.5 2.5 5.5-5.5-2.5L12 23l-2-5.5L4.5 20 7 14.5 1 12l6-2.5L4.5 4 10 6.5z" fill="#ff8a3d"/><circle cx="12" cy="12" r="4.6" fill="#ffe08a"/><circle cx="12" cy="12" r="2" fill="#fff"/></svg>',
  // 내려꽂히는 빛기둥: 기둥, 끝 화살촉, 바닥 고리
  orbital: '<svg ' + ICON_ATTR + '><rect x="9.2" y="0.5" width="5.6" height="14" rx="1.5" fill="#8fe8ff"/><rect x="11" y="0.5" width="2" height="14" fill="#fff"/><path d="M5.5 13.5L12 20.5l6.5-7z" fill="#8fe8ff"/><ellipse cx="12" cy="21.8" rx="9.5" ry="1.8" fill="none" stroke="#8fe8ff" stroke-width="1.4"/></svg>',
  // 내리꽂기: 왼쪽 위에서 오른쪽 아래로 떨어지는 알맹이와 꼬리 두 줄, 닿는 곳의 반원 충격파 두 겹(호박색)
  dive: '<svg ' + ICON_ATTR + '><path d="M2.5 3.5l5.5 6M6.5 1.5l4.5 5" fill="none" stroke="#FFB347" stroke-width="1.8" stroke-linecap="round" opacity=".75"/><circle cx="12.5" cy="13" r="4.2" fill="#FFB347"/><circle cx="13" cy="13.4" r="1.8" fill="#fff"/><path d="M7.5 22a8 8 0 0 1 16 0" fill="none" stroke="#FFB347" stroke-width="1.6" stroke-linecap="round"/><path d="M11.5 22a4 4 0 0 1 8 0" fill="none" stroke="#FFB347" stroke-width="1.6" stroke-linecap="round"/></svg>',
  dash: '<svg ' + ICON_ATTR + '><path d="M3.5 5l8 7-8 7M12.5 5l8 7-8 7" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  jump: '<svg ' + ICON_ATTR + '><path d="M12 21V5M5 11.5L12 4.5l7 7" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
const NAMES = { dash: '대시', jump: '점프' };
const KEYS = { skillA: 'Q', skillB: 'E', skillC: 'R', dash: 'Shift', jump: 'Space' };
const SLOT_BUTTONS = ['skillA', 'skillB', 'skillC'];   // 스킬 칸 순서(캐릭터 표의 skills와 같다)
const KIT_DEFAULT = CHARACTERS[DEFAULT_CHARACTER].skills;

// 단추 이름에 해당하는 아이콘 키와 표시 이름. 스킬 칸은 ids의 스킬 id를 따른다.
function artKey(name, ids) {
  const slot = SLOT_BUTTONS.indexOf(name);
  return slot >= 0 ? ids[slot] : name;
}
function artName(name, ids) {
  const slot = SLOT_BUTTONS.indexOf(name);
  return slot >= 0 ? SKILLS[ids[slot]].name : NAMES[name];
}

const LABELS = { interact: '상호작용', pause: 'II' };
const CLASSES = { skillA: 'fp-in-a', skillB: 'fp-in-b', skillC: 'fp-in-c', dash: 'fp-in-dash', jump: 'fp-in-jump', interact: 'fp-in-interact', pause: 'fp-in-pause' };
const BUTTON_NAMES = ['skillA', 'skillB', 'skillC', 'dash', 'jump', 'interact', 'pause'];

export function createInput(root, input, canvas) {
  injectCss('fp-input-css', CSS);

  const wrap = el('div', 'fp-in');
  const stickZone = el('div', 'fp-in-zone fp-in-stick');
  const lookZone = el('div', 'fp-in-zone fp-in-look');
  const base = el('div', 'fp-in-base');
  const knob = el('div', 'fp-in-knob');
  base.appendChild(knob);
  base.hidden = true;
  stickZone.appendChild(base);
  wrap.appendChild(stickZone);
  wrap.appendChild(lookZone);

  const buttons = {};
  const iconEls = {};
  const nameEls = {};
  for (let i = 0; i < BUTTON_NAMES.length; i++) {
    const name = BUTTON_NAMES[i];
    const art = ICONS[artKey(name, KIT_DEFAULT)];
    const b = el('button', 'fp-in-btn ' + CLASSES[name] + (art ? ' fp-skill' : ''), art ? '' : LABELS[name]);
    if (art) {
      const ic = el('span', 'fp-ic');
      ic.innerHTML = art; // 위 상수의 고정 SVG만 넣는다
      const nm = el('span', 'fp-nm', artName(name, KIT_DEFAULT));
      b.appendChild(ic);
      b.appendChild(nm);
      b.appendChild(el('span', 'fp-key', KEYS[name]));
      b.setAttribute('aria-label', artName(name, KIT_DEFAULT));
      iconEls[name] = ic;
      nameEls[name] = nm;
    }
    b.type = 'button';
    b.dataset.tap = name;
    buttons[name] = b;
    wrap.appendChild(b);
  }
  root.appendChild(wrap);

  const cleanups = [];
  const on = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts);
    cleanups.push(() => target.removeEventListener(type, fn, opts));
  };

  // 조이스틱
  let stickId = -1;
  let stickX = 0;
  let stickY = 0;
  let stickRect = null; // pointerdown에서 한 번만 잰다
  let stickVX = 0;
  let stickVY = 0;
  const keys = { up: false, down: false, left: false, right: false };

  function applyMove() {
    let x;
    let y;
    if (stickId !== -1) {
      x = stickVX;
      y = stickVY;
    } else {
      x = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      y = (keys.up ? 1 : 0) - (keys.down ? 1 : 0);
      const len = Math.sqrt(x * x + y * y);
      if (len > 1) { x /= len; y /= len; }
    }
    input.moveX = x;
    input.moveY = y;
  }

  function stickPoint(e) {
    stickRect = stickZone.getBoundingClientRect();
    return { x: e.clientX - stickRect.left, y: e.clientY - stickRect.top };
  }

  on(stickZone, 'pointerdown', (e) => {
    if (!input.enabled || e.pointerType === 'mouse' || stickId !== -1) return;
    e.preventDefault();
    stickId = e.pointerId;
    input.touch = true;
    const p = stickPoint(e);
    stickX = p.x;
    stickY = p.y;
    stickVX = 0;
    stickVY = 0;
    base.style.left = stickX + 'px';
    base.style.top = stickY + 'px';
    knob.style.transform = '';
    base.hidden = false;
    if (stickZone.setPointerCapture) { try { stickZone.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ } }
    applyMove();
  });
  on(stickZone, 'pointermove', (e) => {
    if (e.pointerId !== stickId || !input.enabled) return;
    let dx = e.clientX - (stickRect.left + stickX);
    let dy = e.clientY - (stickRect.top + stickY);
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > STICK_RADIUS) { dx = dx / len * STICK_RADIUS; dy = dy / len * STICK_RADIUS; }
    stickVX = dx / STICK_RADIUS;
    stickVY = -dy / STICK_RADIUS; // 화면 위쪽이 앞
    knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    applyMove();
  });
  const stickEnd = (e) => {
    if (e.pointerId !== stickId) return;
    stickId = -1;
    stickVX = 0;
    stickVY = 0;
    base.hidden = true;
    applyMove();
  };
  on(stickZone, 'pointerup', stickEnd);
  on(stickZone, 'pointercancel', stickEnd);

  // 시점 끌기와 마우스
  let lookId = -1;
  let lastX = 0;
  let lastY = 0;
  on(lookZone, 'pointerdown', (e) => {
    if (!input.enabled) return;
    if (e.pointerType === 'mouse') {
      input.touch = false;
      if (e.button === 2) input.skillA = true;
      else if (e.button === 0 && canvas && canvas.requestPointerLock && document.pointerLockElement !== canvas) {
        try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (err) { /* 무시 */ } // alloc-ok: 입력 사건
      }
      return;
    }
    if (lookId !== -1) return;
    e.preventDefault();
    input.touch = true;
    lookId = e.pointerId;
    lastX = e.clientX;
    lastY = e.clientY;
    if (lookZone.setPointerCapture) { try { lookZone.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ } }
  });
  on(lookZone, 'pointermove', (e) => {
    if (e.pointerId !== lookId || !input.enabled) return;
    input.lookDX += e.clientX - lastX;
    input.lookDY += e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
  });
  const lookEnd = (e) => { if (e.pointerId === lookId) lookId = -1; };
  on(lookZone, 'pointerup', lookEnd);
  on(lookZone, 'pointercancel', lookEnd);
  on(lookZone, 'contextmenu', (e) => e.preventDefault());
  if (canvas) on(canvas, 'contextmenu', (e) => e.preventDefault());

  // 포인터 잠금 중 마우스 이동
  on(document, 'mousemove', (e) => {
    if (!input.enabled || !canvas || document.pointerLockElement !== canvas) return;
    input.lookDX += e.movementX || 0;
    input.lookDY += e.movementY || 0;
  });

  // 단추
  const pressed = {};
  for (let i = 0; i < BUTTON_NAMES.length; i++) {
    const name = BUTTON_NAMES[i];
    const b = buttons[name];
    on(b, 'pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!input.enabled) return;
      if (e.pointerType !== 'mouse') input.touch = true;
      input[name] = true;
      pressed[e.pointerId] = name;
      b.classList.add('fp-down');
    });
    const up = (e) => {
      if (pressed[e.pointerId] === name) delete pressed[e.pointerId];
      b.classList.remove('fp-down');
    };
    on(b, 'pointerup', up);
    on(b, 'pointercancel', up);
    on(b, 'pointerleave', up);
    on(b, 'contextmenu', (e) => e.preventDefault());
  }

  // 키보드
  const KEYMAP = { KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
  const ACTION = { KeyQ: 'skillA', KeyE: 'skillB', KeyR: 'skillC', ShiftLeft: 'dash', ShiftRight: 'dash', Space: 'jump', KeyF: 'interact', Tab: 'bag', Escape: 'pause' };
  on(window, 'keydown', (e) => {
    if (!input.enabled || e.ctrlKey || e.metaKey || e.altKey) return;
    const dir = KEYMAP[e.code];
    const act = ACTION[e.code];
    if (!dir && !act) return;
    e.preventDefault();
    input.touch = false;
    if (dir) {
      keys[dir] = true;
      applyMove();
    } else if (!e.repeat) {
      input[act] = true;
    }
  });
  on(window, 'keyup', (e) => {
    const dir = KEYMAP[e.code];
    if (!dir) return;
    keys[dir] = false;
    applyMove();
  });
  const releasePointers = () => {
    keys.up = keys.down = keys.left = keys.right = false;
    stickId = -1;
    lookId = -1;
    stickVX = 0;
    stickVY = 0;
    knob.style.transform = '';
    base.hidden = true;
    applyMove();
  };
  on(window, 'blur', releasePointers);
  on(document, 'visibilitychange', () => { if (document.hidden) releasePointers(); });

  function resetState() {
    keys.up = keys.down = keys.left = keys.right = false;
    stickId = -1;
    lookId = -1;
    stickVX = 0;
    stickVY = 0;
    base.hidden = true;
    input.moveX = 0;
    input.moveY = 0;
    input.lookDX = 0;
    input.lookDY = 0;
    for (let i = 0; i < BUTTON_NAMES.length; i++) {
      input[BUTTON_NAMES[i]] = false;
      buttons[BUTTON_NAMES[i]].classList.remove('fp-down');
    }
    input.bag = false;
  }

  return {
    buttons,
    setEnabled(flag) {
      input.enabled = !!flag;
      wrap.hidden = !flag;
      if (!flag) {
        resetState();
        if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
      }
    },
    // 스킬 단추 칸(A, B, C)의 아이콘과 이름을 캐릭터의 스킬 id 목록으로 채운다.
    setKit(skillIds) {
      for (let i = 0; i < SLOT_BUTTONS.length; i++) {
        const name = SLOT_BUTTONS[i];
        const art = ICONS[skillIds[i]];
        if (!art || !SKILLS[skillIds[i]]) continue;
        iconEls[name].innerHTML = art; // 위 상수의 고정 SVG만 넣는다
        nameEls[name].textContent = SKILLS[skillIds[i]].name;
        buttons[name].setAttribute('aria-label', SKILLS[skillIds[i]].name);
      }
    },
    setLayout(orientation) {
      wrap.classList.toggle('fp-land', orientation === 'landscape');
    },
    dispose() {
      for (let i = 0; i < cleanups.length; i++) cleanups[i]();
      cleanups.length = 0;
      resetState();
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
    },
  };
}
