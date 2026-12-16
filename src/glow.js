// 빛 번짐 패스. 브라우저 모듈. 전역 THREE(r128)를 쓴다. 미술 방향 문서 2.1.
// 화면을 평소처럼 그린 뒤, 빛나는 물체(레이어 1)만 저해상도 타깃에 다시 그리고 가로, 세로로 흐려 화면에 가산 혼합으로 더한다.
// 가림막(레이어 3, 지형과 벽과 소품)은 같은 패스에서 검정 재질로 바꿔 그려 뒤에 숨은 빛을 가린다.
// 장면 MSAA는 그대로 유지된다. 낮음 단계는 아무것도 하지 않는다(그리기 호출 0).
// 그리기 호출: 보통은 빛나는 물체와 가림막 + 흐림 2 + 합성 1, 높음은 흐림 2를 반 해상도로 한 번 더 한다.
// 확인한 r128 동작:
//  - 패스마다 장면의 조명 수가 다르면 같은 render state를 쓰는 조명 재질이 매 패스 프로그램을 다시 고른다(lights.state.version).
//    그래서 장면이 바뀔 때 조명에 레이어 1과 3을 켠다.
//  - scene.overrideMaterial 하나를 InstancedMesh와 일반 메시에 번갈아 쓰면 instancing 값이 바뀔 때마다 프로그램을 다시 고른다.
//    그래서 가림막은 인스턴스용, 일반용 검정 재질을 따로 두고 메시 재질을 잠깐 바꾼다.
//  - scene.fog를 null로 바꾸면 재질 프로그램이 다시 잡히므로 안개는 색만 검정으로 바꾼다.

export const GLOW_LAYER = 1;
export const OCCLUDER_LAYER = 3;
export const FX_LEVELS = ['high', 'mid', 'low'];

// 타깃 높이(px), 흐림 단계 수, 합성 세기, 흐림 폭 배율, 몇 프레임에 한 번 번짐 이미지를 새로 만드는지(나머지 프레임은 지난 이미지를 그대로 더한다)
// 보통은 2프레임에 한 번이다. 번짐 패스는 장면을 한 번 더 그리는 일이라 휴대폰 CPU에서 가장 큰 덩어리다. 번짐은 흐린 이미지라 한 프레임 늦어도 눈에 띄지 않는다.
const LEVEL = {
  high: { h: 240, steps: 2, k: 1.0, k2: 0.6, spread: 1.6, every: 1 },
  mid: { h: 160, steps: 1, k: 0.85, k2: 0, spread: 1.4, every: 2 },
  low: { h: 0, steps: 0, k: 0, k2: 0, spread: 0, every: 1 },
};

// 자동 낮춤(미술 방향 5.2): 실제 시간으로 FX_AUTO_WINDOW초 동안 센 평균 fps가 FX_AUTO_MIN_FPS 아래면 step이 true를 한 번만 돌려준다.
// THREE를 쓰지 않는다(시험에서 바로 부른다). 0.5초 넘는 끊김(탭 전환, 멈춤)은 그 구간을 버린다.
export const FX_AUTO_MIN_FPS = 40;
export const FX_AUTO_WINDOW = 10;
export function createFxWatch() {
  let t = 0;
  let n = 0;
  let fired = false;
  return {
    reset() { t = 0; n = 0; fired = false; },   // 판을 시작할 때
    pause() { t = 0; n = 0; },                  // 재지 않는 동안(카드 화면, 일시정지): 모으던 구간을 버린다
    step(dtSec) {
      if (fired) return false;
      if (!(dtSec > 0) || dtSec > 0.5) { t = 0; n = 0; return false; }
      t += dtSec;
      n++;
      if (t < FX_AUTO_WINDOW) return false;
      const fps = n / t;
      t = 0;
      n = 0;
      if (fps >= FX_AUTO_MIN_FPS) return false;
      fired = true;
      return true;
    },
    get fired() { return fired; },
  };
}

// 한 단계 낮은 화려함. 더 낮출 수 없으면 null
export function lowerFxLevel(level) {
  return level === 'high' ? 'mid' : level === 'mid' ? 'low' : null;
}

