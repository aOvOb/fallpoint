// 부품 표 시험: 겹침(같은 평면 면 금지), 충돌 반경, 밑동 깊이, 삼각형 예산, 문 통로, 탑 덧씌움 배치. 설계 STAGE_THEME_DESIGN 3.3, 4.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STAGES } from '../src/data.js';
import { buildStageLayout, heightAt } from '../src/terrain.js';
import {
  PARTS, DOORS, OVERLAYS, KIND_INFO, partsFor, partPoints, triangleCount, coplanarFaces,
  OVERLAY_TOP_TOL, STRUCT_SINK, NEAR_LOW, NEAR_HIGH, HIGH_SCALE, DOOR_CLEAR, DOOR_PILLAR, DOOR_DEPTH, TRI_STRUCT, TRI_PROP, overlayPlan,
} from '../src/theme_parts.js';

const PALETTE_KEYS = ['a', 'b', 'accent', 'glow'];
const EPS = 1e-6;

// 높이 y에서 허용하는 가로 반경(충돌 반경의 배수): 3 m 아래 1배, 5.5 m 위 1.6배, 그 사이는 이어 붙인다
function allowed(radius, y) {
  const t = Math.min(1, Math.max(0, (y - NEAR_LOW) / (NEAR_HIGH - NEAR_LOW)));
  return radius * (1 + (HIGH_SCALE - 1) * t);
}

const defsOf = (s) => [
  ...s.structures.map((d) => ({ ...d, structure: true })),
  ...s.props.map((d) => ({ ...d, structure: false })),
];

test('정의의 모든 종류가 부품 표에 있고 색 열쇠가 팔레트 안에 있다', () => {
  for (const s of STAGES) {
    assert.deepEqual(Object.keys(s.look.palette).sort(), [...PALETTE_KEYS, ...(s.look.palette.field === undefined ? [] : ['field'])].sort(), s.id);
    for (const d of defsOf(s)) {
      const parts = partsFor(d.kind, d.radius, d.height);
      assert.ok(parts !== null && parts.length > 0, `${s.id} ${d.kind} 부품 표 없음`);
      for (const p of parts) assert.ok(PALETTE_KEYS.includes(p.color), `${d.kind} 색 ${p.color}`);
    }
  }
});

test('구조물과 소품의 구분: 구조물은 반경 2.5 m 이상이고 시야를 막는다, 소품은 충돌이 없거나 반경 1.5 m 이하', () => {
  for (const s of STAGES) {
    for (const d of s.structures) {
      assert.ok(d.radius >= 2.5 && d.blocksSight === true, `${s.id} ${d.kind}`);
    }
    for (const d of s.props) assert.ok(!d.blocksSight || d.radius <= 1.5, `${s.id} ${d.kind}`);
  }
});

test('한 조립품의 부품끼리 같은 평면 면이 없다(회전 없는 상자, 0.05 m 이상 파고들거나 떨어진다)', () => {
  let boxes = 0;
  const check = (name, parts) => {
    for (const p of parts) if (p.shape === 'box') boxes++;
    assert.deepEqual(coplanarFaces(parts), [], name);
  };
  for (const s of STAGES) for (const d of defsOf(s)) check(`${s.id} ${d.kind}`, partsFor(d.kind, d.radius, d.height));
  for (const span of [5.45, 5.7]) for (const k of Object.keys(DOORS)) check(`문 ${k} ${span}`, DOORS[k](span));
  for (const k of Object.keys(OVERLAYS)) check(`덧씌움 ${k}`, OVERLAYS[k]());
  assert.ok(boxes > 10);
});

test('부품 표 전체가 정의된 종류만 갖는다(쓰지 않는 종류가 표에 남지 않는다)', () => {
  const used = new Set();
  for (const s of STAGES) for (const d of defsOf(s)) used.add(d.kind);
  for (const k of Object.keys(PARTS)) assert.ok(used.has(k), `표의 ${k}를 쓰는 스테이지가 없다`);
  for (const k of Object.keys(KIND_INFO)) assert.ok(PARTS[k] !== undefined, `KIND_INFO의 ${k}가 표에 없다`);
  const lookKinds = new Set();
  for (const s of STAGES) {
    if (s.look.door) lookKinds.add(s.look.door);
    if (s.look.overlay.rim) lookKinds.add(s.look.overlay.rim);
    if (s.look.overlay.antenna) lookKinds.add(s.look.overlay.antenna);
  }
  for (const k of lookKinds) assert.ok(DOORS[k] !== undefined || OVERLAYS[k] !== undefined, `${k} 표 없음`);
});

test('조립품과 충돌 원: 3 m 아래 부품은 반경 안, 5.5 m 위는 반경 x 1.6 안(충돌 없는 소품은 clear 기준)', () => {
  for (const s of STAGES) {
    for (const d of defsOf(s)) {
      const foot = d.blocksSight ? d.radius : (d.clear === undefined ? d.radius : d.clear);
      const parts = partsFor(d.kind, d.radius, d.height);
      for (let i = 0; i < parts.length; i++) {
        for (const [x, y, z] of partPoints(parts[i])) {
          const lim = allowed(foot, y);
          assert.ok(Math.hypot(x, z) <= lim + EPS, `${s.id} ${d.kind} 부품 ${i}(${parts[i].shape}) 높이 ${y.toFixed(2)}에서 반경 ${Math.hypot(x, z).toFixed(2)} > ${lim.toFixed(2)}`);
        }
      }
    }
  }
});

