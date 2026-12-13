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
    zenith: 0x26384f, horizon: 0xb78872, ground: [0x655b57, 0x383b46], dust: 0xa78872,
    hemiSky: 0xccddff, hemiGround: 0x635869, hemiInt: 0.92,
    sunColor: 0xffd3a6, sunInt: 1.1, sunDir: [-0.7, 0.3, -0.55],
    body: 'sun', stars: 0,
  },
  forest: {
    zenith: 0x22172f, horizon: 0x655378, ground: [0x345c5d, 0x213446], dust: 0x65968f,
    hemiSky: 0xd2cfef, hemiGround: 0x383653, hemiInt: 1.02,
    sunColor: 0xb0ebff, sunInt: 1.05, sunDir: [0.55, 0.45, -0.5],
    body: 'moon', stars: 120,
  },
  station: {
    zenith: 0x101c31, horizon: 0x3c6177, ground: [0x344357, 0x1e293c], dust: 0x638993,
    hemiSky: 0xb4cff4, hemiGround: 0x454361, hemiInt: 1.06,
    sunColor: 0xacdeff, sunInt: 0.95, sunDir: [-0.4, 0.45, -0.55],
    body: 'planet', stars: 180,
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
    { geo: new THREE.CylinderGeometry(r * 0.37, r * 0.76, h * 0.52, 5), y: h * 0.2, rz: 0.25, color: 0x454858 },
    { geo: new THREE.TorusGeometry(r * 0.7, r * 0.23, 5, 12, Math.PI * 1.52), y: h * 0.52, rx: 0.54, rz: 0.35, color: 0x676772 },
    { geo: new THREE.TorusGeometry(r * 0.78, r * 0.06, 4, 12, Math.PI * 1.45), y: h * 0.54, rx: 0.54, rz: 0.39, color: 0xe3ae78 },
    { geo: new THREE.IcosahedronGeometry(r * 0.49, 0), x: r * 0.69, y: r * 0.18, z: r * 0.32, sy: 0.55, rz: -0.2, color: def.color },
  ]);
}

