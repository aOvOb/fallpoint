// WebGL 정점 속성 호출 줄이기. 브라우저 모듈. THREE를 쓰지 않는다. 설계 4.21 그리기 부담.
// three r128은 InstancedMesh를 그릴 때마다 모든 속성(위치, 법선, 색, 인스턴스 행렬 4칸, 인스턴스 색)에 bindBuffer와 vertexAttribPointer를
// 다시 부른다. 정점 배열 객체(VAO)에 이미 같은 값이 들어 있어도 그렇다. 휴대폰에서는 이 호출 하나하나가 CPU 시간이라 그리기 호출 하나가 비싸다.
// 여기서는 gl 객체의 해당 함수를 감싸, VAO마다 속성 상태를 기억해 같은 값이면 호출하지 않는다. 화면 결과는 같다.
//  - ARRAY_BUFFER 묶기는 미룬다. 실제로 필요한 호출(vertexAttribPointer, bufferData, bufferSubData 등) 직전에만 묶는다.
//  - WebGL1(VAO 없음)은 건드리지 않는다. 컨텍스트를 잃으면 기억을 버린다.
// 사용: dedupeVertexState(gl, canvas)

export function dedupeVertexState(gl, canvas) {
  if (typeof gl.createVertexArray !== 'function' || gl.__fpDedupe === true) return false;
  gl.__fpDedupe = true;
  const ARRAY = gl.ARRAY_BUFFER;
  const oBind = gl.bindBuffer;
  const oData = gl.bufferData;
  const oSub = gl.bufferSubData;
  const oParam = gl.getBufferParameter;
  const oGetSub = gl.getBufferSubData;
  const oPtr = gl.vertexAttribPointer;
  const oIPtr = gl.vertexAttribIPointer;
  const oBindVao = gl.bindVertexArray;
  const oDelVao = gl.deleteVertexArray;
  const oDelBuf = gl.deleteBuffer;

  const makeState = () => ({ buf: [], size: [], type: [], norm: [], stride: [], off: [] });
  let states = new WeakMap();
  let def = makeState();   // 기본 VAO(null)
  let cur = def;
  let want = null;   // three가 마지막으로 묶으라고 한 ARRAY_BUFFER
  let real = null;   // 실제로 묶인 ARRAY_BUFFER

  let on = true;
  const sync = () => {
    if (real !== want) { oBind.call(gl, ARRAY, want); real = want; }
  };

  gl.bindBuffer = function (target, buf) {
    if (!on) { oBind.call(gl, target, buf); return; }
    if (target === ARRAY) { want = buf; return; }
    oBind.call(gl, target, buf);
  };
  gl.bufferData = function (target) {
    if (on && target === ARRAY) sync();
    return oData.apply(gl, arguments);
  };
  gl.bufferSubData = function (target) {
    if (on && target === ARRAY) sync();
    return oSub.apply(gl, arguments);
  };
  gl.getBufferParameter = function (target) {
    if (on && target === ARRAY) sync();
    return oParam.apply(gl, arguments);
  };
  gl.getBufferSubData = function (target) {
    if (on && target === ARRAY) sync();
    return oGetSub.apply(gl, arguments);
  };
  gl.vertexAttribPointer = function (i, size, type, norm, stride, off) {
    if (!on) { oPtr.call(gl, i, size, type, norm, stride, off); return; }
    const s = cur;
    if (s.buf[i] === want && s.size[i] === size && s.type[i] === type && s.norm[i] === norm && s.stride[i] === stride && s.off[i] === off) return;
    sync();
    oPtr.call(gl, i, size, type, norm, stride, off);
    s.buf[i] = want; s.size[i] = size; s.type[i] = type; s.norm[i] = norm; s.stride[i] = stride; s.off[i] = off;
  };
  if (oIPtr) {
    gl.vertexAttribIPointer = function (i, size, type, stride, off) {
      if (on) { cur.buf[i] = undefined; sync(); }   // 정수 속성은 기억하지 않는다
      oIPtr.call(gl, i, size, type, stride, off);
    };
  }
  gl.bindVertexArray = function (v) {
    if (!on) { oBindVao.call(gl, v); return; }
    if (v === null || v === undefined) cur = def;
    else { cur = states.get(v); if (cur === undefined) { cur = makeState(); states.set(v, cur); } }
    oBindVao.call(gl, v);
  };
  gl.deleteVertexArray = function (v) {
    if (v && states.get(v) === cur) cur = def;
    if (v) states.delete(v);
    oDelVao.call(gl, v);
  };
  gl.deleteBuffer = function (b) {
    if (want === b) want = null;
    if (real === b) real = null;
    oDelBuf.call(gl, b);
  };
  // 켜고 끄기(측정용). 끌 때 미룬 묶기를 실제로 하고, 켤 때 기억을 비운다.
  gl.__fpDedupeSet = function (v) {
    if (v === on) return;
    if (on) { sync(); on = false; } else { states = new WeakMap(); def = makeState(); cur = makeState(); real = want = null; on = true; }   // cur는 어느 VAO가 묶였는지 모르니 버릴 상태를 준다. 다음 bindVertexArray에서 바로잡힌다
  };
  if (canvas) {
    canvas.addEventListener('webglcontextlost', () => { states = new WeakMap(); def = makeState(); cur = def; want = null; real = null; });
  }
  return true;
}
