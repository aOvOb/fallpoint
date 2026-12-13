// 스테이지 지형, 벽, 소품 InstancedMesh, 안개와 하늘, 거점 배경, 해제. 브라우저 모듈. 전역 THREE(r128)를 쓴다. 설계 4.22.
import { PLAY_HALF } from './constants.js';
import { createRng } from './rng.js';
import { clamp, lerp } from './mathx.js';
import { heightAt } from './terrain.js';

const WALL_BOTTOM = -4;
const WALL_TOP = 26;
const WALL_THICK = 8;
const SKY_DIST = 260;
const STAR_DIST = 300;
const SINK = 0.3; // 소품을 지면에 살짝 묻는다

// 스테이지 분위기 표. 하늘, 땅, 안개 색은 stageDef에서 읽고, 빛과 천체만 여기서 정한다(기획 1.4).
const MOODS = {
  plains: {
    hemiSky: 0xffe0c0, hemiGround: 0x8a7468, hemiInt: 1.0,
    sunColor: 0xffb070, sunInt: 0.85, sunDir: [-0.7, 0.42, -0.55],
    body: 'sun', stars: 0, ringTint: 0,
  },
  forest: {
    hemiSky: 0xc4c8e0, hemiGround: 0x4a9a86, hemiInt: 1.05,
    sunColor: 0xb7c4ff, sunInt: 0.8, sunDir: [0.55, 0.6, -0.5],
    body: 'moon', stars: 170, ringTint: 0,
  },
  station: {
    hemiSky: 0x9ac0e8, hemiGround: 0x34465e, hemiInt: 1.1,
    sunColor: 0x9cc8ff, sunInt: 0.65, sunDir: [-0.4, 0.7, 0.55],
    body: 'planet', stars: 230, ringTint: 1,
  },
};
const MOOD_FALLBACK = MOODS.station;

const tmpObj = new THREE.Object3D();
const tmpCol = new THREE.Color();
const colA = new THREE.Color();
const colB = new THREE.Color();

// ---------- 지오메트리 합치기 ----------

