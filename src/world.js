// 스테이지 지형, 벽, 소품 InstancedMesh, 안개와 하늘, 거점 배경, 해제. 브라우저 모듈. 전역 THREE(r128)를 쓴다. 설계 4.22.
import { PLAY_HALF } from './constants.js';
import { createRng } from './rng.js';
import { clamp, lerp } from './mathx.js';
import { heightAt } from './terrain.js';
import { partsFor, DOORS, OVERLAYS, KIND_INFO, overlayPlan } from './theme_parts.js';
import { CHARACTERS } from './kits.js';
import { markGlow, markOccluder, OCCLUDER_LAYER } from './glow.js';

const WALL_BOTTOM = -4;
const WALL_THICK = 8;
const SKY_DIST = 260;
const STAR_DIST = 300;
const SINK = 0.3; // 소품을 지면에 살짝 묻는다

const tmpObj = new THREE.Object3D();
const tmpCol = new THREE.Color();
const colA = new THREE.Color();
const colB = new THREE.Color();

// ---------- 지오메트리 합치기 ----------

// parts: { geo, x, y, z, rx, ry, rz, sx, sy, sz, color(hex 또는 문자열), shade }
// 부품을 한 BufferGeometry로 합친다. 정점 색은 부품 색에 높이 기울기(아래 어둡게, 위 밝게)를 곱한다.
function bake(parts, gradTop, gradLo, facet) {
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
  if (facet !== undefined) facetLight(position, color, facet);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geo.computeVertexNormals();
  return geo;
}

// 조명 없는(Basic) 재질로 그리는 발광 물체의 면 밝기를 색에 미리 굽는다. 삼각형마다 법선과 빛 방향(facet, 길이 1)으로 밝기를 정한다.
function facetLight(position, color, dir) {
  for (let t = 0; t < position.length; t += 9) {
    const ux = position[t + 3] - position[t];
    const uy = position[t + 4] - position[t + 1];
    const uz = position[t + 5] - position[t + 2];
    const wx = position[t + 6] - position[t];
    const wy = position[t + 7] - position[t + 1];
    const wz = position[t + 8] - position[t + 2];
    let nx = uy * wz - uz * wy;
    let ny = uz * wx - ux * wz;
    let nz = ux * wy - uy * wx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const f = 0.62 + 0.38 * Math.max(0, nx * dir[0] + ny * dir[1] + nz * dir[2]) + 0.1 * ny;
    for (let k = 0; k < 9; k++) color[t + k] *= f;
  }
}

// ---------- 부품 표를 지오메트리로 ----------

function geoOfPart(p) {
  const a = p.args;
  switch (p.shape) {
    case 'box': return new THREE.BoxGeometry(a[0], a[1], a[2]);
    case 'cyl': return new THREE.CylinderGeometry(a[0], a[1], a[2], a[3]);
    case 'cone': return new THREE.CylinderGeometry(0, a[0], a[1], a[2]);
    case 'oct': return new THREE.OctahedronGeometry(1, 0);
    case 'ico': return new THREE.IcosahedronGeometry(1, 0);
    case 'dodeca': return new THREE.DodecahedronGeometry(1, 0);
    case 'torus': return new THREE.TorusGeometry(a[0], a[1], a[2], a[3], a[4]);
    case 'hemi': return new THREE.SphereGeometry(a[0], a[1], Math.max(1, a[1] >> 2), 0, Math.PI * 2, 0, Math.PI / 2);
    default: return new THREE.PlaneGeometry(a[0], a[1]);
  }
}

// theme_parts의 부품 목록을 bake()가 받는 꼴로 바꾼다. 색은 look.palette의 열쇠를 읽는다.
function bakeParts(parts, palette, facet) {
  const list = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const scaled = p.shape === 'oct' || p.shape === 'ico' || p.shape === 'dodeca';
    list.push({
      geo: geoOfPart(p), x: p.x, y: p.y, z: p.z, rx: p.rx, ry: p.ry, rz: p.rz,
      sx: scaled ? p.args[0] : 1, sy: scaled ? p.args[1] : p.shape === 'hemi' ? p.args[2] : 1, sz: scaled ? p.args[2] : 1,
      color: palette[p.color], shade: p.shade,
    });
  }
  return bake(list, undefined, undefined, facet);
}

// 여러 조립품(위치와 y축 회전이 다른)을 지오메트리 하나로 합친다. items: { parts, x, y, z, ry }
function bakeItems(items, palette) {
  const geos = [];
  let total = 0;
  for (let i = 0; i < items.length; i++) {
    const g = bakeParts(items[i].parts, palette);
    geos.push(g);
    total += g.attributes.position.array.length;
  }
  const position = new Float32Array(total);
  const color = new Float32Array(total);
  let o = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const pos = geos[i].attributes.position.array;
    const col = geos[i].attributes.color.array;
    const c = Math.cos(it.ry);
    const s = Math.sin(it.ry);
    for (let k = 0; k < pos.length; k += 3) {
      position[o + k] = pos[k] * c + pos[k + 2] * s + it.x;
      position[o + k + 1] = pos[k + 1] + it.y;
      position[o + k + 2] = -pos[k] * s + pos[k + 2] * c + it.z;
      color[o + k] = col[k]; color[o + k + 1] = col[k + 1]; color[o + k + 2] = col[k + 2];
    }
    o += pos.length;
    geos[i].dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geo.computeVertexNormals();
  return geo;
}

// ---------- 지형과 벽 ----------