// 빛나는 물체로 표시한다. 레이어 1만 켠다(주 카메라는 0과 1을 본다).
export function markGlow(obj) {
  obj.layers.set(GLOW_LAYER);
  return obj;
}

// 가림막으로 표시한다. 장면 userData에 모아 두고 번짐 패스에서 검정 재질로 바꿔 그린다.
export function markOccluder(scene, mesh) {
  mesh.layers.enable(OCCLUDER_LAYER);
  const list = scene.userData.glowOcc || (scene.userData.glowOcc = []);
  list.push(mesh);
  return mesh;
}

const QUAD_VS = `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// 5번 읽는 가우시안(선형 보간으로 9칸 효과)
const BLUR_FS = `
  uniform sampler2D tex;
  uniform vec2 dir;
  varying vec2 vUv;
  void main() {
    vec2 o1 = dir * 1.3846153846;
    vec2 o2 = dir * 3.2307692308;
    vec3 c = texture2D(tex, vUv).rgb * 0.2270270270;
    c += texture2D(tex, vUv + o1).rgb * 0.3162162162;
    c += texture2D(tex, vUv - o1).rgb * 0.3162162162;
    c += texture2D(tex, vUv + o2).rgb * 0.0702702703;
    c += texture2D(tex, vUv - o2).rgb * 0.0702702703;
    gl_FragColor = vec4(c, 1.0);
  }
`;

const COMP_FS = `
  uniform sampler2D t1;
  uniform sampler2D t2;
  uniform float k1;
  uniform float k2;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(t1, vUv).rgb * k1 + texture2D(t2, vUv).rgb * k2;
    gl_FragColor = vec4(c, 1.0);
  }
