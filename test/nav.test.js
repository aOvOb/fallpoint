// 지형 생성 검증기(변주 0~11), 길찾기 도달 시간, 끼임, 결정론, 흐름장 할당. 지형 설계 8.2.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInputState, clearFx } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { beginRun } from '../src/runlogic.js';
import { getMode } from '../src/modes.js';
import { createRng } from '../src/rng.js';
import { STAGES, ENEMIES } from '../src/data.js';
import { SIM_DT, ENEMY_CAP } from '../src/constants.js';
import { buildStageLayout, validateLayout } from '../src/terrain.js';
import {
  createFlow, updateFlow, resetFlow, flowDist, flowDir, navCellCenter, NAV_CELL_COUNT,
} from '../src/nav.js';
import { spawnEnemy, stepEnemies } from '../src/enemies.js';
import { startStage } from '../src/stage.js';
import { newRun, stepSim } from '../src/sim.js';
import { autopilotStep } from '../src/autopilot.js';

test('검증기: 스테이지 3종 x 변주 0~11이 모두 변주 그대로 검증을 통과한다', () => {
  for (let s = 0; s < STAGES.length; s++) {
    for (let v = 0; v <= 11; v++) {
      const L = buildStageLayout(STAGES[s], v);
      assert.equal(L.variant, v, `${STAGES[s].id} 변주 ${v}가 변주 0 배치로 돌아갔다`);
      assert.deepEqual(L.problems, [], `${STAGES[s].id} 변주 ${v}`);
      assert.deepEqual(validateLayout(L), [], `${STAGES[s].id} 변주 ${v} 다시 검증`);
    }
  }
});

test('검증기: 배치 번호 1~3 x 변주 0, 1이 요청한 번호 그대로 검증을 통과한다', () => {
  for (let s = 0; s < STAGES.length; s++) {
    for (let v = 0; v <= 1; v++) {
      for (let a = 1; a <= 3; a++) {
        const L = buildStageLayout(STAGES[s], v, a);
        assert.equal(L.arrange, a, `${STAGES[s].id} 변주 ${v} 배치 ${a}가 배치 0으로 돌아갔다`);
        assert.equal(L.variant, v, `${STAGES[s].id} 변주 ${v} 배치 ${a}가 변주 0으로 돌아갔다`);
        assert.deepEqual(L.problems, [], `${STAGES[s].id} 변주 ${v} 배치 ${a}`);
        assert.deepEqual(validateLayout(L), [], `${STAGES[s].id} 변주 ${v} 배치 ${a} 다시 검증`);
      }
    }
  }
});

test('결정론: 같은 정의와 같은 변주는 같은 heights, navEdges, spots를 만든다', () => {
  for (let s = 0; s < STAGES.length; s++) {
    for (const v of [0, 1, 2, 5, 11]) {
      const a = buildStageLayout(STAGES[s], v);
      const b = buildStageLayout(STAGES[s], v);
      assert.deepEqual(Array.from(a.heights), Array.from(b.heights));
      assert.deepEqual(Array.from(a.navEdges), Array.from(b.navEdges));
      assert.deepEqual(a.spots, b.spots);
    }
  }
});

test('배치 번호는 지형을 바꾼다(같은 변주 안에서 번호 0~3의 높이가 서로 200정점 넘게 다르다)', () => {
  for (let s = 0; s < STAGES.length; s++) {
    for (const v of [0, 1]) {
      const ls = [0, 1, 2, 3].map((a) => buildStageLayout(STAGES[s], v, a));
      for (let i = 0; i < 4; i++) {
        for (let j = i + 1; j < 4; j++) {
          let diff = 0;
          for (let k = 0; k < ls[i].heights.length; k++) if (ls[i].heights[k] !== ls[j].heights[k]) diff++;
          assert.ok(diff > 200, `${STAGES[s].id} 변주 ${v} 배치 ${i}와 ${j}: 달라진 정점 ${diff}`);
        }
      }
      const again = buildStageLayout(STAGES[s], v, 2);
      assert.deepEqual(Array.from(again.heights), Array.from(ls[2].heights), '같은 번호는 같은 결과');
      assert.deepEqual(again.spots, ls[2].spots);
    }
  }
});

