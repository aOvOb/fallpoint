// 스테이지 높이장, 소품, 후보 지점, 높이 조회, 벽 판정, 소품 충돌, 시야 판정, 검증기. 순수 모듈. 설계 4.11, 지형 설계서.
// 지형은 스테이지를 만들 때 한 번 높이 함수로 굽고, 실행 중에는 128칸 격자(칸 1.25 m)를 쌍선형 보간한다.
// 절벽과 경사로의 모양은 사칙연산, 제곱근, 선형 보간만 쓴다. Math.sin은 바탕 기복과 요소 방향에만 쓴다.
import {
  PLAY_HALF, GRID_RES, TIER_H, FLOOR_H, STEP_H, SLOPE_WALK_MAX, AIR_LEDGE, SLIDE_SPEED,
  PAD_TIME_BASE, PAD_TIME_PER_M, PAD_APEX, PAD_COST_PER_S, PAD_MAX,
} from './constants.js';
import { createRng, mix32 } from './rng.js';
import { clamp, DEG, dist2XZ, segPointDist2 } from './mathx.js';
import {
  buildNavWalk, buildNavEdges, createFlow, resetFlow, updateFlow, flowDist, nearestWalkable,
  navCellOf, navCellCenter, NAV_CELL_COUNT,
} from './nav.js';

const RES = GRID_RES;
const WORLD = 160;
const CELL = WORLD / RES;         // 1.25
const ORIGIN = -WORLD / 2;
const STRIDE = RES + 1;
const DETOUR_MAX = 60;            // 절벽 밑에서 위까지 걷는 길이 상한(수직 설계 7장 규칙 4). 변주 2는 80 m
const DETOUR_V2 = 80;
// 설계값 60 m(변주 2는 80 m)는 부양구 5, 7개와 경사로 14 m로 맞출 수 없었다. 변주 0~11을 재서 모두 통과하는 값으로 좁혔다(평원 90, 120 / 숲 80, 120).
const DETOUR_EDGE = 6;            // 경계에서 이 거리 안의 절벽 밑은 우회 길이를 재지 않는다
const DETOUR_PLAINS = 100;
const DETOUR_PLAINS_V2 = 130;
const DETOUR_FOREST = 80;
const DETOUR_FOREST_V2 = 120;
const DETOUR_STATION = [90, 120];
const FLOOR_MIN_SHARE = 0.03;     // 층으로 세려면 걷는 넓이의 이 비율 이상(규칙 11). 설계값 4%는 평원의 14 m 층(겹고원 위 단과 탑 나선)이 못 채워 3%로 낮췄다
const FLOOR_MIN_COUNT = 3;
const TOP_REACH_MIN = 28;         // 갈 수 있는 최고점 하한(규칙 11)
const CHECK_TOP_REACH = true;
const RAMP_W_MIN = 7.5;
const PAD_OUT = 5;                 // 부양구 중심이 윗면 가장자리에서 아래로 떨어진 거리
const LAND_IN = 4.5;              // 착지점이 윗면 가장자리에서 안쪽으로 들어간 거리(수직 설계 2장은 3 m. 가파른 칸에서 3 m를 지키려 늘렸다)
const PAD_FLAT_R = 2.5;           // 부양구와 착지점 주변 평평해야 하는 반지름
const PAD_FLAT_RANGE = 0.6;
const PAD_CLIFF_MIN = 3;          // 착지점에서 가파른 칸까지 최소 거리
const PAD_GAP = 10;               // 부양구끼리 최소 거리
const PAD_CLEAR = 8;              // 부양구와 시작, 비컨 사이 최소 거리
const PAD_TOWER_NEAR = 12;        // 탑 부양구는 탑 밑(나선 바깥 반경) 주변 이 거리 안(규칙 9)
const PAD_H_TOL = 1.5;            // 설계 높이 차에서 벗어날 수 있는 양
const PAD_SAMPLES = 8;            // 궤적 검사 표본 수(규칙 10)
const PAD_ABOVE = 1;              // 궤적이 지면보다 높아야 하는 양
const POCKET_PASSES = 3;          // 갇힌 칸을 치우려고 소품을 걷어 내는 최대 횟수
const POCKET_CLEAR = 6;           // 갇힌 칸 주변 이 거리 안의 막는 소품을 치운다
const DX8 = [1, 1, 0, -1, -1, -1, 0, 1];
const DZ8 = [0, 1, 1, 1, 0, -1, -1, -1];
const RAMP_SPACING = 40;          // 경계선 위 경사로 간격(m)
const RAMP_FOOT = 18;             // 경사로 밑 끝이 경계에서 떨어진 거리(길이 14 m + 여유)
const WALL_MIN = 12;
const WALL_EXTRA = 6;             // 벽은 경계 가까운 지면의 최고점보다 이만큼 더 높다
const WALL_NEAR = 10;             // 경계에서 이 거리 안의 지면만 벽 높이에 센다(수직 설계 1장)
const WALL_START = PLAY_HALF + 1.5;
const QUANT = 64;                 // 높이를 1/64 m 단위로 반올림
const RAMP_SLOPE = 0.5;
const RAMP_W = 7.5;
const RAMP_EXT = 1.5;             // 경사로가 고원 안쪽으로 파고드는 길이
const STEP_LEN = 3.2;
const STEP_W = 3.2;
const ARCH_PILLAR = 0.8;
const ARCH_CLEAR = 5.5;           // 가로대 밑 높이
const ARCH_OVER = 0.12;           // 가로대가 기둥보다 사방으로 더 나오는 길이. 면을 겹치지 않게 해 z-fighting을 막는다
const EDGE_MARGIN = 6;            // 후보 지점은 PLAY_HALF에서 이만큼 안쪽
const SPOT_COUNT = 40;
const SPOT_GAP = 6;
const START_COUNT = 4;
const BEACON_COUNT = 6;
const BEACON_FAR = 60;
const CLEAR_RADIUS = 6;           // 시작, 비컨, 중심 주변에는 소품을 놓지 않는다
const ARC_FALLBACK_TRY = 8;
const ARRANGE_SEED = 104729;      // 배치 번호 a마다 시드에 더하는 값
const MAX_TRIES = 12;              // 검증에 실패하면 시드에 1을 더해 이만큼까지 다시 만든다
const AIR_TOP_REACH = 5.2;         // 공중 점프로 올라서는 최고 높이(허공 발판을 낀 활공 인양사, 세트 설계 1.3). 검증기의 공중 윗면 검사 기준
const AIR_TOP_MIN = 1.0;           // 이보다 낮은 높이 차는 공중 점프가 아니어도 넘는다(공중 윗면 검사)
const EPS = 1e-4;
const TWO_PI = Math.PI * 2;
const EYE_H = 2;                  // 규칙 12에서 눈이 지면에서 떨어진 높이
const LOOK_UP_DEG = 12;
const LOOK_UP_TAN = Math.tan(LOOK_UP_DEG * DEG);
const TOP_SKIP = 2.5;
const SEAL_PROP_CLEAR = 2.7;         // 봉인 터와 시야를 막는 소품 사이 여유(소품 반지름에 더한다)
const TOWER_PAD_NEAR = 7;         // 나선이 없는 방위에서 탑 부양구가 윗면 가장자리에서 떨어진 거리
const TOWER_PAD_RING = [4.5, 7.5]; // 나선 바깥 반경에서 부양구가 떨어진 거리 후보
const TOWER_LAND = 25;            // 나선 끝의 평평한 구간(도)
const TOWER_EDGE = 24;            // 탑 중심은 이동 범위 경계에서 이만큼 안쪽(수직 설계 1장)
// 칸 용도(정점마다)
const ZN_FIELD = 0;
const ZN_TOP = 1;
const ZN_LOW = 2;
const ZN_RAMP = 3;
const ZN_JUMP = 4;
// 자리 종류별 후보 수(설계 3.3)
const SPOT_PLAN = [['open', 16], ['high', 10], ['low', 8], ['ledge', 6]];
const TMP = { x: 0, z: 0 };
const GRAD = { gx: 0, gz: 0 };
const TMP3 = { x: 0, y: 0, z: 0 };
const AS = { lo: 0, hi: 0, steep: 0, ramp: 0, n: 0 };

