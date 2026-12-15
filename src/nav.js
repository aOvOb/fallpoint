// 길찾기. 목표에서 퍼져 나간 거리 지도(흐름장)를 만든다. 순수 모듈. 지형 설계서 6.4, 7.4.
// 층: terrain 바로 아래. terrain.buildStageLayout이 buildNavWalk와 buildNavEdges를 부르므로 terrain을 import하지 않는다.
// 높이와 가파른 칸 조회는 Layout 자료(heights, steep)를 직접 읽는다.
// 길찾기 격자는 64 x 64칸(칸 2.5 m)이고, 높이 격자 2 x 2칸이 한 칸이다.
// 배치에 navEdges가 없으면(손으로 만든 평면 시험용 배치) 모든 함수가 평지처럼 동작한다.
// 연결 간선(부양구, 수직 설계 3장): layout.navLinks는 Uint16Array이고 항목 셋이 한 연결이다(출발 칸, 도착 칸, 비용).
// 연결 i는 layout.pads[i]와 짝이다. 위로만 가는 한 방향 연결이라 출발 칸의 거리만 줄인다.
import { PLAY_HALF, NAV_RES, NAV_REFRESH } from './constants.js';
import { segPointDist2 } from './mathx.js';

const N = NAV_RES;
const COUNT = N * N;
const N_SHIFT = Math.round(Math.log2(N)); // N은 2의 거듭제곱이라 나눗셈 대신 비트 연산을 쓴다(solve가 뜨겁다)
const N_MASK = N - 1;
const WORLD = 160;
const ORIGIN = -WORLD / 2;
const CELL = WORLD / N;           // 2.5
const INF = 65535;
const UNIT_M = 0.5;               // 비용 1단위가 몇 m인가(직선 한 칸 비용 5 = 2.5 m)
const EDGE_LIM = PLAY_HALF - 0.6; // 이 밖의 칸은 걷지 못한다
const SAMPLE_GAP = 0.625;
const DROP_OK = 0.5;              // 이만큼 낮아지는 길은 가파른 면이 있어도 내려갈 수 있다
const UPHILL_EPS = 0.02;
const PIT_DEPTH = 0.6;            // 내리막 간선 도중 지면이 도착 칸 높이보다 이만큼 넘게 낮으면 구덩이를 가로지르는 것이다
const STRAIGHT_STEP = 1.25;
const STRAIGHT_MAX = 12;
const STRAIGHT_BODY = 0.8;        // 직진 선이 소품 원기둥에서 이만큼(몸 반지름 + 여유) 더 떨어져야 한다
const NO_LINKS = new Uint16Array(0);
const BLOCK_PAD = 0.9;            // 소품 주변 이만큼은 길찾기가 피한다
// 8방향: 동, 남동, 남, 남서, 서, 북서, 북, 북동 (+x, +z 기준)
const DX = [1, 1, 0, -1, -1, -1, 0, 1];
const DZ = [0, 1, 1, 1, 0, -1, -1, -1];
const COST = [5, 7, 5, 7, 5, 7, 5, 7];

// ---------- 배치 조회 ----------

function groundAt(layout, x, z) {
  const n = layout.res;
  const cell = layout.cell;
  const half = (n * cell) / 2;
  let gx = (x + half) / cell;
  let gz = (z + half) / cell;
  gx = gx < 0 ? 0 : gx > n ? n : gx;
  gz = gz < 0 ? 0 : gz > n ? n : gz;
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
}

function steepIdx(layout, x, z) {
  const n = layout.res;
  const cell = layout.cell;
  const half = (n * cell) / 2;
  let ix = Math.floor((x + half) / cell);
  let iz = Math.floor((z + half) / cell);
  ix = ix < 0 ? 0 : ix > n - 1 ? n - 1 : ix;
  iz = iz < 0 ? 0 : iz > n - 1 ? n - 1 : iz;
  return iz * n + ix;
}

function cellX(c) { return ORIGIN + ((c % N) + 0.5) * CELL; }
function cellZ(c) { return ORIGIN + (Math.floor(c / N) + 0.5) * CELL; }

