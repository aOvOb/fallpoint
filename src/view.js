// 원정 장면의 주인공, 적, 보스 그리기. 브라우저 모듈. 전역 THREE(r128)를 쓴다. 설계 4.23.
// 공용 지오메트리와 재질은 첫 createRunView 호출 때 한 번 만든다(모듈 범위, 원정이 바뀌어도 유지).
// 보스 광선의 angle은 xz 평면에서 Math.atan2(dz, dx) 방향(방향 벡터 cos, sin)으로 읽는다.
import { ENEMY_CAP, PHASE } from './constants.js';
import { ENEMIES, ENEMY_TYPES, ELITES, ELITE_TYPES, BOSSES } from './data.js';
import { heightAt } from './terrain.js';
import { createFxView } from './view_fx.js';

// 보스 광선은 5 m 조각 7개(길이 35 m), 광선 2줄. 소환 예고 원은 16조각.
const BEAM_SEGS = 7;
const BEAM_SEG_LEN = 5;
const SUMMON_RING_SEGS = 16;
const LINE_CAP = ENEMY_CAP + 2 * BEAM_SEGS + SUMMON_RING_SEGS;
const SHADOW_CAP = ENEMY_CAP + 2;
const HALF_PI = Math.PI / 2;

// anim 종류
const A_NONE = 0;
const A_LEG = 1;    // 걷기에 맞춰 x축 흔들기
const A_SPIN = 2;   // y축 회전
const A_ROLL = 3;   // 구르기(x축, 이동 거리에 비례)

let S = null;       // 공용 자원
let _o = null;
let _m0 = null;
let _m1 = null;
let _c = null;
let _dir = null;

// ---------------------------------------------------------------- 도형 조립

function piece(src, color, px, py, pz, rx, ry, rz, sx, sy, sz) {
  _o.position.set(px, py, pz);
  _o.rotation.set(rx, ry, rz);
  _o.scale.set(sx, sy, sz);
  _o.updateMatrix();
  const g = src.index ? src.toNonIndexed() : src.clone();
  g.applyMatrix4(_o.matrix);
  return { g, color: new THREE.Color(color) };
}

// +y를 향한 도형(원뿔)을 (dx,dy,dz) 방향으로 눕혀 놓는다.
function pieceDir(src, color, px, py, pz, dx, dy, dz, sx, sy, sz) {
  _o.position.set(px, py, pz);
  _o.quaternion.setFromUnitVectors(_o.up, _dir.set(dx, dy, dz));
  _o.scale.set(sx, sy, sz);
  _o.updateMatrix();
  const g = src.index ? src.toNonIndexed() : src.clone();
  g.applyMatrix4(_o.matrix);
  _o.quaternion.identity();
  return { g, color: new THREE.Color(color) };
}

