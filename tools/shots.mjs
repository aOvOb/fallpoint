// 화면 확인용 스크린숏과 성능 기록. 헤드리스 Chrome 1개로 장면을 차례로 열어 PNG를 저장한다(미술 방향 문서 5장).
// Node 내장 기능만 쓴다(WebSocket 전역은 Node 22 이상). 사용 예:
//   node tools/shots.mjs --prefix art-before --fx mid
//   node tools/shots.mjs --prefix art-after --fx high --scenes theme-plains,noeul
//   node tools/shots.mjs --perf --fx high,mid,low            (화려함 단계별 그리기 호출과 프레임 시간)
// 인자: --out 폴더(기본 %TEMP%/fpshots), --size 844x390, --gpu(소프트웨어 렌더러 대신 GPU), --list(장면 목록만 출력)
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from './serve.mjs';
import { STAGES } from '../src/data.js';

const DEFAULT_CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const THEMES = ['plains', 'forest', 'station', 'anchor', 'cliffs', 'forge'];
const CHARS = ['haram', 'noeul', 'garam', 'narae', 'yeoul', 'daon'];
const GAME = '/index.html?autoplay=1&god=1&seed=7';

// 장면: 주소, 준비 조건(페이지에서 참이 되는 식), 준비 뒤 기다릴 시간, 제한 시간.
// views가 있으면 한 장면에서 [접미사, 주소] 쌍마다 한 장씩 찍는다.
function sceneList(fx) {
  const list = [];
  for (const id of CHARS) {   // 인양사 모델 앞, 뒤(dev/char.html, 선 자세 고정)
    const at = (view) => `/dev/char.html?char=${id}&state=stand&still=1&view=${view}&zoom=0.45&fx=${fx}`;
    list.push({ name: `char-${id}`, views: [['-back', at('back')], ['-front', at('front')]], ready: '__fp.report().frames > 10', settle: 500, limit: 30000 });
  }
  for (const id of THEMES) {   // 해 반대편 하늘(궤도 고리와 거대 유적)을 올려다보는 장면. 방위는 고리 꼭대기 쪽이다
    const st = STAGES.find((s) => s.id === id);
    const d = st.look.sun.dir;
    const tw = (st.terrain.towers || [])[0];   // 탑이 있으면 그 꼭대기에서 본다(벽 너머가 보인다). 없으면 첫 시작 지점
    const at = tw ? `${tw.x},${tw.z}` : st.terrain.starts[0].join(',');
    const az = Math.atan2(d[2], d[0]) + Math.PI + 18 * Math.PI / 180;
    const yaw = Math.round(Math.atan2(-Math.cos(az), -Math.sin(az)) * 180 / Math.PI);
    list.push({ name: `orbit-${id}`, url: `/dev/world.html?theme=${id}&still=1&at=${at}&yaw=${yaw}&pitch=-5&dist=6&fx=${fx}`, ready: '__fp.report().ready', settle: 1500, limit: 30000 });
  }
  for (const id of THEMES) {
    list.push({ name: `theme-${id}`, url: `/dev/world.html?theme=${id}&still=1&start=0&pitch=6&dist=16&fx=${fx}`, ready: '__fp.report().ready', settle: 1500, limit: 30000 });
  }
  list.push({
    name: 'noeul', url: `${GAME}&char=noeul&fx=${fx}`, settle: 120, limit: 120000,
    ready: '(() => { const r = __fp.run; return !!r && r.player.kitT[0] > 0.15 && r.aliveCount > 2; })()',
  });
  list.push({   // 도움말이 사라진 뒤의 노을(테두리 빛 확인)
    name: 'noeul-start', url: `${GAME}&char=noeul&fx=${fx}`, settle: 0, limit: 120000,
    ready: '(() => { const r = __fp.run; return !!r && r.runTime > 9.6; })()',
  });
  list.push({   // 대표 장면: 재의 평원 위 궤도 고리와 그 앞의 노을(SF 방향 8장). HERO_SEED로 시드를 바꿔 볼 수 있다
    name: 'hero', url: `/index.html?autoplay=1&god=1&seed=${process.env.HERO_SEED || 2}&char=noeul&fx=${fx}`, settle: 0, limit: 120000,
    ready: '(() => { const r = __fp.run; return !!r && r.runTime > 9.6; })()',
  });
  list.push({
    name: 'haram', url: `${GAME}&char=haram&fx=${fx}`, settle: 60, limit: 120000,
    ready: '(() => { const r = __fp.run; return !!r && r.player.target !== null && r.aliveCount > 3 && r.runTime > 6; })()',
  });
  list.push({
    name: 'beacon', url: `${GAME}&char=haram&fast=1&fx=${fx}`, settle: 1500, limit: 240000,
    ready: '(() => { const r = __fp.run; return !!r && r.beacon.state === 2; })()',
  });
  list.push({
    name: 'card', url: `${GAME}&char=haram&pick=hold&xp=300&fx=${fx}`, settle: 800, limit: 120000,
    ready: '(() => { const r = __fp.run; return !!r && r.choice.open; })()',
  });
  list.push({ name: 'drops', url: `/dev/view_fx.html?drops=1&fx=${fx}`, ready: 'true', settle: 2500, limit: 30000 });
  list.push({ name: 'fxall', url: `/dev/view_fx.html?still=1&fx=${fx}`, ready: 'true', settle: 2500, limit: 30000 });
  list.push({ name: 'turret', url: `/dev/turret.html?cam=close&fx=${fx}`, ready: 'true', settle: 2500, limit: 30000 });
  list.push({ name: 'hub', url: `/index.html?screen=hub&fx=${fx}`, ready: "!!document.querySelector('#screens button')", settle: 2500, limit: 30000 });
  // 부양구 기둥 바로 옆의 카메라(재의 평원 첫 부양구에서 약 3 m)
  list.push({ name: 'pad', url: `/dev/world.html?theme=plains&still=1&at=-35,-29.7&yaw=12&pitch=8&dist=9.8&fx=${fx}`, ready: '__fp.report().ready', settle: 1500, limit: 30000 });
  // 일시정지(강화 아이템 20종)와 설정 화면. 작은 화면은 --size 568x320으로 찍는다
  list.push({ name: 'pause', url: '/dev/screens.html?hold=pause20&still=1', ready: 'window.__fpDone === true', settle: 300, limit: 30000 });
  list.push({ name: 'settings', url: '/dev/screens.html?hold=settings&still=1', ready: 'window.__fpDone === true', settle: 300, limit: 30000 });
  return list;
}

