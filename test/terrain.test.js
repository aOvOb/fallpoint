import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildStageLayout, buildLayoutOnce, heightAt, resolveCollision, segmentBlocked, validateLayout, moveBody, steepAt, archBoxes } from '../src/terrain.js';
import { STAGES } from '../src/data.js';
import { PLAY_HALF } from '../src/constants.js';

const layouts = STAGES.map((s) => buildStageLayout(s));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test('같은 정의는 같은 결과', () => {
  for (let i = 0; i < STAGES.length; i++) {
    const again = buildStageLayout(STAGES[i]);
    assert.deepEqual(Array.from(again.heights), Array.from(layouts[i].heights));
    assert.deepEqual(again.spots, layouts[i].spots);
    assert.deepEqual(Array.from(again.navEdges), Array.from(layouts[i].navEdges));
    assert.deepEqual(again.props, layouts[i].props);
  }
});

test('배치 규격과 높이 범위', () => {
  for (let i = 0; i < STAGES.length; i++) {
    const L = layouts[i];
    assert.equal(L.res, 128);
    assert.equal(L.cell, 1.25);
    assert.equal(L.heights.length, 129 * 129);
    let max = 0;
    for (let iz = 0; iz <= 128; iz++) {
      for (let ix = 0; ix <= 128; ix++) {
        const h = L.heights[iz * 129 + ix];
        assert.ok(h >= -(STAGES[i].terrain.pits ? 3.6 : 0) && h <= Math.max(STAGES[i].maxHeight + 6, 12, L.wallHeight), `h=${h}`);
        if (Math.abs(-80 + ix * 1.25) <= PLAY_HALF && Math.abs(-80 + iz * 1.25) <= PLAY_HALF) {
          assert.ok(h <= STAGES[i].maxHeight + 1e-6);
          if (h > max) max = h;
        }
      }
    }
    assert.ok(max > STAGES[i].maxHeight * 0.5, `stage ${i} 높이 변화가 너무 작다`);
  }
});

test('가장자리 벽은 max(12, 경계 10 m 안 지면 최고점 + 6)', () => {
  for (let i = 0; i < STAGES.length; i++) {
    const L = layouts[i];
    const wall = L.wallHeight;
    assert.ok(wall >= 12);
    assert.ok(wall <= STAGES[i].maxHeight + 6);
    assert.equal(heightAt(L, 78, 0), wall);
    assert.equal(heightAt(L, 0, -80), wall);
    assert.equal(heightAt(L, -200, 200), wall);
  }
});

test('heightAt: 꼭짓점 값과 쌍선형 보간', () => {
  const L = layouts[0];
  const n = L.res;
  const c = L.cell;
  const i = 40 * (n + 1) + 60;
  assert.ok(Math.abs(heightAt(L, -80 + 60 * c, -80 + 40 * c) - L.heights[i]) < 1e-6);
  const mid = heightAt(L, -80 + 60.5 * c, -80 + 40 * c);
  assert.ok(Math.abs(mid - (L.heights[i] + L.heights[i + 1]) / 2) < 1e-6);
});

test('후보 개수, 상자 후보 간격 6 m, 원기둥과 겹치지 않음', () => {
  for (const L of layouts) {
    assert.equal(L.starts.length, 4);
    assert.equal(L.beacons.length, 6);
    assert.equal(L.spots.length, 40);
    for (let a = 0; a < L.spots.length; a++) {
      for (let b = a + 1; b < L.spots.length; b++) assert.ok(dist(L.spots[a], L.spots[b]) >= 6);
      for (const p of L.props) assert.ok(dist(L.spots[a], p) >= p.radius, 'spot이 소품과 겹침');
      assert.ok(Math.abs(L.spots[a].x) <= PLAY_HALF && Math.abs(L.spots[a].z) <= PLAY_HALF);
    }
  }
});

