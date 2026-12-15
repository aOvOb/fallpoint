// 기기와 무관하게 같은 값을 내는 수학 함수(멀티플레이 설계 4.5). 순수 모듈.
// 실수 계산은 사칙연산, Math.sqrt, Math.floor만 쓴다. 나머지는 float64의 비트를 정수로 읽고 쓴다.
// sin, cos, tan, atan, atan2, exp, pow는 fdlibm 5.3을 그대로 옮겼다. hypot은 V8의 Math.hypot 방식(최댓값으로 나눈 제곱의 카한 합)이다.
// 판정용이다. 그림에만 쓰는 값은 Math를 써도 된다.

const BUF = new ArrayBuffer(8);
const F = new Float64Array(BUF);
const W = new Int32Array(BUF);   // 작은 끝 순서: W[0] 낮은 말, W[1] 높은 말
const LE = (() => { F[0] = 1; return W[1] === 0x3ff00000; })();
const HI = LE ? 1 : 0;
const LO = LE ? 0 : 1;

function hiWord(x) { F[0] = x; return W[HI]; }
function loWord(x) { F[0] = x; return W[LO]; }
function fromWords(hi, lo) { W[HI] = hi | 0; W[LO] = lo | 0; return F[0]; }
function withLo(x, lo) { F[0] = x; W[LO] = lo | 0; return F[0]; }
function withHi(x, hi) { F[0] = x; W[HI] = hi | 0; return F[0]; }
function fabs(x) { return x < 0 ? -x : (x === 0 ? 0 : x); }
function toInt(x) { return x < 0 ? -Math.floor(-x) : Math.floor(x); }   // C의 (int) 버림

// x * 2^n. 지수를 비트로 만들어 곱하므로 정규 범위 안에서는 정확하다.
function scalbn(x, n) {
  while (n > 1000) { x *= fromWords(0x7e700000, 0); n -= 1000; }   // 2^1000
  while (n < -1000) { x *= fromWords(0x01700000, 0); n += 1000; }  // 2^-1000
  return x * fromWords((0x3ff + n) << 20, 0);
}

// ---- 삼각함수 커널 ----
const S1 = -1.66666666666666324348e-01, S2 = 8.33333333332248946124e-03, S3 = -1.98412698298579493134e-04;
const S4 = 2.75573137070700676789e-06, S5 = -2.50507602534068634195e-08, S6 = 1.58969099521155010221e-10;

function kSin(x, y, iy) {
  const ix = hiWord(x) & 0x7fffffff;
  if (ix < 0x3e400000 && toInt(x) === 0) return x;
  const z = x * x;
  const v = z * x;
  const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  if (iy === 0) return x + v * (S1 + z * r);
  return x - ((z * (0.5 * y - v * r) - y) - v * S1);
}

const C1 = 4.16666666666666019037e-02, C2 = -1.38888888888741095749e-03, C3 = 2.48015872894767294178e-05;
const C4 = -2.75573143513906633035e-07, C5 = 2.08757232129817482790e-09, C6 = -1.13596475577881948265e-11;

function kCos(x, y) {
  const ix = hiWord(x) & 0x7fffffff;
  if (ix < 0x3e400000 && toInt(x) === 0) return 1;
  const z = x * x;
  const r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
  if (ix < 0x3FD33333) return 1 - (0.5 * z - (z * r - x * y));
  const qx = ix > 0x3fe90000 ? 0.28125 : fromWords(ix - 0x00200000, 0);
  const hz = 0.5 * z - qx;
  const a = 1 - qx;
  return a - (hz - (z * r - x * y));
}

const T = [
  3.33333333333334091986e-01, 1.33333333333201242699e-01, 5.39682539762260521377e-02, 2.18694882948595424599e-02,
  8.86323982359930005737e-03, 3.59207910759131235356e-03, 1.45620945432529025516e-03, 5.88041240820264096874e-04,
  2.46463134818469906812e-04, 7.81794442939557092300e-05, 7.14072491382608190305e-05, -1.85586374855275456654e-05,
  2.59073051863633712884e-05,
];
const PIO4 = 7.85398163397448278999e-01, PIO4LO = 3.06161699786838301793e-17;