function parseArgs(argv) {
  const o = { prefix: 'shot', fx: 'mid', scenes: '', out: join(tmpdir(), 'fpshots'), size: '844x390', gpu: false, perf: false, list: false, perfSeconds: 12 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} 값이 없다`);
      return argv[++i];
    };
    if (a === '--prefix') o.prefix = next();
    else if (a === '--fx') o.fx = next();
    else if (a === '--scenes') o.scenes = next();
    else if (a === '--out') o.out = next();
    else if (a === '--size') o.size = next();
    else if (a === '--gpu') o.gpu = true;
    else if (a === '--perf') o.perf = true;
    else if (a === '--perf-seconds') o.perfSeconds = Number(next());
    else if (a === '--list') o.list = true;
    else throw new Error(`알 수 없는 인자: ${a}`);
  }
  if (!/^\d+x\d+$/.test(o.size)) throw new Error(`--size 형식은 가로x세로다: ${o.size}`);
  return o;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, timeoutMs, what) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`${what} 대기 시간 초과`);
    await sleep(100);
  }
}

function killTree(pid) {
  if (!pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  else { try { process.kill(pid, 'SIGKILL'); } catch { /* 이미 끝남 */ } }
}

const state = {};
let cleaned = false;
function cleanupSync() {
  if (cleaned) return;
  cleaned = true;
  killTree(state.pid);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.once(sig, () => { cleanupSync(); process.exit(1); });
process.on('exit', cleanupSync);

function connectCdp(wsUrl) {
  return new Promise((ok, fail) => {
    const ws = new WebSocket(wsUrl);
    const waiting = new Map();
    let id = 0;
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id === undefined) return;
      const w = waiting.get(msg.id);
      if (!w) return;
      waiting.delete(msg.id);
      if (msg.error) w.fail(new Error(msg.error.message)); else w.ok(msg.result);
    });
    ws.addEventListener('error', () => fail(new Error('CDP 연결 실패')));
    ws.addEventListener('open', () => ok({
      send(method, params = {}) {
        return new Promise((res, rej) => {
          const n = ++id;
          waiting.set(n, { ok: res, fail: rej });
          ws.send(JSON.stringify({ id: n, method, params }));
        });
      },
      close() { try { ws.close(); } catch { /* 무시 */ } },
    }));
  });
}

async function openChrome(opts) {
  const [w, h] = opts.size.split('x').map(Number);
  state.userDir = await mkdtemp(join(tmpdir(), 'fallpoint-smoke-shots-'));
  const args = [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${state.userDir}`,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
    ...(opts.gpu ? ['--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']),
    `--window-size=${w},${h}`, 'about:blank',
  ];
  const child = spawn(process.env.CHROME_PATH || DEFAULT_CHROME, args, { stdio: 'ignore', windowsHide: true });
  state.pid = child.pid;
  let spawnError = null;
  child.once('error', (e) => { spawnError = e; });
  const portText = await waitFor(async () => {
    if (spawnError) throw spawnError;
    try { return await readFile(join(state.userDir, 'DevToolsActivePort'), 'utf8'); } catch { return null; }
  }, 20000, 'Chrome DevToolsActivePort');
  const dport = Number(portText.split('\n')[0]);
  const target = await waitFor(async () => {
    try {
      const list = await (await fetch(`http://127.0.0.1:${dport}/json/list`)).json();
      return list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    } catch { return null; }
  }, 20000, '페이지 대상');
  const cdp = await connectCdp(target.webSocketDebuggerUrl);
  state.cdp = cdp;
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  return cdp;
}