// 조각 여러 개를 지오메트리 하나로 합친다. vcolor가 참이면 조각 색을 정점 색으로 넣는다.
function merge(pieces, vcolor) {
  let total = 0;
  for (let i = 0; i < pieces.length; i++) total += pieces[i].g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = vcolor ? new Float32Array(total * 3) : null;
  let at = 0;
  for (let i = 0; i < pieces.length; i++) {
    const g = pieces[i].g;
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, at * 3);
    nor.set(g.attributes.normal.array, at * 3);
    if (col) {
      const c = pieces[i].color;
      for (let k = 0; k < n; k++) {
        col[(at + k) * 3] = c.r;
        col[(at + k) * 3 + 1] = c.g;
        col[(at + k) * 3 + 2] = c.b;
      }
    }
    at += n;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

function lam(color, vcolor) {
  return new THREE.MeshLambertMaterial({ color, flatShading: true, vertexColors: !!vcolor });
}

function glow(color, vcolor) {
  return new THREE.MeshBasicMaterial({ color, vertexColors: !!vcolor });
}

function addPart(model, geo, mat, x, y, z, anim, amp, ph) {
  model.parts.push({ geo, mat, x, y, z, rx: 0, ry: 0, rz: 0, anim, amp, ph });
}

function makeShadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d');
  const fade = ctx.createRadialGradient(16, 16, 3, 16, 16, 15);
  fade.addColorStop(0, 'rgba(0,0,0,0.78)');
  fade.addColorStop(0.56, 'rgba(0,0,0,0.46)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 32, 32);
  const texture = new THREE.CanvasTexture(canvas);
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  return texture;
}

// ---------------------------------------------------------------- 공용 자원

function buildShared() {
  _o = new THREE.Object3D();
  _m0 = new THREE.Matrix4();
  _m1 = new THREE.Matrix4();
  _c = new THREE.Color();
  _dir = new THREE.Vector3();

  const box = new THREE.BoxGeometry(1, 1, 1);
  const octa = new THREE.OctahedronGeometry(1, 0);
  const ico = new THREE.IcosahedronGeometry(1, 0);
  const cone = new THREE.ConeGeometry(1, 1, 6);
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 8);
  const sph = new THREE.SphereGeometry(1, 8, 6);
  const torus = new THREE.TorusGeometry(1, 0.12, 4, 14);

  const models = [];

  // 깨진이: 금 간 회색 팔면체, 다리 4개(대각선 두 쌍), 갈라진 틈의 붉은 빛
  {
    const m = { parts: [], walkK: 1.6, bob: 0 };
    addPart(m, merge([
      piece(octa, '#BEC8D9', -0.15, 0.83, 0.02, 0.15, 0, 0.19, 0.52, 0.57, 0.7),
      piece(octa, '#74859E', 0.28, 0.76, 0.01, 0, 0.28, -0.32, 0.37, 0.41, 0.6),
    ], true), lam('#FFFFFF', true), 0, 0, 0, A_NONE, 0, 0);
    addPart(m, merge([
      piece(box, '#FF7A4D', 0.05, 1.02, -0.1, 0, 0, 0.4, 0.07, 0.55, 0.07),
      piece(box, '#FF7A4D', -0.1, 0.8, -0.38, 0, 0.3, -0.5, 0.06, 0.4, 0.06),
      piece(box, '#FFB347', 0.0, 0.84, -0.66, 0, 0, 0, 0.22, 0.06, 0.06),
    ]), glow('#FF7A4D'), 0, 0, 0, A_NONE, 0, 0);
    const legA = merge([
      piece(box, '#5E6368', 0.38, -0.28, -0.3, 0, 0, 0.35, 0.12, 0.62, 0.12),
      piece(box, '#5E6368', -0.38, -0.28, 0.3, 0, 0, -0.35, 0.12, 0.62, 0.12),
    ]);
    const legB = merge([
      piece(box, '#5E6368', -0.38, -0.28, -0.3, 0, 0, -0.35, 0.12, 0.62, 0.12),
      piece(box, '#5E6368', 0.38, -0.28, 0.3, 0, 0, 0.35, 0.12, 0.62, 0.12),
    ]);
    addPart(m, legA, lam('#5E6368'), 0, 0.58, 0, A_LEG, 0.7, 0);
    addPart(m, legB, lam('#5E6368'), 0, 0.58, 0, A_LEG, 0.7, Math.PI);
    models.push(m);
  }

  // 침꾼: 원뿔 몸통에 붉은 구슬 머리, 어깨 가시, 바닥 받침
  {
    const m = { parts: [], walkK: 1.2, bob: 0.05 };
    addPart(m, merge([
      piece(cone, '#B58AA6', 0, 0.66, 0, 0, 0, 0, 0.55, 1.1, 0.55),
      piece(octa, '#75639C', 0, 0.78, 0, 0, 0.4, 0, 0.58, 0.6, 0.49),
    ], true), lam('#FFFFFF', true), 0, 0, 0, A_NONE, 0, 0);
    addPart(m, merge([piece(sph, '#FF5A6A', 0, 1.3, 0, 0, 0, 0, 0.34, 0.34, 0.34)]), glow('#FF5A6A'), 0, 0, 0, A_NONE, 0, 0);
    addPart(m, merge([
      piece(cone, '#5C4638', 0.5, 0.85, 0, 0, 0, -1.2, 0.12, 0.5, 0.12),
      piece(cone, '#5C4638', -0.5, 0.85, 0, 0, 0, 1.2, 0.12, 0.5, 0.12),
    ]), lam('#5C4638'), 0, 0, 0, A_NONE, 0, 0);
    addPart(m, merge([
      piece(cyl, '#4A3A30', 0, 0.07, 0, 0, 0, 0, 0.62, 0.14, 0.62),
      piece(cone, '#4A3A30', 0.45, 0.2, -0.3, 0, 0, 0, 0.1, 0.3, 0.1),
      piece(cone, '#4A3A30', -0.45, 0.2, -0.3, 0, 0, 0, 0.1, 0.3, 0.1),
      piece(cone, '#4A3A30', 0, 0.2, 0.5, 0, 0, 0, 0.1, 0.3, 0.1),
    ]), lam('#4A3A30'), 0, 0, 0, A_NONE, 0, 0);
    models.push(m);
  }

  // 돌등: 넓적한 상자 등껍질, 등 돌기, 짧은 다리, 앞쪽 머리와 눈
  {
    const m = { parts: [], walkK: 1.1, bob: 0 };
    addPart(m, merge([
      piece(ico, '#8E777E', 0, 0.82, 0.1, 0, 0, 0, 1.2, 0.69, 1.35),
      piece(ico, '#CFABA4', 0, 1.16, 0.15, 0, 0.46, 0, 0.81, 0.48, 1.07),
    ], true), lam('#FFFFFF', true), 0, 0, 0, A_NONE, 0, 0);
    addPart(m, merge([
      piece(cone, '#B8A58E', 0, 1.62, -0.3, 0, 0, 0, 0.22, 0.4, 0.22),
      piece(cone, '#B8A58E', 0, 1.62, 0.15, 0, 0, 0, 0.26, 0.5, 0.26),
      piece(cone, '#B8A58E', 0, 1.62, 0.6, 0, 0, 0, 0.22, 0.4, 0.22),
    ]), lam('#B8A58E'), 0, 0, 0, A_NONE, 0, 0);
    addPart(m, merge([piece(box, '#4F443B', 0, 0.62, -1.35, 0, 0, 0, 0.75, 0.55, 0.65)]), lam('#4F443B'), 0, 0, 0, A_NONE, 0, 0);
    addPart(m, merge([
      piece(box, '#FF8A4D', 0.2, 0.7, -1.7, 0, 0, 0, 0.14, 0.1, 0.05),
      piece(box, '#FF8A4D', -0.2, 0.7, -1.7, 0, 0, 0, 0.14, 0.1, 0.05),
    ]), glow('#FF8A4D'), 0, 0, 0, A_NONE, 0, 0);
    const legA = merge([
      piece(box, '#3F362F', 0.8, -0.22, -0.7, 0, 0, 0, 0.4, 0.46, 0.4),
      piece(box, '#3F362F', -0.8, -0.22, 0.8, 0, 0, 0, 0.4, 0.46, 0.4),
    ]);
    const legB = merge([
      piece(box, '#3F362F', -0.8, -0.22, -0.7, 0, 0, 0, 0.4, 0.46, 0.4),
      piece(box, '#3F362F', 0.8, -0.22, 0.8, 0, 0, 0, 0.4, 0.46, 0.4),
    ]);
    addPart(m, legA, lam('#3F362F'), 0, 0.46, 0, A_LEG, 0.35, 0);
    addPart(m, legB, lam('#3F362F'), 0, 0.46, 0, A_LEG, 0.35, Math.PI);
    models.push(m);
  }

  // 뜬눈: 떠 있는 눈알, 붉은 눈동자, 비스듬히 도는 고리, 늘어진 촉수
  {
    const m = { parts: [], walkK: 0, bob: 0.18 };
    addPart(m, merge([piece(sph, '#E8E4D8', 0, 0.7, 0, 0, 0, 0, 0.55, 0.55, 0.55)]), lam('#E8E4D8'), 0, 0, 0, A_NONE, 0, 0);
    addPart(m, merge([piece(sph, '#FF4D5E', 0, 0.7, -0.4, 0, 0, 0, 0.26, 0.26, 0.2)]), glow('#FF4D5E'), 0, 0, 0, A_NONE, 0, 0);
    const ring = merge([piece(torus, '#5E5A66', 0, 0, 0, 0, 0, 0, 0.9, 0.9, 1.6)]);
    addPart(m, ring, lam('#5E5A66'), 0, 0.7, 0, A_SPIN, 2.4, 0);
    m.parts[2].rx = 0.45;
    addPart(m, merge([
      piece(cone, '#5E5A66', 0.2, 0.12, 0.1, Math.PI, 0, 0, 0.09, 0.5, 0.09),
      piece(cone, '#5E5A66', -0.2, 0.12, 0.1, Math.PI, 0, 0, 0.09, 0.5, 0.09),
      piece(cone, '#5E5A66', 0, 0.1, -0.2, Math.PI, 0, 0, 0.09, 0.45, 0.09),
    ]), lam('#5E5A66'), 0, 0, 0, A_NONE, 0, 0);
    models.push(m);
  }

  // 씨앗폭: 굴러다니는 가시 구, 위에 타는 도화선
  {
    const m = { parts: [], walkK: 2.2, bob: 0 };
    addPart(m, merge([piece(ico, '#7A3B2E', 0, 0, 0, 0, 0, 0, 0.38, 0.38, 0.38)]), lam('#7A3B2E'), 0, 0.5, 0, A_ROLL, 1, 0);
    const spikes = [];
    const golden = Math.PI * (3 - Math.sqrt(5));
    const n = 12;
    for (let i = 0; i < n; i++) {
      const y = 1 - (i / (n - 1)) * 2;
      const r = Math.sqrt(1 - y * y);
      const th = golden * i;
      const dx = Math.cos(th) * r;
      const dz = Math.sin(th) * r;
      const d = 0.4;
      spikes.push(pieceDir(cone, '#D2623F', dx * d, y * d, dz * d, dx, y, dz, 0.12, 0.3, 0.12));
    }
    addPart(m, merge(spikes), lam('#D2623F'), 0, 0.5, 0, A_ROLL, 1, 0);
    addPart(m, merge([
      piece(cyl, '#FFB347', 0, 1.02, 0, 0, 0, 0, 0.05, 0.2, 0.05),
      piece(ico, '#FFE66D', 0, 1.16, 0, 0, 0, 0, 0.11, 0.11, 0.11),
    ], true), glow('#FFFFFF', true), 0, 0, 0, A_NONE, 0, 0);
    models.push(m);
  }

  // 정예 테두리(뒷면만 그리는 부푼 구)와 그림자 원판, 광선 상자
  const outlineGeo = new THREE.SphereGeometry(1, 10, 8);
  const shadowGeo = new THREE.CircleGeometry(1, 12);
  shadowGeo.rotateX(-HALF_PI);
  const lineGeo = new THREE.BoxGeometry(1, 1, 1);

  // 보스 오르문: 고리와 받침, 붉은 핵, 위아래 덮개
  const ormun = {};
  {
    const pcs = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      pcs.push(piece(ico, '#A6B3C6', Math.cos(a) * 4, 0, Math.sin(a) * 4, 0, -a, 0, 0.68, 0.62, 1.42));
      pcs.push(piece(box, '#CA764F', Math.cos(a) * 4, 0.48, Math.sin(a) * 4, 0, -a, 0, 0.36, 0.12, 1.42));
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      pcs.push(piece(box, '#3E4756', Math.cos(a) * 2.4, 0, Math.sin(a) * 2.4, 0, -a, 0, 3.2, 0.3, 0.3));
    }
    ormun.ringGeo = merge(pcs, true);
    ormun.ringMat = lam('#FFFFFF', true);
    ormun.casingGeo = merge([
      piece(cone, '#2E3644', 0, 1.1, 0, 0, 0, 0, 1.3, 1.5, 1.3),
      piece(cone, '#2E3644', 0, -1.1, 0, Math.PI, 0, 0, 1.3, 1.5, 1.3),
    ]);
    ormun.casingMat = lam('#2E3644');
    ormun.coreGeo = merge([piece(ico, '#FF4D5E', 0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.0)]);
    ormun.coreMat = glow('#FF4D5E');
  }

  // 보스 에이론: 큰 팔면체, 꼭짓점 빛, 허리띠, 도는 작은 팔면체 4개
  const eiron = {};
  {
    eiron.shellGeo = merge([
      piece(octa, '#8CA6B8', 0, 0.72, 0, 0, 0.18, 0, 2.5, 3.1, 2.5),
      piece(octa, '#536A84', 0, -0.76, 0, 0, 0.92, 0, 2.65, 2.35, 2.65),
    ], true);
    eiron.shellMat = lam('#FFFFFF', true);
    const tips = [
      piece(octa, '#FF8A4D', 0, 3.4, 0, 0, 0, 0, 0.5, 0.6, 0.5),
      piece(octa, '#FF8A4D', 0, -3.4, 0, 0, 0, 0, 0.5, 0.6, 0.5),
      piece(octa, '#FF8A4D', 3, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5),
      piece(octa, '#FF8A4D', -3, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5),
      piece(octa, '#FF8A4D', 0, 0, 3, 0, 0, 0, 0.5, 0.5, 0.5),
      piece(octa, '#FF8A4D', 0, 0, -3, 0, 0, 0, 0.5, 0.5, 0.5),
      piece(torus, '#FFD070', 0, 0, 0, HALF_PI, 0, 0, 3.4, 3.4, 1.0),
    ];
    eiron.glowGeo = merge(tips, true);
    eiron.glowMat = glow('#FFFFFF', true);
    const orb = [];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      orb.push(piece(octa, '#6C86A0', Math.cos(a) * 6, (i % 2 ? 1.2 : -1.2), Math.sin(a) * 6, 0, 0, 0, 0.8, 1.1, 0.8));
    }
    eiron.orbGeo = merge(orb);
    eiron.orbMat = lam('#6C86A0');
  }

  // 주인공 하람: 흰 몸통, 주황 띠, 등의 추진기 2개, 청록 바이저
  const WHITE = '#F2F4F7';
  const ORANGE = '#FFB347';
  const player = {};
  const graphite = '#29364D';
  {
    player.upperGeo = merge([
      piece(ico, graphite, 0, 0.94, 0, 0, 0, 0, 0.41, 0.39, 0.3),
      piece(ico, WHITE, 0, 1.18, -0.035, 0, 0, 0, 0.53, 0.28, 0.32),
      piece(ico, WHITE, 0, 1.63, 0, 0, 0, 0, 0.29, 0.31, 0.29),
      piece(box, graphite, 0, 1.63, -0.22, 0, 0, 0, 0.43, 0.15, 0.11),
      piece(ico, WHITE, -0.43, 1.19, 0, 0, 0, -0.3, 0.21, 0.27, 0.25),
      piece(ico, WHITE, 0.43, 1.19, -0.09, 0, 0, 0.3, 0.21, 0.27, 0.25),
      piece(box, graphite, -0.46, 0.94, -0.04, -0.24, 0, -0.1, 0.17, 0.37, 0.21),
      piece(box, graphite, 0.45, 1.02, -0.23, -1.2, 0, 0, 0.17, 0.38, 0.2),
      piece(ico, ORANGE, 0, 1.17, 0.28, 0, 0, 0, 0.42, 0.36, 0.27),
      piece(cyl, graphite, 0.16, 0.97, 0.34, 0, 0, 0, 0.125, 0.43, 0.125),
      piece(cyl, graphite, -0.16, 0.97, 0.34, 0, 0, 0, 0.125, 0.43, 0.125),
    ], true);
    player.signalGeo = merge([
      piece(box, '#7DF9FF', 0, 1.64, -0.282, 0, 0, 0, 0.37, 0.064, 0.025),
      piece(box, '#7DF9FF', 0, 1.29, 0.504, 0, 0, 0, 0.22, 0.043, 0.025),
    ]);
    player.signalMat = glow('#7DF9FF');
    player.legGeo = merge([
      piece(box, graphite, 0, -0.28, 0, 0, 0, 0, 0.23, 0.56, 0.27),
      piece(ico, WHITE, 0, -0.37, -0.1, 0, 0, 0, 0.17, 0.24, 0.15),
      piece(box, graphite, 0, -0.61, -0.045, 0, 0, 0, 0.28, 0.15, 0.39),
      piece(box, ORANGE, 0, -0.55, -0.16, 0, 0, 0, 0.25, 0.08, 0.16),
    ], true);
    player.flameGeo = merge([piece(cone, '#FFE66D', 0, -0.25, 0, Math.PI, 0, 0, 0.12, 0.5, 0.12)]);
    player.rifleGeo = merge([
      piece(box, '#9AA3AE', 0, 0, -0.35, 0, 0, 0, 0.1, 0.12, 0.9),
      piece(box, ORANGE, 0, -0.1, 0.05, 0, 0, 0, 0.09, 0.2, 0.2),
    ], true);
    player.shotgunGeo = merge([
      piece(box, '#9AA3AE', 0.06, 0.02, -0.25, 0, 0, 0, 0.1, 0.1, 0.62),
      piece(box, '#9AA3AE', -0.06, 0.02, -0.25, 0, 0, 0, 0.1, 0.1, 0.62),
      piece(box, ORANGE, 0, -0.08, 0.1, 0, 0, 0, 0.2, 0.2, 0.3),
    ], true);
    player.railGeo = merge([
      piece(box, '#9AA3AE', 0, 0, -0.5, 0, 0, 0, 0.1, 0.1, 1.3),
      piece(box, '#7DF9FF', 0, 0.09, -0.55, 0, 0, 0, 0.04, 0.05, 1.0),
      piece(box, ORANGE, 0, -0.1, 0.1, 0, 0, 0, 0.12, 0.2, 0.3),
      piece(box, '#9AA3AE', 0, 0, -0.95, 0, 0, 0, 0.26, 0.04, 0.1),
    ], true);
    player.mat = lam('#FFFFFF', true);
    player.flameMat = glow('#FFE66D');
  }

  const typeIndex = {};
  const dimR = new Float32Array(ENEMY_TYPES.length);
  const dimH = new Float32Array(ENEMY_TYPES.length);
  for (let i = 0; i < ENEMY_TYPES.length; i++) {
    typeIndex[ENEMY_TYPES[i]] = i;
    dimR[i] = ENEMIES[ENEMY_TYPES[i]].radius;
    dimH[i] = ENEMIES[ENEMY_TYPES[i]].height;
  }
  const eliteIndex = {};
  const eliteCol = [];
  for (let i = 0; i < ELITE_TYPES.length; i++) {
    eliteIndex[ELITE_TYPES[i]] = i;
    eliteCol.push(new THREE.Color(ELITES[ELITE_TYPES[i]].color));
  }

  S = {
    models, outlineGeo, shadowGeo, lineGeo, ormun, eiron, player,
    typeIndex, dimR, dimH, eliteIndex, eliteCol,
    outlineMat: new THREE.MeshBasicMaterial({
      color: 0xffffff, side: THREE.BackSide, transparent: true, opacity: 0.6, depthWrite: false,
    }),
    shadowMat: new THREE.MeshBasicMaterial({
      color: 0x000000, map: makeShadowTexture(), transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }),
    lineMat: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.78, depthWrite: false, fog: false }),
    warnCol: new THREE.Color('#FF4D5E'),
    hotCol: new THREE.Color('#FF4158'),
  };
}