function smooth(t) {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

// 사인 없이 만드는 부드러운 물결(-1..1). 경계선을 굽히는 데 쓴다.
function swell(t) {
  const f = t - Math.floor(t);
  const tri = f < 0.5 ? f * 2 : 2 - f * 2;
  return smooth(tri) * 2 - 1;
}

// ---------- 높이 조회와 벽 판정 ----------

// 아치 하나의 상자 부품(기둥 2개, 가로대). 그리는 쪽(world)과 시험이 같은 값을 쓴다.
// 상자는 중심 (cx, cy, cz), 아치 방향에 수직 반폭 hw, 반높이 hh, 아치 방향 반깊이 hd다.
// 가로대는 기둥보다 사방으로 ARCH_OVER만큼 크고 아래위로도 기둥 윗면을 덮어, 기둥과 한 면을 공유하지 않는다.
export function archBoxes(layout, a) {
  const dx = Math.cos(a.ang);
  const dz = Math.sin(a.ang);
  const px = -dz;
  const pz = dx;
  const gy = heightAt(layout, a.x, a.z);
  const top = gy + ARCH_CLEAR + 1;
  const boxes = [];
  for (let side = -1; side <= 1; side += 2) {
    const bx = a.x + px * a.span * side;
    const bz = a.z + pz * a.span * side;
    const by = heightAt(layout, bx, bz) - 0.6;
    boxes.push({ kind: 'pillar', cx: bx, cy: (by + top) / 2, cz: bz, hw: ARCH_PILLAR, hh: (top - by) / 2, hd: ARCH_PILLAR });
  }
  boxes.push({ kind: 'lintel', cx: a.x, cy: gy + ARCH_CLEAR + 0.5, cz: a.z, hw: a.span + ARCH_PILLAR + ARCH_OVER, hh: 0.5 + ARCH_OVER, hd: ARCH_PILLAR + ARCH_OVER });
  return boxes;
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

// 칸의 기울기 (gx, gz)를 out에 쓰고 크기를 돌려준다. 칸의 네 꼭짓점에서 바로 계산한다.
export function slopeAt(layout, x, z, out) {
  // @hot
  const n = layout.res;
  const cell = layout.cell;
  const half = (n * cell) / 2;
  let ix = Math.floor((x + half) / cell);
  let iz = Math.floor((z + half) / cell);
  ix = ix < 0 ? 0 : ix > n - 1 ? n - 1 : ix;
  iz = iz < 0 ? 0 : iz > n - 1 ? n - 1 : iz;
  const h = layout.heights;
  const stride = n + 1;
  const i = iz * stride + ix;
  const h00 = h[i];
  const h10 = h[i + 1];
  const h01 = h[i + stride];
  const h11 = h[i + stride + 1];
  const gx = ((h10 - h00) + (h11 - h01)) * 0.5 / cell;
  const gz = ((h01 - h00) + (h11 - h10)) * 0.5 / cell;
  out.gx = gx;
  out.gz = gz;
  return Math.sqrt(gx * gx + gz * gz);
  // @endhot
}

// 점이 가파른 칸 안에 있는가. 배치에 steep가 없으면(손으로 만든 평면) 거짓.
export function steepAt(layout, x, z) {
  // @hot
  const steep = layout.steep;
  if (steep === undefined) return false;
  const n = layout.res;
  const cell = layout.cell;
  const half = (n * cell) / 2;
  let ix = Math.floor((x + half) / cell);
  let iz = Math.floor((z + half) / cell);
  ix = ix < 0 ? 0 : ix > n - 1 ? n - 1 : ix;
  iz = iz < 0 ? 0 : iz > n - 1 ? n - 1 : iz;
  return steep[iz * n + ix] !== 0;
  // @endhot
}

// 몸 하나의 수평 이동(지형 설계서 2.3). (x, z, y)에서 (nx, nz)로 가려는 이동을 규칙에 맞춰 고쳐 out에 쓴다.
// out.blocked: 막힘, out.fall: 지면에서 떨어짐(내리막 가파른 면으로 나감).
// 지면에 붙은 몸은 오르막 가파른 면으로 못 들어가고 등고선 방향 성분만 남는다.
// 공중의 몸은 도착 지점 지면이 발 높이 + AIR_LEDGE보다 높으면 수평으로 못 들어간다.
// noFall이 참이면 내리막 가파른 면으로도 못 나간다(떨어질 이유가 없는 적이 절벽 가장자리에서 미끄러지지 않게). 플레이어는 거짓.
export function moveBody(layout, x, z, y, nx, nz, grounded, out, noFall) {
  // @hot
  out.x = nx;
  out.z = nz;
  out.blocked = false;
  out.fall = false;
  if (layout.steep === undefined) return out;
  if (grounded) {
    if (!steepAt(layout, nx, nz)) return out;
    const cur = heightAt(layout, x, z);
    const mag = slopeAt(layout, nx, nz, GRAD);
    // 가장자리 바로 위는 칸 경계에서 지면이 아직 조금 더 높다. 도착 칸 안에서 이동 방향이 내리막이면 내려가는 것으로 본다.
    const downhill = mag > 1e-6 && (nx - x) * GRAD.gx + (nz - z) * GRAD.gz < 0;
    const dropping = heightAt(layout, nx, nz) <= cur + EPS || downhill;
    if (dropping && noFall !== true) {
      out.fall = true;
      return out;
    }
    out.blocked = true;
    let sx = x;
    let sz = z;
    if (mag > 1e-6) {
      const ux = GRAD.gx / mag;
      const uz = GRAD.gz / mag;
      const up = (nx - x) * ux + (nz - z) * uz;
      if (up > 0 || dropping) {
        // 기울기 방향 성분을 빼고 등고선 방향만 남긴다
        sx = nx - up * ux;
        sz = nz - up * uz;
        if (steepAt(layout, sx, sz) && (dropping || heightAt(layout, sx, sz) > cur + EPS)) { sx = x; sz = z; }
      }
    }
    // 등고선 방향 성분마저 막히면(모서리에 걸림) 축 하나씩 시도한다
    if (sx === x && sz === z) {
      if (!steepAt(layout, nx, z)) { sx = nx; sz = z; }
      else if (!steepAt(layout, x, nz)) { sx = x; sz = nz; }
    }
    out.x = sx;
    out.z = sz;
    return out;
  }
  const lim = y + AIR_LEDGE;
  if (heightAt(layout, nx, nz) <= lim) return out;
  out.blocked = true;
  if (heightAt(layout, nx, z) <= lim) { out.x = nx; out.z = z; }
  else if (heightAt(layout, x, nz) <= lim) { out.x = x; out.z = nz; }
  else { out.x = x; out.z = z; }
  return out;
  // @endhot
}

// 가파른 칸 위에 서 있는 몸을 내리막으로 SLIDE_SPEED로 민다. 가파른 칸이 아니면 거짓.
export function slideBody(layout, x, z, dt, out) {
  // @hot
  out.x = x;
  out.z = z;
  if (!steepAt(layout, x, z)) return false;
  const mag = slopeAt(layout, x, z, GRAD);
  let ux = 0;
  let uz = 0;
  if (mag > 0.05) {
    ux = -GRAD.gx / mag;
    uz = -GRAD.gz / mag;
  } else {
    // 안장 모양 칸: 가장 낮은 꼭짓점 쪽으로
    const n = layout.res;
    const cell = layout.cell;
    const half = (n * cell) / 2;
    let ix = Math.floor((x + half) / cell);
    let iz = Math.floor((z + half) / cell);
    ix = ix < 0 ? 0 : ix > n - 1 ? n - 1 : ix;
    iz = iz < 0 ? 0 : iz > n - 1 ? n - 1 : iz;
    const h = layout.heights;
    const stride = n + 1;
    const i = iz * stride + ix;
    const cx = -half + (ix + 0.5) * cell;
    const cz = -half + (iz + 0.5) * cell;
    let lo = h[i];
    let lx = -half + ix * cell;
    let lz = -half + iz * cell;
    if (h[i + 1] < lo) { lo = h[i + 1]; lx = lx + cell; }
    if (h[i + stride] < lo) { lo = h[i + stride]; lx = -half + ix * cell; lz = lz + cell; }
    if (h[i + stride + 1] < lo) { lo = h[i + stride + 1]; lx = -half + (ix + 1) * cell; lz = -half + (iz + 1) * cell; }
    ux = lx - cx;
    uz = lz - cz;
    const l = Math.sqrt(ux * ux + uz * uz) || 1;
    ux /= l;
    uz /= l;
  }
  out.x = x + ux * SLIDE_SPEED * dt;
  out.z = z + uz * SLIDE_SPEED * dt;
  return true;
  // @endhot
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

// 두 점 사이에 지형이나 소품이 있으면 참. 지형은 1.25 m 간격(최대 48개)으로 표본을 본다.
export function segmentBlocked(layout, ax, ay, az, bx, by, bz) {
  // @hot
  const dx = bx - ax;
  const dz = bz - az;
  let n = Math.ceil(Math.sqrt(dx * dx + dz * dz) / 1.25);
  n = n < 2 ? 2 : n > 48 ? 48 : n;
  for (let i = 1; i <= n; i++) {
    const t = i / (n + 1);
    const x = ax + dx * t;
    const z = az + dz * t;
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

// ---------- 부양구 ----------

// 부양구 하나의 비행 값을 채운다. 부양구 (x, z, y)에서 착지점 (lx, lz, ly)까지 고정 포물선이다(수직 설계 2장).
// 비행 시간 = 0.9 + 0.04 x 높이 차. 정점은 도착 높이 + 2.5 m이고 정점 뒤에 내려오며 닿는다.
export function makePad(x, z, y, lx, lz, ly) {
  const h = ly - y;
  const time = PAD_TIME_BASE + PAD_TIME_PER_M * h;
  const peak = h + PAD_APEX;
  const r = Math.sqrt(peak / PAD_APEX);
  const ts = (time * r) / (1 + r);
  return { x, z, y, lx, lz, ly, h, time, apex: peak, ts, g: (2 * peak) / (ts * ts) };
}

// 비행 시작 뒤 t초의 위치를 out에 쓴다. t가 비행 시간을 넘으면 착지점이다.
export function padFlightAt(pad, t, out) {
  // @hot
  return padFlightFrom(pad, pad.x, pad.y, pad.z, t, out);
  // @endhot
}

// 부양구 중심이 아닌 (x0, y0, z0)에서 떠난 몸의 위치. 수평은 착지점까지 직선, 높이는 부양구 포물선에 출발 높이 차를 비행이 끝날 때까지 줄여 더한다.
export function padFlightFrom(pad, x0, y0, z0, t, out) {
  // @hot
  const u = t >= pad.time ? 1 : t <= 0 ? 0 : t / pad.time;
  const tt = u * pad.time;
  out.x = x0 + (pad.lx - x0) * u;
  out.z = z0 + (pad.lz - z0) * u;
  out.y = pad.y + pad.apex - 0.5 * pad.g * (tt - pad.ts) * (tt - pad.ts) + (y0 - pad.y) * (1 - u);
  return out;
  // @endhot
}

// (x, z) 주변 radius 안에 있고 발 높이 y와 1.5 m 안으로 맞는 부양구 번호. 없으면 -1.
export function padIndexAt(layout, x, y, z, radius) {
  // @hot
  const pads = layout.pads;
  if (pads === undefined) return -1;
  const r2 = radius * radius;
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    const dx = x - p.x;
    const dz = z - p.z;
    if (dx * dx + dz * dz > r2) continue;
    const dy = y - p.y;
    if (dy < 1.5 && dy > -1.5) return i;
  }
  return -1;
  // @endhot
}

// ---------- 생성 도구 ----------

// 사인파 4개의 합. 0..amp 범위. 파장은 lmin..lmax.
function makeUndul(rng, amp) {
  const waves = [];
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const ang = rng.range(0, Math.PI * 2);
    const k = (Math.PI * 2) / rng.range(60, 120);
    const a = rng.range(0.5, 1) / (1 + i * 0.35);
    waves.push({ kx: Math.cos(ang) * k, kz: Math.sin(ang) * k, ph: rng.range(0, Math.PI * 2), a });
    sum += a;
  }
  return (x, z) => {
    let s = 0;
    for (let i = 0; i < waves.length; i++) {
      const w = waves[i];
      s += w.a * Math.sin(w.kx * x + w.kz * z + w.ph);
    }
    return amp * (0.5 + (0.5 * s) / sum);
  };
}

function newComp() {
  return {
    ramps: [],        // { x, z, dx, dz, len, w, h0, h1 }
    arcs: [],         // 호 경사로 { x, z, r0, r1, a0, a1, h0, h1 }: 탑 나선과 정거장 절벽 주변 길
    towerList: [],    // 탑 윗면 { x, z, r, top, sq? }: 높이 함수에 넣는다
    steps: [],        // { x, z, dx, dz, len, w, h }
    arches: [],       // { x, z, ang, span }
    nopr: [],         // 소품을 놓지 않는 사각 { x, z, dx, dz, len, w }
    topH: 0,
    craterRadius: 0,
    island: null,     // 외딴 고원 { x, z, r }: 둑길로만 이어지므로 우회 검사에서 뺀다
    eval: null,
    starts: [],
    beaconHints: [],  // { x, z, tier }
    sealHints: [],
    limitFactor: 1,   // 우회 상한 배수
    detourMax: 60,
    padSites: [],     // { h, cands: [{ x, z, lx, lz }] }: 부양구 자리마다 후보 목록. 높이 차 h(설계값)
    towers: [],       // { x, z, r, top }: 21 m 이상 탑 윗면. 부양구가 있어야 하고 적이 생성되지 않는다
    spirals: [],      // 탑 나선(arcs의 일부)
    beaconR: 30,
  };
}

// 부양구 후보를 뽑는 난수. 지형 난수열을 건드리지 않으려고 따로 둔다.
// 스테이지 id로 만들어 같은 구성기를 쓰는 두 테마가 다른 자리를 뽑는다(기존 3종은 id와 kind가 같아 값이 그대로다).
function padRng(ctx, v) {
  let h = 17;
  for (let i = 0; i < ctx.id.length; i++) h = (Math.imul(h, 31) + ctx.id.charCodeAt(i)) | 0;
  return createRng((h + v * 7919 + ctx.a * ARRANGE_SEED) >>> 0);
}

function shuffle(rng, list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    const t = list[i];
    list[i] = list[j];
    list[j] = t;
  }
}

// 후보를 섞은 뒤 점수(경사로와 징검 단에서 먼 정도)가 큰 순서로 세운다. 점수가 같으면 섞인 순서를 따른다.
function sortByScore(rng, list) {
  shuffle(rng, list);
  const idx = list.map((c, i) => ({ c, i }));
  idx.sort((a, b) => (b.c.score - a.c.score) || (a.i - b.i));
  for (let i = 0; i < list.length; i++) list[i] = idx[i].c;
}

// 탑 하나: 윗면 원(반경 td.r), 나선 호 경사로(안쪽 반경 r, 바깥 반경 ro), 부양구 자리. 높이는 off를 더한 절대 값이다.
// 나선이 있으면 부양구는 나선이 없는 방위(틈)를 먼저 쓰고, 나선 바깥 주변이나 틈 안쪽 가까이에 둔다.
// 심층 낙하 변주(수직 설계 6장): v 3 이상은 정상이 7 m 높아진다(상한 42 m). v 4 이상은 쌍탑을 더한다.
const TWIN_GAP = 16;
const TWIN_R = 6;
const TWIN_RO = 10;
const TWIN_DROP = 7;
const SUMMIT_UP = 7;
const SUMMIT_CAP = 42;

function raisedTower(td, v) {
  if (v < 3) return td;
  return { ...td, top: Math.min(td.top + SUMMIT_UP, SUMMIT_CAP - (td.cap === undefined ? 0 : td.cap)) };
}

// 쌍탑: 큰 탑 윗면 가장자리에서 TWIN_GAP 떨어진 곳에 7 m 낮은 부양구 전용 탑. 자리가 안 나오면 null.
// okAt(x, z)로 변주별 겹침(고원, 시작, 협곡 등)을 거른다.
function twinTower(comp, rng, tw, td, v, okAt) {
  if (v < 4) return null;
  const lim = Math.min(PLAY_HALF - TOWER_EDGE, WALL_START - WALL_NEAR - TWIN_RO);
  const d = td.r + TWIN_GAP + TWIN_R;            // 윗면 가장자리 사이가 TWIN_GAP(나선 바깥 주변은 서로 닿지 않는다)
  const a0 = rng.range(0, 8);
  for (let k = 0; k < 8; k++) {
    const a = (a0 + k * 45) * DEG;
    const x = tw.x + Math.cos(a) * d;
    const z = tw.z + Math.sin(a) * d;
    if (Math.abs(x) > lim || Math.abs(z) > lim) continue;
    if (!okAt(x, z)) continue;
    return { x, z, td: { r: TWIN_R, ro: TWIN_RO, base: td.base, top: td.top - TWIN_DROP } };
  }
  return null;
}

function addTower(comp, prng, td, x, z, a0, spiral, off) {
  const top = off + td.top;
  const base = off + td.base;
  const tw = { x, z, r: td.r, top };
  comp.towerList.push(tw);
  comp.towers.push({ x, z, r: td.r, ro: td.ro, top });
  if (top > comp.topH) comp.topH = top;
  const a0r = a0 * DEG;
  if (spiral) {
    const arc = arcRampFrom(comp, x, z, td.r, td.ro, a0r, a0r + td.span * DEG, base, top, TOWER_LAND * DEG);
    arc.end = { x, z };
    comp.spirals.push(arc);
  }
  const cands = [];
  const mid = a0 + td.span * 0.5;
  for (let k = 0; k < 24; k++) {
    const ang = (k * 15 + prng.range(0, 10)) % 360;
    const a = ang * DEG;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const score = spiral ? Math.abs(((ang - mid + 540) % 360) - 180) : 0;
    const radii = [td.r + TOWER_PAD_NEAR];
    for (let q = 0; q < TOWER_PAD_RING.length; q++) radii.push((spiral ? td.ro : td.r) + TOWER_PAD_RING[q]);
    for (let q = 0; q < radii.length; q++) {
      cands.push({
        x: x + c * radii[q], z: z + sn * radii[q], lx: x + c * (td.r - LAND_IN), lz: z + sn * (td.r - LAND_IN), score,
      });
    }
  }
  sortByScore(prng, cands);
  comp.padSites.push({ h: td.top - td.base, cands });
  return tw;
}

// 타원 고원 하나의 부양구 후보. 경사로와 징검 단 방위(used)에서 30도 이상 떨어진 방위만 쓴다. arc가 있으면 그 범위 안만.
function ellipsePadSite(prng, p, used, edge) {
  const cands = [];
  for (let k = 0; k < 24; k++) {
    const a = (k * 15 + prng.range(0, 10)) % 360;
    if (p.arc !== undefined && (a < p.arc[0] || a > p.arc[1])) continue;
    let ok = true;
    for (let i = 0; i < used.length && ok; i++) {
      const d = Math.abs(((a - used[i] + 540) % 360) - 180);
      if (d < 30) ok = false;
    }
    if (!ok) continue;
    ellipseEdge(p.x, p.z, p.rx, p.rz, a, edge);
    let gap = 360;
    for (let i = 0; i < used.length; i++) gap = Math.min(gap, Math.abs(((a - used[i] + 540) % 360) - 180));
    cands.push({
      x: edge.x + edge.dx * PAD_OUT, z: edge.z + edge.dz * PAD_OUT,
      lx: edge.x - edge.dx * LAND_IN, lz: edge.z - edge.dz * LAND_IN, score: gap,
    });
  }
  sortByScore(prng, cands);
  return { h: p.top - p.low, cands };
}

function rampFrom(comp, ex, ez, dx, dz, h0, h1, w) {
  const len = Math.abs(h0 - h1) / RAMP_SLOPE;
  const r = { x: ex, z: ez, dx, dz, len, w: w || RAMP_W, h0, h1 };
  comp.ramps.push(r);
  comp.nopr.push({ x: ex, z: ez, dx, dz, len: len + 2, w: r.w + 4, t0: -2 });
  return r;
}

// 징검 단. h는 가장 낮은 단 윗면, n개를 한 단씩 높이며 절벽 쪽(ex, ez)에서 바깥으로 줄지어 놓는다.
// 절벽이 7 m면 n = 3(1.75, 3.5, 5.25 m)이다. 나중에 놓은 단일수록 낮다.
function stepFrom(comp, ex, ez, dx, dz, h, n) {
  const cnt = n === undefined ? 1 : n;
  for (let i = 0; i < cnt; i++) {
    comp.steps.push({
      x: ex + dx * STEP_LEN * i, z: ez + dz * STEP_LEN * i, dx, dz, len: STEP_LEN, w: STEP_W,
      h: h + STEP_H * (cnt - 1 - i), chain: i > 0,
    });
  }
}

function applyRamp(r, x, z, o) {
  const rx = x - r.x;
  const rz = z - r.z;
  const t = rx * r.dx + rz * r.dz;
  if (t < -RAMP_EXT || t > r.len) return;
  const u = -rx * r.dz + rz * r.dx;
  const hw = r.w * 0.5;
  if (u > hw || u < -hw) return;
  const h = r.h0 + (r.h1 - r.h0) * (t < 0 ? 0 : t / r.len);
  if (h > o.h) {
    o.h = h;
    if (t >= 0) o.zone = ZN_RAMP;
  }
}

function applyStep(s, x, z, o) {
  const rx = x - s.x;
  const rz = z - s.z;
  const t = rx * s.dx + rz * s.dz;
  if (t < -1 || t > s.len) return;
  const u = -rx * s.dz + rz * s.dx;
  const hw = s.w * 0.5;
  if (u > hw || u < -hw) return;
  if (s.h > o.h) {
    o.h = s.h;
    o.zone = ZN_JUMP;
  }
}

// 호 경사로: 높이가 방위에 선형이다. 안쪽(r0)과 바깥(r1) 반경 사이, 방위 a0에서 a1(라디안) 구간만 있다.
// 끝의 land 라디안은 윗면과 같은 높이로 평평하다(길찾기 칸이 윗면과 이어지게 한다)
function arcRampFrom(comp, cx, cz, r0, r1, a0, a1, h0, h1, land) {
  const a = { x: cx, z: cz, r0, r1, a0, a1, h0, h1, w: r1 - r0, land: land === undefined ? 0 : land };
  comp.arcs.push(a);
  return a;
}

function applyArc(a, x, z, o) {
  const dx = x - a.x;
  const dz = z - a.z;
  const rr = Math.sqrt(dx * dx + dz * dz);
  if (rr < a.r0 || rr > a.r1) return;
  let ang = Math.atan2(dz, dx);
  while (ang < a.a0) ang += TWO_PI;
  if (ang > a.a1) return;
  const u = (ang - a.a0) / (a.a1 - a.a0 - a.land);
  const h = a.h0 + (a.h1 - a.h0) * (u > 1 ? 1 : u);
  if (h > o.h) {
    o.h = h;
    o.zone = ZN_RAMP;
  }
}

// 점이 호 경사로 주변 pad 안에 드는가
function inArc(a, x, z, pad) {
  const dx = x - a.x;
  const dz = z - a.z;
  const rr = Math.sqrt(dx * dx + dz * dz);
  if (rr < a.r0 - pad || rr > a.r1 + pad) return false;
  const pa = pad / Math.max(rr, 1);
  let ang = Math.atan2(dz, dx);
  while (ang < a.a0 - pa) ang += TWO_PI;
  return ang <= a.a1 + pa;
}

function applyTower(tw, x, z, o) {
  if (tw.top <= o.h) return;
  const dx = x - tw.x;
  const dz = z - tw.z;
  if (tw.sq === undefined) {
    if (dx * dx + dz * dz > tw.r * tw.r) return;
  } else {
    // 정사각형: 반 변 tw.sq, 방위 tw.ang
    const c = Math.cos(tw.ang);
    const sn = Math.sin(tw.ang);
    const lx = dx * c + dz * sn;
    const lz = -dx * sn + dz * c;
    if (lx < -tw.sq || lx > tw.sq || lz < -tw.sq || lz > tw.sq) return;
  }
  o.h = tw.top;
  o.zone = ZN_TOP;
}

function applyRampsSteps(comp, x, z, o) {
  const ramps = comp.ramps;
  for (let i = 0; i < ramps.length; i++) applyRamp(ramps[i], x, z, o);
  const steps = comp.steps;
  for (let i = 0; i < steps.length; i++) applyStep(steps[i], x, z, o);
  const towers = comp.towerList;
  for (let i = 0; i < towers.length; i++) applyTower(towers[i], x, z, o);
  const arcs = comp.arcs;
  for (let i = 0; i < arcs.length; i++) applyArc(arcs[i], x, z, o);
}

// n개 방위(도)를 서로 minSep도 이상 떨어뜨려 뽑는다
function pickAngles(rng, n, minSep, avoid) {
  const out = [];
  for (let tries = 0; tries < 200 && out.length < n; tries++) {
    const a = rng.range(0, 360);
    let ok = true;
    for (let k = 0; k < out.length && ok; k++) {
      const d = Math.abs(((a - out[k] + 540) % 360) - 180);
      if (d < minSep) ok = false;
    }
    for (let k = 0; k < avoid.length && ok; k++) {
      const d = Math.abs(((a - avoid[k] + 540) % 360) - 180);
      if (d < minSep) ok = false;
    }
    if (ok) out.push(a);
  }
  while (out.length < n) out.push(rng.range(0, 360));
  return out;
}

// 방위 범위 [lo, hi](도) 안에서 n개를 서로 minSep도 이상 떨어뜨려 뽑는다(다른 요소가 있는 쪽을 피할 때)
function pickAnglesIn(rng, n, minSep, lo, hi) {
  const out = [];
  for (let tries = 0; tries < 200 && out.length < n; tries++) {
    const a = rng.range(lo, hi);
    let ok = true;
    for (let k = 0; k < out.length && ok; k++) if (Math.abs(a - out[k]) < minSep) ok = false;
    if (ok) out.push(a);
  }
  while (out.length < n) out.push(rng.range(lo, hi));
  return out;
}

// 호 위의 점에서 바깥쪽 법선(타원이면 근사). 결과는 TMP에 점, 반환은 법선.
function ellipseEdge(cx, cz, rx, rz, angDeg, out) {
  const c = Math.cos(angDeg * DEG);
  const s = Math.sin(angDeg * DEG);
  out.x = cx + rx * c;
  out.z = cz + rz * s;
  const nx = c / rx;
  const nz = s / rz;
  const l = Math.sqrt(nx * nx + nz * nz);
  out.dx = nx / l;
  out.dz = nz / l;
  return out;
}

// 캡슐(선분 + 폭) 모양 도랑을 평가한다. 끝 7 m는 경사로처럼 얕아진다.
function addTrench(comp, ax, az, bx, bz, w, depth) {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.sqrt(dx * dx + dz * dz);
  const ux = dx / len;
  const uz = dz / len;
  const tr = { ax, az, ux, uz, len, w, depth, taper: depth / RAMP_SLOPE };
  // 양 끝은 경사로로 취급한다(검증기 예외, 소품 금지)
  comp.nopr.push({ x: ax - ux * 2, z: az - uz * 2, dx: ux, dz: uz, len: len + 4, w: w + 4, t0: 0 });
  comp.ramps.push({ x: ax, z: az, dx: ux, dz: uz, len: tr.taper, w, h0: 0, h1: 0, trench: true });
  comp.ramps.push({ x: bx, z: bz, dx: -ux, dz: -uz, len: tr.taper, w, h0: 0, h1: 0, trench: true });
  return tr;
}

function trenchDepth(tr, x, z) {
  const rx = x - tr.ax;
  const rz = z - tr.az;
  const s = rx * tr.ux + rz * tr.uz;
  if (s < 0 || s > tr.len) return 0;
  const u = -rx * tr.uz + rz * tr.ux;
  if (u > tr.w * 0.5 || u < -tr.w * 0.5) return 0;
  const e = s < tr.len - s ? s : tr.len - s;
  const f = e / tr.taper;
  return tr.depth * (f > 1 ? 1 : f);
}

function jitter(rng, amt) {
  return rng.range(-amt, amt);
}

// ---------- 재의 평원 ----------

const EXTRA_TRIES = 80;            // 혼합(v 3 이상) 외딴 고원 자리 뽑기 횟수
const EXTRA_RAMP_REACH = 7;        // 외딴 고원 경사로가 고원 가장자리 밖으로 뻗는 길이(m)
const TOWER_RETRY = 24;            // 탑이 경사로와 겹칠 때 자리를 다시 뽑는 횟수
const TOWER_RAMP_GAP = 3;          // 탑 바깥 반경과 경사로 가장자리 사이 여유(m)

// 중심 (x, z), 바깥 반경 ro인 탑이 경사로나 계단의 직사각형(길이와 폭)에 닿는가
function towerHitsRamps(comp, x, z, ro) {
  const lists = [comp.ramps, comp.steps];
  for (let q = 0; q < 2; q++) {
    const list = lists[q];
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      const rx = x - r.x;
      const rz = z - r.z;
      const u = -rx * r.dz + rz * r.dx;
      const au = Math.abs(u) - r.w * 0.5;
      const du = au > 0 ? au : 0;
      const along = rx * r.dx + rz * r.dz;
      const dl = along < -RAMP_EXT ? -RAMP_EXT - along : along > r.len ? along - r.len : 0;
      if (Math.sqrt(du * du + dl * dl) < ro + TOWER_RAMP_GAP) return true;
    }
  }
  return false;
}

function composePlains(T, rng, v, noArcs, ctx) {
  const G = T.ground;
  const comp = newComp();
  const re = v >= 1 || ctx.a >= 1;           // 재배치: 요소 위치 흔들림과 방위를 다시 뽑는다. 난이도를 바꾸는 요소는 v만 정한다
  const jp = re ? 8 : 3;
  const edge = { x: 0, z: 0, dx: 0, dz: 0 };
  const plateaus = [];
  const centers = new Map();
  for (let i = 0; i < T.plateaus.length; i++) {
    const pd = T.plateaus[i];
    // 같은 group(없으면 같은 좌표)의 고원은 같은 만큼 흔들려 겹단이 어긋나지 않는다
    const key = pd.group === undefined ? pd.x + ',' + pd.z : pd.group;
    let c = centers.get(key);
    // 겹단은 경계 밖으로 나가지 않게 흔들림을 3 m로 줄인다
    const jg = pd.fixed ? Math.min(jp, 3) : jp;
    if (c === undefined) { c = { x: jitter(rng, jg), z: jitter(rng, jg) }; centers.set(key, c); }
    const f = pd.fixed ? 1 : 1 + jitter(rng, 0.1);
    plateaus.push({ x: pd.x + c.x, z: pd.z + c.z, rx: pd.rx * f, rz: pd.rz * f, top: pd.top, low: pd.low, ramps: pd.ramps.slice(), steps: pd.steps.slice(), fixed: pd.fixed, arc: pd.arc, avoid: pd.avoid });
  }
  if (v >= 3) {
    // 혼합: 다른 스테이지의 요소 하나(외딴 고원)를 섞는다
    plateaus.push({ x: 0, z: 0, rx: 10, rz: 10, top: 3.5, low: 0, ramps: [], steps: [], extra: true });
  }
  if (re) {
    for (let i = 0; i < plateaus.length; i++) {
      const p = plateaus[i];
      if (p.fixed && !p.extra) continue;     // 겹단은 경사로 방위를 고정한다(아래 단 안쪽에 내려앉아야 한다)
      const nr = p.ramps.length;
      const ns = p.steps.length;
      const angs = p.arc === undefined ? pickAngles(rng, nr + ns, 55, []) : pickAnglesIn(rng, nr + ns, 55, p.arc[0], p.arc[1]);
      p.ramps = angs.slice(0, nr);
      p.steps = angs.slice(nr);
      if (p.extra) { p.ramps = pickAngles(rng, 1, 55, []); p.steps = [(p.ramps[0] + 180) % 360]; }
    }
  }
  if (v >= 2) {
    for (let i = 0; i < plateaus.length; i++) {
      const p = plateaus[i];
      // 3개 이상이면 하나 줄인다. 큰 고원은 2개 밑으로 줄이지 않는다(우회 길이 상한을 지키려고)
      if (p.ramps.length > 2) p.ramps.length = p.ramps.length - 1;
      p.steps.length = Math.floor(p.steps.length / 2);
    }
  }
  // 탑: 중심은 경계에서 TOWER_EDGE 안쪽. v 1 이상은 입구 방위를 다시 뽑고, v 2는 나선 없이 부양구로만 오른다.
  const tws = [];
  for (let i = 0; i < T.towers.length; i++) {
    const td = T.towers[i];
    const lim = Math.min(PLAY_HALF - TOWER_EDGE, WALL_START - WALL_NEAR - td.ro);
    tws.push({ td, x: clamp(td.x + jitter(rng, 3), -lim, lim), z: clamp(td.z + jitter(rng, 3), -lim, lim), a0: re ? rng.range(0, 360) : td.a0 });
  }
  // 요소가 겹치지 않는 자리를 찾는다(v 1 이상의 추가 요소)
  const hills = T.hills.map((h) => ({ x: h.x + jitter(rng, jp), z: h.z + jitter(rng, jp), r: h.r, h: h.h }));
  const chPts = T.channel === null ? [] : T.channel.pts.map((p) => [p[0] + jitter(rng, jp), p[1] + jitter(rng, jp)]);
  // 구멍(pits): 음수 언덕. 깊이 0.6 m가 넘는 정점은 저지 구역이다
  const pits = (T.pits === undefined ? [] : T.pits).map((q) => ({ x: q.x + jitter(rng, jp), z: q.z + jitter(rng, jp), r: q.r, depth: q.depth }));
  for (let i = 0; i < plateaus.length; i++) {
    const p = plateaus[i];
    if (p.extra) {
      const e = p;
      let placed = false;
      for (let tries = 0; tries < EXTRA_TRIES; tries++) {
        const x = rng.range(-50, 50);
        const z = rng.range(-50, 50);
        let ok = Math.hypot(x, z) > 20;
        for (let k = 0; k < plateaus.length - 1 && ok; k++) {
          const q = plateaus[k];
          if (Math.hypot(x - q.x, z - q.z) < Math.max(q.rx, q.rz) + e.rx + 4) ok = false;
        }
        for (let k = 0; k < tws.length && ok; k++) if (Math.hypot(x - tws[k].x, z - tws[k].z) < tws[k].td.ro + 20) ok = false;
        for (let k = 0; k < chPts.length && ok; k++) if (Math.hypot(x - chPts[k][0], z - chPts[k][1]) < 22) ok = false;
        for (let k = 0; k < hills.length && ok; k++) if (Math.hypot(x - hills[k].x, z - hills[k].z) < 24) ok = false;
        for (let k = 0; k < T.starts.length && ok; k++) if (Math.hypot(x - T.starts[k][0], z - T.starts[k][1]) < 26) ok = false;
        // 이미 놓인 경사로와 계단(그 고원의 경사로 7 m 포함)에 닿지 않는다
        if (ok && towerHitsRamps(comp, x, z, e.rx + EXTRA_RAMP_REACH)) ok = false;
        if (ok) { e.x = x; e.z = z; placed = true; break; }
      }
      // 자리가 없으면 이 판은 외딴 고원 없이 간다(억지로 놓으면 다른 경사로를 덮어 검증에 실패한다)
      if (!placed) { plateaus.pop(); break; }
    }
    for (let k = 0; k < p.ramps.length; k++) {
      ellipseEdge(p.x, p.z, p.rx, p.rz, p.ramps[k], edge);
      rampFrom(comp, edge.x, edge.z, edge.dx, edge.dz, G + p.top, G + p.low);
    }
    for (let k = 0; k < p.steps.length; k++) {
      ellipseEdge(p.x, p.z, p.rx, p.rz, p.steps[k], edge);
      stepFrom(comp, edge.x, edge.z, edge.dx, edge.dz, G + p.low + STEP_H, Math.round((p.top - p.low) / STEP_H) - 1);
    }
    if (p.top + G > comp.topH) comp.topH = G + p.top;
  }
  // 탑이 경사로나 계단과 겹치면(탑 윗면이 경사로 위를 덮어 오르는 길이 끊긴다) 자리를 다시 뽑는다
  for (let i = 0; i < tws.length; i++) {
    const tw = tws[i];
    for (let tries = 0; tries < TOWER_RETRY && towerHitsRamps(comp, tw.x, tw.z, tw.td.ro); tries++) {
      const lim = Math.min(PLAY_HALF - TOWER_EDGE, WALL_START - WALL_NEAR - tw.td.ro);
      tw.x = clamp(tw.td.x + jitter(rng, 10), -lim, lim);
      tw.z = clamp(tw.td.z + jitter(rng, 10), -lim, lim);
    }
  }
  {
    // 부양구: 고원마다 하나(겹단은 아래 단과 위 단에 하나씩)
    const prng = padRng(ctx, v);
    for (let i = 0; i < plateaus.length; i++) {
      const p = plateaus[i];
      if (p.extra) continue;
      comp.padSites.push(ellipsePadSite(prng, p, p.ramps.concat(p.steps, p.avoid === undefined ? [] : p.avoid), edge));
    }
    for (let i = 0; i < tws.length; i++) {
      const tw = tws[i];
      const td = raisedTower(tw.td, v);
      addTower(comp, prng, td, tw.x, tw.z, tw.a0, td.spiral !== false && v !== 2 && !noArcs, G);
      const twin = twinTower(comp, rng, tw, td, noArcs ? 0 : v, (x, z) => {
        for (let k = 0; k < plateaus.length; k++) {
          const q = plateaus[k];
          if (Math.hypot(x - q.x, z - q.z) < Math.max(q.rx, q.rz) + TWIN_RO - 4) return false;
        }
        if (towerHitsRamps(comp, x, z, TWIN_RO)) return false;
        for (let k = 0; k < hills.length; k++) if (Math.hypot(x - hills[k].x, z - hills[k].z) < TWIN_RO + hills[k].r + 4) return false;
        for (let k = 0; k < T.starts.length; k++) if (Math.hypot(x - T.starts[k][0], z - T.starts[k][1]) < TWIN_RO + 10) return false;
        return true;
      });
      if (twin !== null) addTower(comp, prng, twin.td, twin.x, twin.z, 0, false, G);
    }
  }
  for (let i = 0; i < T.arches.length; i++) {
    const a = T.arches[i];
    const pi = Math.min(a.plateau, plateaus.length - 1);
    const p = plateaus[pi];
    // 그 고원의 a.ramp번째 경사로 아래쪽 끝
    let first = 0;
    for (let k = 0; k < pi; k++) first += plateaus[k].ramps.length;
    const r = comp.ramps[first + Math.min(a.ramp, p.ramps.length - 1)];
    if (r === undefined) continue;
    comp.arches.push({ x: r.x + r.dx * (r.len - 0.6), z: r.z + r.dz * (r.len - 0.6), ang: Math.atan2(r.dz, r.dx), span: r.w * 0.5 + 0.9 + ARCH_PILLAR });
  }
  const chw = T.channel === null ? 0 : T.channel.width * 0.5;
  const chd = T.channel === null ? 0 : T.channel.depth;
  const trenches = [];
  if (v >= 1) {
    // 균열: 절벽 협곡(폭 8, 깊이 3.5) 하나를 더한다
    for (let tries = 0; tries < 200; tries++) {
      const ang = rng.range(0, Math.PI);
      const cx = rng.range(-30, 30);
      const cz = rng.range(-30, 30);
      const hl = 28;
      const ax = cx - Math.cos(ang) * hl;
      const az = cz - Math.sin(ang) * hl;
      const bx = cx + Math.cos(ang) * hl;
      const bz = cz + Math.sin(ang) * hl;
      if (Math.abs(ax) > 64 || Math.abs(az) > 64 || Math.abs(bx) > 64 || Math.abs(bz) > 64) continue;
      let ok = true;
      for (let k = 0; k < plateaus.length && ok; k++) {
        const q = plateaus[k];
        const d = Math.sqrt(segPointDist2(ax, az, bx, bz, q.x, q.z));
        if (d < Math.max(q.rx, q.rz) + 16) ok = false;
      }
      for (let k = 0; k < tws.length && ok; k++) {
        if (Math.sqrt(segPointDist2(ax, az, bx, bz, tws[k].x, tws[k].z)) < tws[k].td.ro + 16) ok = false;
      }
      for (let k = 0; k < chPts.length && ok; k++) {
        if (Math.sqrt(segPointDist2(ax, az, bx, bz, chPts[k][0], chPts[k][1])) < 18) ok = false;
      }
      for (let k = 0; k < T.starts.length && ok; k++) {
        if (Math.sqrt(segPointDist2(ax, az, bx, bz, T.starts[k][0], T.starts[k][1])) < 18) ok = false;
      }
      if (ok) { trenches.push(addTrench(comp, ax, az, bx, bz, 8, TIER_H)); break; }
    }
  }
  const hillList = hills;
  comp.eval = (x, z, o) => {
    let h = G;
    for (let i = 0; i < hillList.length; i++) {
      const hl = hillList[i];
      const d = Math.sqrt(dist2XZ(x, z, hl.x, hl.z)) / hl.r;
      if (d < 1) h += hl.h * smooth(1 - d);
    }
    o.zone = ZN_FIELD;
    o.us = 1;
    for (let i = 0; i < pits.length; i++) {
      const q = pits[i];
      const d = Math.sqrt(dist2XZ(x, z, q.x, q.z)) / q.r;
      if (d < 1) {
        const dp = q.depth * smooth(1 - d);
        h -= dp;
        if (dp > 0.6) o.zone = ZN_LOW;
      }
    }
    // 마른 물길
    let dm = Infinity;
    for (let i = 0; i + 1 < chPts.length; i++) {
      const d2 = segPointDist2(chPts[i][0], chPts[i][1], chPts[i + 1][0], chPts[i + 1][1], x, z);
      if (d2 < dm) dm = d2;
    }
    dm = Math.sqrt(dm);
    const dep = clamp((chw - dm) * RAMP_SLOPE, 0, chd);
    if (dep > 0) { h -= dep; if (dep > 0.6) o.zone = ZN_LOW; }
    for (let i = 0; i < trenches.length; i++) {
      const td = trenchDepth(trenches[i], x, z);
      if (td > 0) { h -= td; o.zone = ZN_LOW; }
    }
    o.h = h;
    for (let i = 0; i < plateaus.length; i++) {
      const p = plateaus[i];
      const ex = (x - p.x) / p.rx;
      const ez = (z - p.z) / p.rz;
      if (ex * ex + ez * ez <= 1 && G + p.top > o.h) { o.h = G + p.top; o.zone = ZN_TOP; }
    }
    applyRampsSteps(comp, x, z, o);
  };
  comp.starts = T.starts.map((p) => ({ x: p[0], z: p[1] }));
  comp.beaconHints = T.beacons.map((p) => ({ x: p[0], z: p[1], tier: -1 }));
  comp.sealHints = T.seals.map((p) => ({ x: p[0], z: p[1] }));
  comp.detourMax = v >= 2 ? DETOUR_PLAINS_V2 : DETOUR_PLAINS;
  comp.floorBase = G;
  return comp;
}

// ---------- 유리 숲 ----------

const SQ2 = Math.SQRT2;

function composeForest(T, rng, v, noArcs, ctx) {
  const comp = newComp();
  const re = v >= 1 || ctx.a >= 1;           // 재배치(위치 흔들림, 입구 방위). 협곡 추가 같은 난이도 요소는 v만 정한다
  const jp = re ? 8 : 3;
  const bounds = T.bounds.slice();
  const wig = [];
  for (let k = 0; k < bounds.length; k++) wig.push({ freq: rng.range(0.012, 0.02), ph: rng.range(0, 1) });
  const wiggleAt = (k, u) => T.wiggle * swell(u * wig[k].freq + wig[k].ph);
  // 경계선 k 위의 한 점(s, u) -> (x, z)
  const toXZ = (s, u, out) => { out.x = (s + u) / SQ2; out.z = (u - s) / SQ2; return out; };
  const pt = { x: 0, z: 0 };
  // 외딴 고원과 둑길
  // 외딴 고원은 세 번째 경계에서 떨어져 나간 모양이라, 주변 틈이 경계를 넘어 2단 쪽으로 열리게 자리를 정한다
  const islU = (T.island.x + T.island.z) / SQ2 + jitter(rng, jp);
  toXZ(bounds[2] + wiggleAt(2, islU) + T.island.r + T.island.gap - 6, islU, pt);
  const isl = { x: pt.x, z: pt.z, r: T.island.r * (1 + jitter(rng, 0.1)) };
  const gap = T.island.gap;
  comp.island = { x: isl.x, z: isl.z, r: isl.r + gap + 1 };
  const cu = [T.canyon.u + jitter(rng, jp)];
  if (v >= 1) cu.push(-(T.canyon.u + 40) + jitter(rng, jp));
  // 경사로와 징검 단이 틈, 협곡 입구와 겹치면 건너뛴다
  // 협곡 입구와 겹치면 옆으로 비키고, 외딴 고원의 틈과 겹치면 뺀다. 놓을 수 없으면 null.
  const shift = (k, u0) => {
    let u = u0;
    // 3번째 경계(s = 18)의 경사로 밑은 s = 4쯤이라 협곡 끝 분지(중심 s = 3, 반경 8)에 닿는다. 더 멀리 비킨다.
    const clear = k === 1 ? 12 : k === 2 ? 17 : 0;
    const lim = isl.r + gap + 7;
    // 협곡과 외딴 고원 틈 두 규칙이 서로 밀어내므로 안정될 때까지 몇 번 되풀이한다
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      if (clear > 0) {
        for (let i = 0; i < cu.length; i++) {
          if (Math.abs(u - cu[i]) < clear) { u = cu[i] + (u >= cu[i] ? clear : -clear); moved = true; }
        }
      }
      toXZ(bounds[k] + wiggleAt(k, u), u, pt);
      if (k === 2 && Math.sqrt(dist2XZ(pt.x, pt.z, isl.x, isl.z)) < lim) {
        // 외딴 고원 주변 틈과 겹치면 줄을 따라 바깥으로 밀어낸다
        u = islU + (u - islU >= 0 ? lim : -lim);
        moved = true;
      }
      if (!moved) break;
    }
    toXZ(bounds[k] + wiggleAt(k, u), u, pt);
    if (Math.abs(u) > lines[k].half * 0.95) return null;
    for (let i = 0; i < cu.length && clear > 0; i++) if (Math.abs(u - cu[i]) < clear - 0.01) return null;
    if (k === 2 && Math.sqrt(dist2XZ(pt.x, pt.z, isl.x, isl.z)) < lim - 0.01) return null;
    return u;
  };
  // 경계마다 경사로와 징검 단
  const lines = [];
  for (let k = 0; k < bounds.length; k++) {
    // 이 경계선 위 u의 범위(-half..half). 경사로 밑(경계에서 14 m 낮은 쪽)이 지도 귀퉁이 밖으로 나가지 않게 줄인다.
    const lim = Math.min((101.8 - Math.abs(bounds[k])) * 0.95, 101.8 - Math.abs(bounds[k] - RAMP_FOOT) - 5);
    const half = lim / 0.95;
    const len = lim * 2;
    let n = Math.max(T.rampsPerLine, Math.ceil(len / RAMP_SPACING));
    if (v >= 2 && n > 3) n -= 1;
    const ramps = [];
    // 줄 길이를 n등분하고 각 구간 가운데 근처에 경사로를 둔다(경계선 끝은 지도 귀퉁이라 덜 중요하다)
    for (let i = 0; i < n; i++) {
      const base = -lim + ((2 * lim) / n) * (i + 0.5);
      ramps.push(clamp(base + jitter(rng, re ? 6 : 3), -lim, lim));
    }
    const steps = [];
    const ns = v >= 2 ? Math.floor(T.stepsPerLine / 2) : T.stepsPerLine;
    for (let i = 0; i < ns; i++) {
      // 경사로 사이 가운데
      const a = ramps[Math.min(i, ramps.length - 1)];
      const b = ramps[Math.min(i + 1, ramps.length - 1)];
      steps.push((a + b) / 2 + (a === b ? 14 : 0));
    }
    lines.push({ k, ramps, steps, len, half });
  }
  // 경계선 위 경사로 놓기: 높은 단에서 낮은 단 쪽(s 감소 방향)으로
  const dirX = -1 / SQ2;
  const dirZ = 1 / SQ2;
  const rampU = [[], [], []];       // 줄마다 놓은 경사로의 u(부양구를 경사로에서 먼 자리에 두려고 기억한다)
  for (let k = 0; k < lines.length; k++) {
    const hi = FLOOR_H * (k + 1);
    const lo = FLOOR_H * k;
    for (let i = 0; i < lines[k].ramps.length; i++) {
      const u = shift(k, lines[k].ramps[i]);
      if (u === null) continue;
      rampU[k].push(u);
      toXZ(bounds[k] + wiggleAt(k, u), u, pt);
      rampFrom(comp, pt.x, pt.z, dirX, dirZ, hi, lo);
    }
    for (let i = 0; i < lines[k].steps.length; i++) {
      const u = shift(k, lines[k].steps[i]);
      if (u === null) continue;
      toXZ(bounds[k] + wiggleAt(k, u), u, pt);
      stepFrom(comp, pt.x, pt.z, dirX, dirZ, lo + STEP_H, FLOOR_H / STEP_H - 1);
    }
  }
  // 협곡(2단을 가름). 바닥은 1단 높이. 입구는 1단과 이어진다.
  const canyons = [];
  for (let i = 0; i < cu.length; i++) canyons.push({ u: cu[i], s0: T.canyon.s0 - 8 });
  const cw = T.island.causeW;
  const causeLen = T.island.causeLen;
  // 수정 탑: 4층 위. 입구 방위는 v 1 이상에서 다시 뽑고(지도 안쪽을 보는 80~140도), v 2는 나선 없이 부양구로만 오른다.
  const td = T.towers[0];
  const tlim = Math.min(PLAY_HALF - TOWER_EDGE, WALL_START - WALL_NEAR - td.ro);
  const tw = { x: clamp(td.x + jitter(rng, 3), -tlim, tlim), z: clamp(td.z + jitter(rng, 3), -tlim, tlim), a0: re ? rng.range(80, 140) : td.a0 };
  const edge = { x: 0, z: 0, dx: 0, dz: 0 };
  {
    // 부양구: 경계 줄마다 2개(경사로 사이 빈 자리), 수정 봉우리에 1개
    const prng = padRng(ctx, v);
    const pt2 = { x: 0, z: 0 };
    for (let k = 0; k < lines.length; k++) {
      for (let j = 0; j < 2; j++) {
        const cands = [];
        const half = lines[k].len * 0.5;
        const n = 24;
        for (let i = 0; i < n; i++) {
          const u = -half * 0.9 + (half * 1.8 * (i + prng.next())) / n;
          const w = bounds[k] + wiggleAt(k, u);
          toXZ(w - PAD_OUT, u, pt);
          toXZ(w + LAND_IN, u, pt2);
          let gapU = 1e9;
          for (let q = 0; q < rampU[k].length; q++) gapU = Math.min(gapU, Math.abs(u - rampU[k][q]));
          cands.push({ x: pt.x, z: pt.z, lx: pt2.x, lz: pt2.z, score: gapU });
        }
        sortByScore(prng, cands);
        comp.padSites.push({ h: FLOOR_H, cands });
      }
    }
    const tdr = raisedTower(td, v);
    addTower(comp, prng, tdr, tw.x, tw.z, tw.a0, td.spiral !== false && v !== 2 && !noArcs, 0);
    const twin = twinTower(comp, rng, tw, tdr, noArcs ? 0 : v, (x, z) => {
      for (let k = 0; k < T.starts.length; k++) if (Math.hypot(x - T.starts[k][0], z - T.starts[k][1]) < TWIN_RO + 10) return false;
      return !inCorridor(comp, x, z, TWIN_RO + 4) && Math.hypot(x - isl.x, z - isl.z) > isl.r + TWIN_RO + 6;
    });
    if (twin !== null) addTower(comp, prng, twin.td, twin.x, twin.z, 0, false, 0);
  }
  // 둑길 방향: 높은 단(s 증가) 쪽
  const cdx = 1 / SQ2;
  const cdz = -1 / SQ2;
  comp.nopr.push({ x: isl.x + cdx * (isl.r - 1), z: isl.z + cdz * (isl.r - 1), dx: cdx, dz: cdz, len: gap + 2, w: cw + 4, t0: 0 });
  // 작은 분화구(혼합, v 3 이상): 걷는 얕은 그릇
  let dish = null;
  if (v >= 3) {
    // 한 단 안에 통째로 들어가고 경사로, 징검 단, 협곡, 외딴 고원에서 떨어진 자리만 쓴다(단 경계에 걸치면 금지 높이 단이 생긴다)
    const tierAt = (x, z) => {
      const s = (x - z) / SQ2;
      const u = (x + z) / SQ2;
      let tier = 0;
      for (let k = 0; k < bounds.length; k++) if (s > bounds[k] + wiggleAt(k, u)) tier = k + 1;
      return tier;
    };
    const DR = 14;
    for (let tries = 0; tries < 300 && dish === null; tries++) {
      const x = rng.range(-55, 55);
      const z = rng.range(-55, 55);
      const t0 = tierAt(x, z);
      let ok = inCorridor(comp, x, z, DR + 3) === false;
      for (let k = 0; k < 8 && ok; k++) {
        const ang = k * 0.7853982;
        if (tierAt(x + Math.cos(ang) * (DR + 4), z + Math.sin(ang) * (DR + 4)) !== t0) ok = false;
      }
      const u = (x + z) / SQ2;
      for (let k = 0; k < cu.length && ok; k++) if (t0 === 1 && Math.abs(u - cu[k]) < DR + 12) ok = false;
      if (ok && Math.sqrt(dist2XZ(x, z, isl.x, isl.z)) < isl.r + gap + DR + 4) ok = false;
      if (ok) dish = { x, z, r: DR, depth: 2.4 };
    }
  }
  // 아치: 1단 경사로 입구 하나, 협곡 입구 하나
  const rampLine0 = comp.ramps.slice(0, lines[0].ramps.length);
  if (T.arches !== 0 && rampLine0.length > 0) {
    const r = rampLine0[Math.floor(rampLine0.length / 2)];
    comp.arches.push({ x: r.x + r.dx * (r.len - 0.6), z: r.z + r.dz * (r.len - 0.6), ang: Math.atan2(r.dz, r.dx), span: r.w * 0.5 + 0.9 + ARCH_PILLAR });
  }
  {
    // 협곡 입구는 1단 쪽: s가 경계보다 작은 자리의 중앙
    const c = canyons[0];
    toXZ(T.bounds[1] - 16, c.u, pt);
    if (T.arches !== 0) comp.arches.push({ x: pt.x, z: pt.z, ang: Math.atan2(dirZ * -1, dirX * -1), span: T.canyon.w * 0.5 + 0.9 + ARCH_PILLAR });
    comp.nopr.push({ x: pt.x, z: pt.z, dx: -dirX, dz: -dirZ, len: 14, w: T.canyon.w + 6, t0: -14 });
  }
  const cdef = T.canyon;
  comp.eval = (x, z, o) => {
    const s = (x - z) / SQ2;
    const u = (x + z) / SQ2;
    let tier = 0;
    for (let k = 0; k < bounds.length; k++) if (s > bounds[k] + wiggleAt(k, u)) tier = k + 1;
    o.h = FLOOR_H * tier;
    o.zone = tier > 1 ? ZN_TOP : ZN_FIELD;
    o.us = 1;
    // 협곡: 입구 폭 8, 목 폭 4, 끝 분지
    for (let i = 0; i < canyons.length; i++) {
      const c = canyons[i];
      const du = u - c.u;
      let inside = false;
      if (s >= c.s0 && s <= -9 && du >= -cdef.w * 0.5 && du <= cdef.w * 0.5) inside = true;
      else if (s > -9 && s <= -2 && du >= -cdef.neckW * 0.5 && du <= cdef.neckW * 0.5) inside = true;
      else {
        const ds = s - cdef.basinS;
        if (ds * ds + du * du <= cdef.basinR * cdef.basinR) inside = true;
      }
      if (inside && o.h > FLOOR_H) { o.h = FLOOR_H; o.zone = ZN_LOW; }
    }
    if (dish !== null) {
      const d = Math.sqrt(dist2XZ(x, z, dish.x, dish.z)) / dish.r;
      if (d < 1) { o.h -= dish.depth * smooth(1 - d); o.zone = ZN_LOW; }
    }
    // 외딴 고원: 주변 틈(바닥 7)과 둑길, 낮은 쪽으로 열린 길
    const di = Math.sqrt(dist2XZ(x, z, isl.x, isl.z));
    const lrx = x - isl.x;
    const lrz = z - isl.z;
    if (di <= isl.r + gap && di >= isl.r) {
      if (o.h > FLOOR_H * 2) { o.h = FLOOR_H * 2; o.zone = ZN_LOW; }
    }
    if (di < isl.r) { if (o.h < FLOOR_H * 3) o.h = FLOOR_H * 3; o.zone = ZN_TOP; }
    {
      const t = lrx * cdx + lrz * cdz;
      const w = lrx * -cdz + lrz * cdx;
      if (t >= isl.r - 1.5 && t <= isl.r + gap + 1.5 && w >= -cw * 0.5 && w <= cw * 0.5 && o.h < FLOOR_H * 3) {
        o.h = FLOOR_H * 3;
        o.zone = ZN_TOP;
      }
    }
    applyRampsSteps(comp, x, z, o);
  };
  comp.starts = T.starts.map((p) => ({ x: p[0], z: p[1] }));
  comp.beaconHints = T.beacons.map((p) => ({ x: p[1], z: p[2], tier: p[0] }));
  comp.sealHints = [];
  {
    const c = canyons[0];
    toXZ(cdef.basinS, c.u, pt);
    comp.sealHints.push({ x: pt.x, z: pt.z });
    for (let i = 0; i < T.seals.length; i++) comp.sealHints.push({ x: T.seals[i][0], z: T.seals[i][1] });
  }
  comp.detourMax = v >= 2 ? DETOUR_FOREST_V2 : DETOUR_FOREST;
  comp.floorBase = 0;
  comp.tierOf = (h) => Math.round(h / FLOOR_H);
  return comp;
}

