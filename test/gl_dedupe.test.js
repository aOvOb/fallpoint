import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dedupeVertexState } from '../src/gl_dedupe.js';

// 호출 기록만 하는 가짜 WebGL2 컨텍스트
function fakeGl() {
  const calls = [];
  const rec = (name) => function () { calls.push([name, ...arguments]); };
  const gl = {
    ARRAY_BUFFER: 34962, ELEMENT_ARRAY_BUFFER: 34963,
    createVertexArray: () => ({}),
    bindBuffer: rec('bindBuffer'), bufferData: rec('bufferData'), bufferSubData: rec('bufferSubData'),
    getBufferParameter: rec('getBufferParameter'), getBufferSubData: rec('getBufferSubData'),
    vertexAttribPointer: rec('vertexAttribPointer'), vertexAttribIPointer: rec('vertexAttribIPointer'),
    bindVertexArray: rec('bindVertexArray'), deleteVertexArray: rec('deleteVertexArray'), deleteBuffer: rec('deleteBuffer'),
  };
  return { gl, calls, count: (n) => calls.filter((c) => c[0] === n).length };
}

// three가 속성 하나를 설정하는 순서: bindBuffer 뒤 vertexAttribPointer
function setAttr(gl, buf, i, size = 3, stride = 0, off = 0) {
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.vertexAttribPointer(i, size, 5126, false, stride, off);
}

test('정점 속성 줄이기: 같은 VAO에 같은 값을 다시 설정하면 호출하지 않는다', () => {
  const { gl, count } = fakeGl();
  assert.equal(dedupeVertexState(gl, null), true);
  const vao = gl.createVertexArray();
  const a = {}; const b = {};
  gl.bindVertexArray(vao);
  setAttr(gl, a, 0); setAttr(gl, b, 1);
  assert.equal(count('vertexAttribPointer'), 2);
  assert.equal(count('bindBuffer'), 2);
  for (let k = 0; k < 5; k++) { setAttr(gl, a, 0); setAttr(gl, b, 1); }
  assert.equal(count('vertexAttribPointer'), 2);
  assert.equal(count('bindBuffer'), 2);
});

test('정점 속성 줄이기: 버퍼나 크기, 간격이 다르면 호출한다', () => {
  const { gl, count } = fakeGl();
  dedupeVertexState(gl, null);
  gl.bindVertexArray(gl.createVertexArray());
  const a = {}; const b = {};
  setAttr(gl, a, 0);
  setAttr(gl, b, 0);
  setAttr(gl, b, 0, 4);
  setAttr(gl, b, 0, 4, 64);
  setAttr(gl, b, 0, 4, 64, 16);
  assert.equal(count('vertexAttribPointer'), 5);
});

test('정점 속성 줄이기: VAO마다 따로 기억하고, 기본 VAO(null)도 따로다', () => {
  const { gl, count } = fakeGl();
  dedupeVertexState(gl, null);
  const v1 = gl.createVertexArray(); const v2 = gl.createVertexArray();
  const a = {};
  gl.bindVertexArray(v1); setAttr(gl, a, 0);
  gl.bindVertexArray(v2); setAttr(gl, a, 0);
  gl.bindVertexArray(null); setAttr(gl, a, 0);
  assert.equal(count('vertexAttribPointer'), 3);
  gl.bindVertexArray(v1); setAttr(gl, a, 0);
  gl.bindVertexArray(v2); setAttr(gl, a, 0);
  gl.bindVertexArray(null); setAttr(gl, a, 0);
  assert.equal(count('vertexAttribPointer'), 3);
});

test('정점 속성 줄이기: 묶기를 미루지만 bufferSubData, bufferData 직전에는 실제로 묶는다', () => {
  const { gl, calls } = fakeGl();
  dedupeVertexState(gl, null);
  const a = {}; const b = {};
  gl.bindBuffer(gl.ARRAY_BUFFER, a);
  assert.equal(calls.length, 0);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(4));
  assert.deepEqual(calls.map((c) => c[0]), ['bindBuffer', 'bufferSubData']);
  gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bindBuffer(gl.ARRAY_BUFFER, a);   // 실제로 묶인 것과 같아져 다시 묶지 않는다
  gl.bufferData(gl.ARRAY_BUFFER, 16, 35048);
  assert.deepEqual(calls.map((c) => c[0]), ['bindBuffer', 'bufferSubData', 'bufferData']);
  // 다른 대상은 그대로 넘긴다
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b);
  assert.deepEqual(calls[3], ['bindBuffer', gl.ELEMENT_ARRAY_BUFFER, b]);
});

test('정점 속성 줄이기: 지운 VAO와 버퍼 뒤에는 새 값으로 설정한다', () => {
  const { gl, count } = fakeGl();
  dedupeVertexState(gl, null);
  const v = gl.createVertexArray(); const a = {};
  gl.bindVertexArray(v); setAttr(gl, a, 0);
  gl.deleteVertexArray(v);
  const v2 = gl.createVertexArray();
  gl.bindVertexArray(v2); setAttr(gl, a, 0);
  assert.equal(count('vertexAttribPointer'), 2);
  const c = {};
  setAttr(gl, c, 1);
  gl.deleteBuffer(c);
  const c2 = {};
  setAttr(gl, c2, 1);
  assert.equal(count('vertexAttribPointer'), 4);
});

test('정점 속성 줄이기: 끄면 모든 호출을 그대로 넘기고, 다시 켜면 기억을 비운다', () => {
  const { gl, count } = fakeGl();
  dedupeVertexState(gl, null);
  const v = gl.createVertexArray(); const a = {};
  gl.bindVertexArray(v); setAttr(gl, a, 0);
  gl.__fpDedupeSet(false);
  setAttr(gl, a, 0); setAttr(gl, a, 0);
  assert.equal(count('vertexAttribPointer'), 3);
  gl.__fpDedupeSet(true);
  gl.bindVertexArray(v); setAttr(gl, a, 0); setAttr(gl, a, 0);
  assert.equal(count('vertexAttribPointer'), 4);
});

test('정점 속성 줄이기: VAO가 없는 WebGL1은 건드리지 않는다', () => {
  const { gl } = fakeGl();
  delete gl.createVertexArray;
  assert.equal(dedupeVertexState(gl, null), false);
});