// ---------------------------------------------------------------- 뷰 생성

// r128은 instanceColor를 쓰려면 지오메트리에 color 속성과 재질 vertexColors가 필요하다(없으면 검게 나온다).
function makeInstanced(geo, mat, cap) {
  if (!geo.attributes.color) {
    const n = geo.attributes.position.count;
    const white = new Float32Array(n * 3);
    white.fill(1);
    geo.setAttribute('color', new THREE.BufferAttribute(white, 3));
  }
  if (!mat.vertexColors) {
    mat.vertexColors = true;
    mat.needsUpdate = true;
  }
  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  _c.setRGB(1, 1, 1);
  mesh.setColorAt(0, _c); // instanceColor를 미리 만든다(r128은 count로 크기를 정하므로 count를 줄이기 전에)
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  return mesh;
}

function makeMesh(geo, mat) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}

export function createRunView(scene) {
  if (!S) buildShared();
  const root = new THREE.Group();
  const instanced = [];
  const models = [];
  for (let t = 0; t < S.models.length; t++) {
    const src = S.models[t];
    const meshes = [];
    for (let k = 0; k < src.parts.length; k++) {
      const mesh = makeInstanced(src.parts[k].geo, src.parts[k].mat, ENEMY_CAP);
      root.add(mesh);
      instanced.push(mesh);
      meshes.push(mesh);
    }
    models.push({ parts: src.parts, meshes, walkK: src.walkK, bob: src.bob, n: 0 });
  }
  const outline = makeInstanced(S.outlineGeo, S.outlineMat, ENEMY_CAP);
  outline.renderOrder = 2;
  const shadow = makeInstanced(S.shadowGeo, S.shadowMat, SHADOW_CAP);
  shadow.renderOrder = 1;
  const lines = makeInstanced(S.lineGeo, S.lineMat, LINE_CAP);
  lines.renderOrder = 3;
  root.add(outline, shadow, lines);
  instanced.push(outline, shadow, lines);

  const bossOrmun = new THREE.Group();
  const ormunRing = makeMesh(S.ormun.ringGeo, S.ormun.ringMat);
  const ormunCasing = makeMesh(S.ormun.casingGeo, S.ormun.casingMat);
  const ormunCore = makeMesh(S.ormun.coreGeo, S.ormun.coreMat);
  bossOrmun.add(ormunRing, ormunCasing, ormunCore);
  const bossEiron = new THREE.Group();
  const eironShell = makeMesh(S.eiron.shellGeo, S.eiron.shellMat);
  const eironGlow = makeMesh(S.eiron.glowGeo, S.eiron.glowMat);
  const eironOrbs = makeMesh(S.eiron.orbGeo, S.eiron.orbMat);
  bossEiron.add(eironShell, eironGlow, eironOrbs);
  bossOrmun.visible = false;
  bossEiron.visible = false;
  root.add(bossOrmun, bossEiron);

  const pl = new THREE.Group();
  const plUpper = makeMesh(S.player.upperGeo, S.player.mat);
  plUpper.add(makeMesh(S.player.signalGeo, S.player.signalMat));
  pl.scale.setScalar(1.21);
  const plLegL = makeMesh(S.player.legGeo, S.player.mat);
  const plLegR = makeMesh(S.player.legGeo, S.player.mat);
  plLegL.position.set(-0.15, 0.72, 0);
  plLegR.position.set(0.15, 0.72, 0);
  const plFlameL = makeMesh(S.player.flameGeo, S.player.flameMat);
  const plFlameR = makeMesh(S.player.flameGeo, S.player.flameMat);
  plFlameL.position.set(-0.16, 0.88, 0.3);
  plFlameR.position.set(0.16, 0.88, 0.3);
  const plRifle = makeMesh(S.player.rifleGeo, S.player.mat);
  const plShotgun = makeMesh(S.player.shotgunGeo, S.player.mat);
  const plRail = makeMesh(S.player.railGeo, S.player.mat);
  plRifle.position.set(0.4, 1.08, -0.42);
  plShotgun.position.set(0.4, 1.08, -0.42);
  plRail.position.set(0.4, 1.08, -0.42);
  plShotgun.visible = false;
  plRail.visible = false;
  pl.add(plUpper, plLegL, plLegR, plFlameL, plFlameR, plRifle, plShotgun, plRail);
  root.add(pl);

  const fx = createFxView(scene);

  const v = {
    scene, root, models, outline, shadow, lines, instanced, fx,
    bossOrmun, ormunRing, ormunCasing, ormunCore,
    bossEiron, eironShell, eironGlow, eironOrbs,
    pl, plUpper, plLegL, plLegR, plFlameL, plFlameR, plRifle, plShotgun, plRail,
    walk: new Float32Array(ENEMY_CAP + 1),
    serial: new Float32Array(ENEMY_CAP + 1),
    t: 0, plWalk: 0, lineN: 0, shadowN: 0, outlineN: 0,
    disposed: false, skyReady: false, fogT: 0,
    tintDef: null, tintR: 1, tintG: 1, tintB: 1, tintAmt: 0,
  };
  scene.add(root);

  return {
    sync(run, dt) {
      if (!v.skyReady) {
        if (run.mode?.showDepth) v.scene.userData.tintDeepSky?.();
        v.skyReady = true;
      }
      if (v.fogT < FOG_OPEN) openFog(v, dt);
      if (v.tintDef !== run.stageDef) readEnemyTint(v, run.stageDef);
      syncRun(v, run, dt);
      fx.sync(run, dt);
    },
    consumeFx(run) {
      fx.consumeFx(run);
    },
    attach(newScene) {
      v.scene.remove(v.root);
      newScene.add(v.root);
      v.scene = newScene;
      v.skyReady = false;
      v.fogT = 0;
      fx.attach(newScene);
    },
    dispose() {
      if (v.disposed) return;
      v.disposed = true;
      v.scene.remove(v.root);
      for (let i = 0; i < v.instanced.length; i++) v.instanced[i].dispose();
      fx.dispose();
    },
  };
}