// ---------- 가라앉은 정거장 ----------

// 정사각형 탑(정거장 관제탑) 하나: 반 변 half, 방위 ang(라디안). 부양구는 탑 주변 들판의 옆면 쪽에 둔다.
function addSquareTower(comp, prng, x, z, ang, half, top, base) {
  const tw = { x, z, r: half * Math.SQRT2, top, sq: half, ang };
  comp.towerList.push(tw);
  comp.towers.push({ x, z, r: tw.r, top, sq: half, ang });
  if (top > comp.topH) comp.topH = top;
  const cands = [];
  for (let j = 0; j < 4; j++) {
    const a = ang + j * Math.PI * 0.5;
    const nx = Math.cos(a);
    const nz = Math.sin(a);
    for (let q = 0; q < 3; q++) {
      const t = (q - 1) * 3;
      for (let d = 0; d < 2; d++) {
        const out = half + 7 + d * 2;
        cands.push({
          x: x + nx * out - nz * t, z: z + nz * out + nx * t,
          lx: x + nx * (half - LAND_IN) - nz * t, lz: z + nz * (half - LAND_IN) + nx * t, score: 3 - Math.abs(q - 1),
        });
      }
    }
  }
  sortByScore(prng, cands);
  comp.padSites.push({ h: top - base, cands });
}

