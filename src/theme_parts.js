// 스테이지 구조물, 소품, 문, 탑 덧씌움의 부품 표. 순수 자료 모듈이다(THREE를 쓰지 않는다). 설계 STAGE_THEME_DESIGN 3.3, 3.4.
// world.js가 이 표를 읽어 bake()로 지오메트리 하나에 합치고, test/theme_parts.test.js가 같은 표로 겹침과 범위를 검사한다.
//
// 조립품 하나는 부품 목록이다. 길이는 모두 미터이고 조립품 지역 좌표(밑이 지면 높이 0, y가 위)를 쓴다.
// 부품: { shape, args, x, y, z, rx, ry, rz, color, shade }. color는 look.palette의 열쇠(a, b, accent, glow), shade는 밝기 배수다.
// 회전은 THREE 오일러 XYZ 순서와 같다(Rx x Ry x Rz).
//   box [너비, 높이, 깊이]            cyl [윗반경, 아랫반경, 높이, 변 수]   cone [반경, 높이, 변 수]
//   oct, ico, dodeca [sx, sy, sz]     반지름 1인 도형을 축마다 늘린 크기      torus [큰 반경, 관 반경, 관 변 수, 고리 변 수, 호(라디안)]
//   hemi [반경, 변 수, 높이 배율]     위쪽 반구                              plane [너비, 높이]
import { heightAt } from './terrain.js';
import { createRng } from './rng.js';

const PI = Math.PI;

export const STRUCT_SINK = 1.0;     // 밑동 부품이 지면 아래로 내려가는 깊이(구조물과 서는 소품)
export const NEAR_LOW = 3;          // 이 높이 아래 부품의 가로 범위는 충돌 반경 안
export const NEAR_HIGH = 5.5;       // 이 높이 위는 충돌 반경 x HIGH_SCALE까지
export const HIGH_SCALE = 1.6;
export const COPLANAR_EPS = 0.05;   // 같은 평면으로 보는 거리. 부품 면은 이보다 더 파고들거나 더 떨어진다
export const DOOR_CLEAR = 5.5;      // 문 가운데 통로 위 부품 밑면 높이(terrain의 ARCH_CLEAR와 같다)
export const DOOR_PILLAR = 0.8;     // 문 기둥 충돌 반지름(terrain의 ARCH_PILLAR와 같다)
export const DOOR_DEPTH = 0.92;     // 문 부품이 차지할 수 있는 깊이 반폭(기둥 + ARCH_OVER)
export const TRI_STRUCT = 300;      // 구조물 한 종류의 삼각형 상한
export const TRI_PROP = 60;         // 소품 한 종류의 삼각형 상한

// 종류별 그리기 성질. glow는 발광 공용 재질(Basic)로 그리고 면 밝기를 색에 미리 굽는다.
// flat은 지면에 눕는 그림이라 밑동 깊이 규칙에서 빠진다. lift는 지면에서 띄우는 높이, tilt는 선 방향 경사에 맞춰 눕힌다.
export const KIND_INFO = {
  crystalA: { glow: true }, crystalB: { glow: true }, crystalCluster: { glow: true },
  glowShroom: { glow: true }, crystalSprout: { glow: true },
  glowLine: { glow: true, flat: true, lift: 0.12, tilt: true },
  emberCrack: { glow: true, flat: true, lift: 0.12, tilt: true },
  platform: { flat: true },
  snowMound: { flat: false }, // 얼음 닻터 소품은 모두 서는 물체다
};

const P = (shape, args, o) => ({ shape, args, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, color: 'a', shade: 1, ...o });

// ---------- 구조물과 소품 ----------

