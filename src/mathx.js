// 수학 도우미. 순수 모듈.

export const DEG = Math.PI / 180;
const TWO_PI = Math.PI * 2;

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function approach(cur, target, maxDelta) {
  if (cur < target) return cur + maxDelta > target ? target : cur + maxDelta;
  return cur - maxDelta < target ? target : cur - maxDelta;
}

export function wrapAngle(a) {
  a = (a + Math.PI) % TWO_PI;
  if (a < 0) a += TWO_PI;
  return a - Math.PI;
}

export function angleDiff(a, b) {
  return wrapAngle(a - b);
}

export function dist2XZ(ax, az, bx, bz) {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

export function distXZ(ax, az, bx, bz) {
  return Math.sqrt(dist2XZ(ax, az, bx, bz));
}

// 선분 (ax,az)-(bx,bz)와 점 (px,pz) 사이 거리의 제곱
export function segPointDist2(ax, az, bx, bz, px, pz) {
  const abx = bx - ax;
  const abz = bz - az;
  const len2 = abx * abx + abz * abz;
  let t = 0;
  if (len2 > 0) {
    t = ((px - ax) * abx + (pz - az) * abz) / len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
  }
  return dist2XZ(ax + abx * t, az + abz * t, px, pz);
}

// 광선(o, d 단위 벡터)과 구의 첫 교점 t. 없으면 -1. 광선 시작이 구 안이면 0
export function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r) {
  const lx = cx - ox;
  const ly = cy - oy;
  const lz = cz - oz;
  const tca = lx * dx + ly * dy + lz * dz;
  const d2 = lx * lx + ly * ly + lz * lz - tca * tca;
  const r2 = r * r;
  if (d2 > r2) return -1;
  const thc = Math.sqrt(r2 - d2);
  const t0 = tca - thc;
  if (t0 >= 0) return t0;
  const t1 = tca + thc;
  return t1 >= 0 ? 0 : -1;
}
