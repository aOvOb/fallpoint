import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAR_PARTS, POSES, GAIT, JOINT_ORDER, POSE_STATES } from '../src/char_parts.js';
import { CHARACTERS } from '../src/kits.js';

const HEX = /^#[0-9A-Fa-f]{6}$/;
const TRI = { box: 12, ico: 20, oct: 8, dodeca: 36, cone: 12, cyl: 28 };

test('모든 부품은 있는 마디에 붙고 색이 올바르다', () => {
  for (const id of Object.keys(CHAR_PARTS)) {
    const def = CHAR_PARTS[id];
    assert.ok(CHARACTERS[id], id);
    for (const j of JOINT_ORDER) assert.ok(def.joints[j], `${id} 마디 ${j}`);
    for (const p of def.parts) {
      assert.ok(def.joints[p.j], `${id} 부품 마디 ${p.j}`);
      assert.match(p.c, HEX);
      assert.ok(TRI[p.s], `${id} 도형 ${p.s}`);
    }
    for (const e of def.extras || []) assert.match(e.c, HEX);
    for (const f of def.flex) assert.match(f.c, HEX);
  }
});

test('삼각형 수는 인양사마다 900개 아래다', () => {
  for (const id of Object.keys(CHAR_PARTS)) {
    const def = CHAR_PARTS[id];
    let n = 0;
    for (const p of def.parts) n += TRI[p.s];
    for (const e of def.extras || []) n += TRI[e.s];
    for (const f of def.flex) n += f.segs.length * 12;
    for (const type of Object.keys(def.weapons)) {
      let w = 0;
      for (const p of def.weapons[type]) w += TRI[p.s];
      assert.ok(n + w < 900, `${id} ${type} ${n + w}`);
    }
  }
});

test('회전 없는 상자끼리 같은 평면에서 겹치지 않는다', () => {
  for (const id of Object.keys(CHAR_PARTS)) {
    const boxes = CHAR_PARTS[id].parts.filter((p) => p.s === 'box' && !p.r);
    for (let a = 0; a < boxes.length; a++) {
      for (let b = a + 1; b < boxes.length; b++) {
        const A = boxes[a], B = boxes[b];
        if (A.j !== B.j) continue;
        for (let ax = 0; ax < 3; ax++) {
          for (const sa of [-1, 1]) {
            for (const sb of [-1, 1]) {
              const fa = A.p[ax] + sa * A.d[ax] / 2;
              const fb = B.p[ax] + sb * B.d[ax] / 2;
              if (Math.abs(fa - fb) > 1e-6) continue;
              let overlap = true;
              for (let o = 0; o < 3; o++) {
                if (o === ax) continue;
                const lo = Math.max(A.p[o] - A.d[o] / 2, B.p[o] - B.d[o] / 2);
                const hi = Math.min(A.p[o] + A.d[o] / 2, B.p[o] + B.d[o] / 2);
                if (hi - lo <= 1e-6) overlap = false;
              }
              if (overlap && sa === sb) assert.fail(`${id} 같은 방향 공면 ${A.j} ${a} ${b}`);
            }
          }
        }
      }
    }
  }
});

test('무기 틀 3개와 자세 13개, 걸음 값이 있다', () => {
  for (const id of Object.keys(CHAR_PARTS)) {
    assert.deepEqual(Object.keys(CHAR_PARTS[id].weapons).sort(), ['rail', 'rifle', 'shotgun']);
    for (const s of POSE_STATES) assert.ok(POSES[id][s], `${id} ${s}`);
    assert.ok(GAIT[id]);
  }
});
