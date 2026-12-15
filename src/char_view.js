// 인양사 모델 조립과 움직임. 브라우저 모듈. 전역 THREE(r128)를 쓴다. 설계 CHARACTER_DESIGN 5.3, 5.4.
// 부품 표(char_parts.js)를 마디별 지오메트리로 합치고, 마디 회전과 나부낌 조각 행렬을 매 프레임 숫자로 계산한다.
// 뼈대와 스키닝은 쓰지 않는다. 마디는 Object3D 부모 자식이다. 지오메트리는 인양사별로 처음 쓸 때 한 번 만든다.
// 그리기 호출: 몸통, 머리, 팔 2, 다리 2, 무기, 발광(그 마디에 발광 부품이 있을 때), 나부낌 조각 1, 덧붙임 1.
// weaponGlow가 참인 인양사는 무기의 발광 부품을 따로 발광 메시 1개로 그린다(칼날 선).
// bladeAim이 참인 인양사(노을)는 자세 표의 blade(팔 좌표의 칼끝 방향)로 칼을 돌리고, 넓은 면이 뒤(카메라 쪽)를 보게 한다.
// combo가 있는 인양사는 베기 3타를 타수별 시작과 끝 자세로 휘두른다(drv.comboN이 다음 타수다).
import { CHAR_PARTS, POSES, GAIT, JOINT_ORDER } from './char_parts.js';
import { markGlow } from './glow.js';

const NJ = JOINT_ORDER.length;
const COMBO_N = 11;         // 콤보 자세 한 칸의 숫자 수
// 상태 배열 칸 번호
const S_ROT = 0;            // 마디 회전 3 x NJ
const S_FIN = 18;
const S_FLAME = 19;
const S_WALK = 20;          // 걸음 주기
const S_CAST_AGE = 21;
const S_CAST_LEN = 22;
const S_CAST_SLOT = 23;
const S_LAND = 24;          // 착지 자세 남은 시간
const S_WAS_GROUND = 25;
const S_YAW = 26;
const S_YAW_RATE = 27;
const S_RECOIL = 28;
const S_SHOTS = 29;
const S_SQUASH = 30;
const S_SWING = 31;         // 베기 휘두르기 남은 시간(0이면 쉬는 중)
const S_SWING_N = 33;       // 베기 횟수(왼쪽, 오른쪽 번갈아 휘두르고 세 번째는 한 바퀴 돈다)
const S_SPIN = 34;          // 한 바퀴 도는 남은 시간
const S_ROLL = 75;          // 구르는 동안 지난 시간(rollSpin이 있는 인양사)
const S_FLEX = 36;          // 나부낌 마디 각(최대 16칸)
const S_TMP = 52;           // 목표 자세 작업 칸(3 x NJ + 2 + 칼 방향 3)
const S_BLADE = 76;         // 지금 칼끝 방향(팔 좌표) 3칸
const S_SWING_STYLE = 79;   // 지금 휘두르는 타수(0, 1, 2)
const STATE_SIZE = 84;
const NP = NJ * 3 + 5;      // 자세 한 줄의 칸 수: 마디 회전, fin, flame, 칼 방향 x, y, z

const ROLL_PIVOT = 0.9;     // 구르기 회전 중심 높이(모델 단위)
const CAST_LEN = [0.30, 0.35, 0.40];
const SWING_LEN = 0.26;     // 베기 휘두르기 전체 시간(앞 0.10초가 휘두르는 구간)
const SWING_HIT = 0.10;
const COMBO_LEN = 0.34;     // 3타 콤보 한 번의 시간: 들기 COMBO_UP, 휘두르기 COMBO_HIT까지, 나머지는 돌아오기
const COMBO_UP = 0.05;
const COMBO_HIT = 0.14;
const SPIN_LEN = 0.22;
const CAST_IN = 0.06;
const CAST_OUT = 0.14;
const POSE_RATE = 12;
const LAND_TIME = 0.14;
const RECOIL_TIME = 0.08;

let THREE_READY = false;
let SH = null;              // 공용 자원(재질, 기본 도형)
const MODELS = {};          // 인양사 id -> 지오메트리 묶음
let _o = null;
let _q = null;
let _bm = null, _bx = null, _by = null, _bz = null;   // 칼 방향 계산용(aimBlade)
let _rimTmp = null;

