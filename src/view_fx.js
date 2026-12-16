// 원정 효과 그리기: 탄환, 지연 타격 예고 원, 지대, 드롭 빛기둥, 상자, 비컨, 빛줄기, 입자. 설계 4.23.
// 브라우저 모듈. 전역 THREE(r128)를 쓴다. 모든 풀은 InstancedMesh로, 행렬과 색은 배열에 직접 쓴다.
// 그리기 호출 목표 18 이하: 조준 표시, 적 탄환, 아군 탄환, 예고 고리, 지대 원, 지대 띠, 드롭 기둥, 드롭 보석,
// 상자 몸체, 상자 띠, 비컨 기둥, 비컨 고리, 충격 고리, 섬광, 입자, 빛줄기, 빛 웅덩이.
// 빛은 "흰 심 + 색 번짐" 두 겹으로 그린다(미술 방향 2.3). 섬광은 카메라를 보는 부드러운 판이다(정점 셰이더가 돌린다).
import {
  ENEMY_SHOT_CAP, PLAYER_SHOT_CAP, STRIKE_CAP, ZONE_CAP, DROP_CAP, PARTICLE_CAP, BEAM_CAP,
  BEAM_VIS_TIME, FX, OWNER, STRIKE, ZONE, BEACON, MUZZLE_RIGHT, MUZZLE_FWD, MUZZLE_Y,
} from './constants.js';
import { RARITIES, SIDEARMS } from './data.js';
import { heightAt } from './terrain.js';
import { aimPreview } from './player.js';
import { CHARACTERS, MELEE_CHARS } from './kits.js';
import { markGlow } from './glow.js';

const CHEST_CAP = 24;
const RING_CAP = 24;
const FLASH_CAP = 16;
const FLASH_INST = FLASH_CAP * 3;   // 섬광 하나에 판 최대 3장(번짐, 흰 심, 치명타는 십자 빛줄기 대신 심 자리에 2장)
const POOL_CAP = 48;               // 빛 웅덩이 칸 수(미술 방향 3장 4번)
const BLAST_CAP = 8;               // 폭발 웅덩이 기록 수
const BLAST_POOL_TIME = 0.25;
const CHEST_BLINK_PERIOD = 2;   // 닫힌 상자 깜빡임 주기(초)
const CHEST_BLINK_ON = 0.15;    // 주기 중 켜져 있는 비율
const TRAIL_LIMIT = 130;     // 입자가 이 수를 넘으면 탄 꼬리를 더 만들지 않는다
const LIGHTNING_TIME = 0.18;
const PILLAR_H = 14;
const BOOST_PILLAR_H = 2;    // 드묾, 전설, 특수 강화 아이템의 짧은 기둥(흔함은 기둥 없음). 장비의 14 m 기둥과 구분된다
const BEACON_H = 60;
const WEATHER_MAX = 96;           // 날씨 입자 칸 수(look.weather.count의 상한). 입자 메시를 그대로 쓰므로 그리기 호출이 늘지 않는다
const WEATHER_BOX = 56;           // 입자는 플레이어 주변 이 한 변의 상자 안에서 되감긴다
const WEATHER_H = 14;

const CYAN = 0x7DF9FF;
const RED = 0xFF4D5E;
const FLASH = 0xFFE66D;
const GREEN = 0x9DFF8A;
const ORANGE = 0xFF9A2E;
const AMBER = 0xFFB347;
const WHITE = 0xF2F4F7;
const PURPLE = 0xB06CFF;
const MAGENTA = 0xFF6AD5;   // 노을 색(이단 점프)

// 보조 무장 색(설계 1.5). 쌓임 연출은 부위 쌓임이면 FLASH, 신호기면 PURPLE을 쓴다.
const SIDE_HEX = {};
for (const id of Object.keys(SIDEARMS)) SIDE_HEX[id] = parseInt(SIDEARMS[id].color.slice(1), 16);
// 빛줄기 종류별 수명(초). 0 1 2는 기본 사격, 3은 번개, 4 갈래탄, 5 관통 섬광, 6 연쇄 방전
const BEAM_LIFE = [BEAM_VIS_TIME, BEAM_VIS_TIME, BEAM_VIS_TIME, LIGHTNING_TIME, 0.12, 0.25, 0.15];

// 끌어서 시전 조준 표시 색(스킬 아이콘 색): 파쇄탄, 궤도 낙하, 내리꽂기
const AIM_HEX = [0xFF8A3D, 0x8FE8FF, 0xFFB347];
const AIM_GRAY = 0x9AA0A6;
const CHAR_HEX = {};   // 인양사 이펙트 색(하람 외 조준 표시 색)
for (const id of Object.keys(CHARACTERS)) CHAR_HEX[id] = parseInt(CHARACTERS[id].fx.slice(1), 16);
const AIM_LIFT = 0.15;
const AIM_BAR_HALF_WIDTH = 0.12;

const SHOT_HEX = [0xFF4D5E, 0xFF8A2B, 0x8FD8FF, 0xFFD84D];
const RARITY_HEX = RARITIES.map((r) => parseInt(r.color.slice(1), 16));

// 상자 종류 인덱스: 0 소형, 1 대형, 2 지정, 3 봉인, 4 잔해, 5 수리 기둥(data.js CHEST_KINDS 순서)
const CHEST_W = new Float32Array([1.1, 1.6, 1.1, 1.3, 1.4, 0.7]);
const CHEST_H = new Float32Array([0.8, 1.1, 0.8, 1.5, 0.5, 2.2]);
const CHEST_D = new Float32Array([0.8, 1.1, 0.8, 1.3, 1.2, 0.7]);
const CHEST_BAND = [0xFFE66D, 0xFF9A2E, 0x7DE2D1, 0xFF4D5E, 0x8A8F94, 0x9DFF8A];
const CHEST_NAMES = ['small', 'large', 'typed', 'sealed', 'debris', 'repair'];
const CHEST_BODY = 0x3A4452;
const CHEST_BODY_USED = 0x1E232A;

let res = null;   // 모듈 범위 공용 지오메트리와 재질. 첫 createFxView에서 만들고 dispose에서 해제한다.

function flat(geo) {
  geo.rotateX(-Math.PI / 2);
  return geo;
}

// 속이 찬 원판과 테두리 고리를 한 지오메트리로 합친다(조준 표시: 겹친 테두리가 더 밝다).
function mergeFlat(a, b) {
  const pa = a.attributes.position.array;
  const pb = b.attributes.position.array;
  const pos = new Float32Array(pa.length + pb.length);
  pos.set(pa);
  pos.set(pb, pa.length);
  const ia = a.index.array;
  const ib = b.index.array;
  const nv = a.attributes.position.count;
  const idx = new Uint16Array(ia.length + ib.length);
  idx.set(ia);
  for (let i = 0; i < ib.length; i++) idx[ia.length + i] = ib[i] + nv;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  a.dispose();
  b.dispose();
  return g;
}