function cellOf(x, z) {
  let cx = Math.floor((x - ORIGIN) / CELL);
  let cz = Math.floor((z - ORIGIN) / CELL);
  cx = cx < 0 ? 0 : cx > N - 1 ? N - 1 : cx;
  cz = cz < 0 ? 0 : cz > N - 1 ? N - 1 : cz;
  return cz * N + cx;
}

// ---------- 배치 때 한 번 만드는 자료 ----------

function cellHasSteep(layout, c) {
  const r = layout.res;
  const per = r / N;
  const cx = c % N;
  const cz = Math.floor(c / N);
  for (let dz = 0; dz < per; dz++) {
    for (let dx = 0; dx < per; dx++) {
      if (layout.steep[(cz * per + dz) * r + cx * per + dx] !== 0) return true;
    }
  }
  return false;
}

// 칸이 걷는 칸인가: 범위 안, 중심 주변 높이 칸 4개가 모두 가파르지 않음, 소품 원기둥 밖.
export function buildNavWalk(layout) {
  const walk = new Uint8Array(COUNT);
  const steep = layout.steep;
  const r = layout.res;
  const per = r / N; // 한 길찾기 칸이 덮는 높이 칸 수(2)
  for (let c = 0; c < COUNT; c++) {
    const cx = c % N;
    const cz = Math.floor(c / N);
    const x = cellX(c);
    const z = cellZ(c);
    if (x < -EDGE_LIM || x > EDGE_LIM || z < -EDGE_LIM || z > EDGE_LIM) continue;
    let ok = 1;
    for (let dz = 0; dz < per && ok; dz++) {
      for (let dx = 0; dx < per; dx++) {
        if (steep[(cz * per + dz) * r + cx * per + dx] !== 0) { ok = 0; break; }
      }
    }
    walk[c] = ok;
  }
  const cols = layout.colliders;
  for (let i = 0; i < layout.colliderCount; i++) {
    const px = cols[i * 3];
    const pz = cols[i * 3 + 1];
    const rad = cols[i * 3 + 2] + BLOCK_PAD;
    const x0 = Math.max(0, Math.floor((px - rad - ORIGIN) / CELL));
    const x1 = Math.min(N - 1, Math.floor((px + rad - ORIGIN) / CELL));
    const z0 = Math.max(0, Math.floor((pz - rad - ORIGIN) / CELL));
    const z1 = Math.min(N - 1, Math.floor((pz + rad - ORIGIN) / CELL));
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const c = cz * N + cx;
        const dx = cellX(c) - px;
        const dz = cellZ(c) - pz;
        if (dx * dx + dz * dz < rad * rad) walk[c] = 0;
      }
    }
  }
  return walk;
}

// 칸마다 8방향 비트. 비트 k가 1이면 그 칸 중심에서 k방향 이웃 칸 중심으로 걸어갈 수 있다.
// 내리막(0.5 m 넘게 낮아짐)은 가파른 면이 있어도 통과하고, 그 밖에는 두 중심 사이 표본에 가파른 칸이 없어야 한다.
export function buildNavEdges(layout) {
  const edges = new Uint8Array(COUNT);
  const walk = layout.navWalk;
  for (let c = 0; c < COUNT; c++) {
    const cx = c % N;
    const cz = Math.floor(c / N);
    const ax = cellX(c);
    const az = cellZ(c);
    if (ax < -EDGE_LIM || ax > EDGE_LIM || az < -EDGE_LIM || az > EDGE_LIM) continue;
    const hA = groundAt(layout, ax, az);
    let bits = 0;
    for (let k = 0; k < 8; k++) {
      const nx = cx + DX[k];
      const nz = cz + DZ[k];
      if (nx < 0 || nx >= N || nz < 0 || nz >= N) continue;
      const b = nz * N + nx;
      const bx = cellX(b);
      const bz = cellZ(b);
      const hB = groundAt(layout, bx, bz);
      const len = Math.sqrt((bx - ax) * (bx - ax) + (bz - az) * (bz - az));
      const steps = Math.ceil(len / SAMPLE_GAP);
      let steepSeen = false;
      let lowest = hB;
      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        const sx = ax + (bx - ax) * t;
        const sz = az + (bz - az) * t;
        if (layout.steep[steepIdx(layout, sx, sz)] !== 0) {
          steepSeen = true;
          const hs = groundAt(layout, sx, sz);
          if (hs < lowest) lowest = hs;
        }
      }
      if (layout.steep[steepIdx(layout, bx, bz)] !== 0) steepSeen = true;
      if (steepSeen && !(hB < hA - DROP_OK)) continue;
      // 내리막 가파른 면을 지나는 간선은 중간에 도착 칸보다 깊이 패이면 안 된다(절벽 사이 구덩이를 가로지르면 떨어져 못 나온다)
      if (steepSeen && lowest < hB - PIT_DEPTH) continue;
      if (walk[b] === 0) {
        // 걷는 칸이 아닌 칸은 가파른 면을 품은 칸을 내리막으로 지나는 길로만 쓴다(절벽에서 뛰어내리는 길)
        if (!cellHasSteep(layout, b) || !(hB < hA - DROP_OK * 0.6)) continue;
      }
      bits |= 1 << k;
    }
    edges[c] = bits;
  }
  return edges;
}