// 시작 화면의 탑(설계 BOSS_VIEW_DESIGN 문제 2): 변주 0 시작 지점에서 가장 크게 올려다보이는 탑의 올려본각
function towerElevations(L) {
  return L.starts.map((s) => {
    let best = 0;
    for (const t of L.towers || []) {
      const ground = heightAt(L, s.x, s.z);
      const ang = Math.atan2(t.top - ground - 2, Math.max(1, Math.hypot(t.x - s.x, t.z - s.z) - t.r)) * 180 / Math.PI;
      if (ang > best) best = ang;
    }
    return best;
  });
}

// 숲은 탑 42 m 시도가 적정 장비 완주율 95%로 기준(93% 이하)을 벗어나 되돌렸다. 설계의 3곳 25도는 미달이고 지금은 1곳만 지킨다(BALANCE.md 부록 G).
test('시작 화면의 탑: 변주 0 올려본각이 평원 4곳 25도, 정거장 4곳 23도, 숲 1곳 25도 이상', () => {
  const need = { plains: [25, 4], forest: [25, 1], station: [23, 4] };
  for (let i = 0; i < STAGES.length; i++) {
    if (need[STAGES[i].id] === undefined) continue; // 새 테마는 시작 화면 탑 기준이 없다
    const [deg, count] = need[STAGES[i].id];
    const ang = towerElevations(layouts[i]);
    assert.ok(ang.filter((a) => a >= deg).length >= count, `${STAGES[i].id} ${ang.map((a) => a.toFixed(1)).join(', ')}`);
  }
});

test('모든 시작 지점마다 60 m 이상 떨어진 비컨 후보가 있다', () => {
  for (const L of layouts) {
    for (const s of L.starts) assert.ok(L.beacons.some((b) => dist(s, b) >= 60));
  }
});

test('fixedBeacon이면 비컨은 중심, 소품 개수와 콜라이더', () => {
  for (let i = 0; i < STAGES.length; i++) {
    const L = layouts[i];
    if (STAGES[i].fixedBeacon) for (const b of L.beacons) assert.deepEqual({ x: b.x, z: b.z }, L.center);
    const defs = [...STAGES[i].structures, ...STAGES[i].props];
    const total = defs.reduce((n, p) => n + p.count, 0);
    assert.ok(L.props.length >= total * 0.9 && L.props.length <= total, `props ${L.props.length}/${total}`);
    const blocking = L.props.filter((p) => defs.find((d) => d.kind === p.kind).blocksSight).length;
    // 시야를 막는 소품에 아치 기둥(아치마다 2개)과 안쪽 첨탑이 더해진다
    const expected = blocking + L.arches.length * 2 + L.spires.filter((sp) => sp.inside).length;
    assert.equal(L.colliderCount, expected);
    assert.equal(L.colliders.length, expected * 3);
  }
});

test('구조물: 구조물끼리 6 m, 구조물과 소품 0.3 m 이상 떨어지고 구조물 자리는 평평하다(모든 테마, 변주 0, 1, 5, 배치 0~3)', () => {
  let structures = 0;
  for (let i = 0; i < STAGES.length; i++) {
    const defs = new Map([...STAGES[i].structures, ...STAGES[i].props].map((d) => [d.kind, d]));
    for (const v of [0, 1, 5]) {
      for (let a = 0; a < 4; a++) {
        const L = buildStageLayout(STAGES[i], v, a);
        const foot = (p) => (defs.get(p.kind).clear ?? defs.get(p.kind).radius) * p.scale;
        const isStruct = (p) => STAGES[i].structures.some((d) => d.kind === p.kind);
        for (let p = 0; p < L.props.length; p++) {
          if (!isStruct(L.props[p])) continue;
          structures++;
          for (let q = 0; q < L.props.length; q++) {
            if (q === p) continue;
            const gap = dist(L.props[p], L.props[q]) - foot(L.props[p]) - foot(L.props[q]);
            const need = isStruct(L.props[q]) ? 6 : 0.3;
            assert.ok(gap >= need - 1e-6, `${STAGES[i].id} v${v} a${a} ${L.props[p].kind}와 ${L.props[q].kind} 사이 ${gap.toFixed(2)} m`);
          }
          if (!L.props[p].cliff) {
            let lo = Infinity;
            let hi = -Infinity;
            const r = L.props[p].radius + 0.8;
            // 격자 정점의 높이(배치가 자리를 고를 때 보는 값)로 잰다
            for (let iz = 0; iz <= L.res; iz++) {
              for (let ix = 0; ix <= L.res; ix++) {
                const vx = -80 + ix * L.cell;
                const vz = -80 + iz * L.cell;
                if (Math.hypot(vx - L.props[p].x, vz - L.props[p].z) > r) continue;
                const h = L.heights[iz * (L.res + 1) + ix];
                lo = Math.min(lo, h); hi = Math.max(hi, h);
              }
            }
            assert.ok(hi - lo <= 0.6 + 1e-6, `${STAGES[i].id} v${v} a${a} ${L.props[p].kind} 자리 높이 차 ${(hi - lo).toFixed(2)} m`);
          }
        }
        assert.ok(L.colliderCount <= 80, `${STAGES[i].id} 충돌체 ${L.colliderCount}`);
      }
    }
  }
  assert.ok(structures > 100, `구조물 ${structures}개`);
});