function kTan(x, y, iy) {
  const hx = hiWord(x);
  const ix = hx & 0x7fffffff;
  let z, w, s, r, v;
  if (ix < 0x3e300000 && toInt(x) === 0) {
    if (((ix | loWord(x)) | (iy + 1)) === 0) return 1 / fabs(x);
    if (iy === 1) return x;
    w = x + y;
    z = withLo(w, 0);
    v = y - (z - x);
    const a = -1 / w;
    const t = withLo(a, 0);
    s = 1 + t * z;
    return t + a * (s + t * v);
  }
  if (ix >= 0x3FE59428) {
    if (hx < 0) { x = -x; y = -y; }
    z = PIO4 - x;
    w = PIO4LO - y;
    x = z + w;
    y = 0;
  }
  z = x * x;
  w = z * z;
  r = T[1] + w * (T[3] + w * (T[5] + w * (T[7] + w * (T[9] + w * T[11]))));
  v = z * (T[2] + w * (T[4] + w * (T[6] + w * (T[8] + w * (T[10] + w * T[12])))));
  s = z * x;
  r = y + z * (s * (r + v) + y);
  r += T[0] * s;
  w = x + r;
  if (ix >= 0x3FE59428) {
    v = iy;
    return (1 - ((hx >> 30) & 2)) * (v - 2 * (x - (w * w / (w + v) - r)));
  }
  if (iy === 1) return w;
  z = withLo(w, 0);
  v = r - (z - x);
  const a = -1 / w;
  const t = withLo(a, 0);
  s = 1 + t * z;
  return t + a * (s + t * v);
}

// ---- 각도 줄이기(x를 n * pi/2 + y0 + y1로) ----
const INVPIO2 = 6.36619772367581382433e-01;
const PIO2_1 = 1.57079632673412561417e+00, PIO2_1T = 6.07710050650619224932e-11;
const PIO2_2 = 6.07710050630396597660e-11, PIO2_2T = 2.02226624879595063154e-21;
const PIO2_3 = 2.02226624871116645580e-21, PIO2_3T = 8.47842766036889956997e-32;
const NPIO2_HW = [
  0x3FF921FB, 0x400921FB, 0x4012D97C, 0x401921FB, 0x401F6A7A, 0x4022D97C, 0x4025FDBB, 0x402921FB,
  0x402C463A, 0x402F6A7A, 0x4031475C, 0x4032D97C, 0x40346B9C, 0x4035FDBB, 0x40378FDB, 0x403921FB,
  0x403AB41B, 0x403C463A, 0x403DD85A, 0x403F6A7A, 0x40407E4C, 0x4041475C, 0x4042106C, 0x4042D97C,
  0x4043A28C, 0x40446B9C, 0x404534AC, 0x4045FDBB, 0x4046C6CB, 0x40478FDB, 0x404858EB, 0x404921FB,
];
const TWO_OVER_PI = [
  0xA2F983, 0x6E4E44, 0x1529FC, 0x2757D1, 0xF534DD, 0xC0DB62, 0x95993C, 0x439041, 0xFE5163, 0xABDEBB, 0xC561B7,
  0x246E3A, 0x424DD2, 0xE00649, 0x2EEA09, 0xD1921C, 0xFE1DEB, 0x1CB129, 0xA73EE8, 0x8235F5, 0x2EBB44, 0x84E99C,
  0x7026B4, 0x5F7E41, 0x3991D6, 0x398353, 0x39F49C, 0x845F8B, 0xBDF928, 0x3B1FF8, 0x97FFDE, 0x05980F, 0xEF2F11,
  0x8B5A0A, 0x6D1F6D, 0x367ECF, 0x27CB09, 0xB74F46, 0x3F669E, 0x5FEA2D, 0x7527BA, 0xC7EBE5, 0xF17B3D, 0x0739F7,
  0x8A5292, 0xEA6BFB, 0x5FB11F, 0x8D5D08, 0x560330, 0x46FC7B, 0x6BABF0, 0xCFBC20, 0x9AF436, 0x1DA9E3, 0x91615E,
  0xE61B08, 0x659985, 0x5F14A0, 0x68408D, 0xFFD880, 0x4D7327, 0x310606, 0x1556CA, 0x73A8C9, 0x60E27B, 0xC08C6B,
];
const PIO2_TBL = [
  1.57079625129699707031e+00, 7.54978941586159635335e-08, 5.39030252995776476554e-15, 3.28200341580791294123e-22,
  1.27065575308067607349e-29, 1.22933308981111328932e-36, 2.73370053816464559624e-44, 2.16741683877804819444e-51,
];
const TWO24 = 1.67772160000000000000e+07, TWON24 = 5.96046447753906250000e-08;
const Y = new Float64Array(2);
const KX = new Float64Array(3);
const KF = new Float64Array(20), KQ = new Float64Array(20), KFQ = new Float64Array(20);
const KIQ = new Int32Array(20);