function buildResources() {
  const sphere = new THREE.IcosahedronGeometry(1, 0);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const caseGeo = new THREE.CylinderGeometry(0.65, 0.65, 1, 8, 4, false, Math.PI / 8);
  const casePos = caseGeo.attributes.position;
  for (let i = 0; i < casePos.count; i++) {
    const bevel = Math.abs(casePos.getY(i)) > 0.49 ? 0.78 : 1;
    casePos.setX(i, casePos.getX(i) * bevel);
    casePos.setZ(i, casePos.getZ(i) * bevel);
  }
  caseGeo.computeVertexNormals();
  const ring = flat(new THREE.RingGeometry(0.9, 1, 32));
  const beaconRing = flat(new THREE.RingGeometry(0.985, 1, 64));
  const disc = flat(new THREE.CircleGeometry(1, 16));
  const pillar = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
  pillar.translate(0, 0.5, 0);
  const pillarPos = pillar.attributes.position;
  const pillarTint = new Float32Array(pillarPos.count * 3);
  for (let i = 0; i < pillarPos.count; i++) {
    const fade = 1 - pillarPos.getY(i) * 0.96;
    pillarTint.fill(fade, i * 3, i * 3 + 3);
  }
  pillar.setAttribute('color', new THREE.BufferAttribute(pillarTint, 3));
  const gem = new THREE.OctahedronGeometry(1, 0);
  const aim = mergeFlat(flat(new THREE.CircleGeometry(1, 32)), flat(new THREE.RingGeometry(0.92, 1, 32)));
  const glowTex = makeGlowTexture();
  const quad = new THREE.PlaneGeometry(2, 2);   // 섬광 판(정점 셰이더가 카메라 쪽으로 돌린다)
  const pool = flat(new THREE.CircleGeometry(1, 20));
  // 섬광: 방사형 그라데이션 판. 인스턴스 행렬의 위치와 x, y 크기만 쓰고 판은 늘 화면을 본다
  const spark = new THREE.MeshBasicMaterial({
    map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  spark.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
      vec4 mvPosition = vec4(0.0, 0.0, 0.0, 1.0);
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
        mvPosition = modelViewMatrix * mvPosition;
        mvPosition.xy += position.xy * vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
      #else
        mvPosition = modelViewMatrix * vec4(transformed, 1.0);
      #endif
      gl_Position = projectionMatrix * mvPosition;
    `);
  };
  // 빛 웅덩이: 바닥에 눕힌 원판에 같은 그라데이션을 입혀 더한다
  const poolMat = new THREE.MeshBasicMaterial({
    map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const solid = new THREE.MeshBasicMaterial({});
  const glow = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const ground = new THREE.MeshBasicMaterial({
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const beaconGround = new THREE.MeshBasicMaterial({
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false,
  });
  const beam = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  const shell = new THREE.MeshLambertMaterial({ flatShading: true });
  return { sphere, box, caseGeo, ring, beaconRing, disc, pillar, gem, aim, quad, pool, glowTex, solid, glow, ground, beaconGround, beam, shell, spark, poolMat };
}

// 64x64 방사형 그라데이션(가운데 흰색, 가장자리 투명). 섬광 판과 빛 웅덩이가 함께 쓴다.
function makeGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.32)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.08)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  return tex;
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
  if (mat !== res.shell) markGlow(m);   // 상자 몸체 말고는 모두 빛나는 물체다(번짐 패스, 미술 방향 2.1)
  parent.add(m);
  return m;
}

function hexOfCss(css) { // '#RRGGBB' 문자열을 숫자로
  return parseInt(css.slice(1), 16);
}

// 화려함 낮음: 날씨 입자(비, 재, 눈 같은 장식)와 바닥 빛 웅덩이를 그리지 않는다
let lowFx = false;
export function setFxLow(v) { lowFx = v === true; }

// 스테이지가 바뀔 때 look.weather를 숫자로 풀어 둔다(매 프레임 읽지 않으려고)
const W = { n: 0, hex: 0xffffff, sx: 0.05, sy: 0.05, sz: 0.05, vx: 0, vy: 0, vz: 0, rot: 0 };
function readWeather(def) {
  const w = def?.look?.weather;
  if (w === undefined) { W.n = 0; return; }
  W.n = Math.min(w.count, WEATHER_MAX);
  W.hex = hexOfCss(w.color);
  W.sx = w.size[0]; W.sy = w.size[1]; W.sz = w.size[2];
  W.vx = w.vel[0]; W.vy = w.vel[1]; W.vz = w.vel[2];
  W.rot = Math.atan2(-w.vel[2], w.vel[0]);
}

// @hot
// i번째 인스턴스를 위치, 축별 크기, y축 회전으로 쓴다.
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

function setC(m, i, hex, k) {
  const a = m.instanceColor.array;
  const o = i * 3;
  a[o] = ((hex >> 16) & 255) * k / 255;
  a[o + 1] = ((hex >> 8) & 255) * k / 255;
  a[o + 2] = (hex & 255) * k / 255;
}

// hex 색을 흰색 쪽으로 f(0~1)만큼 섞은 색
function toWhite(hex, f) {
  const r = (hex >> 16) & 255;
  const g = (hex >> 8) & 255;
  const b = hex & 255;
  return (Math.round(r + (255 - r) * f) << 16) | (Math.round(g + (255 - g) * f) << 8) | Math.round(b + (255 - b) * f);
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

function chestKind(k) {
  if (typeof k === 'number') return k < 0 ? 0 : (k > 5 ? 5 : k | 0);
  for (let i = 0; i < 6; i++) if (CHEST_NAMES[i] === k) return i;
  return 0;
}

function weaponKind(ref) {
  if (ref === 'shotgun') return 1;
  if (ref === 'rail') return 2;
  return 0;
}

function sideHex(ref) {
  const h = SIDE_HEX[ref];
  return h === undefined ? WHITE : h;
}

function stackHex(ref) {
  const h = SIDE_HEX[ref];
  if (h !== undefined) return h;
  return ref === 'scanner' ? PURPLE : FLASH;
}
// @endhot

export function createFxView(scene) {
  if (!res) res = buildResources();
  const R = res;
  const root = new THREE.Group();
  scene.add(root);
  let parentScene = scene;

  const mEnemyShot = makeInst(R.sphere, R.solid, ENEMY_SHOT_CAP, root);
  const mPlayerShot = makeInst(R.sphere, R.solid, PLAYER_SHOT_CAP, root);
  const mStrike = makeInst(R.ring, R.ground, STRIKE_CAP * 2, root);
  const mZoneDisc = makeInst(R.disc, R.ground, ZONE_CAP * 2, root);
  const mZoneBar = makeInst(R.box, R.ground, ZONE_CAP, root);
  const mPillar = makeInst(R.pillar, R.beam, DROP_CAP * 2, root);   // 드롭마다 심과 번짐 두 칸
  const mGem = makeInst(R.gem, R.solid, DROP_CAP + 1, root);
  const mCube = makeInst(R.box, R.solid, DROP_CAP, root);          // 강화 아이템: 낮게 뜬 작은 정육면체
  const mDropRing = makeInst(R.ring, R.ground, DROP_CAP, root);    // 강화 아이템: 바닥 고리
  const mChest = makeInst(R.caseGeo, R.shell, CHEST_CAP + 1, root);
  const mBand = makeInst(R.box, R.solid, CHEST_CAP + 1, root);
  const mBeacon = makeInst(R.pillar, R.beam, 2, root);
  const mBeaconRing = makeInst(R.beaconRing, R.beaconGround, 1, root);
  const mShock = makeInst(R.ring, R.ground, RING_CAP, root);
  const mFlash = makeInst(R.quad, R.spark, FLASH_INST + CHEST_CAP, root);   // 뒤쪽 칸은 닫힌 상자 깜빡임(상자당 1개)
  const mPool = makeInst(R.pool, R.poolMat, POOL_CAP, root);   // 빛 웅덩이(빛나는 것 밑의 바닥 빛)
  const mPart = makeInst(R.box, R.glow, PARTICLE_CAP + WEATHER_MAX, root);
  const mAim = makeInst(R.aim, R.ground, 3, root);   // 끌어서 시전 조준 표시: 목표 원판과 고리, 발밑에서 이어지는 띠, 내리꽂기의 드래그한 곳 표시

  // 입체 탄도를 한 번에 그리고 조각의 방향 계산용 객체를 공유한다.
  const lines = makeInst(R.box, R.glow, BEAM_CAP * 4, root);   // 빛줄기 하나에 조각 최대 4개(관통 섬광 3, 기본 사격은 심과 번짐)
  const segment = new THREE.Object3D();
  const direction = new THREE.Vector3();

  // 입자 상태
  const pX = new Float32Array(PARTICLE_CAP);
  const pY = new Float32Array(PARTICLE_CAP);
  const pZ = new Float32Array(PARTICLE_CAP);
  const pVX = new Float32Array(PARTICLE_CAP);
  const pVY = new Float32Array(PARTICLE_CAP);
  const pVZ = new Float32Array(PARTICLE_CAP);
  const pLife = new Float32Array(PARTICLE_CAP);
  const pMax = new Float32Array(PARTICLE_CAP);
  const pSize = new Float32Array(PARTICLE_CAP);
  const pGrav = new Float32Array(PARTICLE_CAP);
  const pHex = new Int32Array(PARTICLE_CAP);
  let pN = 0;
  let weatherDef = null;

  // 충격 고리 상태
  const rX = new Float32Array(RING_CAP);
  const rY = new Float32Array(RING_CAP);
  const rZ = new Float32Array(RING_CAP);
  const rR0 = new Float32Array(RING_CAP);
  const rR1 = new Float32Array(RING_CAP);
  const rLife = new Float32Array(RING_CAP);
  const rMax = new Float32Array(RING_CAP);
  const rHex = new Int32Array(RING_CAP);
  let rN = 0;

  // 섬광 구 상태
  const fX = new Float32Array(FLASH_CAP);
  const fY = new Float32Array(FLASH_CAP);
  const fZ = new Float32Array(FLASH_CAP);
  const fR0 = new Float32Array(FLASH_CAP);
  const fR1 = new Float32Array(FLASH_CAP);
  const fLife = new Float32Array(FLASH_CAP);
  const fMax = new Float32Array(FLASH_CAP);
  const fHex = new Int32Array(FLASH_CAP);
  const fCross = new Uint8Array(FLASH_CAP);   // 1이면 십자 빛줄기를 더한다(치명타)
  let fN = 0;

  // 폭발 웅덩이 기록: x z 반경 남은시간 색
  const blast = new Float32Array(BLAST_CAP * 5);
  let blastAt = 0;

  // 빛줄기 칸: x0 y0 z0 x1 y1 z1 life kind
  const bm = new Float32Array(BEAM_CAP * 8);
  let bN = 0;

  let t = 0;
  let trailT = 0;
  let flashN = 0;   // 이번 프레임 섬광 판 수(상자 깜빡임이 그 뒤 칸을 쓴다)
  let poolN = 0;
  const AP = { slot: 0, x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, radius: 0, differs: false, kind: 'point', dirX: 0, dirZ: 0, width: 0 };

  // @hot
  function emit(x, y, z, vx, vy, vz, life, size, hex, grav) {
    if (pN >= PARTICLE_CAP) return;
    const i = pN++;
    pX[i] = x; pY[i] = y; pZ[i] = z;
    pVX[i] = vx; pVY[i] = vy; pVZ[i] = vz;
    pLife[i] = life; pMax[i] = life; pSize[i] = size; pHex[i] = hex; pGrav[i] = grav;
  }

  // 사방으로 터지는 입자. up은 위쪽 속도 가산.
  function burst(x, y, z, n, speed, up, life, size, hex, grav) {
    for (let k = 0; k < n; k++) {
      const th = Math.random() * 6.2832;
      const u = Math.random() * 2 - 1;
      const s = Math.sqrt(1 - u * u);
      const sp = speed * (0.5 + Math.random() * 0.5);
      emit(x, y, z, Math.cos(th) * s * sp, u * sp + up, Math.sin(th) * s * sp,
        life * (0.7 + Math.random() * 0.3), size, hex, grav);
    }
  }

  function addRing(x, y, z, r0, r1, life, hex) {
    if (rN >= RING_CAP) return;
    const i = rN++;
    rX[i] = x; rY[i] = y + 0.2; rZ[i] = z; rR0[i] = r0; rR1[i] = r1;
    rLife[i] = life; rMax[i] = life; rHex[i] = hex;
  }

  function addFlash(x, y, z, r0, r1, life, hex) {
    if (fN >= FLASH_CAP) return;
    const i = fN++;
    fX[i] = x; fY[i] = y; fZ[i] = z; fR0[i] = r0; fR1[i] = r1;
    fLife[i] = life; fMax[i] = life; fHex[i] = hex; fCross[i] = 0;
  }

  function addBlast(x, z, r, hex) {
    const o = blastAt * 5;
    blast[o] = x; blast[o + 1] = z; blast[o + 2] = r; blast[o + 3] = BLAST_POOL_TIME; blast[o + 4] = hex;
    blastAt = (blastAt + 1) % BLAST_CAP;
  }

  function addBeam(x0, y0, z0, x1, y1, z1, kind) {
    let i = bN;
    if (bN >= BEAM_CAP) i = 0;   // 가득 차면 가장 앞 칸을 덮어쓴다
    else bN++;
    const o = i * 8;
    bm[o] = x0; bm[o + 1] = y0; bm[o + 2] = z0;
    bm[o + 3] = x1; bm[o + 4] = y1; bm[o + 5] = z1;
    bm[o + 6] = BEAM_LIFE[kind];
    bm[o + 7] = kind;
  }

  function putSeg(v, x0, y0, z0, x1, y1, z1, hex, k0, k1, wm) {
    direction.set(x1 - x0, y1 - y0, z1 - z0);
    const length = direction.length();
    segment.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5);
    const width = (0.026 + 0.043 * k1) * wm;
    segment.scale.set(width, length, width);
    segment.quaternion.setFromUnitVectors(segment.up, direction.normalize());
    segment.updateMatrix();
    lines.setMatrixAt(v, segment.matrix);
    setC(lines, v, hex, (k0 + k1) * 0.5);
  }

  function stepBeams(dt) {
    let segs = 0;
    let i = 0;
    while (i < bN) {
      const o = i * 8;
      bm[o + 6] -= dt;
      if (bm[o + 6] <= 0) {
        // 마지막 칸을 가져와 메운다
        bN--;
        if (i < bN) {
          const q = bN * 8;
          for (let k = 0; k < 8; k++) bm[o + k] = bm[q + k];
        }
        continue;
      }
      const kind = bm[o + 7];
      const x0 = bm[o]; const y0 = bm[o + 1]; const z0 = bm[o + 2];
      const x1 = bm[o + 3]; const y1 = bm[o + 4]; const z1 = bm[o + 5];
      if (kind === 3 || kind === 6) {
        const f = bm[o + 6] / BEAM_LIFE[kind];
        const c1 = kind === 3 ? CYAN : SIDE_HEX.arc;
        const c2 = kind === 3 ? WHITE : 0xE6D5FF;
        const ax = x0 + (x1 - x0) * 0.33 + (Math.random() - 0.5) * 1.2;
        const ay = y0 + (y1 - y0) * 0.33 + (Math.random() - 0.5) * 1.2;
        const az = z0 + (z1 - z0) * 0.33 + (Math.random() - 0.5) * 1.2;
        const bx = x0 + (x1 - x0) * 0.66 + (Math.random() - 0.5) * 1.2;
        const by = y0 + (y1 - y0) * 0.66 + (Math.random() - 0.5) * 1.2;
        const bz = z0 + (z1 - z0) * 0.66 + (Math.random() - 0.5) * 1.2;
        putSeg(segs++, x0, y0, z0, ax, ay, az, c1, f, f, 1);
        putSeg(segs++, ax, ay, az, bx, by, bz, c2, f, f, 1);
        putSeg(segs++, bx, by, bz, x1, y1, z1, c1, f, f, 1);
      } else if (kind === 4) {
        // 갈래탄: 노란 빛줄기, 굵기는 기본 사격의 1.5배
        const f = bm[o + 6] / BEAM_LIFE[4];
        putSeg(segs++, x0, y0, z0, x1, y1, z1, SIDE_HEX.rifle, f * 0.4, f, 1.5);
      } else if (kind === 5) {
        // 관통 섬광: 하늘색 굵은 빛줄기(기본의 3배 굵기)와 바깥 두 겹
        const f = bm[o + 6] / BEAM_LIFE[5];
        putSeg(segs++, x0, y0, z0, x1, y1, z1, 0xE8FBFF, f * 0.5, f, 3);
        putSeg(segs++, x0, y0 + 0.1, z0, x1, y1 + 0.1, z1, SIDE_HEX.rail, f * 0.25, f * 0.8, 2);
        putSeg(segs++, x0, y0 - 0.1, z0, x1, y1 - 0.1, z1, SIDE_HEX.rail, f * 0.25, f * 0.8, 2);
      } else {
        // 기본 사격: 흰 쪽으로 40% 섞은 심과 폭 3배, 밝기 0.3의 번짐 조각
        const f = bm[o + 6] / BEAM_VIS_TIME;
        const hex = kind === 2 ? 0xc2fcff : CYAN;
        putSeg(segs++, x0, y0, z0, x1, y1, z1, toWhite(hex, 0.4), f * 0.3, f, 1);
        putSeg(segs++, x0, y0, z0, x1, y1, z1, hex, f * 0.09, f * 0.3, 3);
        if (kind === 2) {
          putSeg(segs++, x0, y0 + 0.05, z0, x1, y1 + 0.05, z1, CYAN, f * 0.2, f * 0.7, 1);
          putSeg(segs++, x0, y0 - 0.05, z0, x1, y1 - 0.05, z1, CYAN, f * 0.2, f * 0.7, 1);
        }
      }
      i++;
    }
    finish(lines, segs);
  }

  function stepParticles(run, dt) {
    const drag = 1 - Math.min(0.9, 2.5 * dt);
    let i = 0;
    while (i < pN) {
      pLife[i] -= dt;
      if (pLife[i] <= 0) {
        pN--;
        const q = pN;
        if (i < q) {
          pX[i] = pX[q]; pY[i] = pY[q]; pZ[i] = pZ[q];
          pVX[i] = pVX[q]; pVY[i] = pVY[q]; pVZ[i] = pVZ[q];
          pLife[i] = pLife[q]; pMax[i] = pMax[q]; pSize[i] = pSize[q];
          pHex[i] = pHex[q]; pGrav[i] = pGrav[q];
        }
        continue;
      }
      pVY[i] -= pGrav[i] * dt;
      pVX[i] *= drag; pVZ[i] *= drag;
      pX[i] += pVX[i] * dt; pY[i] += pVY[i] * dt; pZ[i] += pVZ[i] * dt;
      const k = pLife[i] / pMax[i];
      const s = pSize[i] * (0.3 + 0.7 * k);
      setM(mPart, i, pX[i], pY[i], pZ[i], s, s, s, pX[i] * 3);
      // 갓 태어난 입자는 흰 쪽으로 60%까지 섞고 수명에 따라 제 색으로 돌아온다
      setC(mPart, i, k > 0.7 ? toWhite(pHex[i], (k - 0.7) * 2) : pHex[i], 0.3 + 0.7 * k);
      i++;
    }
    const player = run.player;
    if (weatherDef !== run.stageDef) { // 스테이지가 바뀔 때만 읽는다
      weatherDef = run.stageDef;
      readWeather(weatherDef);
    }
    // 날씨: 위치는 시간과 번호의 식으로 구한다(할당 없음, 시뮬레이션과 무관). 플레이어 주변 상자 안에서 되감긴다
    const wn = lowFx ? 0 : W.n;
    for (let j = 0; j < wn; j++) {
      let fx = j * 0.7548776662; fx -= Math.floor(fx);
      let fz = j * 0.5698402909; fz -= Math.floor(fz);
      let fy = j * 0.6180339887 + 0.37; fy -= Math.floor(fy);
      let dx = fx * WEATHER_BOX + W.vx * t; dx -= Math.floor(dx / WEATHER_BOX) * WEATHER_BOX;
      let dz = fz * WEATHER_BOX + W.vz * t; dz -= Math.floor(dz / WEATHER_BOX) * WEATHER_BOX;
      let dy = fy * WEATHER_H + W.vy * t; dy -= Math.floor(dy / WEATHER_H) * WEATHER_H;
      setM(mPart, pN + j, player.x + dx - WEATHER_BOX / 2, player.y + dy - 1, player.z + dz - WEATHER_BOX / 2,
        W.sx, W.sy, W.sz, W.rot);
      setC(mPart, pN + j, W.hex, 0.2 + 0.1 * Math.sin(t + j));
    }
    finish(mPart, pN + wn);
  }

  function stepRings(dt) {
    let i = 0;
    while (i < rN) {
      rLife[i] -= dt;
      if (rLife[i] <= 0) {
        rN--;
        const q = rN;
        if (i < q) {
          rX[i] = rX[q]; rY[i] = rY[q]; rZ[i] = rZ[q]; rR0[i] = rR0[q]; rR1[i] = rR1[q];
          rLife[i] = rLife[q]; rMax[i] = rMax[q]; rHex[i] = rHex[q];
        }
        continue;
      }
      const p = 1 - rLife[i] / rMax[i];
      const e = 1 - (1 - p) * (1 - p);   // 처음에 빠르게 퍼지고 끝에서 느려진다
      const r = rR0[i] + (rR1[i] - rR0[i]) * e;
      setM(mShock, i, rX[i], rY[i], rZ[i], r, 1, r, 0);
      setC(mShock, i, rHex[i], 1 - p);
      i++;
    }
    finish(mShock, rN);
  }

  function stepFlashes(dt) {
    let i = 0;
    while (i < fN) {
      fLife[i] -= dt;
      if (fLife[i] <= 0) {
        fN--;
        const q = fN;
        if (i < q) {
          fX[i] = fX[q]; fY[i] = fY[q]; fZ[i] = fZ[q]; fR0[i] = fR0[q]; fR1[i] = fR1[q];
          fLife[i] = fLife[q]; fMax[i] = fMax[q]; fHex[i] = fHex[q]; fCross[i] = fCross[q];
        }
        continue;
      }
      i++;
    }
    // 섬광마다 색 번짐 판(넓게, 밝기 0.4)과 흰 심 판(좁게). 치명타는 십자 빛줄기 2장을 더한다
    let n = 0;
    for (let j = 0; j < fN; j++) {
      const p = 1 - fLife[j] / fMax[j];
      const r = fR0[j] + (fR1[j] - fR0[j]) * p;
      const k = 1 - p;
      setM(mFlash, n, fX[j], fY[j], fZ[j], r * 1.6, r * 1.6, 1, 0);
      setC(mFlash, n, fHex[j], k * 0.55);
      n++;
      setM(mFlash, n, fX[j], fY[j], fZ[j], r * 0.7, r * 0.7, 1, 0);
      setC(mFlash, n, toWhite(fHex[j], 0.4), k);
      n++;
      if (fCross[j] === 1) {
        setM(mFlash, n, fX[j], fY[j], fZ[j], 1.2 * (0.6 + 0.4 * k), 0.08, 1, 0);
        setC(mFlash, n, toWhite(fHex[j], 0.4), k);
        n++;
        setM(mFlash, n, fX[j], fY[j], fZ[j], 0.08, 1.2 * (0.6 + 0.4 * k), 1, 0);
        setC(mFlash, n, toWhite(fHex[j], 0.4), k);
        n++;
      }
    }
    flashN = n;
    finish(mFlash, n);
  }

  // 닫힌 상자 위의 작은 노란 깜빡임(무기 스킬 설계 3.2). 2초에 한 번 짧게 번쩍여 표식 없이도 멀리서 눈에 띈다.
  // 상자마다 박자를 어긋나게 해서 한꺼번에 깜빡이지 않는다. 기존 섬광 메시의 뒤쪽 칸을 쓴다.
  function blinkChests(run) {
    const is = run.interactables;
    let n = flashN;
    for (let i = 0; i < is.length && n < FLASH_INST + CHEST_CAP; i++) {
      const c = is[i];
      if (!c.active || c.used) continue;
      const k = chestKind(c.kind);
      if (k > 2) continue;   // 소형, 대형, 지정 보급함만
      let ph = (t + i * 0.37) % CHEST_BLINK_PERIOD;
      ph /= CHEST_BLINK_PERIOD;
      if (ph > CHEST_BLINK_ON) continue;
      const a = Math.sin(ph / CHEST_BLINK_ON * Math.PI);
      const r = (0.25 + 0.2 * a) * 1.6;
      setM(mFlash, n, c.x, c.y + CHEST_H[k] + 0.7, c.z, r, r, 1, 0);
      setC(mFlash, n, 0xFFD84D, a * 0.85);
      n++;
    }
    finish(mFlash, n);
  }

  function syncShots(run) {
    const es = run.enemyShots;
    let n = 0;
    for (let i = 0; i < es.length; i++) {
      const s = es[i];
      if (!s.active) continue;
      const r = (s.radius > 0.15 ? s.radius : 0.15) * (1 + 0.15 * Math.sin(t * 20 + i));
      const v = s.variant | 0;
      setM(mEnemyShot, n, s.x, s.y, s.z, r, r, r, t * 4 + i);
      setC(mEnemyShot, n, SHOT_HEX[v < 0 ? 0 : (v > 3 ? 3 : v)], 1);
      n++;
    }
    finish(mEnemyShot, n);
    const ps = run.playerShots;
    n = 0;
    for (let i = 0; i < ps.length; i++) {
      const s = ps[i];
      if (!s.active) continue;
      const r = (s.radius > 0.3 ? s.radius : 0.3) * (1 + 0.1 * Math.sin(t * 24 + i));
      setM(mPlayerShot, n, s.x, s.y, s.z, r, r, r, t * 6 + i);
      setC(mPlayerShot, n, CYAN, 1);
      n++;
    }
    finish(mPlayerShot, n);
    // 탄 꼬리: 입자가 많이 차 있으면 만들지 않는다
    trailT -= 1 / 60;
    if (trailT <= 0) {
      trailT = 0.06;
      for (let i = 0; i < es.length; i++) {
        const s = es[i];
        if (s.active && pN < TRAIL_LIMIT) emit(s.x, s.y, s.z, 0, 0, 0, 0.2, 0.16, RED, 0);
      }
      for (let i = 0; i < ps.length; i++) {
        const s = ps[i];
        if (s.active && pN < TRAIL_LIMIT) emit(s.x, s.y, s.z, 0, 0, 0, 0.25, 0.22, CYAN, 0);
      }
      const gp = run.player;
      if (gp.glideT > 0 && pN < TRAIL_LIMIT) {   // 활공 중: 양 어깨 높이에서 하늘색 줄기가 뒤로 흐른다
        emit(gp.x, gp.y + 1.1, gp.z, -gp.vx * 0.15, 0.3, -gp.vz * 0.15, 0.4, 0.14, CYAN, 0);
      }
    }
  }

  function syncStrikes(run) {
    const ss = run.strikes;
    let n = 0;
    for (let i = 0; i < ss.length; i++) {
      const s = ss[i];
      if (!s.active) continue;
      let p = s.total > 0 ? 1 - s.delay / s.total : 1;
      p = p < 0 ? 0 : (p > 1 ? 1 : p);
      // 내리꽂기 예고(착지 반복)는 호박색, 적 것은 빨강, 나머지 플레이어 것은 인양사 색(하람은 청록)
      const hex = s.owner === OWNER.ENEMY ? RED : (s.kind === STRIKE.DIVE ? AMBER : (run.charId !== 'haram' ? CHAR_HEX[run.charId] : CYAN));
      // 끝나기 직전에 깜박인다
      const blink = p > 0.8 ? 0.6 + 0.4 * Math.sin(t * 40) : 0.7;
      // 플레이어 타격의 radius는 aoePct 적용 전 값이라 그릴 때 곱한다.
      const rad = s.owner === OWNER.PLAYER ? s.radius * (1 + run.player.stats.aoePct / 100) : s.radius;
      setM(mStrike, n, s.x, s.y + 0.2, s.z, rad, 1, rad, 0);
      setC(mStrike, n, hex, 0.32 + blink * 0.68);
      n++;
      const r = rad * (0.1 + 0.9 * p);
      setM(mStrike, n, s.x, s.y + 0.22, s.z, r, 1, r, 0);
      setC(mStrike, n, hex, 0.35 + 0.65 * p);
      n++;
    }
    finish(mStrike, n);
  }

  function syncZones(run) {
    const zs = run.zones;
    let nd = 0;
    let nb = 0;
    for (let i = 0; i < zs.length; i++) {
      const z = zs[i];
      if (!z.active) continue;
      const hex = z.kind === ZONE.PLAYER_FIRE ? ORANGE : RED;
      let k = 0.4 + 0.2 * Math.sin(t * 12 + i * 1.7);
      if (z.t < 0.5) k *= z.t / 0.5 > 0 ? z.t / 0.5 : 0;   // 꺼지기 전에 흐려진다
      const lay = run.layout;
      const ya = (lay ? heightAt(lay, z.ax, z.az) : 0) + 0.12;
      setM(mZoneDisc, nd, z.ax, ya, z.az, z.radius, 1, z.radius, 0);
      setC(mZoneDisc, nd, hex, k);
      nd++;
      const dx = z.bx - z.ax;
      const dz = z.bz - z.az;
      const len = Math.sqrt(dx * dx + dz * dz);
      if (len > 0.01) {
        const yb = (lay ? heightAt(lay, z.bx, z.bz) : 0) + 0.12;
        setM(mZoneDisc, nd, z.bx, yb, z.bz, z.radius, 1, z.radius, 0);
        setC(mZoneDisc, nd, hex, k);
        nd++;
        setM(mZoneBar, nb, (z.ax + z.bx) * 0.5, (ya + yb) * 0.5, (z.az + z.bz) * 0.5, len, 0.02, z.radius * 2, Math.atan2(-dz, dx));
        setC(mZoneBar, nb, hex, k);
        nb++;
      }
      // 불씨
      if (pN < TRAIL_LIMIT && Math.random() < 0.15) {
        const f = Math.random();
        emit(z.ax + dx * f + (Math.random() - 0.5) * z.radius, ya, z.az + dz * f + (Math.random() - 0.5) * z.radius,
          0, 2.5, 0, 0.6, 0.14, hex, 0);
      }
    }
    finish(mZoneDisc, nd);
    finish(mZoneBar, nb);
  }

  function syncDrops(run) {
    const ds = run.drops;
    let n = 0;
    for (let i = 0; i < ds.length; i++) {
      const d = ds[i];
      if (!d.active || d.seat !== run.player.seat) continue;   // 협동: 내 드롭만 보인다(솔로는 모두 자리 0)
      const rar = d.item && d.item.rarity !== undefined ? d.item.rarity : 0;
      const hex = RARITY_HEX[rar < 0 ? 0 : (rar > 5 ? 5 : rar)];
      const grow = d.age * 3 + 0.2 > 1 ? 1 : d.age * 3 + 0.2;
      const w = 0.32 + 0.06 * Math.sin(t * 5 + i);
      const pk = 0.5 + 0.15 * Math.sin(t * 3 + i * 2);
      if (d.item && d.item.relic) {
        // 강화 아이템: 기둥 없이 낮게 뜬 작은 정육면체와 바닥 고리. 흔함이 아니면 2 m 짧은 기둥만 세운다(심과 번짐 두 겹)
        const ph = rar === 0 ? 0 : BOOST_PILLAR_H * grow;
        setM(mPillar, n * 2, d.x, d.y, d.z, 0.08, ph, 0.08, 0);
        setC(mPillar, n * 2, toWhite(hex, 0.4), pk * 2);
        setM(mPillar, n * 2 + 1, d.x, d.y, d.z, w * 1.8, ph, w * 1.8, 0);
        setC(mPillar, n * 2 + 1, hex, pk * 0.4);
        setM(mGem, n, d.x, -100, d.z, 0, 0, 0, 0);
        const cs = 0.3;
        setM(mCube, n, d.x, d.y + 0.55 + 0.1 * Math.sin(t * 3 + i), d.z, cs, cs, cs, t * 1.8 + i);
        setC(mCube, n, hex, 1);
        const rr = 0.8 + 0.08 * Math.sin(t * 4 + i);
        setM(mDropRing, n, d.x, d.y + 0.12, d.z, rr, 1, rr, 0);
        setC(mDropRing, n, hex, 0.7);
      } else {
        // 장비 기둥: 가는 흰 심(굵기 0.10)과 넓은 색 번짐(굵기 0.70) 두 겹
        setM(mPillar, n * 2, d.x, d.y, d.z, 0.10, PILLAR_H * grow, 0.10, 0);
        setC(mPillar, n * 2, toWhite(hex, 0.4), pk * 2);
        setM(mPillar, n * 2 + 1, d.x, d.y, d.z, w * 2.2, PILLAR_H * grow, w * 2.2, 0);
        setC(mPillar, n * 2 + 1, hex, pk * 0.4);
        const g = 0.34 + (rar >= 3 ? 0.1 : 0);
        setM(mGem, n, d.x, d.y + 1.1 + 0.18 * Math.sin(t * 3 + i), d.z, g, g * 1.4, g, t * 2.2 + i);
        setC(mGem, n, hex, 1);
        setM(mCube, n, d.x, -100, d.z, 0, 0, 0, 0);
        setM(mDropRing, n, d.x, -100, d.z, 0, 0, 0, 0);
      }
      n++;
      if (rar >= 2 && pN < TRAIL_LIMIT && Math.random() < 0.08) {
        emit(d.x + (Math.random() - 0.5) * 0.8, d.y + 0.2, d.z + (Math.random() - 0.5) * 0.8, 0, 2.2, 0, 0.9, 0.12, hex, 0);
      }
    }
    finish(mPillar, n * 2);
    finish(mCube, n);
    finish(mDropRing, n);
    return n;
  }

  function syncChests(run) {
    const is = run.interactables;
    let n = 0;
    for (let i = 0; i < is.length && n < CHEST_CAP; i++) {
      const c = is[i];
      if (!c.active) continue;
      const k = chestKind(c.kind);
      const w = CHEST_W[k];
      const h = CHEST_H[k];
      const d = CHEST_D[k];
      setM(mChest, n, c.x, c.y + h * 0.5, c.z, w, h, d, 0);
      setC(mChest, n, c.used ? CHEST_BODY_USED : CHEST_BODY, 1);
      let hex = CHEST_BAND[k];
      if (k === 2) {
        if (c.category === 'weapon') hex = 0xFFB347;
        else if (c.category === 'armor') hex = 0x4AA3FF;
        else if (c.category === 'trinket') hex = PURPLE;
      }
      let b = 1;
      if (c.used) b = 0.2;
      else if (k === 3 && c.sealAlive) b = 0.6 + 0.4 * Math.sin(t * 6);
      else if (k === 3) b = 1;
      else b = 0.85 + 0.15 * Math.sin(t * 3 + i);
      const bh = h * 0.22 > 0.18 ? h * 0.22 : 0.18;
      setM(mBand, n, c.x, c.y + h * 0.62, c.z, w * 1.06, bh, d * 1.06, 0);
      setC(mBand, n, hex, b);
      n++;
    }
    const bc = run.beacon;
    setM(mChest, n, bc.x, bc.y + 0.46, bc.z, 3.1, 0.92, 3.1, Math.PI / 4);
    setC(mChest, n, 0x64788a, 1);
    finish(mChest, n + 1);
    setM(mBand, n, bc.x, bc.y + 0.94, bc.z, 2.3, 0.13, 2.3, Math.PI / 4);
    setC(mBand, n, GREEN, 0.5 + 0.12 * Math.sin(t * 2));
    finish(mBand, n + 1);
  }

  function syncBeacon(run) {
    const bc = run.beacon;
    const st = bc.state;
    let k = 0.5 + 0.1 * Math.sin(t * 2);
    let wide = 1.6;
    if (st === BEACON.ARMING) {
      k = 0.7 + 0.3 * Math.sin(t * 16);
      wide = 2.2;
    } else if (st === BEACON.ACTIVE) {
      k = 0.6 + 0.4 * bc.charge;
    } else if (st === BEACON.DONE) {
      k = 0.9;
      wide = 2.0;
    }
    setM(mBeacon, 0, bc.x, bc.y, bc.z, 0.3, BEACON_H, 0.3, t);
    setC(mBeacon, 0, toWhite(GREEN, 0.4), k * 1.3);
    setM(mBeacon, 1, bc.x, bc.y, bc.z, wide, BEACON_H, wide, 0);
    setC(mBeacon, 1, GREEN, k * 0.15);
    finish(mBeacon, 2);
    // 반경 고리: 충전 중에만. 플레이어가 안에 있으면 밝다.
    if (st === BEACON.ARMING || st === BEACON.ACTIVE) {
      const dx = run.player.x - bc.x;
      const dz = run.player.z - bc.z;
      const inside = dx * dx + dz * dz <= bc.radius * bc.radius;
      setM(mBeaconRing, 0, bc.x, bc.y + 0.3, bc.z, bc.radius, 1, bc.radius, 0);
      setC(mBeaconRing, 0, GREEN, inside ? 0.6 + 0.2 * Math.sin(t * 4) : 0.3);
      finish(mBeaconRing, 1);
    } else {
      finish(mBeaconRing, 0);
    }
    // 보석 인스턴스의 마지막 칸은 비컨 핵이다. 드롭 수 다음 칸에 붙이지 않고 고정 칸을 쓴다.
    setM(mGem, DROP_CAP, bc.x, bc.y + 2.6 + 0.3 * Math.sin(t * 2), bc.z, 0.9, 1.3, 0.9, t * 1.5);
    setC(mGem, DROP_CAP, GREEN, 1);
  }

  // 빛 웅덩이 한 칸. 높이는 지면 + 0.1 m
  function putPool(run, x, z, r, hex, k) {
    if (poolN >= POOL_CAP) return;
    const lay = run.layout;
    setM(mPool, poolN, x, (lay ? heightAt(lay, x, z) : 0) + 0.1, z, r, 1, r, 0);
    setC(mPool, poolN, hex, k);
    poolN++;
  }

  // 빛나는 것 밑의 바닥 빛(미술 방향 3장 4번). 칸이 모자라면 아래 순서의 것부터 빠진다:
  // 드롭, 닫힌 상자, 비컨, 아군 탄, 적 탄, 폭발
  function syncPools(run) {
    poolN = 0;
    const ds = run.drops;
    for (let i = 0; i < ds.length; i++) {
      const d = ds[i];
      if (!d.active || d.seat !== run.player.seat) continue;
      const rar = d.item && d.item.rarity !== undefined ? d.item.rarity : 0;
      const hex = RARITY_HEX[rar < 0 ? 0 : (rar > 5 ? 5 : rar)];
      putPool(run, d.x, d.z, rar >= 3 ? 2.4 : 1.6, hex, rar >= 3 ? 0.4 : 0.3);
    }
    const is = run.interactables;
    for (let i = 0; i < is.length; i++) {
      const c = is[i];
      if (!c.active || c.used) continue;
      const k = chestKind(c.kind);
      putPool(run, c.x, c.z, 1.8, CHEST_BAND[k], 0.3);
    }
    const bc = run.beacon;
    putPool(run, bc.x, bc.z, 6, GREEN, 0.35);
    const ps = run.playerShots;
    for (let i = 0; i < ps.length; i++) {
      const sh = ps[i];
      if (sh.active) putPool(run, sh.x, sh.z, 1.2, CYAN, 0.25);
    }
    const es = run.enemyShots;
    for (let i = 0; i < es.length; i++) {
      const sh = es[i];
      if (!sh.active) continue;
      const v = sh.variant | 0;
      putPool(run, sh.x, sh.z, 1.0, SHOT_HEX[v < 0 ? 0 : (v > 3 ? 3 : v)], 0.3);
    }
    for (let i = 0; i < BLAST_CAP; i++) {
      const o = i * 5;
      if (blast[o + 3] <= 0) continue;
      putPool(run, blast[o], blast[o + 1], blast[o + 2], blast[o + 4], 0.6 * blast[o + 3] / BLAST_POOL_TIME);
    }
    finish(mPool, lowFx ? 0 : poolN);   // 낮음: 바닥 빛 웅덩이는 장식이라 그리지 않는다
  }

  // 끌어서 시전 조준 표시(무기 스킬 설계 5.4). 실제 시전과 같은 함수(aimPoint2, diveLanding)로 그린다.
  function syncAim(run) {
    if (!aimPreview(run, AP)) { finish(mAim, 0); return; }
    const hex = run.charId !== 'haram' ? CHAR_HEX[run.charId] : (AIM_HEX[AP.slot] === undefined ? WHITE : AIM_HEX[AP.slot]);
    const p = run.player;
    const k = 0.45 + 0.15 * Math.sin(t * 8);
    if (AP.kind === 'dir') {   // 방향 띠: 발밑에서 드래그한 방향으로 뻗는다(AP.radius는 길이, AP.width는 폭)
      const half = AP.radius * 0.5;
      setM(mAim, 0, p.x + AP.dirX * half, p.y + AIM_LIFT, p.z + AP.dirZ * half, half, 1, AP.width * 0.5, Math.atan2(-AP.dirZ, AP.dirX));
      setC(mAim, 0, hex, k);
      finish(mAim, 1);
      return;
    }
    setM(mAim, 0, AP.lx, AP.ly + AIM_LIFT, AP.lz, AP.radius, 1, AP.radius, 0);
    setC(mAim, 0, hex, k);
    const dx = AP.lx - p.x;
    const dz = AP.lz - p.z;
    const len = Math.sqrt(dx * dx + dz * dz);
    const ya = (p.y > AP.ly ? p.y : AP.ly) + AIM_LIFT;
    setM(mAim, 1, p.x + dx * 0.5, ya, p.z + dz * 0.5, len * 0.5, 1, AIM_BAR_HALF_WIDTH, Math.atan2(-dz, dx));
    setC(mAim, 1, hex, 0.35);
    let n = 2;
    if (AP.differs) {   // 내리꽂기: 드래그한 곳과 실제 착지점이 다르면 드래그한 곳에 회색 작은 표시를 하나 더 그린다
      setM(mAim, 2, AP.x, AP.y + AIM_LIFT, AP.z, 0.8, 1, 0.8, 0);
      setC(mAim, 2, AIM_GRAY, 0.7);
      n = 3;
    }
    finish(mAim, n);
  }

  function sync(run, dt) {
    t += dt;
    syncAim(run);
    syncShots(run);
    syncStrikes(run);
    syncZones(run);
    const nd = syncDrops(run);
    syncChests(run);
    syncBeacon(run);
    // 보석 인스턴스: 드롭 0..nd-1, 비컨 핵은 고정 칸 DROP_CAP. count를 DROP_CAP+1로 올려 둘 다 그린다.
    // 드롭 칸 nd..DROP_CAP-1은 크기 0으로 지운다.
    for (let i = nd; i < DROP_CAP; i++) setM(mGem, i, 0, -100, 0, 0, 0, 0, 0);
    finish(mGem, DROP_CAP + 1);
    stepBeams(dt);
    stepRings(dt);
    stepFlashes(dt);
    blinkChests(run);
    stepParticles(run, dt);
    for (let i = 0; i < BLAST_CAP; i++) blast[i * 5 + 3] -= dt;
    syncPools(run);
  }

  // 총구 세계 좌표(view.js의 총 위치와 크기 1.21배에 맞춘 값). 결과는 MZX, MZY, MZZ.
  let MZX = 0, MZY = 0, MZZ = 0;
  let GX = 0;   // 사건 하나의 색(case 안에서 블록을 만들지 않으려고 바깥에 둔다)
  function muzzleOf(p) {
    const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
    MZX = p.x + c * MUZZLE_RIGHT - s * MUZZLE_FWD;
    MZY = p.y + MUZZLE_Y;
    MZZ = p.z - s * MUZZLE_RIGHT - c * MUZZLE_FWD;
  }

  function consumeFx(run) {
    const list = run.fx.list;
    const cnt = run.fx.count;
    for (let i = 0; i < cnt; i++) {
      const f = list[i];
      const x = f.x; const y = f.y; const z = f.z;
      switch (f.type) {
        case FX.BEAM:
          // 판정은 몸 중심에서 하지만 그림은 총구에서 시작한다.
          muzzleOf(run.player);
          addBeam(MZX, MZY, MZZ, f.a, f.b, f.c, weaponKind(f.ref));
          break;
        case FX.LIGHTNING:
          addBeam(x, y, z, f.a, f.b, f.c, 3);
          addFlash(f.a, f.b, f.c, 0.3, 1.0, 0.15, CYAN);
          break;
        case FX.SIDE_BEAM:
          // 연쇄 방전은 start가 몸 중심이고 튀는 줄은 적에서 적으로 이어진다. 나머지는 총구에서 나간다.
          // 근접 인양사는 총구 줄기를 그리지 않는다(view_kitfx가 칼 기운으로 그린다).
          if (f.ref === 'arc') {
            addBeam(x, y, z, f.a, f.b, f.c, 6);
            addFlash(f.a, f.b, f.c, 0.2, 0.7, 0.12, SIDE_HEX.arc);
          } else if (MELEE_CHARS[run.charId] === true) {
            break;
          } else if (f.ref === 'rail') {
            muzzleOf(run.player);
            addBeam(MZX, MZY, MZZ, f.a, f.b, f.c, 5);
            addFlash(MZX, MZY, MZZ, 0.4, 1.3, 0.15, SIDE_HEX.rail);
          } else {
            muzzleOf(run.player);
            addBeam(MZX, MZY, MZZ, f.a, f.b, f.c, 4);
          }
          break;
        case FX.SIDE_BURST:
          // 파편 작렬: 주황 섬광과 고리, 바깥으로 튀는 파편 10개. a는 반경
          GX = sideHex(f.ref);
          addFlash(x, y, z, f.a * 0.2, f.a * 0.8, 0.2, GX);
          addRing(x, y - 0.5, z, f.a * 0.3, f.a, 0.3, GX);
          burst(x, y, z, 10, f.a * 2.2, 2, 0.5, 0.15, GX, 8);
          break;
        case FX.SIDE_HIT:
          // 보조 무장 적중 입자 3개(기본 적중은 6개). a가 0보다 크면 흰 고리(관통 섬광 3부터)
          // 섬광 칸은 적중마다 쓰지 않는다. 파편 작렬이 10명을 맞히면 총구와 궤도 낙하 섬광이 빠진다.
          GX = sideHex(f.ref);
          burst(x, y, z, 3, 4, 1, 0.25, 0.09, GX, 9);
          if (f.a > 0.5) addRing(x, y - 0.2, z, 0.2, 1.4, 0.25, WHITE);
          break;
        case FX.STACK_GAIN:
          // 쌓임 획득: 플레이어 주변에 그 색 고리. c가 2 이상이면(단계가 오르거나 보조 무장을 처음 얻으면) 두 겹
          GX = stackHex(f.ref);
          addRing(x, y, z, 0.6, 3.4, 0.5, GX);
          if (f.c >= 2) addRing(x, y + 0.5, z, 0.3, 4.6, 0.7, GX);
          burst(x, y + 0.8, z, 8, 2, 4, 0.7, 0.12, GX, -1);
          break;
        case FX.FIRE:
          muzzleOf(run.player);
          addFlash(MZX, MZY, MZZ, 0.2, 0.55, 0.07, FLASH);
          burst(MZX, MZY, MZZ, 3, 3, 0, 0.15, 0.08, FLASH, 0);
          break;
        case FX.HIT:
          addFlash(x, y, z, 0.3, 0.9, 0.09, FLASH);
          burst(x, y, z, 6, 5, 1, 0.3, 0.1, FLASH, 9);
          break;
        case FX.CRIT:
          addFlash(x, y, z, 0.5, 1.6, 0.12, WHITE);
          if (fN > 0 && fX[fN - 1] === x && fZ[fN - 1] === z) fCross[fN - 1] = 1;   // 치명타 십자 빛줄기
          addRing(x, y - 0.2, z, 0.2, 1.6, 0.22, ORANGE);
          burst(x, y, z, 12, 7, 2, 0.4, 0.14, ORANGE, 9);
          break;
        case FX.EXPLODE:
          addFlash(x, y, z, f.a * 0.2, f.a * 0.8, 0.22, f.b > 0.5 ? RED : FLASH);
          addBlast(x, z, f.a * 1.2, f.b > 0.5 ? RED : FLASH);
          addRing(x, y - 0.5, z, f.a * 0.3, f.a, 0.32, f.b > 0.5 ? RED : CYAN);
          burst(x, y, z, 14, f.a * 2.2, 2, 0.55, 0.18, f.b > 0.5 ? ORANGE : CYAN, 7);
          break;
        case FX.ENEMY_DIE:
          addFlash(x, y + 0.6, z, 0.3, (f.a * 0.7 + 0.3) * 1.5, 0.2, WHITE);
          addRing(x, y, z, 0.3, 1.2 + f.a, 0.3, FLASH);
          burst(x, y + 0.6, z, 14, 5 + f.a, 3, 0.6, 0.16, 0xFFB347, 10);
          break;
        case FX.PLAYER_HURT:
          addRing(x, y, z, 0.4, 2.2, 0.25, RED);
          burst(x, y + 1, z, 8, 4, 1, 0.4, 0.12, RED, 6);
          break;
        case FX.ITEM_DROP:
          addFlash(x, y + 1, z, 0.3, 1.6, 0.3, RARITY_HEX[f.a > 5 ? 5 : (f.a < 0 ? 0 : f.a | 0)]);
          addRing(x, y, z, 0.5, 3.2, 0.5, RARITY_HEX[f.a > 5 ? 5 : (f.a < 0 ? 0 : f.a | 0)]);
          burst(x, y + 0.5, z, 14, 4, 6, 0.8, 0.14, RARITY_HEX[f.a > 5 ? 5 : (f.a < 0 ? 0 : f.a | 0)], 8);
          break;
        case FX.ITEM_PICKUP:
          addRing(x, y, z, 3, 0.3, 0.3, RARITY_HEX[f.a > 5 ? 5 : (f.a < 0 ? 0 : f.a | 0)]);
          burst(x, y + 0.8, z, 10, 2, 5, 0.7, 0.12, RARITY_HEX[f.a > 5 ? 5 : (f.a < 0 ? 0 : f.a | 0)], -2);
          break;
        case FX.FLUX:
          burst(x, y + 0.8, z, 3, 1.5, 3, 0.5, 0.1, FLASH, -1);
          break;
        case FX.LEVEL_UP:
          addRing(x, y, z, 0.5, 5, 0.6, FLASH);
          addRing(x, y + 1, z, 0.3, 3, 0.8, WHITE);
          burst(x, y + 0.3, z, 20, 2, 7, 1.0, 0.14, FLASH, -1);
          break;
        case FX.CHEST_OPEN:
          addFlash(x, y + 0.8, z, 0.4, 1.5, 0.2, FLASH);
          addRing(x, y, z, 0.5, 2.6, 0.4, FLASH);
          burst(x, y + 0.8, z, 16, 4, 5, 0.7, 0.14, ORANGE, 7);
          break;
        case FX.BEACON_ON:
          addRing(x, y, z, 1, 12, 0.8, GREEN);
          burst(x, y + 0.5, z, 20, 3, 8, 1.0, 0.16, GREEN, 0);
          break;
        case FX.BEACON_DONE:
          addRing(x, y, z, 2, 40, 1.0, GREEN);
          addRing(x, y, z, 1, 20, 0.7, WHITE);
          addFlash(x, y + 3, z, 1, 6, 0.5, GREEN);
          burst(x, y + 1, z, 30, 6, 8, 1.2, 0.18, GREEN, 3);
          break;
        case FX.BOSS_SPAWN:
          addRing(x, y, z, 2, 22, 0.8, RED);
          addRing(x, y, z, 1, 10, 0.5, ORANGE);
          addFlash(x, y + 2, z, 1, 7, 0.4, RED);
          burst(x, y + 1, z, 24, 8, 6, 0.9, 0.2, RED, 4);
          break;
        case FX.DASH:
          addRing(x, y, z, 0.5, 2.6, 0.25, CYAN);
          burst(x, y + 0.8, z, 6, 3, 0, 0.3, 0.1, CYAN, 0);
          break;
        case FX.WICK:
          // 불사 심지: 주황 충격 고리가 반경까지 퍼지고 불꽃이 솟는다
          addFlash(x, y + 1, z, 0.4, 3, 0.35, WHITE);
          addRing(x, y + 0.1, z, 1, f.a, 0.45, ORANGE);
          addRing(x, y + 0.1, z, 0.5, f.a * 0.6, 0.35, AMBER);
          burst(x, y + 0.8, z, 18, 6, 5, 0.8, 0.16, ORANGE, 6);
          break;
        case FX.GLIDE:
          // 날개를 펴는 순간: 하늘색 고리와 양옆으로 퍼지는 알갱이
          addRing(x, y + 0.5, z, 0.5, 3.2, 0.35, CYAN);
          burst(x, y + 1, z, 10, 4, 1, 0.5, 0.1, CYAN, 0);
          break;
        case FX.AIR_JUMP:
          // 공중 점프: 발밑에 인양사 색 고리 하나와 아래로 흩어지는 알갱이 6개. 노을의 두 번째 공중 점프(삼단 점프, f.a 1)는 고리를 두 겹으로 그린다
          addRing(x, y, z, 0.3, 1.8, 0.28, CHAR_HEX[run.charId]);
          if (f.a > 0) addRing(x, y - 0.05, z, 0.6, 2.8, 0.36, CHAR_HEX[run.charId]);
          burst(x, y, z, 6, 3, -3, 0.35, 0.1, CHAR_HEX[run.charId], 4);
          break;
        case FX.DIVE:
          if (f.a < 0.5) {
            // 출발: 발밑에서 솟는 호박색 고리와 먼지
            addRing(x, y, z, 0.4, 2.2, 0.25, AMBER);
            burst(x, y + 0.6, z, 8, 3, 5, 0.4, 0.12, AMBER, 2);
          } else {
            // 착지: 충격파 두 겹. f.b는 반경(m), f.c는 낙차(m)로 높을수록 크다.
            addFlash(x, y + 0.6, z, f.b * 0.1, f.b * 0.45, 0.2, AMBER);
            addRing(x, y, z, f.b * 0.2, f.b, 0.35, AMBER);
            addRing(x, y, z, f.b * 0.1, f.b * 0.6, 0.28, WHITE);
            burst(x, y + 0.4, z, 12 + (f.c > 14 ? 8 : 0), f.b * 1.6, 3, 0.55, 0.17, AMBER, 8);
          }
          break;
        case FX.SHATTER:
          addFlash(x, y + 1, z, 0.5, 2, 0.18, CYAN);
          addRing(x, y, z, 1, 7, 0.35, CYAN);
          burst(x, y + 0.5, z, 10, 6, 3, 0.5, 0.14, CYAN, 8);
          break;
        case FX.ORBITAL:
          addFlash(x, y + 1, z, 1, 5, 0.3, FLASH);
          addRing(x, y, z, 2, 9, 0.45, FLASH);
          burst(x, y + 0.5, z, 16, 8, 4, 0.6, 0.18, ORANGE, 8);
          break;
        case FX.ENEMY_SHOT:
          addFlash(x, y, z, 0.15, 0.5, 0.1, RED);
          burst(x, y, z, 3, 2, 0, 0.2, 0.09, RED, 0);
          break;
        case FX.SPAWN:
          addRing(x, y, z, 1.8, 0.3, 0.45, PURPLE);
          burst(x, y + 0.2, z, 8, 1.5, 4, 0.6, 0.12, PURPLE, -1);
          break;
        case FX.LAND:
          // a가 0이면 부양구 착지, 아니면 낙하 높이(m). 14 m 이상 낙하는 먼지가 더 크다.
          addRing(x, y + 0.1, z, 0.6, f.a > 0 ? 4.5 : 3, 0.4, WHITE);
          burst(x, y + 0.2, z, f.a > 0 ? 14 : 8, f.a > 0 ? 5 : 3, 2, 0.6, 0.16, WHITE, 8);
          break;
        case FX.PAD_LAUNCH:
          addRing(x, y + 0.1, z, 1, 4, 0.35, CYAN);
          burst(x, y + 0.3, z, 10, 3, 6, 0.6, 0.14, CYAN, 4);
          break;
        case FX.HEAL:
          addRing(x, y, z, 0.4, 1.8, 0.4, GREEN);
          burst(x, y + 0.3, z, 8, 1.2, 4, 0.8, 0.12, GREEN, -1);
          break;
        default:
          break;
      }
    }
  }
  // @endhot

  function attach(newScene) {
    if (parentScene) parentScene.remove(root);
    parentScene = newScene;
    newScene.add(root);
  }

  function disposeMesh(m) {
    root.remove(m);
    if (m.dispose) m.dispose();
  }

  function dispose() {
    if (parentScene) parentScene.remove(root);
    parentScene = null;
    const all = [mEnemyShot, mPlayerShot, mStrike, mZoneDisc, mZoneBar, mPillar, mGem, mCube, mDropRing, mChest, mBand,
      mBeacon, mBeaconRing, mShock, mFlash, mPool, mPart, mAim, lines];
    for (let i = 0; i < all.length; i++) disposeMesh(all[i]);
    if (res) {
      const g = ['sphere', 'box', 'caseGeo', 'ring', 'beaconRing', 'disc', 'pillar', 'gem', 'aim', 'quad', 'pool', 'glowTex'];
      for (let i = 0; i < g.length; i++) res[g[i]].dispose();
      const m = ['solid', 'glow', 'ground', 'beaconGround', 'beam', 'shell', 'spark', 'poolMat'];
      for (let i = 0; i < m.length; i++) res[m[i]].dispose();
      res = null;
    }
  }

  // 시험 페이지용 현황. 다른 모듈은 쓰지 않는다.
  function stats() {
    return {
      particles: pN, rings: rN, flashes: fN, beams: bN, pools: poolN,
      enemyShots: mEnemyShot.count, playerShots: mPlayerShot.count, strikes: mStrike.count,
      zoneDiscs: mZoneDisc.count, pillars: mPillar.count, chests: mChest.count, aim: mAim.count,
    };
  }

  return { sync, consumeFx, attach, dispose, stats };
}