function deadTreeGeo(def) {
  const r = def.radius;
  const h = def.height;
  return bake([
    { geo: new THREE.CylinderGeometry(r * 0.32, r * 1.05, h, 5), x: 0, y: h * 0.5, z: 0, color: def.color },
    { geo: new THREE.CylinderGeometry(r * 0.06, r * 0.3, h * 0.5, 4), x: r * 0.7, y: h * 0.68, z: 0, rz: -0.9, color: shadeOf(def.color, 1.15) },
    { geo: new THREE.CylinderGeometry(r * 0.05, r * 0.24, h * 0.4, 4), x: -r * 0.55, y: h * 0.8, z: r * 0.2, rz: 0.8, rx: 0.3, color: shadeOf(def.color, 0.9) },
    { geo: new THREE.CylinderGeometry(r * 0.02, r * 0.16, h * 0.26, 4), x: r * 1.15, y: h * 0.82, rz: -0.15, color: 0x8d7870 },
    { geo: new THREE.CylinderGeometry(r * 0.02, r * 0.2, h * 0.27, 4), y: h * 0.43, z: -r * 0.54, rx: -1.1, color: 0x4a444d },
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
    { geo: new THREE.DodecahedronGeometry(1, 0), y: h * 0.31, sx: r, sy: h * 0.65, sz: r, ry: 0.3, color: def.color },
    { geo: new THREE.DodecahedronGeometry(1, 0), x: r * 0.19, y: h * 0.68, z: -r * 0.15, sx: r * 0.72, sy: h * 0.4, sz: r * 0.63, ry: 0.9, rz: 0.22, color: shadeOf(def.color, 1.32) },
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
  // 아치(기둥 2개와 가로대)는 지형 정점 뒤에 이어 붙여 그린다. 그리기 호출을 늘리지 않는다.
  const arches = layout.arches === undefined ? [] : layout.arches;
  const baseV = stride * stride;
  const archV = arches.length * 3 * 8;
  const position = new Float32Array((baseV + archV) * 3);
  const color = new Float32Array((baseV + archV) * 3);
  const mood = MOODS[stageDef.id] || MOOD_FALLBACK;
  colA.set(mood.ground[0]);
  colB.set(mood.ground[1]);
  const fogCol = new THREE.Color(mood.horizon);
  const dust = new THREE.Color(mood.dust);
  const ring = new THREE.Color(0x4df0d8);
  const cliffCol = new THREE.Color(mood.ground[1]).multiplyScalar(0.42);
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
      // 이웃과의 높이 차로 오르막 경사와 내리막 경사를 따로 잰다
      let rise = 0;
      let drop = 0;
      if (ix > 0) { const d = h[i - 1] - y; if (d > rise) rise = d; else if (-d > drop) drop = -d; }
      if (ix < n) { const d = h[i + 1] - y; if (d > rise) rise = d; else if (-d > drop) drop = -d; }
      if (iz > 0) { const d = h[i - stride] - y; if (d > rise) rise = d; else if (-d > drop) drop = -d; }
      if (iz < n) { const d = h[i + stride] - y; if (d > rise) rise = d; else if (-d > drop) drop = -d; }
      const slopeUp = rise / cell;
      const slopeDown = drop / cell;
      const s = clamp(Math.max(slopeUp, slopeDown) / 0.55, 0, 1);
      // 절벽 면: 걷는 경사(0.7)를 넘으면 어둡게, 1.2에서 가장 어둡게
      const cliff = clamp((Math.max(slopeUp, slopeDown) - 0.7) / 0.5, 0, 1);
      const rim = slopeDown >= 0.7 && slopeUp < 0.7;   // 고원 윗면 가장자리
      const foot = slopeUp >= 0.7 && slopeDown < 0.7;  // 절벽 밑
      const zone = layout.zone === undefined ? 0 : layout.zone[i];
      const patch = Math.sin(x * 0.11 + 1.3) * Math.sin(z * 0.09 - 0.7) * 0.5 + 0.5; // 큰 얼룩
      const t = clamp(Math.min(s, 0.5) * 0.85 + rng.next() * 0.18 + patch * 0.56 - 0.22 + (1 - y / maxH) * 0.14, 0, 1);
      tmpCol.copy(colA).lerp(colB, t);
      const seam = Math.sin(y * 1.7 + x * 0.13 + Math.sin(z * 0.11)) * 0.5 + 0.5;
      tmpCol.lerp(dust, seam * seam * 0.27 * (1 - s * 0.6));
      // 단이 높을수록 밝다. 절벽 면은 어둡고, 고원 가장자리는 한 줄 밝게 떠서 단이 읽힌다
      tmpCol.multiplyScalar(0.8 + 0.5 * clamp(y / maxH, 0, 1));
      if (cliff > 0) tmpCol.lerp(cliffCol, cliff * (rim ? 0.3 : foot ? 0.9 : 1));
      if (rim) tmpCol.multiplyScalar(1.2);
      if (zone === 3) { tmpCol.lerp(dust, 0.4); tmpCol.multiplyScalar(1.15); }   // 경사로: 지면보다 밝은 띠
      else if (zone === 4 && rim) tmpCol.lerp(ring, 0.5);                          // 징검 단 윗면 테두리: 가는 발광 선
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
  const index = new Uint16Array(n * n * 6 + arches.length * 3 * 36);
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
  // 아치: 기둥 폭 1.6 m(충돌 반지름 0.8), 가로대는 밑면 높이 5.5 m. 가로대 높이는 점프 정점의 머리 높이보다 높다.
  const stone = new THREE.Color(mood.dust).multiplyScalar(0.75);
  const lintel = new THREE.Color(mood.dust).multiplyScalar(1.1);
  let v = baseV;
  for (let k = 0; k < arches.length; k++) {
    const a = arches[k];
    const dx = Math.cos(a.ang);
    const dz = Math.sin(a.ang);
    const px = -dz;
    const pz = dx;
    const gy = heightAt(layout, a.x, a.z);
    const clear = 5.5;
    for (let side = -1; side <= 1; side += 2) {
      const bx = a.x + px * a.span * side;
      const bz = a.z + pz * a.span * side;
      const by = heightAt(layout, bx, bz) - 0.6;
      const top = gy + clear + 1;
      v = addBox(position, color, index, v, o, bx, (by + top) / 2, bz, dx, dz, 0.8, (top - by) / 2, 0.8, stone);
      o += 36;
    }
    v = addBox(position, color, index, v, o, a.x, gy + clear + 0.5, a.z, dx, dz, a.span + 0.8, 0.5, 0.8, lintel);
    o += 36;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeVertexNormals();
  return geo;
}

// 상자 하나를 정점 8개와 삼각형 12개로 이어 붙인다. 폭은 방향(dx, dz)에 수직, 깊이는 방향 쪽이다.
// 면이 바깥을 보도록 삼각형마다 감는 방향을 확인한다. 다음 정점 번호를 돌려준다.
const BOX_FACES = [
  [0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3],
];
function addBox(position, color, index, v0, o0, cx, cy, cz, dx, dz, hw, hh, hd, col) {
  const px = -dz;
  const pz = dx;
  for (let c = 0; c < 8; c++) {
    const sx = (c & 1) ? 1 : -1;
    const sy = (c & 2) ? 1 : -1;
    const sz = (c & 4) ? 1 : -1;
    const i = (v0 + c) * 3;
    position[i] = cx + px * hw * sx + dx * hd * sz;
    position[i + 1] = cy + hh * sy;
    position[i + 2] = cz + pz * hw * sx + dz * hd * sz;
    color[i] = col.r; color[i + 1] = col.g; color[i + 2] = col.b;
  }
  let o = o0;
  for (let f = 0; f < 6; f++) {
    const q = BOX_FACES[f];
    const a = (v0 + q[0]) * 3;
    const b = (v0 + q[1]) * 3;
    const c = (v0 + q[2]) * 3;
    // 면 법선(삼각형 a, b, c)이 상자 중심에서 면 중심으로 향하는 쪽인지 본다
    const ux = position[b] - position[a];
    const uy = position[b + 1] - position[a + 1];
    const uz = position[b + 2] - position[a + 2];
    const wx = position[c] - position[a];
    const wy = position[c + 1] - position[a + 1];
    const wz = position[c + 2] - position[a + 2];
    const nx = uy * wz - uz * wy;
    const ny = uz * wx - ux * wz;
    const nz = ux * wy - uy * wx;
    const mx = position[a] - cx;
    const my = position[a + 1] - cy;
    const mz = position[a + 2] - cz;
    const out = nx * mx + ny * my + nz * mz >= 0;
    const i0 = v0 + q[0];
    const i1 = v0 + q[1];
    const i2 = v0 + q[2];
    const i3 = v0 + q[3];
    if (out) {
      index[o++] = i0; index[o++] = i1; index[o++] = i2;
      index[o++] = i0; index[o++] = i2; index[o++] = i3;
    } else {
      index[o++] = i0; index[o++] = i2; index[o++] = i1;
      index[o++] = i0; index[o++] = i3; index[o++] = i2;
    }
  }
  return v0 + 8;
}

function buildWallGeo(mood) {
  const geo = new THREE.BoxGeometry(1, 1, 1, 24, 2, 1);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const low = new THREE.Color(mood.ground[1]).multiplyScalar(0.7);
  const high = new THREE.Color(mood.horizon).lerp(new THREE.Color(mood.ground[1]), 0.65);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const level = pos.getY(i) + 0.5;
    const ridge = 0.71 + Math.sin(x * 22 + 0.4) * 0.11 + Math.cos(x * 53) * 0.07;
    pos.setY(i, level * ridge - 0.5);
    tmpCol.copy(low).lerp(high, level).multiplyScalar(0.89 + 0.11 * Math.cos(x * 45));
    col[i * 3] = tmpCol.r;
    col[i * 3 + 1] = tmpCol.g;
    col[i * 3 + 2] = tmpCol.b;
  }
  geo.computeVertexNormals();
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
      { geo: new THREE.SphereGeometry(17, 24, 12), color: 0xffe4b8 },
    ], 1, 1);
  }
  if (kind === 'moon') {
    return bake([
      { geo: new THREE.IcosahedronGeometry(18, 2), color: 0xcabbe9 },
    ], 1.12, 0.62);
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
  const sky = tk.mat(new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    uniforms: {
      zenith: { value: new THREE.Color(mood.zenith) },
      horizon: { value: new THREE.Color(mood.horizon) },
      lightDir: { value: new THREE.Vector3(...mood.sunDir).normalize() },
    },
    vertexShader: `
      varying vec3 ray;
      void main() {
        ray = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w * 0.9999;
      }
    `,
    fragmentShader: `
      uniform vec3 zenith;
      uniform vec3 horizon;
      uniform vec3 lightDir;
      varying vec3 ray;
      void main() {
        vec3 d = normalize(ray);
        vec3 col = mix(horizon, zenith, smoothstep(-0.14, 0.62, d.y));
        float halo = pow(max(0.0, dot(d, lightDir)), 24.0);
        float ring = abs(dot(d, normalize(vec3(0.28, 0.75, 0.6))) - 0.36);
        float arc = smoothstep(0.14, 0.55, d.y) * smoothstep(-0.28, 0.15, d.x);
        col += horizon * (0.42 * halo + 0.55 * arc * (1.0 - smoothstep(0.002, 0.011, ring)));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));
  const dome = new THREE.Mesh(tk.geo(new THREE.SphereGeometry(350, 24, 12)), sky);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  scene.add(dome);
  // 원정 뷰가 새 장면에 붙을 때 심층 낙하의 대기색을 고른다.
  if (mood.dust !== undefined) {
    scene.userData.tintDeepSky = () => {
      sky.uniforms.zenith.value.setHex(0x311b49);
      sky.uniforms.horizon.value.setHex(mood.horizon).lerp(colDeep, 0.48);
      scene.fog.color.copy(sky.uniforms.horizon.value);
    };
  }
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

const colDeep = new THREE.Color(0x76568e);

// ---------- 공개 함수 ----------

export function createStageScene(stageDef, layout) {
  const mood = MOODS[stageDef.id] || MOOD_FALLBACK;
  const tk = makeTracker();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(mood.horizon);
  scene.fog = new THREE.Fog(mood.horizon, stageDef.fog.near + 12, stageDef.fog.far + 16);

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

  // 가장자리는 침식된 절벽 네 면을 한 번에 그린다.
  const wallGeo = tk.geo(buildWallGeo(mood));
  const wallMat = tk.mat(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  const wallH = WALL_TOP - WALL_BOTTOM;
  const wallY = (WALL_TOP + WALL_BOTTOM) / 2;
  const wallC = PLAY_HALF + WALL_THICK / 2;
  const wallLen = (PLAY_HALF + WALL_THICK) * 2;
  const walls = tk.mesh(new THREE.InstancedMesh(wallGeo, wallMat, 4));
  walls.frustumCulled = false;
  const positions = [[0, -wallC], [wallC, 0], [0, wallC], [-wallC, 0]];
  for (let i = 0; i < positions.length; i++) {
    tmpObj.position.set(positions[i][0], wallY, positions[i][1]);
    tmpObj.rotation.set(0, i * Math.PI / 2, 0);
    tmpObj.scale.set(i % 2 ? PLAY_HALF * 2 : wallLen, wallH, WALL_THICK);
    tmpObj.updateMatrix();
    walls.setMatrixAt(i, tmpObj.matrix);
  }
  walls.instanceMatrix.needsUpdate = true;
  scene.add(walls);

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
  addSky(scene, tk, {
    zenith: 0x10182c, horizon: 0x4b566e, sunDir: [-0.55, 0.24, -0.45], stars: 200, body: 'planet',
  }, 77);

  const flat = () => tk.mat(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));

  // 바닥 원판
  const floor = new THREE.Mesh(tk.geo(bake([
    { geo: new THREE.CylinderGeometry(70, 80, 6, 14), x: 0, y: -3, z: 0, color: 0x27364a },
    { geo: new THREE.CylinderGeometry(24, 28, 1.2, 10), x: 0, y: 0.3, z: 0, ry: 0.2, color: 0x3a4a60 },
    { geo: new THREE.TorusGeometry(18, 0.14, 4, 40), y: 1.01, rx: Math.PI / 2, color: 0x59a9ad },
    { geo: new THREE.TorusGeometry(12, 0.19, 4, 24), y: 1.03, rx: Math.PI / 2, color: 0xc48f5c },
    { geo: new THREE.CylinderGeometry(5, 7, 0.65, 8), y: 1.2, color: 0x192c47 },
  ], 1.1, 0.7)), flat());
  scene.add(floor);

  // 중앙 낙하점: 떠 있는 팔면체와 고리
  const core = new THREE.Group();
  const coreMesh = new THREE.Mesh(tk.geo(bake([
    { geo: new THREE.OctahedronGeometry(1, 0), x: 0, y: 0, z: 0, sx: 2.4, sy: 3.6, sz: 2.4, color: 0xf2f4f7 },
    { geo: new THREE.TorusGeometry(4.6, 0.22, 4, 24, Math.PI * 1.66), rx: 1.3, color: 0xffb347 },
    { geo: new THREE.TorusGeometry(5.3, 0.09, 4, 24, Math.PI * 1.75), rx: 1.17, rz: 0.35, color: 0x7df9ff },
  ], 1, 0.58)), tk.mat(new THREE.MeshBasicMaterial({ vertexColors: true })));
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
