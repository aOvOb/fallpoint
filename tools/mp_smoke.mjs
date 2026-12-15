// 협동 두 창 시험(멀티플레이 설계 5장 3단계). 정적 서버에 중계 서버를 붙여 띄우고, 헤드리스 Chrome 2개(창마다 따로)로
// 한 창은 방을 만들고 한 창은 그 방에 들어가 봇으로 일반 원정을 끝까지 한다. 두 창의 턴별 상태 해시가 같은지 본다.
//   node tools/mp_smoke.mjs [--size 320x180] [--minutes 30] [--headed] [--gpu] [--n 2] [--ui] [--chaos] [--shots 경로접두사] [--extra 질의]
//     [--cpu 4] [--mobile] [--lag 40] [--jitter 30] [--local-code]
//   휴대폰 조건 측정: --cpu는 CPU를 그 배수만큼 느리게(CDP Emulation.setCPUThrottlingRate), --mobile은 휴대폰 가로 화면(915x412, 배율 2.6),
//   --lag와 --jitter는 WebSocket 한 방향 지연과 흔들림(ms)을 화면 안에서 흉내, --local-code는 --site의 Origin으로 열되 화면 코드는 이 폴더 것을 쓴다.
// Chrome은 이 도구가 띄운 것만 PID로 끈다. 일반 Chrome 창은 건드리지 않는다.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from './serve.mjs';

const DEFAULT_CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function argOf(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}
const size = argOf('--size', '320x180');
const minutes = Number(argOf('--minutes', '30'));
const headed = process.argv.includes('--headed');
const gpu = process.argv.includes('--gpu');   // 헤드리스에서도 GPU로 그린다(swiftshader보다 fps가 높다. 윈도에서 d3d11)
const shots = argOf('--shots', '');
const extra = argOf('--extra', '');
const site = argOf('--site', '');   // 배포된 사이트 주소(예 https://fallpoint.aovob7.duckdns.org). 주면 그 사이트의 화면 코드와 중계 서버로 잰다(서버가 Origin을 검사한다)
const relay = argOf('--relay', '');   // 로컬 화면 코드에서 다른 중계 서버를 쓰고 싶을 때(Origin 검사가 없는 서버만)
const cpu = Number(argOf('--cpu', '1'));
const mobile = process.argv.includes('--mobile');
const lag = Number(argOf('--lag', '0'));
const jitter = Number(argOf('--jitter', '0'));
const evalAt = argOf('--eval', '');   // 40초 뒤 모든 창에서 이 식을 한 번 실행하고 진단 수치를 0으로 돌린다(조건을 바꿔 다시 재는 실험용)
const profile = process.argv.includes('--profile');   // 40초 뒤 첫 창을 15초 동안 CPU 프로파일해 자기 시간이 큰 함수를 낸다
const localCode = process.argv.includes('--local-code');
let localPort = 0;
const nWin = Math.max(2, Math.min(4, Number(argOf('--n', '2'))));
const ui = process.argv.includes('--ui');
const chaos = process.argv.includes('--chaos');   // 5단계: 둘째 창에서 30초 탭 숨김, 새로 고침, 강제 어긋남을 차례로 하고 복귀를 본다   // 대기실과 결과 화면을 버튼 누르기로 진행한다(화면만으로 되는지 확인). 캐릭터는 봇이 움직인다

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
    await sleep(200);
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

// 화면 안에서 WebSocket의 보내기와 받기를 늦춘다(순서는 지킨다). 휴대폰 회선의 지연과 흔들림 흉내.
const LAG_SCRIPT = `(() => {
  const L = ${lag}; const J = ${jitter}; const Native = window.WebSocket;
  const delay = () => L + Math.random() * J;
  function Lag(url, p) {
    const ws = p === undefined ? new Native(url) : new Native(url, p);
    let handler = null; let inDue = 0; let outDue = 0;
    Object.defineProperty(ws, 'onmessage', { set(f) { handler = f; }, get() { return handler; } });
    ws.addEventListener('message', (e) => { inDue = Math.max(inDue, performance.now() + delay()); setTimeout(() => { if (handler) handler(e); }, inDue - performance.now()); });
    const send = ws.send.bind(ws);
    ws.send = (d) => { outDue = Math.max(outDue, performance.now() + delay()); setTimeout(() => { try { send(d); } catch (e) { /* 닫힘 */ } }, outDue - performance.now()); };
    return ws;
  }
  Lag.CONNECTING = 0; Lag.OPEN = 1; Lag.CLOSING = 2; Lag.CLOSED = 3;
  window.WebSocket = Lag;
})();`;

