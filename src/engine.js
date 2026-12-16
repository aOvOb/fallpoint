// 렌더러, 카메라, 프레임 루프. 브라우저 모듈. 전역 THREE(r128)를 쓴다. 설계 4.21.
import { FOV_PORTRAIT, FOV_LANDSCAPE } from './constants.js';
import { createGlow, FX_LEVELS, GLOW_LAYER } from './glow.js';
import { dedupeVertexState } from './gl_dedupe.js';

// 화려함 단계별 픽셀 비율 상한. 휴대폰(배율 2.6)에서 높음은 가로 915 CSS px를 1373 px로, 보통은 1144 px로, 낮음은 915 px로 그린다.
const MAX_DPR = { high: 1.5, mid: 1.25, low: 1.0 };
const MAX_DT_REAL = 0.1;
const NEAR = 0.25;             // 가까운 면 깊이 값. 0.1이면 모바일의 16비트 깊이 버퍼에서 가까운 겹침면이 지글거린다

export function createEngine(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  if (new URLSearchParams(location.search).get('gl') !== 'raw') dedupeVertexState(renderer.getContext(), canvas);   // gl=raw: 끄고 비교(측정용)
  const camera = new THREE.PerspectiveCamera(FOV_PORTRAIT, 1, NEAR, 400);
  camera.layers.enable(GLOW_LAYER);   // 빛나는 물체(레이어 1)도 주 화면에 그린다
  // 번짐 패스가 render를 여러 번 부르므로 그리기 수는 프레임마다 직접 초기화한다(info()가 한 프레임 전체를 센다)
  renderer.info.autoReset = false;
  const glow = createGlow(renderer);
  // 화려함 단계: main.js가 설정과 질의로 정한다. 시험 페이지는 질의 fx=만 읽는다
  const fxParam = new URLSearchParams(location.search).get('fx');
  let fxLevel = FX_LEVELS.indexOf(fxParam) >= 0 ? fxParam : 'mid';
  glow.setLevel(fxLevel);
  let scene = new THREE.Scene();
  const resizeFns = [];
  const tmp = new THREE.Vector3();
  const upVec = new THREE.Vector3();
  let cssW = 1;
  let cssH = 0;
  let curDpr = 0;
  let running = false;
  let rafId = 0;
  let lastT = -1;
  let onFrameFn = null;
  let idle = false; // 참이면 그릴 필요가 생겼을 때만 그린다(결과, 일시정지 등 정지 화면)
  let dirty = true;

  const engine = {
    renderer,
    camera,
    get scene() { return scene; },
    orientation: 'portrait',
    lastRenderMs: 0,
    lastMainMs: 0,     // 진단: 주 장면 제출 시간(ms)
    lastGlowMs: 0,     // 진단: 번짐 패스 제출 시간(ms)
    mainCalls: 0,      // 진단: 주 장면 그리기 호출 수
    mainTris: 0,
    get width() { return cssW; },    // 논리 크기(CSS 픽셀). DOM을 읽지 않고 쓰도록 노출한다
    get height() { return cssH; },
    halfFovH: 0.8,
    halfFovV: 0.52,
    setScene(s) { scene = s; dirty = true; },
    // 번짐 패스를 한 번 그려 재질을 미리 준비한다(warmUpScene이 주 장면을 그린 직후 부른다)
    warmGlow(s) { glow.render(s, camera); },
    setGlDedupe(v) { const gl = renderer.getContext(); if (gl.__fpDedupeSet) gl.__fpDedupeSet(v); },   // 측정용 켜고 끄기
    get fxLevel() { return fxLevel; },
    // 화려함(high, mid, low)을 바꾼다. 번짐 타깃과 픽셀 비율 상한이 함께 바뀐다.
    setFxLevel(level) {
      if (level === fxLevel || FX_LEVELS.indexOf(level) < 0) return;
      fxLevel = level;
      glow.setLevel(level);
      curDpr = 0;
      engine.resize();
    },
    // 정지 화면이면 true. 켜는 순간 한 번은 그린다.
    setIdle(v) {
      if (v && !idle) dirty = true;
      idle = v;
    },
    start(onFrame) {
      onFrameFn = onFrame;
      if (running) return;
      running = true;
      lastT = -1;
      rafId = requestAnimationFrame(loop);
    },
    stop() {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
    },
    // 캔버스 부모(#app)의 논리 크기를 기준으로 한다(돌려 그려도 clientWidth, clientHeight는 돌리기 전 크기다). 크기가 그대로면 아무것도 하지 않는다.
    resize() {
      const host = canvas.parentElement;
      const w = Math.max(1, Math.round(host && host.clientWidth > 0 ? host.clientWidth : window.innerWidth));
      const h = Math.max(1, Math.round(host && host.clientHeight > 0 ? host.clientHeight : window.innerHeight));
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR[fxLevel]);
      if (w === cssW && h === cssH && dpr === curDpr) return;
      cssW = w;
      cssH = h;
      curDpr = dpr;
      const portrait = cssH >= cssW;
      engine.orientation = portrait ? 'portrait' : 'landscape';
      const fov = portrait ? FOV_PORTRAIT : FOV_LANDSCAPE;
      const aspect = cssW / cssH;
      camera.fov = fov;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      engine.halfFovH = Math.atan(Math.tan(fov * Math.PI / 360) * aspect);
      engine.halfFovV = (fov * Math.PI) / 360;
      renderer.setPixelRatio(dpr);
      renderer.setSize(cssW, cssH, false);
      glow.resize(cssW, cssH);
      dirty = true;
      for (let i = 0; i < resizeFns.length; i++) resizeFns[i]();
    },
    applyCameraPose(pose) {
      dirty = true;
      camera.position.set(pose.x, pose.y, pose.z);
      camera.up.set(0, 1, 0);
      upVec.set(pose.tx, pose.ty, pose.tz);
      camera.lookAt(upVec);
      camera.updateMatrixWorld(true);
    },
    // 월드 좌표를 CSS 픽셀로. 카메라 뒤쪽이면 behind가 true.
    project(x, y, z, out) {
      tmp.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
      out.behind = tmp.z > 0;
      tmp.applyMatrix4(camera.projectionMatrix);
      out.sx = (tmp.x * 0.5 + 0.5) * cssW;
      out.sy = (1 - (tmp.y * 0.5 + 0.5)) * cssH;
      return out;
    },
    info() {
      const i = renderer.info;
      return {
        calls: i.render.calls,
        triangles: i.render.triangles,
        geometries: i.memory.geometries,
        textures: i.memory.textures,
      };
    },
    onResize(fn) { resizeFns.push(fn); },
  };

  function loop(ts) {
    if (!running) return;
    rafId = requestAnimationFrame(loop);
    const t = ts * 0.001;
    let dt = lastT < 0 ? 0 : t - lastT;
    lastT = t;
    if (dt > MAX_DT_REAL) dt = MAX_DT_REAL;
    if (onFrameFn) onFrameFn(dt);
    if (!idle || dirty) {
      const r0 = performance.now();
      renderer.info.reset();
      renderer.render(scene, camera);
      const r1 = performance.now();
      engine.mainCalls = renderer.info.render.calls;
      engine.mainTris = renderer.info.render.triangles;
      glow.render(scene, camera);
      dirty = false;
      const r2 = performance.now();
      engine.lastMainMs = r1 - r0;
      engine.lastGlowMs = r2 - r1;
      engine.lastRenderMs = r2 - r0;   // 진단: 그리기 제출에 쓴 시간(ms). 다음 프레임에 main이 읽는다
    }
  }

  // WebGL 컨텍스트를 잃으면 복원을 허용하고, 진단 errors(main.js의 error 수집)에 남긴다.
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    window.dispatchEvent(new ErrorEvent('error', { message: 'webglcontextlost' }));
  });
  window.addEventListener('resize', engine.resize);
  window.addEventListener('orientationchange', engine.resize);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', engine.resize);
  if (typeof ResizeObserver !== 'undefined' && canvas.parentElement) {
    new ResizeObserver(() => engine.resize()).observe(canvas.parentElement);
  }
  engine.resize();
  return engine;
}