async function evalJs(cdp, expr, awaitPromise = false) {
  const r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) return undefined;
  return r.result?.value;
}

async function gotoScene(cdp, base, sc) {
  await cdp.send('Page.navigate', { url: base + sc.url });
  await sleep(500);
  await waitFor(async () => (await evalJs(cdp, `(() => { try { return !!(window.__fp && (${sc.ready})); } catch (e) { return false; } })()`)) === true,
    sc.limit, `${sc.name} 준비`);
  if (sc.settle > 0) await sleep(sc.settle);
}

// 프레임 시간: requestAnimationFrame 간격을 ms초 동안 모아 평균과 95번째 백분위를 돌려준다.
const FRAME_PROBE = (ms) => `new Promise((ok) => {
  const d = []; let last = -1; const end = performance.now() + ${ms};
  const f = (t) => { if (last >= 0) d.push(t - last); last = t; if (t < end) requestAnimationFrame(f); else {
    d.sort((a, b) => a - b); const avg = d.reduce((a, b) => a + b, 0) / Math.max(1, d.length);
    ok(JSON.stringify({ n: d.length, avg: Math.round(avg * 10) / 10, p95: Math.round(d[Math.floor(d.length * 0.95)] * 10) / 10 })); } };
  requestAnimationFrame(f);
})`;

async function runShots(opts, cdp, base) {
  await mkdir(opts.out, { recursive: true });
  const levels = opts.fx.split(',');
  const pick = opts.scenes ? new Set(opts.scenes.split(',')) : null;
  const done = [];
  for (const fx of levels) {
    for (const sc of sceneList(fx)) {
      if (pick && !pick.has(sc.name)) continue;
      for (const [suffix, url] of sc.views ?? [['', sc.url]]) {
        const file = join(opts.out, `${opts.prefix}-${sc.name}${suffix}${levels.length > 1 ? '-' + fx : ''}.png`);
        try {
          await gotoScene(cdp, base, { ...sc, url });
          const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
          await writeFile(file, Buffer.from(shot.data, 'base64'));
          const rep = await evalJs(cdp, 'JSON.stringify(window.__fp.report())');
          const r = rep ? JSON.parse(rep) : {};
          done.push({ scene: sc.name + suffix, fx, file, calls: r.calls, errors: (r.errors || []).length });
          console.log(`저장: ${file} (calls ${r.calls}, geo ${r.geometries})`);
        } catch (e) {
          done.push({ scene: sc.name + suffix, fx, error: String(e.message ?? e) });
          console.log(`실패: ${sc.name}${suffix} ${e.message ?? e}`);
        }
      }
    }
  }
  return done;
}

async function runPerf(opts, cdp, base) {
  const out = [];
  for (const fx of opts.fx.split(',')) {
    await cdp.send('Page.navigate', { url: `${base}${GAME}&fx=${fx}` });
    await sleep(opts.perfSeconds * 1000);
    let calls = 0;
    let tris = 0;
    for (let i = 0; i < 5; i++) {
      const rep = await evalJs(cdp, 'JSON.stringify(window.__fp.report())');
      const r = rep ? JSON.parse(rep) : {};
      if ((r.calls || 0) > calls) calls = r.calls;
      if ((r.triangles || 0) > tris) tris = r.triangles;
      await sleep(400);
    }
    const ft = JSON.parse(await evalJs(cdp, FRAME_PROBE(5000), true));
    const row = { fx, calls, frameMs: ft.avg, p95Ms: ft.p95, frames: ft.n };
    out.push(row);
    console.log(JSON.stringify(row));
  }
  return out;
}

async function main() {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); return 1; }
  if (opts.list) { for (const sc of sceneList(opts.fx)) console.log(sc.name, sc.url ?? sc.views.map((v) => v[1]).join(' ')); return 0; }
  let code = 0;
  const server = await startServer(0);
  try {
    const cdp = await openChrome(opts);
    const base = `http://127.0.0.1:${server.port}`;
    const res = opts.perf ? await runPerf(opts, cdp, base) : await runShots(opts, cdp, base);
    if (res.some((r) => r.error)) code = 1;
  } catch (e) {
    console.error(String(e.message ?? e));
    code = 1;
  } finally {
    state.cdp?.close();
    cleanupSync();
    await server.close();
    if (state.userDir) {
      for (let i = 0; i < 10; i++) {
        try { await rm(state.userDir, { recursive: true, force: true }); break; } catch { await sleep(300); }
      }
    }
  }
  return code;
}

process.exit(await main());