// 큰 x용(fdlibm __kernel_rem_pio2, prec 2). 결과는 Y에 쓴다.
function kRemPio2(x, e0, nx) {
  const jk = 4;
  const jp = jk;
  const jx = nx - 1;
  let jv = toInt((e0 - 3) / 24);
  if (jv < 0) jv = 0;
  let q0 = e0 - 24 * (jv + 1);
  let i, j, k, n, ih, carry, z, fw, jz;
  j = jv - jx;
  const m = jx + jk;
  for (i = 0; i <= m; i++, j++) KF[i] = j < 0 ? 0 : TWO_OVER_PI[j];
  for (i = 0; i <= jk; i++) {
    fw = 0;
    for (j = 0; j <= jx; j++) fw += x[j] * KF[jx + i - j];
    KQ[i] = fw;
  }
  jz = jk;
  for (;;) {
    for (i = 0, j = jz, z = KQ[jz]; j > 0; i++, j--) {
      fw = toInt(TWON24 * z);
      KIQ[i] = toInt(z - TWO24 * fw);
      z = KQ[j - 1] + fw;
    }
    z = scalbn(z, q0);
    z -= 8 * Math.floor(z * 0.125);
    n = toInt(z);
    z -= n;
    ih = 0;
    if (q0 > 0) {
      i = KIQ[jz - 1] >> (24 - q0);
      n += i;
      KIQ[jz - 1] -= i << (24 - q0);
      ih = KIQ[jz - 1] >> (23 - q0);
    } else if (q0 === 0) ih = KIQ[jz - 1] >> 23;
    else if (z >= 0.5) ih = 2;
    if (ih > 0) {
      n += 1;
      carry = 0;
      for (i = 0; i < jz; i++) {
        j = KIQ[i];
        if (carry === 0) {
          if (j !== 0) { carry = 1; KIQ[i] = 0x1000000 - j; }
        } else KIQ[i] = 0xffffff - j;
      }
      if (q0 === 1) KIQ[jz - 1] &= 0x7fffff;
      else if (q0 === 2) KIQ[jz - 1] &= 0x3fffff;
      if (ih === 2) {
        z = 1 - z;
        if (carry !== 0) z -= scalbn(1, q0);
      }
    }
    if (z === 0) {
      j = 0;
      for (i = jz - 1; i >= jk; i--) j |= KIQ[i];
      if (j === 0) {
        for (k = 1; jk >= k && KIQ[jk - k] === 0; k++) { /* 빈 몸 */ }
        for (i = jz + 1; i <= jz + k; i++) {
          KF[jx + i] = TWO_OVER_PI[jv + i];
          fw = 0;
          for (j = 0; j <= jx; j++) fw += x[j] * KF[jx + i - j];
          KQ[i] = fw;
        }
        jz += k;
        continue;
      }
    }
    break;
  }
  if (z === 0) {
    jz -= 1;
    q0 -= 24;
    while (KIQ[jz] === 0) { jz--; q0 -= 24; }
  } else {
    z = scalbn(z, -q0);
    if (z >= TWO24) {
      fw = toInt(TWON24 * z);
      KIQ[jz] = toInt(z - TWO24 * fw);
      jz += 1;
      q0 += 24;
      KIQ[jz] = fw;
    } else KIQ[jz] = toInt(z);
  }
  fw = scalbn(1, q0);
  for (i = jz; i >= 0; i--) { KQ[i] = fw * KIQ[i]; fw *= TWON24; }
  for (i = jz; i >= 0; i--) {
    fw = 0;
    for (k = 0; k <= jp && k <= jz - i; k++) fw += PIO2_TBL[k] * KQ[i + k];
    KFQ[jz - i] = fw;
  }
  fw = 0;
  for (i = jz; i >= 0; i--) fw += KFQ[i];
  Y[0] = ih === 0 ? fw : -fw;
  fw = KFQ[0] - fw;
  for (i = 1; i <= jz; i++) fw += KFQ[i];
  Y[1] = ih === 0 ? fw : -fw;
  return n & 7;
}