export const PARTS = {
  // 재의 평원
  ringShard: (r, h) => [
    P('cyl', [r * 0.37, r * 0.76, 3.4, 5], { y: 0.6, rz: 0.25, color: 'a' }),
    P('torus', [r * 0.7, r * 0.23, 5, 12, PI * 1.52], { y: h * 0.52, rx: 0.54, rz: 0.35, color: 'b' }),
    P('torus', [r * 0.78, r * 0.06, 4, 12, PI * 1.45], { y: h * 0.54, rx: 0.54, rz: 0.39, color: 'accent' }),
    P('ico', [r * 0.49, r * 0.27, r * 0.49], { x: r * 0.44, y: r * 0.18, z: r * 0.2, rz: -0.2, color: 'a', shade: 1.2 }),
  ],
  drillTower: (r, h) => [
    P('cyl', [0.9, 1.6, h + 0.5, 4], { y: h * 0.415, ry: PI / 4, color: 'a' }),
    P('cyl', [1.45, 1.45, 0.3, 4], { y: 3.0, ry: PI / 4, color: 'accent' }),
    P('box', [1.5, 0.3, 1.5], { y: h * 0.945, color: 'b' }),
    P('box', [3.0, 0.35, 0.35], { x: 0.9, y: h * 0.9, rz: 0.25, color: 'b' }),
    P('box', [0.08, 1.2, 0.08], { x: 2.3, y: h * 0.87, color: 'a' }),
    P('cyl', [0.3, 0.3, 2.2, 8], { x: 2.3, y: h * 0.71, color: 'accent' }),
  ],
  cairn: (r, h) => [
    P('dodeca', [r * 0.92, 1.1, r * 0.84], { color: 'a' }),
    P('dodeca', [r * 0.64, 0.8, r * 0.6], { x: 0.1, y: 1.4, z: -0.1, ry: 0.6, color: 'b', shade: 0.85 }),
    P('dodeca', [r * 0.4, 0.6, r * 0.4], { x: -0.1, y: 2.3, ry: 1.3, color: 'a', shade: 1.25 }),
  ],
  deadTree: (r, h) => [
    P('cyl', [r * 0.32, r * 1.05, h + 1.0, 5], { y: (h - 1.0) * 0.5, color: 'a' }),
    P('cone', [r * 0.3, h * 0.5, 3], { x: r * 0.7, y: h * 0.68, rz: -0.9, color: 'a', shade: 1.15 }),
    P('cone', [r * 0.24, h * 0.4, 3], { x: -r * 0.55, y: h * 0.8, z: r * 0.2, rx: 0.3, rz: 0.8, color: 'a', shade: 0.9 }),
    P('cone', [r * 0.2, h * 0.27, 3], { y: h * 0.43, z: -r * 0.54, rx: -1.1, color: 'b', shade: 0.8 }),
  ],
  ashMound: (r, h) => [
    P('hemi', [r, 8, h / r], { color: 'a', shade: 1.1 }),
    P('cyl', [r * 0.85, r * 0.9, 1.2, 6], { y: -0.4, color: 'a', shade: 0.95 }),
  ],
  stake: (r, h) => [
    P('box', [0.12, h * 0.95 + 1.0, 0.12], { y: (h * 0.95 - 1.0) * 0.5, color: 'a', shade: 1.1 }),
    P('cone', [0.32, 0.7, 3], { x: 0.45, y: h * 0.78, rz: -PI / 2, color: 'accent' }),
  ],

  // 유리 숲
  crystalCluster: (r, h) => [
    P('oct', [r * 0.37, 6.1, r * 0.37], { y: 4.9, ry: 0.4, rz: 0.05, color: 'b' }),
    P('oct', [r * 0.27, 4.0, r * 0.27], { x: r * 0.5, y: 3.0, z: r * 0.17, rz: -0.3, color: 'accent' }),
    P('oct', [r * 0.23, 3.0, r * 0.23], { x: -r * 0.43, y: 2.0, z: -r * 0.23, rz: 0.35, color: 'b', shade: 0.9 }),
  ],
  glassTree: (r, h) => [
    P('cyl', [0.35, 0.7, h + 1.0, 6], { y: (h - 1.0) * 0.5, color: 'a', shade: 1.1 }),
    P('oct', [1.5, 0.8, 1.5], { x: 0.9, y: h * 0.8, ry: 0.4, color: 'b', shade: 1.2 }),
    P('oct', [1.3, 0.75, 1.3], { x: -0.7, y: h * 0.92, z: 0.8, ry: 1.1, color: 'accent', shade: 1.2 }),
    P('oct', [1.2, 0.7, 1.2], { x: -0.4, y: h * 0.7, z: -0.9, ry: 0.2, color: 'b', shade: 1.0 }),
  ],
  rockStep: (r, h) => [
    P('dodeca', [r, h * 0.65, r], { y: h * 0.31, ry: 0.3, color: 'a' }),
    P('dodeca', [r * 0.72, h * 0.4, r * 0.63], { x: r * 0.19, y: h * 0.68, z: -r * 0.15, ry: 0.9, rz: 0.22, color: 'a', shade: 1.32 }),
  ],
  crystalA: (r, h) => [
    P('oct', [r, (h + 1) * 0.5, r], { y: (h - 1) * 0.5, ry: 0.4, color: 'b' }),
    P('oct', [r * 0.42, h * 0.22, r * 0.42], { x: r * 0.4, y: h * 0.2, z: r * 0.1, rz: -0.3, color: 'b', shade: 0.85 }),
    P('oct', [r * 0.38, h * 0.17, r * 0.38], { x: -r * 0.4, y: h * 0.16, z: -r * 0.2, rz: 0.35, color: 'b', shade: 1.1 }),
  ],
  crystalB: (r, h) => [
    P('oct', [r, (h + 1) * 0.5, r], { y: (h - 1) * 0.5, ry: 0.4, color: 'accent' }),
    P('oct', [r * 0.42, h * 0.22, r * 0.42], { x: r * 0.4, y: h * 0.2, z: r * 0.1, rz: -0.3, color: 'accent', shade: 0.85 }),
    P('oct', [r * 0.38, h * 0.17, r * 0.38], { x: -r * 0.4, y: h * 0.16, z: -r * 0.2, rz: 0.35, color: 'accent', shade: 1.1 }),
  ],
  glowShroom: (r, h) => [
    P('cyl', [0.12, 0.16, 2.0, 6], { y: 0, color: 'a', shade: 1.2 }),
    P('cone', [r * 1.0, 0.45, 8], { y: 1.15, color: 'glow' }),
  ],
  crystalSprout: (r, h) => [
    P('oct', [0.2, 0.9, 0.2], { y: -0.1, color: 'b' }),
    P('oct', [0.14, 0.55, 0.14], { x: 0.22, y: 0.0, rz: -0.4, color: 'accent' }),
    P('oct', [0.13, 0.5, 0.13], { x: -0.2, z: 0.15, y: -0.1, rz: 0.4, color: 'glow', shade: 0.9 }),
  ],

  // 얼음 닻터
  anchorBig: (r, h) => [
    P('cyl', [0.5, 0.65, h + 1.0, 6], { x: -0.4, y: (h - 1.0) * 0.5, rz: 0.12, color: 'a' }),
    P('torus', [1.3, 0.3, 5, 10, PI * 1.15], { x: 0.3, y: h - 0.5, rz: PI * 0.92, color: 'b' }),
    P('torus', [0.45, 0.16, 4, 8, PI * 2], { x: -1.1, y: h + 0.4, color: 'accent' }),
    P('box', [0.5, 0.25, 2.2], { x: -0.4, y: h * 0.6, color: 'b' }),
  ],
  hullRibs: (r, h) => {
    const out = [];
    for (let k = 0; k < 4; k++) {
      out.push(P('box', [0.35, h + 2.0, 0.2], { x: k % 2 ? 0.45 : -0.45, y: (h - 2.0) * 0.5, z: -1.5 + k, rz: k % 2 ? -0.16 : 0.16, color: k % 2 ? 'a' : 'b' }));
    }
    out.push(P('cyl', [0.18, 0.18, 4.4, 6], { y: h * 0.86, rx: PI / 2, color: 'accent' }));
    return out;
  },
  chainPost: (r, h) => {
    const out = [P('cyl', [0.18, 0.2, h + 1.0, 5], { y: (h - 1.0) * 0.5, color: 'a', shade: 0.8 })];
    for (let k = 0; k < 6; k++) out.push(P('oct', [0.7, 0.45, 0.7], { y: 0.4 + k * 1.2, ry: k * 0.6, color: k % 2 ? 'a' : 'b', shade: 1.1 }));
    return out;
  },
  iceBlock: (r, h) => [
    P('cyl', [r * 0.4, r * 0.45, 3.6, 6], { x: -r * 0.3, y: 0.8, rz: 0.12, color: 'b' }),
    P('cyl', [r * 0.36, r * 0.4, 3.0, 6], { x: r * 0.45, y: 0.5, z: r * 0.2, rz: -0.2, ry: 0.5, color: 'b', shade: 1.15 }),
    P('cyl', [r * 0.3, r * 0.34, 2.4, 6], { x: 0.0, y: 0.2, z: -r * 0.5, rx: 0.2, color: 'a', shade: 1.2 }),
  ],
  snowMound: (r, h) => [
    P('hemi', [r, 8, h / r], { color: 'b', shade: 1.15 }),
    P('cyl', [r * 0.85, r * 0.9, 1.2, 6], { y: -0.4, color: 'b', shade: 1.05 }),
  ],
  icicle: (r, h) => [
    P('cone', [0.3, h + 1.0, 5], { x: -0.1, y: h * 0.5 - 0.5, color: 'b', shade: 1.2 }),
    P('cone', [0.22, h * 0.6 + 1.0, 5], { x: 0.22, y: h * 0.3 - 0.5, z: 0.1, color: 'b', shade: 0.9 }),
  ],
  buoy: (r, h) => [
    P('cyl', [0.1, 0.1, 2.3, 5], { y: 0.15, color: 'a', shade: 0.8 }),
    P('ico', [0.62, 0.62, 0.62], { y: 0.9, color: 'b', shade: 1.15 }),
    P('cone', [0.4, 0.8, 5], { y: 1.75, color: 'accent' }),
  ],

  // 역풍 절벽
  windVane: (r, h) => {
    const out = [P('cyl', [0.35, 0.85, h + 1.0, 4], { y: (h - 1.0) * 0.5, ry: PI / 4, color: 'a' })];
    for (let k = 0; k < 4; k++) {
      const a = k * PI / 2 + 0.3;
      out.push(P('box', [2.0, 0.08, 0.7], { x: Math.cos(a) * 1.2, y: h - 0.2 + (k % 2) * 0.3, z: -Math.sin(a) * 1.2, ry: a, rz: 0.3, color: k % 2 ? 'b' : 'accent' }));
    }
    out.push(P('cyl', [0.18, 0.18, 0.6, 5], { y: h + 0.1, color: 'b' }));
    return out;
  },
  leanStones: (r, h) => [
    P('box', [1.6, h + 1.0, 0.5], { x: -0.9, y: (h - 1.0) * 0.5, rz: -0.16, color: 'a' }),
    P('box', [1.6, h + 1.0, 0.5], { x: 0.9, y: (h - 1.0) * 0.5 + 0.05, z: 0.1, rz: 0.16, color: 'b', shade: 0.9 }),
  ],
  flagPole: (r, h) => [
    P('cyl', [0.12, 0.17, h + 1.0, 5], { y: (h - 1.0) * 0.5, color: 'a' }),
    P('box', [1.1, 0.7, 0.05], { x: 0.65, y: h - 0.5, color: 'accent' }),
    P('box', [1.1, 0.7, 0.05], { x: 0.65, y: h - 1.5, z: 0.1, color: 'b' }),
    P('box', [1.1, 0.7, 0.05], { x: 0.65, y: h - 2.5, z: 0.2, color: 'accent', shade: 0.9 }),
  ],
  whiteRocks: (r, h) => [
    P('dodeca', [r * 0.8, h * 0.6, r * 0.75], { y: h * 0.1, ry: 0.5, color: 'b' }),
    P('dodeca', [r * 0.5, h * 0.5, r * 0.45], { x: r * 0.45, y: h * 0.0, z: r * 0.25, ry: 1.1, color: 'a', shade: 1.1 }),
    P('dodeca', [r * 0.4, h * 0.4, r * 0.4], { x: -r * 0.4, y: -h * 0.1, z: -r * 0.3, ry: 0.2, color: 'b', shade: 0.9 }),
  ],
  grassTuft: (r, h) => [
    P('cone', [0.2, h + 1.0, 5], { x: 0.0, y: h * 0.5 - 0.5, color: 'accent' }),
    P('cone', [0.16, h * 0.8 + 1.4, 5], { x: 0.2, y: h * 0.4 - 0.6, rz: -0.35, color: 'accent', shade: 1.15 }),
    P('cone', [0.16, h * 0.8 + 1.4, 5], { x: -0.2, y: h * 0.4 - 0.6, rz: 0.35, color: 'accent', shade: 0.85 }),
  ],
  wildflower: (r, h) => [
    P('cyl', [0.03, 0.04, h + 1.0, 4], { y: (h - 1.0) * 0.5, color: 'accent', shade: 0.9 }),
    P('ico', [0.17, 0.17, 0.17], { y: h, color: 'glow' }),
  ],
  totem: (r, h) => [
    P('cyl', [0.07, 0.1, h + 1.0, 5], { y: (h - 1.0) * 0.5, color: 'a' }),
    P('cone', [0.26, 0.6, 3], { x: 0.22, y: h, rz: -PI / 2, color: 'accent' }),
  ],

  // 쇳물 가마
  chimney: (r, h) => [
    P('cyl', [r * 0.38, r * 0.62, h + 1.0, 8], { y: (h - 1.0) * 0.5, ry: PI / 8, color: 'a' }),
    P('cyl', [r * 0.68, r * 0.68, 0.35, 8], { y: h * 0.45, ry: PI / 8, color: 'accent' }),
    P('cyl', [r * 0.5, r * 0.4, 0.5, 8], { y: h + 0.1, ry: PI / 8, color: 'b' }),
  ],
  crucible: (r, h) => [
    P('hemi', [r * 0.85, 8, 0.8], { y: 0.1, rz: 0.22, color: 'a' }),
    P('cyl', [r * 0.9, r * 0.85, 1.4, 8], { y: -0.5, color: 'a', shade: 0.95 }),
    P('box', [r * 0.5, 0.25, 0.9], { x: r * 0.6, y: 0.2, rz: -0.12, color: 'accent' }),
  ],
  basaltColumns: (r, h) => [
    P('cyl', [0.7, 0.75, h + 1.0, 6], { x: 0.0, y: (h - 1.0) * 0.5, color: 'a' }),
    P('cyl', [0.65, 0.7, h * 0.7 + 1.0, 6], { x: 1.2, y: (h * 0.7 - 1.0) * 0.5, z: 0.4, color: 'b', shade: 0.9 }),
    P('cyl', [0.6, 0.65, h * 0.45 + 1.0, 6], { x: -1.1, y: (h * 0.45 - 1.0) * 0.5, z: 0.6, color: 'a', shade: 1.15 }),
    P('cyl', [0.6, 0.65, h * 0.85 + 1.0, 6], { x: 0.3, y: (h * 0.85 - 1.0) * 0.5, z: -1.2, color: 'b', shade: 1.1 }),
    P('cyl', [0.55, 0.6, h * 0.35 + 1.0, 6], { x: -0.5, y: (h * 0.35 - 1.0) * 0.5, z: -1.1, color: 'a', shade: 0.85 }),
  ],
  crane: (r, h) => [
    P('box', [0.8, h + 1.0, 0.8], { y: (h - 1.0) * 0.5, color: 'a' }),
    P('box', [4.2, 0.4, 0.5], { x: 1.5, y: h - 0.3, rz: -0.22, color: 'b' }),
    P('cyl', [0.04, 0.04, 2.6, 4], { x: 3.4, y: h - 1.7, color: 'accent' }),
    P('box', [0.5, 0.3, 0.5], { x: 3.4, y: h - 3.1, color: 'accent' }),
  ],
  slagDrop: (r, h) => [
    P('hemi', [r, 8, h / r], { color: 'a', shade: 0.9 }),
    P('cyl', [r * 0.85, r * 0.9, 1.2, 6], { y: -0.4, color: 'a', shade: 0.85 }),
  ],
  emberCrack: (r, h) => [
    P('box', [r * 2, 0.12 + h, 7], { color: 'glow' }),
  ],
  moldFrame: (r, h) => [
    P('box', [1.7, 0.35, 1.3], { y: 0.2, color: 'a' }),
    P('box', [1.1, 0.3, 0.7], { y: 0.45, color: 'b' }),
    P('box', [0.3, 1.8, 0.3], { x: 0.6, y: -0.2, z: 0.6, color: 'a', shade: 0.9 }),
  ],
  tongs: (r, h) => [
    P('box', [0.1, h + 1.4, 0.1], { x: -0.12, y: (h - 1.4) * 0.5, rz: 0.12, color: 'b' }),
    P('box', [0.1, h + 1.4, 0.1], { x: 0.14, y: (h - 1.4) * 0.5, rz: -0.12, color: 'a', shade: 0.9 }),
  ],

  // 가라앉은 정거장
  coolTank: (r, h) => [
    P('cyl', [r * 0.9, r * 0.9, h + 1.0, 10], { y: (h - 1.0) * 0.5 - 0.05, color: 'a' }),
    P('hemi', [r * 0.9, 10, 0.6], { y: h - 0.15, color: 'b' }),
    P('cyl', [r * 0.95, r * 0.95, 0.35, 10], { y: h * 0.5, color: 'accent' }),
    P('cyl', [r * 0.95, r * 0.95, 0.35, 10], { y: h * 0.15, color: 'accent' }),
    P('box', [0.15, h + 0.8, 0.5], { x: r * 0.92, y: (h - 1.0) * 0.5 + 0.2, color: 'b' }),
  ],
  pipeWreck: (r, h) => [
    P('cyl', [1.1, 1.1, r * 1.8, 8], { y: 0.1, rz: PI / 2 + 0.12, color: 'a' }),
    P('torus', [1.25, 0.18, 4, 10, PI * 2], { x: -r * 0.48, y: -0.04, ry: PI / 2, color: 'b' }),
    P('torus', [1.25, 0.18, 4, 10, PI * 2], { x: r * 0.48, y: 0.24, ry: PI / 2, color: 'accent' }),
  ],
  antennaTower: (r, h) => [
    P('box', [2.0, 0.3, 2.0], { y: -0.7, color: 'b', shade: 0.8 }),
    P('box', [0.35, 7.0, 0.35], { y: 2.5, color: 'a' }),
    P('box', [0.3, 4.0, 0.3], { x: 0.9, y: 7.5, rz: -0.45, color: 'a', shade: 1.15 }),
    P('box', [0.2, 4.5, 0.2], { x: -0.9, y: 1.6, rz: -0.5, color: 'b' }),
    P('hemi', [1.2, 10, 0.5], { x: 1.8, y: 9.1, rx: -0.5, rz: -0.9, color: 'accent' }),
  ],
  platform: (r, h) => [
    P('box', [r * 2, h + 2, r * 2], { y: (h - 2) * 0.5, color: 'a' }),
    P('box', [r * 1.7, 0.25, r * 1.7], { y: h + 0.025, color: 'a', shade: 1.35 }),
    P('box', [r * 0.5, 0.5, r * 0.5], { x: r * 0.55, y: h + 0.3, z: -r * 0.5, color: 'a', shade: 0.8 }),
  ],
  glowLine: (r, h) => [
    P('box', [r * 2, 0.12 + h, 7], { color: 'glow' }),
  ],
  cargoStack: (r, h) => [
    P('box', [1.3, 2.6, 1.3], { x: -0.4, y: 0.3, z: 0.2, color: 'a' }),
    P('box', [1.1, 2.2, 1.1], { x: 0.45, y: 0.1, z: -0.1, ry: 0.3, color: 'b' }),
    P('box', [0.9, 0.8, 0.9], { x: -0.4, y: 1.9, z: 0.2, color: 'accent', shade: 0.9 }),
  ],
  wirePost: (r, h) => [
    P('cyl', [0.08, 0.12, h + 1.0, 6], { y: (h - 1.0) * 0.5, color: 'a', shade: 1.2 }),
    P('box', [0.8, 0.1, 0.1], { y: h * 0.86, color: 'b' }),
    P('box', [0.03, 0.8, 0.03], { x: 0.5, y: h * 0.68, rz: 0.3, color: 'accent' }),
  ],
};

