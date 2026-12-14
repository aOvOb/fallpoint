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
});

// 걸음과 나부낌 계수(문서 1.3)
export const GAIT = deepFreeze({
  haram: { legSwing: 0.95, armSwing: 0.7, bounce: 0.06, sway: 0.10, windRun: 1 },
});