// ---------- 흐름장 ----------

export function createFlow() {
  return {
    dist: new Uint16Array(COUNT),
    queue: new Uint16Array(COUNT),
    inq: new Uint8Array(COUNT),
    cell: -1,
    t: 0,
    edges: null,
  };
}

// 다음 updateFlow에서 반드시 다시 계산하게 한다(목표가 크게 바뀌었을 때).
export function resetFlow(flow) {
  flow.cell = -1;
  flow.edges = null;
}

function hasNav(layout) {
  return layout !== null && layout !== undefined && layout.navEdges !== undefined && layout.navEdges !== null;
}

// 목표 칸이 걷는 칸이 아니면 주변 3칸 안에서 가장 가까운 걷는 칸을 시작점으로 쓴다.
function seedCell(layout, c, x, z) {
  const walk = layout.navWalk;
  if (walk[c] !== 0) return c;
  const cx = c % N;
  const cz = Math.floor(c / N);
  let best = -1;
  let bestD = Infinity;
  for (let dz = -3; dz <= 3; dz++) {
    for (let dx = -3; dx <= 3; dx++) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nx >= N || nz < 0 || nz >= N) continue;
      const b = nz * N + nx;
      if (walk[b] === 0) continue;
      const ex = cellX(b) - x;
      const ez = cellZ(b) - z;
      const d = ex * ex + ez * ez;
      if (d < bestD) { bestD = d; best = b; }
    }
  }
  return best < 0 ? c : best;
}

function solve(layout, flow, seed) {
  const dist = flow.dist;
  const q = flow.queue;
  const inq = flow.inq;
  const edges = layout.navEdges;
  const links = layout.navLinks === undefined ? NO_LINKS : layout.navLinks;
  const linkLen = links.length;
  dist.fill(INF);
  inq.fill(0);
  let head = 0;
  let tail = 0;
  let size = 0;
  dist[seed] = 0;
  q[tail] = seed;
  tail = 1;
  size = 1;
  inq[seed] = 1;
  while (size > 0) {
    const u = q[head];
    head = head + 1 === COUNT ? 0 : head + 1;
    size--;
    inq[u] = 0;
    const du = dist[u];
    const ux = u & N_MASK;
    const uz = u >> N_SHIFT;
    // 도착 칸이 u인 연결의 출발 칸 거리를 줄인다
    for (let li = 0; li < linkLen; li += 3) {
      if (links[li + 1] !== u) continue;
      const from = links[li];
      const lnd = du + links[li + 2];
      if (lnd < dist[from]) {
        dist[from] = lnd;
        if (inq[from] === 0) {
          inq[from] = 1;
          q[tail] = from;
          tail = tail + 1 === COUNT ? 0 : tail + 1;
          size++;
        }
      }
    }
    for (let k = 0; k < 8; k++) {
      // u의 k방향 이웃 p가 u로 오는 간선(반대 방향 비트)을 가지고 있으면 p의 거리를 줄인다
      const px = ux + DX[k];
      const pz = uz + DZ[k];
      if (px < 0 || px >= N || pz < 0 || pz >= N) continue;
      const p = (pz << N_SHIFT) + px;
      if ((edges[p] & (1 << ((k + 4) & 7))) === 0) continue;
      const nd = du + COST[k];
      if (nd < dist[p]) {
        dist[p] = nd;
        if (inq[p] === 0) {
          inq[p] = 1;
          q[tail] = p;
          tail = tail + 1 === COUNT ? 0 : tail + 1;
          size++;
        }
      }
    }
  }
}

