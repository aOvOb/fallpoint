// 스테이지 높이장, 소품, 후보 지점, 높이 조회, 소품 충돌, 시야 판정. 순수 모듈. 설계 4.11.
import { PLAY_HALF } from './constants.js';
import { createRng } from './rng.js';
import { clamp, DEG, dist2XZ, segPointDist2 } from './mathx.js';

const RES = 64;
const CELL = 2.5;
const ORIGIN = -(RES * CELL) / 2; // -80
const STRIDE = RES + 1;
const WALL_MIN = 12;
const WALL_EXTRA = 6; // 벽은 지형 최고 높이보다 이만큼 더 높다
const TERRACE_STEP = 3.5;
const CRATER_RADIUS = 40;
const CRATER_BLEND = 8;
const CRATER_RIM = 0.3; // 분화구 가장자리 높이 = maxHeight x 0.3
const PLATE_STEP = 1.5;
const EDGE_MARGIN = 6; // 후보 지점은 PLAY_HALF에서 이만큼 안쪽
const SPOT_COUNT = 40;
const SPOT_GAP = 6;
const START_COUNT = 4;
const BEACON_COUNT = 6;
const BEACON_FAR = 60;
const CLEAR_RADIUS = 6; // 시작, 비컨, 중심 둘레에는 소품을 놓지 않는다
const WAVE_COUNT = 4;

