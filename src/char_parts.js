// 인양사 모델 부품 표와 자세 표. 순수 데이터 모듈이다(THREE를 쓰지 않는다). 설계 CHARACTER_DESIGN 1.2, 1.3, 5.3.
// 좌표는 모델 단위다. 앞이 -z, 뒤가 +z, 위가 +y. 묶음 전체에 scale을 곱한다.
// 도형: box(가로 x 세로 x 깊이), ico, oct, dodeca(세 방향 반지름), cone, cyl(반지름, 높이. 세 번째 값이 있으면 깊이 방향 반지름). 회전은 라디안이다.
// 회전 부호는 three.js 기준이다. 몸통과 머리는 x가 음수일 때 앞으로 숙이고, 팔과 다리는 x가 양수일 때 앞으로 든다
// (문서 1.3의 팔다리 x 부호를 뒤집어 옮겼다. 문서는 "음수가 앞"으로 통일해 적었다).
// 모듈 로드 때 한 번 깊은 동결한다.

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

// 마디 순서. 자세 표와 상태 배열이 이 순서를 쓴다.
export const JOINT_ORDER = deepFreeze(['torso', 'head', 'armL', 'armR', 'legL', 'legR']);
export const POSE_STATES = deepFreeze(['stand', 'run', 'aim', 'jump', 'fall', 'land', 'dash', 'glide', 'dive', 'dead', 'castA', 'castB', 'castC']);

const BONE = '#F2F4F7', GRAPHITE = '#29364D', ORANGE = '#FFB347', DEEP_ORANGE = '#E08A2E', SCARF = '#1F8FA0', SCARF_TIP = '#7DF9FF', NAVY = '#1B2538', VISOR = '#7DF9FF', FLAME = '#FFE66D', GUN = '#9AA3AE';

// ---- 노을 ----
const INK = '#1E2233', INK2 = '#2B3350', STEEL = '#8E96AA', BONE2 = '#E9E4DA', MAG = '#E0409E', MAG_GLOW = '#FF6AD5', PLUM = '#5A1F4A', BLADE = '#DDE6F0', SPINE = '#3A4152';

// 칼. 원점이 손이다. 날은 손에서 뒤 아래(+z, 아래로 22도)로 뻗는다. L 날 길이, W 날 너비.
const BLADE_TILT = 0.38;
function blade(L, W) {
  const dy = -Math.sin(BLADE_TILT), dz = Math.cos(BLADE_TILT);   // 날 방향
  const wy = Math.cos(BLADE_TILT), wz = Math.sin(BLADE_TILT);    // 날 너비 방향
  const at = (t, u) => [0, dy * t + wy * u, dz * t + wz * u];    // 날 방향 t, 너비 방향 u
  const r = [BLADE_TILT, 0, 0];
  const mid = 0.10 + L / 2;
  return [
    { s: 'box', p: at(mid, 0), d: [0.04, W, L], r, c: BLADE },
    { s: 'box', p: at(mid, W / 2 - 0.01), d: [0.07, 0.06, L * 0.9], r, c: SPINE },
    { s: 'box', p: at(mid, -W / 2 + 0.012), d: [0.05, 0.035, L], r, c: MAG_GLOW, glow: true },
    { s: 'box', p: at(0.10 + L, 0), d: [0.04, W * 0.72, W * 0.72], r: [BLADE_TILT + Math.PI / 4, 0, 0], c: BLADE },
    { s: 'box', p: at(-0.05, 0), d: [0.06, 0.06, 0.34], r, c: INK },
    { s: 'box', p: at(0.12, 0), d: [0.15, 0.13, 0.035], r, c: MAG },
    { s: 'ico', p: at(-0.25, 0), d: [0.045, 0.045, 0.045], c: BONE2 },
  ];
}

// ---- 가람 ----
const G_IRON = '#5E6B4F', G_DARK = '#2E3A3A', G_AMBER = '#FFB02E', G_BARREL = '#8C949C', G_BARREL_DARK = '#4A5258', G_STRAP = '#3A3226', G_CLOTH = '#7A6A4F';

// ---- 여울 ----
const Y_STRAW = '#C9A27A', Y_STRAW_D = '#8F7352', Y_PLUM = '#3B2A4A', Y_VIOLET = '#A98BFF', Y_STEEL = '#8C949C', Y_WOOD = '#5A4636';

