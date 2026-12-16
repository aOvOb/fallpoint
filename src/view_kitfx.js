// 인양사 스킬 그림: 베기 자국, 찌르기 자국, 인양사 색 빛줄기와 고리, 표식 마름모, 놓는 것(포대, 덫, 등지, 반디, 회오리, 올무 줄).
// 브라우저 모듈. 전역 THREE(r128)를 쓴다. 설계 CHARACTER_DESIGN 5.3, 5.4.
// 그리기 호출 10개: 베기 자국(흰 심), 베기 자국 밑판(어두운 자주), 빛줄기, 고리, 표식과 놓는 것의 몸(마름모), 놓는 것 바닥 고리,
// 포대의 받침, 머리(방패판), 포신. 재질은 가산 혼합 2종, 일반 혼합 1종(밑판), 불투명 1종(포대)이다.
// 포대: 세 다리 받침 위에서 머리가 적 쪽으로 돌고, 쏠 때 포신이 뒤로 밀렸다 돌아오며 포구에 섬광(마름모)이 번쩍인다.
// 근접 인양사(MELEE_CHARS)는 보조 무장의 총구 줄기 대신 날아가는 칼 기운(작은 초승달)을 그린다. view_fx가 총구 줄기를 건너뛴다.
import { FX, DEPLOY, DEPLOY_MODE, DEPLOY_CAP, ENEMY_CAP, SLASH_STYLE } from './constants.js';
import { CHARACTERS, MELEE_CHARS } from './kits.js';
import { SKILL_DEFS } from './skilldefs.js';
import { markGlow } from './glow.js';

const REC = 11;               // 효과 기록 한 칸의 숫자 수: 종류, x, y, z, a, b, c, 나이, 수명, 색, 모양
const REC_CAP = 96;
const K_SLASH = 1, K_RING = 2, K_BEAM = 3, K_THRUST = 4, K_POP = 5, K_CUT = 6, K_WAVE = 7, K_FLICK = 8, K_ARROW = 9;
const SLASH_CAP = 32, BEAM_CAP = 64, RING_CAP = 36, BODY_CAP = 48, FLOOR_CAP = 14;
const SLASH_LIFE = 0.22, RING_LIFE = 0.35, BEAM_LIFE = 0.12, POP_LIFE = 0.3, CUT_LIFE = 0.24, WAVE_SPEED = 70;
const ARROW_LIFE = 0.6, ARROW_FLY = 0.5, ARROW_TAIL = 7;   // 깃 화살: 전체 시간(초), 그중 날아가는 비율, 꼬리 길이(m). 24 m를 0.3초에 난다
const CRESCENT_ARC = 120 * Math.PI / 180;
const UNDER_HEX = 0x3A1238;   // 베기 자국 밑판 색(어두운 자주). 밝은 바닥에서도 자국이 읽히게 한다
const WHIRL = SKILL_DEFS.whirl;
const FLICK_LIFE = 0.2;       // 번개 칼춤 한 번 베기의 줄기와 작은 초승달이 남는 시간(초)
const FLICK_TURN = 110 * Math.PI / 180;   // 번개 칼춤 초승달이 베기마다 도는 각
// 포대 그림 값. 길이는 m다. 머리 중심 높이 1.1 m는 kit_core.js의 포대 총구 높이(1.2 m) 아래 한 뼘이다.
const TURRET_CAP = 6;           // 한 번에 그리는 포대 수 상한
const T_SCALE = 1.15;           // 모델 배율(인양사 허리 위로 눈에 띄게)
const T_HEAD_Y = 1.1;           // 머리 중심 높이(배율 전)
const T_TURN = 14;              // 머리가 적 쪽으로 도는 빠르기(라디안/초)
const T_SCAN = 0.7;             // 쏠 적이 없을 때 머리가 천천히 도는 빠르기(라디안/초)
const T_IDLE = 1.2;             // 마지막 사격 뒤 이 시간이 지나면 둘러보기 시작한다(초)
const T_RECOIL_LIFE = 0.14;     // 포신이 밀렸다 돌아오는 시간(초)
const T_RECOIL_DIST = 0.2;      // 포신이 밀리는 거리
const T_FLASH_LIFE = 0.07;      // 포구 섬광 시간(초)
const T_MUZZLE_Z = 1.0;         // 머리 중심에서 포구까지 앞쪽 거리
const T_BARREL_X = 0.14;        // 포신 두 개의 가운데에서 옆으로 떨어진 거리
const T_BARREL_Y = 0.04;        // 머리 중심에서 포신 높이
const FLASH_HEX = 0xFFE9A0;
const TAU = Math.PI * 2;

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
  const turret = buildTurretGeos();
  const solid = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: 0x2a1a08 });
  return { crescent, ring, streak, body, add, addPlain, under, solid, tBase: turret.base, tHead: turret.head, tBarrel: turret.barrel };
}

