// 브라우저 스모크. 헤드리스 Chrome 1개로 페이지를 열어 콘솔 오류와 진행 보고를 검사한다(설계 5.4).
// Node 내장 기능만 쓴다(WebSocket 전역은 Node 22 이상). 사용 예:
//   node tools/smoke.mjs --url /index.html --seconds 3 --min-sim 0 --max-calls 999
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from './serve.mjs';

const DEFAULT_CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const POLL_MS = 5000;

function parseArgs(argv) {
  const o = {
    url: '/index.html', seconds: 15, size: '412x915', minFrames: 60, minSim: 8,
    maxCalls: 150, minDepth: 0, maxGeoGrowth: -1, headed: false, sweep: false,
  };
  const num = (v, name) => {
    const x = Number(v);
    if (!Number.isFinite(x)) throw new Error(`${name} 값이 숫자가 아니다: ${v}`);
    return x;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} 값이 없다`);
      return argv[++i];
    };
    if (a === '--url') o.url = next();
    else if (a === '--seconds') o.seconds = num(next(), a);
    else if (a === '--size') o.size = next();
    else if (a === '--min-frames') o.minFrames = num(next(), a);
    else if (a === '--min-sim') o.minSim = num(next(), a);
    else if (a === '--max-calls') o.maxCalls = num(next(), a);
    else if (a === '--min-depth') o.minDepth = num(next(), a);
    else if (a === '--max-geo-growth') o.maxGeoGrowth = num(next(), a);
    else if (a === '--headed') o.headed = true;
    else if (a === '--sweep') o.sweep = true;
    else throw new Error(`알 수 없는 인자: ${a}`);
  }
  if (!/^\d+x\d+$/.test(o.size)) throw new Error(`--size 형식은 가로x세로다: ${o.size}`);
  if (!o.url.startsWith('/')) o.url = '/' + o.url;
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

// 모듈 범위 상태. 신호나 exit 처리기에서도 Chrome pid를 알아야 한다.
const state = {};
let cleaned = false;

function cleanupSync() {
  if (cleaned) return;
  cleaned = true;
  killTree(state.pid);
}

for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) {
  process.once(sig, () => {
    cleanupSync();
    process.exit(1);
  });
}
process.on('exit', cleanupSync);

// 명령줄에 fallpoint-smoke-가 들어간 chrome만 끈다. 일반 Chrome은 건드리지 않는다.
function sweep() {
  let pids = [];
  if (process.platform === 'win32') {
    const ps = "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | " +
      "Where-Object { $_.CommandLine -like '*fallpoint-smoke-*' } | ForEach-Object { $_.ProcessId }";
    const r = spawnSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' });
    pids = String(r.stdout ?? '').split(/\s+/).filter((x) => /^\d+$/.test(x)).map(Number);
  } else {
    const r = spawnSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8' });
    for (const line of String(r.stdout ?? '').split(/\r?\n/)) {
      const m = line.trim().match(/^(\d+)\s+(.*)$/);
      if (m && /chrome/i.test(m[2]) && m[2].includes('fallpoint-smoke-')) pids.push(Number(m[1]));
    }
  }
  for (const pid of pids) killTree(pid);
  console.log(`sweep: 스모크 Chrome ${pids.length}개 종료`);
}

// CDP 연결. 요청 id별 응답을 기다리고 이벤트는 핸들러로 넘긴다.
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

async function run(opts) {
  const [w, h] = opts.size.split('x').map(Number);
  const chromePath = process.env.CHROME_PATH || DEFAULT_CHROME;
  const server = await startServer(0);
  state.server = server;
  state.userDir = await mkdtemp(join(tmpdir(), 'fallpoint-smoke-'));

  const args = [
    ...(opts.headed ? [] : ['--headless=new']),
    '--remote-debugging-port=0', `--user-data-dir=${state.userDir}`,
    '--no-first-run', '--no-default-browser-check',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    `--window-size=${w},${h}`, 'about:blank',
  ];
  const child = spawn(chromePath, args, { stdio: 'ignore', windowsHide: true });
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

  const errors = [];
  const cdp = await connectCdp(target.webSocketDebuggerUrl, (method, p) => {
    if (method === 'Runtime.exceptionThrown') {
      const d = p.exceptionDetails;
      errors.push(`예외: ${d.exception?.description ?? d.text}`);
    } else if (method === 'Runtime.consoleAPICalled') {
      if (p.type === 'error' || p.type === 'assert') {
        errors.push(`console.${p.type}: ${p.args.map((a) => a.value ?? a.description ?? '').join(' ')}`);
      }
    } else if (method === 'Log.entryAdded') {
      const e = p.entry;
      if (e.level === 'error' && !/\/favicon\.ico/.test(e.url ?? '')) errors.push(`log: ${e.text} ${e.url ?? ''}`.trim());
    }
  });
  state.cdp = cdp;
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Page.enable');
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${server.port}${opts.url}` });

  const readReport = async () => {
    const r = await cdp.send('Runtime.evaluate', {
      expression: 'JSON.stringify(window.__fp && window.__fp.report())', returnByValue: true,
    });
    const v = r.result?.value;
    return typeof v === 'string' ? JSON.parse(v) : null;
  };

  // 5초마다 report를 읽는다. 깊이가 바뀐 직후의 geometries, textures를 기록한다(5.3).
  const depthLog = [];
  let last = null;
  let lastDepth = null;
  const poll = async () => {
    const r = await readReport();
    if (!r) return;
    last = r;
    if (r.depth !== lastDepth) {
      depthLog.push({ depth: r.depth, geometries: r.geometries ?? 0, textures: r.textures ?? 0 });
      lastDepth = r.depth;
    }
  };
  const end = Date.now() + opts.seconds * 1000;
  while (Date.now() < end) {
    await sleep(Math.min(POLL_MS, Math.max(0, end - Date.now())));
    await poll();
  }
  await poll();

  const webgl = (await cdp.send('Runtime.evaluate', {
    expression: "!!document.createElement('canvas').getContext('webgl')", returnByValue: true,
  })).result?.value === true;

  const problems = [];
  if (errors.length) problems.push(`콘솔 오류 ${errors.length}개`);
  if (!last) problems.push('window.__fp.report()를 읽지 못함');
  else {
    if (last.frames < opts.minFrames) problems.push(`frames ${last.frames} < ${opts.minFrames}`);
    if (last.simTime < opts.minSim) problems.push(`simTime ${last.simTime} < ${opts.minSim}`);
    if (last.calls > opts.maxCalls) problems.push(`calls ${last.calls} > ${opts.maxCalls}`);
    if (last.depth < opts.minDepth) problems.push(`depth ${last.depth} < ${opts.minDepth}`);
    if (Array.isArray(last.errors) && last.errors.length) problems.push(`report.errors ${last.errors.length}개`);
  }
  let geoGrowth = null;
  if (opts.maxGeoGrowth >= 0) {
    const base = depthLog.find((d) => d.depth === 2);
    if (!base) problems.push('깊이 2 진입 기록 없음, 메모리 조건 확인 불가');
    else {
      geoGrowth = 0;
      for (const d of depthLog) {
        if (d.depth <= 2) continue;
        geoGrowth = Math.max(geoGrowth, d.geometries - base.geometries, d.textures - base.textures);
      }
      if (geoGrowth > opts.maxGeoGrowth) problems.push(`geometries 또는 textures 증가 ${geoGrowth} > ${opts.maxGeoGrowth}`);
    }
  }

  const result = {
    ok: problems.length === 0, url: opts.url, webgl, report: last, geoGrowth,
    errors: errors.slice(0, 20), problems,
  };
  console.log(JSON.stringify(result));
  if (!webgl) console.log('webgl: false (WebGL 컨텍스트를 만들 수 없음)');
  return result.ok ? 0 : 1;
}

async function main() {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); } catch (e) {
    console.error(e.message);
    return 1;
  }
  if (opts.sweep) { sweep(); return 0; }
  let code = 1;
  let timer;
  const limit = new Promise((_, rej) => {
    timer = setTimeout(() => rej(new Error(`제한 시간 ${opts.seconds + 30}초 초과`)), (opts.seconds + 30) * 1000);
  });
  try {
    code = await Promise.race([run(opts), limit]);
  } catch (e) {
    console.log(JSON.stringify({ ok: false, url: opts.url, problems: [String(e.message ?? e)] }));
    code = 1;
  } finally {
    clearTimeout(timer);
    state.cdp?.close();
    cleanupSync();
    await state.server?.close();
    if (state.userDir) {
      // Chrome이 파일을 놓을 때까지 잠깐 재시도
      for (let i = 0; i < 10; i++) {
        try { await rm(state.userDir, { recursive: true, force: true }); break; } catch { await sleep(300); }
      }
    }
  }
  return code;
}

process.exit(await main());