// 테두리 빛(림 라이트): 시선과 거의 직각인 면에 빛 색을 더한다. r128 lights_lambert_vertex의 geometry.normal, geometry.viewDir(시점 공간)을 쓴다.
// rim은 { color: { value: Color }, k: { value: 세기 } }. 같은 rim을 여러 재질이 나눠 쓰고, 값을 바꾸면 모두 바뀐다(미술 방향 2.7).
// rim.addColor가 있으면 넓은 테두리 값(1 - 시선과 법선의 내적)에 addColor를 곱해 바탕색과 상관없이 마지막 색에 더한다.
// vLightFront에 더한 몫은 바탕색이 곱해져서 어두운 인양사(노을)에서는 거의 안 보이기 때문이다.
export function addRim(mat, rim) {
  const add = rim.addColor !== undefined;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.rimColor = rim.color;
    shader.uniforms.rimK = rim.k;
    if (add) shader.uniforms.rimAdd = rim.addColor;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform vec3 rimColor;
        uniform float rimK;` + (add ? `
        uniform vec3 rimAdd;
        varying vec3 vRimAdd;` : ''))
      .replace('#include <lights_lambert_vertex>', `#include <lights_lambert_vertex>
        float rimE = 1.0 - max(0.0, dot(geometry.normal, geometry.viewDir));
        vLightFront += rimColor * pow(rimE, 2.5) * rimK;` + (add ? `
        vRimAdd = rimAdd * rimE;` : ''));
    if (add) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
        varying vec3 vRimAdd;`)
        .replace('#include <tonemapping_fragment>', `gl_FragColor.rgb += vRimAdd;
        #include <tonemapping_fragment>`);
    }
  };
  return mat;
}
// 인양사 테두리 빛(세기 0.55). shared()에서 채운다. addColor는 setChar, setRim이 RIM_ADD 표로 다시 계산한다
const RIM_CHAR = { color: null, k: null, addColor: null };
// 인양사별 더하는 테두리 빛: k는 세기, fx는 해 색에 인양사 색을 섞는 비율. 표에 없으면 0(바탕색이 밝아 기본 테두리로 충분하다)
const RIM_ADD = {
  noeul: { k: 0.5, fx: 0.35, color: '#FF6AD5' },
};

function shared() {
  if (SH !== null) return SH;
  RIM_CHAR.color = { value: new THREE.Color(0xFFE0C0) };
  RIM_CHAR.k = { value: 0.55 };
  RIM_CHAR.addColor = { value: new THREE.Color(0, 0, 0) };
  _o = new THREE.Object3D();
  _o.rotation.order = 'YXZ';
  _q = new THREE.Quaternion();
  _rimTmp = new THREE.Color();
  _bm = new THREE.Matrix4(); _bx = new THREE.Vector3(); _by = new THREE.Vector3(); _bz = new THREE.Vector3();
  SH = {
    geo: {
      box: new THREE.BoxGeometry(1, 1, 1),
      ico: new THREE.IcosahedronGeometry(1, 0),
      oct: new THREE.OctahedronGeometry(1, 0),
      dodeca: new THREE.DodecahedronGeometry(1, 0),
      cone: new THREE.ConeGeometry(1, 1, 6),
      cyl: new THREE.CylinderGeometry(1, 1, 1, 8),
    },
    lit: addRim(new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, vertexColors: true }), RIM_CHAR),
    glow: new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }),
    inst: addRim(new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), RIM_CHAR),
    sil: new THREE.MeshBasicMaterial({ color: 0x0E1420 }),
  };
  THREE_READY = true;
  return SH;
}

// 조각 하나의 정점을 조인트 중심 기준으로 변환해 돌려준다
function pieceOf(part, cx, cy, cz) {
  const sh = shared();
  const src = sh.geo[part.s];
  const d = part.d;
  const r = part.r || [0, 0, 0];
  const o = new THREE.Object3D();
  o.rotation.set(r[0], r[1], r[2]);
  o.position.set(part.p[0] - cx, part.p[1] - cy, part.p[2] - cz);
  if (part.s === 'box' || part.s === 'ico' || part.s === 'oct' || part.s === 'dodeca') o.scale.set(d[0], d[1], d[2]);
  else o.scale.set(d[0], d[1], d.length > 2 ? d[2] : d[0]);   // cone, cyl: 반지름, 높이(, 깊이 방향 반지름)
  o.updateMatrix();
  const g = src.index ? src.toNonIndexed() : src.clone();
  g.applyMatrix4(o.matrix);
  return { g, color: new THREE.Color(part.c) };
}