test('변주는 배치를 바꾼다(변주 0과 1은 높이가 다르다)', () => {
  for (let s = 0; s < STAGES.length; s++) {
    const a = buildStageLayout(STAGES[s], 0);
    const b = buildStageLayout(STAGES[s], 1);
    let diff = 0;
    for (let i = 0; i < a.heights.length; i++) if (a.heights[i] !== b.heights[i]) diff++;
    assert.ok(diff > 200, `${STAGES[s].id} 달라진 정점 ${diff}`);
  }
});

function newRunAt(layout, px, pz) {
  const run = beginRun(createDefaultSave(), getMode('normal'), 1, 11, createInputState());
  run.debug.god = true;
  run.layout = layout;
  const p = run.player;
  p.stats.maxHp = 1000; p.hp = 1000;
  p.x = px; p.z = pz;
  p.y = layout.heights[Math.floor((pz + 80) / layout.cell) * (layout.res + 1) + Math.floor((px + 80) / layout.cell)];
  resetFlow(run.nav);
  updateFlow(layout, run.nav, px, pz, 0);
  return run;
}

// 걷는 칸 쌍을 뽑는다. 플레이어 칸에서 걷는 거리가 [lo, hi] m인 시작 칸.
function pickPairs(layout, count, lo, hi, seed) {
  const rng = createRng(seed);
  const pairs = [];
  const flow = createFlow();
  const c = { x: 0, z: 0 };
  for (let tries = 0; tries < 4000 && pairs.length < count; tries++) {
    const b = rng.int(0, NAV_CELL_COUNT - 1);
    if (layout.navWalk[b] === 0) continue;
    navCellCenter(b, c);
    const bx = c.x;
    const bz = c.z;
    if (Math.abs(bx) > 60 || Math.abs(bz) > 60) continue;
    resetFlow(flow);
    updateFlow(layout, flow, bx, bz, 0);
    for (let k = 0; k < 6; k++) {
      const a = rng.int(0, NAV_CELL_COUNT - 1);
      if (layout.navWalk[a] === 0) continue;
      navCellCenter(a, c);
      if (Math.abs(c.x) > 60 || Math.abs(c.z) > 60) continue;
      const d = flowDist(layout, flow, c.x, c.z);
      if (d >= lo && d <= hi) { pairs.push({ ax: c.x, az: c.z, bx, bz, d }); break; }
    }
  }
  return pairs;
}

function reachTime(layout, type, pair, limit) {
  const run = newRunAt(layout, pair.bx, pair.bz);
  const e = spawnEnemy(run, type, pair.ax, pair.az, null);
  assert.ok(e !== null);
  const def = ENEMIES[type];
  const need = type === 'spitter' ? def.keepMax + 1 : type === 'seed' ? def.trigger + 1 : def.range + 1.5;
  let t = 0;
  while (t < limit) {
    run.input.moveX = 0;
    updateFlow(layout, run.nav, pair.bx, pair.bz, SIM_DT);
    stepEnemies(run, SIM_DT);
    t += SIM_DT;
    // 씨앗폭은 다가가 터지면 사라진다
    if (!e.alive) return t;
    const dx = e.x - pair.bx;
    const dz = e.z - pair.bz;
    if (Math.sqrt(dx * dx + dz * dz) <= need) return t;
    // 플레이어는 가만히 서 있고 적 공격으로 죽지 않는다(god)
    run.player.hp = run.player.stats.maxHp;
  }
  return Infinity;
}

test('길찾기: 깨진이가 걷는 거리 / 속도 x 1.5 시간 안에 닿는다(스테이지마다 걷는 칸 쌍)', () => {
  for (let s = 0; s < STAGES.length; s++) {
    const L = buildStageLayout(STAGES[s], 0);
    const pairs = pickPairs(L, 200, 25, 110, 100 + s);
    assert.ok(pairs.length >= 150, `${STAGES[s].id} 쌍 ${pairs.length}개`);
    let worst = 0;
    for (const pr of pairs) {
      const limit = (pr.d / ENEMIES.crack.speed) * 1.5 + 2;
      const t = reachTime(L, 'crack', pr, limit);
      assert.ok(t < limit, `${STAGES[s].id} 걷는 거리 ${pr.d.toFixed(0)} m: ${t.toFixed(1)} s (상한 ${limit.toFixed(1)} s) ${JSON.stringify(pr)}`);
      if (t / limit > worst) worst = t / limit;
    }
  }
});