// parts: { geo, x, y, z, rx, ry, rz, sx, sy, sz, color(hex 또는 문자열), shade }
// 부품을 한 BufferGeometry로 합친다. 정점 색은 부품 색에 높이 기울기(아래 어둡게, 위 밝게)를 곱한다.
function bake(parts, gradTop, gradLo) {
  const lo = gradLo === undefined ? 0.72 : gradLo;
  const top = gradTop === undefined ? 1.12 : gradTop;
  const posList = [];
  const colList = [];
  let total = 0;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    tmpObj.position.set(p.x || 0, p.y || 0, p.z || 0);
    tmpObj.rotation.set(p.rx || 0, p.ry || 0, p.rz || 0);
    tmpObj.scale.set(p.sx === undefined ? 1 : p.sx, p.sy === undefined ? 1 : p.sy, p.sz === undefined ? 1 : p.sz);
    tmpObj.updateMatrix();
    g.applyMatrix4(tmpObj.matrix);
    const pos = g.attributes.position.array;
    for (let k = 1; k < pos.length; k += 3) {
      if (pos[k] < minY) minY = pos[k];
      if (pos[k] > maxY) maxY = pos[k];
    }
    posList.push(pos);
    colList.push(new THREE.Color(p.color).multiplyScalar(p.shade === undefined ? 1 : p.shade));
    total += pos.length;
    g.dispose();
    p.geo.dispose();
  }
  const position = new Float32Array(total);
  const color = new Float32Array(total);
  const span = maxY - minY || 1;
  let o = 0;
  for (let i = 0; i < posList.length; i++) {
    const pos = posList[i];
    const c = colList[i];
    for (let k = 0; k < pos.length; k += 3) {
      position[o] = pos[k];
      position[o + 1] = pos[k + 1];
      position[o + 2] = pos[k + 2];
      const f = lerp(lo, top, (pos[k + 1] - minY) / span);
      color[o] = c.r * f;
      color[o + 1] = c.g * f;
      color[o + 2] = c.b * f;
      o += 3;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geo.computeVertexNormals();
  return geo;
}

// ---------- 소품 모양 ----------

function shadeOf(base, k) { // 같은 색에서 밝기만 조금 다른 색
  tmpCol.set(base).multiplyScalar(k);
  return tmpCol.getHex();
}

function ringShardGeo(def) {
  const r = def.radius;
  const h = def.height;
  return bake([
    { geo: new THREE.BoxGeometry(r * 0.8, h * 0.62, r * 0.8), x: 0, y: h * 0.31, z: 0, rz: 0.14, ry: 0.5, color: def.color },
    { geo: new THREE.TorusGeometry(r * 0.95, r * 0.17, 5, 9), x: 0, y: h * 0.56, z: 0, rx: 1.25, rz: 0.35, color: shadeOf(def.color, 1.25) },
    { geo: new THREE.BoxGeometry(r * 0.4, r * 0.35, r * 0.5), x: r * 0.85, y: r * 0.17, z: r * 0.35, ry: 0.8, rz: -0.2, color: shadeOf(def.color, 0.8) },
  ]);
}

function deadTreeGeo(def) {
  const r = def.radius;
  const h = def.height;
  return bake([
    { geo: new THREE.CylinderGeometry(r * 0.32, r * 1.05, h, 5), x: 0, y: h * 0.5, z: 0, color: def.color },
    { geo: new THREE.CylinderGeometry(r * 0.06, r * 0.3, h * 0.5, 4), x: r * 0.7, y: h * 0.68, z: 0, rz: -0.9, color: shadeOf(def.color, 1.15) },
    { geo: new THREE.CylinderGeometry(r * 0.05, r * 0.24, h * 0.4, 4), x: -r * 0.55, y: h * 0.8, z: r * 0.2, rz: 0.8, rx: 0.3, color: shadeOf(def.color, 0.9) },
  ]);
}

function crystalGeo(def) {
  const r = def.radius;
  const h = def.height;
  return bake([
    { geo: new THREE.OctahedronGeometry(1, 0), x: 0, y: h * 0.5, z: 0, sx: r, sy: h * 0.5, sz: r, ry: 0.4, color: def.color },
    { geo: new THREE.OctahedronGeometry(1, 0), x: r * 0.95, y: h * 0.2, z: r * 0.3, sx: r * 0.5, sy: h * 0.22, sz: r * 0.5, rz: -0.35, color: shadeOf(def.color, 0.85) },
    { geo: new THREE.OctahedronGeometry(1, 0), x: -r * 0.8, y: h * 0.16, z: -r * 0.4, sx: r * 0.42, sy: h * 0.17, sz: r * 0.42, rz: 0.4, color: shadeOf(def.color, 1.1) },
  ], 1.25, 0.6);
}

function rockStepGeo(def) {
  const r = def.radius;
  const h = def.height;
  return bake([
    { geo: new THREE.CylinderGeometry(r * 0.8, r, h, 6), x: 0, y: h * 0.5, z: 0, ry: 0.3, color: def.color },
    { geo: new THREE.CylinderGeometry(r * 0.45, r * 0.62, h * 0.7, 6), x: r * 0.22, y: h * 1.15, z: -r * 0.1, ry: 0.9, color: shadeOf(def.color, 1.2) },
  ]);
}

function platformGeo(def) {
  const r = def.radius;
  const h = def.height;
  return bake([
    { geo: new THREE.BoxGeometry(r * 2, h + 2, r * 2), x: 0, y: (h - 2) * 0.5, z: 0, color: def.color },
    { geo: new THREE.BoxGeometry(r * 1.7, 0.12, r * 1.7), x: 0, y: h + 0.04, z: 0, color: shadeOf(def.color, 1.35) },
    { geo: new THREE.BoxGeometry(r * 0.5, 0.5, r * 0.5), x: r * 0.55, y: h + 0.3, z: -r * 0.5, color: shadeOf(def.color, 0.8) },
  ], 1.05, 0.7);
}

function glowLineGeo(def) {
  return bake([
    { geo: new THREE.BoxGeometry(def.radius * 2, 0.12 + def.height, 7), x: 0, y: 0, z: 0, color: def.color },
  ], 1, 1);
}

function fallbackGeo(def) {
  return bake([
    { geo: new THREE.BoxGeometry(def.radius * 2, def.height, def.radius * 2), x: 0, y: def.height * 0.5, z: 0, color: def.color },
  ]);
}

const PROP_SHAPES = {
  ringShard: { make: ringShardGeo },
  deadTree: { make: deadTreeGeo },
  crystalA: { make: crystalGeo, glow: 0.45 },
  crystalB: { make: crystalGeo, glow: 0.45 },
  rockStep: { make: rockStepGeo },
  platform: { make: platformGeo },
  glowLine: { make: glowLineGeo, basic: true, lift: 0.12, tilt: true },
};

function makePropMaterial(def, shape) {
  if (shape.basic) return new THREE.MeshBasicMaterial({ vertexColors: true });
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  if (shape.glow) {
    m.emissive = new THREE.Color(def.color);
    m.emissiveIntensity = shape.glow;
  }
  return m;
}

// ---------- 지형과 벽 ----------

function buildTerrainGeo(stageDef, layout) {
  const n = layout.res;
  const cell = layout.cell;
  const stride = n + 1;
  const half = (n * cell) / 2;
  const h = layout.heights;
  const rng = createRng(stageDef.seed + 17);
  const position = new Float32Array(stride * stride * 3);
  const color = new Float32Array(stride * stride * 3);
  colA.set(stageDef.ground[0]);
  colB.set(stageDef.ground[1]);
  const fogCol = new THREE.Color(stageDef.fog.color);
  const ring = new THREE.Color(0x4df0d8);
  const maxH = stageDef.maxHeight || 1;
  for (let iz = 0; iz <= n; iz++) {
    for (let ix = 0; ix <= n; ix++) {
      const i = iz * stride + ix;
      const x = -half + ix * cell;
      const z = -half + iz * cell;
      const y = h[i];
      position[i * 3] = x;
      position[i * 3 + 1] = y;
      position[i * 3 + 2] = z;
      // 경사가 가파르면 어두운 색, 평평하면 밝은 색, 거기에 정점마다 흩뿌린 잡음
      let steep = 0;
      if (ix > 0) steep = Math.max(steep, Math.abs(h[i] - h[i - 1]));
      if (ix < n) steep = Math.max(steep, Math.abs(h[i] - h[i + 1]));
      if (iz > 0) steep = Math.max(steep, Math.abs(h[i] - h[i - stride]));
      if (iz < n) steep = Math.max(steep, Math.abs(h[i] - h[i + stride]));
      const s = clamp(steep / cell / 0.55, 0, 1);
      const patch = Math.sin(x * 0.11 + 1.3) * Math.sin(z * 0.09 - 0.7) * 0.5 + 0.5; // 큰 얼룩
      const t = clamp(s * 0.6 + rng.next() * 0.4 + patch * 0.45 - 0.3 + (1 - y / maxH) * 0.1, 0, 1);
      tmpCol.copy(colA).lerp(colB, t);
      const edge = Math.abs(x) > PLAY_HALF || Math.abs(z) > PLAY_HALF;
      if (edge) tmpCol.multiplyScalar(0.7);
      if (layout.craterRadius > 0 && !edge) {
        // 분화구 가장자리에 청록 발광 띠
        const d = Math.abs(Math.sqrt(x * x + z * z) - layout.craterRadius);
        const g = clamp(1 - d / 2.6, 0, 1);
        if (g > 0) tmpCol.lerp(ring, g * 0.85);
      }
      // 멀리 가는 높은 곳은 안개색을 살짝 섞어 층이 지게
      tmpCol.lerp(fogCol, clamp(y / maxH, 0, 1) * 0.08);
      color[i * 3] = tmpCol.r;
      color[i * 3 + 1] = tmpCol.g;
      color[i * 3 + 2] = tmpCol.b;
    }
  }
  const index = new Uint16Array(n * n * 6);
  let o = 0;
  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) {
      const a = iz * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      if (((ix + iz) & 1) === 0) {
        index[o++] = a; index[o++] = c; index[o++] = b;
        index[o++] = b; index[o++] = c; index[o++] = d;
      } else {
        index[o++] = a; index[o++] = c; index[o++] = d;
        index[o++] = a; index[o++] = d; index[o++] = b;
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeVertexNormals();
  return geo;
}

function buildWallGeo(stageDef) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const low = new THREE.Color(stageDef.ground[1]).multiplyScalar(0.7);
  const high = new THREE.Color(stageDef.fog.color).lerp(new THREE.Color(stageDef.ground[1]), 0.35);
  for (let i = 0; i < pos.count; i++) {
    tmpCol.copy(low).lerp(high, pos.getY(i) + 0.5);
    col[i * 3] = tmpCol.r;
    col[i * 3 + 1] = tmpCol.g;
    col[i * 3 + 2] = tmpCol.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

// ---------- 하늘 ----------

function starsGeo(count, seed, color) {
  const rng = createRng(seed);
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const ang = rng.range(0, Math.PI * 2);
    const y = rng.range(0.12, 1);
    const rr = Math.sqrt(1 - y * y);
    pos[i * 3] = Math.cos(ang) * rr * STAR_DIST;
    pos[i * 3 + 1] = y * STAR_DIST;
    pos[i * 3 + 2] = Math.sin(ang) * rr * STAR_DIST;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color, size: 2.2, sizeAttenuation: false, fog: false });
  return { geo, mat };
}

function skyBodyGeo(kind) {
  if (kind === 'sun') {
    return bake([
      { geo: new THREE.IcosahedronGeometry(30, 1), color: 0xffe2b0 },
      { geo: new THREE.IcosahedronGeometry(42, 0), color: 0xf2a066, shade: 0.9 },
    ], 1, 1);
  }
  if (kind === 'moon') {
    return bake([
      { geo: new THREE.IcosahedronGeometry(22, 1), color: 0xe6e0ff },
      { geo: new THREE.IcosahedronGeometry(30, 0), color: 0x8a76c8, shade: 0.8 },
    ], 1, 1);
  }
  return bake([ // planet: 구와 기울어진 고리
    { geo: new THREE.IcosahedronGeometry(30, 1), color: 0x35607f },
    { geo: new THREE.TorusGeometry(52, 2.2, 4, 28), rx: 1.15, rz: 0.3, color: 0x5fb7c9 },
  ], 1, 1);
}

// 장면에 쓴 지오메트리와 재질을 모아 두고 한꺼번에 해제한다.
function makeTracker() {
  const geos = [];
  const mats = [];
  const meshes = [];
  return {
    geo(g) { geos.push(g); return g; },
    mat(m) { mats.push(m); return m; },
    mesh(m) { meshes.push(m); return m; },
    release(scene) {
      for (let i = 0; i < meshes.length; i++) {
        if (typeof meshes[i].dispose === 'function') meshes[i].dispose(); // InstancedMesh
      }
      for (let i = 0; i < geos.length; i++) geos[i].dispose();
      for (let i = 0; i < mats.length; i++) mats[i].dispose();
      geos.length = 0;
      mats.length = 0;
      meshes.length = 0;
      scene.clear();
    },
  };
}

function addSky(scene, tk, mood, seed) {
  const bodyGeo = tk.geo(skyBodyGeo(mood.body));
  const bodyMat = tk.mat(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  const d = mood.sunDir;
  const len = Math.hypot(d[0], d[1], d[2]);
  body.position.set((d[0] / len) * SKY_DIST, (d[1] / len) * SKY_DIST, (d[2] / len) * SKY_DIST);
  body.frustumCulled = false;
  scene.add(body);
  if (mood.stars > 0) {
    const s = starsGeo(mood.stars, seed + 31, mood.body === 'moon' ? 0xe0d8ff : 0xcfe8ff);
    tk.geo(s.geo);
    tk.mat(s.mat);
    const pts = new THREE.Points(s.geo, s.mat);
    pts.frustumCulled = false;
    scene.add(pts);
  }
}

// ---------- 공개 함수 ----------

export function createStageScene(stageDef, layout) {
  const mood = MOODS[stageDef.id] || MOOD_FALLBACK;
  const tk = makeTracker();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(stageDef.sky);
  scene.fog = new THREE.Fog(stageDef.fog.color, stageDef.fog.near, stageDef.fog.far);

  scene.add(new THREE.HemisphereLight(mood.hemiSky, mood.hemiGround, mood.hemiInt));
  const sun = new THREE.DirectionalLight(mood.sunColor, mood.sunInt);
  sun.position.set(mood.sunDir[0] * 100, mood.sunDir[1] * 100, mood.sunDir[2] * 100);
  scene.add(sun);

  addSky(scene, tk, mood, stageDef.seed);

  // 지형
  const terrainMat = tk.mat(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  const terrain = new THREE.Mesh(tk.geo(buildTerrainGeo(stageDef, layout)), terrainMat);
  terrain.frustumCulled = false;
  scene.add(terrain);

  // 벽 4개(지오메트리와 재질은 하나를 나눠 쓴다)
  const wallGeo = tk.geo(buildWallGeo(stageDef));
  const wallMat = tk.mat(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  const wallH = WALL_TOP - WALL_BOTTOM;
  const wallY = (WALL_TOP + WALL_BOTTOM) / 2;
  const wallC = PLAY_HALF + WALL_THICK / 2;
  const wallLen = (PLAY_HALF + WALL_THICK) * 2;
  const walls = [
    [0, -wallC, wallLen, WALL_THICK], [0, wallC, wallLen, WALL_THICK],
    [-wallC, 0, WALL_THICK, PLAY_HALF * 2], [wallC, 0, WALL_THICK, PLAY_HALF * 2],
  ];
  for (let i = 0; i < walls.length; i++) {
    const w = new THREE.Mesh(wallGeo, wallMat);
    w.position.set(walls[i][0], wallY, walls[i][1]);
    w.scale.set(walls[i][2], wallH, walls[i][3]);
    w.frustumCulled = false;
    scene.add(w);
  }

  // 소품: kind마다 InstancedMesh 1개
  const defs = new Map();
  for (let i = 0; i < stageDef.props.length; i++) defs.set(stageDef.props[i].kind, stageDef.props[i]);
  const byKind = new Map();
  for (let i = 0; i < layout.props.length; i++) {
    const p = layout.props[i];
    let list = byKind.get(p.kind);
    if (!list) { list = []; byKind.set(p.kind, list); }
    list.push(p);
  }
  for (const [kind, list] of byKind) {
    const def = defs.get(kind);
    if (!def) continue;
    const shape = PROP_SHAPES[kind] || { make: fallbackGeo };
    const geo = tk.geo(shape.make(def));
    const mat = tk.mat(makePropMaterial(def, shape));
    const mesh = tk.mesh(new THREE.InstancedMesh(geo, mat, list.length));
    mesh.frustumCulled = false; // r128은 인스턴스 위치를 컬링에 쓰지 않는다
    tmpObj.rotation.order = 'YXZ';
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      let pitch = 0;
      if (shape.tilt) { // 선 방향의 경사에 맞춰 눕힌다
        const hl = 3.5 * p.scale;
        const sx = Math.sin(p.rotY);
        const cz = Math.cos(p.rotY);
        const dy = heightAt(layout, p.x + sx * hl, p.z + cz * hl) - heightAt(layout, p.x - sx * hl, p.z - cz * hl);
        pitch = -Math.atan2(dy, hl * 2);
      }
      tmpObj.position.set(p.x, heightAt(layout, p.x, p.z) + (shape.lift === undefined ? -SINK : shape.lift), p.z);
      tmpObj.rotation.set(pitch, p.rotY, 0);
      tmpObj.scale.set(p.scale, p.scale, p.scale);
      tmpObj.updateMatrix();
      mesh.setMatrixAt(i, tmpObj.matrix);
    }
    tmpObj.rotation.order = 'XYZ';
    mesh.instanceMatrix.needsUpdate = true;
    scene.add(mesh);
  }

  return {
    scene,
    dispose() { tk.release(scene); },
  };
}

export function createHubScene() {
  const tk = makeTracker();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0e1424);
  scene.fog = new THREE.Fog(0x101a30, 40, 160);
  scene.add(new THREE.HemisphereLight(0x9fb4e8, 0x1a2236, 0.95));
  const sun = new THREE.DirectionalLight(0xffc88a, 0.8);
  sun.position.set(-40, 60, 30);
  scene.add(sun);

  const flat = () => tk.mat(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));

  // 바닥 원판
  const floor = new THREE.Mesh(tk.geo(bake([
    { geo: new THREE.CylinderGeometry(70, 80, 6, 14), x: 0, y: -3, z: 0, color: 0x27364a },
    { geo: new THREE.CylinderGeometry(24, 28, 1.2, 10), x: 0, y: 0.3, z: 0, ry: 0.2, color: 0x3a4a60 },
  ], 1.1, 0.7)), flat());
  scene.add(floor);

  // 중앙 낙하점: 떠 있는 팔면체와 고리
  const core = new THREE.Group();
  const coreMesh = new THREE.Mesh(tk.geo(bake([
    { geo: new THREE.OctahedronGeometry(1, 0), x: 0, y: 0, z: 0, sx: 2.4, sy: 3.6, sz: 2.4, color: 0xf2f4f7 },
    { geo: new THREE.TorusGeometry(4.6, 0.22, 4, 20), x: 0, y: 0, z: 0, rx: 1.3, color: 0xffb347 },
  ], 1.15, 0.8)), flat());
  core.add(coreMesh);
  core.position.set(0, 7, 0);
  scene.add(core);

  // 둘레를 도는 파편
  const rng = createRng(4242);
  const shardParts = [];
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2 + rng.range(-0.15, 0.15);
    const r = rng.range(16, 26);
    const s = rng.range(0.7, 1.7);
    shardParts.push({
      geo: new THREE.OctahedronGeometry(1, 0),
      x: Math.cos(ang) * r, y: rng.range(2, 12), z: Math.sin(ang) * r,
      sx: s * 0.6, sy: s * 1.2, sz: s * 0.6, rx: rng.range(-0.5, 0.5), rz: rng.range(-0.5, 0.5),
      color: i % 3 === 0 ? 0x7df9ff : i % 3 === 1 ? 0xb06cff : 0x4aa3ff,
    });
  }
  const shards = new THREE.Mesh(tk.geo(bake(shardParts, 1.2, 0.7)), tk.mat(new THREE.MeshLambertMaterial({
    vertexColors: true, flatShading: true, emissive: new THREE.Color(0x203050), emissiveIntensity: 0.6,
  })));
  scene.add(shards);

  const s = starsGeo(200, 77, 0xdfe8ff);
  tk.geo(s.geo);
  tk.mat(s.mat);
  const pts = new THREE.Points(s.geo, s.mat);
  pts.frustumCulled = false;
  scene.add(pts);

  return {
    scene,
    update(dt) {
      // @hot
      core.rotation.y += dt * 0.35;
      shards.rotation.y -= dt * 0.07;
      // @endhot
    },
    dispose() { tk.release(scene); },
  };
}