// fdlibm __ieee754_rem_pio2. n을 돌려주고 y0, y1을 Y에 쓴다.
function remPio2(x) {
  const hx = hiWord(x);
  const ix = hx & 0x7fffffff;
  let z, w, t, r, fn, n, i, j;
  if (ix <= 0x3fe921fb) { Y[0] = x; Y[1] = 0; return 0; }
  if (ix < 0x4002d97c) {
    if (hx > 0) {
      z = x - PIO2_1;
      if (ix !== 0x3ff921fb) { Y[0] = z - PIO2_1T; Y[1] = (z - Y[0]) - PIO2_1T; }
      else { z -= PIO2_2; Y[0] = z - PIO2_2T; Y[1] = (z - Y[0]) - PIO2_2T; }
      return 1;
    }
    z = x + PIO2_1;
    if (ix !== 0x3ff921fb) { Y[0] = z + PIO2_1T; Y[1] = (z - Y[0]) + PIO2_1T; }
    else { z += PIO2_2; Y[0] = z + PIO2_2T; Y[1] = (z - Y[0]) + PIO2_2T; }
    return -1;
  }
  if (ix <= 0x413921fb) {
    t = fabs(x);
    n = toInt(t * INVPIO2 + 0.5);
    fn = n;
    r = t - fn * PIO2_1;
    w = fn * PIO2_1T;
    if (n < 32 && ix !== NPIO2_HW[n - 1]) {
      Y[0] = r - w;
    } else {
      j = ix >> 20;
      Y[0] = r - w;
      i = j - ((hiWord(Y[0]) >> 20) & 0x7ff);
      if (i > 16) {
        t = r;
        w = fn * PIO2_2;
        r = t - w;
        w = fn * PIO2_2T - ((t - r) - w);
        Y[0] = r - w;
        i = j - ((hiWord(Y[0]) >> 20) & 0x7ff);
        if (i > 49) {
          t = r;
          w = fn * PIO2_3;
          r = t - w;
          w = fn * PIO2_3T - ((t - r) - w);
          Y[0] = r - w;
        }
      }
    }
    Y[1] = (r - Y[0]) - w;
    if (hx < 0) { Y[0] = -Y[0]; Y[1] = -Y[1]; return -n; }
    return n;
  }
  if (ix >= 0x7ff00000) { Y[0] = Y[1] = x - x; return 0; }
  const low = loWord(x);
  const e0 = (ix >> 20) - 1046;
  z = fromWords(ix - (e0 << 20), low);
  for (i = 0; i < 2; i++) { KX[i] = toInt(z); z = (z - KX[i]) * TWO24; }
  KX[2] = z;
  let nx = 3;
  while (KX[nx - 1] === 0) nx--;
  n = kRemPio2(KX, e0, nx);
  if (hx < 0) { Y[0] = -Y[0]; Y[1] = -Y[1]; return -n; }
  return n;
}