function smooth(t) {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

// 사인파 4개의 합. 시드로 방향, 파장, 위상, 진폭을 정한다.
function makeWaves(rng) {
  const waves = [];
  for (let i = 0; i < WAVE_COUNT; i++) {
    const ang = rng.range(0, Math.PI * 2);
    const k = (Math.PI * 2) / rng.range(28, 80);
    waves.push({
      kx: Math.cos(ang) * k,
      kz: Math.sin(ang) * k,
      ph: rng.range(0, Math.PI * 2),
      amp: rng.range(0.5, 1) / (1 + i * 0.35),
    });
  }
  return waves;
}

function waveSum(waves, x, z) {
  let s = 0;
  for (let i = 0; i < waves.length; i++) {
    const w = waves[i];
    s += w.amp * Math.sin(w.kx * x + w.kz * z + w.ph);
  }
  return s;
}

function buildHeights(def, rng) {
  const waves = makeWaves(rng);
  const heights = new Float32Array(STRIDE * STRIDE);
  const raw = new Float32Array(STRIDE * STRIDE);
  let lo = Infinity;
  let hi = -Infinity;
  for (let iz = 0; iz <= RES; iz++) {
    for (let ix = 0; ix <= RES; ix++) {
      const x = ORIGIN + ix * CELL;
      const z = ORIGIN + iz * CELL;
      if (Math.abs(x) > PLAY_HALF || Math.abs(z) > PLAY_HALF) continue;
      const v = waveSum(waves, x, z);
      raw[iz * STRIDE + ix] = v;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  const span = hi - lo || 1;
  const max = def.maxHeight;
  const wall = Math.max(WALL_MIN, max + WALL_EXTRA);
  for (let iz = 0; iz <= RES; iz++) {
    for (let ix = 0; ix <= RES; ix++) {
      const i = iz * STRIDE + ix;
      const x = ORIGIN + ix * CELL;
      const z = ORIGIN + iz * CELL;
      if (Math.abs(x) > PLAY_HALF || Math.abs(z) > PLAY_HALF) {
        heights[i] = wall;
        continue;
      }
      const t = (raw[i] - lo) / span; // 0..1
      let h = t * max;
      if (def.terrain === 'terraces') {
        // 3.5 m 단위 계단. 단 위는 평평하고, 단 사이에 경사를 남긴다.
        const q = h / TERRACE_STEP;
        const k = Math.floor(q);
        h = (k + smooth((q - k - 0.6) / 0.4)) * TERRACE_STEP;
      } else if (def.terrain === 'crater') {
        const d = Math.sqrt(x * x + z * z);
        const bowl = max * CRATER_RIM * (d / CRATER_RADIUS) * (d / CRATER_RADIUS);
        const rim = max * CRATER_RIM;
        const plate = rim + Math.round(t * (max - rim) / PLATE_STEP) * PLATE_STEP;
        if (d < CRATER_RADIUS) {
          h = bowl;
        } else {
          const s = smooth((d - CRATER_RADIUS) / CRATER_BLEND);
          h = rim + (plate - rim) * s;
        }
      }
      heights[i] = clamp(h, 0, max);
    }
  }
  return heights;
}

export function heightAt(layout, x, z) {
  // @hot
  const n = layout.res;
  const cell = layout.cell;
  const half = (n * cell) / 2;
  const gx = clamp((x + half) / cell, 0, n);
  const gz = clamp((z + half) / cell, 0, n);
  let ix = Math.floor(gx);
  let iz = Math.floor(gz);
  if (ix > n - 1) ix = n - 1;
  if (iz > n - 1) iz = n - 1;
  const fx = gx - ix;
  const fz = gz - iz;
  const h = layout.heights;
  const stride = n + 1;
  const i = iz * stride + ix;
  const a = h[i] + (h[i + 1] - h[i]) * fx;
  const b = h[i + stride] + (h[i + stride + 1] - h[i + stride]) * fx;
  return a + (b - a) * fz;
  // @endhot
}

function farEnough(list, count, x, z, minDist) {
  const m2 = minDist * minDist;
  for (let i = 0; i < count; i++) {
    if (dist2XZ(list[i].x, list[i].z, x, z) < m2) return false;
  }
  return true;
}

function buildStarts(def, rng) {
  const base = def.fixedBeacon ? 64 : 50; // 비컨이 중심에 고정이면 시작이 60 m 밖이어야 한다
  const out = [];
  for (let i = 0; i < START_COUNT; i++) {
    const ang = (45 + 90 * i + rng.range(-8, 8)) * DEG;
    const r = base + rng.range(-3, 3);
    out.push({ x: Math.cos(ang) * r, z: Math.sin(ang) * r });
  }
  return out;
}

function buildBeacons(def, starts, rng, center) {
  const out = [];
  if (def.fixedBeacon) {
    for (let i = 0; i < BEACON_COUNT; i++) out.push({ x: center.x, z: center.z });
    return out;
  }
  const off = rng.range(0, 60);
  for (let i = 0; i < BEACON_COUNT; i++) {
    const ang = (off + 60 * i + rng.range(-10, 10)) * DEG;
    const r = rng.range(48, 58);
    out.push({ x: Math.cos(ang) * r, z: Math.sin(ang) * r });
  }
  // 모든 시작 지점에서 60 m 이상 떨어진 비컨이 하나 이상 있어야 한다.
  // 없으면 그 시작 지점에서 가장 가까운 비컨을 반대편으로 옮긴다.
  const far2 = BEACON_FAR * BEACON_FAR;
  for (let s = 0; s < starts.length; s++) {
    const st = starts[s];
    let ok = false;
    let near = 0;
    let nearD = Infinity;
    for (let b = 0; b < out.length; b++) {
      const d = dist2XZ(st.x, st.z, out[b].x, out[b].z);
      if (d >= far2) ok = true;
      if (d < nearD) { nearD = d; near = b; }
    }
    if (!ok) {
      const len = Math.hypot(st.x, st.z) || 1;
      out[near] = { x: (-st.x / len) * 55, z: (-st.z / len) * 55 };
    }
  }
  // 옮긴 뒤에도 모든 시작 지점이 조건을 만족하는지 다시 검사한다.
  for (let s = 0; s < starts.length; s++) {
    let ok = false;
    for (let b = 0; b < out.length && !ok; b++) {
      if (dist2XZ(starts[s].x, starts[s].z, out[b].x, out[b].z) >= far2) ok = true;
    }
    if (!ok) throw new Error('비컨 배치 실패: 시작 지점 ' + s + '에서 ' + BEACON_FAR + ' m 밖 비컨이 없다');
  }
  return out;
}

function buildProps(def, rng, keepOut) {
  const props = [];
  const lim = PLAY_HALF - EDGE_MARGIN;
  for (let p = 0; p < def.props.length; p++) {
    const pd = def.props[p];
    for (let n = 0; n < pd.count; n++) {
      for (let tries = 0; tries < 40; tries++) {
        const scale = rng.range(0.85, 1.2);
        const radius = pd.radius * scale;
        const x = rng.range(-lim, lim);
        const z = rng.range(-lim, lim);
        let ok = true;
        for (let k = 0; k < keepOut.length && ok; k++) {
          const m = CLEAR_RADIUS + radius;
          if (dist2XZ(keepOut[k].x, keepOut[k].z, x, z) < m * m) ok = false;
        }
        for (let k = 0; k < props.length && ok; k++) {
          const m = props[k].radius + radius;
          if (dist2XZ(props[k].x, props[k].z, x, z) < m * m) ok = false;
        }
        if (!ok) continue;
        props.push({ kind: pd.kind, x, z, radius, height: pd.height * scale, rotY: rng.range(0, Math.PI * 2), scale });
        break;
      }
    }
  }
  return props;
}

function buildSpots(rng, props, starts, beacons) {
  const spots = [];
  const lim = PLAY_HALF - EDGE_MARGIN;
  for (let tries = 0; tries < 20000 && spots.length < SPOT_COUNT; tries++) {
    const x = rng.range(-lim, lim);
    const z = rng.range(-lim, lim);
    if (!farEnough(spots, spots.length, x, z, SPOT_GAP)) continue;
    if (!farEnough(starts, starts.length, x, z, 8)) continue;
    if (!farEnough(beacons, beacons.length, x, z, 5)) continue;
    let ok = true;
    for (let k = 0; k < props.length && ok; k++) {
      const m = props[k].radius + 1.5;
      if (dist2XZ(props[k].x, props[k].z, x, z) < m * m) ok = false;
    }
    if (ok) spots.push({ x, z });
  }
  return spots;
}

export function buildStageLayout(stageDef) {
  const rng = createRng(stageDef.seed);
  const heights = buildHeights(stageDef, rng);
  const center = { x: 0, z: 0 };
  const starts = buildStarts(stageDef, rng);
  const beacons = buildBeacons(stageDef, starts, rng, center);
  const keepOut = starts.concat(beacons, [center]);
  const props = buildProps(stageDef, rng, keepOut);
  const spots = buildSpots(rng, props, starts, beacons);

  const defs = new Map();
  for (let i = 0; i < stageDef.props.length; i++) defs.set(stageDef.props[i].kind, stageDef.props[i]);
  let colliderCount = 0;
  for (let i = 0; i < props.length; i++) if (defs.get(props[i].kind).blocksSight) colliderCount++;
  const colliders = new Float32Array(colliderCount * 3);
  let c = 0;
  for (let i = 0; i < props.length; i++) {
    if (!defs.get(props[i].kind).blocksSight) continue;
    colliders[c++] = props[i].x;
    colliders[c++] = props[i].z;
    colliders[c++] = props[i].radius;
  }
  return {
    res: RES,
    cell: CELL,
    heights,
    props,
    colliders,
    colliderCount,
    starts,
    beacons,
    spots,
    center,
    craterRadius: stageDef.terrain === 'crater' ? CRATER_RADIUS : 0,
  };
}

export function resolveCollision(layout, x, z, radius, out) {
  // @hot
  const cols = layout.colliders;
  const count = layout.colliderCount;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < count; i++) {
      const cx = cols[i * 3];
      const cz = cols[i * 3 + 1];
      const min = cols[i * 3 + 2] + radius;
      const dx = x - cx;
      const dz = z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2);
      if (d < 1e-6) {
        x = cx + min;
      } else {
        x = cx + (dx / d) * min;
        z = cz + (dz / d) * min;
      }
    }
  }
  const lim = PLAY_HALF - radius;
  out.x = clamp(x, -lim, lim);
  out.z = clamp(z, -lim, lim);
  return out;
  // @endhot
}

export function segmentBlocked(layout, ax, ay, az, bx, by, bz) {
  // @hot
  for (let i = 1; i <= 8; i++) {
    const t = i / 9;
    const x = ax + (bx - ax) * t;
    const z = az + (bz - az) * t;
    if (ay + (by - ay) * t < heightAt(layout, x, z)) return true;
  }
  const cols = layout.colliders;
  const count = layout.colliderCount;
  for (let i = 0; i < count; i++) {
    const r = cols[i * 3 + 2];
    if (segPointDist2(ax, az, bx, bz, cols[i * 3], cols[i * 3 + 1]) < r * r) return true;
  }
  return false;
  // @endhot
}