function buildTerrainGeo(stageDef, layout) {
  const n = layout.res;
  const cell = layout.cell;
  const stride = n + 1;
  const half = (n * cell) / 2;
  const h = layout.heights;
  const rng = createRng(stageDef.seed + 17);
  const baseV = stride * stride;
  const position = new Float32Array(baseV * 2 * 3);
  const color = new Float32Array(position.length);
  const cliffVertex = new Uint16Array(baseV);
  // 절벽 정점은 1. 지층 띠 셰이더가 절벽 면에만 줄무늬를 넣는다.
  const strata = new Float32Array(baseV * 2);
  const look = stageDef.look;
  const sunDir = look.sun.dir;
  const fields = layout.fields !== undefined && layout.fields.length > 0 ? layout.fields : undefined;
  const lavaRim = new THREE.Color('#1B1517');
  const fieldCol = new THREE.Color(fields === undefined ? '#ffffff' : look.palette[look.palette.field !== undefined ? 'field' : stageDef.gimmick.kind === 'tailwind' ? 'accent' : 'glow']);
  colA.set(look.ground[0]);
  colB.set(look.ground[1]);
  const dust = new THREE.Color(look.rim);
  const low = new THREE.Color(look.low);
  const ring = new THREE.Color(look.palette.glow); // 분화구 가장자리 발광 띠(정거장은 청록, 가마는 주황)
  const cliffCol = new THREE.Color(look.cliff);
  const sunCol = new THREE.Color(look.sun.color);
  const shadeCol = new THREE.Color(look.shade === undefined ? look.low : look.shade);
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
      const panel = look.seam > 0 && (ix % look.seam === 0 || iz % look.seam === 0);
      const grain = rng.range(-0.07, 0.07);
      tmpCol.copy(colA).lerp(colB, clamp(0.45 + patch * 0.42 + drift * 0.13 + grain, 0, 1));
      const dx = (h[i + (ix < n ? 1 : 0)] - h[i - (ix > 0 ? 1 : 0)]) / (2 * cell);
      const dz = (h[i + (iz < n ? stride : 0)] - h[i - (iz > 0 ? stride : 0)]) / (2 * cell);
      // 해 방향 명암(미술 방향 3장 2번): 폭 ±0.38, 밝은 쪽은 해 색으로 최대 12%, 어두운 쪽은 그늘 색으로 최대 25% 섞는다
      const light = clamp(dx * sunDir[0] + dz * sunDir[2], -0.38, 0.38);
      tmpCol.multiplyScalar(0.9 + clamp(y / maxH, 0, 1) * 0.24 - light);
      if (light < 0) tmpCol.lerp(sunCol, -light / 0.38 * 0.12);
      else if (light > 0) tmpCol.lerp(shadeCol, light / 0.38 * 0.25);
      if (panel) tmpCol.multiplyScalar(0.77);
      if (zone === 2) tmpCol.lerp(low, 0.64);
      if (foot) tmpCol.lerp(low, 0.44).lerp(shadeCol, 0.2);   // 절벽 밑동이 바닥과 만나는 자리의 접촉 그늘(SF 방향 4.4)
      // 경사로 색은 주변 3x3 칸의 경사로 비율로 섞어, 사선 경사로 가장자리가 톱니로 켜지고 꺼지지 않게 한다
      let rampK = 0;
      if (layout.zone !== undefined) {
        for (let oz = -1; oz <= 1; oz++) {
          for (let ox = -1; ox <= 1; ox++) {
            const jx = ix + ox;
            const jz = iz + oz;
            if (jx >= 0 && jx <= n && jz >= 0 && jz <= n && layout.zone[jz * stride + jx] === 3) rampK += 1 / 9;
          }
        }
      }
      if (rampK > 0) tmpCol.lerp(dust, 0.48 * rampK);
      if (rim) tmpCol.lerp(dust, (zone === 4 ? 0.76 : 0.53) * (1 - 0.85 * rampK));
      const edge = Math.abs(x) > PLAY_HALF || Math.abs(z) > PLAY_HALF;
      if (edge) tmpCol.multiplyScalar(0.7);
      if (layout.craterRadius > 0 && !edge) {
        // 분화구 가장자리에 청록 발광 띠
        const d = Math.abs(Math.sqrt(x * x + z * z) - layout.craterRadius);
        const g = clamp(1 - d / 2.6, 0, 1);
        if (g > 0) tmpCol.lerp(ring, g * 0.85);
      }
      if (fields !== undefined && !edge) {
        // 기믹 구역 바탕색과 테두리를 정점 색에 굽는다(별도 메시 없음)
        for (let k = 0; k < fields.length; k += 4) {
          const fd = Math.sqrt((x - fields[k]) * (x - fields[k]) + (z - fields[k + 1]) * (z - fields[k + 1]));
          if (fd > fields[k + 2] + (fields[k + 3] === 6 ? 1.0 : 0.5)) continue;
          if (fields[k + 3] === 6) { // 쇳물 못: 안쪽은 발광 주황, 주변 1 m는 어두운 굳은 띠
            if (fd <= fields[k + 2]) tmpCol.lerp(fieldCol, 0.92);
            else tmpCol.lerp(lavaRim, 0.7);
            continue;
          }
          const rimK = clamp(1 - Math.abs(fd - fields[k + 2]) / 0.7, 0, 1);
          tmpCol.lerp(fieldCol, fd <= fields[k + 2] ? 0.38 + rimK * 0.4 : rimK * 0.5);
        }
      }
      color[i * 3] = tmpCol.r;
      color[i * 3 + 1] = tmpCol.g;
      color[i * 3 + 2] = tmpCol.b;
    }
  }
  const index = new Uint16Array(n * n * 6);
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
        // 절벽 면 위아래 그라데이션: 이웃 4칸 높이 범위에서 이 점이 어디쯤인지(0 밑동, 1 꼭대기)로
        // 밑동은 어둡게 하고 그늘 색을 섞고, 꼭대기는 밝게 하고 해 색을 조금 섞는다. 면 안은 정점 사이 보간으로 이어진다.
        const sx = src % stride;
        const sz = (src - sx) / stride;
        let lo = y;
        let hi = y;
        if (sx > 0) { lo = Math.min(lo, h[src - 1]); hi = Math.max(hi, h[src - 1]); }
        if (sx < n) { lo = Math.min(lo, h[src + 1]); hi = Math.max(hi, h[src + 1]); }
        if (sz > 0) { lo = Math.min(lo, h[src - stride]); hi = Math.max(hi, h[src - stride]); }
        if (sz < n) { lo = Math.min(lo, h[src + stride]); hi = Math.max(hi, h[src + stride]); }
        const up = hi - lo > 0.5 ? (y - lo) / (hi - lo) : 0.5;
        tmpCol.multiplyScalar(0.74 + 0.38 * up);
        tmpCol.lerp(shadeCol, 0.3 * (1 - up));
        tmpCol.lerp(sunCol, 0.1 * up);
        if (up > 0.9) tmpCol.multiplyScalar(1.15);   // 윗단 절단면(SF 방향 4.4)
        color[to] = tmpCol.r;
        color[to + 1] = tmpCol.g;
        color[to + 2] = tmpCol.b;
      }
      index[j] = cliffVertex[src];
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position.subarray(0, v * 3), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(color.subarray(0, v * 3), 3));
  geo.setAttribute('strata', new THREE.BufferAttribute(strata.subarray(0, v), 1));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  return geo;
}