// ---------- 문(아치를 대신하는 그림) ----------
// 문 지역 좌표: x는 통로 폭 방향, z는 통로 방향(깊이), 원점은 통로 가운데 바닥. 기둥 충돌 원은 x = +-span, 반지름 DOOR_PILLAR다.
// 가운데 통로(|x| < span - DOOR_PILLAR) 위의 부품은 밑면이 DOOR_CLEAR 이상이고, 부품은 깊이 DOOR_DEPTH 안에 든다.
export const DOORS = {
  // 고리 갈비 문: 두 기둥 위에 반원 토러스를 얹은 문
  ribDoor: (span) => [
    P('cyl', [DOOR_PILLAR, DOOR_PILLAR, 7.3, 8], { x: -span, y: 2.65, color: 'a' }),
    P('cyl', [DOOR_PILLAR, DOOR_PILLAR, 7.3, 8], { x: span, y: 2.65, color: 'a' }),
    P('torus', [span, DOOR_PILLAR, 6, 14, PI], { y: 6.0, color: 'b' }),
    P('cone', [0.5, 1.2, 5], { y: 6.0 + span + 0.9, color: 'accent' }),
  ],
  // 수정 문: 곧은 수정 기둥 위에서 기운 수정 두 개가 맞닿는 문
  crystalDoor: (span) => {
    const tilt = Math.atan2(span, 5.5);
    const len = Math.hypot(span, 5.5) * 0.5 + 0.4;
    const out = [];
    for (let s = -1; s <= 1; s += 2) {
      out.push(P('oct', [0.75, 4.0, 0.75], { x: s * span, y: 3.0, ry: 0.5, color: 'b' }));
      out.push(P('oct', [0.7, len, 0.7], { x: s * span * 0.5, y: 6.5 + 2.75, rz: s * tilt, color: s < 0 ? 'accent' : 'b' }));
    }
    out.push(P('oct', [0.35, 0.6, 0.35], { y: 12.4, color: 'glow' }));
    return out;
  },
};

