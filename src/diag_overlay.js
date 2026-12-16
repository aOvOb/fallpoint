// 함께하기 진단 표시(브라우저 전용). 원격 콘솔을 볼 수 없는 아이폰에서 스크린숏 한 장으로 원인을 알리려는 것이다.
// error(): 화면 위쪽에 작은 빨간 글로 "오류: 메시지 (파일:줄)"를 계속 보인다. 같은 글이면 다시 쓰지 않는다.
// setText(): ?diag=1일 때 구석에 작은 글로 상태 값을 보인다. 초당 몇 번만 쓴다(DOM을 매 프레임 건드리지 않는다).
import { el, injectCss } from './dom.js';

const CSS = `
.fp-diag-err{position:absolute;left:4px;right:4px;top:calc(2px + env(safe-area-inset-top));z-index:90;pointer-events:none;color:#ff4d4d;font:700 11px/1.25 system-ui,sans-serif;text-shadow:0 0 3px #000,0 1px 2px #000;word-break:break-all;display:none}
.fp-diag-box{position:absolute;left:4px;bottom:calc(2px + env(safe-area-inset-bottom));z-index:90;pointer-events:none;color:#9dffb0;font:10px/1.3 ui-monospace,Menlo,monospace;text-shadow:0 0 3px #000,0 1px 2px #000;white-space:pre;display:none}
`;

// 예외에서 "메시지 (파일:줄)"를 뽑는다. 스택의 첫 위치를 쓴다(사파리는 함수@주소:줄:칸, 크롬은 at 함수 (주소:줄:칸)).
export function describeError(e) {
  const msg = e && e.message ? String(e.message) : String(e);
  const stack = e && e.stack ? String(e.stack) : '';
  const m = /([^\s()@\/\\]+\.m?js):(\d+)(?::\d+)?/.exec(stack);
  const where = m ? m[1] + ':' + m[2] : e && e.filename ? String(e.filename).split('/').pop() + ':' + e.lineno : '';
  return '오류: ' + msg + (where ? ' (' + where + ')' : '');
}

export function createDiagOverlay(root, showBox) {
  injectCss('fp-diag-css', CSS);
  const err = el('div', 'fp-diag-err');
  const box = el('div', 'fp-diag-box');
  root.appendChild(err);
  root.appendChild(box);
  let last = '';
  let lastBox = '';
  let lastAt = 0;
  return {
    error(text) {
      if (text === last) return;
      last = text;
      err.textContent = text;
      err.style.display = 'block';
    },
    setText(text, nowMs) {
      if (!showBox) return;
      if (nowMs - lastAt < 250) return;
      lastAt = nowMs;
      if (text === lastBox) return;
      lastBox = text;
      box.textContent = text;
      box.style.display = 'block';
    },
    hide() { err.style.display = 'none'; box.style.display = 'none'; last = ''; lastBox = ''; },
  };
}