export function dsin(x) {
  const ix = hiWord(x) & 0x7fffffff;
  if (ix <= 0x3fe921fb) return kSin(x, 0, 0);
  if (ix >= 0x7ff00000) return x - x;
  const n = remPio2(x) & 3;
  if (n === 0) return kSin(Y[0], Y[1], 1);
  if (n === 1) return kCos(Y[0], Y[1]);
  if (n === 2) return -kSin(Y[0], Y[1], 1);
  return -kCos(Y[0], Y[1]);
}

export function dcos(x) {
  const ix = hiWord(x) & 0x7fffffff;
  if (ix <= 0x3fe921fb) return kCos(x, 0);
  if (ix >= 0x7ff00000) return x - x;
  const n = remPio2(x) & 3;
  if (n === 0) return kCos(Y[0], Y[1]);
  if (n === 1) return -kSin(Y[0], Y[1], 1);
  if (n === 2) return -kCos(Y[0], Y[1]);
  return kSin(Y[0], Y[1], 1);
}

export function dtan(x) {
  const ix = hiWord(x) & 0x7fffffff;
  if (ix <= 0x3fe921fb) return kTan(x, 0, 1);
  if (ix >= 0x7ff00000) return x - x;
  const n = remPio2(x);
  return kTan(Y[0], Y[1], 1 - ((n & 1) << 1));
}

// ---- atan, atan2 ----
const ATANHI = [4.63647609000806093515e-01, 7.85398163397448278999e-01, 9.82793723247329054082e-01, 1.57079632679489655800e+00];
const ATANLO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
const AT = [
  3.33333333333329318027e-01, -1.99999999998764832476e-01, 1.42857142725034663711e-01, -1.11111104054623557880e-01,
  9.09088713343650656196e-02, -7.69187620504482999495e-02, 6.66107313738753120669e-02, -5.83357013379057348645e-02,
  4.97687799461593236017e-02, -3.65315727442169155270e-02, 1.62858201153657823623e-02,
];

export function datan(x) {
  const hx = hiWord(x);
  const ix = hx & 0x7fffffff;
  let id;
  if (ix >= 0x44100000) {
    if (ix > 0x7ff00000 || (ix === 0x7ff00000 && loWord(x) !== 0)) return x + x;
    return hx > 0 ? ATANHI[3] + ATANLO[3] : -ATANHI[3] - ATANLO[3];
  }
  if (ix < 0x3fdc0000) {
    if (ix < 0x3e400000) return x;
    id = -1;
  } else {
    x = fabs(x);
    if (ix < 0x3ff30000) {
      if (ix < 0x3fe60000) { id = 0; x = (2 * x - 1) / (2 + x); }
      else { id = 1; x = (x - 1) / (x + 1); }
    } else if (ix < 0x40038000) { id = 2; x = (x - 1.5) / (1 + 1.5 * x); }
    else { id = 3; x = -1 / x; }
  }
  const z = x * x;
  const w = z * z;
  const s1 = z * (AT[0] + w * (AT[2] + w * (AT[4] + w * (AT[6] + w * (AT[8] + w * AT[10])))));
  const s2 = w * (AT[1] + w * (AT[3] + w * (AT[5] + w * (AT[7] + w * AT[9]))));
  if (id < 0) return x - x * (s1 + s2);
  const r = ATANHI[id] - ((x * (s1 + s2) - ATANLO[id]) - x);
  return hx < 0 ? -r : r;
}

const PI = 3.1415926535897931160E+00, PI_O_2 = 1.5707963267948965580E+00, PI_O_4 = 7.8539816339744827900E-01;
const PI_LO = 1.2246467991473531772E-16;