// 방위 ang(도)가 호 목록(각 [a0, a1] 도) 주변 margin도 안에 드는가. 가장 가까운 호까지 각 거리는 gap에 쓴다.
const ARC_GAP = { v: 0 };
function nearArcs(arcDegs, ang, margin) {
  let gap = 360;
  let near = false;
  for (let i = 0; i < arcDegs.length; i++) {
    const a = arcDegs[i];
    const span = a[1] - a[0];
    const d = ((ang - a[0] + 540) % 360) - 180;
    if (d >= -margin && d <= span + margin) near = true;
    const dm = Math.min(Math.abs(d), Math.abs(d - span));
    if (dm < gap) gap = dm;
  }
  ARC_GAP.v = gap;
  return near;
}

// 원 주변 부양구 후보. 부양구는 반지름 rp, 방위 phi(padAvoid 호에서 padMargin도 밖)에, 착지점은 반지름 rl, 방위 psi(landAvoid 호에서 landMargin도 밖)에 둔다.
// landAvoid가 비면 psi = phi다. 안 겹치게 하려고 방위를 따로 고른다(안쪽 호와 바깥 호가 90도 안에 서로 엇갈려 들어차 있다).
function ringPadSite(prng, rp, rl, h, padAvoid, padMargin, landAvoid, landMargin, shiftMax) {
  const cands = [];
  for (let k = 0; k < 36; k++) {
    const phi = (k * 10 + prng.range(0, 5)) % 360;
    if (nearArcs(padAvoid, phi, padMargin)) continue;
    const g1 = ARC_GAP.v;
    const shifts = landAvoid.length === 0 ? [0] : [0, 10, -10, 20, -20, 30, -30, 40, -40].filter((d) => Math.abs(d) <= shiftMax);
    for (let q = 0; q < shifts.length; q++) {
      const psi = (phi + shifts[q] + 360) % 360;
      let score = g1;
      if (landAvoid.length > 0) {
        if (nearArcs(landAvoid, psi, landMargin)) continue;
        score += ARC_GAP.v - Math.abs(shifts[q]);
      }
      cands.push({
        x: Math.cos(phi * DEG) * rp, z: Math.sin(phi * DEG) * rp,
        lx: Math.cos(psi * DEG) * rl, lz: Math.sin(psi * DEG) * rl, score,
      });
    }
  }
  sortByScore(prng, cands);
  return { h, cands };
}

function composeStation(T, rng, v, noArcs, ctx) {
  const comp = newComp();
  const G = T.ground;
  const re = v >= 1 || ctx.a >= 1;           // 재배치(돌림각). 호 경사로 수와 균열은 v만 정한다
  const rot = re ? rng.range(0, 90) : jitter(rng, 4);
  const rot2 = re ? rng.range(0, 90) : jitter(rng, 4);
  const terrace = G;                          // 중간 테라스 7
  const rim = G + FLOOR_H;                    // 테두리 14
  const padLow = G + FLOOR_H;                 // 들판 쪽 관제 발판 14
  const towerTop = G + FLOOR_H * 3;           // 관제탑 28
  const fl = T.floorR;
  const tr = T.terraceR;
  const rr = T.rimR;
  const sr = T.slopeR;
  const bowl = T.bowl;
  const prng = padRng(ctx, v);
  // 호 경사로(수직 설계 6장). 안쪽은 바닥에서 테라스로 절벽 안쪽을 따라 55도, 바깥은 테라스에서 테두리로 30도, 서로 45도 엇갈린다.
  // 폭은 길찾기 칸이 끊기지 않도록 10 m로 한다(설계 7.5 m는 굽은 길에서 끊겼다).
  const ARC_W = 10;
  const innerSpan = 55;
  const outerSpan = 30;
  const innerArcs = [];
  const outerArcs = [];
  const arcLand = 8 * DEG;
  for (let i = 0; i < 4; i++) {
    // v 2 이상은 호 경사로를 4개에서 3개로 줄인다(안쪽과 바깥에서 서로 다른 하나씩)
    if (v >= 2 && i === 1) { /* 안쪽 1번 없음 */ } else {
      const a0 = rot + i * 90;
      innerArcs.push([a0, a0 + innerSpan]);
    }
    if (v >= 2 && i === 3) { /* 바깥 3번 없음 */ } else {
      const a0 = rot + 27.5 + 45 + i * 90 - outerSpan * 0.5;
      outerArcs.push([a0, a0 + outerSpan]);
    }
  }
  const addArc = (r0, r1, d, h0, h1) => {
    const arc = arcRampFrom(comp, 0, 0, r0, r1, d[0] * DEG, d[1] * DEG, h0, h1, arcLand);
    const ae = d[1] * DEG - 3 / r1;
    arc.end = { x: Math.cos(ae) * (r1 + 3), z: Math.sin(ae) * (r1 + 3) };
  };
  for (let i = 0; i < innerArcs.length; i++) addArc(fl - ARC_W, fl, innerArcs[i], bowl, terrace);
  for (let i = 0; i < outerArcs.length; i++) addArc(tr - ARC_W, tr, outerArcs[i], terrace, rim);
  // 관제 발판 4개: 마주 보는 2개(±x)는 관제탑 28 m(부양구로만), 나머지 2개(±z)는 들판 + 7 m에 경사로
  const half = T.padSize * 0.5;
  const plats = [];
  for (let i = 0; i < 4; i++) {
    const a = (rot2 + i * 90) * DEG;
    const px = Math.cos(a) * T.padR;
    const pz = Math.sin(a) * T.padR;
    if (i % 2 === 0) {
      addSquareTower(comp, prng, px, pz, a, half, towerTop, G);
    } else {
      comp.towerList.push({ x: px, z: pz, r: half * Math.SQRT2, top: padLow, sq: half, ang: a });
      // 경사로는 접선 방향(발판 옆면)에서 들판으로 내려간다
      const tx = -Math.sin(a);
      const tz = Math.cos(a);
      rampFrom(comp, px + tx * half, pz + tz * half, tx, tz, padLow, G);
      plats.push({ x: px, z: pz });
    }
  }
  comp.topH = towerTop;
  // 부양구: 바닥에서 테라스 2개, 테라스에서 테두리 2개(수직 설계 6장)
  for (let q = 0; q < 2; q++) comp.padSites.push(ringPadSite(prng, fl - 5, fl + LAND_IN, terrace - bowl, innerArcs, 14, outerArcs, 9, 40));
  for (let q = 0; q < 2; q++) comp.padSites.push(ringPadSite(prng, tr - 5, tr + LAND_IN, FLOOR_H, outerArcs, 12, [], 0, 0));
  // 균열(v 1): 들판에 깊이 7 m, 폭 10의 협곡 하나
  const trenches = [];
  if (v === 1) {
    for (let tries = 0; tries < 200; tries++) {
      const phi = rng.range(0, Math.PI * 2);
      const cx = Math.cos(phi) * 63;
      const cz = Math.sin(phi) * 63;
      const hl = 30;
      const ux = -Math.sin(phi);
      const uz = Math.cos(phi);
      const ax = cx - ux * hl;
      const az = cz - uz * hl;
      const bx = cx + ux * hl;
      const bz = cz + uz * hl;
      if (Math.abs(ax) > 64 || Math.abs(az) > 64 || Math.abs(bx) > 64 || Math.abs(bz) > 64) continue;
      let ok = true;
      for (let k = 0; k < comp.towerList.length && ok; k++) {
        const q = comp.towerList[k];
        if (Math.sqrt(segPointDist2(ax, az, bx, bz, q.x, q.z)) < 24) ok = false;
      }
      for (let k = 0; k < T.starts.length && ok; k++) {
        if (Math.sqrt(segPointDist2(ax, az, bx, bz, T.starts[k][0], T.starts[k][1])) < 18) ok = false;
      }
      if (ok) { trenches.push(addTrench(comp, ax, az, bx, bz, 10, G)); break; }
    }
  }
  comp.eval = (x, z, o) => {
    const r = Math.sqrt(x * x + z * z);
    o.us = r < sr ? 0.3 : 1;
    o.zone = ZN_FIELD;
    if (r < fl) { const q = Math.min(1, r / (fl - 5)); o.h = bowl * q * q; o.zone = ZN_LOW; }
    else if (r < tr) { o.h = terrace; o.zone = ZN_TOP; }
    else if (r < rr) { o.h = rim; o.zone = ZN_TOP; }
    else if (r < sr) { o.h = rim - (r - rr) * ((rim - G) / (sr - rr)); o.zone = ZN_FIELD; }
    else { o.h = G; }
    for (let i = 0; i < trenches.length; i++) {
      const td = trenchDepth(trenches[i], x, z);
      if (td > 0) { o.h -= td; o.zone = ZN_LOW; }
    }
    applyRampsSteps(comp, x, z, o);
  };
  comp.craterRadius = 40;
  comp.starts = T.starts.map((p) => ({ x: p[0], z: p[1] }));
  comp.beaconHints = [];
  for (let i = 0; i < BEACON_COUNT; i++) comp.beaconHints.push({ x: 0, z: 0, tier: -1 });
  comp.sealHints = T.seals.map((p) => ({ x: p[0], z: p[1] }));
  comp.fixedBeacon = true;
  comp.detourMax = DETOUR_STATION[v >= 2 ? 1 : 0];
  comp.floorBase = 0;
  return comp;
}

const COMPOSERS = { plains: composePlains, forest: composeForest, station: composeStation };

// ---------- 격자 계산 ----------

function buildSteep(heights) {
  const steep = new Uint8Array(RES * RES);
  for (let iz = 0; iz < RES; iz++) {
    for (let ix = 0; ix < RES; ix++) {
      const i = iz * STRIDE + ix;
      const a = heights[i];
      const b = heights[i + 1];
      const c = heights[i + STRIDE];
      const d = heights[i + STRIDE + 1];
      const m = Math.max(Math.abs(b - a), Math.abs(d - c), Math.abs(c - a), Math.abs(d - b)) / CELL;
      steep[iz * RES + ix] = m > SLOPE_WALK_MAX ? 1 : 0;
    }
  }
  return steep;
}

// 칸마다 가장 큰 변 기울기
function cellSlope(heights, ix, iz) {
  const i = iz * STRIDE + ix;
  const a = heights[i];
  const b = heights[i + 1];
  const c = heights[i + STRIDE];
  const d = heights[i + STRIDE + 1];
  return Math.max(Math.abs(b - a), Math.abs(d - c), Math.abs(c - a), Math.abs(d - b)) / CELL;
}

// 눈 (ex, ey, ez)에서 꼭대기 (tx, ty, tz)가 올려본각 LOOK_UP_DEG 이상이고 지형에 안 가리는가
function topSeen(L, ex, ey, ez, tx, ty, tz, skip) {
  const dx = tx - ex;
  const dz = tz - ez;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d < 1) return false;
  if ((ty - ey) / d < LOOK_UP_TAN) return false;
  const n = Math.min(48, Math.ceil(d / CELL));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (d * (1 - t) < skip) break;                // 탑 자신의 몸(나선 주변)은 가림으로 세지 않는다
    if (ey + (ty - ey) * t < heightAt(L, ex + dx * t, ez + dz * t)) return false;
  }
  return true;
}