// 포대 지오메트리 세 조각을 만든다. 정점 색을 굽고(재질은 정점 색 + 인스턴스 색), 앞은 +z, 위는 +y다. 판 시작 때 한 번만 부른다.
//  base: 세 다리 받침과 바닥 위 원통 축. 머리는 이 위에서 돈다.
//  head: 머리 몸통, 윗판, 앞 방패판, 옆 탄약 상자. 원점이 머리 중심이다.
//  barrel: 굵은 포신 2개와 포구 테. 원점이 머리 중심이고 +z로 뻗는다. 쏠 때 이 조각만 뒤로 민다.
function buildTurretGeos() {
  const STEEL = 0x596075, DARK = 0x353a48, ORANGE = 0xFF8A1F, ORANGE2 = 0xE06A10, RIM = 0xFFE9A0;
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
  const _up = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3(), _c = new THREE.Color();
  const parts = [];
  function add(list, geo, x, y, z, hex) { list.push({ geo, x, y, z, q: null, hex }); }
  function addQ(list, geo, x, y, z, q, hex) { list.push({ geo, x, y, z, q, hex }); }
  function merge(list) {
    const pos = [], nor = [], col = [];
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      const g = it.geo.index ? it.geo.toNonIndexed() : it.geo.clone();
      _p.set(it.x, it.y, it.z);
      if (it.q) _q.copy(it.q); else _q.set(0, 0, 0, 1);
      _m.compose(_p, _q, _s);
      g.applyMatrix4(_m);
      const pa = g.attributes.position.array, na = g.attributes.normal.array;
      _c.setHex(it.hex);
      for (let j = 0; j < pa.length; j++) { pos.push(pa[j]); nor.push(na[j]); }
      for (let j = 0; j < pa.length / 3; j++) col.push(_c.r, _c.g, _c.b);
      g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return out;
  }
  // 받침: 세 다리(위 꼭지에서 바닥으로 벌어짐)와 발판, 가운데 축과 주황 테
  const base = [];
  const TOP_Y = 0.8, FOOT_R = 0.72;
  for (let k = 0; k < 3; k++) {
    const th = Math.PI / 2 + k * Math.PI * 2 / 3;
    const fx = Math.cos(th) * FOOT_R, fz = Math.sin(th) * FOOT_R;
    _d.set(fx, 0.05 - TOP_Y, fz);
    const len = _d.length();
    _q.setFromUnitVectors(_up, _d.normalize());
    addQ(base, new THREE.CylinderGeometry(0.06, 0.085, len, 6), fx * 0.5, (TOP_Y + 0.05) * 0.5, fz * 0.5, _q.clone(), STEEL);
    add(base, new THREE.CylinderGeometry(0.13, 0.15, 0.05, 6), fx, 0.025, fz, ORANGE2);
  }
  add(base, new THREE.CylinderGeometry(0.27, 0.3, 0.24, 8), 0, TOP_Y - 0.02, 0, DARK);
  add(base, new THREE.CylinderGeometry(0.31, 0.31, 0.06, 8), 0, TOP_Y + 0.08, 0, ORANGE);
  // 머리: 몸통, 주황 윗판, 앞 방패판(어두운 테두리 + 주황 판), 옆 탄약 상자, 뒤 손잡이
  const head = [];
  add(head, new THREE.BoxGeometry(0.56, 0.36, 0.6), 0, 0, -0.02, STEEL);
  add(head, new THREE.BoxGeometry(0.5, 0.06, 0.54), 0, 0.2, -0.02, ORANGE);
  add(head, new THREE.BoxGeometry(0.9, 0.62, 0.06), 0, 0.02, 0.36, DARK);
  add(head, new THREE.BoxGeometry(0.8, 0.52, 0.07), 0, 0.02, 0.385, ORANGE);
  add(head, new THREE.BoxGeometry(0.2, 0.24, 0.34), 0.38, -0.06, -0.04, DARK);
  add(head, new THREE.BoxGeometry(0.3, 0.06, 0.06), 0, 0.12, -0.36, DARK);
  // 포신: 굵은 통 두 개, 뿌리의 주황 띠, 끝의 밝은 포구 테
  const barrel = [];
  _q.setFromUnitVectors(_up, new THREE.Vector3(0, 0, 1));
  for (let k = 0; k < 2; k++) {
    const x = k === 0 ? -T_BARREL_X : T_BARREL_X;
    const y = T_BARREL_Y;
    addQ(barrel, new THREE.CylinderGeometry(0.085, 0.095, 0.96, 8), x, y, 0.5, _q.clone(), DARK);
    addQ(barrel, new THREE.CylinderGeometry(0.105, 0.105, 0.09, 8), x, y, 0.3, _q.clone(), ORANGE);
    addQ(barrel, new THREE.CylinderGeometry(0.115, 0.115, 0.1, 8), x, y, 0.96, _q.clone(), RIM);
  }
  parts.push(merge(base), merge(head), merge(barrel));
  return { base: parts[0], head: parts[1], barrel: parts[2] };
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
  if (mat === res.add || mat === res.addPlain) markGlow(m);   // 가산 혼합 이펙트는 번진다(미술 방향 2.1)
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
    m.instanceMatrix.updateRange.count = n * 16;   // 쓴 앞부분만 올린다
    m.instanceColor.updateRange.count = n * 3;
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
  const mTBase = makeInst(res.tBase, res.solid, TURRET_CAP, root);
  const mTHead = makeInst(res.tHead, res.solid, TURRET_CAP, root);
  const mTBarrel = makeInst(res.tBarrel, res.solid, TURRET_CAP, root);
  // 포대 칸별 상태(놓는 것 풀 칸 번호가 열쇠). 칸이 새 포대로 바뀌면(serial이 다르면) 처음부터 다시 시작한다.
  const tSerial = new Int32Array(DEPLOY_CAP);
  const tYaw = new Float32Array(DEPLOY_CAP);      // 머리가 지금 향한 각(y축)
  const tGoal = new Float32Array(DEPLOY_CAP);     // 머리가 향하려는 각
  const tRecoil = new Float32Array(DEPLOY_CAP);   // 쏜 뒤 지난 시간(초). 큰 값이면 가만히 있는 것
  const tIdle = new Float32Array(DEPLOY_CAP);     // 마지막 사격 뒤 지난 시간(초)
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

  // 포대 칸이 새 포대로 바뀌었으면 상태를 처음으로 되돌린다
  function turretSlot(d, i) {
    if (tSerial[i] === d.serial) return;
    tSerial[i] = d.serial;
    tYaw[i] = 0; tGoal[i] = 0; tRecoil[i] = 9; tIdle[i] = 9;
  }

  // 포대의 사격(빛줄기 fx의 시작점이 포대 위치)을 찾아 머리 각을 정하고 반동과 섬광을 시작한다
  function noteShot(run, f) {
    const dl = run.deploys;
    for (let i = 0; i < dl.length; i++) {
      const d = dl[i];
      if (!d.active || d.kind !== DEPLOY.TURRET) continue;
      if (Math.abs(d.x - f.x) > 0.05 || Math.abs(d.z - f.z) > 0.05) continue;
      turretSlot(d, i);
      tGoal[i] = Math.atan2(f.a - f.x, f.c - f.z);
      tRecoil[i] = 0;
      tIdle[i] = 0;
      return;
    }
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
        case FX.KIT_BEAM:
          if (f.ref === 1) push(K_ARROW, f.x, f.y, f.z, f.a, f.b, f.c, ARROW_LIFE, hex, 0);   // 깃 화살(ref 1)은 날아가는 화살로 그린다
          else { push(K_BEAM, f.x, f.y, f.z, f.a, f.b, f.c, BEAM_LIFE, hex, 0); noteShot(run, f); }
          break;
        case FX.KIT_RING: push(K_RING, f.x, f.y, f.z, f.a, f.b, f.c, RING_LIFE, hex, 0); break;
        case FX.MARK_POP: push(K_POP, f.x, f.y, f.z, 0, 0, 0, POP_LIFE, hex, 0); break;
        case FX.CUT_X: push(K_CUT, f.x, f.y, f.z, f.a, f.b, 0, CUT_LIFE * (f.b > 0.5 ? 1.4 : 1), hex, 0); break;
        case FX.FLURRY:
          // 번개 칼춤: 한 번 베기는 직전 자리에서 적까지 굵은 줄기, X자 자국, 베기마다 110도씩 도는 작은 초승달. 마무리는 시전한 자리에서 끝 위치까지 줄기
          if (f.ref < 8) {
            push(K_BEAM, f.a, f.b, f.c, f.x, f.y, f.z, FLICK_LIFE, hex, 1);
            push(K_CUT, f.x, f.y, f.z, Math.atan2(f.x - f.a, f.z - f.c) + f.ref * 0.9, 0, 0, CUT_LIFE, hex, 0);
            push(K_FLICK, f.x, f.y, f.z, Math.atan2(f.x - f.a, f.z - f.c), f.ref * FLICK_TURN, 0, FLICK_LIFE, hex, 0);
          } else push(K_BEAM, f.a, f.b + 1, f.c, f.x, f.y + 1, f.z, FLICK_LIFE, hex, 1);
          break;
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
    let nb = 0, nr = 0, nbody = 0, nf = 0, nt = 0;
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
      } else if (kind === K_FLICK) {
        // 번개 칼춤 작은 초승달: 적 몸 앞에서 b만큼 기울어 한 번 휙 돈다
        const u = 1 - k;
        slashOne(x, y, z, a, b, -0.9 + 1.8 * (1 - k * k), 1.5, 1.6, k, u, col, false);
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
        // 인양사 색 빛줄기(포대 탄 등): 흰 쪽으로 섞은 가는 심과 폭 3배의 옅은 색 번짐 두 겹(미술 방향 2.3).
        // 모양 1(번개 칼춤 줄기)은 심을 0.12~0.36 m로 굵게 그린다(세트 설계 5.4: 폭 0.35 m 이상의 면)
        const wide = recs[o + 10] === 1 ? 3 : 1;
        if (nb < BEAM_CAP) {
          setBeam(mBeam, nb, x, y, z, a, b, c, wide > 1 ? 0.12 + 0.24 * k : 0.04 + 0.04 * k);
          setC(mBeam, nb, k > 0.5 ? 0xFFFFFF : col, k * 1.3);
          nb++;
        }
        if (nb < BEAM_CAP) {
          setBeam(mBeam, nb, x, y, z, a, b, c, (0.07 + 0.08 * k) * 3 * (wide > 1 ? 1.6 : 1));
          setC(mBeam, nb, col, k * 0.35);
          nb++;
        }
      } else if (kind === K_ARROW) {
        // 깃 화살: 앞 절반 시간에 시작점에서 끝점으로 날아가는 밝은 화살촉과 7 m 꼬리, 뒤 절반에 꼬리가 따라붙으며 지나간 길이 옅게 남는다
        const dx = a - x, dy = b - y, dz = c - z;
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        const u = 1 - k;
        const fly = u / ARROW_FLY;
        const hf = fly > 1 ? 1 : fly;   // 화살촉이 간 비율
        const tl = ARROW_TAIL / len < 1 ? ARROW_TAIL / len : 1;   // 꼬리 길이의 비율
        let tf = hf - tl;   // 꼬리 끝이 간 비율
        if (tf < 0) tf = 0;
        if (fly > 1) { const w = (u - ARROW_FLY) / (1 - ARROW_FLY); tf = (1 - tl) * (1 - w) + w; }
        const hx = x + dx * hf, hy = y + dy * hf, hz = z + dz * hf;
        const tx = x + dx * tf, ty = y + dy * tf, tz = z + dz * tf;
        const fade = fly > 1 ? 1 - (u - ARROW_FLY) / (1 - ARROW_FLY) : 1;
        if (nb + 3 <= BEAM_CAP) {
          setBeam(mBeam, nb, tx, ty, tz, hx, hy, hz, 0.2);
          setC(mBeam, nb, 0xFFFFFF, 1.5 * fade);
          nb++;
          setBeam(mBeam, nb, tx, ty, tz, hx, hy, hz, 0.75);
          setC(mBeam, nb, col, 0.55 * fade);
          nb++;
          setBeam(mBeam, nb, x, y, z, hx, hy, hz, 0.06);
          setC(mBeam, nb, col, 0.4 * k);
          nb++;
        }
        if (nbody < BODY_CAP && fly <= 1) {
          setM(mBody, nbody, hx, hy, hz, 0.24, 0.24, 0.9, Math.atan2(dx, dz));
          setC(mBody, nbody, 0xFFFFFF, 1.6);
          nbody++;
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
    if (HAS_WHIRL[run.charId] && p.kitT[0] > 0 && p.skills[2] === 'whirl') {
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
    // 번개 칼춤 잔상: 몸이 사라진 동안 시전한 자리에 마름모가 떠서 돈다
    if (p.kitT[0] > 0 && p.skills[2] === 'flurry' && nbody < BODY_CAP) {
      const s = 0.45 + 0.08 * Math.sin(t * 30);
      setM(mBody, nbody, p.kitT[4], p.kitT[1] + 1, p.kitT[5], s, s * 1.8, s, t * 12);
      setC(mBody, nbody, hex, 0.9);
      nbody++;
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
      if (kind === DEPLOY.TURRET && d.mode === DEPLOY_MODE.ESCORT) {
        // 뜬 포대: 가람 어깨 뒤에 뜬 마름모가 위아래로 0.15 m 천천히 흔들리고, 몸 아래에 작은 고리 하나
        const bob = 0.15 * Math.sin(t * 2.4 + d.side);
        if (nbody < BODY_CAP) {
          setM(mBody, nbody, d.x, d.y + bob, d.z, 0.28, 0.44, 0.28, t * 2);
          setC(mBody, nbody, hex, 1.2);
          nbody++;
        }
        if (nr < RING_CAP) {
          setM(mRing, nr, d.x, d.y + bob - 0.45, d.z, 0.35, 1, 0.35, 0);
          setC(mRing, nr, hex, 0.7);
          nr++;
        }
      } else if (kind === DEPLOY.TURRET && nt < TURRET_CAP && nbody + 2 <= BODY_CAP && nf < FLOOR_CAP) {
        turretSlot(d, i);
        tRecoil[i] += dt;
        tIdle[i] += dt;
        // 머리: 쏘는 중이면 목표 각으로 빠르게, 한동안 안 쐈으면 천천히 둘러본다
        if (tIdle[i] > T_IDLE) {
          tYaw[i] += T_SCAN * dt;
        } else {
          let diff = tGoal[i] - tYaw[i];
          diff -= TAU * Math.round(diff / TAU);
          const step = T_TURN * dt;
          tYaw[i] += diff > step ? step : diff < -step ? -step : diff;
        }
        const yaw = tYaw[i];
        const sn = Math.sin(yaw), cs = Math.cos(yaw);
        const rk = tRecoil[i] < T_RECOIL_LIFE ? 1 - tRecoil[i] / T_RECOIL_LIFE : 0;
        const slide = T_RECOIL_DIST * rk * T_SCALE;
        setM(mTBase, nt, d.x, d.y, d.z, T_SCALE, T_SCALE, T_SCALE, 0);
        setC(mTBase, nt, 0xFFFFFF, 1);
        setM(mTHead, nt, d.x, d.y + T_HEAD_Y * T_SCALE, d.z, T_SCALE, T_SCALE, T_SCALE, yaw);
        setC(mTHead, nt, 0xFFFFFF, 1);
        setM(mTBarrel, nt, d.x - sn * slide, d.y + T_HEAD_Y * T_SCALE, d.z - cs * slide, T_SCALE, T_SCALE, T_SCALE, yaw);
        setC(mTBarrel, nt, 0xFFFFFF, 1);
        nt++;
        // 포구 섬광: 포신 두 개 끝에서 앞으로 길쭉한 마름모가 번쩍인다
        if (tRecoil[i] < T_FLASH_LIFE) {
          const kf = 1 - tRecoil[i] / T_FLASH_LIFE;
          const lz = (T_MUZZLE_Z + 0.2) * T_SCALE - slide;
          for (let sd = -1; sd <= 1; sd += 2) {
            const lx = sd * T_BARREL_X * T_SCALE;
            setM(mBody, nbody, d.x + lx * cs + lz * sn, d.y + (T_HEAD_Y + T_BARREL_Y) * T_SCALE, d.z - lx * sn + lz * cs, 0.1 + 0.07 * kf, 0.1 + 0.07 * kf, 0.3 + 0.25 * kf, yaw);
            setC(mBody, nbody, FLASH_HEX, 0.5 + 1.4 * kf);
            nbody++;
          }
        }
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
      } else if (kind === DEPLOY.SEEKER && d.mode === DEPLOY_MODE.QUEEN && nbody + 3 <= BODY_CAP) {
        // 왕반디: 반디 몸의 2.2배 마름모 하나와 둘레를 도는 작은 반디 2개
        setM(mBody, nbody, d.x, d.y, d.z, 0.35, 0.35, 0.35, t * 6);
        setC(mBody, nbody, hex, 1.4);
        nbody++;
        for (let j = 0; j < 2; j++) {
          const ang = t * 7 + j * Math.PI;
          setM(mBody, nbody, d.x + Math.sin(ang) * 0.7, d.y + 0.15 * Math.sin(t * 9 + j), d.z + Math.cos(ang) * 0.7, 0.12, 0.12, 0.12, t * 12);
          setC(mBody, nbody, hex, 1.1);
          nbody++;
        }
      } else if (kind === DEPLOY.SEEKER && nbody < BODY_CAP) {
        setM(mBody, nbody, d.x, d.y, d.z, 0.16, 0.16, 0.16, t * 12);
        setC(mBody, nbody, hex, 1.2);
        nbody++;
      } else if (kind === DEPLOY.AREA && d.mode === DEPLOY_MODE.COLUMN && nf + 2 <= FLOOR_CAP && nb + 8 <= BEAM_CAP) {
        // 회오리 기둥: 위로 길게 뻗은 흰 심과 넓은 색 번짐, 나선으로 올라가는 줄기 6개, 바닥 고리와 퍼지는 고리, 멈추는 높이(바닥 위 12 m)의 고리
        const R = d.radius;
        const top = d.y + 16;
        const pulse = 0.85 + 0.15 * Math.sin(t * 9);
        setBeam(mBeam, nb, d.x, d.y, d.z, d.x, top, d.z, 0.5);
        setC(mBeam, nb, 0xFFFFFF, 0.4 * pulse);
        nb++;
        setBeam(mBeam, nb, d.x, d.y, d.z, d.x, top, d.z, R * 1.3);
        setC(mBeam, nb, hex, 0.16 * pulse);
        nb++;
        for (let j = 0; j < 6; j++) {
          const ph = (t * 0.7 + j / 6) % 1;
          const h0 = ph * 13;
          const a0 = t * 3 + j * 1.0472 + h0 * 0.45;
          const a1 = a0 + 0.8;
          const rr = R * (0.55 + 0.3 * ph);
          setBeam(mBeam, nb, d.x + Math.cos(a0) * rr, d.y + h0, d.z + Math.sin(a0) * rr, d.x + Math.cos(a1) * rr, d.y + h0 + 2.4, d.z + Math.sin(a1) * rr, 0.14);
          setC(mBeam, nb, j % 2 === 0 ? 0xFFFFFF : hex, Math.sin(ph * Math.PI) * 1.1);
          nb++;
        }
        setM(mFloor, nf, d.x, d.y + 0.1, d.z, R, 1, R, t * 4);
        setC(mFloor, nf, hex, 0.6 + 0.2 * Math.sin(t * 10));
        nf++;
        const ph2 = (t * 0.8) % 1;
        const pr = R * (0.2 + 0.8 * ph2);
        setM(mFloor, nf, d.x, d.y + 0.12, d.z, pr, 1, pr, 0);
        setC(mFloor, nf, hex, 0.9 * (1 - ph2));
        nf++;
        if (nr < RING_CAP) {
          setM(mRing, nr, d.x, d.y + SKILL_DEFS.twister.riseCap, d.z, R, 1, R, 0);
          setC(mRing, nr, hex, 0.45);
          nr++;
        }
      } else if (kind === DEPLOY.AREA && d.mode === DEPLOY_MODE.CHASE && nf + 2 <= FLOOR_CAP && nb + 2 <= BEAM_CAP) {
        // 쫓는 빛기둥: 가는 빛기둥(흰 심과 인양사 색 번짐), 바닥 고리, 0.5초마다 안에서 밖으로 퍼지는 고리
        const rr = d.radius * (1 + run.player.stats.aoePct / 100);
        setBeam(mBeam, nb, d.x, d.y, d.z, d.x, d.y + 9, d.z, 0.35);
        setC(mBeam, nb, 0xFFFFFF, 0.8);
        nb++;
        setBeam(mBeam, nb, d.x, d.y, d.z, d.x, d.y + 9, d.z, 1.1);
        setC(mBeam, nb, hex, 0.35);
        nb++;
        setM(mFloor, nf, d.x, d.y + 0.1, d.z, rr, 1, rr, 0);
        setC(mFloor, nf, hex, 0.6);
        nf++;
        const ph = d.period > 0 ? 1 - d.tickT / d.period : 0;
        const pr = rr * (0.15 + 0.85 * (ph < 0 ? 0 : ph > 1 ? 1 : ph));
        setM(mFloor, nf, d.x, d.y + 0.12, d.z, pr, 1, pr, 0);
        setC(mFloor, nf, hex, 0.9 * (1 - ph));
        nf++;
      } else if (kind === DEPLOY.AREA && nf < FLOOR_CAP) {
        setM(mFloor, nf, d.x, d.y + 0.1, d.z, d.radius, 1, d.radius, t * 4);
        setC(mFloor, nf, hex, 0.55 + 0.25 * Math.sin(t * 10));
        nf++;
      } else if (kind === DEPLOY.LINE && d.mode === DEPLOY_MODE.LANE && nb + 8 <= BEAM_CAP) {
        // 바람길: 띠 양 가장자리에 빛줄기 2줄, 안쪽에 길 방향으로 흐르는 짧은 줄기 6개. 나래가 띠 위에 뜨면 발밑에 고리
        const lx = d.bx - d.x, lz = d.bz - d.z;
        const ll = Math.sqrt(lx * lx + lz * lz) || 1;
        const ux = lx / ll, uz = lz / ll;
        const sx = -uz * d.radius, sz = ux * d.radius;
        const y = d.y + 0.25;
        for (let sd = -1; sd <= 1; sd += 2) {
          setBeam(mBeam, nb, d.x + sx * sd, y, d.z + sz * sd, d.bx + sx * sd, y, d.bz + sz * sd, 0.12);
          setC(mBeam, nb, hex, 0.55);
          nb++;
        }
        for (let j = 0; j < 6; j++) {
          const ph = (t * 0.9 + j / 6) % 1;
          const a0 = ph * ll, a1 = a0 + 2.2 < ll ? a0 + 2.2 : ll;
          const off = ((j * 0.37) % 1 - 0.5) * 1.4 * d.radius;   // 띠 안 옆자리를 줄기마다 다르게
          const ox = -uz * off, oz = ux * off;
          setBeam(mBeam, nb, d.x + ux * a0 + ox, y + 0.3, d.z + uz * a0 + oz, d.x + ux * a1 + ox, y + 0.3, d.z + uz * a1 + oz, 0.09);
          setC(mBeam, nb, j % 2 === 0 ? 0xFFFFFF : hex, Math.sin(ph * Math.PI) * 0.9);
          nb++;
        }
        const px = p.x - d.x, pz = p.z - d.z;
        const along = px * ux + pz * uz;
        const side = px * -uz + pz * ux;
        if (!p.onGround && along >= 0 && along <= ll && side * side <= d.radius * d.radius && nr < RING_CAP) {
          setM(mRing, nr, p.x, p.y - 0.1, p.z, 0.7, 1, 0.7, 0);
          setC(mRing, nr, hex, 0.8);
          nr++;
        }
      } else if (kind === DEPLOY.LINE && d.mode === DEPLOY_MODE.DELTA && nb + 3 <= BEAM_CAP) {
        // 삼각 올무: 세 변에 빛줄기 한 줄씩
        const y = d.y + 0.3;
        const a = 0.7 + 0.3 * Math.sin(t * 6);
        setBeam(mBeam, nb, d.x, y, d.z, d.bx, y, d.bz, 0.08); setC(mBeam, nb, hex, a); nb++;
        setBeam(mBeam, nb, d.bx, y, d.bz, d.cx, y, d.cz, 0.08); setC(mBeam, nb, hex, a); nb++;
        setBeam(mBeam, nb, d.cx, y, d.cz, d.x, y, d.z, 0.08); setC(mBeam, nb, hex, a); nb++;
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
    finish(mTBase, nt);
    finish(mTHead, nt);
    finish(mTBarrel, nt);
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
    const all = [mSlash, mUnder, mBeam, mRing, mBody, mFloor, mTBase, mTHead, mTBarrel];
    for (let i = 0; i < all.length; i++) { root.remove(all[i]); all[i].dispose(); }
  }

  return { sync, consume, attach, dispose };
}
