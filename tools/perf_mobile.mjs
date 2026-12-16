// 휴대폰 조건 그리기 비용 측정. 헤드리스 Chrome에 휴대폰 가로 화면(915x412, 배율 2.6)과 CPU 느리게(기본 4배)를 걸고,
// 솔로 또는 협동 원정을 자동 플레이로 돌리며 프레임 비용을 항목별로 나눠 낸다.
//   node tools/perf_mobile.mjs --mode solo --fx high,mid,low
//   node tools/perf_mobile.mjs --mode coop --n 4 --fx high
// 인자: --mode solo|coop, --fx 단계 목록, --cpu 4, --seconds 20(재는 시간), --warm 12(재기 전 기다림), --n 4(협동 인원, 2~4),
//       --alloc(힙 할당 표본을 따로 한 번 더 잰다), --ablate(그림자 끄기, 픽셀 비율 바꾸기 실험), --breakdown(그리는 물체 분류표), --json
// Chrome은 창을 모두 합쳐 5개 이하다(협동 인원 n 이하). 이 도구가 띄운 것만 PID로 끈다.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from './serve.mjs';

const DEFAULT_CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const argOf = (name, def) => { const i = process.argv.indexOf(name); return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def; };
const flag = (name) => process.argv.includes(name);
const mode = argOf('--mode', 'solo');
const levels = argOf('--fx', 'high,mid,low').split(',');
const cpu = Number(argOf('--cpu', '4'));
const seconds = Number(argOf('--seconds', '20'));
const warm = Number(argOf('--warm', '12'));
const nWin = Math.max(2, Math.min(4, Number(argOf('--n', '4'))));
const wantAlloc = flag('--alloc');
const wantAblate = flag('--ablate');
const wantBreak = flag('--breakdown');
const wantProf = flag('--profile');
const ablateList = argOf('--ablate-list', 'shadow,dpr1,dpr1.5,dpr2.6').split(',');
const unmin = flag('--unmin');   // 프로파일 함수 이름을 읽으려고 three.min.js 대신 압축 안 한 three.js(r128)를 쓴다
const wantJson = flag('--json');
const seed = argOf('--seed', '7');
const extraQ = argOf('--extra', '');   // 주소에 덧붙일 질의(예 gl=raw)
const xq = extraQ ? '&' + extraQ : '';

const pids = [];
function killAll() {
  for (const pid of pids.splice(0)) {
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else { try { process.kill(pid, 'SIGKILL'); } catch { /* 이미 끝남 */ } }
  }
}
process.on('exit', killAll);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.once(sig, () => { killAll(); process.exit(1); });

async function waitFor(fn, ms, what) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`${what} 대기 시간 초과`);
    await sleep(250);
  }
}

function connectCdp(wsUrl, onEvent) {
  return new Promise((ok, fail) => {
    const ws = new WebSocket(wsUrl);
    const waiting = new Map();
    let id = 0;
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id !== undefined) {
        const w = waiting.get(msg.id);
        if (!w) return;
        waiting.delete(msg.id);
        if (msg.error) w.fail(new Error(msg.error.message)); else w.ok(msg.result);
      } else onEvent(msg.method, msg.params);
    });
    ws.addEventListener('error', () => fail(new Error('CDP 연결 실패')));
    ws.addEventListener('open', () => ok({
      send(method, params = {}) {
        return new Promise((res, rej) => { const n = ++id; waiting.set(n, { ok: res, fail: rej }); ws.send(JSON.stringify({ id: n, method, params })); });
      },
      close() { try { ws.close(); } catch { /* 무시 */ } },
    }));
  });
}