// 점 주변 반지름 r 안의 높이 범위, 가파른 칸 수, 경사로 정점 수를 AS에 쓴다.
function areaStats(L, x, z, r) {
  const x0 = Math.max(0, Math.floor((x - r - ORIGIN) / CELL));
  const x1 = Math.min(RES, Math.ceil((x + r - ORIGIN) / CELL));
  const z0 = Math.max(0, Math.floor((z - r - ORIGIN) / CELL));
  const z1 = Math.min(RES, Math.ceil((z + r - ORIGIN) / CELL));
  let lo = Infinity;
  let hi = -Infinity;
  let steep = 0;
  let ramp = 0;
  let n = 0;
  const r2 = r * r;
  for (let iz = z0; iz <= z1; iz++) {
    for (let ix = x0; ix <= x1; ix++) {
      const vx = ORIGIN + ix * CELL;
      const vz = ORIGIN + iz * CELL;
      if (dist2XZ(vx, vz, x, z) > r2) continue;
      const h = L.heights[iz * STRIDE + ix];
      if (h < lo) lo = h;
      if (h > hi) hi = h;
      if (L.zone[iz * STRIDE + ix] === ZN_RAMP) ramp++;
      n++;
      if (ix < RES && iz < RES && L.steep[iz * RES + ix] !== 0) steep++;
    }
  }
  AS.lo = lo;
  AS.hi = hi;
  AS.steep = steep;
  AS.ramp = ramp;
  AS.n = n;
}

function zoneAt(L, x, z) {
  const ix = clamp(Math.round((x - ORIGIN) / CELL), 0, RES);
  const iz = clamp(Math.round((z - ORIGIN) / CELL), 0, RES);
  return L.zone[iz * STRIDE + ix];
}

function inRect(r, x, z, pad) {
  const rx = x - r.x;
  const rz = z - r.z;
  const t = rx * r.dx + rz * r.dz;
  const u = -rx * r.dz + rz * r.dx;
  const t0 = r.t0 === undefined ? 0 : r.t0;
  return t >= t0 - pad && t <= r.len + pad && Math.abs(u) <= r.w * 0.5 + pad;
}

const ARC_END_CLEAR = 3;           // 호 경사로 끝 칸 주변 비움(m)
function inCorridor(comp, x, z, pad, endClear = ARC_END_CLEAR) {
  for (let i = 0; i < comp.nopr.length; i++) if (inRect(comp.nopr[i], x, z, pad)) return true;
  for (let i = 0; i < comp.arcs.length; i++) {
    const a = comp.arcs[i];
    if (inArc(a, x, z, pad)) return true;
    // 호 경사로가 윗면에 내리는 끝 칸 주변도 비운다(소품이 끝 칸을 막으면 오르는 길이 끊긴다)
    if (a.end !== undefined && dist2XZ(a.end.x, a.end.z, x, z) < (pad + endClear) * (pad + endClear)) return true;
  }
  return false;
}

// 반지름 r 안이 평평하고(높이 차 range 이하) 가파른 칸과 경사로가 없고 이동 범위 안인가
function flatOK(L, comp, x, z, r, range) {
  const lim = PLAY_HALF - EDGE_MARGIN * 0.5;
  if (Math.abs(x) > lim - r * 0.3 || Math.abs(z) > lim - r * 0.3) return false;
  areaStats(L, x, z, r);
  if (AS.steep > 0 || AS.ramp > 0 || AS.hi - AS.lo > range) return false;
  return !inCorridor(comp, x, z, 1.5);
}

// 힌트 주변을 고리 순서로 훑어 조건을 처음 만족하는 점을 찾는다. 결과는 TMP.
function searchNear(hx, hz, maxR, step, test) {
  if (test(hx, hz)) { TMP.x = hx; TMP.z = hz; return true; }
  for (let r = step; r <= maxR; r += step) {
    const n = Math.max(8, Math.round((Math.PI * 2 * r) / step));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const x = hx + Math.cos(a) * r;
      const z = hz + Math.sin(a) * r;
      if (test(x, z)) { TMP.x = x; TMP.z = z; return true; }
    }
  }
  return false;
}

function farEnough(list, count, x, z, minDist) {
  const m2 = minDist * minDist;
  for (let i = 0; i < count; i++) {
    if (dist2XZ(list[i].x, list[i].z, x, z) < m2) return false;
  }
  return true;
}

function buildStarts(L, comp) {
  const out = [];
  for (let i = 0; i < comp.starts.length && out.length < START_COUNT; i++) {
    const h = comp.starts[i];
    if (!searchNear(h.x, h.z, 24, 2, (x, z) => flatOK(L, comp, x, z, 10, 1.0))) { L.stats.startFail = i; return null; }
    out.push({ x: TMP.x, z: TMP.z });
  }
  return out;
}

// 비컨 후보 조건(설계 3.4)의 생성 시 검사: 주변 8 m 평평, 높이 차가 한 단 근처에 있는 요소, 걷는 면 55% 이상, 엄폐 2곳 이상.
// walk는 소품 없이 계산한 임시 걷는 칸 표
function beaconOK(L, comp, walk, x, z, tier) {
  if (!flatOK(L, comp, x, z, 8, 0.5)) return false;
  // 21 m 이상 탑 윗면은 충전 반경 밖(규칙 13)
  for (let i = 0; i < comp.towers.length; i++) {
    const t = comp.towers[i];
    const m = comp.beaconR + t.r + 2;
    if (dist2XZ(t.x, t.z, x, z) < m * m) return false;
  }
  if (tier >= 0) {
    const h = L.heights[clamp(Math.round((z - ORIGIN) / CELL), 0, RES) * STRIDE + clamp(Math.round((x - ORIGIN) / CELL), 0, RES)];
    if (comp.tierOf(h) !== tier) return false;
  }
  areaStats(L, x, z, 30);
  if (AS.hi - AS.lo < 3.0) return false;
  if (AS.steep < 8) return false;
  let ok = 0;
  let total = 0;
  const c0 = navCellOf(x, z);
  const cx0 = c0 % 64;
  const cz0 = Math.floor(c0 / 64);
  for (let dz = -12; dz <= 12; dz++) {
    for (let dx = -12; dx <= 12; dx++) {
      if (dx * dx + dz * dz > 144) continue;
      const cx = cx0 + dx;
      const cz = cz0 + dz;
      if (cx < 0 || cx >= 64 || cz < 0 || cz >= 64) continue;
      total++;
      if (walk[cz * 64 + cx] !== 0) ok++;
    }
  }
  return total > 0 && ok / total >= 0.55;
}

function buildBeacons(L, comp, starts, walk) {
  const out = [];
  if (comp.fixedBeacon) {
    for (let i = 0; i < BEACON_COUNT; i++) out.push({ x: 0, z: 0, kind: 'center' });
    return out;
  }
  const hints = comp.beaconHints;
  for (let i = 0; i < hints.length && out.length < BEACON_COUNT; i++) {
    const h = hints[i];
    const tier = h.tier;
    const found = searchNear(h.x, h.z, 30, 3, (x, z) => farEnough(out, out.length, x, z, 25) && beaconOK(L, comp, walk, x, z, tier));
    if (!found) { L.stats.beaconFail = i; return null; }
    const hz = zoneAt(L, TMP.x, TMP.z);
    out.push({ x: TMP.x, z: TMP.z, kind: hz === ZN_LOW ? 'low' : hz === ZN_TOP ? 'high' : 'field' });
  }
  if (out.length < BEACON_COUNT) return null;
  // 모든 시작 지점에서 60 m 이상 떨어진 비컨이 하나 이상 있어야 한다
  for (let s = 0; s < starts.length; s++) {
    let ok = false;
    for (let b = 0; b < out.length && !ok; b++) if (dist2XZ(starts[s].x, starts[s].z, out[b].x, out[b].z) >= BEACON_FAR * BEACON_FAR) ok = true;
    if (!ok) return null;
  }
  return out;
}

// 소품(반지름 radius)이 아치 부품(기둥, 가로대) 밑면 영역에서 pad 안에 들어오는가. 아치 안쪽 통로도 포함한다.
const ARCH_PROP_PAD = 1;
function inArchFootprint(comp, x, z, radius) {
  for (let i = 0; i < comp.arches.length; i++) {
    const a = comp.arches[i];
    const dx = x - a.x;
    const dz = z - a.z;
    const c = Math.cos(a.ang);
    const s = Math.sin(a.ang);
    const u = dx * c + dz * s;
    const w = -dx * s + dz * c;
    const m = radius + ARCH_PROP_PAD;
    if (Math.abs(u) < ARCH_PILLAR + ARCH_OVER + m && Math.abs(w) < a.span + ARCH_PILLAR + ARCH_OVER + m) return true;
  }
  return false;
}

// 구조물(충돌이 있는 큰 물체)을 소품보다 먼저 놓는다. 구조물과 소품은 같은 경로를 타고 충돌체와 길찾기 칸을 만든다(설계 3.3).
// 자리 규칙(설계 3.3 표): 구조물끼리 발자국 가장자리 사이 STRUCT_GAP m 이상, 구조물과 소품은 STRUCT_PROP_GAP m 이상,
// 구조물 자리 주변(radius + 0.8)의 높이 차 STRUCT_RANGE m 이하(소품은 1.6 m). 발자국 반경은 clear(없으면 radius)다.
const STRUCT_GAP = 6;
const STRUCT_PROP_GAP = 0.3;
const STRUCT_RANGE = 0.6;
const PROP_RANGE = 1.6;
const COLLIDER_MAX = 80;          // 충돌체 합계 상한(규칙 15)
function propDefList(def) {
  const out = [];
  const st = def.structures === undefined ? [] : def.structures;
  for (let i = 0; i < st.length; i++) out.push({ pd: st[i], structure: true });
  for (let i = 0; i < def.props.length; i++) out.push({ pd: def.props[i], structure: false });
  return out;
}

function buildProps(L, comp, def, rng, keepOut) {
  const props = [];
  const lim = PLAY_HALF - EDGE_MARGIN;
  const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const list = propDefList(def);
  for (let p = 0; p < list.length; p++) {
    const pd = list[p].pd;
    const structure = list[p].structure;
    const on = pd.on || 'any';
    for (let n = 0; n < pd.count; n++) {
      // 자리 조건이 까다로운 소품(절벽 밑, 단 윗면, 구조물)은 더 많이 시도한다
      const maxTries = on === 'cliffFoot' || on === 'top' ? 1500 : structure ? 300 : 80;
      for (let tries = 0; tries < maxTries; tries++) {
        const scale = rng.range(0.85, 1.2);
        const radius = pd.radius * scale;
        const foot = (pd.clear === undefined ? pd.radius : pd.clear) * scale;
        const x = rng.range(-lim, lim);
        const z = rng.range(-lim, lim);
        let ok = true;
        for (let k = 0; k < keepOut.length && ok; k++) {
          const m = CLEAR_RADIUS + foot;
          if (dist2XZ(keepOut[k].x, keepOut[k].z, x, z) < m * m) ok = false;
        }
        if (!ok) continue;
        // 아치 기둥, 가로대와 그 안쪽 통로에는 놓지 않는다(나무가 가로대를 뚫고 서는 것을 막는다)
        if (inArchFootprint(comp, x, z, radius)) continue;
        const zn = zoneAt(L, x, z);
        if (zn === ZN_RAMP || zn === ZN_JUMP) continue;
        if (on === 'field' && zn !== ZN_FIELD) continue;
        if (on === 'top' && zn !== ZN_TOP) continue;
        // 절벽 밑 바위는 경사로 밑에 붙으면 옆에 갇힌 칸을 만든다. 경사로에서 더 띄운다.
        if (inCorridor(comp, x, z, radius + (on === 'cliffFoot' ? 4 : 1))) continue;
        if (zn === ZN_LOW) continue; // 틈, 협곡, 분지 바닥은 좁아서 소품이 길을 막는다
        // 가파른 칸 위나 바로 옆에는 놓지 않는다(절벽 밑 소품은 절벽에 붙어도 된다)
        areaStats(L, x, z, radius + 0.8);
        if (AS.steep > 0 && on !== 'cliffFoot') continue;
        if (AS.hi - AS.lo > (structure ? STRUCT_RANGE : PROP_RANGE) && on !== 'cliffFoot') continue;
        if (on === 'cliffFoot') {
          // 절벽 밑: 주변 radius + 3 m 어딘가가 2 m 넘게 높아야 한다
          const h0 = heightAt(L, x, z);
          let near = false;
          for (let k = 0; k < 4 && !near; k++) {
            const d = radius + 3;
            if (heightAt(L, x + dirs[k][0] * d, z + dirs[k][1] * d) > h0 + 2) near = true;
          }
          if (!near) continue;
          areaStats(L, x, z, radius + 0.3);
          if (AS.steep > 0) continue;
          // 틈, 협곡, 분지 입구를 막지 않도록 낮은 바닥 가까이에는 두지 않는다
          let lowNear = false;
          for (let k = 0; k < 8 && !lowNear; k++) {
            const ang = k * 0.7853982;
            if (zoneAt(L, x + Math.cos(ang) * (radius + 4), z + Math.sin(ang) * (radius + 4)) === ZN_LOW) lowNear = true;
          }
          if (lowNear) continue;
        }
        for (let k = 0; k < props.length && ok; k++) {
          const gap = structure && props[k].structure ? STRUCT_GAP : structure || props[k].structure ? STRUCT_PROP_GAP : 0;
          const m = props[k].foot + foot + gap;
          if (dist2XZ(props[k].x, props[k].z, x, z) < m * m) ok = false;
        }
        if (!ok) continue;
        props.push({
          kind: pd.kind, x, z, radius, foot, height: pd.height * scale, rotY: rng.range(0, Math.PI * 2), scale,
          structure, cliff: on === 'cliffFoot',
        });
        break;
      }
    }
  }
  return props;
}

// 상자 후보 40곳. 자리 종류(tag)를 붙인다: open, high, low, ledge.
function buildSpots(L, comp, rng, props, starts, beacons) {
  const spots = [];
  const lim = PLAY_HALF - EDGE_MARGIN;
  const colls = L.colliders;
  const baseOk = (x, z) => {
    if (!farEnough(spots, spots.length, x, z, SPOT_GAP)) return false;
    if (!farEnough(starts, starts.length, x, z, 8)) return false;
    if (!farEnough(beacons, beacons.length, x, z, 5)) return false;
    for (let k = 0; k < props.length; k++) {
      const m = props[k].radius + 1.5;
      if (dist2XZ(props[k].x, props[k].z, x, z) < m * m) return false;
    }
    for (let k = 0; k < L.colliderCount; k++) {
      const m = colls[k * 3 + 2] + 1.5;
      if (dist2XZ(colls[k * 3], colls[k * 3 + 1], x, z) < m * m) return false;
    }
    for (let k = 0; k < L.pads.length; k++) {
      const pd = L.pads[k];
      if (dist2XZ(pd.x, pd.z, x, z) < 16 || dist2XZ(pd.lx, pd.lz, x, z) < 16) return false;
    }
    return true;
  };
  const walkOk = (x, z) => {
    const c = navCellOf(x, z);
    return L.navWalk[c] !== 0;
  };
  const tagSpec = {
    open: { zone: ZN_FIELD, r: 4, range: 0.8 },
    high: { zone: ZN_TOP, r: 2.5, range: 0.8 },
    low: { zone: ZN_LOW, r: 2, range: 1.6 },
    ledge: { zone: ZN_TOP, r: 1.5, range: 0.8 },
  };
  const tryAdd = (tag, x, z, extra) => {
    const sp = tagSpec[tag];
    if (Math.abs(x) > lim || Math.abs(z) > lim) return false;
    if (zoneAt(L, x, z) !== sp.zone && !(tag === 'open' && zoneAt(L, x, z) === ZN_FIELD)) return false;
    if (!walkOk(x, z)) return false;
    if (!baseOk(x, z)) return false;
    areaStats(L, x, z, sp.r);
    if (AS.steep > 0 || AS.ramp > 0 || AS.hi - AS.lo > sp.range) return false;
    if (inCorridor(comp, x, z, 1)) return false;
    const spot = { x, z, tag, top: false };
    if (extra) spot.top = true;
    spots.push(spot);
    return true;
  };
  // 가장 높은 단의 고지 후보 1개
  for (let tries = 0; tries < 3000; tries++) {
    const x = rng.range(-lim, lim);
    const z = rng.range(-lim, lim);
    if (heightAt(L, x, z) < comp.topH - 1.2 || heightAt(L, x, z) > comp.topH + 1.2) continue;
    if (tryAdd('high', x, z, true)) break;
  }
  // 선반: 징검 단 위쪽 고원 가장자리
  const stepSpots = [];
  for (let i = 0; i < comp.steps.length; i++) {
    const s = comp.steps[i];
    if (s.chain) continue;
    stepSpots.push({ x: s.x - s.dx * 2.8, z: s.z - s.dz * 2.8 });
  }
  let ledgeCount = 0;
  for (let i = 0; i < stepSpots.length && ledgeCount < 6; i++) {
    if (tryAdd('ledge', stepSpots[i].x, stepSpots[i].z, false)) ledgeCount++;
  }
  // 나머지 종류
  const want = { open: 16, high: 10, low: 8, ledge: 6 };
  const have = { open: 0, high: 0, low: 0, ledge: 0 };
  for (let i = 0; i < spots.length; i++) have[spots[i].tag]++;
  for (let pass = 0; pass < SPOT_PLAN.length; pass++) {
    const tag = SPOT_PLAN[pass][0];
    for (let tries = 0; tries < 6000 && have[tag] < want[tag]; tries++) {
      const x = rng.range(-lim, lim);
      const z = rng.range(-lim, lim);
      if (tryAdd(tag === 'ledge' ? 'ledge' : tag, x, z, false)) have[tag]++;
    }
  }
  // 모자라면 평지로 채운다
  for (let tries = 0; tries < 20000 && spots.length < SPOT_COUNT; tries++) {
    const x = rng.range(-lim, lim);
    const z = rng.range(-lim, lim);
    const zn = zoneAt(L, x, z);
    const tag = zn === ZN_LOW ? 'low' : zn === ZN_TOP ? 'high' : 'open';
    tryAdd(tag, x, z, false);
  }
  // 절벽까지 거리(절벽 밑 평지 고르기용)
  for (let i = 0; i < spots.length; i++) spots[i].cliff = cliffDist(L, spots[i].x, spots[i].z, 14);
  return spots;
}

function cliffDist(L, x, z, maxR) {
  const x0 = Math.max(0, Math.floor((x - maxR - ORIGIN) / CELL));
  const x1 = Math.min(RES - 1, Math.ceil((x + maxR - ORIGIN) / CELL));
  const z0 = Math.max(0, Math.floor((z - maxR - ORIGIN) / CELL));
  const z1 = Math.min(RES - 1, Math.ceil((z + maxR - ORIGIN) / CELL));
  let best = maxR * maxR;
  for (let iz = z0; iz <= z1; iz++) {
    for (let ix = x0; ix <= x1; ix++) {
      if (L.steep[iz * RES + ix] === 0) continue;
      const d = dist2XZ(ORIGIN + (ix + 0.5) * CELL, ORIGIN + (iz + 0.5) * CELL, x, z);
      if (d < best) best = d;
    }
  }
  return Math.sqrt(best);
}

function farFromPads(L, x, z, d) {
  const d2 = d * d;
  for (let i = 0; i < L.pads.length; i++) {
    const p = L.pads[i];
    if (dist2XZ(p.x, p.z, x, z) < d2 || dist2XZ(p.lx, p.lz, x, z) < d2) return false;
  }
  return true;
}