export const CHAR_PARTS = deepFreeze({
  haram: {
    scale: 1.21,
    // 마디 이름 -> [부모(null이면 묶음), 회전 중심 x, y, z]
    joints: {
      torso: [null, 0, 0.80, 0], head: ['torso', 0, 1.46, 0],
      armL: ['torso', -0.40, 1.30, 0], armR: ['torso', 0.40, 1.30, 0],
      legL: [null, -0.15, 0.72, 0], legR: [null, 0.15, 0.72, 0],
    },
    // j 마디, s 도형, p 위치(모델 좌표), d 치수, r 회전, c 색, glow 발광
    parts: [
      { j: 'torso', s: 'box', p: [0, 0.80, 0], d: [0.36, 0.16, 0.26], c: GRAPHITE },
      { j: 'torso', s: 'ico', p: [0, 0.96, 0], d: [0.30, 0.26, 0.24], c: GRAPHITE },
      { j: 'torso', s: 'ico', p: [0, 1.22, -0.04], d: [0.46, 0.26, 0.30], c: BONE },
      { j: 'torso', s: 'box', p: [0, 1.20, -0.27], d: [0.30, 0.07, 0.04], c: ORANGE },
      { j: 'torso', s: 'box', p: [0, 1.20, 0.24], d: [0.40, 0.34, 0.10], r: [0.10, 0, 0], c: ORANGE },
      { j: 'torso', s: 'box', p: [-0.47, 1.36, 0], d: [0.30, 0.12, 0.34], r: [0, 0, 0.35], c: BONE },
      { j: 'torso', s: 'box', p: [-0.52, 1.31, 0], d: [0.26, 0.04, 0.36], r: [0, 0, 0.35], c: ORANGE },
      { j: 'torso', s: 'ico', p: [0.43, 1.30, 0], d: [0.16, 0.14, 0.18], c: BONE },
      { j: 'torso', s: 'cyl', p: [0, 1.44, 0], d: [0.19, 0.12], c: SCARF },
      { j: 'torso', s: 'cyl', p: [-0.24, 1.16, 0.36], d: [0.10, 0.50], r: [0.25, 0, 0.35], c: GRAPHITE },
      { j: 'torso', s: 'cyl', p: [0.24, 1.16, 0.36], d: [0.10, 0.50], r: [0.25, 0, -0.35], c: GRAPHITE },
      { j: 'head', s: 'ico', p: [0, 1.66, 0], d: [0.25, 0.27, 0.27], c: BONE },
      { j: 'head', s: 'box', p: [0, 1.56, -0.14], d: [0.30, 0.12, 0.16], c: GRAPHITE },
      { j: 'head', s: 'box', p: [0, 1.86, 0.10], d: [0.05, 0.20, 0.36], r: [-0.5, 0, 0], c: ORANGE },
      { j: 'head', s: 'cyl', p: [0.20, 1.92, 0.10], d: [0.015, 0.34], r: [0, 0, -0.15], c: GRAPHITE },
      { j: 'head', s: 'box', p: [-0.09, 1.67, -0.255], d: [0.20, 0.06, 0.03], r: [0, 0, -0.22], c: VISOR, glow: true },
      { j: 'head', s: 'box', p: [0.09, 1.67, -0.255], d: [0.20, 0.06, 0.03], r: [0, 0, 0.22], c: VISOR, glow: true },
      // 팔: 아래팔은 앞으로 굽힌 모양으로 구워 둔다(팔꿈치 마디는 없다)
      { j: 'armL', s: 'box', p: [-0.40, 1.13, 0], d: [0.13, 0.32, 0.15], c: GRAPHITE },
      { j: 'armL', s: 'box', p: [-0.40, 0.88, -0.10], d: [0.15, 0.30, 0.17], r: [0.9, 0, 0], c: BONE },
      { j: 'armL', s: 'box', p: [-0.40, 0.80, -0.30], d: [0.12, 0.10, 0.12], c: GRAPHITE },
      { j: 'armR', s: 'box', p: [0.40, 1.13, 0], d: [0.13, 0.32, 0.15], c: GRAPHITE },
      { j: 'armR', s: 'box', p: [0.40, 0.88, -0.10], d: [0.15, 0.30, 0.17], r: [0.9, 0, 0], c: BONE },
      { j: 'armR', s: 'box', p: [0.40, 0.80, -0.30], d: [0.12, 0.10, 0.12], c: GRAPHITE },
      // 다리
      { j: 'legL', s: 'box', p: [-0.15, 0.54, 0], d: [0.17, 0.34, 0.19], c: GRAPHITE },
      { j: 'legL', s: 'ico', p: [-0.15, 0.36, -0.08], d: [0.09, 0.09, 0.09], c: ORANGE },
      { j: 'legL', s: 'box', p: [-0.15, 0.20, 0], d: [0.22, 0.30, 0.25], c: BONE },
      { j: 'legL', s: 'box', p: [-0.15, 0.04, -0.07], d: [0.24, 0.09, 0.38], c: GRAPHITE },
      { j: 'legR', s: 'box', p: [0.15, 0.54, 0], d: [0.17, 0.34, 0.19], c: GRAPHITE },
      { j: 'legR', s: 'ico', p: [0.15, 0.36, -0.08], d: [0.09, 0.09, 0.09], c: ORANGE },
      { j: 'legR', s: 'box', p: [0.15, 0.20, 0], d: [0.22, 0.30, 0.25], c: BONE },
      { j: 'legR', s: 'box', p: [0.15, 0.04, -0.07], d: [0.24, 0.09, 0.38], c: GRAPHITE },
    ],
    // 덧붙임(움직이는 작은 조각, 한 InstancedMesh에 모은다). j 붙는 마디, p 위치, d 치수, r 쉬는 회전, c 색,
    // anim: fin(추진기 깃, 벌어짐이 z 회전에 더해진다. side가 부호), flame(불꽃, 세로 배율)
    extras: [
      { j: 'torso', s: 'cone', p: [-0.36, 1.34, 0.40], d: [0.11, 0.34, 0.025], r: [0, 0, 0.35], c: BONE, anim: 'fin', side: 1 },
      { j: 'torso', s: 'cone', p: [0.36, 1.34, 0.40], d: [0.11, 0.34, 0.025], r: [0, 0, -0.35], c: BONE, anim: 'fin', side: -1 },
      { j: 'torso', s: 'cone', p: [-0.155, 0.90, 0.30], d: [0.12, 0.5], r: [Math.PI, 0, 0], c: FLAME, anim: 'flame' },
      { j: 'torso', s: 'cone', p: [0.155, 0.90, 0.30], d: [0.12, 0.5], r: [Math.PI, 0, 0], c: FLAME, anim: 'flame' },
    ],
    // 나부낌 조각 사슬. j 붙는 마디, at 시작점, segs 마디별 [폭, 두께, 길이], rest 쉬는 들림 각(0이면 아래로 늘어짐),
    // stiff 마디별 굳기, c 색, side 좌우 흔들림 부호
    flex: [
      { j: 'torso', at: [-0.07, 1.42, 0.17], segs: [[0.07, 0.03, 0.26], [0.07, 0.03, 0.24], [0.06, 0.03, 0.20]], rest: 0.45, stiff: [14, 9, 6], c: SCARF, cs: [SCARF, SCARF, SCARF_TIP] },
      { j: 'torso', at: [0.07, 1.42, 0.17], segs: [[0.07, 0.03, 0.22], [0.07, 0.03, 0.20], [0.06, 0.03, 0.16]], rest: 0.6, stiff: [12, 8, 5], c: SCARF, cs: [SCARF, SCARF, SCARF_TIP] },
      { j: 'torso', at: [-0.13, 0.84, 0.17], segs: [[0.20, 0.03, 0.42]], rest: 0.25, stiff: [10], c: DEEP_ORANGE },
      { j: 'torso', at: [0.13, 0.84, 0.17], segs: [[0.20, 0.03, 0.42]], rest: 0.25, stiff: [10], c: DEEP_ORANGE },
    ],
    // 무기는 오른팔 마디의 손 앞에 붙는다. [마디, x, y, z, 붙임 x 회전]. 팔이 올라간 만큼 되돌려 총이 앞을 본다.
    weaponAt: ['armR', 0.40, 0.80, -0.36, 0],   // 붙임 회전은 매 프레임 팔 회전의 반대로 계산해 총을 수평으로 둔다
    weapons: {
      rifle: [
        { s: 'box', p: [0, -0.01, 0.12], d: [0.09, 0.17, 0.17], c: NAVY },
        { s: 'box', p: [0, 0, -0.10], d: [0.11, 0.13, 0.30], c: GRAPHITE },
        { s: 'box', p: [0, 0.01, -0.34], d: [0.05, 0.05, 0.22], c: NAVY },
        { s: 'box', p: [0, 0.10, -0.08], d: [0.05, 0.05, 0.18], c: ORANGE },
      ],
      shotgun: [
        { s: 'box', p: [0.05, 0.02, -0.17], d: [0.08, 0.08, 0.34], c: NAVY },
        { s: 'box', p: [-0.05, 0.02, -0.17], d: [0.08, 0.08, 0.34], c: NAVY },
        { s: 'box', p: [0, -0.06, 0.10], d: [0.16, 0.16, 0.20], c: GRAPHITE },
        { s: 'box', p: [0, 0.07, -0.08], d: [0.14, 0.03, 0.16], c: ORANGE },
      ],
      rail: [
        { s: 'box', p: [0, 0, -0.22], d: [0.10, 0.10, 0.66], c: GRAPHITE },
        { s: 'box', p: [0, 0.09, -0.26], d: [0.04, 0.05, 0.52], c: VISOR, glow: true },
        { s: 'box', p: [0, -0.05, 0.14], d: [0.11, 0.18, 0.20], c: NAVY },
        { s: 'box', p: [0, 0, -0.58], d: [0.20, 0.04, 0.08], c: ORANGE },
      ],
    },
  },

  noeul: {
    scale: 1.25,
    joints: {
      torso: [null, 0, 0.88, 0], head: ['torso', 0, 1.50, 0],
      armL: ['torso', -0.27, 1.34, 0], armR: ['torso', 0.27, 1.34, 0],
      legL: [null, -0.13, 0.80, 0], legR: [null, 0.13, 0.80, 0],
    },
    parts: [
      // 몸통: 가는 허리 위에 넓은 가슴(역삼각), 허리띠, 엇갈린 끈
      { j: 'torso', s: 'box', p: [0, 0.86, 0], d: [0.27, 0.12, 0.20], c: INK },
      { j: 'torso', s: 'box', p: [0, 0.95, 0], d: [0.24, 0.26, 0.18], c: INK },
      { j: 'torso', s: 'box', p: [0, 0.99, 0], d: [0.29, 0.07, 0.22], c: MAG },
      { j: 'torso', s: 'box', p: [0, 1.22, 0], d: [0.40, 0.24, 0.22], c: INK2 },
      { j: 'torso', s: 'box', p: [0, 1.24, -0.12], d: [0.36, 0.04, 0.03], c: MAG_GLOW, glow: true },
      { j: 'torso', s: 'box', p: [-0.06, 1.18, -0.118], d: [0.045, 0.34, 0.02], r: [0, 0, 0.62], c: BONE2 },
      { j: 'torso', s: 'box', p: [0.06, 1.18, -0.118], d: [0.045, 0.34, 0.02], r: [0, 0, -0.62], c: BONE2 },
      // 등: 빛나는 마름모와 등뼈 줄
      { j: 'torso', s: 'oct', p: [0, 1.22, 0.125], d: [0.09, 0.13, 0.03], c: MAG_GLOW, glow: true },
      { j: 'torso', s: 'box', p: [0, 1.04, 0.115], d: [0.04, 0.22, 0.03], c: STEEL },
      // 한쪽만 큰 어깨 갑옷(오른쪽)과 왼쪽의 작은 어깨 덩이
      { j: 'torso', s: 'box', p: [0.46, 1.41, 0], d: [0.22, 0.07, 0.26], r: [0, 0, -0.42], c: BONE2 },
      { j: 'torso', s: 'box', p: [0.45, 1.34, 0], d: [0.20, 0.05, 0.28], r: [0, 0, -0.42], c: MAG },
      { j: 'torso', s: 'box', p: [0.43, 1.29, 0], d: [0.16, 0.05, 0.22], r: [0, 0, -0.42], c: INK },
      { j: 'torso', s: 'ico', p: [-0.31, 1.38, 0], d: [0.10, 0.09, 0.11], c: STEEL },
      // 목깃(머플러가 감긴 자리)
      { j: 'torso', s: 'cyl', p: [0, 1.45, 0], d: [0.15, 0.09], c: MAG },
      // 머리: 팔면체, 비스듬한 눈 줄 한 쌍, 묶은 머리
      { j: 'head', s: 'oct', p: [0, 1.64, 0], d: [0.20, 0.25, 0.22], c: BONE2 },
      { j: 'head', s: 'box', p: [-0.079, 1.68, -0.151], d: [0.14, 0.045, 0.02], r: [0, 0.83, 0], c: MAG_GLOW, glow: true },
      { j: 'head', s: 'box', p: [0.079, 1.68, -0.151], d: [0.14, 0.045, 0.02], r: [0, -0.83, 0], c: MAG_GLOW, glow: true },
      { j: 'head', s: 'ico', p: [0, 1.71, 0.06], d: [0.225, 0.19, 0.22], c: PLUM },
      { j: 'head', s: 'cone', p: [0, 1.76, 0.28], d: [0.08, 0.46], r: [1.9, 0, 0], c: PLUM },
      { j: 'head', s: 'box', p: [0.0, 1.80, 0.16], d: [0.07, 0.07, 0.07], r: [0.5, 0.6, 0], c: MAG },
      // 왼팔: 위팔, 굽힌 아래팔, 팔꿈치 판, 손
      { j: 'armL', s: 'box', p: [-0.27, 1.165, 0], d: [0.105, 0.35, 0.12], c: INK },
      { j: 'armL', s: 'box', p: [-0.27, 1.00, -0.02], d: [0.125, 0.085, 0.145], c: BONE2 },
      { j: 'armL', s: 'box', p: [-0.27, 0.87, -0.11], d: [0.12, 0.33, 0.14], r: [0.9, 0, 0], c: INK },
      { j: 'armL', s: 'box', p: [-0.27, 0.78, -0.30], d: [0.10, 0.10, 0.10], c: INK2 },
      // 오른팔(칼을 쥠)
      { j: 'armR', s: 'box', p: [0.27, 1.165, 0], d: [0.105, 0.35, 0.12], c: INK },
      { j: 'armR', s: 'box', p: [0.27, 1.00, -0.02], d: [0.125, 0.085, 0.145], c: BONE2 },
      { j: 'armR', s: 'box', p: [0.27, 0.87, -0.11], d: [0.12, 0.33, 0.14], r: [0.9, 0, 0], c: INK },
      { j: 'armR', s: 'box', p: [0.27, 0.78, -0.30], d: [0.10, 0.10, 0.10], c: INK2 },
      // 다리: 굵은 허벅지, 뼈색 무릎, 가는 종아리, 장화
      { j: 'legL', s: 'box', p: [-0.13, 0.61, 0], d: [0.14, 0.38, 0.15], c: INK },
      { j: 'legL', s: 'ico', p: [-0.13, 0.43, -0.07], d: [0.075, 0.075, 0.075], c: BONE2 },
      { j: 'legL', s: 'box', p: [-0.13, 0.25, 0], d: [0.115, 0.34, 0.13], c: INK2 },
      { j: 'legL', s: 'box', p: [-0.13, 0.13, 0], d: [0.15, 0.035, 0.17], c: MAG },
      { j: 'legL', s: 'box', p: [-0.13, 0.04, -0.06], d: [0.16, 0.08, 0.30], c: INK },
      { j: 'legR', s: 'box', p: [0.13, 0.61, 0], d: [0.14, 0.38, 0.15], c: INK },
      { j: 'legR', s: 'ico', p: [0.13, 0.43, -0.07], d: [0.075, 0.075, 0.075], c: BONE2 },
      { j: 'legR', s: 'box', p: [0.13, 0.25, 0], d: [0.115, 0.34, 0.13], c: INK2 },
      { j: 'legR', s: 'box', p: [0.13, 0.13, 0], d: [0.15, 0.035, 0.17], c: MAG },
      { j: 'legR', s: 'box', p: [0.13, 0.04, -0.06], d: [0.16, 0.08, 0.30], c: INK },
    ],
    extras: [],
    flex: [
      // 긴 머플러: 왼쪽 목에서 뒤로 길게 4마디, 안쪽에 짧은 한 갈래 더(칼과 엇갈려 뒤에서 X자로 보인다)
      { j: 'torso', at: [-0.08, 1.46, 0.13], segs: [[0.15, 0.03, 0.40], [0.14, 0.03, 0.38], [0.11, 0.03, 0.36], [0.08, 0.03, 0.34]], rest: 0.5, stiff: [14, 10, 7, 5], fan: -0.5, c: MAG, cs: ['#A82A78', '#C8368F', MAG, MAG_GLOW] },
      { j: 'torso', at: [0.02, 1.44, 0.15], segs: [[0.11, 0.03, 0.32], [0.09, 0.03, 0.30], [0.07, 0.03, 0.26]], rest: 0.7, stiff: [12, 8, 6], fan: -0.15, c: MAG, cs: ['#A82A78', MAG, MAG_GLOW] },
      // 허리 천
      { j: 'torso', at: [-0.14, 0.86, 0.12], segs: [[0.22, 0.03, 0.50]], rest: 0.25, stiff: [9], c: PLUM },
      { j: 'torso', at: [0.13, 0.86, 0.12], segs: [[0.16, 0.03, 0.36]], rest: 0.3, stiff: [11], c: PLUM },
    ],
    // 칼은 팔과 함께 돈다(총과 달리 수평으로 되돌리지 않는다)
    weaponAt: ['armR', 0.27, 0.78, -0.30, 0],
    weaponFollow: true,
    weaponYaw: 0.35,   // 칼끝이 몸 바깥(오른쪽)으로 벌어진다. 뒤에서 보면 머플러와 X자가 된다
    weapons: {
      rifle: blade(1.2, 0.20),
      shotgun: blade(1.5, 0.32),
      rail: blade(1.9, 0.12),
    },
  },

  // 가람: 넓고 낮은 포수. 어깨에 인양포를 메고(무기 틀마다 포신이 바뀐다) 등에 가로 탄통을 진다.
  garam: {
    scale: 1.15,
    joints: {
      torso: [null, 0, 0.82, 0], head: ['torso', 0, 1.40, 0],
      armL: ['torso', -0.52, 1.28, 0], armR: ['torso', 0.52, 1.28, 0],
      legL: [null, -0.22, 0.70, 0], legR: [null, 0.22, 0.70, 0],
    },
    parts: [
      // 몸통: 넓은 통, 배 판, 허리띠와 호박 걸쇠
      { j: 'torso', s: 'box', p: [0, 1.05, 0], d: [0.62, 0.50, 0.40], c: G_IRON },
      { j: 'torso', s: 'box', p: [0, 0.98, -0.21], d: [0.44, 0.30, 0.05], c: G_DARK },
      { j: 'torso', s: 'box', p: [0, 0.79, 0], d: [0.60, 0.10, 0.44], c: G_DARK },
      { j: 'torso', s: 'box', p: [0, 0.79, -0.23], d: [0.14, 0.08, 0.03], c: G_AMBER, glow: true },
      { j: 'torso', s: 'box', p: [-0.16, 1.18, -0.205], d: [0.05, 0.40, 0.02], r: [0, 0, 0.5], c: G_STRAP },
      { j: 'torso', s: 'box', p: [0.16, 1.18, -0.205], d: [0.05, 0.40, 0.02], r: [0, 0, -0.5], c: G_STRAP },
      // 양 어깨 덩이와 호박 줄
      { j: 'torso', s: 'box', p: [-0.52, 1.36, 0], d: [0.36, 0.26, 0.44], c: G_IRON },
      { j: 'torso', s: 'box', p: [0.52, 1.36, 0], d: [0.36, 0.26, 0.44], c: G_IRON },
      { j: 'torso', s: 'box', p: [-0.52, 1.50, 0], d: [0.30, 0.04, 0.46], c: G_AMBER },
      { j: 'torso', s: 'box', p: [0.52, 1.50, 0], d: [0.30, 0.04, 0.46], c: G_AMBER },
      // 어깨 포 받침(포는 무기 틀 지오메트리로 붙는다)
      { j: 'torso', s: 'box', p: [0.46, 1.55, 0.02], d: [0.26, 0.10, 0.34], c: G_DARK },
      // 등 탄통: 가로로 누운 통, 양 끝 호박 테, 받침 틀
      { j: 'torso', s: 'box', p: [0, 1.12, 0.26], d: [0.46, 0.40, 0.10], c: G_DARK },
      { j: 'torso', s: 'cyl', p: [0, 1.14, 0.38], d: [0.24, 0.46], r: [0, 0, Math.PI / 2], c: G_DARK },
      { j: 'torso', s: 'cyl', p: [-0.23, 1.14, 0.38], d: [0.26, 0.05], r: [0, 0, Math.PI / 2], c: G_AMBER, glow: true },
      { j: 'torso', s: 'cyl', p: [0.23, 1.14, 0.38], d: [0.26, 0.05], r: [0, 0, Math.PI / 2], c: G_AMBER, glow: true },
      // 머리: 어깨 사이에 묻힌 투구, 챙, 외눈 창
      { j: 'head', s: 'box', p: [0, 1.44, -0.04], d: [0.26, 0.20, 0.26], c: G_DARK },
      { j: 'head', s: 'box', p: [0, 1.56, -0.04], d: [0.32, 0.05, 0.32], c: G_IRON },
      { j: 'head', s: 'box', p: [0, 1.45, -0.18], d: [0.12, 0.08, 0.03], c: G_AMBER, glow: true },
      { j: 'head', s: 'cyl', p: [-0.15, 1.64, 0.06], d: [0.012, 0.30], r: [0, 0, 0.12], c: G_BARREL },
      // 팔: 굵은 위팔, 굽힌 아래팔(장갑), 손
      { j: 'armL', s: 'box', p: [-0.52, 1.07, 0], d: [0.20, 0.30, 0.22], c: G_IRON },
      { j: 'armL', s: 'box', p: [-0.52, 0.86, -0.10], d: [0.22, 0.26, 0.24], r: [0.9, 0, 0], c: G_DARK },
      { j: 'armL', s: 'box', p: [-0.52, 0.79, -0.28], d: [0.17, 0.13, 0.17], c: G_STRAP },
      { j: 'armR', s: 'box', p: [0.52, 1.07, 0], d: [0.20, 0.30, 0.22], c: G_IRON },
      { j: 'armR', s: 'box', p: [0.52, 0.86, -0.10], d: [0.22, 0.26, 0.24], r: [0.9, 0, 0], c: G_DARK },
      { j: 'armR', s: 'box', p: [0.52, 0.79, -0.28], d: [0.17, 0.13, 0.17], c: G_STRAP },
      // 다리: 굵은 허벅지, 호박 무릎받이, 정강이, 큰 장화
      { j: 'legL', s: 'box', p: [-0.22, 0.54, 0], d: [0.25, 0.30, 0.27], c: G_IRON },
      { j: 'legL', s: 'ico', p: [-0.22, 0.38, -0.12], d: [0.10, 0.10, 0.10], c: G_AMBER },
      { j: 'legL', s: 'box', p: [-0.22, 0.20, 0], d: [0.30, 0.26, 0.30], c: G_DARK },
      { j: 'legL', s: 'box', p: [-0.22, 0.05, -0.07], d: [0.32, 0.12, 0.46], c: G_STRAP },
      { j: 'legR', s: 'box', p: [0.22, 0.54, 0], d: [0.25, 0.30, 0.27], c: G_IRON },
      { j: 'legR', s: 'ico', p: [0.22, 0.38, -0.12], d: [0.10, 0.10, 0.10], c: G_AMBER },
      { j: 'legR', s: 'box', p: [0.22, 0.20, 0], d: [0.30, 0.26, 0.30], c: G_DARK },
      { j: 'legR', s: 'box', p: [0.22, 0.05, -0.07], d: [0.32, 0.12, 0.46], c: G_STRAP },
    ],
    extras: [],
    flex: [
      // 허리 덮개 3장(짧고 뻣뻣함)
      { j: 'torso', at: [-0.24, 0.80, 0.25], segs: [[0.20, 0.04, 0.28]], rest: 0.15, stiff: [18], c: G_CLOTH },
      { j: 'torso', at: [0, 0.80, 0.26], segs: [[0.20, 0.04, 0.30]], rest: 0.15, stiff: [18], c: G_CLOTH },
      { j: 'torso', at: [0.24, 0.80, 0.25], segs: [[0.20, 0.04, 0.28]], rest: 0.15, stiff: [18], c: G_CLOTH },
      // 탄통 끈: 등에서 뒤로 날리는 호박 띠 두 마디
      { j: 'torso', at: [0.16, 1.40, 0.44], segs: [[0.10, 0.03, 0.34], [0.08, 0.03, 0.28]], rest: 0.7, stiff: [9, 6], fan: 0.15, c: G_AMBER, cs: [G_AMBER, '#FFD98A'] },
    ],
    // 어깨 포가 무기다. 몸통에 붙고 몸과 함께 돈다. 원점은 포미(뒤쪽 상자) 중심이다.
    weaponAt: ['torso', 0.46, 1.66, 0.02, 0],
    weaponFollow: true,
    weaponKick: 0.12,   // 쏠 때 포신이 이만큼 뒤로 밀렸다 돌아온다
    weapons: {
      // 연발포: 긴 포신 하나, 포구 테
      rifle: [
        { s: 'box', p: [0, 0, 0], d: [0.26, 0.24, 0.36], c: G_BARREL_DARK },
        { s: 'cyl', p: [0, 0, -0.66], d: [0.11, 1.10], r: [Math.PI / 2, 0, 0], c: G_BARREL },
        { s: 'cyl', p: [0, 0, -1.18], d: [0.15, 0.08], r: [Math.PI / 2, 0, 0], c: G_AMBER },
        { s: 'box', p: [0, 0.15, -0.30], d: [0.06, 0.06, 0.30], c: G_AMBER },
      ],
      // 부채포: 짧고 굵은 포신 3개 묶음
      shotgun: [
        { s: 'box', p: [0, 0, 0], d: [0.34, 0.26, 0.36], c: G_BARREL_DARK },
        { s: 'cyl', p: [-0.10, 0, -0.40], d: [0.08, 0.60], r: [Math.PI / 2, 0, 0], c: G_BARREL },
        { s: 'cyl', p: [0.10, 0, -0.40], d: [0.08, 0.60], r: [Math.PI / 2, 0, 0], c: G_BARREL },
        { s: 'cyl', p: [0, 0.14, -0.40], d: [0.08, 0.60], r: [Math.PI / 2, 0, 0], c: G_BARREL },
        { s: 'cyl', p: [0, 0.05, -0.72], d: [0.20, 0.06], r: [Math.PI / 2, 0, 0], c: G_AMBER },
      ],
      // 관통포: 가늘고 긴 포신, 호박 줄
      rail: [
        { s: 'box', p: [0, 0, 0], d: [0.20, 0.22, 0.40], c: G_BARREL_DARK },
        { s: 'cyl', p: [0, 0, -0.96], d: [0.07, 1.60], r: [Math.PI / 2, 0, 0], c: G_BARREL },
        { s: 'box', p: [0, 0.09, -0.80], d: [0.04, 0.03, 1.20], c: G_AMBER },
        { s: 'cyl', p: [0, 0, -1.78], d: [0.12, 0.06], r: [Math.PI / 2, 0, 0], c: G_AMBER },
      ],
    },
  },
  // 여울: 넓은 삿갓과 종 모양 도롱이의 덫놓이. 허리에 덫 세 개, 등에 화살통, 석궁을 든다.
  yeoul: {
    scale: 1.20,
    joints: {
      torso: [null, 0, 0.88, 0], head: ['torso', 0, 1.52, 0],
      armL: ['torso', -0.28, 1.32, 0], armR: ['torso', 0.28, 1.32, 0],
      legL: [null, -0.13, 0.78, 0], legR: [null, 0.13, 0.78, 0],
    },
    parts: [
      // 몸통: 자두색 저고리, 허리띠, 목도리 깃, 어깨 짚 덮개, 가슴 끈
      { j: 'torso', s: 'box', p: [0, 1.10, 0], d: [0.34, 0.46, 0.22], c: Y_PLUM },
      { j: 'torso', s: 'box', p: [0, 0.89, 0], d: [0.37, 0.08, 0.25], c: Y_WOOD },
      { j: 'torso', s: 'box', p: [0, 0.89, -0.13], d: [0.08, 0.06, 0.02], c: Y_VIOLET, glow: true },
      { j: 'torso', s: 'cyl', p: [0, 1.40, 0], d: [0.20, 0.14], c: Y_STRAW },
      { j: 'torso', s: 'box', p: [-0.22, 1.37, 0], d: [0.30, 0.08, 0.28], r: [0, 0, 0.25], c: Y_STRAW_D },
      { j: 'torso', s: 'box', p: [0.22, 1.37, 0], d: [0.30, 0.08, 0.28], r: [0, 0, -0.25], c: Y_STRAW_D },
      { j: 'torso', s: 'box', p: [0.02, 1.12, -0.115], d: [0.05, 0.52, 0.02], r: [0, 0, 0.6], c: Y_STRAW },
      // 허리 왼쪽의 덫 세 개(납작한 쇠 원판)
      { j: 'torso', s: 'cyl', p: [-0.24, 0.78, 0.03], d: [0.09, 0.04], r: [0, 0, Math.PI / 2], c: Y_STEEL },
      { j: 'torso', s: 'cyl', p: [-0.24, 0.87, 0.03], d: [0.09, 0.04], r: [0, 0, Math.PI / 2], c: Y_VIOLET, glow: true },
      { j: 'torso', s: 'cyl', p: [-0.24, 0.96, 0.03], d: [0.09, 0.04], r: [0, 0, Math.PI / 2], c: Y_STEEL },
      // 등 화살통과 살촉
      { j: 'torso', s: 'box', p: [0.10, 1.20, 0.17], d: [0.10, 0.50, 0.10], r: [0.3, 0, 0.2], c: Y_WOOD },
      { j: 'torso', s: 'box', p: [0.16, 1.49, 0.23], d: [0.05, 0.10, 0.05], r: [0.3, 0, 0.2], c: Y_VIOLET, glow: true },
      // 머리: 넓은 삿갓(발광 테두리), 자두색 얼굴, 보라 눈 점
      { j: 'head', s: 'cone', p: [0, 1.82, 0], d: [0.52, 0.22], c: Y_STRAW },
      { j: 'head', s: 'cyl', p: [0, 1.72, 0], d: [0.54, 0.03], c: Y_VIOLET, glow: true },
      { j: 'head', s: 'ico', p: [0, 1.60, 0], d: [0.17, 0.18, 0.18], c: Y_PLUM },
      { j: 'head', s: 'box', p: [-0.07, 1.61, -0.16], d: [0.05, 0.04, 0.03], c: Y_VIOLET, glow: true },
      { j: 'head', s: 'box', p: [0.07, 1.61, -0.16], d: [0.05, 0.04, 0.03], c: Y_VIOLET, glow: true },
      // 팔: 위팔, 굽힌 아래팔, 손
      { j: 'armL', s: 'box', p: [-0.28, 1.15, 0], d: [0.11, 0.30, 0.13], c: Y_PLUM },
      { j: 'armL', s: 'box', p: [-0.28, 0.91, -0.10], d: [0.13, 0.26, 0.15], r: [0.9, 0, 0], c: Y_STRAW_D },
      { j: 'armL', s: 'box', p: [-0.28, 0.83, -0.28], d: [0.10, 0.09, 0.10], c: Y_WOOD },
      { j: 'armR', s: 'box', p: [0.28, 1.15, 0], d: [0.11, 0.30, 0.13], c: Y_PLUM },
      { j: 'armR', s: 'box', p: [0.28, 0.91, -0.10], d: [0.13, 0.26, 0.15], r: [0.9, 0, 0], c: Y_STRAW_D },
      { j: 'armR', s: 'box', p: [0.28, 0.83, -0.28], d: [0.10, 0.09, 0.10], c: Y_WOOD },
      // 다리: 허벅지, 보라 무릎, 정강이, 짚 장화
      { j: 'legL', s: 'box', p: [-0.13, 0.57, 0], d: [0.15, 0.34, 0.17], c: Y_PLUM },
      { j: 'legL', s: 'ico', p: [-0.13, 0.40, -0.09], d: [0.07, 0.07, 0.07], c: Y_VIOLET },
      { j: 'legL', s: 'box', p: [-0.13, 0.24, 0], d: [0.17, 0.28, 0.19], c: Y_PLUM },
      { j: 'legL', s: 'box', p: [-0.13, 0.06, -0.05], d: [0.20, 0.12, 0.30], c: Y_STRAW_D },
      { j: 'legR', s: 'box', p: [0.13, 0.57, 0], d: [0.15, 0.34, 0.17], c: Y_PLUM },
      { j: 'legR', s: 'ico', p: [0.13, 0.40, -0.09], d: [0.07, 0.07, 0.07], c: Y_VIOLET },
      { j: 'legR', s: 'box', p: [0.13, 0.24, 0], d: [0.17, 0.28, 0.19], c: Y_PLUM },
      { j: 'legR', s: 'box', p: [0.13, 0.06, -0.05], d: [0.20, 0.12, 0.30], c: Y_STRAW_D },
    ],
    extras: [],
    flex: [
      // 도롱이 4장: 어깨 뒤에서 무릎까지 늘어져 종 모양으로 벌어진다. 끝 마디는 자두색.
      { j: 'torso', at: [-0.20, 1.36, 0.13], segs: [[0.22, 0.03, 0.64], [0.20, 0.03, 0.12]], rest: 0.12, stiff: [8, 6], fan: -0.45, c: Y_STRAW_D, cs: [Y_STRAW_D, Y_PLUM] },
      { j: 'torso', at: [-0.07, 1.36, 0.15], segs: [[0.22, 0.03, 0.68], [0.20, 0.03, 0.12]], rest: 0.14, stiff: [8, 6], fan: -0.15, c: Y_STRAW_D, cs: [Y_STRAW_D, Y_PLUM] },
      { j: 'torso', at: [0.07, 1.36, 0.15], segs: [[0.22, 0.03, 0.68], [0.20, 0.03, 0.12]], rest: 0.14, stiff: [8, 6], fan: 0.15, c: Y_STRAW_D, cs: [Y_STRAW_D, Y_PLUM] },
      { j: 'torso', at: [0.20, 1.36, 0.13], segs: [[0.22, 0.03, 0.64], [0.20, 0.03, 0.12]], rest: 0.12, stiff: [8, 6], fan: 0.45, c: Y_STRAW_D, cs: [Y_STRAW_D, Y_PLUM] },
    ],
    // 석궁은 오른손에 들고 수평을 지킨다. 원점이 손이다.
    weaponAt: ['armR', 0.28, 0.83, -0.30, 0],
    weapons: {
      rifle: [
        { s: 'box', p: [0, 0, -0.30], d: [0.07, 0.08, 0.70], c: Y_WOOD },
        { s: 'box', p: [0, 0.02, -0.58], d: [0.74, 0.04, 0.06], c: Y_STEEL },
        { s: 'box', p: [0, 0.06, -0.35], d: [0.03, 0.03, 0.50], c: Y_VIOLET },
      ],
      shotgun: [
        { s: 'box', p: [0, 0, -0.28], d: [0.08, 0.09, 0.62], c: Y_WOOD },
        { s: 'box', p: [0, 0.02, -0.50], d: [0.80, 0.04, 0.06], c: Y_STEEL },
        { s: 'box', p: [0, 0.05, -0.62], d: [0.60, 0.04, 0.06], c: Y_STEEL },
        { s: 'box', p: [0, 0.09, -0.30], d: [0.05, 0.03, 0.46], c: Y_VIOLET },
      ],
      rail: [
        { s: 'box', p: [0, 0, -0.50], d: [0.08, 0.09, 1.10], c: Y_WOOD },
        { s: 'box', p: [0, 0.02, -0.80], d: [0.70, 0.05, 0.07], c: Y_STEEL },
        { s: 'box', p: [0, 0.07, -0.60], d: [0.05, 0.05, 0.90], c: Y_VIOLET },
      ],
    },
  },

});