function buildWallGeo(look) {
  const geo = new THREE.BoxGeometry(1, 1, 1, 24, 2, 1);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const low = new THREE.Color(look.ground[1]).multiplyScalar(0.7);
  const high = new THREE.Color(look.horizon).lerp(new THREE.Color(look.ground[1]), 0.65);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const level = pos.getY(i) + 0.5;
    let ridge = 0.71 + (Math.sin(x * 22 + 0.4) * 0.11 + Math.cos(x * 53) * 0.07) * look.wall.ridge;
    if (look.wall.steps > 0) ridge = Math.round(ridge * look.wall.steps) / look.wall.steps; // 계단 꼴 윤곽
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

function addGroundScatter(scene, tk, stageDef, layout, look) {
  const rng = createRng(stageDef.seed + 753);
  const station = look.scatterShape === 'plate';
  const plains = look.scatterShape === 'ash';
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
  const a = new THREE.Color(look.scatter[0]);
  const b = new THREE.Color(look.scatter[1]);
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
  // 상승 기류 기둥은 환경 빛이라 플레이어 이펙트보다 어둡게 둔다(밝은 쪽 0.4, 미술 방향 2.4)
  const colGeo = tk.geo(bake([
    { geo: new THREE.CylinderGeometry(1.0, 1.5, 1, 16, 1, true), y: 0.5, color: PAD_COLOR },
  ], 0, 0.4));
  const colMat = tk.mat(new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
  }));
  // 카메라에 가까운 기둥은 화면 한쪽을 크게 덮으므로 어둡게 한다. 시점 깊이 2 m 이하는 0.12배, 12 m 이상은 그대로.
  // 번짐 패스도 같은 재질로 다시 그리므로 번짐도 함께 줄어든다.
  colMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying float vPadDepth;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vPadDepth = -mvPosition.z;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vPadDepth;`)
      .replace('#include <tonemapping_fragment>', `gl_FragColor.rgb *= mix(0.12, 1.0, smoothstep(2.0, 12.0, vPadDepth));
        #include <tonemapping_fragment>`);
  };
  const cols =tk.mesh(new THREE.InstancedMesh(colGeo, colMat, pads.length));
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
  markGlow(cols);
  markGlow(rings);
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
const CLIFF_STYLE = { bands: 0, diagonal: 1, panels: 2, ice: 3, columns: 4 }; // 절벽 결 셰이더 양식 번호
function addSpires(scene, tk, layout, look) {
  const spires = layout.spires;
  if (spires === undefined || spires.length === 0) return;
  // 첨탑 양식(look.spire): 높이 1, 밑면 반지름 1인 단위 도형이다. 인스턴스마다 (r, 높이, r)로 늘리므로 모양은 높이 비율로 정한다.
  const style = look.spire;
  const g = style === 'crystal' ? new THREE.CylinderGeometry(0.05, 1, 1, 5, 2, true)
    : style === 'ring' ? new THREE.CylinderGeometry(0.5, 1, 1, 6, 12, true)
      : style === 'mast' ? new THREE.CylinderGeometry(0.16, 0.8, 1, 5, 2, true)
      : style === 'chimney' ? new THREE.CylinderGeometry(0.75, 1, 1, 8, 4, true)
      : new THREE.CylinderGeometry(0.42, 1, 1, 7, 6, true);
  g.translate(0, 0.5, 0);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (style === 'ring') { // 높이를 따라 고리 모양으로 부푼 마디 3개
      const bulge = 1 + 0.9 * Math.pow(Math.max(0, Math.sin(y * Math.PI * 3 + 0.4)), 6);
      pos.setX(i, pos.getX(i) * bulge); pos.setZ(i, pos.getZ(i) * bulge);
    } else if (style === 'crystal' && y > 0.4 && y < 0.6) { // 가운데가 넓은 큰 수정
      pos.setX(i, pos.getX(i) * 1.25); pos.setZ(i, pos.getZ(i) * 1.25);
    } else if (style === 'lean') { // 위로 갈수록 한쪽으로 기운 승강축
      pos.setX(i, pos.getX(i) + y * 1.6);
    }
  }
  // 먼 실루엣: 밑동은 능선 색과 수평선 색을 55% 섞고, 꼭대기는 능선 색에 천정 색을 25% 섞는다. 해 쪽 면은 facetLight로 밝힌다(미술 방향 3장 5번)
  const skyline = new THREE.Color(look.skyline ?? 0x272a49);
  const base = skyline.clone().lerp(new THREE.Color(look.horizon), 0.55);
  const peak = skyline.clone().lerp(new THREE.Color(look.zenith), 0.25);
  const flatG = g.toNonIndexed();
  g.dispose();
  const fpos = flatG.attributes.position;
  const col = new Float32Array(fpos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < fpos.count; i++) {
    c.copy(base).lerp(peak, clamp(fpos.getY(i), 0, 1));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  const sl = Math.hypot(look.sun.dir[0], look.sun.dir[1], look.sun.dir[2]);
  facetLight(fpos.array, col, [look.sun.dir[0] / sl, look.sun.dir[1] / sl, look.sun.dir[2] / sl]);
  flatG.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const geo = tk.geo(flatG);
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
  markOccluder(scene, mesh);   // 첨탑 뒤의 해가 번져 비치지 않게 가린다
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
    { geo: new THREE.CylinderGeometry(0.18, 0.18, 4.5, 8), y: 2.25, color: 0xffd36a, shade: 0.7 },
    { geo: new THREE.OctahedronGeometry(0.7), y: 5.1, color: 0xfff2b8, shade: 0.7 },
    { geo: new THREE.RingGeometry(1.6, 2.1, 24), rx: -Math.PI / 2, y: 0.1, color: 0xffd36a, shade: 0.7 },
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
  markGlow(mesh);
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
  if (kind === 'ember') { // 연기에 가린 붉은 원반
    return bake([
      { geo: new THREE.SphereGeometry(22, 20, 10), color: 0xd8452a },
    ], 1, 0.7);
  }
  if (kind === 'veiled') { // 구름에 가린 흰 원반
    return bake([
      { geo: new THREE.SphereGeometry(20, 20, 10), color: 0xf4f8fb },
    ], 1, 0.92);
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

const SKYLINE_STYLE = { ridge: 0, spikes: 1, steps: 2, floes: 3, mesa: 4, chimney: 5 };

// arc: 하늘 셰이더에 그리는 가는 고리 선의 세기. 스테이지는 궤도 고리 메시(addOrbitRing)가 대신하므로 0이다
function addSky(scene, tk, look, seed, arc = 1) {
  const sky = tk.mat(new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      zenith: { value: new THREE.Color(look.zenith) },
      horizon: { value: new THREE.Color(look.horizon) },
      skyMid: { value: look.skyMid !== undefined ? new THREE.Color(look.skyMid) : new THREE.Color(look.horizon).lerp(new THREE.Color(look.zenith), 0.5) },
      sunColor: { value: new THREE.Color(look.sun.color ?? look.horizon) },
      skyline: { value: new THREE.Color(look.skyline ?? 0x272a49) },
      lightDir: { value: new THREE.Vector3(...look.sun.dir).normalize() },
      skylineStyle: { value: SKYLINE_STYLE[look.skylineStyle] },
      deep: { value: 0 },
      arcK: { value: arc },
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
      uniform vec3 skyMid;
      uniform vec3 sunColor;
      uniform vec3 skyline;
      uniform vec3 lightDir;
      uniform float skylineStyle;
      uniform float deep;
      uniform float arcK;
      varying vec3 ray;
      void main() {
        vec3 d = normalize(ray);
        // 세 단 하늘: 수평선, 중간 띠, 천정
        vec3 col = mix(horizon, skyMid, smoothstep(-0.09, 0.2, d.y));
        col = mix(col, zenith, smoothstep(0.14, 0.62, d.y));
        float sd = max(0.0, dot(d, lightDir));
        float plane = dot(d, normalize(vec3(0.28, 0.75, 0.6)));
        float ring = abs(plane - 0.36);
        float arc = smoothstep(0.04, 0.28, d.y) * smoothstep(-0.7, -0.25, d.x);
        col += horizon * (arcK * (0.56 + deep * 0.24) * arc * (1.0 - smoothstep(0.003, 0.014, ring)));
        // 해 둘레 번짐 두 겹: 좁고 밝은 것과 넓고 옅은 것. 색은 해 색이다
        col += sunColor * (0.55 * pow(sd, 48.0) + 0.22 * pow(sd, 5.0));
        float ribbon = abs(plane + 0.13 + 0.04 * sin(d.z * 14.0));
        col += vec3(0.35, 0.13, 0.40) * deep * (1.0 - smoothstep(0.015, 0.11, ribbon))
          * smoothstep(0.01, 0.21, d.y);
        float angle = atan(d.z, d.x + 0.00001);
        float ridge = 0.026 + 0.043 * sin(angle * 5.0) + 0.021 * sin(angle * 13.0 + 1.4);
        if (skylineStyle == 1.0) ridge += 0.095 * pow(max(0.0, cos(angle * 17.0)), 10.0);
        if (skylineStyle == 2.0) ridge += 0.071 * step(0.62, fract(angle * 4.0));
        if (skylineStyle == 5.0) ridge = 0.03 + 0.018 * sin(angle * 7.0) + 0.1 * step(0.94, fract(angle * 3.1)) + 0.05 * step(0.9, fract(angle * 5.0 + 0.4));
        if (skylineStyle == 4.0) ridge = 0.03 + 0.02 * sin(angle * 6.0) + 0.05 * step(0.7, fract(angle * 2.5 + 0.1));
        if (skylineStyle == 3.0) ridge = 0.012 + 0.012 * sin(angle * 9.0) + 0.034 * step(0.78, fract(angle * 3.0 + 0.2));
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
  if (look.rim !== undefined) {
    scene.userData.tintDeepSky = () => {
      sky.uniforms.deep.value = 1;
      sky.uniforms.zenith.value.setHex(0x221438);
      sky.uniforms.horizon.value.set(look.horizon).lerp(colDeep, DEEP_SKY_MIX);
      sky.uniforms.skyMid.value.copy(sky.uniforms.horizon.value).lerp(sky.uniforms.zenith.value, 0.5);
      sky.uniforms.skyline.value.setHex(0x47305e);
      scene.fog.color.set(look.horizon).lerp(colDeep, DEEP_FOG_MIX);
    };
  }
  const bodyGeo = tk.geo(skyBodyGeo(look.body));
  const bodyMat = tk.mat(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  const d = look.sun.dir;
  const len = Math.hypot(d[0], d[1], d[2]);
  body.position.set((d[0] / len) * SKY_DIST, (d[1] / len) * SKY_DIST, (d[2] / len) * SKY_DIST);
  body.frustumCulled = false;
  if (look.body === 'sun' || look.body === 'ember' || look.body === 'veiled') markGlow(body);   // 해만 번진다(달과 행성은 아니다)
  scene.add(body);
  if (look.stars > 0) {
    const s = starsGeo(look.stars, seed + 31, look.body === 'moon' ? 0xe0d8ff : 0xcfe8ff);
    tk.geo(s.geo);
    tk.mat(s.mat);
    const pts = new THREE.Points(s.geo, s.mat);
    pts.frustumCulled = false;
    scene.add(pts);
  }
}

const colDeep = new THREE.Color(0xab70bd);
const DEEP_SKY_MIX = 0.3;   // 심층 낙하의 보라색 물들임(하늘 78%에서 30%로, 안개 49%에서 20%로 줄여 테마 색이 남게 한다)
const DEEP_FOG_MIX = 0.2;

// ---------- 소품 그림자 ----------

const PROP_SHADOW_CAP = 160;

function makeShadowTexture() {   // view.js의 발밑 그림자와 같은 방사형 그라데이션
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d');
  const fade = ctx.createRadialGradient(16, 16, 3, 16, 16, 15);
  fade.addColorStop(0, 'rgba(0,0,0,0.78)');
  fade.addColorStop(0.56, 'rgba(0,0,0,0.46)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 32, 32);
  const texture = new THREE.CanvasTexture(canvas);
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  return texture;
}

// 소품과 구조물 밑에 해 반대쪽으로 늘인 원판 그림자를 깐다(미술 방향 2.6). 스테이지를 만들 때 한 번만 채운다.
// list: { x, z, r }. 반경 둘레 네 점의 높이 차가 0.3 m를 넘는 자리는 건너뛴다.
function addPropShadows(scene, tk, layout, look, list) {
  if (list.length === 0) return;
  const d = look.sun.dir;
  const len = Math.hypot(d[0], d[1], d[2]) || 1;
  const hl = Math.hypot(d[0], d[2]) || 1;
  const ax = -d[0] / hl;
  const az = -d[2] / hl;
  const stretch = 1 + 1.2 * (1 - d[1] / len);
  const geo = tk.geo(new THREE.CircleGeometry(1, 14));
  geo.rotateX(-Math.PI / 2);
  const map = makeShadowTexture();
  const mat = tk.mat(new THREE.MeshBasicMaterial({
    color: 0x000000, map, transparent: true, opacity: 0.6, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  tk.geo(map);   // 해제 목록에 넣는다(텍스처도 dispose가 있다)
  const mesh = tk.mesh(new THREE.InstancedMesh(geo, mat, Math.min(PROP_SHADOW_CAP, list.length)));
  let n = 0;
  tmpObj.rotation.set(0, Math.atan2(ax, az), 0);
  for (let i = 0; i < list.length && n < PROP_SHADOW_CAP; i++) {
    const it = list[i];
    const r = it.r;
    const cx = it.x + ax * r * stretch * 0.45;
    const cz = it.z + az * r * stretch * 0.45;
    const y = heightAt(layout, cx, cz);
    if (Math.abs(heightAt(layout, cx - r, cz) - y) > 0.3 || Math.abs(heightAt(layout, cx + r, cz) - y) > 0.3 ||
        Math.abs(heightAt(layout, cx, cz - r) - y) > 0.3 || Math.abs(heightAt(layout, cx, cz + r) - y) > 0.3) continue;
    tmpObj.position.set(cx, y + 0.04, cz);
    tmpObj.scale.set(r, 1, r * stretch);
    tmpObj.updateMatrix();
    mesh.setMatrixAt(n++, tmpObj.matrix);
  }
  tmpObj.rotation.set(0, 0, 0);
  mesh.count = n;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.instanceMatrix.needsUpdate = true;
  scene.userData.propShadow = mesh;   // 화려함 낮음에서 view가 숨긴다
  scene.add(mesh);
}

// ---------- 문과 탑 덧씌움 ----------

// 아치 대신 그리는 문과 탑 윗면 덧씌움을 정적 메시 1개로 합친다. 문은 기둥 충돌 원(terrain의 arches)에 맞추고,
// 덧씌움은 걷는 탑 윗면 가장자리 안쪽 띠에 얹는 그림 전용 장식이다(충돌 없음).
function addDecor(scene, tk, litMat, stageDef, layout, look) {
  const items = [];
  const palette = look.palette;
  const arches = layout.arches === undefined ? [] : layout.arches;
  const door = look.door ? DOORS[look.door] : undefined;
  if (door !== undefined) {
    for (let i = 0; i < arches.length; i++) {
      const a = arches[i];
      const px = -Math.sin(a.ang);
      const pz = Math.cos(a.ang);
      const y = Math.min(heightAt(layout, a.x, a.z), heightAt(layout, a.x + px * a.span, a.z + pz * a.span),
        heightAt(layout, a.x - px * a.span, a.z - pz * a.span));
      // 문 지역 z축이 아치 방향(cos ang, sin ang)을 보게 한다
      items.push({ parts: door(a.span), x: a.x, y, z: a.z, ry: Math.PI / 2 - a.ang });
    }
  }
  const plan = overlayPlan(layout, look.overlay, stageDef.seed);
  for (let i = 0; i < plan.length; i++) {
    const it = plan[i];
    items.push({ parts: OVERLAYS[it.kind](), x: it.x, y: it.y, z: it.z, ry: it.ry });
  }
  if (items.length === 0) return;
  const mesh = tk.mesh(new THREE.Mesh(tk.geo(bakeItems(items, palette)), litMat));
  mesh.frustumCulled = false;
  markOccluder(scene, mesh);
  scene.add(mesh);
}

// ---------- 공개 함수 ----------

// ---------- 하늘의 궤도 고리와 거대 유적(SF 방향 4.3) ----------
// 둘 다 그림 전용이다. 자리 난수는 스테이지 씨앗에서 따로 만든 createRng를 쓴다(run.rng를 쓰지 않는다).
// 하늘 구(addSky)와 같이 세계 원점에 고정되어 있고 카메라를 따라 움직이지 않는다. 카메라 먼 평면 400 안에 둔다.

const ORBIT_R = 300;          // 고리 반지름(원점 중심)
const ORBIT_TILT = 0.28;      // 고리 면 기울기(라디안). 가장 높은 곳이 약 16도(게임 시점 화면 위쪽)
const ORBIT_TUBE = 8;         // 고리 관 반지름. 단면은 지상 고리 조각처럼 오각형이다
const DEG = Math.PI / 180;
// 끊긴 고리: [시작, 끝] 도. 140도 호를 세 토막으로, 틈 두 곳에서 안쪽 골조가 보인다
const ORBIT_SEGS = [[-8, 50], [59, 97], [107, 140]];
const ORBIT_GAPS = [[50, 59], [97, 107]];
const orbA = new THREE.Vector3();
const orbB = new THREE.Vector3();
const orbN = new THREE.Vector3();
const orbP = new THREE.Vector3();
const orbT = new THREE.Vector3();
const orbR = new THREE.Vector3();
const orbM = new THREE.Matrix4();
const orbM2 = new THREE.Matrix4();

// 고리 위 t도 자리(off: 관 중심에서 바깥으로 더 나간 거리, side: 고리 면 법선 쪽 거리)
function orbitPoint(t, off, side, out) {
  const c = Math.cos(t * DEG);
  const s = Math.sin(t * DEG);
  out.copy(orbA).multiplyScalar(c * (ORBIT_R + off)).addScaledVector(orbB, s * (ORBIT_R + off)).addScaledVector(orbN, side);
  return out;
}

// 지오메트리 목록을 위치만 남겨 하나로 합친다. 각 항목: { geo, m(행렬), k(색 종류) }
function mergeFlat(list) {
  let total = 0;
  const arrs = [];
  for (let i = 0; i < list.length; i++) {
    const g = list[i].geo.index ? list[i].geo.toNonIndexed() : list[i].geo;
    if (g !== list[i].geo) list[i].geo.dispose();
    g.applyMatrix4(list[i].m);
    arrs.push(g);
    total += g.attributes.position.array.length;
  }
  const position = new Float32Array(total);
  const kind = new Uint8Array(total / 3);
  let o = 0;
  for (let i = 0; i < arrs.length; i++) {
    const a = arrs[i].attributes.position.array;
    position.set(a, o);
    kind.fill(list[i].k || 0, o / 3, (o + a.length) / 3);
    o += a.length;
    arrs[i].dispose();
  }
  return { position, kind };
}

function addOrbitRing(scene, tk, look, seed) {
  const sd = look.sun.dir;
  const sunAz = Math.atan2(sd[2], sd[0]);
  // 호의 가운데가 해 반대편에 오게 시작 방위를 정한다(호 양 끝도 해에서 100도 이상 떨어진다)
  const az0 = sunAz + Math.PI - 72 * DEG;
  orbA.set(Math.cos(az0), 0, Math.sin(az0));
  orbB.set(-Math.sin(az0) * Math.cos(ORBIT_TILT), Math.sin(ORBIT_TILT), Math.cos(az0) * Math.cos(ORBIT_TILT));
  orbN.crossVectors(orbA, orbB).normalize();
  orbM2.makeBasis(orbA, orbB, orbN);
  const list = [];
  for (let i = 0; i < ORBIT_SEGS.length; i++) {
    const [t0, t1] = ORBIT_SEGS[i];
    const arc = (t1 - t0) * DEG;
    const n = Math.max(4, Math.round((t1 - t0) / 2.5));
    const m = new THREE.Matrix4().makeRotationZ(t0 * DEG).premultiply(orbM2);
    list.push({ geo: new THREE.TorusGeometry(ORBIT_R, ORBIT_TUBE, 5, n, arc), m });
    // 바깥의 가는 띠(지상 고리 조각의 바깥 고리와 같은 짜임)
    list.push({ geo: new THREE.TorusGeometry(ORBIT_R + ORBIT_TUBE + 4, 1.6, 4, n, arc), m: m.clone() });
  }
  // 틈의 안쪽 골조: 고리 면 양옆의 가는 레일 두 줄과 가로 갈비 3개
  for (let i = 0; i < ORBIT_GAPS.length; i++) {
    const [g0, g1] = ORBIT_GAPS[i];
    for (const side of [-3.5, 3.5]) {
      const m = new THREE.Matrix4().makeRotationZ(g0 * DEG).premultiply(orbM2);
      m.premultiply(orbM.makeTranslation(orbN.x * side, orbN.y * side, orbN.z * side));
      list.push({ geo: new THREE.TorusGeometry(ORBIT_R, 0.9, 3, 6, (g1 - g0) * DEG), m });
    }
    for (let k = 1; k <= 3; k++) {
      const t = g0 + ((g1 - g0) * k) / 4;
      orbitPoint(t, 0, 0, orbP);
      orbR.copy(orbP).normalize();
      orbT.crossVectors(orbN, orbR).normalize();
      const m = new THREE.Matrix4().makeBasis(orbT, orbR, orbN).setPosition(orbP);
      list.push({ geo: new THREE.BoxGeometry(1.4, 1.4, 9), m });
    }
  }
  // 떠 있는 파편 10개: 틈 둘레와 끊긴 끝 너머에 모은다. 움직이지 않는다
  const rng = createRng(seed + 911);
  const anchors = [54, 55, 101, 103, 143, 148, 152, 158, 30, 120];
  for (let i = 0; i < anchors.length; i++) {
    orbitPoint(anchors[i] + rng.range(-3, 3), rng.range(-14, 14), rng.range(-12, 12), orbP);
    const s = rng.range(1.6, 4.8);
    const m = new THREE.Matrix4().compose(orbP,
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rng.range(0, 3), rng.range(0, 3), rng.range(0, 3))),
      new THREE.Vector3(s * rng.range(1, 2.2), s, s * rng.range(0.6, 1.4)));
    list.push({ geo: i % 2 ? new THREE.DodecahedronGeometry(1, 0) : new THREE.IcosahedronGeometry(1, 0), m });
  }
  // 정거장만: 파단면(끊긴 자리 양끝)에 밝은 점 6개 이하
  const lights = look.ringLights || 0;
  const cuts = [50, 59, 97, 107, 140, -8];
  for (let i = 0; i < Math.min(6, lights); i++) {
    orbitPoint(cuts[i], ORBIT_TUBE * 0.6, (i % 2 ? 1 : -1) * 2.5, orbP);
    list.push({ geo: new THREE.BoxGeometry(1.6, 1.6, 1.6), m: new THREE.Matrix4().makeTranslation(orbP.x, orbP.y, orbP.z), k: 1 });
  }
  const { position, kind } = mergeFlat(list);
  // 색: 능선과 천정을 반씩. 아래쪽은 수평선 색으로 물러나고, 해 쪽 면만 해 색으로 최대 20% 밝힌다
  const base = new THREE.Color(look.skyline ?? 0x272a49).lerp(new THREE.Color(look.zenith), 0.5);
  const hor = new THREE.Color(look.horizon);
  const sunC = new THREE.Color(look.sun.color);
  const lit = new THREE.Color(look.palette.glow);
  const sl = Math.hypot(sd[0], sd[1], sd[2]);
  const color = new Float32Array(position.length);
  const c = new THREE.Color();
  for (let t = 0; t < position.length; t += 9) {
    const ux = position[t + 3] - position[t], uy = position[t + 4] - position[t + 1], uz = position[t + 5] - position[t + 2];
    const wx = position[t + 6] - position[t], wy = position[t + 7] - position[t + 1], wz = position[t + 8] - position[t + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const len = Math.hypot(nx, ny, nz) || 1;
    const facing = Math.max(0, (nx * sd[0] + ny * sd[1] + nz * sd[2]) / (len * sl));
    const el = position[t + 1] / ORBIT_R;
    if (kind[t / 3] === 1) c.copy(lit).multiplyScalar(0.8);
    else c.copy(base).lerp(hor, 0.45 * (1 - clamp(el / 0.3, 0, 1))).lerp(sunC, 0.2 * facing);
    for (let k = 0; k < 9; k += 3) { color[t + k] = c.r; color[t + k + 1] = c.g; color[t + k + 2] = c.b; }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
  tk.geo(geo);
  const mat = tk.mat(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  scene.add(mesh);   // 번짐 레이어에도 가림막에도 넣지 않는다(그리기 호출 1)
}

// 거대 유적 실루엣 모양(look.ruin). 부품: [도형, 치수, 위치, 회전, 창 점 여부]. 밑동은 y = 0 아래로 묻는다.
// 사람 키의 수십 배다. 지금의 첨탑(높이 45~60 m)보다 3~5배 크고 2배쯤 멀다.
function ruinParts(kind, v) {
  const P2 = Math.PI;
  switch (kind) {
    case 'ring':     // 땅에 박힌 고리 조각: 오각 단면의 큰 호와 바깥 가는 띠
      return [
        ['torus', [60 + v * 15, 9, 5, 18, P2 * 1.25], [0, 22, 0], [0, 0, -0.35 + v * 0.5]],
        ['torus', [69 + v * 15, 2.4, 4, 18, P2 * 1.15], [0, 22, 0], [0, 0, -0.3 + v * 0.5]],
        ['box', [16, 26, 20], [-48, -6, 0], [0, 0, 0.3]],
      ];
    case 'crystal':  // 산만 한 수정 기둥
      return [
        ['oct', [16, 150 + v * 40, 16], [0, 0, 0], [0, 0.4, 0.12]],
        ['oct', [10, 95, 10], [24, -10, 6], [0, 0.2, -0.28]],
        ['oct', [8, 70, 8], [-20, -12, -4], [0.1, 0, 0.32]],
      ];
    case 'tower':    // 창 점이 박힌 도시 탑
      return [
        ['box', [34, 220 + v * 50, 30], [0, 0, 0], [0, 0, 0]],
        ['box', [22, 40, 20], [0, 125 + v * 25, 0], [0, 0, 0]],
        ['box', [2, 40, 2], [5, 160 + v * 25, 0], [0, 0, 0]],
        ['box', [20, 150, 18], [30, -10, 6], [0, 0, 0]],
        ['win', null, null, null],
      ];
    case 'anchor':   // 기운 닻 기둥: 굵은 자루, 가로대, 아래 반달 갈고리
      return [
        ['cyl', [6, 9, 200 + v * 30, 6], [0, 40, 0], [0, 0, 0.22 - v * 0.1]],
        ['box', [70, 9, 9], [-26, 125, 0], [0, 0, 0.22 - v * 0.1]],
        ['torus', [34, 6, 5, 12, P2], [8, -20, 0], [0, 0, P2 + 0.22]],
      ];
    case 'rock':     // 떠 있는 바위 덩이와 매달린 작은 덩이
      return [
        ['dodeca', [40 + v * 8, 22, 34], [0, 95 + v * 25, 0], [0.2, 0.5, 0.1]],
        ['cone', [28, 46, 6], [0, 64 + v * 25, 0], [P2, 0.3, 0]],
        ['dodeca', [12, 9, 11], [34, 70 + v * 20, 10], [0.4, 0, 0.3]],
        ['dodeca', [8, 6, 7], [-30, 120 + v * 20, -6], [0, 0.6, 0]],
      ];
    case 'chimney':  // 큰 굴뚝 둘과 그 사이 다리
      return [
        ['cyl', [14, 19, 190 + v * 30, 8], [-30, 40, 0], [0, 0, 0]],
        ['cyl', [11, 16, 150, 8], [32, 20, 0], [0, 0, 0]],
        ['box', [52, 9, 12], [0, 100, 0], [0, 0, 0.05]],
        ['box', [52, 3, 14], [0, 92, 0], [0, 0, 0.05]],
      ];
    default: return [];
  }
}

function ruinGeo(shape, d) {
  switch (shape) {
    case 'torus': return new THREE.TorusGeometry(d[0], d[1], d[2], d[3], d[4]);
    case 'cyl': return new THREE.CylinderGeometry(d[0], d[1], d[2], d[3]);
    case 'cone': return new THREE.CylinderGeometry(0, d[0], d[1], d[2]);
    case 'oct': { const g = new THREE.OctahedronGeometry(1, 0); g.scale(d[0], d[1] / 2, d[2]); return g; }
    case 'dodeca': { const g = new THREE.DodecahedronGeometry(1, 0); g.scale(d[0], d[1], d[2]); return g; }
    default: return new THREE.BoxGeometry(d[0], d[1], d[2]);
  }
}

const RUIN_COUNT = 3;
const RUIN_DIST = [235, 275];
const RUIN_SINK = 30;
function addRuins(scene, tk, look, seed) {
  if (look.ruin === undefined) return;
  const rng = createRng(seed + 733);
  const sd = look.sun.dir;
  const sunAz = Math.atan2(sd[2], sd[0]);
  const list = [];
  for (let i = 0; i < RUIN_COUNT; i++) {
    // 해 쪽 90도는 비우고 나머지 270도를 셋으로 나눠 하나씩 둔다
    const az = sunAz + 45 * DEG + ((i + rng.range(0.25, 0.75)) / RUIN_COUNT) * 270 * DEG;
    const d = rng.range(RUIN_DIST[0], RUIN_DIST[1]);
    const v = rng.next();
    const place = new THREE.Matrix4().makeRotationY(-az + Math.PI / 2 + rng.range(-0.4, 0.4))
      .premultiply(orbM.makeTranslation(Math.cos(az) * d, -RUIN_SINK, Math.sin(az) * d));
    const parts = ruinParts(look.ruin, v);
    for (let k = 0; k < parts.length; k++) {
      const [shape, dims, pos, rot] = parts[k];
      if (shape === 'win') {   // 탑 앞뒤 면의 창 점(정거장만 켜진다). 작은 상자를 몇 줄 박는다
        for (let r = 0; r < 14; r++) {
          for (const cx of [-9, 0, 9]) {
            if (rng.next() < 0.45) continue;
            for (const fz of [-15.6, 15.6]) {
              const m = new THREE.Matrix4().makeTranslation(cx, 50 + r * 11, fz).premultiply(place);
              list.push({ geo: new THREE.BoxGeometry(3.2, 2.2, 1), m, k: 1 });
            }
          }
        }
        continue;
      }
      // box, oct, cyl는 pos가 밑면 가운데다. 나머지는 도형 중심이다
      const lift = shape === 'box' || shape === 'oct' ? dims[1] / 2 : shape === 'cyl' ? dims[2] / 2 : 0;
      const m = new THREE.Matrix4().compose(orbP.set(pos[0], pos[1] + lift, pos[2]),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])), orbT.set(1, 1, 1));
      list.push({ geo: ruinGeo(shape, dims), m: m.premultiply(place) });
    }
  }
  const { position, kind } = mergeFlat(list);
  // 색: 첨탑 규칙(밑동은 수평선 쪽, 꼭대기는 천정 쪽)을 따르되 하늘보다 밝아 보이지 않게 수평선은 20%만 섞는다. 밝히기는 하지 않는다.
  // 높이 기준은 0에서 200 m.
  const skyline = new THREE.Color(look.skyline ?? 0x272a49);
  const bottom = skyline.clone().lerp(new THREE.Color(look.horizon), 0.2);
  const top = skyline.clone().lerp(new THREE.Color(look.zenith), 0.4);
  const win = bottom.clone().lerp(new THREE.Color(look.palette.glow), 0.55);
  const color = new Float32Array(position.length);
  for (let i = 0; i < position.length; i += 3) {
    if (kind[i / 3] === 1) tmpCol.copy(win);
    else tmpCol.copy(bottom).lerp(top, clamp(position[i + 1] / 200, 0, 1));
    color[i] = tmpCol.r; color[i + 1] = tmpCol.g; color[i + 2] = tmpCol.b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
  tk.geo(geo);
  const mat = tk.mat(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  markOccluder(scene, mesh);   // 유적 뒤의 해가 번져 비치지 않게 가린다(그리기 호출 2)
  scene.add(mesh);
}

// ---------- 정적 메시 합치기 ----------

// 같은 재질 설정을 쓰는 정적 메시(InstancedMesh와 일반 Mesh)를 한 메시로 합친다. 휴대폰은 그리기 호출 하나마다 CPU 비용이 커서,
// 스테이지를 만들 때 한 번 굽는다. 보이는 모습은 같다(인스턴스 행렬과 색을 정점에 굽는다). 번짐 패스의 가림막 목록도 맞춘다.
// 건드리지 않는 것: 지형(셰이더를 고친 재질), 첨가 혼합 기둥, 한 개짜리 그룹, 정점 속성이 position, normal, color, uv 밖인 메시.
const MERGE_ATTRS = ['position', 'normal', 'color', 'uv'];

function mergeKey(o) {
  const m = o.material;
  if (Array.isArray(m) || (!m.isMeshLambertMaterial && !m.isMeshBasicMaterial)) return null;
  if (m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile || m.map || m.alphaMap || m.envMap) return null;
  if (o.instanceColor && !m.vertexColors) return null;
  return [m.type, m.vertexColors, m.flatShading, m.transparent, m.opacity, m.blending, m.side, m.depthWrite, m.depthTest,
    m.polygonOffset, m.polygonOffsetFactor, m.polygonOffsetUnits, m.fog, m.color.getHex(), m.emissive ? m.emissive.getHex() : 0,
    o.layers.mask, o.renderOrder].join('|');
}

function mergeStatic(scene, tk) {
  const groups = new Map();
  for (let i = 0; i < scene.children.length; i++) {
    const o = scene.children[i];
    if (!o.isMesh || !o.visible || o.frustumCulled !== false || o.children.length > 0 || o.isSkinnedMesh) continue;
    if (o.isInstancedMesh && o.count === 0) continue;
    const key = mergeKey(o);
    if (key === null) continue;
    const g = o.geometry;
    let ok = g.attributes.position !== undefined;
    for (const name in g.attributes) if (MERGE_ATTRS.indexOf(name) < 0) ok = false;
    if (o.material.vertexColors && g.attributes.color === undefined) ok = false;
    if (!ok) continue;
    let list = groups.get(key);
    if (list === undefined) { list = []; groups.set(key, list); }
    list.push(o);
  }
  const occ = scene.userData.glowOcc;
  const mat4 = new THREE.Matrix4();
  const nm = new THREE.Matrix3();
  const v = new THREE.Vector3();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const m0 = list[0].material;
    const useNormal = list.every((o) => o.geometry.attributes.normal !== undefined);
    const useUv = list.every((o) => o.geometry.attributes.uv !== undefined);
    const useColor = m0.vertexColors === true;
    // 정점 수를 센다
    const srcs = [];
    let total = 0;
    for (let k = 0; k < list.length; k++) {
      const o = list[k];
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
      srcs.push(g);
      total += g.attributes.position.count * (o.isInstancedMesh ? o.count : 1);
    }
    const pos = new Float32Array(total * 3);
    const nor = useNormal ? new Float32Array(total * 3) : null;
    const col = useColor ? new Float32Array(total * 3) : null;
    const uv = useUv ? new Float32Array(total * 2) : null;
    let w = 0;
    for (let k = 0; k < list.length; k++) {
      const o = list[k];
      const g = srcs[k];
      o.updateMatrix();
      const n = o.isInstancedMesh ? o.count : 1;
      const pa = g.attributes.position;
      const na = useNormal ? g.attributes.normal : null;
      const ca = useColor ? g.attributes.color : null;
      const ua = useUv ? g.attributes.uv : null;
      for (let i = 0; i < n; i++) {
        if (o.isInstancedMesh) { mat4.fromArray(o.instanceMatrix.array, i * 16); mat4.premultiply(o.matrix); } else mat4.copy(o.matrix);
        nm.getNormalMatrix(mat4);
        const ic = o.instanceColor ? o.instanceColor.array : null;
        for (let j = 0; j < pa.count; j++, w++) {
          v.fromBufferAttribute(pa, j).applyMatrix4(mat4);
          pos[w * 3] = v.x; pos[w * 3 + 1] = v.y; pos[w * 3 + 2] = v.z;
          if (nor !== null) {
            v.fromBufferAttribute(na, j).applyMatrix3(nm).normalize();
            nor[w * 3] = v.x; nor[w * 3 + 1] = v.y; nor[w * 3 + 2] = v.z;
          }
          if (col !== null) {
            const r = ca.getX(j), gg = ca.getY(j), b = ca.getZ(j);
            col[w * 3] = ic ? r * ic[i * 3] : r; col[w * 3 + 1] = ic ? gg * ic[i * 3 + 1] : gg; col[w * 3 + 2] = ic ? b * ic[i * 3 + 2] : b;
          }
          if (uv !== null) { uv[w * 2] = ua.getX(j); uv[w * 2 + 1] = ua.getY(j); }
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    if (nor !== null) geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    if (col !== null) geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (uv !== null) geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    tk.geo(geo);
    const mesh = new THREE.Mesh(geo, m0);
    mesh.frustumCulled = false;
    mesh.renderOrder = list[0].renderOrder;
    mesh.layers.mask = list[0].layers.mask;
    for (let k = 0; k < list.length; k++) {
      scene.remove(list[k]);
      if (list[k].geometry.index) srcs[k].dispose();
      if (occ !== undefined) { const at = occ.indexOf(list[k]); if (at >= 0) occ.splice(at, 1); }
    }
    if (occ !== undefined && (mesh.layers.mask & (1 << OCCLUDER_LAYER)) !== 0) occ.push(mesh);
    scene.add(mesh);
  }
}

export function createStageScene(stageDef, layout) {
  const look = stageDef.look;
  const tk = makeTracker();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(look.horizon);
  scene.fog = new THREE.Fog(look.fog.color, look.fog.near, look.fog.far);
  scene.userData.fogBase = [look.fog.near, look.fog.far]; // 시작 때 안개를 펴는 목표(view.js)

  scene.add(new THREE.HemisphereLight(look.hemi.sky, look.hemi.ground, look.hemi.intensity));
  const sun = new THREE.DirectionalLight(look.sun.color, look.sun.intensity);
  sun.position.set(look.sun.dir[0] * 100, look.sun.dir[1] * 100, look.sun.dir[2] * 100);
  scene.add(sun);
  if (look.fill !== undefined) {   // 해 반대편 낮은 보조광: 조명 받는 소품, 적, 캐릭터의 그늘 면에 보색이 돈다
    const fill = new THREE.DirectionalLight(look.fill.color, look.fill.intensity);
    fill.position.set(-look.sun.dir[0] * 100, 25, -look.sun.dir[2] * 100);
    scene.add(fill);
  }

  addSky(scene, tk, look, stageDef.seed, 0);
  addOrbitRing(scene, tk, look, stageDef.seed);
  addRuins(scene, tk, look, stageDef.seed);

  // 지형
  const terrainMat = tk.mat(new THREE.MeshBasicMaterial({ vertexColors: true }));
  // 낮은 지면은 안개를 조금 먼저 받고, 14~35 m 높이는 안개를 덜 받아(최대 0.55배) 높은 층이 멀리서도 읽힌다.
  // 절벽 면에는 세계 높이 3.5 m마다 가는 어두운 선과 층마다 번갈아 밝기가 다른 띠를 넣는다.
  // 선은 옅게(양식별 0.10~0.2, 비스듬한 줄은 정체성이라 0.2), 홀수 층은 0.6배 굵기, 세계 좌표 계단 값으로 약 30%를 지워 되풀이를 줄인다(SF 방향 4.4).
  terrainMat.onBeforeCompile = (shader) => {
    shader.uniforms.cliffStyle = { value: CLIFF_STYLE[look.cliffStyle] ?? 0 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `
        #include <common>
        attribute float strata;
        varying float vStrata;
        varying float vWorldY;
        varying vec2 vWorldXZ;
      `)
      .replace('#include <fog_vertex>', `
        #include <fog_vertex>
        vStrata = strata;
        vWorldY = transformed.y;
        vWorldXZ = transformed.xz;
        #ifdef USE_FOG
          fogDepth *= (1.0 + 0.25 * (1.0 - smoothstep(0.0, 12.0, transformed.y)))
            * (1.0 - 0.45 * smoothstep(14.0, 35.0, transformed.y));
        #endif
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `
        #include <common>
        uniform float cliffStyle;
        varying float vStrata;
        varying float vWorldY;
        varying vec2 vWorldXZ;
      `)
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        if (vStrata > 0.5) {
          float layer = vWorldY / 3.5;
          float lw = 0.07;
          float depth = 0.15;
          if (cliffStyle == 1.0) { layer = (vWorldY + (vWorldXZ.x + vWorldXZ.y) * 0.45) / 3.5; depth = 0.2; }
          if (cliffStyle == 3.0) { layer = vWorldY / 2.4; lw = 0.16; depth = 0.2; }
          if (cliffStyle == 4.0) depth = 0.1;
          float fl = floor(layer + 0.5);
          lw *= 1.0 - 0.4 * mod(fl, 2.0);
          float keep = step(-0.59, sin(floor(vWorldXZ.x / 6.0) * 12.9898 + floor(vWorldXZ.y / 6.0) * 78.233 + fl * 3.1));
          float line = (1.0 - smoothstep(0.0, lw, abs(layer - fl))) * keep;
          float tint = mod(floor(layer), 2.0) * 0.12;
          if (cliffStyle == 2.0) {
            float gx = (vWorldXZ.x + vWorldXZ.y) / 5.0;
            line = max(line, 1.0 - smoothstep(0.0, 0.05, abs(gx - floor(gx + 0.5))));
          }
          if (cliffStyle == 4.0) {
            float gx = (vWorldXZ.x + vWorldXZ.y) / 1.8;
            line = 1.0 - smoothstep(0.0, 0.18, abs(gx - floor(gx + 0.5)));
            tint = mod(floor(gx), 2.0) * 0.16;
          }
          diffuseColor.rgb *= (0.9 + tint) * (1.0 - depth * line);
        }
      `);
  };
  const terrain = new THREE.Mesh(tk.geo(buildTerrainGeo(stageDef, layout)), terrainMat);
  terrain.frustumCulled = false;
  markOccluder(scene, terrain);   // 번짐 패스에서 검게 그려 뒤에 숨은 빛을 가린다(미술 방향 2.1)
  scene.add(terrain);
  addGroundScatter(scene, tk, stageDef, layout, look);

  // 가장자리는 침식된 절벽 네 면을 한 번에 그린다.
  const wallGeo = tk.geo(buildWallGeo(look));
  const wallMat = tk.mat(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  const wallTop = layout.wallHeight === undefined ? look.wall.top : layout.wallHeight;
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
  markOccluder(scene, walls);
  scene.add(walls);
  addPads(scene, tk, layout);
  addSpires(scene, tk, layout, look);
  addLookouts(scene, tk, layout);

  // 구조물과 소품: kind마다 InstancedMesh 1개. 재질은 조명을 받는 것 하나, 발광 하나를 모두가 나눠 쓴다.
  const palette = look.palette;
  const shared = {
    lit: tk.mat(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })),
    // 깊이 밀기는 지면에 눕는 발광(flat)에만 건다. 서 있는 발광 물체에 걸면 뒤쪽 면이 앞으로 비친다.
    glow: tk.mat(new THREE.MeshBasicMaterial({
      vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })),
    glowSolid: tk.mat(new THREE.MeshBasicMaterial({ vertexColors: true })),
  };
  const sunLen = Math.hypot(look.sun.dir[0], look.sun.dir[1], look.sun.dir[2]);
  const facet = [look.sun.dir[0] / sunLen, look.sun.dir[1] / sunLen, look.sun.dir[2] / sunLen];
  addDecor(scene, tk, shared.lit, stageDef, layout, look);
  const defs = new Map();
  for (let i = 0; i < stageDef.structures.length; i++) defs.set(stageDef.structures[i].kind, stageDef.structures[i]);
  for (let i = 0; i < stageDef.props.length; i++) defs.set(stageDef.props[i].kind, stageDef.props[i]);
  const byKind = new Map();
  const shadows = [];
  for (let i = 0; i < layout.props.length; i++) {
    const p = layout.props[i];
    let list = byKind.get(p.kind);
    if (!list) { list = []; byKind.set(p.kind, list); }
    list.push(p);
  }
  for (const [kind, list] of byKind) {
    const def = defs.get(kind);
    if (!def) continue;
    const info = KIND_INFO[kind] || {};
    const parts = partsFor(kind, def.radius, def.height);
    if (parts === null) continue;
    const geo = tk.geo(bakeParts(parts, palette, info.glow ? facet : undefined));
    if (info.glow && !info.flat) {   // 서 있는 발광 소품(수정, 버섯)은 번짐이 붙으면 너무 밝아 정점 색을 0.8배로 낮춘다(미술 방향 3장 8번은 0.6배, 수정이 칙칙해져 0.8배로 정함)
      const ca = geo.attributes.color.array;
      for (let k = 0; k < ca.length; k++) ca[k] *= 0.8;
    }
    const mesh = tk.mesh(new THREE.InstancedMesh(geo, info.glow ? (info.flat ? shared.glow : shared.glowSolid) : shared.lit, list.length));
    mesh.frustumCulled = false; // r128은 인스턴스 위치를 컬링에 쓰지 않는다
    tmpObj.rotation.order = 'YXZ';
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      let pitch = 0;
      if (info.tilt) { // 선 방향의 경사에 맞춰 눕힌다
        const hl = 3.5 * p.scale;
        const sx = Math.sin(p.rotY);
        const cz = Math.cos(p.rotY);
        const dy = heightAt(layout, p.x + sx * hl, p.z + cz * hl) - heightAt(layout, p.x - sx * hl, p.z - cz * hl);
        pitch = -Math.atan2(dy, hl * 2);
      }
      tmpObj.position.set(p.x, heightAt(layout, p.x, p.z) + (info.lift === undefined ? -SINK : info.lift), p.z);
      tmpObj.rotation.set(pitch, p.rotY, 0);
      if (!info.glow && !info.flat && def.height >= 0.8) shadows.push({ x: p.x, z: p.z, r: def.radius * p.scale * 1.3 });
      tmpObj.scale.set(p.scale, p.scale, p.scale);
      tmpObj.updateMatrix();
      mesh.setMatrixAt(i, tmpObj.matrix);
    }
    tmpObj.rotation.order = 'XYZ';
    mesh.instanceMatrix.needsUpdate = true;
    if (info.glow) markGlow(mesh);   // 수정, 버섯, 쇳물 금 같은 발광 소품
    else if (def.height >= 2) markOccluder(scene, mesh);   // 키 큰 소품과 구조물만 가린다(낮은 것은 그리기 호출만 늘린다)
    scene.add(mesh);
  }

  addPropShadows(scene, tk, layout, look, shadows);
  mergeStatic(scene, tk);

  return {
    scene,
    dispose() { tk.release(scene); },
  };
}

// makeCharView: char_view.js의 createCharView. 층 규칙(world는 char_view를 못 부른다) 때문에 부르는 쪽(main, dev 페이지)이 넘긴다.
// 안 넘기면 인양사 탭의 3D 미리 보기만 빠진다.
export function createHubScene(makeCharView) {
  const tk = makeTracker();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0e1424);
  scene.fog = new THREE.Fog(0x101a30, 40, 160);
  scene.add(new THREE.HemisphereLight(0x9fb4e8, 0x1a2236, 0.95));
  const sun = new THREE.DirectionalLight(0xffc88a, 0.8);
  sun.position.set(-40, 60, 30);
  scene.add(sun);
  addSky(scene, tk, {
    zenith: '#10182C', horizon: '#4B566E', skylineStyle: 'steps', sun: { dir: [-0.55, 0.24, -0.45] }, stars: 200, body: 'planet',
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
  markOccluder(scene, floor);
  scene.add(floor);

  // 중앙 낙하점: 떠 있는 팔면체와 고리
  const core = new THREE.Group();
  const coreMesh = new THREE.Mesh(tk.geo(bake([
    { geo: new THREE.OctahedronGeometry(1, 0), x: 0, y: 0, z: 0, sx: 2.4, sy: 3.6, sz: 2.4, color: 0xf2f4f7 },
    { geo: new THREE.TorusGeometry(4.6, 0.22, 4, 24, Math.PI * 1.66), rx: 1.3, color: 0xffb347 },
    { geo: new THREE.TorusGeometry(5.3, 0.09, 4, 24, Math.PI * 1.75), rx: 1.17, rz: 0.35, color: 0x7df9ff },
  ], 1, 0.58)), tk.mat(new THREE.MeshBasicMaterial({ vertexColors: true })));
  markGlow(coreMesh);
  core.add(coreMesh);
  core.position.set(0, 7, 0);
  scene.add(core);

  // 주변을 도는 파편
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

  const pv = createHubPreview(scene, tk, makeCharView);

  return {
    scene,
    preview: pv.api,
    update(dt) {
      // @hot
      core.rotation.y += dt * 0.35;
      shards.rotation.y -= dt * 0.07;
      pv.update(dt);
      // @endhot
    },
    dispose() { pv.dispose(); tk.release(scene); },
  };
}

// 거점 인양사 탭의 3D 미리 보기(설계 CHARACTER_DESIGN 3.3). 갑판 위에 모델 하나를 세운다. 인양사를 처음 고를 때 모델을 만든다.
// api: setVisible(v), show(id, locked), celebrate(id)(합류 연출 1.2초), drag(dx)(끌어서 돌리기).
// 잠긴 인양사는 검은 실루엣과 발밑 이펙트 색 고리다. 쉬는 자세를 보이다가 3초마다 스킬 자세를 하나 보인다.
export const PREVIEW_POS = { x: 0, y: 1.55, z: 12 };
const PV_RING_N = 12;
const PV_CEREMONY = 1.2;
function createHubPreview(scene, tk, makeCharView) {
  const root = new THREE.Group();
  root.position.set(PREVIEW_POS.x, PREVIEW_POS.y, PREVIEW_POS.z);
  root.visible = false;
  scene.add(root);
  const body = new THREE.Group();
  root.add(body);
  // 발밑 고리(잠긴 인양사), 번쩍임 공, 퍼지는 입자 12개
  const ringMat = tk.mat(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const ring = new THREE.Mesh(tk.geo(new THREE.TorusGeometry(1.1, 0.05, 4, 28)), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.04;
  root.add(ring);
  const flashMat = tk.mat(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
  const flash = new THREE.Mesh(tk.geo(new THREE.SphereGeometry(1.1, 8, 6)), flashMat);
  flash.position.y = 1.1;
  flash.visible = false;
  root.add(flash);
  const dotMat = tk.mat(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1 }));
  const dotGeo = tk.geo(new THREE.OctahedronGeometry(0.1, 0));
  const dots = [];
  for (let i = 0; i < PV_RING_N; i++) {
    const m = new THREE.Mesh(dotGeo, dotMat);
    m.visible = false;
    root.add(m);
    dots.push(m);
  }
  const drv = {
    x: 0, y: 0, z: 0, yaw: Math.PI + 0.45, vx: 0, vy: 0, vz: 0, onGround: true, dashT: 0, glideT: 0, diveDur: 0,
    aiming: false, hurtFlashT: 0, fireShotCount: 0, dead: false, deadT: 0, invuln: false,
  };
  let cv = null;
  let curId = '';
  let locked = false;
  let t = 0;
  let castT = 3;
  let castSlot = 0;
  let cer = -1;          // 합류 연출 경과 시간(음수면 안 하는 중)
  let sil = false;

  function setLocked(flag, id) {
    locked = flag;
    ring.visible = flag;
    if (id) ringMat.color.set(CHARACTERS[id].fx);
    if (cv) { cv.setSilhouette(flag || (cer >= 0 && cer < 0.6)); sil = cv.current !== '' && (flag || (cer >= 0 && cer < 0.6)); }
  }

  const api = {
    setVisible(v) { root.visible = v && !!makeCharView; },
    show(id, lockedFlag) {
      if (!makeCharView) return;
      if (!cv) cv = makeCharView(body);
      if (curId !== id) {
        curId = id;
        const ch = CHARACTERS[id];
        cv.setChar(ch.look);
        cv.setSilhouette(false);
        sil = false;
        castT = 3;
      }
      setLocked(lockedFlag, id);
    },
    celebrate(id) {
      if (!makeCharView) return;
      if (!cv) cv = makeCharView(body);
      api.show(id, false);
      cer = 0;
      dotMat.color.set(CHARACTERS[id].fx);
      cv.setSilhouette(true);
      sil = true;
    },
    drag(dx) { drv.yaw += dx * 0.01; },
  };

  // @hot
  function update(dt) {
    if (!root.visible || cv === null) return;
    t += dt;
    if (cer < 0) {
      castT -= dt;
      if (castT <= 0 && !locked) { castT = 3; cv.onCast(castSlot); castSlot = (castSlot + 1) % 3; }
    } else {
      cer += dt;
      // 0.6초까지 검은 실루엣, 그 순간 흰빛으로 번쩍이고 제 색으로 바뀐다. 크기는 1.0, 1.12, 1.0
      if (sil && cer >= 0.6) { cv.setSilhouette(false); sil = false; }
      const f = cer < 0.6 ? 0 : 1 - Math.min(1, (cer - 0.6) / 0.35);
      flash.visible = f > 0.01;
      flashMat.opacity = f * 0.8;
      const k = cer / PV_CEREMONY;
      const sc = k < 0.5 ? 1 + 0.12 * (k / 0.5) : 1.12 - 0.12 * Math.min(1, (k - 0.5) / 0.5);
      body.scale.set(sc, sc, sc);
      for (let i = 0; i < PV_RING_N; i++) {
        const a = (i / PV_RING_N) * Math.PI * 2;
        const r = 0.4 + 2.6 * Math.min(1, cer / PV_CEREMONY);
        dots[i].visible = cer < PV_CEREMONY;
        dots[i].position.set(Math.cos(a) * r, 0.15 + 0.5 * Math.min(1, cer), Math.sin(a) * r);
      }
      if (cer >= PV_CEREMONY) {
        cer = -1;
        flash.visible = false;
        body.scale.set(1, 1, 1);
        for (let i = 0; i < PV_RING_N; i++) dots[i].visible = false;
      }
    }
    cv.update(drv, dt, t);
  }
  // @endhot

  return {
    api, update,
    dispose() { if (cv) cv.dispose(); scene.remove(root); },
  };
}