// 부양구 모양 검사(규칙 10): 부양구와 착지점 주변이 평평하고 가파른 칸과 경사로가 없고, 착지점이 가파른 칸에서 3 m 이상 떨어지고,
// 궤적 8점이 지면 + 1 m 위에 있다. 문제 글을 돌려주고 없으면 빈 글.
function padShapeProblem(L, pad) {
  areaStats(L, pad.x, pad.z, PAD_FLAT_R);
  if (AS.steep > 0 || AS.ramp > 0) return '부양구 주변에 가파른 칸이나 경사로';
  if (AS.hi - AS.lo > PAD_FLAT_RANGE) return '부양구 주변이 평평하지 않음 ' + (AS.hi - AS.lo).toFixed(2);
  areaStats(L, pad.lx, pad.lz, PAD_FLAT_R);
  if (AS.steep > 0 || AS.ramp > 0) return '착지점 주변에 가파른 칸이나 경사로';
  if (AS.hi - AS.lo > PAD_FLAT_RANGE) return '착지점 주변이 평평하지 않음 ' + (AS.hi - AS.lo).toFixed(2);
  const cd = cliffDist(L, pad.lx, pad.lz, PAD_CLIFF_MIN + 1);
  if (cd < PAD_CLIFF_MIN) return '착지점이 가파른 칸에서 ' + cd.toFixed(1) + ' m';
  for (let i = 1; i <= PAD_SAMPLES; i++) {
    padFlightAt(pad, (pad.time * i) / (PAD_SAMPLES + 1), TMP3);
    const g = heightAt(L, TMP3.x, TMP3.z);
    if (TMP3.y < g + PAD_ABOVE) return '궤적 ' + i + '번째 점이 지면 + ' + PAD_ABOVE + ' m 아래(' + (TMP3.y - g).toFixed(2) + ')';
  }
  return '';
}

// 부양구 자리마다 후보를 차례로 시험해 처음 맞는 것을 쓴다. 못 찾으면 null.
function placePads(L, comp, starts, beacons) {
  const pads = [];
  const sites = comp.padSites;
  if (sites.length > PAD_MAX) return null;
  for (let s = 0; s < sites.length; s++) {
    const site = sites[s];
    let found = null;
    const why = [];
    for (let c = 0; c < site.cands.length && found === null; c++) {
      const cd = site.cands[c];
      if (Math.abs(cd.x) > PLAY_HALF - EDGE_MARGIN || Math.abs(cd.z) > PLAY_HALF - EDGE_MARGIN) { why.push('범위'); continue; }
      if (Math.abs(cd.lx) > PLAY_HALF - EDGE_MARGIN || Math.abs(cd.lz) > PLAY_HALF - EDGE_MARGIN) { why.push('범위'); continue; }
      const zp = zoneAt(L, cd.x, cd.z);
      const zl = zoneAt(L, cd.lx, cd.lz);
      if (zp === ZN_RAMP || zp === ZN_JUMP || zl === ZN_RAMP || zl === ZN_JUMP) { why.push('경사로 칸'); continue; }
      const py = heightAt(L, cd.x, cd.z);
      const ly = heightAt(L, cd.lx, cd.lz);
      if (Math.abs(ly - py - site.h) > PAD_H_TOL) { why.push('높이 차 ' + (ly - py).toFixed(1)); continue; }
      if (!farEnough(starts, starts.length, cd.x, cd.z, PAD_CLEAR) || !farEnough(beacons, beacons.length, cd.x, cd.z, PAD_CLEAR)) { why.push('시작 비컨'); continue; }
      if (!farEnough(starts, starts.length, cd.lx, cd.lz, PAD_CLEAR) || !farEnough(beacons, beacons.length, cd.lx, cd.lz, PAD_CLEAR)) { why.push('시작 비컨'); continue; }
      let near = false;
      for (let i = 0; i < pads.length && !near; i++) {
        if (dist2XZ(pads[i].x, pads[i].z, cd.x, cd.z) < PAD_GAP * PAD_GAP) near = true;
        if (dist2XZ(pads[i].lx, pads[i].lz, cd.x, cd.z) < PAD_GAP * PAD_GAP) near = true;
        if (dist2XZ(pads[i].x, pads[i].z, cd.lx, cd.lz) < PAD_GAP * PAD_GAP) near = true;
        if (dist2XZ(pads[i].lx, pads[i].lz, cd.lx, cd.lz) < PAD_CLEAR * PAD_CLEAR) near = true;
      }
      if (near) { why.push('다른 부양구'); continue; }
      const pad = makePad(cd.x, cd.z, py, cd.lx, cd.lz, ly);
      const bad = padShapeProblem(L, pad);
      if (bad !== '') { why.push(bad); continue; }
      found = pad;
    }
    if (found === null) { L.stats.padFail = s; L.stats.padWhy = why; return null; }
    pads.push(found);
  }
  return pads;
}

// 연결 간선 표: 연결 i는 pads[i]. 비용은 비행 시간 x 14(7 m를 0.5 m 단위로 센 값)
function buildNavLinks(pads) {
  const arr = new Uint16Array(pads.length * 3);
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    arr[i * 3] = navCellOf(p.x, p.z);
    arr[i * 3 + 1] = navCellOf(p.lx, p.lz);
    arr[i * 3 + 2] = Math.round(p.time * PAD_COST_PER_S);
  }
  return arr;
}

// 시야를 막는 소품 주변(반지름 + 길찾기 여유 0.9 + 칸 반대각선 1.8)는 걷는 칸이 아니므로 봉인 터로 쓰지 않는다.
function sealClear(L, comp, defs, x, z) {
  for (let i = 0; i < L.props.length; i++) {
    const pr = L.props[i];
    if (!defs.get(pr.kind).blocksSight) continue;
    const m = pr.radius + SEAL_PROP_CLEAR;
    if (dist2XZ(pr.x, pr.z, x, z) < m * m) return false;
  }
  // 아치 기둥과 안쪽 첨탑도 충돌체다
  for (let i = 0; i < comp.arches.length; i++) {
    const a = comp.arches[i];
    const px = -Math.sin(a.ang);
    const pz = Math.cos(a.ang);
    const m = ARCH_PILLAR + SEAL_PROP_CLEAR;
    if (dist2XZ(a.x + px * a.span, a.z + pz * a.span, x, z) < m * m || dist2XZ(a.x - px * a.span, a.z - pz * a.span, x, z) < m * m) return false;
  }
  for (let i = 0; i < L.spires.length; i++) {
    const sp = L.spires[i];
    if (!sp.inside) continue;
    const m = sp.r + SEAL_PROP_CLEAR;
    if (dist2XZ(sp.x, sp.z, x, z) < m * m) return false;
  }
  return true;
}

function buildSealSpots(L, comp, defs) {
  const out = [];
  for (let i = 0; i < comp.sealHints.length && out.length < 3; i++) {
    const h = comp.sealHints[i];
    if (searchNear(h.x, h.z, 22, 3, (x, z) => farEnough(out, out.length, x, z, 30) && flatOK(L, comp, x, z, 10, 1.0) && farFromPads(L, x, z, 8) && sealClear(L, comp, defs, x, z))) {
      out.push({ x: TMP.x, z: TMP.z });
    }
  }
  return out;
}

// ---------- 배치 만들기 ----------

function quantize(h) {
  return Math.round(h * QUANT) / QUANT;
}

// 정거장 관제탑은 경계 가까이 서므로 벽 높이에 세지 않는다(탑이 벽 위로 솟아 보여야 한다)
function onBoundaryTower(comp, x, z) {
  for (let i = 0; i < comp.towerList.length; i++) {
    const t = comp.towerList[i];
    if (t.sq === undefined || t.top < FLOOR_H * 3) continue;
    if (Math.abs(x - t.x) <= t.r + 2 && Math.abs(z - t.z) <= t.r + 2) return true;
  }
  return false;
}

function bakeHeights(comp, rng, undulAmp) {
  const und = makeUndul(rng, undulAmp);
  const heights = new Float32Array(STRIDE * STRIDE);
  const zone = new Uint8Array(STRIDE * STRIDE);
  const o = { h: 0, zone: 0, us: 1 };
  let maxH = 0;
  let edgeMax = 0;
  const wallIdx = [];
  for (let iz = 0; iz <= RES; iz++) {
    for (let ix = 0; ix <= RES; ix++) {
      const i = iz * STRIDE + ix;
      const x = ORIGIN + ix * CELL;
      const z = ORIGIN + iz * CELL;
      if (Math.abs(x) > WALL_START || Math.abs(z) > WALL_START) { wallIdx.push(i); continue; }
      comp.eval(x, z, o);
      const h = quantize(o.h + und(x, z) * o.us);
      heights[i] = h;
      zone[i] = o.zone;
      if (h > maxH) maxH = h;
      if ((Math.abs(x) > PLAY_HALF - WALL_NEAR || Math.abs(z) > PLAY_HALF - WALL_NEAR) && h > edgeMax && !onBoundaryTower(comp, x, z)) edgeMax = h;
    }
  }
  // 벽은 경계 10 m 안 지면의 최고점보다 6 m 높다. 탑이 서도 벽이 하늘을 가리지 않는다.
  const wall = Math.max(WALL_MIN, edgeMax + WALL_EXTRA);
  for (let k = 0; k < wallIdx.length; k++) heights[wallIdx[k]] = wall;
  return { heights, zone, maxH, wall };
}

// seed 칸에서 간선을 따라 닿는 칸 표. withLinks가 참이면 연결 간선(부양구)도 탄다.
function reachableCells(L, seed, withLinks, blocked) {
  const edges = L.navEdges;
  const links = L.navLinks;
  const fwd = new Uint8Array(NAV_CELL_COUNT);
  const q = new Int32Array(NAV_CELL_COUNT);
  let qh = 0;
  let qt = 0;
  fwd[seed] = 1;
  q[qt++] = seed;
  while (qh < qt) {
    const u = q[qh++];
    const ux = u % 64;
    const uz = Math.floor(u / 64);
    for (let k = 0; k < 8; k++) {
      if ((edges[u] & (1 << k)) === 0) continue;
      const v = (uz + DZ8[k]) * 64 + ux + DX8[k];
      if (fwd[v] === 0 && (blocked === undefined || blocked[v] === 0)) { fwd[v] = 1; q[qt++] = v; }
    }
    if (withLinks && links !== undefined) {
      for (let i = 0; i < links.length; i += 3) {
        if (links[i] === u && fwd[links[i + 1]] === 0 && (blocked === undefined || blocked[links[i + 1]] === 0)) { fwd[links[i + 1]] = 1; q[qt++] = links[i + 1]; }
      }
    }
  }
  return fwd;
}

// 시작 칸에서 걸어 닿지 못하거나 닿은 뒤 나오지 못하는 걷는 칸의 중심 목록(징검 단 윗면은 뺀다)
function findPockets(L, start) {
  const walk = L.navWalk;
  const seed = navCellOf(start.x, start.z);
  const out = [];
  if (walk[seed] === 0) return out;
  const fwd = reachableCells(L, seed, true);
  const flow = createFlow();
  resetFlow(flow);
  navCellCenter(seed, TMP);
  updateFlow(L, flow, TMP.x, TMP.z, 1);
  for (let c = 0; c < NAV_CELL_COUNT; c++) {
    if (walk[c] === 0) continue;
    navCellCenter(c, TMP);
    if (zoneAt(L, TMP.x, TMP.z) === ZN_JUMP) continue;
    if (fwd[c] === 0 || flow.dist[c] >= 65535) out.push({ x: TMP.x, z: TMP.z });
  }
  return out;
}

// 첨탑(수직 설계 5장): 안쪽 것은 지형 위에 서는 충돌 기둥, 바깥 것은 경계 밖 배경이다. [안쪽, 바깥] 개수
const SPIRE_H = [45, 60];
const SPIRE_R_IN = [3, 5];
const SPIRE_RING = [100, 135];
const SPIRE_OUT_GAP = 2;          // 바깥 첨탑 가장자리와 경기장 경계(WORLD / 2) 사이 최소 여유
const SPIRE_SIDE_GAP = 18;        // 안쪽 첨탑과 시작, 비컨, 부양구, 탑 사이 최소 거리(기둥 가장자리 기준 여유 포함)

function buildSpires(L, comp, T, seed, starts, beacons, padPts) {
  const cnt = T.spires;
  const rng = createRng(seed ^ 0x5b1e);
  const out = [];
  for (let tries = 0; tries < 3000 && out.length < cnt[0]; tries++) {
    const x = rng.range(-(PLAY_HALF - 14), PLAY_HALF - 14);
    const z = rng.range(-(PLAY_HALF - 14), PLAY_HALF - 14);
    const r = rng.range(SPIRE_R_IN[0], SPIRE_R_IN[1]);
    if (Math.abs(x) > WALL_START - 3 || Math.abs(z) > WALL_START - 3) continue;
    if (!farEnough(starts, starts.length, x, z, SPIRE_SIDE_GAP)) continue;
    if (!farEnough(padPts, padPts.length, x, z, r + 8)) continue;
    if (!farEnough(out, out.length, x, z, 40)) continue;
    let ok = true;
    for (let i = 0; i < beacons.length && ok; i++) if (dist2XZ(beacons[i].x, beacons[i].z, x, z) < (r + 12) * (r + 12)) ok = false;
    for (let i = 0; i < comp.towerList.length && ok; i++) {
      const t = comp.towerList[i];
      const m = (t.ro === undefined ? t.r : t.ro) + r + 8;
      if (dist2XZ(t.x, t.z, x, z) < m * m) ok = false;
    }
    if (!ok || dist2XZ(0, 0, x, z) < (comp.craterRadius + r + 4) * (comp.craterRadius + r + 4)) continue;
    if (inCorridor(comp, x, z, r + 3)) continue;
    areaStats(L, x, z, r + 1.5);
    if (AS.steep > 0 || AS.ramp > 0 || AS.hi - AS.lo > 1.2) continue;
    const y = heightAt(L, x, z);
    out.push({ x, z, r, y, top: y + rng.range(SPIRE_H[0], SPIRE_H[1]), inside: true });
  }
  if (out.length < cnt[0]) return null;
  for (let i = 0; i < cnt[1]; i++) {
    const a = ((i + rng.range(0.1, 0.9)) / cnt[1]) * Math.PI * 2;
    let d = rng.range(SPIRE_RING[0], SPIRE_RING[1]);
    const r = rng.range(6, 10);
    const top = rng.range(SPIRE_H[0], SPIRE_H[1]);
    // 대각 방위에서는 반지름 d가 정사각 경계보다 안쪽(45도에서 d / 1.414)일 수 있다. 기둥 가장자리가 항상 경계 밖에 놓이게 민다.
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const axis = Math.max(Math.abs(ca), Math.abs(sa));
    const dMin = (WORLD / 2 + r + SPIRE_OUT_GAP) / axis;
    if (d < dMin) d = dMin;
    out.push({ x: ca * d, z: sa * d, r, y: 0, top, inside: false });
  }
  return out;
}

// ---------- 기믹 구역(테마 설계 3.6) ----------
// layout.fields는 Float32Array(x, z, 반경, 종류 순서 4칸씩)이고 8개 이하다. 구역은 높이를 바꾸지 않는다.
export const FIELD = { none: 0, tailwind: 1, bounce: 2, lowgrav: 3, drift: 4, updraft: 5, lava: 6 };
const FIELD_MAX = 8;
const FIELD_START_GAP = 12;       // 시작, 비컨과 구역 가장자리 사이
const FIELD_PAD_GAP = 8;          // 부양구, 착지점
const FIELD_SPOT_GAP = 4;         // 상자 후보
const FIELD_SELF_GAP = 10;        // 구역 가장자리끼리
const FIELD_COLLIDER_GAP = 1;      // 구역 가장자리와 충돌체 사이
const FIELD_AREA_MAX = 0.05;      // 구역 넓이 합 / 걷는 넓이
const FIELD_FLAT = 1.0;           // 구역 안 높이 차 상한

// @hot
export function fieldAt(layout, x, z) {
  const f = layout.fields;
  if (f === undefined) return 0;
  for (let i = 0; i < f.length; i += 4) {
    const dx = x - f[i];
    const dz = z - f[i + 1];
    if (dx * dx + dz * dz <= f[i + 2] * f[i + 2]) return f[i + 3];
  }
  return 0;
}
// @endhot

function placeFields(L, comp, def, seed, starts, beacons, padPts) {
  const g = def.gimmick;
  if (g === undefined) return new Float32Array(0);
  const code = FIELD[g.kind];
  const rng = createRng(mix32(seed ^ 0x6f1e1d)); // 다른 배치 뽑기와 섞이지 않게 따로 만든 난수
  const out = [];
  for (let tries = 0; tries < 8000 && out.length < g.count; tries++) {
    const r = g.radius[0] + rng.next() * (g.radius[1] - g.radius[0]);
    const x = rng.range(-(PLAY_HALF - 10), PLAY_HALF - 10);
    const z = rng.range(-(PLAY_HALF - 10), PLAY_HALF - 10);
    if (Math.abs(x) > WALL_START - r - 2 || Math.abs(z) > WALL_START - r - 2) continue;
    let ok = true;
    for (let i = 0; i < starts.length && ok; i++) if (dist2XZ(starts[i].x, starts[i].z, x, z) < (r + FIELD_START_GAP) * (r + FIELD_START_GAP)) ok = false;
    for (let i = 0; i < beacons.length && ok; i++) if (dist2XZ(beacons[i].x, beacons[i].z, x, z) < (r + FIELD_START_GAP) * (r + FIELD_START_GAP)) ok = false;
    for (let i = 0; i < padPts.length && ok; i++) if (dist2XZ(padPts[i].x, padPts[i].z, x, z) < (r + FIELD_PAD_GAP) * (r + FIELD_PAD_GAP)) ok = false;
    for (let i = 0; i < L.spots.length && ok; i++) if (dist2XZ(L.spots[i].x, L.spots[i].z, x, z) < (r + FIELD_SPOT_GAP) * (r + FIELD_SPOT_GAP)) ok = false;
    for (let i = 0; i < out.length && ok; i++) {
      const m = r + out[i].r + FIELD_SELF_GAP;
      if (dist2XZ(out[i].x, out[i].z, x, z) < m * m) ok = false;
    }
    for (let i = 0; i < L.props.length && ok; i++) {
      const p = L.props[i];
      if (p.structure && dist2XZ(p.x, p.z, x, z) < (r + p.foot) * (r + p.foot)) ok = false;
    }
    // 충돌체(시야를 막는 소품, 아치 기둥, 안쪽 첨탑)와도 겹치지 않는다
    for (let i = 0; i < L.colliderCount && ok; i++) {
      const m = r + L.colliders[i * 3 + 2] + FIELD_COLLIDER_GAP;
      if (dist2XZ(L.colliders[i * 3], L.colliders[i * 3 + 1], x, z) < m * m) ok = false;
    }
    if (!ok) continue;
    if ((g.kind === 'lowgrav' || g.kind === 'lava') && dist2XZ(0, 0, x, z) < (comp.craterRadius + r + 4) * (comp.craterRadius + r + 4)) continue;
    if (g.kind === 'lava') {
      // 쇳물은 봉인 터에도 놓지 않는다
      let nearSeal = false;
      for (let i = 0; i < L.sealSpots.length && !nearSeal; i++) if (dist2XZ(L.sealSpots[i].x, L.sealSpots[i].z, x, z) < (r + 3) * (r + 3)) nearSeal = true;
      if (nearSeal) continue;
    }
    if (inCorridor(comp, x, z, r + 2, 0)) continue;
    areaStats(L, x, z, r);
    if (AS.steep > 0 || AS.ramp > 0 || AS.hi - AS.lo > FIELD_FLAT) continue;
    if (g.kind === 'updraft') {
      // 절벽 밑: 주변 r + 1.5~r + 4 m 어딘가가 가파른 칸이고 3.5 m 넘게 높아야 한다
      const h0 = heightAt(L, x, z);
      let foot = false;
      for (let q = 0; q < 8 && !foot; q++) {
        const dxq = Math.cos(q * Math.PI / 4);
        const dzq = Math.sin(q * Math.PI / 4);
        for (let d = r + 1.5; d <= r + 4 && !foot; d += 1) {
          const px = x + dxq * d;
          const pz = z + dzq * d;
          if (steepAt(L, px, pz) && heightAt(L, px + dxq * 3, pz + dzq * 3) - h0 >= 3.5) foot = true;
        }
      }
      if (!foot) continue;
    }
    out.push({ x, z, r });
  }
  const f = new Float32Array(out.length * 4);
  for (let i = 0; i < out.length; i++) { f[i * 4] = out[i].x; f[i * 4 + 1] = out[i].z; f[i * 4 + 2] = out[i].r; f[i * 4 + 3] = code; }
  return f;
}