// WebGL 호출 횟수. 그리기, 프로그램 전환, 프레임버퍼 전환, 버퍼와 텍스처 올리기, uniform
const GL_HOOK = `(() => {
  const SK = window.__skip = { draw: false, upload: false, uniform: false, state: false, vao: false };
  const C = window.__gl = { draw: 0, prog: 0, fbo: 0, upload: 0, bytes: 0, tex: 0, uniform: 0, bindVao: 0, state: 0 };
  for (const P of [window.WebGL2RenderingContext && WebGL2RenderingContext.prototype, window.WebGLRenderingContext && WebGLRenderingContext.prototype]) {
    if (!P) continue;
    const wrap = (names, key, bytesArg) => { for (const n of names) { const o = P[n]; if (!o) continue;
      P[n] = function () { C[key]++; if (SK[key] === true) return; if (bytesArg !== undefined) { const a = arguments[bytesArg]; if (a && a.byteLength) C.bytes += a.byteLength; } return o.apply(this, arguments); }; } };
    wrap(['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'], 'draw');
    wrap(['useProgram'], 'prog');
    wrap(['bindFramebuffer'], 'fbo');
    wrap(['bufferSubData'], 'upload', 2);
    wrap(['bufferData'], 'upload', 1);
    wrap(['texImage2D', 'texSubImage2D'], 'tex');
    wrap(['bindVertexArray'], 'bindVao');
    wrap(['enable', 'disable', 'blendFunc', 'blendFuncSeparate', 'blendEquation', 'depthMask', 'depthFunc', 'cullFace', 'frontFace', 'colorMask', 'polygonOffset'], 'state');
    wrap(['uniform1f', 'uniform1i', 'uniform2f', 'uniform3f', 'uniform4f', 'uniform1fv', 'uniform2fv', 'uniform3fv', 'uniform4fv', 'uniformMatrix3fv', 'uniformMatrix4fv'], 'uniform');
  }
})();`;