// ---------- 탑 덧씌움 ----------
// 걷는 탑 윗면 가장자리 안쪽 띠에 얹는 그림 전용 장식. 충돌이 없다. 지역 좌표의 z가 탑 바깥쪽이다.
export const OVERLAYS = {
  stoneRim: () => [
    P('box', [0.5, 1.2, 0.5], { x: -0.6, y: 0.3, color: 'a' }),
    P('box', [0.45, 0.9, 0.45], { x: 0.5, y: 0.15, ry: 0.4, color: 'b' }),
  ],
  iceRim: () => [
    P('box', [1.6, 0.8, 0.5], { y: 0.15, color: 'b', shade: 1.1 }),
    P('ico', [0.45, 0.4, 0.45], { x: 0.4, y: 0.7, ry: 0.5, color: 'a' }),
  ],
  ringRubble: () => [
    P('box', [2.0, 1.0, 0.6], { y: 0.2, color: 'a' }),
    P('ico', [0.5, 0.4, 0.5], { x: 0.3, y: 0.85, ry: 0.5, color: 'b', shade: 1.1 }),
  ],
  crystalRim: () => [
    P('oct', [0.4, 1.4, 0.4], { y: 0.6, ry: 0.4, color: 'b' }),
    P('oct', [0.3, 0.9, 0.3], { x: 0.7, y: 0.3, rz: -0.3, color: 'accent' }),
  ],
  controlRim: () => [
    P('box', [3.4, 0.9, 0.5], { y: 0.25, color: 'a' }),
    P('box', [3.0, 0.18, 0.14], { y: 0.45, z: 0.25, color: 'glow', shade: 1.5 }),
  ],
  controlAntenna: () => [
    P('box', [0.12, 3.0, 0.12], { y: 0.5, color: 'b' }),
    P('box', [0.8, 0.1, 0.3], { y: 1.7, color: 'b' }),
  ],
};