test('길찾기: 돌등, 씨앗폭, 침꾼도 같은 규칙으로 닿는다', () => {
  for (let s = 0; s < STAGES.length; s++) {
    const L = buildStageLayout(STAGES[s], 0);
    const pairs = pickPairs(L, 8, 25, 100, 200 + s);
    for (const type of ['shell', 'seed', 'spitter']) {
      for (const pr of pairs) {
        // 돌등은 느리고 돌진 연출이 있어 상한에 여유를 더 둔다
        const limit = (pr.d / ENEMIES[type].speed) * 1.5 + 6;
        const t = reachTime(L, type, pr, limit);
        assert.ok(t < limit, `${STAGES[s].id} ${type} 걷는 거리 ${pr.d.toFixed(0)} m: ${t.toFixed(1)} s (상한 ${limit.toFixed(1)} s)`);
      }
    }
  }
});

test('끼임: 무적 봇으로 스테이지마다 5분을 돌려도 4초 넘게 못 움직인 지상 적이 없다', () => {
  for (let s = 0; s < STAGES.length; s++) {
    const input = createInputState();
    // 이 스테이지가 나오는 시드를 찾는다(자리마다 테마 2개 중 시드가 고른다)
    let seed = 5;
    while (getMode('normal').stageIndexFor(STAGES[s].slot + 1, seed) !== s) seed++;
    const run = newRun(createDefaultSave(), 'normal', 1, seed, input);
    run.debug.god = true;
    startStage(run, STAGES[s].slot + 1);
    assert.equal(run.stageIndex, s);
    let worst = 0;
    for (let i = 0; i < 300 * 60; i++) {
      autopilotStep(run, input, SIM_DT);
      stepSim(run, SIM_DT);
      clearFx(run);
      if (run.pendingSettle) break;
      for (let k = 0; k < ENEMY_CAP; k++) {
        const e = run.enemies[k];
        if (e.alive && e.stuckN > worst) worst = e.stuckN;
      }
    }
    assert.ok(worst < 2, `${STAGES[s].id}: stuckN 최댓값 ${worst}`);
  }
});

test('할당: 흐름장 갱신이 반복되어도 힙이 늘지 않는다', () => {
  const L = buildStageLayout(STAGES[1], 0);
  const flow = createFlow();
  const rng = createRng(3);
  const pts = [];
  for (let i = 0; i < 64; i++) pts.push([rng.range(-60, 60), rng.range(-60, 60)]);
  for (let i = 0; i < 200; i++) { resetFlow(flow); updateFlow(L, flow, pts[i % 64][0], pts[i % 64][1], 1); }
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 2000; i++) {
    resetFlow(flow);
    updateFlow(L, flow, pts[i % 64][0], pts[i % 64][1], 1);
  }
  const grown = process.memoryUsage().heapUsed - before;
  assert.ok(grown < 4 * 1024 * 1024, `힙 증가 ${grown} 바이트`);
});

// ---------- 연결 간선(부양구, 수직 설계 3장) ----------

test('연결 간선: 스테이지당 12개 이하, 부양구와 짝, 출발과 도착이 걷는 칸, 비용은 비행 시간 x 14', () => {
  for (let s = 0; s < 2; s++) {
    for (const v of [0, 2, 5]) {
      const L = buildStageLayout(STAGES[s], v);
      assert.ok(L.pads.length >= 4 && L.pads.length <= 12, `${STAGES[s].id} 변주 ${v} 부양구 ${L.pads.length}개`);
      assert.equal(L.navLinks.length, L.pads.length * 3);
      for (let i = 0; i < L.pads.length; i++) {
        const pd = L.pads[i];
        const from = L.navLinks[i * 3];
        const to = L.navLinks[i * 3 + 1];
        assert.equal(L.navWalk[from], 1, `부양구 ${i} 출발 칸`);
        assert.equal(L.navWalk[to], 1, `부양구 ${i} 도착 칸`);
        assert.equal(L.navLinks[i * 3 + 2], Math.round(pd.time * 14));
        assert.ok(pd.h > 5 && pd.h < 36, `높이 차 ${pd.h}`); // 탑 부양구는 28 m까지 오른다
      }
    }
  }
});