test('조립품과 지면: 밑동 부품이 지면 아래 1.0 m까지 내려간다(지면에 눕는 종류는 제외)', () => {
  for (const s of STAGES) {
    for (const d of defsOf(s)) {
      if (KIND_INFO[d.kind]?.flat) continue;
      let low = Infinity;
      for (const p of partsFor(d.kind, d.radius, d.height)) for (const q of partPoints(p)) low = Math.min(low, q[1]);
      assert.ok(low <= -STRUCT_SINK + EPS, `${s.id} ${d.kind} 가장 낮은 점 ${low.toFixed(2)}`);
    }
  }
});

test('삼각형 예산: 구조물 한 종류 300, 소품 한 종류 60, 구조물 40개, 소품 120개 이하', () => {
  for (const s of STAGES) {
    let structs = 0;
    let props = 0;
    for (const d of defsOf(s)) {
      const tri = triangleCount(partsFor(d.kind, d.radius, d.height));
      if (d.structure) { assert.ok(tri <= TRI_STRUCT, `${s.id} ${d.kind} ${tri}`); structs += d.count; }
      else { assert.ok(tri <= TRI_PROP, `${s.id} ${d.kind} ${tri}`); props += d.count; }
    }
    assert.ok(structs <= 40, `${s.id} 구조물 ${structs}`);
    assert.ok(props <= 120, `${s.id} 소품 ${props}`);
    assert.ok(s.structures.length <= 4 && s.props.length <= 4, `${s.id} 종류 수`);
    const collide = [...s.structures, ...s.props].filter((d) => d.blocksSight).reduce((n, d) => n + d.count, 0);
    assert.ok(collide + 4 + 3 <= 80, `${s.id} 충돌체 ${collide}`);
  }
});

test('문: 기둥 발자국 안, 가운데 통로 위는 밑면 5.5 m 이상, 밑동은 지면 아래 1.0 m', () => {
  for (const span of [5.45, 5.7]) {
    for (const k of Object.keys(DOORS)) {
      const parts = DOORS[k](span);
      let low = Infinity;
      for (const p of parts) {
        for (const [x, y, z] of partPoints(p)) {
          assert.ok(Math.abs(z) <= DOOR_DEPTH + EPS, `${k} 깊이 ${z.toFixed(2)}`);
          assert.ok(Math.abs(x) <= span + DOOR_DEPTH + EPS, `${k} 폭 ${x.toFixed(2)}`);
          low = Math.min(low, y);
          // 통로 안쪽(기둥 충돌 원 안쪽 가장자리 안)에 닿는 점은 밑면이 5.5 m 이상이어야 한다
          if (Math.abs(x) < span - DOOR_PILLAR - EPS) assert.ok(y >= DOOR_CLEAR - EPS, `${k} 통로 위 부품 ${p.shape}이 높이 ${y.toFixed(2)}까지 내려온다(x ${x.toFixed(2)})`);
        }
      }
      assert.ok(low <= -STRUCT_SINK + EPS, `${k} 가장 낮은 점 ${low.toFixed(2)}`);
    }
  }
});

test('탑 덧씌움: 윗면 가장자리 1.5 m 안쪽 띠에만, 전망대 표지와 착지점과 나선 입구를 비운다', () => {
  let items = 0;
  for (let i = 0; i < STAGES.length; i++) {
    const s = STAGES[i];
    for (const v of [0, 1, 5]) {
      for (let a = 0; a < 4; a++) {
        const L = buildStageLayout(s, v, a);
        const plan = overlayPlan(L, s.look.overlay, s.seed);
        for (const it of plan) {
          items++;
          assert.ok(OVERLAYS[it.kind] !== undefined, it.kind);
          const t = L.towers.find((q) => Math.hypot(q.x - it.x, q.z - it.z) < q.r + 0.01);
          assert.ok(t !== undefined, `${s.id} v${v} a${a} ${it.kind}가 탑 윗면 밖`);
          assert.ok(Math.abs(heightAt(L, it.x, it.z) - t.top) <= OVERLAY_TOP_TOL, `${s.id} 윗면 높이가 아님`);
          assert.ok(Math.hypot(it.x - t.x, it.z - t.z) >= 3.6 - 1e-6, `${s.id} 전망대 표지 둘레`);
          for (const p of L.pads) assert.ok(Math.hypot(it.x - p.lx, it.z - p.lz) >= 3.5 - 1e-6, `${s.id} 착지점 둘레`);
          // 가장자리에서 안쪽 띠: 원 탑은 반경 r - 1.5, 정사각 탑은 반 변 sq - 1.5(또는 모서리 안테나)
          const d = Math.hypot(it.x - t.x, it.z - t.z);
          if (t.sq === undefined) assert.ok(Math.abs(d - (t.r - 1.5)) < 0.01, `${s.id} 띠 밖 ${d.toFixed(2)}`);
          else assert.ok(d <= t.r - 1.0, `${s.id} 정사각 탑 가장자리 안쪽`);
        }
      }
    }
  }
  assert.ok(items > 20, `덧씌움 ${items}개`);
});