export function partsFor(kind, r, h) {
  const make = PARTS[kind];
  return make === undefined ? null : make(r, h);
}

// ---------- 기하 도우미(시험과 덧씌움 배치가 쓴다) ----------

// 부품 하나가 차지하는 표본 점(조립품 지역 좌표). 회전과 이동을 적용한다.
export function partPoints(p) {
  const pts = [];
  const a = p.args;
  if (p.shape === 'box') {
    for (let i = 0; i < 8; i++) pts.push([(i & 1 ? 1 : -1) * a[0] / 2, (i & 2 ? 1 : -1) * a[1] / 2, (i & 4 ? 1 : -1) * a[2] / 2]);
  } else if (p.shape === 'cyl' || p.shape === 'cone') {
    const rt = p.shape === 'cone' ? 0 : a[0];
    const rb = p.shape === 'cone' ? a[0] : a[1];
    const hh = (p.shape === 'cone' ? a[1] : a[2]) / 2;
    const n = p.shape === 'cone' ? a[2] : a[3];
    for (let k = 0; k < n; k++) {
      const t = (k / n) * PI * 2;
      pts.push([rt * Math.sin(t), hh, rt * Math.cos(t)], [rb * Math.sin(t), -hh, rb * Math.cos(t)]);
    }
  } else if (p.shape === 'oct' || p.shape === 'ico' || p.shape === 'dodeca') {
    pts.push([a[0], 0, 0], [-a[0], 0, 0], [0, a[1], 0], [0, -a[1], 0], [0, 0, a[2]], [0, 0, -a[2]]);
  } else if (p.shape === 'torus') {
    const [R, tube, rs, ts, arc] = a;
    for (let i = 0; i <= ts; i++) {
      const u = (i / ts) * arc;
      for (let j = 0; j < rs; j++) {
        const v = (j / rs) * PI * 2;
        pts.push([(R + tube * Math.cos(v)) * Math.cos(u), (R + tube * Math.cos(v)) * Math.sin(u), tube * Math.sin(v)]);
      }
    }
  } else if (p.shape === 'hemi') {
    const [r, n, ys] = a;
    for (let k = 0; k < n; k++) {
      const t = (k / n) * PI * 2;
      pts.push([r * Math.cos(t), 0, r * Math.sin(t)], [r * 0.71 * Math.cos(t), r * 0.71 * ys, r * 0.71 * Math.sin(t)]);
    }
    pts.push([0, r * ys, 0]);
  } else if (p.shape === 'plane') {
    pts.push([a[0] / 2, a[1] / 2, 0], [-a[0] / 2, a[1] / 2, 0], [a[0] / 2, -a[1] / 2, 0], [-a[0] / 2, -a[1] / 2, 0]);
  }
  const cx = Math.cos(p.rx); const sx = Math.sin(p.rx);
  const cy = Math.cos(p.ry); const sy = Math.sin(p.ry);
  const cz = Math.cos(p.rz); const sz = Math.sin(p.rz);
  for (let i = 0; i < pts.length; i++) {
    let [x, y, z] = pts[i];
    // Rz, Ry, Rx 순서로 돌린다(오일러 XYZ의 행렬 곱 Rx x Ry x Rz)
    [x, y] = [x * cz - y * sz, x * sz + y * cz];
    [x, z] = [x * cy + z * sy, -x * sy + z * cy];
    [y, z] = [y * cx - z * sx, y * sx + z * cx];
    pts[i] = [x + p.x, y + p.y, z + p.z];
  }
  return pts;
}