test('연결 간선: 정상까지 거리가 유한하고 연결을 빼면 걸어 오르는 길이 더 길다', () => {
  const L = buildStageLayout(STAGES[1], 0);
  const tower = L.towers[0];
  const idx = L.pads.findIndex((pd) => (pd.lx - tower.x) ** 2 + (pd.lz - tower.z) ** 2 <= tower.r * tower.r);
  assert.ok(idx >= 0, '탑에 닿는 부양구');
  const pd = L.pads[idx];
  const bare = { ...L, navLinks: new Uint16Array(0) };
  const withLink = createFlow();
  const without = createFlow();
  updateFlow(L, withLink, tower.x, tower.z, 1);
  updateFlow(bare, without, tower.x, tower.z, 1);
  const a = flowDist(L, withLink, pd.x, pd.z);
  const b = flowDist(bare, without, pd.x, pd.z);
  assert.ok(Number.isFinite(a), `연결 포함 ${a}`);
  assert.ok(Number.isFinite(b) && b > a + 5, `연결 ${a} m, 연결 없이 ${b} m`);
  // 부양구 하나의 비용(비행 시간 x 7 m / 0.5)만큼이 아래에서 위까지 거리에 들어간다
  assert.ok(a <= pd.time * 7 / 0.5 * 0.5 + 6 + Math.hypot(pd.lx - tower.x, pd.lz - tower.z) * 1.5, `연결 거리 ${a}`);
});

test('flowDir: 부양구 칸에서 목표가 위면 link와 부양구 중심 방향을, 목표가 아래면 -1을 돌려준다', () => {
  const L = buildStageLayout(STAGES[1], 0);
  const pd = L.pads[0];
  const out = { x: 0, z: 0, link: 9 };
  const up = createFlow();
  updateFlow(L, up, pd.lx, pd.lz, 1);
  // 부양구 중심에서 조금 떨어진 같은 칸 안 점
  assert.ok(flowDir(L, up, pd.x + 0.1, pd.z + 0.1, out));
  assert.equal(out.link, 0);
  assert.ok(Math.abs(out.x + Math.SQRT1_2) < 1e-6 && Math.abs(out.z + Math.SQRT1_2) < 1e-6, `방향 ${out.x}, ${out.z}`);
  const down = createFlow();
  updateFlow(L, down, pd.x, pd.z, 1);
  flowDir(L, down, pd.lx, pd.lz, out);
  assert.equal(out.link, -1);
});

test('할당: 연결 간선이 있는 흐름장 갱신과 flowDir가 힙을 늘리지 않는다', () => {
  const L = buildStageLayout(STAGES[1], 0);
  const flow = createFlow();
  const rng = createRng(4);
  const out = { x: 0, z: 0, link: -1 };
  const pts = [];
  for (let i = 0; i < 64; i++) pts.push([rng.range(-60, 60), rng.range(-60, 60)]);
  const work = (n) => {
    for (let i = 0; i < n; i++) {
      resetFlow(flow);
      updateFlow(L, flow, pts[i % 64][0], pts[i % 64][1], 1);
      for (let k = 0; k < 20; k++) flowDir(L, flow, pts[(i + k) % 64][0], pts[(i + k) % 64][1], out);
    }
  };
  work(200);
  const before = process.memoryUsage().heapUsed;
  work(2000);
  const grown = process.memoryUsage().heapUsed - before;
  assert.ok(grown < 4 * 1024 * 1024, `힙 증가 ${grown} 바이트`);
});

test('검증기 규칙 9, 10: 탑마다 부양구가 있고 부양구 모양이 깨지면 걸린다', () => {
  const L = buildStageLayout(STAGES[1], 0);
  assert.deepEqual(validateLayout(L), []);
  // 부양구를 모두 빼면 탑에 부양구가 없다
  const none = { ...L, pads: [], navLinks: new Uint16Array(0), stats: {} };
  assert.ok(validateLayout(none).some((m) => m.includes('부양구가 없음')));
  // 착지점을 가파른 칸 위로 옮기면 모양 규칙에 걸린다
  const t = L.towers[0];
  const bad = { ...L, pads: L.pads.map((pd, i) => (i === L.pads.length - 1 ? { ...pd, lx: t.x + t.r, lz: t.z } : pd)), stats: {} };
  assert.ok(validateLayout(bad).some((m) => m.startsWith('부양구 ')), '모양 위반');
});