// --local-code: 배포 사이트 주소로 온 요청을 이 폴더의 정적 서버 내용으로 대신 답한다
async function serveLocal(cdp, p) {
  try {
    const u = new URL(p.request.url);
    const r = await fetch('http://127.0.0.1:' + localPort + u.pathname + u.search);
    const body = Buffer.from(await r.arrayBuffer());
    await cdp.send('Fetch.fulfillRequest', {
      requestId: p.requestId, responseCode: r.status,
      responseHeaders: [{ name: 'Content-Type', value: r.headers.get('content-type') || 'application/octet-stream' }, { name: 'Cache-Control', value: 'no-store' }],
      body: body.toString('base64'),
    });
  } catch { try { await cdp.send('Fetch.continueRequest', { requestId: p.requestId }); } catch { /* 무시 */ } }
}

// 첫 창의 메인 스레드 시간을 15초 동안 갈래별로 잰다(CDP Performance.getMetrics). 값은 15초 중 초
async function mainThreadSplit(w) {
  await w.cdp.send('Performance.enable');
  const get = async () => Object.fromEntries((await w.cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  const a = await get();
  await sleep(15000);
  const b = await get();
  const d = (k) => (b[k] - a[k]).toFixed(2);
  console.log(`메인 스레드 15초: 작업 ${d('TaskDuration')}s, 스크립트 ${d('ScriptDuration')}s, 레이아웃 ${d('LayoutDuration')}s, 스타일 ${d('RecalcStyleDuration')}s, 레이아웃 횟수 ${d('LayoutCount')}, 스타일 횟수 ${d('RecalcStyleCount')}`);
}

async function profileTop(w) {
  await w.cdp.send('Profiler.enable');
  await w.cdp.send('Profiler.setSamplingInterval', { interval: 500 });
  await w.cdp.send('Profiler.start');
  await sleep(15000);
  const { profile: pr } = await w.cdp.send('Profiler.stop');
  const self = new Map();
  const byId = new Map(pr.nodes.map((n) => [n.id, n]));
  for (let i = 0; i < pr.samples.length; i++) {
    const n = byId.get(pr.samples[i]);
    const dt = pr.timeDeltas[i] / 1000;
    const f = n.callFrame;
    const key = (f.functionName || '(익명)') + ' ' + f.url.split('/').pop() + ':' + f.lineNumber;
    self.set(key, (self.get(key) || 0) + dt);
  }
  const total = [...self.values()].reduce((a, b) => a + b, 0);
  console.log('프로파일 자기 시간 상위(ms, 15초 중):');
  for (const [k, v] of [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log('  ' + v.toFixed(0).padStart(6) + ' ' + (v / total * 100).toFixed(1).padStart(5) + '% ' + k);
}

async function openChrome(tag) {
  const [w, h] = size.split('x').map(Number);
  const userDir = await mkdtemp(join(tmpdir(), 'fallpoint-smoke-mp' + tag + '-'));
  const args = [
    ...(headed ? [] : ['--headless=new']),
    '--remote-debugging-port=0', `--user-data-dir=${userDir}`, '--no-first-run', '--no-default-browser-check',
    ...(gpu ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']), `--window-size=${w},${h}`,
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
    if (method === 'Fetch.requestPaused' && cdp) { serveLocal(cdp, p); return; }
    if (method === 'Runtime.exceptionThrown') errors.push(`예외: ${p.exceptionDetails.exception?.description ?? p.exceptionDetails.text}`);
    else if (method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'assert')) errors.push(`console.${p.type}: ${p.args.map((a) => a.value ?? a.description ?? '').join(' ')}`);
  });
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  if (mobile) await cdp.send('Emulation.setDeviceMetricsOverride', { width: 915, height: 412, deviceScaleFactor: 2.625, mobile: true });
  if (lag > 0 || jitter > 0) await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: LAG_SCRIPT });
  if (localCode && site) {
    await cdp.send('Network.enable');
    await cdp.send('Network.setBypassServiceWorker', { bypass: true });
    await cdp.send('Fetch.enable', { patterns: [{ urlPattern: site + '/*' }] });
  }
  const evalJs = async (expr) => (await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true })).result?.value;
  return { cdp, errors, evalJs, pid: child.pid };
}

const HAS_BTN = (t, enabled) => `(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(t)} && x.offsetParent !== null); return !!b${enabled ? ' && !b.disabled' : ''}; })()`;
const CLICK = (t) => `(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(t)} && x.offsetParent !== null); if (b) b.click(); return !!b; })()`;
async function shot(w, name) {
  if (!shots) return;
  const png = await w.cdp.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(`${shots}-${name}.png`, Buffer.from(png.data, 'base64'));
}