// ---------------------------------------------------------------- 매 프레임 갱신

// 스테이지 시작 때 안개 거리를 목표의 60%에서 100%로 펼친다(유니폼 값만 바꾼다). world가 scene.userData.fogBase에 목표를 둔다.
const FOG_OPEN = 1.2;
function openFog(v, dt) {
  v.fogT += dt;
  const base = v.scene.userData.fogBase;
  if (base === undefined || v.scene.fog === null) return;
  const k = 0.6 + 0.4 * Math.min(1, v.fogT / FOG_OPEN);
  v.scene.fog.near = base[0] * k;
  v.scene.fog.far = base[1] * k;
}

// 적 색조(look.enemyTint): 기준 색 1에서 목표 색 쪽으로 amount만큼 섞는다. 밝은 색은 최대 채널이 1.3이 되게 키워 밝아지게 한다.
function readEnemyTint(v, def) {
  v.tintDef = def;
  const t = def?.look?.enemyTint;
  if (t === undefined) { v.tintAmt = 0; return; }
  _c.set(t.color);
  const luma = 0.3 * _c.r + 0.59 * _c.g + 0.11 * _c.b;
  const k = luma >= 0.5 ? 1.3 / Math.max(_c.r, _c.g, _c.b, 0.01) : 1;
  v.tintR = _c.r * k; v.tintG = _c.g * k; v.tintB = _c.b * k;
  v.tintAmt = t.amount;
}