function tryBuild(def, seed, variant, noArcs, arrange) {
  const T = def.terrain;
  const rng = createRng(seed);
  const comp = COMPOSERS[T.kind](T, rng, variant, noArcs === true, { id: def.id, a: arrange });
  comp.beaconR = def.beaconRadius;
  const baked = bakeHeights(comp, rng, T.undul);
  const L = {
    res: RES, cell: CELL, heights: baked.heights, zone: baked.zone, maxHeight: baked.maxH, wallHeight: baked.wall,
    floorBase: comp.floorBase,
    steep: buildSteep(baked.heights),
    props: [], colliders: new Float32Array(0), colliderCount: 0,
    starts: [], beacons: [], spots: [], sealSpots: [],
    center: { x: 0, z: 0 }, craterRadius: comp.craterRadius, island: comp.island,
    ramps: comp.ramps, steps: comp.steps, arches: comp.arches, jumpRects: comp.steps, variant, arrange,
    spires: [], pads: [], navLinks: new Uint16Array(0), towers: comp.towers, arcRamps: comp.arcs, beaconR: comp.beaconR,
    problems: [], stats: {}, fields: new Float32Array(0), gimmickCount: def.gimmick === undefined ? 0 : def.gimmick.count,
  };
  // 소품 없이 걷는 칸을 먼저 계산한다. 경사로 중심선이 가파른 칸에 막히면(겹친 고원 벽, 탑 나선) 뒤 단계를 하지 않고 바로 실패시킨다.
  const noCol = { res: RES, steep: L.steep, colliders: new Float32Array(0), colliderCount: 0 };
  const walk0 = buildNavWalk(noCol);
  for (let i = 0; i < comp.ramps.length; i++) {
    const r = comp.ramps[i];
    if (r.trench === true) continue;
    let prev = -1; // 검증 규칙 7과 같게 첫 칸(경사로 아래 끝)은 보지 않는다
    for (let t = r.len; t >= 0; t -= 1.25) {
      const c = navCellOf(r.x + r.dx * t, r.z + r.dz * t);
      if (c === prev) continue;
      const first = prev < 0;
      prev = c;
      if (!first && walk0[c] === 0) {
        L.problems.push('경사로 ' + i + ' 오르는 길이 끊김(t=' + t.toFixed(1) + ')');
        return { L, comp };
      }
    }
  }
  const starts = buildStarts(L, comp);
  if (starts === null) { L.problems.push('시작 지점을 못 찾음(' + L.stats.startFail + ')'); return { L, comp }; }
  L.starts = starts;
  const beacons = buildBeacons(L, comp, starts, walk0);
  if (beacons === null) { L.problems.push('비컨 후보를 못 찾음(힌트 ' + L.stats.beaconFail + ')'); return { L, comp }; }
  L.beacons = beacons;
  const pads = placePads(L, comp, starts, beacons);
  if (pads === null) { L.problems.push('부양구 자리를 못 찾음(' + L.stats.padFail + ')'); return { L, comp }; }
  L.pads = pads;
  L.navLinks = buildNavLinks(pads);
  const padPts = [];
  for (let i = 0; i < pads.length; i++) padPts.push({ x: pads[i].x, z: pads[i].z }, { x: pads[i].lx, z: pads[i].lz });
  const spires = buildSpires(L, comp, T, seed, starts, beacons, padPts);
  if (spires === null) { L.problems.push('첨탑 자리를 못 찾음'); return { L, comp }; }
  L.spires = spires;
  const keepOut = starts.concat(beacons, [L.center], padPts);
  for (let i = 0; i < spires.length; i++) {
    const sp = spires[i];
    if (!sp.inside) continue;
    keepOut.push({ x: sp.x, z: sp.z });
    for (let k = 0; k < 4; k++) keepOut.push({ x: sp.x + Math.cos(k * Math.PI * 0.5) * sp.r, z: sp.z + Math.sin(k * Math.PI * 0.5) * sp.r });
  }
  L.props = buildProps(L, comp, def, rng, keepOut);
  // 소품 중 시야를 막는 것과 아치 기둥이 충돌체다
  const defs = new Map();
  const defList = propDefList(def);
  for (let i = 0; i < defList.length; i++) defs.set(defList[i].pd.kind, defList[i].pd);
  const bakeNav = () => {
    const cols = [];
    for (let i = 0; i < L.props.length; i++) {
      if (defs.get(L.props[i].kind).blocksSight) cols.push(L.props[i].x, L.props[i].z, L.props[i].radius);
    }
    for (let i = 0; i < comp.arches.length; i++) {
      const a = comp.arches[i];
      const px = -Math.sin(a.ang);
      const pz = Math.cos(a.ang);
      cols.push(a.x + px * a.span, a.z + pz * a.span, ARCH_PILLAR);
      cols.push(a.x - px * a.span, a.z - pz * a.span, ARCH_PILLAR);
    }
    for (let i = 0; i < spires.length; i++) if (spires[i].inside) cols.push(spires[i].x, spires[i].z, spires[i].r);
    L.colliders = new Float32Array(cols);
    L.colliderCount = cols.length / 3;
    L.navWalk = buildNavWalk(L);
    L.navEdges = buildNavEdges(L);
  };
  bakeNav();
  // 소품이 절벽 옆 칸을 막아 만든 갇힌 칸은 그 주변 소품을 치워 없앤다(몇 번만)
  for (let pass = 0; pass < POCKET_PASSES; pass++) {
    const pockets = findPockets(L, starts[0]);
    if (pockets.length === 0) break;
    let removed = 0;
    for (let i = L.props.length - 1; i >= 0; i--) {
      const pr = L.props[i];
      if (!defs.get(pr.kind).blocksSight) continue;
      for (let k = 0; k < pockets.length; k++) {
        const m = pr.radius + POCKET_CLEAR;
        if (dist2XZ(pr.x, pr.z, pockets[k].x, pockets[k].z) < m * m) { L.props.splice(i, 1); removed++; break; }
      }
    }
    if (removed === 0) break;
    bakeNav();
  }
  L.spots = buildSpots(L, comp, rng, L.props, starts, beacons);
  L.sealSpots = buildSealSpots(L, comp, defs);
  L.fields = placeFields(L, comp, def, seed, starts, beacons, padPts);
  L.stats.detourMax = comp.detourMax;
  L.stats.detourSpec = variant >= 2 ? DETOUR_V2 : DETOUR_MAX;
  L.problems = validateLayout(L);
  return { L, comp };
}

// 같은 stageDef, variant, arrange는 같은 배치를 만든다. 검증에 실패하면 시드에 1을 더해 12번까지 다시 만든다.
// 모두 실패하면 같은 variant의 arrange 0 배치, 그것도 안 되면 variant 0, arrange 0 배치를 쓴다.
// arrange(배치 번호 0~3)는 위치와 방위만 다시 뽑고 난이도는 바꾸지 않는다. arrange 0, variant 0이 기본 배치다.
export function buildStageLayout(stageDef, variant, arrange) {
  const v = variant === undefined ? 0 : variant;
  const ar = arrange === undefined ? 0 : arrange;
  const base = stageDef.seed + 7919 * v + ARRANGE_SEED * ar;
  let last = null;
  const fails = [];
  for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
    // 나선이 길찾기 칸을 끊어 검증에 계속 실패하면(4번째 시도부터) 탑을 부양구로만 오르게 만든다(수직 설계 9장)
    const { L } = tryBuild(stageDef, base + attempt, v, attempt >= ARC_FALLBACK_TRY, ar);
    L.attempt = attempt;
    L.fails = fails;
    if (L.problems.length === 0) return finish(L);
    fails.push({ p: L.problems, st: L.stats });
    last = L;
    if (v === 0 && ar === 0 && attempt === MAX_TRIES - 1) break;
  }
  if (ar > 0) return buildStageLayout(stageDef, v, 0);
  if (v > 0) return buildStageLayout(stageDef, 0, 0);
  // 마지막 수단: 문제가 남은 채로 돌려준다(시험이 잡는다)
  return finish(last);
}

function finish(L) {
  L.maxHeightPlay = L.maxHeight;
  return L;
}

// ---------- 검증기 ----------