// 재는 쪽 스크립트. 엔진이 프레임마다 채우는 값(lastMainMs 등)을 같은 프레임의 rAF에서 읽어 모은다.
const SAMPLER = `(() => {
  const pct = (a, q) => { if (!a.length) return 0; const b = a.slice().sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(b.length * q))]; };
  const avg = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
  const r1 = (v) => Math.round(v * 10) / 10;
  window.__sample = (secs) => new Promise((ok) => {
    const e = __fp.engine;
    const S = { dt: [], ms: [], main: [], glow: [], calls: [], mcalls: [], tris: [], mtris: [], alive: [] };
    const g0 = Object.assign({}, __gl);
    let last = performance.now();
    const end = last + secs * 1000;
    const f = () => {
      const t = performance.now();
      S.dt.push(t - last); last = t;
      S.ms.push(e.lastRenderMs); S.main.push(e.lastMainMs); S.glow.push(e.lastGlowMs);
      const i = e.info(); S.calls.push(i.calls); S.tris.push(i.triangles); S.mcalls.push(e.mainCalls); S.mtris.push(e.mainTris);
      const r = __fp.run; S.alive.push(r ? r.aliveCount : 0);
      if (t < end) requestAnimationFrame(f);
      else {
        const n = S.dt.length;
        const g = {}; for (const k of Object.keys(g0)) g[k] = r1((__gl[k] - g0[k]) / n);
        const w = e.renderer.getContext ? e.renderer : null;
        ok(JSON.stringify({
          frames: n, fps: r1(1000 / avg(S.dt)), dtP95: r1(pct(S.dt, 0.95)),
          renderMs: r1(avg(S.ms)), renderP50: r1(pct(S.ms, 0.5)), renderP25: r1(pct(S.ms, 0.25)), renderP95: r1(pct(S.ms, 0.95)), mainMs: r1(avg(S.main)), glowMs: r1(avg(S.glow)),
          calls: r1(avg(S.calls)), callsMax: Math.max(...S.calls), mainCalls: r1(avg(S.mcalls)), tris: Math.round(avg(S.tris)), mainTris: Math.round(avg(S.mtris)),
          alive: r1(avg(S.alive)), gl: g,
          canvas: e.renderer.domElement.width + 'x' + e.renderer.domElement.height, dpr: e.renderer.getPixelRatio(),
        }));
      }
    };
    requestAnimationFrame(f);
  });
  window.__groups = () => JSON.stringify(__fp.engine.scene.children.map((o, i) => o.isGroup ? { i, kids: o.children.length, vis: o.children.filter((c) => c.visible).length } : null).filter(Boolean));
  window.__scene = (full) => {
    window.__list = [];
    const e = __fp.engine; const sc = e.scene;
    const mats = new Set(); const kinds = {}; let objs = 0; let meshes = 0; let inst = 0;
    const vis = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
    sc.traverse((o) => {
      objs++;
      if (!o.isMesh && !o.isLine && !o.isPoints) return;
      if (!vis(o)) return;
      if (o.isInstancedMesh && o.count === 0) return;
      meshes++;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      mats.add(m.uuid);
      if (o.isInstancedMesh) inst++;
      if (!full) return;
      (window.__list || (window.__list = [])).push((o.isInstancedMesh ? 'I' : 'M') + ' ' + m.type + ' c=' + (m.color ? m.color.getHexString() : '-') + ' tris=' + Math.round((o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3) + (o.isInstancedMesh ? ' n=' + o.count : '') + ' ro=' + o.renderOrder + ' L=' + o.layers.mask + ' top=' + (() => { let q = o; while (q.parent && q.parent !== sc) q = q.parent; return sc.children.indexOf(q); })());
      const glow = (o.layers.mask & 2) ? 'glow' : '';
      const k = (o.isInstancedMesh ? 'inst' : 'mesh') + ' ' + m.type + (m.transparent ? ' transp' : '') + ' ' + glow + (o.isInstancedMesh ? ' n=' + o.count : '');
      const tri = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1);
      const key = k.replace(/ n=\\d+/, '');
      const kk = kinds[key] || (kinds[key] = { n: 0, tris: 0 });
      kk.n++; kk.tris += Math.round(tri);
    });
    return JSON.stringify({ objects: objs, visibleDraws: meshes, instanced: inst, materials: mats.size, programs: e.renderer.info.programs.length, geometries: e.renderer.info.memory.geometries, textures: e.renderer.info.memory.textures, lights: (() => { let n = 0; sc.traverse((o) => { if (o.isLight) n++; }); return n; })(), kinds: full ? kinds : undefined, list: full ? window.__list : undefined });
  };
  // 같은 화면에서 정점 속성 줄이기를 번갈아 켜고 끄며 잰다(컴퓨터 부하 변동을 상쇄)
  window.__abGl = async (rounds, secs) => {
    const e = __fp.engine; const acc = { on: [], off: [] };
    for (let r = 0; r < rounds; r++) for (const k of ['on', 'off']) {
      e.setGlDedupe(k === 'on'); await new Promise((q) => setTimeout(q, 800));
      const x = JSON.parse(await __sample(secs)); acc[k].push([x.renderMs, x.mainMs, x.glowMs, x.fps]);
    }
    e.setGlDedupe(true);
    const m = (a, i) => Math.round(a.reduce((p, c) => p + c[i], 0) / a.length * 10) / 10;
    return JSON.stringify({ on: { render: m(acc.on, 0), main: m(acc.on, 1), glow: m(acc.on, 2), fps: m(acc.on, 3) }, off: { render: m(acc.off, 0), main: m(acc.off, 1), glow: m(acc.off, 2), fps: m(acc.off, 3) }, raw: acc });
  };
  // 불투명 물체의 renderOrder를 프로그램(셰이더) 번호로 맞춰 같은 프로그램끼리 이어서 그리게 한다. 프로그램 전환 횟수 비교 실험
  window.__abOrder = async (rounds, secs) => {
    const e = __fp.engine; const acc = { on: [], off: [] }; const touched = [];
    const progOf = (m) => { const pr = e.renderer.properties.get(m); return pr && pr.currentProgram ? pr.currentProgram.id : -1; };
    for (let r = 0; r < rounds; r++) for (const k of ['on', 'off']) {
      if (k === 'on') e.scene.traverse((o) => { if ((o.isMesh || o.isLine || o.isPoints) && !Array.isArray(o.material) && !o.material.transparent && o.renderOrder === 0) { const id = progOf(o.material); if (id >= 0) { touched.push([o, 0]); o.renderOrder = -1000 + id; } } });
      await new Promise((q) => setTimeout(q, 800));
      const x = JSON.parse(await __sample(secs)); acc[k].push([x.renderMs, x.mainMs, x.glowMs, x.gl.prog, x.renderP50]);
      if (k === 'on') { for (const [o, v] of touched) o.renderOrder = v; touched.length = 0; }
    }
    const m = (a, i) => Math.round(a.reduce((p, c) => p + c[i], 0) / a.length * 10) / 10;
    return JSON.stringify({ on: { render: m(acc.on, 0), main: m(acc.on, 1), prog: m(acc.on, 3), p50: m(acc.on, 4) }, off: { render: m(acc.off, 0), main: m(acc.off, 1), prog: m(acc.off, 3), p50: m(acc.off, 4) } });
  };
  // GL 호출 종류별로 건너뛰고 render 제출 시간이 얼마나 줄어드는지 본다(그 종류가 CPU 시간을 얼마나 쓰는지)
  window.__abSkip = async (kinds, rounds, secs) => {
    const out = {}; for (const k of ['none'].concat(kinds)) out[k] = [];
    for (let r = 0; r < rounds; r++) for (const k of ['none'].concat(kinds)) {
      if (k !== 'none') __skip[k] = true;
      await new Promise((q) => setTimeout(q, 600));
      const x = JSON.parse(await __sample(secs)); out[k].push(x.renderP50);
      if (k !== 'none') __skip[k] = false;
    }
    const m = (a) => Math.round(a.reduce((p, c) => p + c, 0) / a.length * 10) / 10;
    const res = {}; for (const k of Object.keys(out)) res[k] = m(out[k]);
    return JSON.stringify(res);
  };
  window.__ablate = async (kind, secs) => {
    const e = __fp.engine; const sc = e.scene; const undo = [];
    if (kind === 'shadow') sc.traverse((o) => { if (o.isInstancedMesh && o.material.map && o.material.transparent && o.renderOrder === 1 && o.visible) { o.visible = false; undo.push(() => { o.visible = true; }); } });
    else if (kind.startsWith('dpr')) {
      const d = Number(kind.slice(3)); const old = e.renderer.getPixelRatio();
      e.renderer.setPixelRatio(d); e.renderer.setSize(e.width, e.height, false);
      undo.push(() => { e.renderer.setPixelRatio(old); e.renderer.setSize(e.width, e.height, false); });
    }
    else if (kind.startsWith('only')) { const keep = sc.children[Number(kind.slice(4))]; sc.children.forEach((o) => { if (!o.isLight && o !== keep && o.visible) { o.visible = false; undo.push(() => { o.visible = true; }); } }); }
    else if (kind === 'all') sc.children.forEach((o) => { if (!o.isLight && o.visible) { o.visible = false; undo.push(() => { o.visible = true; }); } });
    else if (kind === 'world') sc.children.forEach((o) => { if (o.isMesh && o.visible) { o.visible = false; undo.push(() => { o.visible = true; }); } });
    else if (kind.startsWith('group')) { const g = sc.children.filter((o) => o.isGroup)[Number(kind.slice(5))]; if (g) { g.visible = false; undo.push(() => { g.visible = true; }); } }
    await new Promise((r) => setTimeout(r, 1500));
    const out = await __sample(secs);
    for (const u of undo) u();
    return out;
  };
})();`;