// @hot
function groundY(run, x, z) {
  return run.layout ? heightAt(run.layout, x, z) : 0;
}

function addShadow(v, run, x, y, z, r) {
  if (v.shadowN >= SHADOW_CAP) return;
  const gy = groundY(run, x, z);
  const up = y - gy;
  const k = r * (up > 0 ? 1 / (1 + up * 0.08) : 1);
  _o.position.set(x, gy + 0.05, z);
  _o.rotation.set(0, 0, 0);
  _o.scale.set(k, 1, k);
  _o.updateMatrix();
  v.shadow.setMatrixAt(v.shadowN, _o.matrix);
  v.shadowN++;
}

function addLine(v, ax, ay, az, bx, by, bz, w, h, hot) {
  if (v.lineN >= LINE_CAP) return;
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (len < 0.01) return;
  _o.position.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
  _o.scale.set(1, 1, 1);
  _o.lookAt(bx, by, bz);
  _o.scale.set(w, h, len);
  _o.updateMatrix();
  v.lines.setMatrixAt(v.lineN, _o.matrix);
  v.lines.setColorAt(v.lineN, hot ? S.hotCol : S.warnCol);
  v.lineN++;
}

function drawEnemy(v, run, e, ti, t, dt) {
  const mdl = v.models[ti];
  const idx = mdl.n;
  const i = e.index;
  if (v.serial[i] !== e.serial) {
    v.serial[i] = e.serial;
    v.walk[i] = i * 0.9;
  }
  const spd = Math.sqrt(e.vx * e.vx + e.vz * e.vz);
  v.walk[i] += spd * dt * mdl.walkK;
  const walk = v.walk[i];
  const mv = spd > 2.5 ? 1 : spd * 0.4;

  let sc = e.scale;
  if (e.despawnT > 0 && e.despawnT < 0.5) sc *= e.despawnT * 2;

  // 색조: 피격, 예고, 도화선, 기절, 화상
  let r = 1 + (v.tintR - 1) * v.tintAmt;
  let g = 1 + (v.tintG - 1) * v.tintAmt;
  let b = 1 + (v.tintB - 1) * v.tintAmt;
  let shake = 0;
  if (e.stunT > 0) { r = 0.6; g = 0.85; b = 1.5; } else if (e.burnT > 0) { r = 1.4; g = 1.0; b = 0.7; }
  if (e.tele > 0) {
    if (e.teleKind === 1) {
      r = 1 + e.tele * 1.4; g = 1 - e.tele * 0.65; b = g;
      shake = Math.sin(t * 70) * 0.07 * e.tele;
    } else if (e.teleKind === 3) {
      if (Math.sin(t * (10 + e.tele * 22)) > 0) { r = 2.4; g = 0.45; b = 0.45; } else { r = 1.7; g = 1.7; b = 1.7; }
    } else if (e.teleKind === 2) {
      const k = 1 + e.tele * 1.5;
      r = k; g = k; b = k;
    }
  }
  if (e.hitFlashT > 0) {
    const k = 1 + Math.min(1, e.hitFlashT * 8) * 1.6;
    r = k; g = k; b = k;
  }
  _c.setRGB(r, g, b);

  const bob = mdl.bob > 0 ? Math.sin(t * 2.2 + i) * mdl.bob : 0;
  _o.position.set(e.x + shake, e.y + bob, e.z);
  _o.rotation.set(0, e.yaw, 0);
  _o.scale.set(sc, sc, sc);
  _o.updateMatrix();
  _m0.copy(_o.matrix);

  const np = mdl.parts.length;
  for (let k = 0; k < np; k++) {
    const p = mdl.parts[k];
    let rx = p.rx;
    let ry = p.ry;
    if (p.anim === A_LEG) rx += Math.sin(walk + p.ph) * p.amp * mv;
    else if (p.anim === A_SPIN) ry += t * p.amp + i;
    else if (p.anim === A_ROLL) rx -= walk;
    _o.position.set(p.x, p.y, p.z);
    _o.rotation.set(rx, ry, p.rz);
    _o.scale.set(1, 1, 1);
    _o.updateMatrix();
    _m1.multiplyMatrices(_m0, _o.matrix);
    mdl.meshes[k].setMatrixAt(idx, _m1);
    mdl.meshes[k].setColorAt(idx, _c);
  }
  mdl.n++;

  const rad = S.dimR[ti] * sc;
  const hgt = S.dimH[ti] * sc;
  if (e.isElite && v.outlineN < ENEMY_CAP) {
    const ei = S.eliteIndex[e.variant];
    if (ei !== undefined) {
      const inflate = e.shield > 0 ? 1.4 : 1.22;
      _o.position.set(e.x, e.y + hgt * 0.5 + bob, e.z);
      _o.rotation.set(0, 0, 0);
      _o.scale.set(rad * inflate + 0.1, hgt * 0.62 * inflate + 0.05, rad * inflate + 0.1);
      _o.updateMatrix();
      v.outline.setMatrixAt(v.outlineN, _o.matrix);
      v.outline.setColorAt(v.outlineN, S.eliteCol[ei]);
      v.outlineN++;
    }
  }
  addShadow(v, run, e.x, e.y, e.z, rad * 1.1 + 0.15);
  if (e.teleKind === 2 && e.tele > 0) {
    addLine(v, e.x, e.y + hgt * 0.5, e.z, e.aimX, e.aimY, e.aimZ, 0.04 + e.tele * 0.06, 0.04 + e.tele * 0.06, false);
  }
}