`;

function makeTarget(w, h, depth) {
  return new THREE.WebGLRenderTarget(w, h, {
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat,
    depthBuffer: depth, stencilBuffer: false, generateMipmaps: false,
  });
}

function enableLightLayers(o) {
  if (o.isLight) { o.layers.enable(GLOW_LAYER); o.layers.enable(OCCLUDER_LAYER); }
}

export function createGlow(renderer) {
  let lv = LEVEL.mid;
  let cssW = 0;
  let cssH = 0;
  let rtA = null;   // 빛나는 물체를 그리고 흐린 결과(깊이 버퍼 있음)
  let rtB = null;   // 가로 흐림 중간
  let rtC = null;   // 높음: 반 해상도 흐림 결과
  let rtD = null;   // 높음: 반 해상도 가로 흐림 중간
  let lastScene = null;
  let tick = 0;      // 프레임 수. every 프레임에 한 번만 번짐 이미지를 새로 만든다
  let fresh = false; // 번짐 이미지를 한 번이라도 만들었는가(타깃을 새로 만들면 거짓)
  const black = new THREE.MeshBasicMaterial({ color: 0x000000, fog: false });
  const blackInst = new THREE.MeshBasicMaterial({ color: 0x000000, fog: false });
  const fogSave = new THREE.Color();
  const clearSave = new THREE.Color();
  const glowMask = (1 << GLOW_LAYER) | (1 << OCCLUDER_LAYER);
  const saved = [];

  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const blurMat = new THREE.ShaderMaterial({
    uniforms: { tex: { value: null }, dir: { value: new THREE.Vector2() } },
    vertexShader: QUAD_VS, fragmentShader: BLUR_FS, depthTest: false, depthWrite: false,
  });
  const compMat = new THREE.ShaderMaterial({
    uniforms: { t1: { value: null }, t2: { value: null }, k1: { value: 1 }, k2: { value: 0 } },
    vertexShader: QUAD_VS, fragmentShader: COMP_FS, depthTest: false, depthWrite: false,
    transparent: true, blending: THREE.AdditiveBlending,
  });
  const quad = new THREE.Mesh(tri, blurMat);
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  function freeTargets() {
    if (rtA) rtA.dispose();
    if (rtB) rtB.dispose();
    if (rtC) rtC.dispose();
    if (rtD) rtD.dispose();
    rtA = rtB = rtC = rtD = null;
    fresh = false;
  }

  function build() {
    freeTargets();
    if (lv.steps === 0 || cssW <= 0 || cssH <= 0) return;
    const h = lv.h;
    const w = Math.max(1, Math.round(h * cssW / cssH));
    rtA = makeTarget(w, h, true);
    rtB = makeTarget(w, h, false);
    if (lv.steps > 1) {
      const w2 = Math.max(1, w >> 1);
      const h2 = Math.max(1, h >> 1);
      rtC = makeTarget(w2, h2, false);
      rtD = makeTarget(w2, h2, false);
    }
  }

  function pass(mat, target) {
    quad.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCam);
  }

  function blur(src, mid, dst, sx, sy) {
    blurMat.uniforms.tex.value = src.texture;
    blurMat.uniforms.dir.value.set(sx, 0);
    pass(blurMat, mid);
    blurMat.uniforms.tex.value = mid.texture;
    blurMat.uniforms.dir.value.set(0, sy);
    pass(blurMat, dst);
  }

  // @hot
  function render(scene, camera) {
    if (rtA === null) return;
    const update = !fresh || lv.every <= 1 || (tick++ % lv.every) === 0 || scene !== lastScene;
    if (update) { renderBloom(scene, camera); fresh = true; }
    composite();
  }

  function renderBloom(scene, camera) {
    if (scene !== lastScene) {   // 장면이 바뀌면 조명에 번짐 패스 레이어를 켠다(패스마다 조명 수가 같아야 재질을 다시 준비하지 않는다)
      lastScene = scene;
      scene.traverse(enableLightLayers);
    }
    const occ = scene.userData.glowOcc;
    const nOcc = occ === undefined ? 0 : occ.length;
    for (let i = 0; i < nOcc; i++) {
      const m = occ[i];
      saved[i] = m.material;
      m.material = m.isInstancedMesh ? blackInst : black;
    }
    const bg = scene.background;
    scene.background = null;
    const fog = scene.fog;
    if (fog) { fogSave.copy(fog.color); fog.color.setRGB(0, 0, 0); }
    const autoUpdate = scene.autoUpdate;
    scene.autoUpdate = false;   // 행렬은 방금 주 패스에서 갱신했다
    const mask = camera.layers.mask;
    camera.layers.mask = glowMask;
    renderer.getClearColor(clearSave);
    const clearA = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 1);

    renderer.setRenderTarget(rtA);
    renderer.render(scene, camera);

    camera.layers.mask = mask;
    scene.autoUpdate = autoUpdate;
    if (fog) fog.color.copy(fogSave);
    scene.background = bg;
    for (let i = 0; i < nOcc; i++) { occ[i].material = saved[i]; saved[i] = null; }

    const sp = lv.spread;
    blur(rtA, rtB, rtA, sp / rtA.width, sp / rtA.height);
    if (rtC !== null) blur(rtA, rtD, rtC, sp / rtC.width, sp / rtC.height);
    renderer.setClearColor(clearSave, clearA);
  }

  // 흐려 둔 이미지를 화면에 더한다. 번짐 이미지를 새로 만들지 않은 프레임에도 한다.
  function composite() {
    compMat.uniforms.t1.value = rtA.texture;
    compMat.uniforms.t2.value = rtC !== null ? rtC.texture : rtA.texture;
    compMat.uniforms.k1.value = lv.k;
    compMat.uniforms.k2.value = rtC !== null ? lv.k2 : 0;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    pass(compMat, null);
    renderer.autoClear = autoClear;
  }
  // @endhot

  return {
    setLevel(level) {
      const next = LEVEL[level] || LEVEL.mid;
      if (next === lv) return;
      lv = next;
      build();
    },
    resize(w, h) {
      if (w === cssW && h === cssH) return;
      cssW = w;
      cssH = h;
      build();
    },
    render,
    dispose() {
      freeTargets();
      tri.dispose();
      blurMat.dispose();
      compMat.dispose();
      black.dispose();
      blackInst.dispose();
    },
  };
}