let threeSrc = null;
async function swapThree(cdp, p) {
  try {
    if (threeSrc === null) threeSrc = Buffer.from(await (await fetch('https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.js')).arrayBuffer());
    await cdp.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'text/javascript' }], body: threeSrc.toString('base64') });
  } catch { try { await cdp.send('Fetch.continueRequest', { requestId: p.requestId }); } catch { /* 무시 */ } }
}

async function openChrome(tag, size, throttled) {
  const userDir = await mkdtemp(join(tmpdir(), 'fallpoint-perf-' + tag + '-'));
  const [w, h] = size.split('x').map(Number);
  const args = [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${userDir}`, '--no-first-run', '--no-default-browser-check',
    '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', `--window-size=${w},${h}`,
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    'about:blank',
  ];
  const child = spawn(process.env.CHROME_PATH || DEFAULT_CHROME, args, { stdio: 'ignore', windowsHide: true });
  pids.push(child.pid);
  const portText = await waitFor(async () => { try { return await readFile(join(userDir, 'DevToolsActivePort'), 'utf8'); } catch { return null; } }, 20000, 'DevToolsActivePort');
  const dport = Number(portText.split('\n')[0]);
  const target = await waitFor(async () => {
    try { return (await (await fetch(`http://127.0.0.1:${dport}/json/list`)).json()).find((t) => t.type === 'page' && t.webSocketDebuggerUrl); } catch { return null; }
  }, 20000, '페이지 대상');
  const errors = [];
  let cdp = null;
  cdp = await connectCdp(target.webSocketDebuggerUrl, (method, p) => {
    if (method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'assert')) errors.push(`console.${p.type}: ${p.args.map((x) => x.value ?? x.description ?? '').join(' ')}`);
    if (method === 'Fetch.requestPaused') { swapThree(cdp, p); return; }
    if (method === 'Runtime.exceptionThrown') errors.push(`예외: ${p.exceptionDetails.exception?.description ?? p.exceptionDetails.text}`);
  });
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  if (unmin) await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*three.min.js' }] });
  if (throttled) {
    if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 915, height: 412, deviceScaleFactor: 2.6, mobile: true });
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: GL_HOOK });
  }
  const evalJs = async (expr, awaitPromise = false) => {
    const r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'evaluate 실패');
    return r.result?.value;
  };
  return { cdp, evalJs, errors, pid: child.pid };
}

