// 스테이지 지형, 벽, 소품 InstancedMesh, 안개와 하늘, 거점 배경, 해제. 브라우저 모듈. 전역 THREE(r128)를 쓴다. 설계 4.22.
import { PLAY_HALF } from './constants.js';
import { createRng } from './rng.js';
import { clamp, lerp } from './mathx.js';
import { heightAt } from './terrain.js';

const WALL_BOTTOM = -4;
const WALL_THICK = 8;
const SKY_DIST = 260;
const STAR_DIST = 300;
const SINK = 0.3; // 소품을 지면에 살짝 묻는다

// 지면의 명암과 천공의 색을 구역마다 따로 정한다.
const MOODS = {
  plains: {
    zenith: 0x233655, horizon: 0xd4946c, ground: [0xa17a61, 0x5f5354], dust: 0xd1aa7d,
    cliff: 0x49343c, low: 0x463f4a, scatter: [0x84684e, 0xb39263], skyline: 0x62617b, wallTop: 17,
    hemiSky: 0xccddff, hemiGround: 0x635869, hemiInt: 0.92,
    sunColor: 0xffd3a6, sunInt: 1.1, sunDir: [-0.7, 0.3, -0.55],
    body: 'sun', stars: 0,
  },
  forest: {
    zenith: 0x241732, horizon: 0x8e6797, ground: [0x518982, 0x304c60], dust: 0x88beb0,
    cliff: 0x393452, low: 0x1d3947, scatter: [0x527c80, 0x77a6a1], skyline: 0x4c3c65, wallTop: 24,
    hemiSky: 0xd2cfef, hemiGround: 0x383653, hemiInt: 1.02,
    sunColor: 0xb0ebff, sunInt: 1.05, sunDir: [0.55, 0.45, -0.5],
    body: 'moon', stars: 120,
  },
  station: {
    zenith: 0x10192c, horizon: 0x577f95, ground: [0x62778a, 0x354658], dust: 0x90a2a7,
    cliff: 0x282737, low: 0x233240, scatter: [0x586b78, 0x8d8b7a], skyline: 0x354961, wallTop: 20,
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
  const position = new Float32Array((baseV * 2 + archV) * 3);
  const color = new Float32Array(position.length);
  const cliffVertex = new Uint16Array(baseV);
  // 절벽 정점은 1. 지층 띠 셰이더가 절벽 면에만 줄무늬를 넣는다.
  const strata = new Float32Array(baseV * 2 + archV);
  const mood = MOODS[stageDef.id] || MOOD_FALLBACK;
  colA.set(mood.ground[0]);
  colB.set(mood.ground[1]);
  const dust = new THREE.Color(mood.dust);
  const low = new THREE.Color(mood.low);
  const ring = new THREE.Color(0x4df0d8);
  const cliffCol = new THREE.Color(mood.cliff);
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
      const rim = slopeDown > 1 && slopeUp <= 1;
      const foot = slopeUp > 1 && slopeDown <= 1;
      const zone = layout.zone === undefined ? 0 : layout.zone[i];
      const patch = Math.sin(x * 0.12 + Math.cos(z * 0.23)) * Math.sin(z * 0.16 - x * 0.08);
      const drift = Math.sin(x * 0.43 + z * 0.65 + 1.7 * Math.sin(z * 0.11));
      const panel = stageDef.id === 'station' && (ix % 8 === 0 || iz % 8 === 0);
      const grain = rng.range(-0.07, 0.07);
      tmpCol.copy(colA).lerp(colB, clamp(0.45 + patch * 0.42 + drift * 0.13 + grain, 0, 1));
      const dx = (h[i + (ix < n ? 1 : 0)] - h[i - (ix > 0 ? 1 : 0)]) / (2 * cell);
      const dz = (h[i + (iz < n ? stride : 0)] - h[i - (iz > 0 ? stride : 0)]) / (2 * cell);
      const light = clamp(dx * mood.sunDir[0] + dz * mood.sunDir[2], -0.22, 0.22);
      tmpCol.multiplyScalar(0.9 + clamp(y / maxH, 0, 1) * 0.24 - light);
      if (panel) tmpCol.multiplyScalar(0.77);
      if (zone === 2) tmpCol.lerp(low, 0.64);
      if (foot) tmpCol.lerp(low, 0.44);
      if (zone === 3) tmpCol.lerp(dust, 0.48);
      if (rim) tmpCol.lerp(dust, zone === 4 ? 0.76 : 0.53);
      const edge = Math.abs(x) > PLAY_HALF || Math.abs(z) > PLAY_HALF;
      if (edge) tmpCol.multiplyScalar(0.7);
      if (layout.craterRadius > 0 && !edge) {
        // 분화구 가장자리에 청록 발광 띠
        const d = Math.abs(Math.sqrt(x * x + z * z) - layout.craterRadius);
        const g = clamp(1 - d / 2.6, 0, 1);
        if (g > 0) tmpCol.lerp(ring, g * 0.85);
      }
      color[i * 3] = tmpCol.r;
      color[i * 3 + 1] = tmpCol.g;
      color[i * 3 + 2] = tmpCol.b;
    }
  }
  const index = new Uint16Array(n * n * 6 + arches.length * 3 * 36);
  let o = 0;
  let v = baseV;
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
  // 같은 점을 공유하는 윗면과 절벽에 서로 다른 색을 준다. 삼각형과 높이는 그대로다.
  for (let k = 0; k < o; k += 3) {
    const a = index[k] * 3;
    const b = index[k + 1] * 3;
    const c = index[k + 2] * 3;
    const ux = position[b] - position[a];
    const uz = position[b + 2] - position[a + 2];
    const uy = position[b + 1] - position[a + 1];
    const wx = position[c] - position[a];
    const wz = position[c + 2] - position[a + 2];
    const wy = position[c + 1] - position[a + 1];
    const nx = uy * wz - uz * wy;
    const nz = ux * wy - uy * wx;
    if (nx * nx + nz * nz <= cell ** 4) continue;
    for (let j = k; j < k + 3; j++) {
      const src = index[j];
      if (!cliffVertex[src]) {
        cliffVertex[src] = v++;
        strata[cliffVertex[src]] = 1;
        const from = src * 3;
        const to = cliffVertex[src] * 3;
        const x = position[from];
        const y = position[from + 1];
        const z = position[from + 2];
        position[to] = x;
        position[to + 1] = y;
        position[to + 2] = z;
        const band = 0.5 + 0.5 * Math.sin(y * 2.5 + Math.sin(x * 0.23 + z * 0.14));
        tmpCol.copy(cliffCol).lerp(dust, 0.07 + 0.21 * band * band);
        color[to] = tmpCol.r;
        color[to + 1] = tmpCol.g;
        color[to + 2] = tmpCol.b;
      }
      index[j] = cliffVertex[src];
    }
  }
  // 아치: 기둥 폭 1.6 m(충돌 반지름 0.8), 가로대는 밑면 높이 5.5 m. 가로대 높이는 점프 정점의 머리 높이보다 높다.
  const stone = new THREE.Color(mood.dust).multiplyScalar(0.75);
  const lintel = new THREE.Color(mood.dust).multiplyScalar(1.1);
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
  geo.setAttribute('position', new THREE.BufferAttribute(position.subarray(0, v * 3), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(color.subarray(0, v * 3), 3));
  geo.setAttribute('strata', new THREE.BufferAttribute(strata.subarray(0, v), 1));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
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

function addGroundScatter(scene, tk, stageDef, layout, mood) {
  const rng = createRng(stageDef.seed + 753);
  const station = stageDef.id === 'station';
  const plains = stageDef.id === 'plains';
  // 작은 재가닥, 유리 파편, 금속 조각을 한 번에 그린다.
  const geo = tk.geo(bake([
    { geo: new THREE.TetrahedronGeometry(1), x: -0.15, sx: 0.18, sy: plains ? 0.42 : 0.21,
      sz: 0.2, y: 0.12, rz: -0.24, color: 0xc6c6c6 },
    { geo: new THREE.TetrahedronGeometry(1), x: 0.13, sx: station ? 0.38 : 0.15,
      sy: station ? 0.12 : 0.34, sz: 0.18, y: 0.07, rz: 0.4, color: 0xffffff },
  ], 1, 0.56));
  const mat = tk.mat(new THREE.MeshBasicMaterial({ vertexColors: true }));
  const limit = 192;
  const scatter = tk.mesh(new THREE.InstancedMesh(geo, mat, limit));
  const a = new THREE.Color(mood.scatter[0]);
  const b = new THREE.Color(mood.scatter[1]);
  const { cell, res } = layout;
  const half = res * cell * 0.5;
  let count = 0;
  for (let attempt = 0; attempt < limit * 5 && count < limit; attempt++) {
    const x = rng.range(-PLAY_HALF + 2, PLAY_HALF - 2);
    const z = rng.range(-PLAY_HALF + 2, PLAY_HALF - 2);
    const ix = clamp(Math.round((x + half) / cell), 0, res);
    const iz = clamp(Math.round((z + half) / cell), 0, res);
    const zone = layout.zone?.[iz * (res + 1) + ix] ?? 0;
    if (zone > 1 || Math.sin(x * 0.29 + Math.cos(z * 0.37)) + Math.sin(z * 0.21) < -0.25) continue;
    const y = heightAt(layout, x, z);
    const span = 0.65;
    if (Math.abs(heightAt(layout, x - span, z) - y) > 0.21 ||
        Math.abs(heightAt(layout, x + span, z) - y) > 0.21 ||
        Math.abs(heightAt(layout, x, z - span) - y) > 0.21 ||
        Math.abs(heightAt(layout, x, z + span) - y) > 0.21) continue;
    const size = rng.range(0.65, 1.4);
    tmpObj.position.set(x, y + 0.025, z);
    tmpObj.rotation.set(0, rng.range(0, Math.PI * 2), 0);
    tmpObj.scale.setScalar(size);
    tmpObj.updateMatrix();
    scatter.setMatrixAt(count, tmpObj.matrix);
    scatter.setColorAt(count++, tmpCol.copy(a).lerp(b, rng.next()));
  }
  scatter.count = count;
  scatter.frustumCulled = false;
  scene.add(scatter);
}

// ---------- 부양구 ----------

const PAD_COLOR = 0x7df9ff;
const PAD_BASE_R = 2.0;

// 부양구 받침, 상승 기류 기둥, 착지 고리를 각각 InstancedMesh 1개로 그린다(수직 설계 4장, 호출 3개).
// 기둥은 정점 색을 아래에서 위로 어둡게 해 더하기 혼합으로 사라지게 한다. 착지 고리는 착지점 지면에 눕는다.
function addPads(scene, tk, layout) {
  const pads = layout.pads;
  if (pads === undefined || pads.length === 0) return;
  const baseGeo = tk.geo(bake([
    { geo: new THREE.CylinderGeometry(PAD_BASE_R, PAD_BASE_R + 0.25, 0.5, 20), y: 0.15, color: 0x3d5361 },
    { geo: new THREE.CylinderGeometry(PAD_BASE_R * 0.72, PAD_BASE_R * 0.72, 0.06, 20), y: 0.43, color: PAD_COLOR },
    { geo: new THREE.CylinderGeometry(0.3, 0.3, 0.08, 10), y: 0.45, color: 0xffffff },
  ], 1, 1));
  const baseMat = tk.mat(new THREE.MeshBasicMaterial({ vertexColors: true }));
  const bases = tk.mesh(new THREE.InstancedMesh(baseGeo, baseMat, pads.length));
  const colGeo = tk.geo(bake([
    { geo: new THREE.CylinderGeometry(1.3, 1.7, 1, 16, 1, true), y: 0.5, color: PAD_COLOR },
  ], 0, 0.8));
  const colMat = tk.mat(new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
  }));
  const cols = tk.mesh(new THREE.InstancedMesh(colGeo, colMat, pads.length));
  const ringGeo = tk.geo(bake([
    { geo: new THREE.RingGeometry(1.6, 2.4, 28), rx: -Math.PI / 2, color: 0x9dff8a },
    { geo: new THREE.RingGeometry(0.2, 0.55, 12), rx: -Math.PI / 2, color: 0x9dff8a },
  ], 1, 1));
  const ringMat = tk.mat(new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  const rings = tk.mesh(new THREE.InstancedMesh(ringGeo, ringMat, pads.length));
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    tmpObj.rotation.set(0, 0, 0);
    tmpObj.position.set(p.x, p.y, p.z);
    tmpObj.scale.set(1, 1, 1);
    tmpObj.updateMatrix();
    bases.setMatrixAt(i, tmpObj.matrix);
    // 기둥 높이는 오를 높이의 절반쯤(5~10 m)이라 멀리서도 부양구가 보인다
    tmpObj.scale.set(1, clamp(p.h * 0.55, 5, 10), 1);
    tmpObj.updateMatrix();
    cols.setMatrixAt(i, tmpObj.matrix);
    tmpObj.position.set(p.lx, heightAt(layout, p.lx, p.lz) + 0.12, p.lz);
    tmpObj.scale.set(1, 1, 1);
    tmpObj.updateMatrix();
    rings.setMatrixAt(i, tmpObj.matrix);
  }
  const all = [bases, cols, rings];
  for (let i = 0; i < all.length; i++) {
    all[i].frustumCulled = false;
    all[i].instanceMatrix.needsUpdate = true;
    scene.add(all[i]);
  }
}