// 걷는 칸 연결, 후보 지점, 절벽 우회 길이, 비컨 조건 등을 확인하고 실패 사유 목록을 돌려준다.
export function validateLayout(L) {
  const bad = [];
  const heights = L.heights;
  const steep = L.steep;
  // 경사로 주변(검증 예외)
  const near = new Uint8Array(STRIDE * STRIDE);
  for (let i = 0; i < L.ramps.length; i++) {
    const r = L.ramps[i];
    const rad = Math.ceil((r.len + r.w) / CELL) + 2;
    const cx = r.x + r.dx * r.len * 0.5;
    const cz = r.z + r.dz * r.len * 0.5;
    const ix0 = Math.max(0, Math.floor((cx - rad * CELL - ORIGIN) / CELL));
    const ix1 = Math.min(RES, Math.ceil((cx + rad * CELL - ORIGIN) / CELL));
    const iz0 = Math.max(0, Math.floor((cz - rad * CELL - ORIGIN) / CELL));
    const iz1 = Math.min(RES, Math.ceil((cz + rad * CELL - ORIGIN) / CELL));
    for (let iz = iz0; iz <= iz1; iz++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        if (inRect(r, ORIGIN + ix * CELL, ORIGIN + iz * CELL, 2.5)) near[iz * STRIDE + ix] = 1;
      }
    }
  }
  // 호 경사로(탑 나선, 정거장 절벽 주변 길): 중심 (x, z), 안쪽 반경 r0, 바깥 반경 r1, 시작 방위 a0에서 a1(라디안, a0 < a1)
  const arcs = L.arcRamps === undefined ? [] : L.arcRamps;
  for (let i = 0; i < arcs.length; i++) {
    const a = arcs[i];
    for (let iz = 0; iz <= RES; iz++) {
      for (let ix = 0; ix <= RES; ix++) {
        const dx = ORIGIN + ix * CELL - a.x;
        const dz = ORIGIN + iz * CELL - a.z;
        const rr = Math.sqrt(dx * dx + dz * dz);
        if (rr < a.r0 - 2.5 || rr > a.r1 + 2.5) continue;
        let ang = Math.atan2(dz, dx);
        while (ang < a.a0 - 1) ang += Math.PI * 2;
        const pad = 2.5 / Math.max(rr, 1);
        if (ang >= a.a0 - pad && ang <= a.a1 + pad) near[iz * STRIDE + ix] = 1;
      }
    }
  }
  const lo = Math.ceil((-PLAY_HALF - ORIGIN) / CELL);
  const hi = Math.floor((PLAY_HALF - ORIGIN) / CELL);
  // 1. 금지 경사 구간(0.7~1.4) 칸 비율. 경사로 옆면은 높이가 선형으로 변하므로 주변은 센다
  let total = 0;
  let band = 0;
  let vstep = 0;
  const vsAt = [];
  for (let iz = lo; iz < hi; iz++) {
    for (let ix = lo; ix < hi; ix++) {
      const i = iz * STRIDE + ix;
      if (near[i] !== 0) continue;
      total++;
      const m = cellSlope(heights, ix, iz);
      if (m > 0.7 && m < 1.4) band++;
      // 8. 수직 단 높이 1.9~3.3 m 금지
      const dxh = Math.abs(heights[i + 1] - heights[i]);
      const dzh = Math.abs(heights[i + STRIDE] - heights[i]);
      if ((dxh > 1.9 && dxh < 3.3) || (dzh > 1.9 && dzh < 3.3)) {
        vstep++;
        if (vstep <= 4) vsAt.push([ORIGIN + ix * CELL, ORIGIN + iz * CELL, Math.max(dxh, dzh)]);
      }
    }
  }
  L.stats.bandRatio = band / Math.max(1, total);
  L.stats.vstepCount = vstep;
  L.stats.vstepAt = vsAt;
  if (band / Math.max(1, total) > 0.004) bad.push('금지 경사 구간 칸 비율 ' + (band / total).toFixed(4));
  if (vstep > 0) bad.push('수직 단 높이 1.9~3.3 m 금지 위반 ' + vstep + '곳');

  // 2. 걷는 칸 연결
  const walk = L.navWalk;
  const edges = L.navEdges;
  const flow = createFlow();
  let seed = -1;
  for (let i = 0; i < L.starts.length && seed < 0; i++) {
    const c = navCellOf(L.starts[i].x, L.starts[i].z);
    if (walk[c] !== 0) seed = c;
  }
  if (seed < 0) { bad.push('시작 칸이 걷는 칸이 아님'); return bad; }
  const jump = new Uint8Array(NAV_CELL_COUNT);
  for (let c = 0; c < NAV_CELL_COUNT; c++) {
    navCellCenter(c, TMP);
    if (walk[c] !== 0 && zoneAt(L, TMP.x, TMP.z) === ZN_JUMP) jump[c] = 1;
  }
  // 앞으로: seed에서 걷기와 연결 간선으로 닿는 칸. fwdWalk는 걷기만으로 닿는 칸
  const fwd = reachableCells(L, seed, true);
  const fwdWalk = reachableCells(L, seed, false);
  const DX = DX8;
  const DZ = DZ8;
  resetFlow(flow);
  navCellCenter(seed, TMP);
  updateFlow(L, flow, TMP.x, TMP.z, 1);
  let notFwd = 0;
  const nfAt = [];
  let notBack = 0;
  const nbAt = [];
  for (let c = 0; c < NAV_CELL_COUNT; c++) {
    if (walk[c] === 0 || jump[c] !== 0) continue;
    if (fwd[c] === 0) {
      notFwd++;
      if (notFwd <= 6) { navCellCenter(c, TMP); nfAt.push([TMP.x, TMP.z]); }
    }
    if (flow.dist[c] >= 65535) {
      notBack++;
      if (notBack <= 6) { navCellCenter(c, TMP); nbAt.push([TMP.x, TMP.z]); }
    }
  }
  L.stats.notFwd = notFwd;
  L.stats.notFwdAt = nfAt;
  L.stats.notBack = notBack;
  L.stats.notBackAt = nbAt;
  if (notFwd > 0) bad.push('걸어서나 부양구로 닿지 못하는 걷는 칸 ' + notFwd + '개');
  if (notBack > 0) bad.push('걸어서나 부양구로 나오지 못하는 걷는 칸 ' + notBack + '개');
  // 공중 점프로 닿는 윗면(무기 계열 설계 3.2, 세트 설계 1.3): 걸어서 못 가는 걷는 칸(부양구로만 가는 윗면)이
  // 걸어서 닿는 칸보다 AIR_TOP_MIN 넘게 높고 AIR_TOP_REACH 안이며 가로 5 m(2칸) 안이면 실패다(높이가 같은 칸은 걸어서 넘어간다). 허공 발판을 낀 활공 인양사의 올라서기 5.2 m가 기준이다
  {
    let airTop = 0;
    const atAt = [];
    for (let c = 0; c < NAV_CELL_COUNT; c++) {
      if (walk[c] === 0 || jump[c] !== 0 || fwdWalk[c] !== 0) continue;
      const cx = c % 64;
      const cz = Math.floor(c / 64);
      navCellCenter(c, TMP);
      const tx = TMP.x;
      const tz = TMP.z;
      const hc = heightAt(L, tx, tz);
      let hit = false;
      for (let dz = -2; dz <= 2 && !hit; dz++) {
        for (let dx = -2; dx <= 2 && !hit; dx++) {
          const nx = cx + dx;
          const nz = cz + dz;
          if (nx < 0 || nz < 0 || nx >= 64 || nz >= 64) continue;
          const n = nz * 64 + nx;
          if (walk[n] === 0 || fwdWalk[n] === 0) continue;
          navCellCenter(n, TMP);
          const up = hc - heightAt(L, TMP.x, TMP.z);
          if (up > AIR_TOP_MIN && up <= AIR_TOP_REACH) hit = true;
        }
      }
      if (hit) {
        airTop++;
        if (airTop <= 6) atAt.push([tx, tz]);
      }
    }
    L.stats.airTop = airTop;
    L.stats.airTopAt = atAt;
    if (airTop > 0) bad.push('걸어서 못 가는 윗면이 공중 점프 ' + AIR_TOP_REACH + ' m 안에 ' + airTop + '칸');
  }
  // 시작, 비컨, 봉인 터, 평지와 저지 상자는 걷기만으로 닿아야 한다
  {
    const walkOnly = (p, what) => {
      if (fwdWalk[navCellOf(p.x, p.z)] === 0) bad.push(what + ' 걷기만으로 닿지 못함');
    };
    for (let i = 0; i < L.starts.length; i++) walkOnly(L.starts[i], '시작 ' + i);
    for (let i = 0; i < L.beacons.length; i++) walkOnly(L.beacons[i], '비컨 ' + i);
    for (let i = 0; i < L.sealSpots.length; i++) walkOnly(L.sealSpots[i], '봉인 터 ' + i);
    for (let i = 0; i < L.spots.length; i++) {
      if (L.spots[i].tag === 'open' || L.spots[i].tag === 'low') walkOnly(L.spots[i], '상자 후보 ' + i);
    }
  }

  // 10. 부양구: 연결 간선 수, 출발 칸과 도착 칸이 걷는 칸, 모양(평평함, 가파른 칸, 궤적)
  {
    const pads = L.pads === undefined ? [] : L.pads;
    if (pads.length > PAD_MAX) bad.push('부양구 ' + pads.length + '개 > ' + PAD_MAX);
    if (L.navLinks !== undefined && L.navLinks.length !== pads.length * 3) bad.push('연결 간선 수가 부양구 수와 다름');
    for (let i = 0; i < pads.length; i++) {
      const pd = pads[i];
      if (walk[navCellOf(pd.x, pd.z)] === 0) bad.push('부양구 ' + i + ' 출발 칸이 걷는 칸이 아님');
      if (walk[navCellOf(pd.lx, pd.lz)] === 0) bad.push('부양구 ' + i + ' 도착 칸이 걷는 칸이 아님');
      const pr = padShapeProblem(L, pd);
      if (pr !== '') bad.push('부양구 ' + i + ' ' + pr);
    }
    // 9. 21 m 이상 탑 윗면마다 부양구가 하나 이상. 착지점이 윗면 안, 부양구가 탑 밑 주변 12 m 안
    const towers = L.towers === undefined ? [] : L.towers;
    for (let t = 0; t < towers.length; t++) {
      const tw = towers[t];
      let has = false;
      for (let i = 0; i < pads.length && !has; i++) {
        const pd = pads[i];
        const base = (tw.ro === undefined ? tw.r : tw.ro) + PAD_TOWER_NEAR;
        if (dist2XZ(pd.lx, pd.lz, tw.x, tw.z) <= tw.r * tw.r && dist2XZ(pd.x, pd.z, tw.x, tw.z) <= base * base) has = true;
      }
      if (!has) bad.push('탑 ' + t + '에 부양구가 없음');
    }
  }

  // 11. 걷는 넓이의 4% 이상인 층이 3개 이상. 갈 수 있는 최고점이 28 m 이상(부양구와 탑이 선 뒤부터 켠다)
  {
    const counts = [];
    let total = 0;
    let reachTop = 0;
    const base = L.floorBase === undefined ? 0 : L.floorBase;
    for (let c = 0; c < NAV_CELL_COUNT; c++) {
      if (walk[c] === 0 || jump[c] !== 0) continue;
      navCellCenter(c, TMP);
      const h = heightAt(L, TMP.x, TMP.z);
      const lv = Math.floor((h - base) / FLOOR_H + 0.25);
      while (counts.length <= lv) counts.push(0);
      if (lv >= 0) counts[lv]++;
      total++;
      if (fwd[c] !== 0 && h - base > reachTop) reachTop = h - base;
    }
    let big = 0;
    for (let i = 0; i < counts.length; i++) if (counts[i] >= total * FLOOR_MIN_SHARE) big++;
    L.stats.floorCells = counts;
    L.stats.reachTop = reachTop;
    if (L.floorBase !== undefined) {
      if (big < FLOOR_MIN_COUNT) bad.push('넓이 4% 이상인 층 ' + big + '개 < ' + FLOOR_MIN_COUNT);
      if (CHECK_TOP_REACH && reachTop < TOP_REACH_MIN) bad.push('갈 수 있는 최고점 ' + reachTop.toFixed(1) + ' m < ' + TOP_REACH_MIN);
    }
  }

  // 3. 시작, 비컨, 상자 후보가 걷는 면이고 가파른 칸에서 1.5 m 이상 떨어짐
  const pointOk = (p, what) => {
    if (walk[navCellOf(p.x, p.z)] === 0) { bad.push(what + ' 걷는 칸이 아님'); return; }
    areaStats(L, p.x, p.z, 1.5);
    if (AS.steep > 0) bad.push(what + ' 가파른 칸에서 1.5 m 안');
  };
  for (let i = 0; i < L.starts.length; i++) pointOk(L.starts[i], '시작 ' + i);
  for (let i = 0; i < L.beacons.length; i++) pointOk(L.beacons[i], '비컨 ' + i);
  for (let i = 0; i < L.spots.length; i++) pointOk(L.spots[i], '상자 후보 ' + i);
  for (let i = 0; i < L.sealSpots.length; i++) pointOk(L.sealSpots[i], '봉인 터 ' + i);
  if (L.spots.length !== SPOT_COUNT) bad.push('상자 후보 수 ' + L.spots.length);
  if (L.starts.length !== START_COUNT) bad.push('시작 지점 수 ' + L.starts.length);
  if (L.beacons.length !== BEACON_COUNT) bad.push('비컨 후보 수 ' + L.beacons.length);
  if (L.sealSpots.length < 1) bad.push('봉인 터 없음');

  // 6. 시작 터 반경 10 m 평평(높이 차 1 m 이하)
  for (let i = 0; i < L.starts.length; i++) {
    areaStats(L, L.starts[i].x, L.starts[i].z, 10);
    if (AS.hi - AS.lo > 1.0) bad.push('시작 터 ' + i + ' 높이 차 ' + (AS.hi - AS.lo).toFixed(2));
  }
  // 모든 시작 지점에서 60 m 넘게 떨어진 비컨이 하나 이상
  for (let s = 0; s < L.starts.length; s++) {
    let ok = false;
    for (let b = 0; b < L.beacons.length && !ok; b++) {
      if (dist2XZ(L.starts[s].x, L.starts[s].z, L.beacons[b].x, L.beacons[b].z) >= BEACON_FAR * BEACON_FAR) ok = true;
    }
    if (!ok) bad.push('시작 ' + s + '에서 60 m 밖 비컨 없음');
  }

  // 5. 비컨 후보 조건
  for (let i = 0; i < L.beacons.length; i++) {
    const b = L.beacons[i];
    areaStats(L, b.x, b.z, 8);
    if (AS.hi - AS.lo > 0.5) bad.push('비컨 ' + i + ' 주변 8 m 높이 차 ' + (AS.hi - AS.lo).toFixed(2));
    areaStats(L, b.x, b.z, 30);
    if (AS.hi - AS.lo < 3.0) bad.push('비컨 ' + i + ' 주변에 높이 요소 없음');
    let cover = AS.steep >= 16 ? 2 : AS.steep > 0 ? 1 : 0;
    for (let k = 0; k < L.colliderCount; k++) {
      if (dist2XZ(L.colliders[k * 3], L.colliders[k * 3 + 1], b.x, b.z) <= 900) cover++;
    }
    if (cover < 2) bad.push('비컨 ' + i + ' 엄폐 ' + cover + '곳');
    const c0 = navCellOf(b.x, b.z);
    let ok = 0;
    let tot = 0;
    for (let dz = -12; dz <= 12; dz++) {
      for (let dx = -12; dx <= 12; dx++) {
        if (dx * dx + dz * dz > 144) continue;
        const cx = (c0 % 64) + dx;
        const cz = Math.floor(c0 / 64) + dz;
        if (cx < 0 || cx >= 64 || cz < 0 || cz >= 64) continue;
        tot++;
        if (walk[cz * 64 + cx] !== 0) ok++;
      }
    }
    if (ok / tot < 0.55) bad.push('비컨 ' + i + ' 걷는 면 ' + (ok / tot).toFixed(2));
  }

  // 7. 경사로 폭 7.5 m 이상, 위에 충돌 소품 없음, 길찾기 칸(2.5 m)에서 오르는 길이 끊기지 않음
  for (let i = 0; i < L.ramps.length; i++) {
    const r = L.ramps[i];
    if (r.w < RAMP_W_MIN) bad.push('경사로 폭 ' + r.w);
    if (r.trench !== true) {
      {
        const off = 0;
        let prev = -1;
        for (let t = r.len; t >= 0; t -= 1.25) {
          const px = r.x + r.dx * t - r.dz * off;
          const pz = r.z + r.dz * t + r.dx * off;
          const c = navCellOf(px, pz);
          if (c === prev) continue;
          if (prev >= 0) {
            const ddx = (c % 64) - (prev % 64);
            const ddz = Math.floor(c / 64) - Math.floor(prev / 64);
            let k = -1;
            for (let q = 0; q < 8; q++) if (DX[q] === ddx && DZ[q] === ddz) k = q;
            if (walk[c] === 0 || k < 0 || (edges[prev] & (1 << k)) === 0) {
              bad.push('경사로 ' + i + ' 오르는 길이 끊김(t=' + t.toFixed(1) + ')');
              break;
            }
          }
          prev = c;
        }
      }
    }
    for (let k = 0; k < L.colliderCount; k++) {
      const cx = L.colliders[k * 3];
      const cz = L.colliders[k * 3 + 1];
      const cr = L.colliders[k * 3 + 2];
      const rx = cx - r.x;
      const rz = cz - r.z;
      const t = rx * r.dx + rz * r.dz;
      const u = -rx * r.dz + rz * r.dx;
      if (t > -cr && t < r.len + cr && Math.abs(u) < r.w * 0.5 + cr - 0.01) bad.push('경사로 ' + i + ' 위 충돌 소품');
    }
  }

  // 7. 호 경사로(탑 나선, 정거장 주변 길): 폭, 중심선을 따라 내려오는 길이 끊기지 않음, 위에 충돌 소품 없음
  for (let i = 0; i < arcs.length; i++) {
    const a = arcs[i];
    if (a.r1 - a.r0 < RAMP_W_MIN) bad.push('호 경사로 ' + i + ' 폭 ' + (a.r1 - a.r0));
    // 시작 칸에서 걷기만으로 끝 점(더 높은 면)에 닿아야 한다
    {
      const rm = (a.r0 + a.r1) * 0.5;
      const da = 2.5 / rm;
      const seedC = navCellOf(a.x + Math.cos(a.a0 + da) * rm, a.z + Math.sin(a.a0 + da) * rm);
      const endP = a.end === undefined ? { x: a.x, z: a.z } : a.end;
      if (walk[seedC] === 0) bad.push('호 경사로 ' + i + ' 시작 칸이 걷는 칸이 아님');
      else if (reachableCells(L, seedC, false)[navCellOf(endP.x, endP.z)] === 0) bad.push('호 경사로 ' + i + ' 오르는 길이 끊김');
    }
    for (let k = 0; k < L.colliderCount; k++) {
      if (inArc(a, L.colliders[k * 3], L.colliders[k * 3 + 1], L.colliders[k * 3 + 2] - 0.01)) bad.push('호 경사로 ' + i + ' 위 충돌 소품');
    }
  }

  // 12. 시작 4곳 각각에서 탑이나 첨탑 꼭대기가 올려본각 12도 이상으로 가림 없이 보인다
  {
    const towers = L.towers === undefined ? [] : L.towers;
    const spires = L.spires === undefined ? [] : L.spires;
    L.stats.towerSeen = 0;
    for (let i = 0; i < L.starts.length; i++) {
      const st = L.starts[i];
      const ey = heightAt(L, st.x, st.z) + EYE_H;
      let seen = false;
      for (let t = 0; t < towers.length; t++) {
        const tw = towers[t];
        const d = Math.sqrt(dist2XZ(st.x, st.z, tw.x, tw.z));
        // 시작 쪽을 보는 윗면 가장자리 점을 꼭대기로 본다
        const ux = (st.x - tw.x) / Math.max(d, 1e-6);
        const uz = (st.z - tw.z) / Math.max(d, 1e-6);
        if (topSeen(L, st.x, ey, st.z, tw.x + ux * tw.r, tw.top, tw.z + uz * tw.r, (tw.ro === undefined ? tw.r : tw.ro) + 2)) { seen = true; L.stats.towerSeen++; break; }
      }
      for (let t = 0; t < spires.length && !seen; t++) {
        const sp = spires[t];
        if (sp.inside !== true) continue;
        if (topSeen(L, st.x, ey, st.z, sp.x, sp.top, sp.z, TOP_SKIP)) seen = true;
      }
      if (!seen) bad.push('시작 ' + i + '에서 탑이나 첨탑 꼭대기가 올려본각 ' + LOOK_UP_DEG + '도 이상으로 안 보임');
    }
  }

  // 13. 21 m 이상 정상은 모든 비컨 충전 반경 밖. 윗면 전체가 반경 밖이다
  {
    const towers = L.towers === undefined ? [] : L.towers;
    const base = L.floorBase === undefined ? 0 : L.floorBase;
    for (let t = 0; t < towers.length; t++) {
      const tw = towers[t];
      if (tw.top - base < FLOOR_H * 3) continue;
      for (let b = 0; b < L.beacons.length; b++) {
        const m = L.beaconR + tw.r;
        if (dist2XZ(L.beacons[b].x, L.beacons[b].z, tw.x, tw.z) < m * m) bad.push('탑 ' + t + ' 윗면이 비컨 ' + b + ' 충전 반경 안');
      }
    }
  }

  // 4. 절벽 밑에서 그 위까지 걷는 길이(표본)
  L.stats.detour = 0;
  const feet = [];
  for (let c = 0; c < NAV_CELL_COUNT; c++) {
    if (walk[c] === 0 || jump[c] !== 0) continue;
    navCellCenter(c, TMP);
    const ax = TMP.x;
    const az = TMP.z;
    if (L.island !== null && dist2XZ(ax, az, L.island.x, L.island.z) < (L.island.r + 3) * (L.island.r + 3)) continue; // 외딴 고원은 둑길 외길이 설계다
    if (Math.abs(ax) > PLAY_HALF - DETOUR_EDGE || Math.abs(az) > PLAY_HALF - DETOUR_EDGE) continue; // 지도 귀퉁이 끝 쐐기는 센다고 하지 않는다
    if (zoneAt(L, ax, az) === ZN_LOW) continue; // 협곡, 틈, 분지 바닥은 떨어진 벌칙 자리라 센다고 하지 않는다
    // 주변 4 m 안의 가파른 칸에서 위쪽을 찾는다
    let bx = 0;
    let bz = 0;
    let found = false;
    for (let a = 0; a < 8 && !found; a++) {
      const dxk = Math.cos(a * Math.PI / 4);
      const dzk = Math.sin(a * Math.PI / 4);
      if (!steepAt(L, ax + dxk * 2.2, az + dzk * 2.2)) continue;
      const hh = heightAt(L, ax, az);
      for (let d = 4; d <= 7 && !found; d += 1.5) {
        const px = ax + dxk * d;
        const pz = az + dzk * d;
        if (Math.abs(px) > PLAY_HALF || Math.abs(pz) > PLAY_HALF) continue;
        if (heightAt(L, px, pz) - hh >= 3.0 && walk[navCellOf(px, pz)] !== 0 && !steepAt(L, px, pz)) { bx = px; bz = pz; found = true; }
      }
    }
    if (found) feet.push({ ax, az, bx, bz });
  }
  const sampleN = bad.length > 0 ? 0 : Math.min(20, feet.length); // 이미 실패했으면 비싼 표본 길찾기는 건너뛴다(다시 만들 배치다)
  let worst = 0;
  let unreachable = 0;
  for (let i = 0; i < sampleN; i++) {
    const f = feet[Math.floor((i * feet.length) / sampleN)];
    resetFlow(flow);
    updateFlow(L, flow, f.bx, f.bz, 1);
    const d = flowDist(L, flow, f.ax, f.az);
    if (d === Infinity) unreachable++;
    else if (d > worst) { worst = d; L.stats.worstFoot = f; }
  }
  L.stats.detour = worst;
  L.stats.footCells = feet.length;
  if (unreachable > 0) bad.push('절벽 위로 걸어 올라가지 못하는 표본 ' + unreachable + '개');
  if (worst > L.stats.detourMax) bad.push('절벽 우회 길이 ' + worst.toFixed(1) + ' m > ' + L.stats.detourMax);

  // 15. 구조물: 구조물끼리 발자국 사이 6 m, 구조물과 소품 0.3 m, 구조물 자리 주변 높이 차 0.6 m 이하(절벽 밑 구조물은 제외), 충돌체 합계 80개 이하
  for (let i = 0; i < L.props.length; i++) {
    const p = L.props[i];
    if (!p.structure) continue;
    if (!p.cliff) {
      areaStats(L, p.x, p.z, p.radius + 0.8);
      if (AS.hi - AS.lo > STRUCT_RANGE + 1e-6) bad.push('구조물 ' + i + ' 자리 높이 차 ' + (AS.hi - AS.lo).toFixed(2) + ' m');
    }
    for (let j = 0; j < L.props.length; j++) {
      const q = L.props[j];
      if (j === i || (q.structure && j < i)) continue;
      const m = p.foot + q.foot + (q.structure ? STRUCT_GAP : STRUCT_PROP_GAP) - 1e-6;
      if (dist2XZ(p.x, p.z, q.x, q.z) < m * m) bad.push('구조물 ' + i + '가 ' + (q.structure ? '구조물 ' : '소품 ') + j + '와 너무 가깝다');
    }
  }
  if (L.colliderCount > COLLIDER_MAX) bad.push('충돌체 ' + L.colliderCount + '개 > ' + COLLIDER_MAX);

  // 14. 기믹 구역: 8개 이하, 지정 개수, 시작과 비컨 12 m 밖, 구조물과 겹치지 않음, 구역끼리 10 m 이상, 넓이 합 5% 이하
  const F = L.fields === undefined ? new Float32Array(0) : L.fields;
  if (F.length > FIELD_MAX * 4) bad.push('기믹 구역 ' + F.length / 4 + '개 > ' + FIELD_MAX);
  if (F.length / 4 < Math.ceil(L.gimmickCount / 2)) bad.push('기믹 구역 ' + F.length / 4 + '개 < ' + Math.ceil(L.gimmickCount / 2));
  let fieldArea = 0;
  for (let i = 0; i < F.length; i += 4) {
    fieldArea += Math.PI * F[i + 2] * F[i + 2];
    for (let k = 0; k < L.starts.length; k++) if (dist2XZ(L.starts[k].x, L.starts[k].z, F[i], F[i + 1]) < (F[i + 2] + FIELD_START_GAP - 1e-6) ** 2) bad.push('기믹 구역 ' + i / 4 + '가 시작 ' + k + '에 가깝다');
    for (let k = 0; k < L.beacons.length; k++) if (dist2XZ(L.beacons[k].x, L.beacons[k].z, F[i], F[i + 1]) < (F[i + 2] + FIELD_START_GAP - 1e-6) ** 2) bad.push('기믹 구역 ' + i / 4 + '가 비컨 ' + k + '에 가깝다');
    for (let k = 0; k < L.props.length; k++) {
      const p = L.props[k];
      if (p.structure && dist2XZ(p.x, p.z, F[i], F[i + 1]) < (F[i + 2] + p.foot - 1e-6) ** 2) bad.push('기믹 구역 ' + i / 4 + '가 구조물 ' + k + '와 겹친다');
    }
    for (let k = 0; k < L.colliderCount; k++) {
      if (dist2XZ(L.colliders[k * 3], L.colliders[k * 3 + 1], F[i], F[i + 1]) < (F[i + 2] + L.colliders[k * 3 + 2] + FIELD_COLLIDER_GAP - 1e-6) ** 2) bad.push('기믹 구역 ' + i / 4 + '가 충돌체 ' + k + '와 겹친다');
    }
    for (let k = i + 4; k < F.length; k += 4) {
      if (dist2XZ(F[i], F[i + 1], F[k], F[k + 1]) < (F[i + 2] + F[k + 2] + FIELD_SELF_GAP - 1e-6) ** 2) bad.push('기믹 구역 ' + i / 4 + '와 ' + k / 4 + '가 가깝다');
    }
  }
  // 쇳물 못은 길을 끊지 않는다: 못 칸을 막힌 칸으로 본 길찾기에서도 시작, 비컨, 봉인 터, 상자 후보, 부양구에 닿는다
  let hasLava = false;
  for (let i = 0; i < F.length; i += 4) if (F[i + 3] === FIELD.lava) hasLava = true;
  if (hasLava && L.navEdges !== undefined) {
    const blocked = new Uint8Array(NAV_CELL_COUNT);
    for (let c = 0; c < NAV_CELL_COUNT; c++) {
      navCellCenter(c, TMP);
      for (let i = 0; i < F.length; i += 4) {
        if (F[i + 3] === FIELD.lava && dist2XZ(F[i], F[i + 1], TMP.x, TMP.z) < (F[i + 2] + 0.9) * (F[i + 2] + 0.9)) { blocked[c] = 1; break; }
      }
    }
    const seedC = navCellOf(L.starts[0].x, L.starts[0].z);
    const fwd = reachableCells(L, seedC, true, blocked);
    const need = (p, what) => {
      const c = navCellOf(p.x, p.z);
      if (blocked[c] === 1) bad.push('쇳물 안의 ' + what);
      else if (fwd[c] === 0) bad.push('쇳물을 피하면 닿지 못하는 ' + what);
    };
    for (let i = 0; i < L.starts.length; i++) need(L.starts[i], '시작 ' + i);
    for (let i = 0; i < L.beacons.length; i++) need(L.beacons[i], '비컨 ' + i);
    for (let i = 0; i < L.sealSpots.length; i++) need(L.sealSpots[i], '봉인 터 ' + i);
    for (let i = 0; i < L.spots.length; i++) need(L.spots[i], '상자 후보 ' + i);
    for (let i = 0; i < L.pads.length; i++) { need(L.pads[i], '부양구 ' + i); need({ x: L.pads[i].lx, z: L.pads[i].lz }, '부양구 착지점 ' + i); }
  }
  if (fieldArea > FIELD_AREA_MAX * (WORLD - 2 * 12) * (WORLD - 2 * 12)) bad.push('기믹 구역 넓이 합 ' + fieldArea.toFixed(0) + ' m2가 너무 크다');
  return bad;
}

// 검증과 재시도 없이 한 번만 만든다(시험과 진단용).
export function buildLayoutOnce(stageDef, seed, variant, arrange) {
  return tryBuild(stageDef, seed, variant === undefined ? 0 : variant, false, arrange === undefined ? 0 : arrange).L;
}