test('정거장 중심이 우묵하다', () => {
  const L = layouts[2];
  assert.equal(L.craterRadius, 40);
  assert.equal(layouts[0].craterRadius, 0);
  const c = heightAt(L, 0, 0);
  assert.ok(c < 1);
  for (const [x, z] of [[45, 0], [0, 45], [-45, 0], [0, -45]]) assert.ok(heightAt(L, x, z) > c + 1);
});

test('유리 숲은 3.5 m 단 근처에 높이가 모인다', () => {
  const L = layouts[1];
  let near = 0;
  let total = 0;
  const n = L.res;
  for (let iz = 0; iz <= n; iz++) {
    for (let ix = 0; ix <= n; ix++) {
      if (Math.abs(-80 + ix * L.cell) > PLAY_HALF || Math.abs(-80 + iz * L.cell) > PLAY_HALF) continue;
      const r = L.heights[iz * (n + 1) + ix] % 3.5;
      total++;
      if (r < 0.35 || r > 3.15) near++;
    }
  }
  assert.ok(near / total > 0.4, `${near}/${total}`);
});

test('resolveCollision: 원기둥 밖으로 밀고 PLAY_HALF 안으로 자른다', () => {
  const L = layouts[1];
  const out = { x: 0, z: 0 };
  const cx = L.colliders[0];
  const cz = L.colliders[1];
  const r = L.colliders[2];
  resolveCollision(L, cx + 0.1, cz, 0.5, out);
  assert.ok(Math.hypot(out.x - cx, out.z - cz) >= r + 0.5 - 1e-6 || L.colliderCount > 1);
  resolveCollision(L, 500, -500, 0.5, out);
  assert.equal(out.x, PLAY_HALF - 0.5);
  assert.equal(out.z, -(PLAY_HALF - 0.5));
  resolveCollision(layouts[0], 3, 4, 0.5, out);
  assert.ok(out.x === 3 || layouts[0].colliderCount > 0);
});

test('segmentBlocked: 지형과 원기둥', () => {
  const flat = { res: 64, cell: 2.5, heights: new Float32Array(65 * 65), colliders: new Float32Array([10, 0, 2]), colliderCount: 1 };
  assert.equal(segmentBlocked(flat, -20, 1, 0, 0, 1, 0), false);
  assert.equal(segmentBlocked(flat, 0, 1, -20, 0, 1, 20), false);
  assert.equal(segmentBlocked(flat, 0, -1, 0, 5, -1, 0), true);
  assert.equal(segmentBlocked(flat, 0, 1, 0, 20, 1, 0), true);
  assert.equal(segmentBlocked(flat, 0, 1, 5, 20, 1, 5), false);
});