export function datan2(y, x) {
  const hx = hiWord(x), lx = loWord(x) >>> 0;
  const hy = hiWord(y), ly = loWord(y) >>> 0;
  const ix = hx & 0x7fffffff;
  const iy = hy & 0x7fffffff;
  if ((ix | ((lx | -lx) >>> 31)) > 0x7ff00000 || (iy | ((ly | -ly) >>> 31)) > 0x7ff00000) return x + y;
  if (((hx - 0x3ff00000) | lx) === 0) return datan(y);
  let m = ((hy >>> 31) & 1) | ((hx >>> 30) & 2);
  if ((iy | ly) === 0) {
    if (m === 0 || m === 1) return y;
    return m === 2 ? PI : -PI;
  }
  if ((ix | lx) === 0) return hy < 0 ? -PI_O_2 : PI_O_2;
  if (ix === 0x7ff00000) {
    if (iy === 0x7ff00000) return m === 0 ? PI_O_4 : m === 1 ? -PI_O_4 : m === 2 ? 3 * PI_O_4 : -3 * PI_O_4;
    return m === 0 ? 0 : m === 1 ? -0 : m === 2 ? PI : -PI;
  }
  if (iy === 0x7ff00000) return hy < 0 ? -PI_O_2 : PI_O_2;
  const k = (iy - ix) >> 20;
  let z;
  if (k > 60) { z = PI_O_2 + 0.5 * PI_LO; m &= 1; }
  else if (hx < 0 && k < -60) z = 0;
  else z = datan(fabs(y / x));
  if (m === 0) return z;
  if (m === 1) return -z;
  if (m === 2) return PI - (z - PI_LO);
  return (z - PI_LO) - PI;
}

// ---- exp ----
const LN2HI = [6.93147180369123816490e-01, -6.93147180369123816490e-01];
const LN2LO = [1.90821492927058770002e-10, -1.90821492927058770002e-10];
const INVLN2 = 1.44269504088896338700e+00;
const P1 = 1.66666666666666019037e-01, P2 = -2.77777777770155933842e-03, P3 = 6.61375632143793436117e-05;
const P4 = -1.65339022054652515390e-06, P5 = 4.13813679705723846039e-08;
const O_THRESHOLD = 7.09782712893383973096e+02, U_THRESHOLD = -7.45133219101941108420e+02;
const TWOM1000 = 9.33263618503218878990e-302, TWO1023 = 8.988465674311579539e307;
const E = 2.718281828459045;

export function dexp(x) {
  let hx = hiWord(x);
  const xsb = (hx >>> 31) & 1;
  hx &= 0x7fffffff;
  let hi = 0, lo = 0, k = 0, t;
  if (hx >= 0x40862E42) {
    if (hx >= 0x7ff00000) {
      if (((hx & 0xfffff) | loWord(x)) !== 0) return x + x;
      return xsb === 0 ? x : 0;
    }
    if (x > O_THRESHOLD) return Infinity;
    if (x < U_THRESHOLD) return 0;
  }
  if (hx > 0x3fd62e42) {
    if (hx < 0x3FF0A2B2) {
      if (x === 1) return E;
      hi = x - LN2HI[xsb]; lo = LN2LO[xsb]; k = 1 - xsb - xsb;
    } else {
      k = toInt(INVLN2 * x + (xsb === 0 ? 0.5 : -0.5));
      t = k;
      hi = x - t * LN2HI[0];
      lo = t * LN2LO[0];
    }
    x = hi - lo;
  } else if (hx < 0x3e300000) {
    return 1 + x;
  } else k = 0;
  t = x * x;
  const twopk = k >= -1021 ? fromWords(0x3ff00000 + (k << 20), 0) : fromWords(0x3ff00000 + ((k + 1000) << 20), 0);
  const c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  if (k === 0) return 1 - ((x * c) / (c - 2) - x);
  const y = 1 - ((lo - (x * c) / (2 - c)) - hi);
  if (k >= -1021) {
    if (k === 1024) return y * 2 * TWO1023;
    return y * twopk;
  }
  return y * twopk * TWOM1000;
}