// 자세 표. 상태마다 마디별 회전 [x, y, z]와 fin(추진기 깃 벌어짐), flame(불꽃 세로 배율).
// 달리기의 다리 흔들기, 팔 흔들기, 몸 튀기는 char_view가 걸음 주기로 더한다. 스킬 자세(castA, B, C)는 팔과 몸통만 덮는다.
export const POSES = deepFreeze({
  haram: {
    stand: { torso: [0, 0, 0], head: [0, 0, 0], armL: [0.15, 0, 0.12], armR: [0.70, 0, 0], legL: [0, 0, 0], legR: [0, 0, 0], fin: 0, flame: 0.45 },
    run:   { torso: [-0.22, 0, 0], head: [0.13, 0, 0], armL: [0.2, 0, 0.12], armR: [0.80, 0, 0], legL: [0, 0, 0], legR: [0, 0, 0], fin: 0.1, flame: 0.7 },
    aim:   { torso: [0, 0.18, 0], head: [0, 0, 0], armL: [0.95, 0, 0.45], armR: [1.0, 0, 0], legL: [0, 0, 0], legR: [0, 0, 0], fin: 0, flame: 0.45 },
    jump:  { torso: [-0.10, 0, 0], head: [-0.10, 0, 0], armL: [0.6, 0, 0.3], armR: [0.8, 0, 0], legL: [0.9, 0, 0], legR: [-0.3, 0, 0], fin: 0.5, flame: 1.2 },
    fall:  { torso: [0.08, 0, 0], head: [0.15, 0, 0], armL: [2.4, 0, 0.2], armR: [0.8, 0, 0], legL: [0.3, 0, 0], legR: [0.5, 0, 0], fin: 0.5, flame: 1.2 },
    land:  { torso: [-0.35, 0, 0], head: [0.2, 0, 0], armL: [0.5, 0, 0.3], armR: [0.7, 0, 0], legL: [0.6, 0, 0], legR: [0.6, 0, 0], fin: 0.2, flame: 0.45 },
    dash:  { torso: [-0.75, 0, 0], head: [0.4, 0, 0], armL: [-0.5, 0, 0.3], armR: [0.6, 0, 0], legL: [-0.6, 0, 0], legR: [-0.8, 0, 0], fin: 0.2, flame: 2.2 },
    glide: { torso: [-1.0, 0, 0], head: [0.7, 0, 0], armL: [0.2, 0, -1.2], armR: [0.4, 0, 0.9], legL: [-0.35, 0, 0], legR: [-0.35, 0, 0], fin: 1.1, flame: 1.2 },
    dive:  { torso: [-0.9, 0, 0], head: [0.5, 0, 0], armL: [0.3, 0, 0.3], armR: [2.2, 0, 0], legL: [1.2, 0, 0], legR: [1.0, 0, 0], fin: 0.3, flame: 1.6 },
    dead:  { torso: [0, 0, 0], head: [0, 0, 0], armL: [0, 0, 0.1], armR: [0, 0, -0.1], legL: [0, 0, 0], legR: [0, 0, 0], fin: 0, flame: 0 },
    // 스킬 자세: 왼손을 내뻗음(A), 왼손으로 하늘을 가리킴(B), 총을 치켜듦(C)
    castA: { torso: [0.10, -0.35, 0], head: [0, 0, 0], armL: [1.6, 0, 0], armR: [0.8, 0, 0] },
    castB: { torso: [0.12, 0, 0], head: [0.3, 0, 0], armL: [3.0, 0, 0.1], armR: [0.8, 0, 0] },
    castC: { torso: [-0.9, 0, 0], head: [0.5, 0, 0], armL: [0.3, 0, 0.3], armR: [2.2, 0, 0] },
  },
  noeul: {
    // 팔과 다리의 x는 양수가 앞이다. 칼은 뒤 아래로 끌린다.
    stand: { torso: [0, 0, 0], head: [0, 0, 0], armL: [0.30, 0, 0.12], armR: [-0.30, 0, -0.10], legL: [0, 0, 0], legR: [0, 0, 0], fin: 0, flame: 0 },
    run:   { torso: [-0.45, 0, 0], head: [0.30, 0, 0], armL: [1.20, 0, 0.14], armR: [-0.95, 0, -0.10], legL: [0, 0, 0], legR: [0, 0, 0], fin: 0, flame: 0 },
    aim:   { torso: [-0.12, 0.40, 0], head: [0.1, -0.2, 0], armL: [1.0, 0, 0.45], armR: [-0.55, 0, -0.12], legL: [0, 0, 0], legR: [0, 0, 0], fin: 0, flame: 0 },
    jump:  { torso: [-0.15, 0, 0], head: [0.1, 0, 0], armL: [0.9, 0, 0.5], armR: [-1.1, 0, -0.3], legL: [0.9, 0, 0], legR: [-0.3, 0, 0], fin: 0, flame: 0 },
    fall:  { torso: [0.05, 0, 0], head: [0.1, 0, 0], armL: [2.5, 0, 0.3], armR: [-0.6, 0, -0.4], legL: [0.3, 0, 0], legR: [0.5, 0, 0], fin: 0, flame: 0 },
    land:  { torso: [-0.45, 0, 0], head: [0.3, 0, 0], armL: [0.7, 0, 0.5], armR: [-0.5, 0, -0.4], legL: [0.8, 0, 0], legR: [0.8, 0, 0], fin: 0, flame: 0 },
    dash:  { torso: [-1.0, 0, 0], head: [0.7, 0, 0], armL: [0.4, 0, 0.1], armR: [-1.5, 0, 0], legL: [-0.6, 0, 0], legR: [-0.9, 0, 0], fin: 0, flame: 0 },
    glide: { torso: [-0.9, 0, 0], head: [0.6, 0, 0], armL: [0.2, 0, -1.2], armR: [-0.4, 0, 1.0], legL: [-0.3, 0, 0], legR: [-0.3, 0, 0], fin: 0, flame: 0 },
    dive:  { torso: [-0.8, 0, 0], head: [0.5, 0, 0], armL: [0.3, 0, 0.3], armR: [2.6, 0, 0], legL: [1.2, 0, 0], legR: [1.0, 0, 0], fin: 0, flame: 0 },
    dead:  { torso: [0, 0, 0], head: [0, 0, 0], armL: [0, 0, 0.1], armR: [-0.2, 0, -0.1], legL: [0, 0, 0], legR: [0, 0, 0], fin: 0, flame: 0 },
    // 스킬 자세: 가르기(큰 베기를 휘두름), 표식 터뜨리기(칼을 하늘로 치켜듦), 칼춤(칼을 옆으로 뻗고 돈다)
    castA: { torso: [-0.35, 0.65, 0], head: [0.2, -0.3, 0], armL: [-0.6, 0, 0.4], armR: [2.0, 0, 0] },
    castB: { torso: [0.12, 0, 0], head: [-0.2, 0, 0], armL: [0.5, 0, 0.6], armR: [3.1, 0, 0] },
    castC: { torso: [-0.2, 0, 0], head: [0.1, 0, 0], armL: [1.4, 0, -0.8], armR: [1.5, 0, 1.3] },
  },
  garam: {
    // 무겁게 서서 두 손으로 포를 받친다. 말뚝 박기(castB)는 다리를 벌리고 몸을 젖힌다.
    stand: { torso: [0, 0, 0], head: [0, 0, 0], armL: [0.45, 0, 0.12], armR: [0.55, 0, -0.10], legL: [0, 0, 0], legR: [0, 0, 0], fin: 0, flame: 0 },
    run:   { torso: [-0.14, 0, 0], head: [0.10, 0, 0], armL: [0.7, 0, 0.14], armR: [0.7, 0, -0.12], legL: [0, 0, 0], legR: [0, 0, 0], fin: 0, flame: 0 },
    aim:   { torso: [0.0, 0.10, 0], head: [0, -0.1, 0], armL: [1.2, 0, 0.30], armR: [1.15, 0, -0.18], legL: [0, 0, -0.08], legR: [0, 0, 0.08], fin: 0, flame: 0 },
    jump:  { torso: [-0.10, 0, 0], head: [-0.05, 0, 0], armL: [0.8, 0, 0.3], armR: [0.9, 0, -0.2], legL: [0.7, 0, 0], legR: [-0.2, 0, 0], fin: 0, flame: 0 },
    fall:  { torso: [0.06, 0, 0], head: [0.12, 0, 0], armL: [1.6, 0, 0.4], armR: [1.4, 0, -0.3], legL: [0.3, 0, 0], legR: [0.4, 0, 0], fin: 0, flame: 0 },
    land:  { torso: [-0.30, 0, 0], head: [0.15, 0, 0], armL: [0.7, 0, 0.4], armR: [0.7, 0, -0.3], legL: [0.7, 0, -0.2], legR: [0.7, 0, 0.2], fin: 0, flame: 0 },
    dash:  { torso: [0.35, 0, 0], head: [-0.2, 0, 0], armL: [1.0, 0, 0.5], armR: [1.2, 0, -0.5], legL: [0.8, 0, 0], legR: [0.3, 0, 0], fin: 0, flame: 0 },
    glide: { torso: [-0.8, 0, 0], head: [0.5, 0, 0], armL: [0.3, 0, -1.1], armR: [0.4, 0, 1.0], legL: [-0.3, 0, 0], legR: [-0.3, 0, 0], fin: 0, flame: 0 },
    dive:  { torso: [-0.7, 0, 0], head: [0.4, 0, 0], armL: [0.6, 0, 0.3], armR: [2.2, 0, 0], legL: [1.1, 0, 0], legR: [0.9, 0, 0], fin: 0, flame: 0 },
    dead:  { torso: [0, 0, 0], head: [0, 0, 0], armL: [0, 0, 0.1], armR: [0, 0, -0.1], legL: [0, 0, 0], legR: [0, 0, 0], fin: 0, flame: 0 },
    // 스킬 자세: 포대 세우기(몸을 숙여 두 손으로 바닥에 놓음), 말뚝 박기(다리를 벌리고 젖힘), 줄포격(두 팔을 하늘로, 몸을 젖힘)
    castA: { torso: [-0.35, 0, 0], head: [0.2, 0, 0], armL: [1.3, 0, 0.2], armR: [1.3, 0, -0.2] },
    castB: { torso: [0.10, 0, 0], head: [0, 0, 0], armL: [0.9, 0, 0.5], armR: [0.9, 0, -0.5], legL: [0.1, 0, -0.30], legR: [0.1, 0, 0.30] },
    castC: { torso: [0.22, 0, 0], head: [-0.2, 0, 0], armL: [2.7, 0, 0.2], armR: [2.7, 0, -0.2] },
  },
  yeoul: {
    // 몸을 낮추고 걷는다. 구르기(dash)는 몸을 말아 앞으로 한 바퀴 돈다(char_view의 rollSpin).
    stand: { torso: [-0.10, 0, 0], head: [0.06, 0, 0], armL: [0.30, 0, 0.12], armR: [0.95, 0, -0.06], legL: [0, 0, 0], legR: [0, 0, 0], fin: 0, flame: 0 },
    run:   { torso: [-0.28, 0, 0], head: [0.20, 0, 0], armL: [0.9, 0, 0.12], armR: [1.0, 0, -0.06], legL: [0, 0, 0], legR: [0, 0, 0], fin: 0, flame: 0 },
    aim:   { torso: [-0.10, 0.22, 0], head: [0, -0.2, 0], armL: [1.25, 0, 0.30], armR: [1.45, 0, -0.04], legL: [0, 0, 0], legR: [0, 0, 0], fin: 0, flame: 0 },
    jump:  { torso: [-0.15, 0, 0], head: [0.05, 0, 0], armL: [0.7, 0, 0.3], armR: [1.0, 0, -0.1], legL: [0.8, 0, 0], legR: [-0.3, 0, 0], fin: 0, flame: 0 },
    fall:  { torso: [0.04, 0, 0], head: [0.12, 0, 0], armL: [2.2, 0, 0.3], armR: [1.1, 0, -0.1], legL: [0.3, 0, 0], legR: [0.5, 0, 0], fin: 0, flame: 0 },
    land:  { torso: [-0.5, 0, 0], head: [0.25, 0, 0], armL: [0.6, 0, 0.4], armR: [0.9, 0, -0.2], legL: [0.9, 0, 0], legR: [0.9, 0, 0], fin: 0, flame: 0 },
    dash:  { torso: [-1.1, 0, 0], head: [0.8, 0, 0], armL: [1.6, 0, 0.2], armR: [1.6, 0, -0.2], legL: [1.5, 0, 0], legR: [1.5, 0, 0], fin: 0, flame: 0 },
    glide: { torso: [-0.8, 0, 0], head: [0.5, 0, 0], armL: [0.3, 0, -1.2], armR: [0.5, 0, 1.0], legL: [-0.3, 0, 0], legR: [-0.3, 0, 0], fin: 0, flame: 0 },
    dive:  { torso: [-0.8, 0, 0], head: [0.5, 0, 0], armL: [0.4, 0, 0.3], armR: [2.3, 0, 0], legL: [1.2, 0, 0], legR: [1.0, 0, 0], fin: 0, flame: 0 },
    dead:  { torso: [0, 0, 0], head: [0, 0, 0], armL: [0, 0, 0.1], armR: [0, 0, -0.1], legL: [0, 0, 0], legR: [0, 0, 0], fin: 0, flame: 0 },
    // 스킬 자세: 물림 덫(한쪽 무릎을 꿇고 손을 바닥에), 올무 줄(팔을 앞으로 던짐), 몰아 터뜨리기(두 팔을 위로)
    castA: { torso: [-0.60, 0, 0], head: [0.3, 0, 0], armL: [1.9, 0, 0.1], armR: [0.7, 0, -0.1], legL: [1.2, 0, 0], legR: [-0.4, 0, 0] },
    castB: { torso: [-0.2, 0.3, 0], head: [0, -0.2, 0], armL: [0.6, 0, 0.3], armR: [2.0, 0, -0.2] },
    castC: { torso: [0.15, 0, 0], head: [-0.2, 0, 0], armL: [2.8, 0, 0.3], armR: [2.8, 0, -0.3] },
  },
});