function drawBoss(v, run, e, t) {
  const isOrmun = e.type === 'ormun';
  v.bossOrmun.visible = isOrmun;
  v.bossEiron.visible = !isOrmun;
  let sc = 1;
  if (e.despawnT > 0 && e.despawnT < 0.5) sc = e.despawnT * 2;
  const flash = e.hitFlashT > 0 ? Math.min(1, e.hitFlashT * 8) * 0.55 : 0;
  // 예고(소환, 탄막 고리) 중에는 tele에 비례해 몸을 붉게 깜박인다.
  let blink = 0;
  if (e.tele > 0 && (e.teleKind === 4 || e.teleKind === 5)) {
    blink = e.tele * (0.45 + 0.55 * Math.sin(t * (8 + e.tele * 20))) * 0.9;
    if (blink < 0) blink = 0;
  }
  const er = flash > blink ? flash : blink;
  const eg = flash;
  const def = isOrmun ? BOSSES.ormun : BOSSES.eiron;
  const bob = Math.sin(t * 1.3) * 0.25;
  if (isOrmun) {
    const grp = v.bossOrmun;
    grp.position.set(e.x, e.y + bob, e.z);
    grp.rotation.y = e.yaw;
    grp.scale.set(sc, sc, sc);
    v.ormunRing.rotation.y = t * 0.5;
    v.ormunRing.rotation.x = Math.sin(t * 0.7) * 0.08;
    const pulse = 1 + Math.sin(t * (e.phase2 ? 7 : 3.5)) * 0.1;
    v.ormunCore.scale.set(pulse, pulse, pulse);
    S.ormun.coreMat.color.setRGB(1, e.phase2 ? 0.6 : 0.3, e.phase2 ? 0.2 : 0.37);
    S.ormun.ringMat.emissive.setRGB(er, eg, eg);
    S.ormun.casingMat.emissive.setRGB(er, eg, eg);
  } else {
    const grp = v.bossEiron;
    grp.position.set(e.x, e.y + bob, e.z);
    grp.rotation.y = e.yaw;
    grp.scale.set(sc, sc, sc);
    v.eironShell.rotation.y = t * 0.25;
    v.eironGlow.rotation.y = t * 0.25;
    v.eironOrbs.rotation.y = e.orbAngle;
    S.eiron.shellMat.emissive.setRGB(er, eg, eg);
    S.eiron.orbMat.emissive.setRGB(er, eg, eg);
  }
  addShadow(v, run, e.x, e.y, e.z, (isOrmun ? 4.2 : 3.4) * sc);
  for (let i = 0; i < 2; i++) {
    const bm = e.beams[i];
    if (!bm.active && !bm.warn) continue;
    drawBeam(v, run, e, bm, def);
  }
  if (e.teleKind === 4 && e.tele > 0) drawSummonRing(v, run, e, isOrmun ? 6 : 8);
}