async function main() {
  const server = await startServer(0, { relay: true });
  localPort = server.port;
  const base = `${site || 'http://127.0.0.1:' + server.port}/index.html?mp=1&autoplay=1&fx=low${relay ? '&relay=' + encodeURIComponent(relay) : ''}${extra ? '&' + extra : ''}`;
  const t0 = Date.now();
  const wins = [];
  try {
    const a = await openChrome('a');
    wins.push(a);
    let code;
    if (ui) {
      await a.cdp.send('Page.navigate', { url: `${base}&mpui=1&room=new&slot=1` });
      await waitFor(() => a.evalJs(HAS_BTN('방 만들기')), 30000, '함께하기 첫 화면');
      await a.evalJs(`document.querySelector('.fpl-input').value = '방장'`);
      await shot(a, 'lobby-entry');
      await a.evalJs(CLICK('방 만들기'));
      code = await waitFor(() => a.evalJs(`(document.querySelector('.fpl-big') || {}).textContent`), 30000, '방 코드');
      const link = await a.evalJs(`location.origin + location.pathname + '?mp=1&room=' + document.querySelector('.fpl-big').textContent`);
      console.log(`방 ${code} 초대 링크 ${link}`);
      for (let i = 1; i < nWin; i++) {
        const b = await openChrome(String.fromCharCode(97 + i));
        wins.push(b);
        // 초대 링크로 연다(시험용 질의만 덧붙인다)
        await b.cdp.send('Page.navigate', { url: `${link}&autoplay=1&fx=low&mpui=1&slot=${i + 1}${extra ? '&' + extra : ''}` });
        await waitFor(() => b.evalJs(HAS_BTN('들어가기')), 30000, '초대 링크 첫 화면');
        if (i === 1) await shot(b, 'lobby-invite');
        await b.evalJs(`document.querySelector('.fpl-input').value = '동료${i}'`);
        await b.evalJs(CLICK('들어가기'));
        await waitFor(() => b.evalJs(HAS_BTN('준비')), 30000, '대기실');
        await b.evalJs(CLICK('준비'));
      }
      await waitFor(() => a.evalJs(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === '출격'); return b && !b.disabled; })()`), 30000, '모두 준비');
      await shot(a, 'lobby-room');
      await a.evalJs(CLICK('출격'));
    } else {
      await a.cdp.send('Page.navigate', { url: `${base}&room=new&mpn=${nWin}&slot=1&nick=A` });
      code = await waitFor(() => a.evalJs('window.__fp && window.__fp.room'), 30000, '방 코드');
      console.log(`방 ${code}`);
      for (let i = 1; i < nWin; i++) {
        const b = await openChrome(String.fromCharCode(97 + i));
        wins.push(b);
        await b.cdp.send('Page.navigate', { url: `${base}&room=${code}&slot=${i + 1}&nick=${String.fromCharCode(65 + i)}` });
      }
    }
    const report = (w) => w.evalJs('JSON.stringify(window.__fp && window.__fp.report())').then((s) => (s ? JSON.parse(s) : null));
    let last = [];
    let shotN = 0;
    // --chaos 단계: 0 시작 전, 1 숨김 중, 2 새로 고침 대기, 3 새로 고침 뒤, 4 어긋남 대기, 5 어긋남 뒤, 6 끝
    let phase = 0;
    let phaseT = 0;
    let stopAt = 0;
    const checks = [];
    const hashesOf = (w) => w.evalJs('JSON.stringify(window.__fp.mpHashes())').then((x) => JSON.parse(x || '{}'));
    const compareNow = async (what) => {
      const ha = await hashesOf(wins[0]);
      const hb = await hashesOf(wins[1]);
      let n = 0; let bad = -1;
      for (const k of Object.keys(hb)) if (k in ha) { n++; if (ha[k] !== hb[k] && bad < 0) bad = Number(k); }
      checks.push({ what, compared: n, firstMismatch: bad });
      console.log(`확인 ${what}: 비교 ${n}, 어긋난 턴 ${bad}`);
    };
    let evaled = false;
    let profiled = false;
    let maxCalls = 0;
    let resultShot = false;
    let endShot = false;
    const end = t0 + minutes * 60000;
    for (;;) {
      await sleep(5000);
      if (evalAt && !evaled && Date.now() - t0 > 40000) { evaled = true; for (const w of wins) { await w.evalJs(evalAt); await w.evalJs('window.__fp.diagReset()'); } }
      if (profile && !profiled && Date.now() - t0 > 40000) { profiled = true; await mainThreadSplit(wins[0]); }
      last = await Promise.all(wins.map(report));
      const line = last.map((r, i) => r ? `${i}: ${r.state} 깊이${r.depth} 턴${r.mp?.turn} 지연${r.mp?.delay} 멈춤${r.mp?.stalls} 간격평균${r.mp?.gapAvg}최대${r.mp?.gapMax}늦음${r.mp?.gapLate} 따라잡기${r.mp?.catchups} 긴프레임${r.mp?.longFrames} fps${r.fps} 끝${r.mp?.ended}` : `${i}: -`).join(' | ');
      console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s ${line}`);
      if (shots && shotN < 2 && last.every((r) => r && r.mp && r.mp.turn > 900 + shotN * 9000)) {
        for (let i = 0; i < wins.length; i++) await shot(wins[i], `run${shotN}-${i}`);
        shotN++;
      }
      maxCalls = Math.max(maxCalls, ...last.map((r) => (r && r.state === 'coop' ? r.calls : 0)));
      // 결과 화면: 버튼으로 계속한다(처음 한 번은 찍는다)
      if (ui) {
        for (let i = 0; i < wins.length; i++) {
          if (await wins[i].evalJs(HAS_BTN('계속', true))) {
            if (!resultShot) { resultShot = true; await shot(wins[i], 'result'); }
            await wins[i].evalJs(CLICK('계속'));
          }
        }
      }
      if (last.every((r) => r && r.state === 'run_end') && !endShot) { endShot = true; await shot(wins[0], 'end'); }
      if (chaos && last[0] && last[1] && last[0].mp && last[1].mp) {
        const ta = last[0].mp.turn;
        const tb = last[1].mp.turn;
        const now = Date.now();
        const caught = Math.abs(ta - tb) < 15 && !last[1].mp.replaying && last[1].state === 'coop';
        if (phase === 0 && ta > 600 && tb > 600) { await wins[1].evalJs('window.__fp.mpHide(30000)'); phase = 1; phaseT = now; console.log('탭 숨김 30초 시작'); }
        else if (phase === 1 && now - phaseT > 31000 && caught) { console.log(`숨김 뒤 따라잡음: ${((now - phaseT) / 1000 - 30).toFixed(1)}초`); await compareNow('탭 숨김 30초 뒤'); phase = 2; phaseT = now; }
        else if (phase === 2 && now - phaseT > 10000) { await wins[1].cdp.send('Page.reload'); phase = 3; phaseT = now; console.log('새로 고침'); }
        else if (phase === 3 && now - phaseT > 8000 && caught && last[1].mp.rejoined) { console.log(`새로 고침 뒤 복귀: ${((now - phaseT) / 1000).toFixed(1)}초`); phase = 4; phaseT = now; }
        else if (phase === 4 && now - phaseT > 40000) { await compareNow('새로 고침 뒤'); await wins[1].evalJs('window.__fp.mpCorrupt()'); phase = 5; phaseT = now; console.log('강제 어긋남'); }
        else if (phase === 5 && now - phaseT > 5000 && caught && last[1].mp.resyncs > 0) { console.log(`어긋남 뒤 복귀: ${((now - phaseT) / 1000).toFixed(1)}초`); phase = 6; phaseT = now; stopAt = now + 40000; }
        else if (phase === 6 && now > stopAt) { await compareNow('어긋남 다시 맞추기 뒤'); break; }
      }
      if (last.every((r) => r && (r.state === 'run_end' || (r.mp && r.mp.ended)))) break;
      if (Date.now() > end) break;
    }
    const hashes = await Promise.all(wins.map((w) => w.evalJs('JSON.stringify(window.__fp.mpHashes())').then((s) => JSON.parse(s || '{}'))));
    let compared = 0;
    let first = -1;
    for (const k of Object.keys(hashes[0])) {
      for (let i = 1; i < hashes.length; i++) {
        if (!(k in hashes[i])) continue;
        compared++;
        if (hashes[i][k] !== hashes[0][k] && (first < 0 || Number(k) < first)) first = Number(k);
      }
    }
    const errors = wins.map((w) => w.errors);
    const ok = chaos
      ? phase === 6 && checks.length === 3 && checks.every((c) => c.compared > 20 && c.firstMismatch < 0) && errors.every((e) => e.length === 0)
      : first < 0 && compared > 0 && errors.every((e) => e.length === 0) && last.every((r) => r && r.state === 'run_end');
    if (chaos) console.log(JSON.stringify({ checks }));
    console.log(JSON.stringify({ ok, maxCalls, compared, firstMismatch: first, minutes: ((Date.now() - t0) / 60000).toFixed(1), reports: last, errors }));
    return ok ? 0 : 1;
  } finally {
    for (const w of wins) w.cdp.close();
    killAll();
    await server.close();
  }
}

main().then((c) => process.exit(c), (e) => { console.error(e); killAll(); process.exit(1); });