test('비컨 보정: 시작 지점이 60 m 밖 비컨을 가진다, 모든 시드에서(검증기 통과 포함)', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const def = { ...STAGES[0], seed, fixedBeacon: false };
    const L = buildStageLayout(def);
    assert.deepEqual(L.problems, [], `seed ${seed}`);
    assert.equal(L.beacons.length, 6);
    for (const s of L.starts) assert.ok(L.beacons.some((b) => dist(s, b) >= 60), `seed ${seed}`);
  }
});

test('첨탑: 스테이지마다 안쪽 2~3개와 바깥 6개, 높이 45~60 m, 안쪽은 충돌체로 걷는 길을 막지 않는다', () => {
  const want = [[2, 6], [3, 6], [2, 6], [2, 6], [3, 6], [2, 6]];
  for (let i = 0; i < STAGES.length; i++) {
    const L = layouts[i];
    assert.equal(L.spires.filter((sp) => sp.inside).length, want[i][0], STAGES[i].id + ' 안쪽');
    assert.equal(L.spires.filter((sp) => !sp.inside).length, want[i][1], STAGES[i].id + ' 바깥');
    for (const sp of L.spires) {
      const h = sp.top - sp.y;
      assert.ok(h >= 45 && h <= 60, STAGES[i].id + ' 높이 ' + h);
      if (sp.inside) assert.ok(sp.r >= 3 && sp.r <= 5);
      else assert.ok(Math.max(Math.abs(sp.x), Math.abs(sp.z)) - sp.r >= 80, '바깥 첨탑이 경기장 경계(80 m, 정사각) 안');
    }
  }
});

test('첨탑: 바깥 것은 변주와 시드가 달라도 가장자리가 항상 경기장 경계 밖이다(대각 방위 포함)', () => {
  for (let i = 0; i < STAGES.length; i++) {
    for (let v = 0; v < 6; v++) {
      const L = buildStageLayout(STAGES[i], v);
      for (const sp of L.spires) {
        if (sp.inside) continue;
        assert.ok(Math.max(Math.abs(sp.x), Math.abs(sp.z)) - sp.r >= 80, `${STAGES[i].id} 변주 ${v} (${sp.x.toFixed(1)}, ${sp.z.toFixed(1)}) r ${sp.r.toFixed(1)}`);
      }
    }
  }
});

// 아치 부품을 아치 방향 좌표(u: 아치 방향, w: 수직, y)의 구간으로 바꾼다
const overlap = (p, q) => Math.min(p[1], q[1]) - Math.max(p[0], q[0]) > 1e-6;

test('아치 부품끼리 같은 면을 공유하지 않는다(z-fighting 방지)', () => {
  const EPS = 0.05;
  let checked = 0;
  for (let i = 0; i < STAGES.length; i++) {
    for (let v = 0; v < 6; v++) {
      const L = buildStageLayout(STAGES[i], v);
      for (const a of L.arches) {
        const dx = Math.cos(a.ang);
        const dz = Math.sin(a.ang);
        const boxes = archBoxes(L, a).map((b) => {
          // 중심을 아치 중심 기준 (u, w)로 옮긴다
          const ex = b.cx - a.x;
          const ez = b.cz - a.z;
          const u = ex * dx + ez * dz;
          const cw = -ex * dz + ez * dx;
          return { ...b, cu: u, cw };
        });
        assert.equal(boxes.length, 3);
        for (let p = 0; p < boxes.length; p++) {
          for (let q = p + 1; q < boxes.length; q++) {
            const A = boxes[p];
            const B = boxes[q];
            const ar = { u: [A.cu - A.hd, A.cu + A.hd], w: [A.cw - A.hw, A.cw + A.hw], y: [A.cy - A.hh, A.cy + A.hh] };
            const br = { u: [B.cu - B.hd, B.cu + B.hd], w: [B.cw - B.hw, B.cw + B.hw], y: [B.cy - B.hh, B.cy + B.hh] };
            for (const axis of ['u', 'w', 'y']) {
              const others = ['u', 'w', 'y'].filter((k) => k !== axis);
              // 다른 두 축에서 면이 겹치는 두 상자만 본다
              if (!overlap(ar[others[0]], br[others[0]]) || !overlap(ar[others[1]], br[others[1]])) continue;
              for (const fa of ar[axis]) for (const fb of br[axis]) {
                assert.ok(Math.abs(fa - fb) > EPS, `${STAGES[i].id} v${v} ${A.kind}/${B.kind} ${axis}축 면이 같다(${fa.toFixed(3)}, ${fb.toFixed(3)})`);
              }
            }
            checked++;
          }
        }
      }
    }
  }
  assert.ok(checked > 0);
});