// 광선과 예고선을 5 m 조각으로 나눠 그린다. 판정(bosses.js beamHit)과 같은 수평면, 곧 보스 밑 지면 + 1 m에 그린다. 조각 끝점을 이웃과 공유해 틈이 없다.
function drawBeam(v, run, e, bm, def) {
  const dx = Math.cos(bm.angle);
  const dz = Math.sin(bm.angle);
  const w = bm.active ? 0.8 : 0.12;
  const h = bm.active ? def.beamHeight : 0.12;
  let ax = e.x;
  let az = e.z;
  const ay = groundY(run, ax, az) + 1;
  for (let k = 1; k <= BEAM_SEGS; k++) {
    const d = k * BEAM_SEG_LEN;
    const bx = e.x + dx * d;
    const bz = e.z + dz * d;
    addLine(v, ax, ay, az, bx, ay, bz, w, h, bm.active);
    ax = bx; az = bz;
  }
}

// 소환 예고: 졸개가 생길 고리 둘레에 원을 그린다. tele가 커질수록 굵어진다.
function drawSummonRing(v, run, e, radius) {
  const w = 0.1 + e.tele * 0.2;
  let ax = e.x + radius;
  let az = e.z;
  let ay = groundY(run, ax, az) + 0.3;
  for (let k = 1; k <= SUMMON_RING_SEGS; k++) {
    const a = (k / SUMMON_RING_SEGS) * Math.PI * 2;
    const bx = e.x + Math.cos(a) * radius;
    const bz = e.z + Math.sin(a) * radius;
    const by = groundY(run, bx, bz) + 0.3;
    addLine(v, ax, ay, az, bx, by, bz, w, 0.1, false);
    ax = bx; az = bz; ay = by;
  }
}