function mergePieces(pieces) {
  if (pieces.length === 0) return null;
  let total = 0;
  for (let i = 0; i < pieces.length; i++) total += pieces[i].g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let at = 0;
  for (let i = 0; i < pieces.length; i++) {
    const g = pieces[i].g;
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, at * 3);
    nor.set(g.attributes.normal.array, at * 3);
    const c = pieces[i].color;
    for (let k = 0; k < n; k++) { col[(at + k) * 3] = c.r; col[(at + k) * 3 + 1] = c.g; col[(at + k) * 3 + 2] = c.b; }
    at += n;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

function buildModel(id) {
  if (MODELS[id]) return MODELS[id];
  shared();
  const def = CHAR_PARTS[id];
  const m = { def, lit: {}, glow: {}, weapon: {}, centers: {}, nFlex: 0, nExtra: def.extras ? def.extras.length : 0 };
  for (let j = 0; j < NJ; j++) {
    const name = JOINT_ORDER[j];
    const c = def.joints[name];
    m.centers[name] = [c[1], c[2], c[3]];
    const lit = [];
    const glow = [];
    for (let i = 0; i < def.parts.length; i++) {
      const part = def.parts[i];
      if (part.j !== name) continue;
      (part.glow ? glow : lit).push(pieceOf(part, c[1], c[2], c[3]));
    }
    m.lit[name] = mergePieces(lit);
    m.glow[name] = mergePieces(glow);
  }
  // 무기: 손 위치를 원점으로, 틀마다 지오메트리 하나(weaponGlow가 아니면 발광 부품도 같은 지오메트리에 넣는다)
  m.weaponGlow = {};
  for (const type of Object.keys(def.weapons)) {
    const ps = [];
    const gs = [];
    for (let i = 0; i < def.weapons[type].length; i++) {
      const wp = def.weapons[type][i];
      (def.weaponGlow && wp.glow ? gs : ps).push(pieceOf({ s: wp.s, p: wp.p, d: wp.d, r: wp.r, c: wp.c }, 0, 0, 0));
    }
    m.weapon[type] = mergePieces(ps);
    m.weaponGlow[type] = mergePieces(gs);
  }
  let n = 0;
  for (let i = 0; i < def.flex.length; i++) n += def.flex[i].segs.length;
  m.nFlex = n;
  m.torsoY = def.joints.torso[2];
  // 자세 표를 평평한 배열로: 상태마다 3 x NJ + 2(fin, flame) + 3(칼 방향). 덮지 않는 칸은 NaN
  m.poses = {};
  for (const st of Object.keys(POSES[id])) {
    const src = POSES[id][st];
    const a = new Float32Array(NP);
    for (let j = 0; j < NJ; j++) {
      const v = src[JOINT_ORDER[j]];
      for (let k = 0; k < 3; k++) a[j * 3 + k] = v ? v[k] : NaN;
    }
    a[NJ * 3] = src.fin === undefined ? NaN : src.fin;
    a[NJ * 3 + 1] = src.flame === undefined ? NaN : src.flame;
    for (let k = 0; k < 3; k++) a[NJ * 3 + 2 + k] = src.blade ? src.blade[k] : NaN;
    m.poses[st] = a;
  }
  // 콤보 표를 평평한 배열로: 타수마다 [시작, 끝] x [몸통 x, y, 오른팔 x, y, z, 왼팔 x, y, z, 칼 x, y, z]
  const G = GAIT[id];
  if (G && G.combo) {
    m.combo = new Float32Array(G.combo.length * 2 * COMBO_N);
    for (let c = 0; c < G.combo.length; c++) {
      for (let h = 0; h < 2; h++) {
        const k = G.combo[c][h === 0 ? 'from' : 'to'];
        const o = (c * 2 + h) * COMBO_N;
        m.combo.set([k.torso[0], k.torso[1], k.armR[0], k.armR[1], k.armR[2], k.armL[0], k.armL[1], k.armL[2], k.blade[0], k.blade[1], k.blade[2]], o);
      }
    }
  } else m.combo = null;
  MODELS[id] = m;
  return m;
}

function makeMesh(geo, mat) {
  return new THREE.Mesh(geo, mat);
}

// 한 인양사의 장면 객체 묶음을 만든다(마디 Object3D, 메시, 인스턴스 2개). 지오메트리는 공유한다.
function buildRig(id) {
  const sh = shared();
  const m = buildModel(id);
  const def = m.def;
  const rig = { id, m, group: new THREE.Group(), joint: {}, weapons: {}, weaponArr: [], state: new Float32Array(STATE_SIZE), flexMesh: null, extraGroups: [], silMeshes: [], weaponZ0: 0, silhouette: false };
  rig.group.scale.setScalar(def.scale);
  rig.group.rotation.order = 'YXZ';   // 방향(y)을 먼저 돌리고 몸 앞뒤 축(x)으로 구른다. 지금 쓰는 값은 x가 0이라 결과가 같다
  for (let j = 0; j < NJ; j++) {
    const name = JOINT_ORDER[j];
    const o = new THREE.Object3D();
    const c = def.joints[name];
    const parent = c[0];
    const pc = parent ? def.joints[parent] : null;
    o.position.set(c[1] - (pc ? pc[1] : 0), c[2] - (pc ? pc[2] : 0), c[3] - (pc ? pc[3] : 0));
    rig.joint[name] = o;
  }
  for (let j = 0; j < NJ; j++) {
    const name = JOINT_ORDER[j];
    const parent = def.joints[name][0];
    (parent ? rig.joint[parent] : rig.group).add(rig.joint[name]);
    if (m.lit[name]) { const mesh = makeMesh(m.lit[name], sh.lit); rig.joint[name].add(mesh); rig.silMeshes.push(mesh); }
    if (m.glow[name]) { const mesh = markGlow(makeMesh(m.glow[name], sh.glow)); rig.joint[name].add(mesh); rig.silMeshes.push(mesh); }
  }
  // 무기: 오른팔 마디에 붙인다(마디 중심 기준 위치와 되돌림 회전)
  const wa = def.weaponAt;
  const wj = def.joints[wa[0]];
  for (const type of Object.keys(m.weapon)) {
    const w = makeMesh(m.weapon[type], sh.lit);
    w.position.set(wa[1] - wj[1], wa[2] - wj[2], wa[3] - wj[3]);
    rig.weaponZ0 = wa[3] - wj[3];
    if (def.weaponYaw) w.rotation.y = def.weaponYaw;
    w.visible = false;
    if (def.bladeAim) w.rotation.order = 'XYZ';
    rig.joint[wa[0]].add(w);
    rig.weapons[type] = w;
    rig.weaponArr.push(w);
    rig.silMeshes.push(w);
    if (m.weaponGlow[type]) {
      const gm = markGlow(makeMesh(m.weaponGlow[type], sh.glow));   // 무기의 자식이라 보임과 회전을 따라간다. 칼날 선은 번진다
      w.add(gm);
      rig.silMeshes.push(gm);
    }
  }
  if (def.bladeAim) { rig.state[S_BLADE] = 0; rig.state[S_BLADE + 1] = -1; rig.state[S_BLADE + 2] = 0; }
  // 나부낌 조각 InstancedMesh(상자 하나, 칸마다 색)
  if (m.nFlex > 0) {
    const im = new THREE.InstancedMesh(sh.geo.box, sh.inst, m.nFlex);
    let k = 0;
    const col = new THREE.Color();
    for (let i = 0; i < def.flex.length; i++) {
      for (let s = 0; s < def.flex[i].segs.length; s++) { col.set(def.flex[i].cs ? def.flex[i].cs[s] : def.flex[i].c); im.setColorAt(k++, col); }
    }
    im.frustumCulled = false;
    rig.joint.torso.add(im);
    rig.flexMesh = im;
    rig.silMeshes.push(im);
  }
  return rig;
}

// 덧붙임 도형 때문에 InstancedMesh는 도형별로 하나씩 필요하다. 지금 표는 box(깃)와 cone(불꽃) 두 가지다.
function buildExtras(rig) {
  const sh = shared();
  const def = rig.m.def;
  const groups = {};
  for (let i = 0; i < def.extras.length; i++) {
    const s = def.extras[i].s;
    if (!groups[s]) groups[s] = [];
    groups[s].push(i);
  }
  const col = new THREE.Color();
  for (const s of Object.keys(groups)) {
    const idx = groups[s];
    const im = new THREE.InstancedMesh(sh.geo[s], sh.inst, idx.length);
    for (let k = 0; k < idx.length; k++) { col.set(def.extras[idx[k]].c); im.setColorAt(k, col); }
    im.frustumCulled = false;
    rig.joint.torso.add(im);
    rig.extraGroups.push({ mesh: im, idx });
    rig.silMeshes.push(im);
  }
}

// ---- 매 프레임 계산. 할당하지 않는다(숫자 배열과 공용 Object3D만 쓴다). ----
const AIM_JOINTS = new Int8Array([0, 2, 3]);   // 조준 자세가 덮는 마디: 몸통, 왼팔, 오른팔

const CV = new Float32Array(COMBO_N);   // 콤보 자세 보간 결과
const BL = new Float32Array(6);        // 칼 방향(팔 좌표) 3칸, 넓은 면이 볼 쪽 3칸

// @hot
// 칼을 BL 방향으로 돌린다. 무기 좌표의 -z가 칼끝, +x가 넓은 면의 법선이다.
function aimBlade(rig) {
  _bz.set(-BL[0], -BL[1], -BL[2]);
  if (_bz.lengthSq() < 1e-6) _bz.set(0, 1, 0);
  _bz.normalize();
  _bx.set(BL[3], BL[4], BL[5]);
  _bx.addScaledVector(_bz, -_bx.dot(_bz));
  if (_bx.lengthSq() < 1e-4) { _bx.set(1, 0, 0); _bx.addScaledVector(_bz, -_bx.dot(_bz)); }
  _bx.normalize();
  _by.crossVectors(_bz, _bx);
  _bm.makeBasis(_bx, _by, _bz);
  for (let n = 0; n < rig.weaponArr.length; n++) rig.weaponArr[n].quaternion.setFromRotationMatrix(_bm);
}

// 목표 자세를 상태 배열의 TMP 칸에 쓴다. 우선순위: 사망, 내리꽂기, 점멸, 활공, 공중, 착지, 달리기, 서 있기.
function targetPose(rig, drv, mv, aim) {
  const st = rig.state;
  const P = rig.m.poses;
  let base = P.stand;
  if (drv.dead) base = P.dead;
  else if (drv.diveDur > 0) base = P.dive;
  else if (drv.dashT > 0) base = P.dash;
  else if (drv.glideT > 0 && !drv.onGround) base = P.glide;
  else if (!drv.onGround) base = drv.vy >= 0 ? P.jump : P.fall;
  else if (st[S_LAND] > 0) base = P.land;
  else if (mv > 0.05) base = P.run;
  if (base === P.run) {
    // 서 있기와 달리기 사이를 속도로 섞는다
    for (let i = 0; i < NP; i++) st[S_TMP + i] = P.stand[i] + (P.run[i] - P.stand[i]) * mv;
  } else {
    for (let i = 0; i < NP; i++) st[S_TMP + i] = base[i];
  }
  // 조준 사격: 지상에서 대상이 있으면 몸통 y와 팔을 조준 자세로
  if (aim && drv.onGround && !drv.dead && base !== P.land) {
    const A = P.aim;
    for (let n = 0; n < AIM_JOINTS.length; n++) {
      const j = AIM_JOINTS[n];
      for (let k = 0; k < 3; k++) {
        const v = A[j * 3 + k];
        if (v === v) st[S_TMP + j * 3 + k] += v - P.stand[j * 3 + k];
      }
    }
    for (let i = NJ * 3 + 2; i < NP; i++) { const v = A[i]; if (v === v) st[S_TMP + i] = v; }
  }
  // 스킬 자세: 들어가기 0.06초, 유지, 나오기 0.14초로 섞는다
  const age = st[S_CAST_AGE];
  const len = st[S_CAST_LEN];
  if (len > 0 && age < len) {
    let w = 1;
    if (age < CAST_IN) w = age / CAST_IN;
    else if (age > len - CAST_OUT) w = (len - age) / CAST_OUT;
    const slot = st[S_CAST_SLOT];
    const C = slot === 0 ? P.castA : slot === 1 ? P.castB : P.castC;
    if (C) {
      for (let i = 0; i < NP; i++) {
        if (i === NJ * 3 || i === NJ * 3 + 1) continue;
        const v = C[i];
        if (v === v) st[S_TMP + i] += (v - st[S_TMP + i]) * w;
      }
    }
  }
}

// 한 프레임: 상태 갱신, 마디 회전, 덧붙임과 나부낌 조각 행렬. drv는 DRV 칸을 가진 객체다.
function updateRig(rig, drv, dt, t) {
  const st = rig.state;
  const m = rig.m;
  const G = GAIT[rig.id];
  const g = rig.group;
  const spd = Math.sqrt(drv.vx * drv.vx + drv.vz * drv.vz);
  const mv = drv.onGround && spd > 0.5 ? (spd > 3 ? 1 : spd * 0.33) : 0;
  st[S_WALK] += spd * dt * 1.3;
  // 착지 감지
  if (drv.onGround && st[S_WAS_GROUND] < 0.5) st[S_LAND] = LAND_TIME * (drv.diveDur > 0 ? 1.5 : 1);
  st[S_WAS_GROUND] = drv.onGround ? 1 : 0;
  if (st[S_LAND] > 0) st[S_LAND] = st[S_LAND] > dt ? st[S_LAND] - dt : 0;
  if (st[S_CAST_AGE] < st[S_CAST_LEN]) st[S_CAST_AGE] += dt;
  // 발사 반동
  if (drv.fireShotCount !== st[S_SHOTS]) {
    st[S_SHOTS] = drv.fireShotCount;
    st[S_RECOIL] = RECOIL_TIME;
    if (m.combo !== null) {
      // 방금 휘두른 타수: 시뮬레이션의 다음 타수(comboN)에서 하나 앞. 확인 페이지처럼 없으면 스스로 센다
      st[S_SWING] = COMBO_LEN;
      st[S_SWING_STYLE] = drv.comboN !== undefined ? (drv.comboN + 2) % 3 : st[S_SWING_N] % 3;
      st[S_SWING_N] += 1;
    } else if (G.swing > 0) {
      st[S_SWING] = SWING_LEN;
      st[S_SWING_N] += 1;
      if (st[S_SWING_N] % 3 === 0) st[S_SPIN] = SPIN_LEN;
    }
  }
  if (st[S_RECOIL] > 0) st[S_RECOIL] = st[S_RECOIL] > dt ? st[S_RECOIL] - dt : 0;
  if (st[S_SWING] > 0) st[S_SWING] = st[S_SWING] > dt ? st[S_SWING] - dt : 0;
  if (st[S_SPIN] > 0) st[S_SPIN] = st[S_SPIN] > dt ? st[S_SPIN] - dt : 0;
  // 몸이 도는 속도
  let dy = drv.yaw - st[S_YAW];
  while (dy > Math.PI) dy -= Math.PI * 2;
  while (dy < -Math.PI) dy += Math.PI * 2;
  st[S_YAW] = drv.yaw;
  const rate = dt > 0 ? dy / dt : 0;
  st[S_YAW_RATE] += (rate - st[S_YAW_RATE]) * Math.min(1, dt * 10);

  targetPose(rig, drv, mv, drv.aiming);
  const k = Math.min(1, dt * POSE_RATE);
  for (let i = 0; i < NJ * 3; i++) st[S_ROT + i] += (st[S_TMP + i] - st[S_ROT + i]) * k;
  st[S_FIN] += (st[S_TMP + NJ * 3] - st[S_FIN]) * k;
  st[S_FLAME] += (st[S_TMP + NJ * 3 + 1] - st[S_FLAME]) * k;

  // 걸음 주기 항: 다리와 왼팔 흔들기, 몸 흔들림, 튀기
  const ph = st[S_WALK];
  const sw = Math.sin(ph);
  const aimK = drv.aiming ? 1 : 0;
  const gaitK = drv.onGround && !drv.dead ? mv : 0;
  const J = rig.joint;
  const rec = st[S_RECOIL] > 0 && !(G.swing > 0) ? -0.18 * (st[S_RECOIL] / RECOIL_TIME) : 0;
  // 베기 휘두르기: 앞 구간에 오른팔을 swingTo까지 돌리고 몸통을 튼다. 뒤 구간에 제자리로 돌아온다. 번갈아 좌우로 튼다.
  let swingK = 0;
  if (st[S_SWING] > 0 && m.combo === null) {
    const e = SWING_LEN - st[S_SWING];
    if (e < SWING_HIT) { const u = e / SWING_HIT; swingK = u * u * (3 - 2 * u); }
    else { const u = (e - SWING_HIT) / (SWING_LEN - SWING_HIT); swingK = 1 - u * u * (3 - 2 * u); }
  }
  const twist = swingK * G.swingTwist * (st[S_SWING_N] % 2 === 0 ? -1 : 1);
  // 어깨 포가 무기인 인양사(weaponKick): 쏠 때 포신이 뒤로 밀리고 몸통이 조금 젖혀진다
  let kick = 0;
  if (m.def.weaponKick !== undefined) {
    if (st[S_RECOIL] > 0) kick = st[S_RECOIL] / RECOIL_TIME;
    for (let n = 0; n < rig.weaponArr.length; n++) rig.weaponArr[n].position.z = rig.weaponZ0 + m.def.weaponKick * kick;
  }
  J.torso.rotation.set(st[S_ROT] + 0.10 * kick, st[S_ROT + 1] + sw * G.sway * gaitK * (1 - aimK) + (swingK > 0 ? twist : 0), st[S_ROT + 2]);
  J.head.rotation.set(st[S_ROT + 3], st[S_ROT + 4], st[S_ROT + 5]);
  J.armL.rotation.set(st[S_ROT + 6] - sw * G.armSwing * gaitK, st[S_ROT + 7], st[S_ROT + 8]);
  let armRx = st[S_ROT + 9] + rec + Math.sin(ph * 2) * 0.06 * gaitK;
  if (swingK > 0) armRx += (G.swingTo - armRx) * swingK;
  J.armR.rotation.set(armRx, st[S_ROT + 10], st[S_ROT + 11]);
  if (!m.def.weaponFollow) {
    for (let n = 0; n < rig.weaponArr.length; n++) rig.weaponArr[n].rotation.x = -armRx - st[S_ROT];   // 총은 몸이 숙여도 수평을 지킨다
  }
  // 칼 방향: 자세 표의 blade를 따라간다
  if (m.def.bladeAim) {
    for (let n = 0; n < 3; n++) {
      const v = st[S_TMP + NJ * 3 + 2 + n];
      if (v === v) st[S_BLADE + n] += (v - st[S_BLADE + n]) * k;
    }
    BL[0] = st[S_BLADE]; BL[1] = st[S_BLADE + 1]; BL[2] = st[S_BLADE + 2];
    BL[3] = 0; BL[4] = 0; BL[5] = 1;   // 넓은 면이 볼 쪽(팔 좌표의 뒤)
  }
  // 3타 콤보: 들기(현재 자세에서 시작 자세로), 휘두르기(시작에서 끝으로), 돌아오기(끝에서 현재 자세로)
  if (m.combo !== null && st[S_SWING] > 0) {
    const e = COMBO_LEN - st[S_SWING];
    let w = 1;
    let h = 0;
    if (e < COMBO_UP) { w = e / COMBO_UP; h = 0; }
    else if (e < COMBO_HIT) { const u = (e - COMBO_UP) / (COMBO_HIT - COMBO_UP); h = u * u * (3 - 2 * u); }
    else { h = 1; const u = (e - COMBO_HIT) / (COMBO_LEN - COMBO_HIT); w = 1 - u * u * (3 - 2 * u); }
    const C = m.combo;
    const o0 = st[S_SWING_STYLE] * 2 * COMBO_N;
    const o1 = o0 + COMBO_N;
    for (let n = 0; n < COMBO_N; n++) CV[n] = C[o0 + n] + (C[o1 + n] - C[o0 + n]) * h;
    const tr = J.torso.rotation;
    tr.x += (CV[0] - tr.x) * w; tr.y += (CV[1] - tr.y) * w;
    const ar = J.armR.rotation;
    ar.x += (CV[2] - ar.x) * w; ar.y += (CV[3] - ar.y) * w; ar.z += (CV[4] - ar.z) * w;
    const al = J.armL.rotation;
    al.x += (CV[5] - al.x) * w; al.y += (CV[6] - al.y) * w; al.z += (CV[7] - al.z) * w;
    if (m.def.bladeAim) {
      BL[0] += (CV[8] - BL[0]) * w; BL[1] += (CV[9] - BL[1]) * w; BL[2] += (CV[10] - BL[2]) * w;
      if (st[S_SWING_STYLE] === 2 && w > 0.5) { BL[3] = 1; BL[4] = 0; BL[5] = 0; }   // 내려 베기는 날이 앞을 보게 넓은 면을 옆으로
    }
  }
  if (m.def.bladeAim) aimBlade(rig);
  J.legL.rotation.set(st[S_ROT + 12] + sw * G.legSwing * gaitK, st[S_ROT + 13], st[S_ROT + 14]);
  J.legR.rotation.set(st[S_ROT + 15] - sw * G.legSwing * gaitK, st[S_ROT + 16], st[S_ROT + 17]);
  // 몸 튀기(달리기), 착지 때 납작하게
  const bounce = drv.onGround ? Math.abs(Math.sin(ph)) * G.bounce * mv : 0;
  const landK = st[S_LAND] > 0 ? st[S_LAND] / LAND_TIME : 0;
  const tc = m.centers.torso;
  J.torso.position.y = m.torsoY + bounce - 0.10 * landK;
  g.position.set(drv.x, drv.y, drv.z);
  // 한 바퀴 도는 동작: 세 번째 베기, 스킬 자세 동안(castSpin 바퀴)
  let spin = 0;
  if (st[S_SPIN] > 0) spin = (1 - st[S_SPIN] / SPIN_LEN) * Math.PI * 2;
  if (G.castSpin !== undefined && st[S_CAST_AGE] < st[S_CAST_LEN]) {
    const turns = G.castSpin[st[S_CAST_SLOT]];
    if (turns > 0) spin += st[S_CAST_AGE] / st[S_CAST_LEN] * turns * Math.PI * 2;
  }
  // 구르기(rollSpin): 이동기 동안 몸 중심(높이 ROLL_PIVOT)을 축으로 앞으로 한 바퀴 돈다
  let roll = 0;
  if (G.rollSpin !== undefined) {
    if (drv.dashT > 0) {
      st[S_ROLL] += dt;
      const u = st[S_ROLL] / G.rollTime;
      roll = -(u < 1 ? u : 1) * Math.PI * 2 * G.rollSpin;
    } else st[S_ROLL] = 0;
  }
  g.rotation.set(roll, drv.yaw + spin, drv.dead ? Math.min(1, drv.deadT * 2.5) * 1.45 : 0);
  if (roll !== 0) {
    const off = -ROLL_PIVOT * Math.sin(roll) * m.def.scale;   // 몸 앞뒤 방향으로 밀어 중심이 제자리에 있게 한다
    g.position.x += off * Math.sin(drv.yaw);
    g.position.z += off * Math.cos(drv.yaw);
    g.position.y += ROLL_PIVOT * (1 - Math.cos(roll)) * m.def.scale;
  }
  const sc = m.def.scale;
  g.scale.set(sc, sc * (1 - 0.14 * landK), sc);

  // 덧붙임: 추진기 깃의 벌어짐, 불꽃의 길이와 깜박임
  const flick = 0.8 + Math.sin(t * 40) * 0.2;
  for (let gi = 0; gi < rig.extraGroups.length; gi++) {
    const eg = rig.extraGroups[gi];
    for (let n = 0; n < eg.idx.length; n++) {
      const e = m.def.extras[eg.idx[n]];
      const r = e.r;
      _o.rotation.set(r[0], r[1], r[2] + (e.anim === 'fin' ? e.side * st[S_FIN] : 0));
      _o.position.set(e.p[0] - tc[0], e.p[1] - tc[1], e.p[2] - tc[2]);
      if (e.anim === 'flame') {
        const kk = st[S_FLAME] * flick;
        _o.scale.set(e.d[0], e.d[1] * kk, e.d[0]);
        _o.position.y -= e.d[1] * kk * 0.5;
      } else {
        _o.scale.set(e.d[0], e.d[1], e.d.length > 2 ? e.d[2] : e.d[0]);
      }
      _o.updateMatrix();
      eg.mesh.setMatrixAt(n, _o.matrix);
    }
    eg.mesh.instanceMatrix.needsUpdate = true;
  }

  // 나부낌 조각. 마디마다 들림 각 th(0은 아래로 늘어짐, 1.5는 거의 수평으로 뒤)를 굳기만큼 목표로 끌고 간다
  if (rig.flexMesh) {
    let slot = 0;
    for (let c = 0; c < m.def.flex.length; c++) {
      const ch = m.def.flex[c];
      let sx = ch.at[0] - tc[0];
      let sy = ch.at[1] - tc[1];
      let sz = ch.at[2] - tc[2];
      for (let s = 0; s < ch.segs.length; s++) {
        let target = ch.rest + 0.11 * spd - 0.05 * drv.vy;
        if (drv.dead) target = 0;
        else if (drv.dashT > 0) target = 1.5;
        if (target < -0.3) target = -0.3; else if (target > 1.5) target = 1.5;
        const fi = S_FLEX + slot;
        st[fi] += (target - st[fi]) * Math.min(1, dt * ch.stiff[s]);
        const th = st[fi];
        let phi = 0.08 * Math.sin(3 * t + 0.9 * s + c) - 0.25 * st[S_YAW_RATE];
        if (phi > 0.6) phi = 0.6; else if (phi < -0.6) phi = -0.6;
        if (ch.fan !== undefined) phi += ch.fan;   // 벌어짐: 조각이 늘 이만큼 옆으로 쏠린다(뒤에서 보여 주려는 값)
        const len = ch.segs[s][2];
        const sT = Math.sin(th);
        const dx = sT * Math.sin(phi);
        const dyy = -Math.cos(th);
        const dz = sT * Math.cos(phi);
        _o.rotation.set(Math.PI / 2 - th, phi, 0);
        _o.scale.set(ch.segs[s][0], ch.segs[s][1], len);
        _o.position.set(sx + dx * len * 0.5, sy + dyy * len * 0.5, sz + dz * len * 0.5);
        _o.updateMatrix();
        rig.flexMesh.setMatrixAt(slot, _o.matrix);
        sx += dx * len; sy += dyy * len; sz += dz * len;
        slot++;
      }
    }
    rig.flexMesh.instanceMatrix.needsUpdate = true;
  }
}
// @endhot

// 사용 방법
//   const cv = createCharView(parentObject3D);
//   cv.setChar('haram'); cv.setWeapon('rifle');
//   cv.update(drv, dt, t);  // drv는 아래 DRV 칸을 가진 객체
//   cv.onCast(slot);
// DRV: x, y, z, yaw, vx, vy, vz, onGround, dashT, glideT, diveDur, aiming, hurtFlashT, fireShotCount, dead, deadT, invuln
export function createCharView(parent) {
  shared();
  const rigs = {};
  let cur = null;
  let forcePose = '';      // 확인 페이지가 상태를 고정할 때

  function setChar(id) {
    if (!CHAR_PARTS[id]) id = 'haram';
    if (cur && cur.id === id) return cur;
    if (cur) cur.group.visible = false;
    if (!rigs[id]) {
      const r = buildRig(id);
      if (r.m.nExtra > 0) buildExtras(r);
      parent.add(r.group);
      rigs[id] = r;
    }
    cur = rigs[id];
    cur.group.visible = true;
    paintRimAdd();
    return cur;
  }

  function setWeapon(type) {
    if (!cur) return;
    for (const k of Object.keys(cur.weapons)) cur.weapons[k].visible = k === type;
  }

  function onCast(slot) {
    if (!cur) return;
    const st = cur.state;
    st[S_CAST_AGE] = 0;
    const cl = GAIT[cur.id].castLen;
    st[S_CAST_LEN] = cl !== undefined ? cl[slot] : (CAST_LEN[slot] === undefined ? 0.3 : CAST_LEN[slot]);
    st[S_CAST_SLOT] = slot;
  }

  // 실루엣(잠긴 인양사): 모든 재질을 단색으로 바꾸고 되돌린다. 인양사마다 따로 기억한다(다른 인양사로 바꿔도 섞이지 않는다).
  function setSilhouette(flag) {
    if (!cur || cur.silhouette === flag) return;
    cur.silhouette = flag;
    const sh = SH;
    for (let i = 0; i < cur.silMeshes.length; i++) {
      const mesh = cur.silMeshes[i];
      if (!mesh.userData.mat) mesh.userData.mat = mesh.material;
      mesh.material = flag ? sh.sil : mesh.userData.mat;
    }
  }

  function update(drv, dt, t) {
    if (cur) updateRig(cur, drv, dt, t);
  }

  // 피격 번쩍임 값을 공용 재질에 쓴다(한 번에 인양사 하나만 보이므로 공용으로 충분하다)
  // 테두리 빛 색(스테이지 해 색). 스테이지를 붙일 때 한 번 부른다
  function setRim(color) {
    shared();
    RIM_CHAR.color.value.set(color);
    paintRimAdd();
  }

  // 지금 인양사의 더하는 테두리 빛 색: 해 색과 인양사 색을 섞어 세기를 곱한다
  function paintRimAdd() {
    const a = cur !== null ? RIM_ADD[cur.id] : undefined;
    const c = RIM_CHAR.addColor.value;
    if (a === undefined) { c.setRGB(0, 0, 0); return; }
    c.copy(RIM_CHAR.color.value);
    if (a.fx > 0) c.lerp(_rimTmp.set(a.color), a.fx);
    c.multiplyScalar(a.k);
  }

  function setFlash(hf) {
    SH.lit.emissive.setRGB(hf, hf * 0.15, hf * 0.15);
    SH.inst.emissive.setRGB(hf, hf * 0.15, hf * 0.15);
  }

  return {
    setChar, setWeapon, onCast, update, setFlash, setSilhouette, setRim,
    get group() { return cur ? cur.group : null; },
    get current() { return cur ? cur.id : ''; },
    setVisible(v) { if (cur) cur.group.visible = v; },
    dispose() {
      for (const id of Object.keys(rigs)) parent.remove(rigs[id].group);
    },
  };
}