// 첨탑(수직 설계 5장): InstancedMesh 1개, 안개 없는 재질. 밑동은 안개색, 꼭대기는 밝게 해 멀리서 하늘에 녹는다.
// 높이 1, 밑면 반지름 1인 뿔대를 인스턴스마다 늘린다.
const SPIRE_SINK = 6;
function addSpires(scene, tk, layout, mood) {
  const spires = layout.spires;
  if (spires === undefined || spires.length === 0) return;
  const g = new THREE.CylinderGeometry(0.42, 1, 1, 7, 6, true);
  g.translate(0, 0.5, 0);
  const pos = g.attributes.position;
  const base = new THREE.Color(mood.horizon);
  const peak = new THREE.Color(mood.horizon).lerp(new THREE.Color(mood.ground[0]), 0.35).multiplyScalar(1.35);
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    c.copy(base).lerp(peak, clamp(pos.getY(i), 0, 1));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const geo = tk.geo(g);
  const mat = tk.mat(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
  const mesh = tk.mesh(new THREE.InstancedMesh(geo, mat, spires.length));
  tmpObj.rotation.set(0, 0, 0);
  for (let i = 0; i < spires.length; i++) {
    const sp = spires[i];
    tmpObj.position.set(sp.x, sp.y - SPIRE_SINK, sp.z);
    tmpObj.rotation.y = i * 0.9;
    tmpObj.scale.set(sp.r, sp.top - sp.y + SPIRE_SINK, sp.r);
    tmpObj.updateMatrix();
    mesh.setMatrixAt(i, tmpObj.matrix);
  }
  tmpObj.rotation.set(0, 0, 0);
  mesh.frustumCulled = false;
  mesh.instanceMatrix.needsUpdate = true;
  scene.add(mesh);
}

// 전망대 표지: 21 m 이상 탑 윗면 한가운데의 기둥과 고리. 올라서면 상자 표시가 멀리까지 켜진다(stage.stepLookout).
function addLookouts(scene, tk, layout) {
  const towers = layout.towers;
  if (towers === undefined) return;
  const list = [];
  for (let i = 0; i < towers.length; i++) if (towers[i].top >= 21) list.push(towers[i]);
  if (list.length === 0) return;
  const geo = tk.geo(bake([
    { geo: new THREE.CylinderGeometry(0.18, 0.18, 4.5, 8), y: 2.25, color: 0xffd36a },
    { geo: new THREE.OctahedronGeometry(0.7), y: 5.1, color: 0xfff2b8 },
    { geo: new THREE.RingGeometry(1.6, 2.1, 24), rx: -Math.PI / 2, y: 0.1, color: 0xffd36a },
  ], 1, 0.8));
  const mat = tk.mat(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }));
  const mesh = tk.mesh(new THREE.InstancedMesh(geo, mat, list.length));
  for (let i = 0; i < list.length; i++) {
    tmpObj.rotation.set(0, 0, 0);
    tmpObj.position.set(list[i].x, list[i].top, list[i].z);
    tmpObj.scale.set(1, 1, 1);
    tmpObj.updateMatrix();
    mesh.setMatrixAt(i, tmpObj.matrix);
  }
  mesh.frustumCulled = false;
  mesh.instanceMatrix.needsUpdate = true;
  scene.add(mesh);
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
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      zenith: { value: new THREE.Color(mood.zenith) },
      horizon: { value: new THREE.Color(mood.horizon) },
      skyline: { value: new THREE.Color(mood.skyline ?? 0x272a49) },
      lightDir: { value: new THREE.Vector3(...mood.sunDir).normalize() },
      skylineStyle: { value: mood.body === 'sun' ? 0 : mood.body === 'moon' ? 1 : 2 },
      deep: { value: 0 },
    },
    vertexShader: `
      varying vec3 ray;
      void main() {
        ray = position - cameraPosition;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w;
      }
    `,
    fragmentShader: `
      uniform vec3 zenith;
      uniform vec3 horizon;
      uniform vec3 skyline;
      uniform vec3 lightDir;
      uniform float skylineStyle;
      uniform float deep;
      varying vec3 ray;
      void main() {
        vec3 d = normalize(ray);
        vec3 col = mix(horizon, zenith, smoothstep(-0.09, 0.52, d.y));
        float halo = pow(max(0.0, dot(d, lightDir)), 18.0);
        float plane = dot(d, normalize(vec3(0.28, 0.75, 0.6)));
        float ring = abs(plane - 0.36);
        float arc = smoothstep(0.04, 0.28, d.y) * smoothstep(-0.7, -0.25, d.x);
        col += horizon * (0.36 * halo + (0.56 + deep * 0.24) * arc *
          (1.0 - smoothstep(0.003, 0.014, ring)));
        float ribbon = abs(plane + 0.13 + 0.04 * sin(d.z * 14.0));
        col += vec3(0.35, 0.13, 0.40) * deep * (1.0 - smoothstep(0.015, 0.11, ribbon))
          * smoothstep(0.01, 0.21, d.y);
        float angle = atan(d.z, d.x + 0.00001);
        float ridge = 0.026 + 0.043 * sin(angle * 5.0) + 0.021 * sin(angle * 13.0 + 1.4);
        if (skylineStyle == 1.0) ridge += 0.095 * pow(max(0.0, cos(angle * 17.0)), 10.0);
        if (skylineStyle == 2.0) ridge += 0.071 * step(0.62, fract(angle * 4.0));
        col = mix(col, mix(skyline, horizon, 0.45),
          (1.0 - smoothstep(ridge, ridge + 0.008, d.y)) * smoothstep(-0.17, -0.05, d.y));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));
  const dome = new THREE.Mesh(tk.geo(new THREE.SphereGeometry(350, 24, 12)), sky);
  // 불투명 물체를 먼저 그려 하늘의 픽셀 연산을 줄인다.
  dome.renderOrder = 10;
  dome.frustumCulled = false;
  scene.add(dome);
  // 원정 뷰가 새 장면에 붙을 때 심층 낙하의 대기색을 고른다.
  if (mood.dust !== undefined) {
    scene.userData.tintDeepSky = () => {
      sky.uniforms.deep.value = 1;
      sky.uniforms.zenith.value.setHex(0x221438);
      sky.uniforms.horizon.value.setHex(mood.horizon).lerp(colDeep, 0.78);
      sky.uniforms.skyline.value.setHex(0x47305e);
      scene.fog.color.setHex(mood.horizon).lerp(colDeep, 0.49);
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

const colDeep = new THREE.Color(0xab70bd);

// ---------- 공개 함수 ----------

export function createStageScene(stageDef, layout) {
  const mood = MOODS[stageDef.id] || MOOD_FALLBACK;
  const tk = makeTracker();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(mood.horizon);
  scene.fog = new THREE.Fog(mood.horizon, stageDef.fog.near + 10, stageDef.fog.far);

  scene.add(new THREE.HemisphereLight(mood.hemiSky, mood.hemiGround, mood.hemiInt));
  const sun = new THREE.DirectionalLight(mood.sunColor, mood.sunInt);
  sun.position.set(mood.sunDir[0] * 100, mood.sunDir[1] * 100, mood.sunDir[2] * 100);
  scene.add(sun);

  addSky(scene, tk, mood, stageDef.seed);

  // 지형
  const terrainMat = tk.mat(new THREE.MeshBasicMaterial({ vertexColors: true }));
  // 낮은 지면은 안개를 조금 먼저 받고, 14~35 m 높이는 안개를 덜 받아(최대 0.55배) 높은 층이 멀리서도 읽힌다.
  // 절벽 면에는 세계 높이 3.5 m마다 가는 어두운 선과 층마다 번갈아 밝기가 다른 띠를 넣는다.
  terrainMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `
        #include <common>
        attribute float strata;
        varying float vStrata;
        varying float vWorldY;
      `)
      .replace('#include <fog_vertex>', `
        #include <fog_vertex>
        vStrata = strata;
        vWorldY = transformed.y;
        #ifdef USE_FOG
          fogDepth *= (1.0 + 0.25 * (1.0 - smoothstep(0.0, 12.0, transformed.y)))
            * (1.0 - 0.45 * smoothstep(14.0, 35.0, transformed.y));
        #endif
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `
        #include <common>
        varying float vStrata;
        varying float vWorldY;
      `)
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        if (vStrata > 0.5) {
          float layer = vWorldY / 3.5;
          float fl = floor(layer + 0.5);
          float line = 1.0 - smoothstep(0.0, 0.07, abs(layer - fl));
          float tint = mod(floor(layer), 2.0) * 0.12;
          diffuseColor.rgb *= (0.9 + tint) * (1.0 - 0.38 * line);
        }
      `);
  };
  const terrain = new THREE.Mesh(tk.geo(buildTerrainGeo(stageDef, layout)), terrainMat);
  terrain.frustumCulled = false;
  scene.add(terrain);
  addGroundScatter(scene, tk, stageDef, layout, mood);

  // 가장자리는 침식된 절벽 네 면을 한 번에 그린다.
  const wallGeo = tk.geo(buildWallGeo(mood));
  const wallMat = tk.mat(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  const wallTop = layout.wallHeight === undefined ? mood.wallTop : layout.wallHeight;
  const wallH = wallTop - WALL_BOTTOM;
  const wallY = (wallTop + WALL_BOTTOM) / 2;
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
  addPads(scene, tk, layout);
  addSpires(scene, tk, layout, mood);
  addLookouts(scene, tk, layout);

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
