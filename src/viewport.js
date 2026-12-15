// 화면 크기의 한 곳. 보이는 영역(visualViewport)을 읽어 "논리 가로, 세로"를 내주고, 포인터 좌표를 논리 좌표로 바꾼다.
// 논리 크기는 #app이 그려지는 크기다. 터치 기기가 세로로 서 있으면(회전 잠금 등) #app을 시계 방향 90도 돌려 가로로 그린다.
// 이때 논리 가로는 보이는 영역의 높이, 논리 세로는 너비다. 사용자는 휴대폰을 왼쪽으로 눕혀(윗면이 왼쪽) 쥔다.
// CSS는 injectCss가 adaptCss를 거치게 해서, 안전 영역(env)과 vw, vh를 논리 기준으로 바꾸고, 돌린 동안 미디어 쿼리의 가로와 세로를 맞바꾼다.
// 브라우저 API는 함수 안에서만 쓴다(Node 시험이 불러올 수 있게).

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
let mode = 'auto';   // 'auto': 필요하면 돌려 그린다. 'off': 돌리지 않는다

// 설정의 화면 방향. 다음 syncViewport에서 반영된다.
export function setOrientationMode(m) {
  mode = m === 'off' ? 'off' : 'auto';
}

// 돌린 동안의 CSS 보정. 안전 영역은 돌린 방향에 맞게 바꿔 변수로 쓰고, vw와 vh는 논리 크기(--fp-vw, --fp-vh) 기준으로 바꾼다.
export function adaptCss(css) {
  return css
    .replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g, (m, d) => 'var(--fp-sa' + d[0] + ')')
    .replace(/(\d*\.?\d+)(?:d|s|l)?v([wh])\b/g, (m, n, a) => 'calc(var(--fp-v' + a + ',100v' + a + ')*' + (Number(n) / 100) + ')');
}

// 미디어 쿼리의 가로와 세로를 맞바꾼다. 돌린 동안 논리 가로 화면은 실제 화면에서는 세로이기 때문이다.
export function swapMedia(text) {
  return text
    .replace(/orientation:\s*(landscape|portrait)/g, (m, o) => 'orientation:' + (o === 'landscape' ? 'portrait' : 'landscape'))
    .replace(/\b(min|max)-(width|height)\b/g, (m, a, d) => a + '-' + (d === 'width' ? 'height' : 'width'));
}

const mediaOrig = new WeakMap();
// 우리가 넣은 스타일(id가 fp로 시작)의 @media 규칙을 현재 돌림 상태에 맞춘다. injectCss와 돌림 상태가 바뀔 때 부른다.
export function syncMediaRules() {
  const sheets = document.styleSheets;
  for (let i = 0; i < sheets.length; i++) {
    const node = sheets[i].ownerNode;
    if (!node || !node.id || node.id.indexOf('fp') !== 0) continue;
    let rules;
    try { rules = sheets[i].cssRules; } catch (e) { continue; }
    for (let j = 0; j < rules.length; j++) {
      const rule = rules[j];
      if (!rule.media) continue;
      let orig = mediaOrig.get(rule);
      if (orig === undefined) { orig = rule.media.mediaText; mediaOrig.set(rule, orig); }
      const want = vp.rot ? swapMedia(orig) : orig;
      if (rule.media.mediaText !== want) rule.media.mediaText = want;
    }
  }
}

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
// --fp-vw, --fp-vh: 논리 크기. --fp-vx, --fp-vy: 논리 원점. --fp-k: 짧은 변 400 px을 기준으로 한 버튼 크기 배율(0.85~1).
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
  const rot = mode !== 'off' && h > w && isTouchDevice();
  if (w === vp.realW && h === vp.realH && x === viewX && y === viewY && rot === vp.rot) return false;
  const rotChanged = rot !== vp.rot;
  vp.realW = w;
  vp.realH = h;
  viewX = x;
  viewY = y;
  vp.rot = rot;
  vp.w = rot ? h : w;
  vp.h = rot ? w : h;
  vp.ox = rot ? x + w : x;
  vp.oy = y;
  const root = document.documentElement;
  const st = root.style;
  st.setProperty('--fp-vw', vp.w + 'px');
  st.setProperty('--fp-vh', vp.h + 'px');
  st.setProperty('--fp-vx', vp.ox + 'px');
  st.setProperty('--fp-vy', vp.oy + 'px');
  st.setProperty('--fp-rot', rot ? 'rotate(90deg)' : 'none');
  if (rotChanged) {
    root.classList.toggle('fp-rot', rot);
    syncMediaRules();
  }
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
  // 안전 영역 변수. 돌리면 화면 위쪽이 논리 왼쪽, 오른쪽이 논리 위쪽, 아래쪽이 논리 오른쪽, 왼쪽이 논리 아래쪽이 된다.
  const style = document.createElement('style');
  style.id = 'fp-vp-css';
  style.textContent = ':root{--fp-sat:env(safe-area-inset-top,0px);--fp-sar:env(safe-area-inset-right,0px);--fp-sab:env(safe-area-inset-bottom,0px);--fp-sal:env(safe-area-inset-left,0px)}'
    + ':root.fp-rot{--fp-sat:env(safe-area-inset-right,0px);--fp-sar:env(safe-area-inset-bottom,0px);--fp-sab:env(safe-area-inset-left,0px);--fp-sal:env(safe-area-inset-top,0px)}';
  document.head.appendChild(style);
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