// (x, z) 칸이 바뀌었고 마지막 갱신에서 NAV_REFRESH가 지났을 때만 다시 계산한다.
export function updateFlow(layout, flow, x, z, dt) {
  // @hot
  if (!hasNav(layout)) return;
  flow.t += dt;
  const c = cellOf(x, z);
  if (flow.edges === layout.navEdges && flow.cell >= 0) {
    if (c === flow.cell || flow.t < NAV_REFRESH) return;
  }
  flow.edges = layout.navEdges;
  flow.cell = c;
  flow.t = 0;
  solve(layout, flow, seedCell(layout, c, x, z));
  // @endhot
}

// 흐름장 거리 지도에서 (x, z) 칸까지 걷는 길이(m). 닿지 못하면 Infinity. 흐름장이 없으면 0.
export function flowDist(layout, flow, x, z) {
  // @hot
  if (!hasNav(layout) || flow.cell < 0 || flow.edges !== layout.navEdges) return 0;
  const d = flow.dist[cellOf(x, z)];
  return d >= INF ? Infinity : d * UNIT_M;
  // @endhot
}

// 다음 칸 중심으로 가는 방향(단위 벡터)을 out에 쓴다. 이미 목표 칸이거나 길이 없으면 false.
// out.link는 연결 간선(부양구)을 타라는 뜻이면 연결 번호, 아니면 -1이다. 연결이 이웃 칸보다 가까우면 부양구 중심 쪽 방향을 준다.
export function flowDir(layout, flow, x, z, out) {
  // @hot
  out.link = -1;
  if (!hasNav(layout) || flow.cell < 0 || flow.edges !== layout.navEdges) return false;
  const c = cellOf(x, z);
  const dist = flow.dist;
  const here = dist[c];
  if (here === 0 || here >= INF) return false;
  const bits = layout.navEdges[c];
  const cx = c % N;
  const cz = Math.floor(c / N);
  let best = -1;
  let bestV = INF * 2;
  let bestK = 0;
  for (let k = 0; k < 8; k++) {
    if ((bits & (1 << k)) === 0) continue;
    const b = (cz + DZ[k]) * N + cx + DX[k];
    const v = dist[b] + COST[k];
    if (v < bestV) { bestV = v; best = b; bestK = k; }
  }
  // 이 칸에서 출발하는 연결이 걷는 길보다 가까우면 부양구 중심으로 간다
  const links = layout.navLinks;
  if (links !== undefined) {
    let li = -1;
    let lv = INF * 2;
    for (let i = 0; i < links.length; i += 3) {
      if (links[i] !== c) continue;
      const v = dist[links[i + 1]] + links[i + 2];
      if (v < lv) { lv = v; li = i / 3; }
    }
    if (li >= 0 && lv <= here && (best < 0 || lv < bestV)) {
      const pad = layout.pads[li];
      const px = pad.x - x;
      const pz = pad.z - z;
      const pl = Math.sqrt(px * px + pz * pz);
      out.x = pl > 1e-4 ? px / pl : 0;
      out.z = pl > 1e-4 ? pz / pl : 0;
      out.link = li;
      return true;
    }
  }
  if (best < 0 || dist[best] >= here) return false;
  // 대각선 이동이 걷지 못하는 칸의 모서리를 스치면, 걷는 쪽 직각 이웃 칸을 먼저 거친다
  if (DX[bestK] !== 0 && DZ[bestK] !== 0) {
    const ax = cz * N + cx + DX[bestK];
    const az = (cz + DZ[bestK]) * N + cx;
    const walk = layout.navWalk;
    // 거치는 칸이 지금 칸보다 멀면 되돌아가는 길이라 두 칸 사이를 왔다 갔다 한다. 그때는 대각선 그대로 간다.
    if (walk[ax] === 0 && walk[az] !== 0 && dist[az] < here) best = az;
    else if (walk[az] === 0 && walk[ax] !== 0 && dist[ax] < here) best = ax;
  }
  let dx = cellX(best) - x;
  let dz = cellZ(best) - z;
  // 이미 다음 칸 중심 가까이에 있으면 그 칸에서 한 칸 더 앞을 본다
  if (dx * dx + dz * dz < 0.36 && dist[best] > 0) {
    const bx = best % N;
    const bz = Math.floor(best / N);
    const bb = layout.navEdges[best];
    let b2 = -1;
    let v2 = INF * 2;
    for (let k = 0; k < 8; k++) {
      if ((bb & (1 << k)) === 0) continue;
      const n2 = (bz + DZ[k]) * N + bx + DX[k];
      const v = dist[n2] + COST[k];
      if (v < v2) { v2 = v; b2 = n2; }
    }
    if (b2 >= 0 && dist[b2] < dist[best]) {
      dx = cellX(b2) - x;
      dz = cellZ(b2) - z;
    }
  }
  const len = Math.sqrt(dx * dx + dz * dz) || 1;
  out.x = dx / len;
  out.z = dz / len;
  return true;
  // @endhot
}