function drawPlayer(v, run, t, dt) {
  const p = run.player;
  const spd = Math.sqrt(p.vx * p.vx + p.vz * p.vz);
  const mv = spd > 3 ? 1 : spd * 0.33;
  v.plWalk += spd * dt * 1.3;
  const dashing = p.dashT > 0;
  const grp = v.pl;
  grp.position.set(p.x, p.y, p.z);
  grp.rotation.set(0, p.yaw, 0);
  let lean = -0.1 * mv;
  if (dashing) lean = -0.6;
  if (run.phase === PHASE.DEAD) {
    grp.rotation.z = Math.min(1, run.deadT * 2.5) * 1.45;
    lean = 0;
  } else {
    grp.rotation.z = 0;
  }
  grp.rotation.x = lean;
  let swing = Math.sin(v.plWalk) * 0.9 * mv;
  if (!p.onGround) swing = 0.7;
  v.plLegL.rotation.x = swing;
  v.plLegR.rotation.x = p.onGround ? -swing : -0.35;
  v.plUpper.position.y = p.onGround ? Math.abs(Math.sin(v.plWalk)) * 0.05 * mv : 0;
  const flick = 0.8 + Math.sin(t * 40) * 0.2;
  const flameK = dashing ? 2.2 : (p.onGround ? 0.45 + mv * 0.2 : 1.2);
  v.plFlameL.scale.set(1, flameK * flick, 1);
  v.plFlameR.scale.set(1, flameK * flick, 1);
  const wt = p.stats.weaponType;
  v.plRifle.visible = wt === 'rifle';
  v.plShotgun.visible = wt === 'shotgun';
  v.plRail.visible = wt === 'rail';
  const hf = p.hurtFlashT > 0 ? Math.min(1, p.hurtFlashT * 6) * 0.7 : 0;
  S.player.mat.emissive.setRGB(hf, hf * 0.15, hf * 0.15);
  v.pl.visible = !(p.invulnT > 0 && Math.sin(t * 50) > 0.6 && !dashing);
  addShadow(v, run, p.x, p.y, p.z, 1.05);
}

function syncRun(v, run, dt) {
  v.t += dt;
  const t = v.t;
  for (let m = 0; m < v.models.length; m++) v.models[m].n = 0;
  v.lineN = 0;
  v.shadowN = 0;
  v.outlineN = 0;

  const list = run.enemies;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e.alive) continue;
    const ti = S.typeIndex[e.type];
    if (ti === undefined) continue;
    drawEnemy(v, run, e, ti, t, dt);
  }
  if (run.boss.alive) {
    drawBoss(v, run, run.boss, t);
  } else {
    v.bossOrmun.visible = false;
    v.bossEiron.visible = false;
  }
  drawPlayer(v, run, t, dt);

  for (let m = 0; m < v.models.length; m++) {
    const mdl = v.models[m];
    for (let k = 0; k < mdl.meshes.length; k++) {
      const mesh = mdl.meshes[k];
      mesh.count = mdl.n;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
  }
  v.outline.count = v.outlineN;
  v.outline.instanceMatrix.needsUpdate = true;
  v.outline.instanceColor.needsUpdate = true;
  v.shadow.count = v.shadowN;
  v.shadow.instanceMatrix.needsUpdate = true;
  v.lines.count = v.lineN;
  v.lines.instanceMatrix.needsUpdate = true;
  v.lines.instanceColor.needsUpdate = true;
}
// @endhot