// 걸음과 나부낌 계수(문서 1.3)
export const GAIT = deepFreeze({
  haram: { legSwing: 0.95, armSwing: 0.7, bounce: 0.06, sway: 0.10, windRun: 1 },
  // swing: 기본 공격 알림마다 오른팔을 swingTo까지 휘두른다(몸통은 swingTwist만큼 튼다). castLen: 스킬 자세 길이(초), castSpin: 스킬 자세 동안 도는 바퀴 수. 세 번째 베기는 한 바퀴 돈다
  // 무거운 걸음(몸 튀기 크게, 흔들림 작게). 포가 쏠 때 포신이 밀린다(weaponKick).
  garam: { legSwing: 0.72, armSwing: 0.28, bounce: 0.09, sway: 0.05, windRun: 0.8, castLen: [0.35, 0.5, 0.5] },
  // rollSpin: 이동기(dashT가 0보다 큼) 동안 앞으로 구르는 몸 전체 회전(바퀴 수)
  yeoul: { legSwing: 0.85, armSwing: 0.25, bounce: 0.04, sway: 0.08, windRun: 0.9, castLen: [0.45, 0.35, 0.40], rollSpin: 1, rollTime: 0.25 },
  noeul: { legSwing: 1.0, armSwing: 0.3, bounce: 0.05, sway: 0.14, windRun: 1.2, swing: 1, swingTo: 1.9, swingTwist: 0.5, castLen: [0.28, 0.40, 1.6], castSpin: [0, 0, 3] },
});