// ---- pow ----
const BP = [1.0, 1.5], DP_H = [0.0, 5.84962487220764160156e-01], DP_L = [0.0, 1.35003920212974897128e-08];
const TWO53 = 9007199254740992.0, HUGE = 1.0e300, TINY = 1.0e-300;
const L1 = 5.99999999999994648725e-01, L2 = 4.28571428578550184252e-01, L3 = 3.33333329818377432918e-01;
const L4 = 2.72728123808534006489e-01, L5 = 2.30660745775561754067e-01, L6 = 2.06975017800338417784e-01;
const LG2 = 6.93147180559945286227e-01, LG2_H = 6.93147182464599609375e-01, LG2_L = -1.90465429995776804525e-09;
const OVT = 8.0085662595372944372e-17;
const CP = 9.61796693925975554329e-01, CP_H = 9.61796700954437255859e-01, CP_L = -7.02846165095275826516e-09;
const IVLN2 = 1.44269504088896338700e+00, IVLN2_H = 1.44269502162933349609e+00, IVLN2_L = 1.92596299112661746887e-08;

export function dpow(x, y) {
  const hx = hiWord(x), lx = loWord(x) >>> 0;
  const hy = hiWord(y), ly = loWord(y) >>> 0;
  let ix = hx & 0x7fffffff;
  const iy = hy & 0x7fffffff;
  let z, ax, t1, t2, p_h, p_l, t, u, v, w, r, i, j, k, n;
  if ((iy | ly) === 0) return 1;
  if (ix > 0x7ff00000 || (ix === 0x7ff00000 && lx !== 0) || iy > 0x7ff00000 || (iy === 0x7ff00000 && ly !== 0)) return x + y;
  let yisint = 0;
  if (hx < 0) {
    if (iy >= 0x43400000) yisint = 2;
    else if (iy >= 0x3ff00000) {
      k = (iy >> 20) - 0x3ff;
      if (k > 20) {
        j = ly >>> (52 - k);
        if (((j << (52 - k)) >>> 0) === ly) yisint = 2 - (j & 1);
      } else if (ly === 0) {
        j = iy >> (20 - k);
        if ((j << (20 - k)) === iy) yisint = 2 - (j & 1);
      }
    }
  }
  if (ly === 0) {
    if (iy === 0x7ff00000) {
      if (((ix - 0x3ff00000) | lx) === 0) return NaN;   // (+-1)**+-inf (ECMAScript는 NaN)
      if (ix >= 0x3ff00000) return hy >= 0 ? y : 0;
      return hy < 0 ? -y : 0;
    }
    if (iy === 0x3ff00000) return hy < 0 ? 1 / x : x;
    if (hy === 0x40000000) return x * x;
    if (hy === 0x3fe00000 && hx >= 0) return Math.sqrt(x);
  }
  ax = fabs(x);
  if (lx === 0 && (ix === 0x7ff00000 || ix === 0 || ix === 0x3ff00000)) {
    z = ax;
    if (hy < 0) z = 1 / z;
    if (hx < 0) {
      if (((ix - 0x3ff00000) | yisint) === 0) z = NaN;
      else if (yisint === 1) z = -z;
    }
    return z;
  }
  n = (hx >>> 31) - 1;
  if ((n | yisint) === 0) return NaN;
  let s = 1;
  if ((n | (yisint - 1)) === 0) s = -1;
  if (iy > 0x41e00000) {
    if (iy > 0x43f00000) {
      if (ix <= 0x3fefffff) return hy < 0 ? Infinity : 0;
      if (ix >= 0x3ff00000) return hy > 0 ? Infinity : 0;
    }
    if (ix < 0x3fefffff) return hy < 0 ? s * Infinity : s * 0;
    if (ix > 0x3ff00000) return hy > 0 ? s * Infinity : s * 0;
    t = ax - 1;
    w = (t * t) * (0.5 - t * (0.3333333333333333333333 - t * 0.25));
    u = IVLN2_H * t;
    v = t * IVLN2_L - w * IVLN2;
    t1 = withLo(u + v, 0);
    t2 = v - (t1 - u);
  } else {
    n = 0;
    if (ix < 0x00100000) { ax *= TWO53; n -= 53; ix = hiWord(ax); }
    n += (ix >> 20) - 0x3ff;
    j = ix & 0x000fffff;
    ix = j | 0x3ff00000;
    if (j <= 0x3988E) k = 0;
    else if (j < 0xBB67A) k = 1;
    else { k = 0; n += 1; ix -= 0x00100000; }
    ax = withHi(ax, ix);
    u = ax - BP[k];
    v = 1 / (ax + BP[k]);
    const ss = u * v;
    const s_h = withLo(ss, 0);
    let t_h = fromWords(((ix >> 1) | 0x20000000) + 0x00080000 + (k << 18), 0);
    let t_l = ax - (t_h - BP[k]);
    const s_l = v * ((u - s_h * t_h) - s_h * t_l);
    let s2 = ss * ss;
    r = s2 * s2 * (L1 + s2 * (L2 + s2 * (L3 + s2 * (L4 + s2 * (L5 + s2 * L6)))));
    r += s_l * (s_h + ss);
    s2 = s_h * s_h;
    t_h = withLo(3.0 + s2 + r, 0);
    t_l = r - ((t_h - 3.0) - s2);
    u = s_h * t_h;
    v = s_l * t_h + t_l * ss;
    p_h = withLo(u + v, 0);
    p_l = v - (p_h - u);
    const z_h = CP_H * p_h;
    const z_l = CP_L * p_h + p_l * CP + DP_L[k];
    t = n;
    t1 = withLo(((z_h + z_l) + DP_H[k]) + t, 0);
    t2 = z_l - (((t1 - t) - DP_H[k]) - z_h);
  }
  const y1 = withLo(y, 0);
  p_l = (y - y1) * t1 + y * t2;
  p_h = y1 * t1;
  z = p_l + p_h;
  j = hiWord(z);
  i = loWord(z);
  if (j >= 0x40900000) {
    if (((j - 0x40900000) | i) !== 0) return s * Infinity;
    if (p_l + OVT > z - p_h) return s * Infinity;
  } else if ((j & 0x7fffffff) >= 0x4090cc00) {
    if (((j - 0xc090cc00) | i) !== 0) return s * 0;
    if (p_l <= z - p_h) return s * 0;
  }
  i = j & 0x7fffffff;
  k = (i >> 20) - 0x3ff;
  n = 0;
  if (i > 0x3fe00000) {
    n = j + (0x00100000 >> (k + 1));
    k = ((n & 0x7fffffff) >> 20) - 0x3ff;
    t = fromWords(n & ~(0x000fffff >> k), 0);
    n = ((n & 0x000fffff) | 0x00100000) >> (20 - k);
    if (j < 0) n = -n;
    p_h -= t;
  }
  t = withLo(p_l + p_h, 0);
  u = t * LG2_H;
  v = (p_l - (t - p_h)) * LG2 + t * LG2_L;
  z = u + v;
  w = v - (z - u);
  t = z * z;
  t1 = z - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  r = (z * t1) / (t1 - 2) - (w + z * w);
  z = 1 - (r - z);
  j = hiWord(z);
  j += n << 20;
  if ((j >> 20) <= 0) z = scalbn(z, n);
  else z = withHi(z, j);
  return s * z;
}

// ---- hypot(V8 방식) ----
export function dhypot(a, b, c) {
  a = fabs(a); b = fabs(b);
  const three = c !== undefined;
  c = three ? fabs(c) : 0;
  if (a === Infinity || b === Infinity || c === Infinity) return Infinity;
  if (a !== a || b !== b || c !== c) return NaN;
  let max = a > b ? a : b;
  if (c > max) max = c;
  if (max === 0) return 0;
  let sum = 0, comp = 0;
  let n = a / max;
  let summand = n * n - comp;
  let pre = sum + summand;
  comp = (pre - sum) - summand; sum = pre;
  n = b / max;
  summand = n * n - comp;
  pre = sum + summand;
  comp = (pre - sum) - summand; sum = pre;
  if (three) {
    n = c / max;
    summand = n * n - comp;
    pre = sum + summand;
    sum = pre;
  }
  return Math.sqrt(sum) * max;
}