// 부품 하나의 삼각형 수(THREE 기본 지오메트리의 분할 수를 따른다)
export function partTriangles(p) {
  const a = p.args;
  switch (p.shape) {
    case 'box': return 12;
    case 'cyl': return a[3] * 4;
    case 'cone': return a[2] * 3;
    case 'oct': return 8;
    case 'ico': return 20;
    case 'dodeca': return 36;
    case 'torus': return a[2] * a[3] * 2;
    case 'hemi': return a[1] * Math.max(1, a[1] >> 2) * 2;
    case 'plane': return 2;
    default: return 0;
  }
}

export function triangleCount(parts) {
  let n = 0;
  for (let i = 0; i < parts.length; i++) n += partTriangles(parts[i]);
  return n;
}

// 회전이 없는 상자의 축 정렬 범위. 회전이 있으면 null.
export function boxRange(p) {
  if (p.shape !== 'box' || p.rx !== 0 || p.ry !== 0 || p.rz !== 0) return null;
  return {
    x: [p.x - p.args[0] / 2, p.x + p.args[0] / 2],
    y: [p.y - p.args[1] / 2, p.y + p.args[1] / 2],
    z: [p.z - p.args[2] / 2, p.z + p.args[2] / 2],
  };
}

// 회전 없는 상자 사이에서 같은 평면에 놓인 면(거리 eps 미만이고 면이 겹침)을 찾는다. 문제 설명 문자열 목록.
export function coplanarFaces(parts, eps) {
  const lim = eps === undefined ? COPLANAR_EPS : eps;
  const bad = [];
  const rs = parts.map(boxRange);
  const ov = (a, b) => Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > 1e-9;
  const axes = ['x', 'y', 'z'];
  for (let i = 0; i < parts.length; i++) {
    if (rs[i] === null) continue;
    for (let j = i + 1; j < parts.length; j++) {
      if (rs[j] === null) continue;
      for (const ax of axes) {
        const others = axes.filter((k) => k !== ax);
        if (!ov(rs[i][others[0]], rs[j][others[0]]) || !ov(rs[i][others[1]], rs[j][others[1]])) continue;
        for (const fa of rs[i][ax]) for (const fb of rs[j][ax]) {
          if (Math.abs(fa - fb) < lim) bad.push(`부품 ${i}와 ${j}의 ${ax}축 면이 같다(${fa.toFixed(3)}, ${fb.toFixed(3)})`);
        }
      }
    }
  }
  return bad;
}

