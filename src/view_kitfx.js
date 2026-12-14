// 인양사 스킬 그림: 베기 자국, 찌르기 자국, 인양사 색 빛줄기와 고리, 표식 마름모, 놓는 것(포대, 덫, 등지, 반디, 회오리, 올무 줄).
// 브라우저 모듈. 전역 THREE(r128)를 쓴다. 설계 CHARACTER_DESIGN 5.3, 5.4.
// 그리기 호출 6개: 베기 자국, 빛줄기, 고리, 표식과 놓는 것의 몸(마름모), 놓는 것 바닥 고리. 재질은 가산 혼합 1종이다.
import { FX, DEPLOY, ENEMY_CAP } from './constants.js';
import { CHARACTERS } from './kits.js';

const REC = 10;               // 효과 기록 한 칸의 숫자 수: 종류, x, y, z, a, b, c, 나이, 수명, 색
const REC_CAP = 48;
const K_SLASH = 1, K_RING = 2, K_BEAM = 3, K_THRUST = 4, K_POP = 5;
const SLASH_CAP = 16, BEAM_CAP = 40, RING_CAP = 36, BODY_CAP = 48, FLOOR_CAP = 14;
const SLASH_LIFE = 0.14, RING_LIFE = 0.35, BEAM_LIFE = 0.12, POP_LIFE = 0.3;
const CRESCENT_ARC = 120 * Math.PI / 180;

const CHAR_HEX = {};
for (const id of Object.keys(CHARACTERS)) CHAR_HEX[id] = parseInt(CHARACTERS[id].fx.slice(1), 16);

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
    const thick = 0.55 * (1 - u * u);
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
  return { crescent, ring, streak, body, add, addPlain };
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
  if (res === null) res = buildResources();
  const root = new THREE.Group();
  scene.add(root);
  let parentScene = scene;
  const mSlash = makeInst(res.crescent, res.add, SLASH_CAP, root);
  const mBeam = makeInst(res.streak, res.addPlain, BEAM_CAP, root);
  const mRing = makeInst(res.ring, res.addPlain, RING_CAP, root);
  const mBody = makeInst(res.body, res.addPlain, BODY_CAP, root);
  const mFloor = makeInst(res.ring, res.addPlain, FLOOR_CAP, root);
  const recs = new Float32Array(REC_CAP * REC);   // 사라진 칸은 수명 0
  let t = 0;

  // @hot
  function push(kind, x, y, z, a, b, c, life, hex) {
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
    recs[o + 7] = 0; recs[o + 8] = life; recs[o + 9] = hex;
  }

  // 이번 프레임의 fx 중 인양사 번호 구간(41~45)을 효과 기록으로 옮긴다.
  function consume(run) {
    const list = run.fx.list;
    const cnt = run.fx.count;
    const hex = CHAR_HEX[run.charId] === undefined ? 0xFFFFFF : CHAR_HEX[run.charId];
    for (let i = 0; i < cnt; i++) {
      const f = list[i];
      switch (f.type) {
        case FX.SLASH: push(K_SLASH, f.x, f.y, f.z, f.a, f.b, f.c, SLASH_LIFE, hex); break;
        case FX.THRUST: push(K_THRUST, f.x, f.y, f.z, f.a, f.b, f.c, SLASH_LIFE * 1.2, hex); break;
        case FX.KIT_BEAM: push(K_BEAM, f.x, f.y, f.z, f.a, f.b, f.c, BEAM_LIFE, hex); break;
        case FX.KIT_RING: push(K_RING, f.x, f.y, f.z, f.a, f.b, f.c, RING_LIFE, hex); break;
        case FX.MARK_POP: push(K_POP, f.x, f.y, f.z, 0, 0, 0, POP_LIFE, hex); break;
        default: break;
      }
    }
  }

  function sync(run, dt) {
    t += dt;
    const hex = CHAR_HEX[run.charId] === undefined ? 0xFFFFFF : CHAR_HEX[run.charId];
    let ns = 0, nb = 0, nr = 0, nbody = 0, nf = 0;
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
        // 호가 120도보다 넓으면 같은 초승달을 어긋나게 겹쳐 넓힌다
        const extra = c > CRESCENT_ARC + 0.05 ? (c - CRESCENT_ARC) * 0.5 : 0;
        const grow = 0.9 + 0.2 * (1 - k);
        const reps = extra > 0 ? 2 : 1;
        for (let r = 0; r < reps && ns < SLASH_CAP; r++) {
          const off = reps === 1 ? 0 : (r === 0 ? -extra : extra);
          setM(mSlash, ns, x, y, z, b * grow, 1, b * grow, a + off);
          setC(mSlash, ns, col, k * 1.4);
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
    const all = [mSlash, mBeam, mRing, mBody, mFloor];
    for (let i = 0; i < all.length; i++) { root.remove(all[i]); all[i].dispose(); }
  }

  return { sync, consume, attach, dispose };
}