test('소품은 아치 부품과 그 안쪽 통로에 겹치지 않는다', () => {
  let arches = 0;
  for (let i = 0; i < STAGES.length; i++) {
    for (let v = 0; v < 12; v++) {
      const L = buildStageLayout(STAGES[i], v);
      for (const a of L.arches) {
        arches++;
        const bs = archBoxes(L, a);
        const lintel = bs[bs.length - 1];
        const dx = Math.cos(a.ang);
        const dz = Math.sin(a.ang);
        for (const p of L.props) {
          const ex = p.x - a.x;
          const ez = p.z - a.z;
          const u = ex * dx + ez * dz;
          const w = -ex * dz + ez * dx;
          // 가로대 밑면 영역(기둥 주변 포함)에 소품 원이 닿으면 안 된다
          const inU = Math.abs(u) < lintel.hd + p.radius;
          const inW = Math.abs(w) < lintel.hw + p.radius;
          assert.ok(!(inU && inW), `${STAGES[i].id} v${v} ${p.kind} (${p.x.toFixed(1)}, ${p.z.toFixed(1)})가 아치와 겹친다`);
        }
      }
    }
  }
  assert.ok(arches > 0);
});

test('기믹 구역: 모든 테마와 배치 번호에서 개수, 간격, 구조물 비겹침을 지킨다(규칙 14)', async () => {
  const { STAGES } = await import('../src/data.js');
  for (const def of STAGES) {
    for (let a = 0; a < 4; a++) {
      const L = buildStageLayout(def, 0, a);
      const F = L.fields;
      assert.equal(F.length % 4, 0);
      assert.ok(F.length / 4 >= Math.ceil(def.gimmick.count / 2) && F.length / 4 <= 8, `${def.id} a${a}: ${F.length / 4}개`);
      assert.deepEqual(L.problems, []);
      for (let i = 0; i < F.length; i += 4) {
        assert.ok(F[i + 2] >= def.gimmick.radius[0] - 1e-6 && F[i + 2] <= def.gimmick.radius[1] + 1e-6);
        for (const p of L.props) {
          if (!p.structure) continue;
          assert.ok(Math.hypot(p.x - F[i], p.z - F[i + 1]) >= F[i + 2] + p.foot - 1e-6, `${def.id}: 구조물 겹침`);
        }
        for (let k = 0; k < L.colliderCount; k++) {
          const c = L.colliders;
          assert.ok(Math.hypot(c[k * 3] - F[i], c[k * 3 + 1] - F[i + 1]) >= F[i + 2] + c[k * 3 + 2], `${def.id} a${a}: 충돌체 겹침`);
        }
      }
    }
  }
});

test('공중 윗면 검사: 부양구로만 가는 윗면이 걸어서 닿는 칸보다 5.2 m 안으로 높으면 검증에 실패하고 다시 만든다', () => {
  // 들판 변주 6, 배치 2의 첫 시도에는 그런 윗면 6칸이 있다(검사가 생기기 전에는 이 배치가 쓰였다)
  const def = STAGES.find((s) => s.id === 'plains');
  const first = buildLayoutOnce(def, def.seed + 7919 * 6 + 104729 * 2, 6, 2);
  assert.equal(first.stats.airTop, 6);
  assert.ok(first.problems.some((p) => p.includes('공중 점프 5.2 m')));
  const L = buildStageLayout(def, 6, 2);
  assert.deepEqual(L.problems, []);
  assert.equal(L.stats.airTop, 0);
  for (const M of layouts) assert.equal(M.stats.airTop, 0);
});
