// 화면 크기의 한 곳. 보이는 영역(visualViewport)을 읽어 "논리 가로, 세로"를 내주고, 포인터 좌표를 논리 좌표로 바꾼다.
// 논리 크기는 #app이 그려지는 크기다. 지금은 보이는 영역과 같다. 브라우저 API는 함수 안에서만 쓴다(Node 시험이 불러올 수 있게).

export const vp = {
  w: 1, h: 1,          // 논리 크기(CSS px)
  realW: 1, realH: 1,  // 보이는 영역 크기
  rot: false,          // 참이면 #app을 시계 방향 90도 돌려 그린다
  ox: 0, oy: 0,        // 논리 원점(#app 왼쪽 위 모서리)의 화면 좌표
  lx: 0, ly: 0,        // toLogical 결과
  rl: 0, rt: 0, rr: 0, rb: 0,   // toLogicalRect 결과(왼쪽, 위, 오른쪽, 아래)
};

let viewX = 0;
let viewY = 0;
let changeFn = null;

// 화면 좌표(clientX, clientY)를 #app 안의 논리 좌표로 바꿔 vp.lx, vp.ly에 쓴다. 객체를 만들지 않는다.
// 돌린 상태에서는 논리 x가 화면 아래쪽으로, 논리 y가 화면 왼쪽으로 늘어난다.
export function toLogical(cx, cy) {
  if (vp.rot) {
    vp.lx = cy - vp.oy;
    vp.ly = vp.ox - cx;
  } else {
    vp.lx = cx - vp.ox;
    vp.ly = cy - vp.oy;
  }
}

// 요소의 화면 사각형을 논리 좌표 사각형으로 바꿔 vp.rl, rt, rr, rb에 쓴다.
export function toLogicalRect(node) {
  const r = node.getBoundingClientRect();
  if (vp.rot) {
    vp.rl = r.top - vp.oy;
    vp.rr = r.bottom - vp.oy;
    vp.rt = vp.ox - r.right;
    vp.rb = vp.ox - r.left;
  } else {
    vp.rl = r.left - vp.ox;
    vp.rr = r.right - vp.ox;
    vp.rt = r.top - vp.oy;
    vp.rb = r.bottom - vp.oy;
  }
}

// 터치 기기인가. 마우스가 주 입력인 컴퓨터는 아니다.
let coarseMq = null;
let fineMq = null;
export function isTouchDevice() {
  if (!window.matchMedia) return false;
  if (!coarseMq) {
    coarseMq = window.matchMedia('(pointer:coarse)');
    fineMq = window.matchMedia('(pointer:fine)');
  }
  if (coarseMq.matches) return true;
  return (navigator.maxTouchPoints || 0) > 0 && !fineMq.matches;
}

// 보이는 영역을 읽어 vp와 CSS 변수에 반영한다. 바뀌었으면 true.
// --fp-vw, --fp-vh: 논리 크기. --fp-vx, --fp-vy: 논리 원점. --fp-k: 짧은 변 400 px을 기준으로 한 단추 크기 배율(0.85~1).
export function readViewport() {
  const v = window.visualViewport;
  // 설치한 앱(전체 화면)에서는 visualViewport가 실제보다 크게 남는 때가 있다. innerWidth, innerHeight보다 크면 작은 쪽을 따른다.
  let w = v ? v.width : window.innerWidth;
  let h = v ? v.height : window.innerHeight;
  if (window.innerWidth > 0 && window.innerWidth < w) w = window.innerWidth;
  if (window.innerHeight > 0 && window.innerHeight < h) h = window.innerHeight;
  w = Math.max(1, w);
  h = Math.max(1, h);
  const x = v ? v.offsetLeft : 0;
  const y = v ? v.offsetTop : 0;
  if (w === vp.realW && h === vp.realH && x === viewX && y === viewY) return false;
  vp.realW = w;
  vp.realH = h;
  viewX = x;
  viewY = y;
  vp.w = w;
  vp.h = h;
  vp.ox = x;
  vp.oy = y;
  const st = document.documentElement.style;
  st.setProperty('--fp-vw', vp.w + 'px');
  st.setProperty('--fp-vh', vp.h + 'px');
  st.setProperty('--fp-vx', vp.ox + 'px');
  st.setProperty('--fp-vy', vp.oy + 'px');
  st.setProperty('--fp-k', String(Math.round(Math.max(0.85, Math.min(1, Math.min(vp.w, vp.h) / 400)) * 100) / 100));
  return true;
}

export function syncViewport() {
  if (readViewport() && changeFn) changeFn();
}

// 크기가 바뀔 때마다 fn을 부른다.
export function onViewportChange(fn) {
  changeFn = fn;
}

// 첫 읽기와 이벤트 연결.
export function initViewport() {
  readViewport();
  window.addEventListener('resize', syncViewport);
  window.addEventListener('orientationchange', () => { syncViewport(); setTimeout(syncViewport, 300); });
  // 전체 화면 전환, 주소창과 시스템 막대 변화는 resize가 늦거나 빠지기도 한다. 몇 번 더 읽고, 이후에도 1초마다 확인한다.
  const later = () => { syncViewport(); setTimeout(syncViewport, 150); setTimeout(syncViewport, 600); setTimeout(syncViewport, 1500); };
  document.addEventListener('fullscreenchange', later);
  window.addEventListener('pageshow', later);
  window.addEventListener('focus', later);
  setInterval(syncViewport, 1000);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncViewport);
    window.visualViewport.addEventListener('scroll', syncViewport);
  }
}
