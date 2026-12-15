// 인양사 스킬 그림: 베기 자국, 찌르기 자국, 인양사 색 빛줄기와 고리, 표식 마름모, 놓는 것(포대, 덫, 등지, 반디, 회오리, 올무 줄).
// 브라우저 모듈. 전역 THREE(r128)를 쓴다. 설계 CHARACTER_DESIGN 5.3, 5.4.
// 그리기 호출 7개: 베기 자국(흰 심), 베기 자국 밑판(어두운 자주), 빛줄기, 고리, 표식과 놓는 것의 몸(마름모), 놓는 것 바닥 고리.
// 재질은 가산 혼합 2종과 일반 혼합 1종(밑판)이다.
// 근접 인양사(MELEE_CHARS)는 보조 무장의 총구 줄기 대신 날아가는 칼 기운(작은 초승달)을 그린다. view_fx가 총구 줄기를 건너뛴다.
import { FX, DEPLOY, ENEMY_CAP, SLASH_STYLE } from './constants.js';
import { CHARACTERS, MELEE_CHARS } from './kits.js';
import { SKILL_DEFS } from './skilldefs.js';

const REC = 11;               // 효과 기록 한 칸의 숫자 수: 종류, x, y, z, a, b, c, 나이, 수명, 색, 모양
const REC_CAP = 96;
const K_SLASH = 1, K_RING = 2, K_BEAM = 3, K_THRUST = 4, K_POP = 5, K_CUT = 6, K_WAVE = 7;
const SLASH_CAP = 32, BEAM_CAP = 64, RING_CAP = 36, BODY_CAP = 48, FLOOR_CAP = 14;
const SLASH_LIFE = 0.22, RING_LIFE = 0.35, BEAM_LIFE = 0.12, POP_LIFE = 0.3, CUT_LIFE = 0.24, WAVE_SPEED = 70;
const CRESCENT_ARC = 120 * Math.PI / 180;
const UNDER_HEX = 0x3A1238;   // 베기 자국 밑판 색(어두운 자주). 밝은 바닥에서도 자국이 읽히게 한다
const WHIRL = SKILL_DEFS.whirl;

const CHAR_HEX = {};
const HAS_WHIRL = {};
for (const id of Object.keys(CHARACTERS)) {
  CHAR_HEX[id] = parseInt(CHARACTERS[id].fx.slice(1), 16);
  HAS_WHIRL[id] = CHARACTERS[id].skills.indexOf('whirl') >= 0;
}

let res = null;