const report = (w) => w.evalJs('JSON.stringify(window.__fp && window.__fp.report())').then((s) => (s ? JSON.parse(s) : null)).catch(() => null);

async function allocSample(w, secs) {
  await w.cdp.send('HeapProfiler.enable');
  await w.cdp.send('HeapProfiler.startSampling', { samplingInterval: 2048, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  await sleep(secs * 1000);
  const { profile } = await w.cdp.send('HeapProfiler.stopSampling');
  const by = new Map();
  let total = 0;
  const walk = (n) => {
    const f = n.callFrame;
    const key = (f.functionName || '(익명)') + ' ' + f.url.split('/').pop() + ':' + f.lineNumber;
    by.set(key, (by.get(key) || 0) + n.selfSize);
    total += n.selfSize;
    for (const c of n.children) walk(c);
  };
  walk(profile.head);
  const top = [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => ({ fn: k, kbPerSec: Math.round(v / 1024 / secs * 10) / 10 }));
  return { totalKbPerSec: Math.round(total / 1024 / secs * 10) / 10, top };
}

async function profileTop(w, secs) {
  await w.cdp.send('Profiler.enable');
  await w.cdp.send('Profiler.setSamplingInterval', { interval: 500 });
  await w.cdp.send('Profiler.start');
  await sleep(secs * 1000);
  const { profile: pr } = await w.cdp.send('Profiler.stop');
  const self = new Map();
  const byId = new Map(pr.nodes.map((n) => [n.id, n]));
  for (let i = 0; i < pr.samples.length; i++) {
    const n = byId.get(pr.samples[i]);
    const f = n.callFrame;
    const key = (f.functionName || '(익명)') + ' ' + f.url.split('/').pop() + ':' + f.lineNumber;
    self.set(key, (self.get(key) || 0) + pr.timeDeltas[i] / 1000);
  }
  const total = [...self.values()].reduce((x, y) => x + y, 0);
  return [...self.entries()].sort((x, y) => y[1] - x[1]).slice(0, 28).map(([k, v]) => ({ fn: k, ms: Math.round(v), pct: Math.round(v / total * 1000) / 10 }));
}

async function runLevel(server, fx) {
  const wins = [];
  try {
    const a = await openChrome('a', '915x412', true);
    wins.push(a);
    if (mode === 'solo') {
      await a.cdp.send('Page.navigate', { url: `http://127.0.0.1:${server.port}/index.html?autoplay=1&god=1&seed=${seed}&fx=${fx}${xq}` });
      await waitFor(async () => { const r = await report(a); return r && r.state === 'run' && r.frames > 30; }, 60000, '원정 시작');
    } else {
      const base = `http://127.0.0.1:${server.port}/index.html?mp=1&autoplay=1`;
      await a.cdp.send('Page.navigate', { url: `${base}&fx=${fx}${xq}&room=new&mpn=${nWin}&slot=1&nick=A` });
      const code = await waitFor(() => a.evalJs('window.__fp && window.__fp.room'), 30000, '방 코드');
      for (let i = 1; i < nWin; i++) {
        const b = await openChrome(String.fromCharCode(97 + i), '320x180', false);
        wins.push(b);
        await b.cdp.send('Page.navigate', { url: `${base}&fx=low&room=${code}&slot=${i + 1}&nick=${String.fromCharCode(65 + i)}` });
      }
      await waitFor(async () => { const r = await report(a); return r && r.state === 'coop' && r.mp && r.mp.turn > 120; }, 90000, '협동 시작');
    }
    await a.evalJs(SAMPLER);
    await sleep(warm * 1000);
    const res = { fx, mode };
    res.base = JSON.parse(await a.evalJs(`__sample(${seconds})`, true));
    res.scene = JSON.parse(await a.evalJs('__scene(false)'));
    if (wantBreak) { const f = JSON.parse(await a.evalJs('__scene(true)')); res.scene.kinds = f.kinds; res.scene.list = f.list; }
    if (wantAblate) {
      res.ablate = {};
      for (const k of ablateList) res.ablate[k] = JSON.parse(await a.evalJs(`__ablate(${JSON.stringify(k)}, 6)`, true));
    }
    if (wantAblate) res.groups = await a.evalJs('__groups()');
    if (flag('--ab-gl')) res.abgl = JSON.parse(await a.evalJs('__abGl(' + argOf('--ab-rounds', '4') + ', 4)', true));
    if (flag('--ab-order')) res.aborder = JSON.parse(await a.evalJs('__abOrder(' + argOf('--ab-rounds', '4') + ', 4)', true));
    if (flag('--ab-skip')) res.abskip = JSON.parse(await a.evalJs('__abSkip(' + JSON.stringify(argOf('--ab-skip', 'draw,upload,uniform,state').split(',')) + ', ' + argOf('--ab-rounds', '4') + ', 3)', true));
    if (wantProf) res.prof = await profileTop(a, 12);
    if (wantAlloc) res.alloc = await allocSample(a, 10);
    res.errors = wins.flatMap((w) => w.errors);
    return res;
  } finally {
    for (const w of wins) w.cdp.close();
    killAll();
  }
}

async function main() {
  const server = await startServer(0, { relay: mode === 'coop' });
  const all = [];
  try {
    for (const fx of levels) {
      const r = await runLevel(server, fx);
      all.push(r);
      const b = r.base;
      console.log(`[${mode} fx=${fx} cpu=${cpu}] render ${b.renderMs}ms (p50 ${b.renderP50}, main ${b.mainMs} + glow ${b.glowMs}, p95 ${b.renderP95}), calls ${b.calls} (main ${b.mainCalls}, max ${b.callsMax}), tris ${b.tris} (main ${b.mainTris}), `
        + `fps ${b.fps} dtP95 ${b.dtP95}, canvas ${b.canvas} dpr ${b.dpr}, alive ${b.alive}`);
      console.log(`  GL/프레임: ${JSON.stringify(b.gl)}`);
      console.log(`  장면: ${JSON.stringify({ ...r.scene, kinds: undefined, list: undefined })}`);
      if (process.argv.includes('--list') && r.scene.list) for (const l of r.scene.list) console.log('    ' + l);
      if (r.scene.kinds) for (const [k, v] of Object.entries(r.scene.kinds).sort((x, y) => y[1].n - x[1].n)) console.log(`    ${String(v.n).padStart(3)} 개 ${String(v.tris).padStart(7)} 삼각형  ${k}`);
      if (r.abgl) console.log('  정점 속성 줄이기 켬/끔: ' + JSON.stringify({ on: r.abgl.on, off: r.abgl.off }));
      if (r.aborder) console.log('  프로그램 순서 정렬 켬/끔: ' + JSON.stringify(r.aborder));
      if (r.abskip) console.log('  GL 호출 종류별 건너뛰기, render p50(ms): ' + JSON.stringify(r.abskip));
      if (r.groups) console.log('  그룹: ' + r.groups);
      if (r.ablate) for (const [k, v] of Object.entries(r.ablate)) console.log(`  실험 ${k}: render ${v.renderMs}ms (main ${v.mainMs}), calls ${v.calls}, fps ${v.fps}, canvas ${v.canvas}`);
      if (r.prof) { console.log('  프로파일 자기 시간(12초 중 ms)'); for (const t of r.prof) console.log(`    ${String(t.ms).padStart(6)} ${String(t.pct).padStart(5)}% ${t.fn}`); }
      if (r.alloc) { console.log(`  할당: ${r.alloc.totalKbPerSec} KB/s`); for (const t of r.alloc.top) console.log(`    ${String(t.kbPerSec).padStart(8)} KB/s ${t.fn}`); }
      if (r.errors.length) console.log('  오류:', r.errors.join(' | '));
    }
  } finally {
    await server.close();
  }
  if (wantJson) console.log(JSON.stringify(all));
}

main().then(() => process.exit(0), (e) => { console.error(e); killAll(); process.exit(1); });
