// 입력. 터치 조이스틱, 시점 끌기, 터치 단추, 키보드와 마우스, 포인터 잠금. 브라우저 전용 모듈.
import { el, injectCss } from './dom.js';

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
.fp-in-a{width:${K(76)};height:${K(76)};right:${R(16)};bottom:${B(24)}}
.fp-in-b{width:${K(64)};height:${K(64)};right:${R(22)};bottom:${B(112)}}
.fp-in-dash{width:${K(64)};height:${K(64)};right:${R(92)};bottom:${B(106)}}
.fp-in-jump{width:${K(56)};height:${K(56)};right:${R(102)};bottom:${B(28)}}
.fp-in-interact{width:160px;height:56px;border-radius:14px;right:${R(16)};bottom:${B(190)}}
.fp-in.fp-land .fp-in-interact{right:${R(172)};bottom:${B(24)}}
.fp-in-pause{width:48px;height:48px;right:calc(8px + env(safe-area-inset-right));top:calc(8px + env(safe-area-inset-top))}
`;

const LABELS = { skillA: 'A', skillB: 'B', dash: '대시', jump: '점프', interact: '상호작용', pause: 'II' };
const CLASSES = { skillA: 'fp-in-a', skillB: 'fp-in-b', dash: 'fp-in-dash', jump: 'fp-in-jump', interact: 'fp-in-interact', pause: 'fp-in-pause' };
const BUTTON_NAMES = ['skillA', 'skillB', 'dash', 'jump', 'interact', 'pause'];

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
  for (let i = 0; i < BUTTON_NAMES.length; i++) {
    const name = BUTTON_NAMES[i];
    const b = el('button', 'fp-in-btn ' + CLASSES[name], LABELS[name]);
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
  const ACTION = { KeyQ: 'skillA', KeyE: 'skillB', ShiftLeft: 'dash', ShiftRight: 'dash', Space: 'jump', KeyF: 'interact', Tab: 'bag', Escape: 'pause' };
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