// 직선으로 가다가 오르막 가파른 면을 만나는가. 1.25 m 간격으로 최대 12 m를 훑는다.
export function straightWalkable(layout, ax, az, bx, bz) {
  // @hot
  if (!hasNav(layout)) return true;
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.sqrt(dx * dx + dz * dz);
  if (len < 1e-6) return true;
  const reach = len < STRAIGHT_MAX ? len : STRAIGHT_MAX;
  const n = Math.ceil(reach / STRAIGHT_STEP);
  let prev = groundAt(layout, ax, az);
  for (let i = 1; i <= n; i++) {
    const t = (reach * i) / (n * len);
    const x = ax + dx * t;
    const z = az + dz * t;
    const h = groundAt(layout, x, z);
    if (layout.steep[steepIdx(layout, x, z)] !== 0 && h > prev + UPHILL_EPS) return false;
    prev = h;
  }
  // 소품 원기둥이 직진 선을 막으면 직진이 아니다. 막은 채 직진을 허용하면 소품에 밀려나며 흐름장 길과 번갈아 왕복한다.
  const cols = layout.colliders;
  const ex = ax + (dx / len) * reach;
  const ez = az + (dz / len) * reach;
  for (let i = 0; i < layout.colliderCount; i++) {
    const r = cols[i * 3 + 2] + STRAIGHT_BODY;
    if (segPointDist2(ax, az, ex, ez, cols[i * 3], cols[i * 3 + 1]) < r * r) return false;
  }
  return true;
  // @endhot
}

// (x, z)를 걷는 칸 안으로 옮겨 out에 쓴다. 이미 걷는 칸이면 그대로. 주변 4칸 안에 없으면 false.
export function nearestWalkable(layout, x, z, out) {
  // @hot
  out.x = x;
  out.z = z;
  if (!hasNav(layout)) return true;
  const walk = layout.navWalk;
  const c = cellOf(x, z);
  if (walk[c] !== 0) return true;
  const cx = c % N;
  const cz = Math.floor(c / N);
  let best = -1;
  let bestD = Infinity;
  for (let dz = -4; dz <= 4; dz++) {
    for (let dx = -4; dx <= 4; dx++) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nx >= N || nz < 0 || nz >= N) continue;
      const b = nz * N + nx;
      if (walk[b] === 0) continue;
      const ex = cellX(b) - x;
      const ez = cellZ(b) - z;
      const d = ex * ex + ez * ez;
      if (d < bestD) { bestD = d; best = b; }
    }
  }
  if (best < 0) return false;
  out.x = cellX(best);
  out.z = cellZ(best);
  return true;
  // @endhot
}

// 칸 중심 좌표 도우미(검증기와 시험이 쓴다)
export function navCellOf(x, z) { return cellOf(x, z); }
export function navCellCenter(c, out) {
  out.x = cellX(c);
  out.z = cellZ(c);
  return out;
}
export const NAV_CELL_COUNT = COUNT;