// ---------- 탑 덧씌움 배치 ----------

const OVERLAY_INSET = 1.5;          // 윗면 가장자리에서 안쪽으로 들어간 띠 가운데
const OVERLAY_STEP = 5;             // 띠를 따라 놓는 간격(m)
const OVERLAY_PAD_CLEAR = 3.5;      // 착지점에서 비우는 반경
const OVERLAY_LOOKOUT_CLEAR = 3.6;  // 탑 한가운데 전망대 표지(반경 2.1) 주변에 비우는 반경
const OVERLAY_ENTRY_CLEAR = 7;      // 나선 경사로가 윗면에 닿는 곳에서 비우는 호 길이
export const OVERLAY_TOP_TOL = 1.2; // 윗면으로 치는 높이 오차(윗면 기복 포함)

// 탑 윗면에 얹을 덧씌움 목록 { kind, x, y, z, ry }. y는 윗면 높이다. kinds는 look.overlay({ rim, antenna? })다.
// 같은 배치와 시드는 같은 결과다. 위치는 띠 위에서 일정 간격으로 놓는다.
export function overlayPlan(layout, overlay, seed) {
  const out = [];
  const towers = layout.towers;
  if (overlay === undefined || towers === undefined) return out;
  const rng = createRng((seed | 0) + 4177);
  const arcs = layout.arcRamps === undefined ? [] : layout.arcRamps;
  const pads = layout.pads === undefined ? [] : layout.pads;
  const free = (x, z, t) => {
    if (Math.hypot(x - t.x, z - t.z) < OVERLAY_LOOKOUT_CLEAR) return false;
    for (let k = 0; k < pads.length; k++) {
      if (Math.hypot(x - pads[k].lx, z - pads[k].lz) < OVERLAY_PAD_CLEAR) return false;
    }
    // 나선이 윗면 가장자리에 닿는 방위(호 끝) 주변
    for (let k = 0; k < arcs.length; k++) {
      const arc = arcs[k];
      if (arc.x !== t.x || arc.z !== t.z) continue;
      const ang = Math.atan2(z - t.z, x - t.x);
      let d = Math.abs(ang - arc.a1) % (PI * 2);
      if (d > PI) d = PI * 2 - d;
      if (d * Math.max(t.r, 1) < OVERLAY_ENTRY_CLEAR) return false;
    }
    return true;
  };
  const put = (kind, t, x, z, nx, nz) => {
    if (!free(x, z, t)) return;
    const y = heightAt(layout, x, z);
    if (Math.abs(y - t.top) > OVERLAY_TOP_TOL) return; // 윗면이 아닌 자리(경사로와 맞닿은 곳)는 비운다
    out.push({ kind, x, y, z, ry: Math.atan2(nx, nz) });
  };
  for (let i = 0; i < towers.length; i++) {
    const t = towers[i];
    if (t.sq !== undefined) {
      // 정사각 탑: 네 변을 따라 놓는다. 변 방위는 t.ang
      const half = t.sq - OVERLAY_INSET;
      const ca = Math.cos(t.ang);
      const sa = Math.sin(t.ang);
      for (let side = 0; side < 4; side++) {
        const sx = [0, 1, 0, -1][side];
        const sz = [1, 0, -1, 0][side];
        // 변 안의 위치 u(-half + 1.7 ~ half - 1.7)를 일정 간격으로
        const n = Math.max(1, Math.floor((half * 2 - 3.4) / OVERLAY_STEP) + 1);
        for (let k = 0; k < n; k++) {
          const u = n === 1 ? 0 : -half + 1.7 + ((half * 2 - 3.4) * k) / (n - 1);
          const lx = sx * half + -sz * u;
          const lz = sz * half + sx * u;
          const nx = ca * sx - sa * sz;
          const nz = sa * sx + ca * sz;
          put(overlay.rim, t, t.x + ca * lx - sa * lz, t.z + sa * lx + ca * lz, nx, nz);
        }
      }
      if (overlay.antenna !== undefined) {
        for (let q = 0; q < 4; q++) {
          const lx = (q & 1 ? 1 : -1) * (t.sq - 2.2);
          const lz = (q & 2 ? 1 : -1) * (t.sq - 2.2);
          const x = t.x + ca * lx - sa * lz;
          const z = t.z + sa * lx + ca * lz;
          const y = heightAt(layout, x, z);
          if (!free(x, z, t) || Math.abs(y - t.top) > OVERLAY_TOP_TOL) continue;
          out.push({ kind: overlay.antenna, x, y, z, ry: rng.range(0, PI * 2) });
          break;
        }
      }
    } else {
      const rad = t.r - OVERLAY_INSET;
      if (rad < 3) continue;
      const n = Math.max(4, Math.floor((PI * 2 * rad) / OVERLAY_STEP));
      const a0 = rng.range(0, PI * 2);
      for (let k = 0; k < n; k++) {
        const ang = a0 + (k / n) * PI * 2;
        put(overlay.rim, t, t.x + Math.cos(ang) * rad, t.z + Math.sin(ang) * rad, Math.cos(ang), Math.sin(ang));
      }
    }
  }
  return out;
}