function buildResources() {
  // 초승달: 앞(+z)을 중심으로 120도 호. 가운데가 두껍고 끝이 뾰족하며, 안쪽 가장자리가 어둡다(번지는 느낌)
  const SEG = 16;
  const pos = new Float32Array((SEG + 1) * 2 * 3);
  const col = new Float32Array((SEG + 1) * 2 * 3);
  const idx = [];
  for (let i = 0; i <= SEG; i++) {
    const u = i / SEG * 2 - 1;
    const th = u * CRESCENT_ARC * 0.5;
    const thick = 0.30 * (1 - u * u);
    const s = Math.sin(th);
    const c = Math.cos(th);
    pos.set([s, 0, c, s * (1 - thick), 0, c * (1 - thick)], i * 6);
    col.set([1, 1, 1, 0.25, 0.25, 0.25], i * 6);
    if (i < SEG) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const crescent = new THREE.BufferGeometry();
  crescent.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  crescent.setAttribute('color', new THREE.BufferAttribute(col, 3));
  crescent.setIndex(idx);
  const ring = new THREE.RingGeometry(0.84, 1, 40);
  ring.rotateX(-Math.PI / 2);
  const streak = new THREE.BoxGeometry(1, 1, 1);
  const body = new THREE.OctahedronGeometry(1, 0);
  const add = new THREE.MeshBasicMaterial({
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
    vertexColors: true,
  });
  const addPlain = new THREE.MeshBasicMaterial({
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const under = new THREE.MeshBasicMaterial({
    transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  return { crescent, ring, streak, body, add, addPlain, under };
}

// 베기 자국 행렬: 바라보는 각(y축) -> 기울기(앞 축) -> 호 안에서 도는 각(y축) 순서로 돌린다. 할당하지 않는다.
let _qa = null, _qb = null, _qc = null, _mx = null, _pv = null, _sv = null, _ax = null, _az = null;
function initQ() {
  _qa = new THREE.Quaternion(); _qb = new THREE.Quaternion(); _qc = new THREE.Quaternion();
  _mx = new THREE.Matrix4(); _pv = new THREE.Vector3(); _sv = new THREE.Vector3();
  _ax = new THREE.Vector3(0, 1, 0); _az = new THREE.Vector3(0, 0, 1);
}

function makeInst(geo, mat, cap, parent) {
  const m = new THREE.InstancedMesh(geo, mat, cap);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const ca = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
  ca.setUsage(THREE.DynamicDrawUsage);
  m.instanceColor = ca;
  m.frustumCulled = false;
  m.count = 0;
  m.visible = false;
  parent.add(m);
  return m;
}

// @hot
function setM(m, i, x, y, z, sx, sy, sz, ry) {
  const a = m.instanceMatrix.array;
  const o = i * 16;
  const c = Math.cos(ry);
  const s = Math.sin(ry);
  a[o] = c * sx; a[o + 1] = 0; a[o + 2] = -s * sx; a[o + 3] = 0;
  a[o + 4] = 0; a[o + 5] = sy; a[o + 6] = 0; a[o + 7] = 0;
  a[o + 8] = s * sz; a[o + 9] = 0; a[o + 10] = c * sz; a[o + 11] = 0;
  a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1;
}

function setQ(m, i, x, y, z, sx, sz, face, roll, spin) {
  _qa.setFromAxisAngle(_ax, face);
  _qb.setFromAxisAngle(_az, roll);
  _qc.setFromAxisAngle(_ax, spin);
  _qa.multiply(_qb).multiply(_qc);
  _pv.set(x, y, z);
  _sv.set(sx, 1, sz);
  _mx.compose(_pv, _qa, _sv);
  m.setMatrixAt(i, _mx);
}

// 두 점 사이를 잇는 가는 상자(폭 w). 단위 상자의 z가 길이 방향이다.
function setBeam(m, i, ax, ay, az, bx, by, bz, w) {
  const a = m.instanceMatrix.array;
  const o = i * 16;
  let zx = bx - ax, zy = by - ay, zz = bz - az;
  const len = Math.sqrt(zx * zx + zy * zy + zz * zz);
  if (len < 1e-4) { zx = 0; zy = 0; zz = 1; } else { zx /= len; zy /= len; zz /= len; }
  // x축 = 위 x z (위가 z와 거의 평행이면 다른 기준)
  let xx = zz, xy = 0, xz = -zx;
  let xl = Math.sqrt(xx * xx + xz * xz);
  if (xl < 1e-4) { xx = 1; xz = 0; xl = 1; }
  xx /= xl; xz /= xl;
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  a[o] = xx * w; a[o + 1] = xy * w; a[o + 2] = xz * w; a[o + 3] = 0;
  a[o + 4] = yx * w; a[o + 5] = yy * w; a[o + 6] = yz * w; a[o + 7] = 0;
  a[o + 8] = zx * len; a[o + 9] = zy * len; a[o + 10] = zz * len; a[o + 11] = 0;
  a[o + 12] = (ax + bx) * 0.5; a[o + 13] = (ay + by) * 0.5; a[o + 14] = (az + bz) * 0.5; a[o + 15] = 1;
}

function setC(m, i, hex, k) {
  const a = m.instanceColor.array;
  const o = i * 3;
  a[o] = ((hex >> 16) & 255) * k / 255;
  a[o + 1] = ((hex >> 8) & 255) * k / 255;
  a[o + 2] = (hex & 255) * k / 255;
}

function finish(m, n) {
  m.count = n;
  m.visible = n > 0;
  if (n > 0) {
    m.instanceMatrix.needsUpdate = true;
    m.instanceColor.needsUpdate = true;
  }
}
// @endhot

export function createKitFxView(scene) {
  if (res === null) { res = buildResources(); initQ(); }
  const root = new THREE.Group();
  scene.add(root);
  let parentScene = scene;
  const mUnder = makeInst(res.crescent, res.under, SLASH_CAP, root);
  const mSlash = makeInst(res.crescent, res.add, SLASH_CAP, root);
  mSlash.renderOrder = 2;
  const mBeam = makeInst(res.streak, res.addPlain, BEAM_CAP, root);
  const mRing = makeInst(res.ring, res.addPlain, RING_CAP, root);
  const mBody = makeInst(res.body, res.addPlain, BODY_CAP, root);
  const mFloor = makeInst(res.ring, res.addPlain, FLOOR_CAP, root);
  const recs = new Float32Array(REC_CAP * REC);   // 사라진 칸은 수명 0
  let t = 0;

  // @hot
  function push(kind, x, y, z, a, b, c, life, hex, style) {
    let slot = -1;
    let oldest = 0;
    let oldAge = -1;
    for (let i = 0; i < REC_CAP; i++) {
      const o = i * REC;
      if (recs[o + 8] <= 0 || recs[o + 7] >= recs[o + 8]) { slot = i; break; }
      if (recs[o + 7] > oldAge) { oldAge = recs[o + 7]; oldest = i; }
    }
    if (slot < 0) slot = oldest;
    const o = slot * REC;
    recs[o] = kind; recs[o + 1] = x; recs[o + 2] = y; recs[o + 3] = z; recs[o + 4] = a; recs[o + 5] = b; recs[o + 6] = c;
    recs[o + 7] = 0; recs[o + 8] = life; recs[o + 9] = hex; recs[o + 10] = style;
  }

  // 이번 프레임의 fx 중 인양사 번호 구간(41~46)을 효과 기록으로 옮긴다. 근접 인양사는 보조 무장의 총구 줄기를 칼 기운으로 바꿔 기록한다.
  function consume(run) {
    const list = run.fx.list;
    const cnt = run.fx.count;
    const hex = CHAR_HEX[run.charId] === undefined ? 0xFFFFFF : CHAR_HEX[run.charId];
    const melee = MELEE_CHARS[run.charId] === true;
    for (let i = 0; i < cnt; i++) {
      const f = list[i];
      switch (f.type) {
        case FX.SLASH: push(K_SLASH, f.x, f.y, f.z, f.a, f.b, f.c, (f.ref % 8) === SLASH_STYLE.WHIRL_END ? SLASH_LIFE * 1.6 : SLASH_LIFE, hex, f.ref % 8); break;
        case FX.THRUST: push(K_THRUST, f.x, f.y, f.z, f.a, f.b, f.c, SLASH_LIFE, hex, 0); break;
        case FX.KIT_BEAM: push(K_BEAM, f.x, f.y, f.z, f.a, f.b, f.c, BEAM_LIFE, hex, 0); break;
        case FX.KIT_RING: push(K_RING, f.x, f.y, f.z, f.a, f.b, f.c, RING_LIFE, hex, 0); break;
        case FX.MARK_POP: push(K_POP, f.x, f.y, f.z, 0, 0, 0, POP_LIFE, hex, 0); break;
        case FX.CUT_X: push(K_CUT, f.x, f.y, f.z, f.a, f.b, 0, CUT_LIFE * (f.b > 0.5 ? 1.4 : 1), hex, 0); break;
        case FX.SIDE_BEAM:
          if (melee && f.ref !== 'arc') {
            const dx = f.a - f.x, dy = f.b - f.y, dz = f.c - f.z;
            const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
            push(K_WAVE, f.x, f.y, f.z, f.a, f.b, f.c, 0.04 + len / WAVE_SPEED, hex, 0);
          }
          break;
        default: break;
      }
    }
  }

  // 베기 자국 하나(흰 심과 밑판). 모양마다 기울기와 도는 방향이 다르다. u는 0에서 1로 가는 진행도, k는 1에서 0으로 가는 남은 비율.
  // 돌수록 심의 호가 짧아져(꼬리가 따라붙어) 얇아져 보인다.
  let ns = 0, nu = 0;
  function slashOne(x, y, z, face, roll, spin, sx, sz, k, u, col, under) {
    if (ns < SLASH_CAP) {
      const tail = 1 - 0.45 * u;
      setQ(mSlash, ns, x, y, z, sx * tail, sz, face, roll, spin);
      setC(mSlash, ns, u < 0.35 ? 0xFFFFFF : col, k * 1.5);
      ns++;
    }
    if (under && nu < SLASH_CAP) {
      setQ(mUnder, nu, x, y - 0.03, z, sx * (0.4 + 0.6 * k), sz * 1.05, face, roll, spin);
      setC(mUnder, nu, UNDER_HEX, 1);
      nu++;
    }
  }

  // 호의 반지름은 칼끝이 지나는 거리(사거리의 0.62배)다. 사거리 끝까지 그리면 바닥의 큰 고리처럼 보인다.
  function drawSlash(style, x, y, z, a, b, k, col) {
    const u = 1 - k;
    const e = 1 - k * k * k;   // 처음에 빠르고 끝에 느려지는 휘두름
    const R = b * 0.62;
    if (style === SLASH_STYLE.RIGHT) slashOne(x, y + 0.35, z, a, 0.55, -0.75 + 1.5 * e, R * 0.9, R, k, u, col, true);
    else if (style === SLASH_STYLE.LEFT) slashOne(x, y + 0.35, z, a, -0.55, 0.75 - 1.5 * e, R * 0.9, R, k, u, col, true);
    else if (style === SLASH_STYLE.DOWN) slashOne(x, y + 0.6, z, a, 1.35, 0.85 - 1.7 * e, 1.7, R * 1.1, k, u, col, true);
    else if (style === SLASH_STYLE.CLEAVE) slashOne(x, y, z, a, 0.15, -0.3 + 0.6 * e, b * 0.7, b * (0.9 + 0.2 * u), k, u, col, true);
    else if (style === SLASH_STYLE.WHIRL_END) {
      const r = b * (0.7 + 0.3 * e);
      for (let j = 0; j < 3; j++) slashOne(x, y, z, a + j * 2.094 + 3.2 * e, 0.12, 0, r, r, k, u, col, j === 0);
    }
  }

  function sync(run, dt) {
    t += dt;
    const hex = CHAR_HEX[run.charId] === undefined ? 0xFFFFFF : CHAR_HEX[run.charId];
    ns = 0; nu = 0;
    let nb = 0, nr = 0, nbody = 0, nf = 0;
    // 효과 기록
    for (let i = 0; i < REC_CAP; i++) {
      const o = i * REC;
      const life = recs[o + 8];
      if (life <= 0) continue;
      const age = recs[o + 7] + dt;
      recs[o + 7] = age;
      if (age >= life) { recs[o + 8] = 0; continue; }
      const k = 1 - age / life;
      const kind = recs[o];
      const x = recs[o + 1], y = recs[o + 2], z = recs[o + 3];
      const a = recs[o + 4], b = recs[o + 5], c = recs[o + 6];
      const col = recs[o + 9] | 0;
      if (kind === K_SLASH) {
        drawSlash(recs[o + 10], x, y, z, a, b, k, col);
      } else if (kind === K_CUT) {
        // X자 자국: 적 앞에서 엇갈린 두 줄. 처음 30%에 다 그어지고 남은 시간에 가늘어진다
        const big = b > 0.5 ? 1.5 : 1;
        const g = ((1 - k) < 0.3 ? (1 - k) / 0.3 : 1) * big * 0.75;
        const hx = Math.cos(a) * g, hz = -Math.sin(a) * g;
        const w = 0.03 + 0.07 * k * big;
        if (nb < BEAM_CAP) { setBeam(mBeam, nb, x - hx, y - g, z - hz, x + hx, y + g, z + hz, w); setC(mBeam, nb, k > 0.6 ? 0xFFFFFF : col, k * 1.6); nb++; }
        if (nb < BEAM_CAP) { setBeam(mBeam, nb, x - hx, y + g, z - hz, x + hx, y - g, z + hz, w); setC(mBeam, nb, k > 0.6 ? 0xFFFFFF : col, k * 1.6); nb++; }
      } else if (kind === K_WAVE) {
        // 칼 기운: 시작점에서 끝점으로 날아가는 작은 초승달
        const u = 1 - k;
        const px = x + (a - x) * u, py = y + (b - y) * u, pz = z + (c - z) * u;
        if (ns < SLASH_CAP) {
          setQ(mSlash, ns, px, py, pz, 0.75, 0.75, Math.atan2(a - x, c - z), 0.45, 0);
          setC(mSlash, ns, col, 1.3);
          ns++;
        }
      } else if (kind === K_THRUST) {
        if (nb < BEAM_CAP) {
          const fx = Math.sin(a), fz = Math.cos(a);
          setBeam(mBeam, nb, x, y, z, x + fx * b, y, z + fz * b, c * 0.5 * k + 0.06);
          setC(mBeam, nb, col, k * 1.2);
          nb++;
        }
      } else if (kind === K_BEAM) {
        if (nb < BEAM_CAP) {
          setBeam(mBeam, nb, x, y, z, a, b, c, 0.07 + 0.08 * k);
          setC(mBeam, nb, col, k * 1.1);
          nb++;
        }
      } else if (kind === K_RING) {
        if (nr < RING_CAP) {
          const rr = a * (0.55 + 0.45 * (1 - k));
          setM(mRing, nr, x, y, z, rr, 1, rr, 0);
          setC(mRing, nr, col, k);
          nr++;
        }
      } else if (kind === K_POP) {
        if (nr < RING_CAP) {
          const rr = 0.3 + 1.4 * (1 - k);
          setM(mRing, nr, x, y - 0.5, z, rr, 1, rr, 0);
          setC(mRing, nr, 0xFFFFFF, k);
          nr++;
        }
        if (nbody < BODY_CAP) {
          const s = 0.5 * k + 0.1;
          setM(mBody, nbody, x, y, z, s, s * 1.6, s, t * 9);
          setC(mBody, nbody, col, k * 1.3);
          nbody++;
        }
      }
    }
    // 칼춤: 몸 주변을 서로 다른 높이와 방향으로 도는 칼날 궤적 3겹, 바닥의 원형 바람 자국
    const p = run.player;
    if (HAS_WHIRL[run.charId] && p.kitT[0] > 0) {
      const left = p.kitT[0];
      const fade = left < 0.12 ? left / 0.12 : (WHIRL.dur - left < 0.08 ? (WHIRL.dur - left) / 0.08 : 1);
      const R = WHIRL.radius;
      for (let j = 0; j < 3; j++) {
        const r = R * (0.42 + 0.2 * j);
        const dir = j === 1 ? -1 : 1;
        const roll = j === 0 ? 0.24 : j === 1 ? -0.2 : 0.1;
        slashOne(p.x, p.y + 0.45 + 0.5 * j, p.z, t * 15 * dir + j * 2.1, roll, 0, r * 0.9, r, fade, 0.3, j === 1 ? 0xFFFFFF : hex, false);
      }
      if (ns < SLASH_CAP) {
        setQ(mSlash, ns, p.x, p.y + 0.08, p.z, R * 0.95, R, -t * 9, 0, 0);
        setC(mSlash, ns, hex, 0.2 * fade);
        ns++;
      }
      if (ns < SLASH_CAP) {
        setQ(mSlash, ns, p.x, p.y + 0.08, p.z, R * 0.95, R, -t * 9 + Math.PI, 0, 0);
        setC(mSlash, ns, hex, 0.2 * fade);
        ns++;
      }
      if (nf < FLOOR_CAP) {
        const rr = R * (0.96 + 0.04 * Math.sin(t * 20));
        setM(mFloor, nf, p.x, p.y + 0.07, p.z, rr, 1, rr, 0);
        setC(mFloor, nf, hex, 0.3 * fade);
        nf++;
      }
    }
    // 표식 마름모: 표식 붙은 적 머리 위에서 돈다. 끝나갈수록 깜박인다.
    for (let i = 0; i <= ENEMY_CAP && nbody < BODY_CAP; i++) {
      const e = i < ENEMY_CAP ? run.enemies[i] : run.boss;
      if (!e.alive || !(e.markT > 0)) continue;
      const bob = 0.08 * Math.sin(t * 5 + i);
      const blink = e.markT < 1 ? 0.55 + 0.45 * Math.sin(t * 24) : 1;
      setM(mBody, nbody, e.x, e.y + e.height + 0.7 + bob, e.z, 0.2, 0.34, 0.2, t * 3 + i);
      setC(mBody, nbody, hex, blink);
      nbody++;
    }
    // 놓는 것
    const dl = run.deploys;
    for (let i = 0; i < dl.length; i++) {
      const d = dl[i];
      if (!d.active) continue;
      const kind = d.kind;
      if (kind === DEPLOY.TURRET && nbody < BODY_CAP && nf < FLOOR_CAP) {
        setM(mBody, nbody, d.x, d.y + 0.7, d.z, 0.34, 0.7, 0.34, t * 2);
        setC(mBody, nbody, hex, 0.9);
        nbody++;
        setM(mFloor, nf, d.x, d.y + 0.08, d.z, 0.9, 1, 0.9, 0);
        setC(mFloor, nf, hex, 0.5);
        nf++;
      } else if (kind === DEPLOY.TRAP && nf < FLOOR_CAP) {
        const armed = d.armT <= 0;
        const rr = armed ? 0.9 + 0.1 * Math.sin(t * 8) : 0.6;
        setM(mFloor, nf, d.x, d.y + 0.08, d.z, rr, 1, rr, t);
        setC(mFloor, nf, hex, armed ? 0.9 : 0.35);
        nf++;
        if (nbody < BODY_CAP && armed) {
          setM(mBody, nbody, d.x, d.y + 0.22, d.z, 0.16, 0.16, 0.16, t * 4);
          setC(mBody, nbody, hex, 0.5 + 0.5 * Math.sin(t * 10));
          nbody++;
        }
      } else if (kind === DEPLOY.NEST && nbody < BODY_CAP && nf < FLOOR_CAP) {
        setM(mBody, nbody, d.x, d.y + 0.9 + 0.1 * Math.sin(t * 3), d.z, 0.4, 0.55, 0.4, t);
        setC(mBody, nbody, hex, 1);
        nbody++;
        setM(mFloor, nf, d.x, d.y + 0.08, d.z, 1.1, 1, 1.1, 0);
        setC(mFloor, nf, hex, 0.5);
        nf++;
      } else if (kind === DEPLOY.SEEKER && nbody < BODY_CAP) {
        setM(mBody, nbody, d.x, d.y, d.z, 0.16, 0.16, 0.16, t * 12);
        setC(mBody, nbody, hex, 1.2);
        nbody++;
      } else if (kind === DEPLOY.AREA && nf < FLOOR_CAP) {
        setM(mFloor, nf, d.x, d.y + 0.1, d.z, d.radius, 1, d.radius, t * 4);
        setC(mFloor, nf, hex, 0.55 + 0.25 * Math.sin(t * 10));
        nf++;
      } else if (kind === DEPLOY.LINE && nb < BEAM_CAP) {
        setBeam(mBeam, nb, d.x, d.y + 0.3, d.z, d.bx, d.y + 0.3, d.bz, 0.08);
        setC(mBeam, nb, hex, 0.7 + 0.3 * Math.sin(t * 6));
        nb++;
      }
    }
    finish(mSlash, ns);
    finish(mUnder, nu);
    finish(mBeam, nb);
    finish(mRing, nr);
    finish(mBody, nbody);
    finish(mFloor, nf);
  }
  // @endhot

  function attach(newScene) {
    if (parentScene) parentScene.remove(root);
    parentScene = newScene;
    newScene.add(root);
  }

  function dispose() {
    if (parentScene) parentScene.remove(root);
    parentScene = null;
    const all = [mSlash, mUnder, mBeam, mRing, mBody, mFloor];
    for (let i = 0; i < all.length; i++) { root.remove(all[i]); all[i].dispose(); }
  }

  return { sync, consume, attach, dispose };
}
